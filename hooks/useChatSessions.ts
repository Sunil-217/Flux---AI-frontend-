'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import toast from 'react-hot-toast';
import { deleteChat, getChats } from '@/services/api';
import { createChatSync } from '@/lib/chatSync';
import type { ChatSession, Folder, Message } from '@/types';

// Per-tab key: remembers which chat you're in so a REFRESH restores it, while a
// fresh open (new tab/window) still starts on a new chat. sessionStorage clears
// when the tab closes, so it never "sticks" across a genuinely new visit.
const ACTIVE_CHAT_KEY = 'close_ai_active_chat';
const FOLDERS_KEY = 'close_ai_folders';

function readFolders(): Folder[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? (parsed as Folder[]) : [];
  } catch {
    return [];
  }
}

export function useChatSessions() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Folders live in localStorage (chat → folder assignment persists via the
  // server blob through each session's folderId). Read straight into the
  // initial state — this hook only ever runs on the client.
  const [folders, setFolders] = useState<Folder[]>(readFolders);

  const persistFolders = useCallback((next: Folder[]) => {
    setFolders(next);
    try {
      localStorage.setItem(FOLDERS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  // Set when the chats could not be loaded. Saving then would replace the
  // whole server copy with the one empty chat on screen.
  const loadFailed = useRef(false);
  const [sync] = useState(createChatSync);

  // Load this user's chats from the server on mount.
  useEffect(() => {
    let cancelled = false;
    const fresh: ChatSession = {
      id: uuidv4(),
      title: 'New Chat',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    // If we're in the same browser session (a refresh), restore the chat we were
    // in. Otherwise (fresh open) start on a new chat — like Claude/ChatGPT.
    const savedId =
      typeof window !== 'undefined' ? sessionStorage.getItem(ACTIVE_CHAT_KEY) : null;
    // A media generation can't survive a page reload, so any message still
    // flagged `pending` (and without resulting media) is stale — turn it into a
    // retryable error instead of an eternal "Creating image…" spinner.
    const healStale = (list: ChatSession[]): ChatSession[] =>
      list.map((s) => ({
        ...s,
        messages: (s.messages ?? []).map((m) =>
          m.pending && !m.imageUrl && !m.pdfUrl && !m.videoUrl
            ? { ...m, error: true, content: m.content || 'Generation was interrupted — please try again.' }
            : // A blob: link dies with the page that made it.
              m.videoUrl?.startsWith('blob:')
              ? { ...m, videoUrl: undefined, error: true, content: 'This video has expired — please generate it again.' }
              : m
        ),
      }));

    getChats()
      .then((raw) => {
        if (cancelled) return;
        // An empty chat may be one another open tab has only just created.
        const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
        sync.adopt(
          (raw ?? []).filter((s) => s.temporary || (s.messages?.length ?? 0) > 0 || s.updatedAt < dayAgo)
        );
        const healed = healStale(raw ?? []);
        // Temporary chats do not survive a reload: their stubs are dropped here
        // and whatever the server indexed for them is purged, best-effort.
        for (const stub of healed.filter((s) => s.temporary)) {
          deleteChat(stub.id).catch(() => {});
        }
        const data = healed.filter((s) => !s.temporary);
        const past = (data ?? []).filter((s) => (s.messages?.length ?? 0) > 0);
        const restored = savedId ? past.find((s) => s.id === savedId) : undefined;
        if (restored) {
          setSessions(past);
          setActiveSessionId(restored.id);
        } else {
          // Drop previously-unused empty chats so "New Chat" entries don't pile up.
          setSessions([fresh, ...past]);
          setActiveSessionId(fresh.id);
        }
      })
      .catch(() => {
        if (cancelled) return;
        loadFailed.current = true;
        toast.error("Couldn't load your chats. Reload the page — nothing is saved until they load.", {
          duration: Infinity,
          id: 'chats-load-failed',
        });
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [sync]);

  // Remember the active chat for THIS tab so a refresh restores it.
  useEffect(() => {
    if (loaded && activeSessionId && typeof window !== 'undefined') {
      sessionStorage.setItem(ACTIVE_CHAT_KEY, activeSessionId);
    }
  }, [activeSessionId, loaded]);

  // Persist to the server whenever sessions change (debounced — handles streaming).
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest sessions, readable from flushSave without making it change identity
  // on every keystroke. Written in an effect, not during render — flushSave is
  // only ever called from an event handler, by which time effects have run.
  const sessionsRef = useRef(sessions);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);
  const activeIdRef = useRef(activeSessionId);
  useEffect(() => {
    activeIdRef.current = activeSessionId;
  }, [activeSessionId]);

  // Coming back to this tab: pick up what changed in other tabs and devices.
  useEffect(() => {
    if (!loaded) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible' || loadFailed.current) return;
      sync.pull(() => sessionsRef.current, () => activeIdRef.current, setSessions).catch(() => {});
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loaded, sync]);
  // When the oldest unsaved change happened: a streaming answer changes state
  // on every token, so a plain debounce would not save until it finished.
  const dirtySince = useRef<number | null>(null);
  useEffect(() => {
    if (!loaded || loadFailed.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    dirtySince.current ??= Date.now();
    const delay = Math.max(0, Math.min(600, dirtySince.current + 3000 - Date.now()));
    saveTimer.current = setTimeout(() => {
      dirtySince.current = null;
      sync.push(sessions).catch(() => {
        /* best-effort — flushSave covers the cases that must not be */
      });
    }, delay);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [sessions, loaded, sync]);

  /**
   * Save now and wait for it.
   *
   * Chat IDs are generated in the browser, and the server decides ownership by
   * looking for the ID in this user's saved blob. Until that blob contains the
   * chat, every per-chat endpoint answers 404 "Chat not found" — so uploading a
   * file or sending the first message in a freshly created chat depended on a
   * 600ms debounce having already fired, with its failure swallowed. It worked
   * most of the time, which is what made it look random.
   *
   * Callers that are about to ask the server to do something with a chat await
   * this first.
   */
  const flushSave = useCallback(async () => {
    if (!loaded || loadFailed.current) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    await sync.push(sessionsRef.current, activeIdRef.current);
  }, [loaded, sync]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const createSession = useCallback((opts?: { temporary?: boolean }): string => {
    const session: ChatSession = {
      id: uuidv4(),
      title: opts?.temporary ? 'Temporary chat' : 'New Chat',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...(opts?.temporary ? { temporary: true } : {}),
    };
    setSessions((prev) => [session, ...prev]);
    setActiveSessionId(session.id);
    return session.id;
  }, []);

  const updateSession = useCallback(
    (id: string, updates: Partial<ChatSession>) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === id ? { ...s, ...updates, updatedAt: Date.now() } : s))
      );
    },
    []
  );

  // Append a document/URL to a chat (multiple docs per chat) without overwriting.
  const addUploadedFile = useCallback((id: string, filename: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== id) return s;
        const existing = s.uploadedFiles ?? (s.uploadedFile ? [s.uploadedFile] : []);
        const files = existing.includes(filename) ? existing : [...existing, filename];
        return { ...s, uploadedFile: filename, uploadedFiles: files, updatedAt: Date.now() };
      })
    );
  }, []);

  const addMessage = useCallback((sessionId: string, message: Message) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const messages = [...s.messages, message];
        const title =
          s.title === 'New Chat' && message.role === 'user'
            ? message.content.slice(0, 48).trimEnd() +
              (message.content.length > 48 ? '…' : '')
            : s.title;
        return { ...s, messages, title, updatedAt: Date.now() };
      })
    );
  }, []);

  // ── Alternate replies (branches) ──
  // Start a fresh variant on an assistant message (keeps the previous answer).
  const beginVariant = useCallback((sessionId: string, messageId: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          messages: s.messages.map((m) => {
            if (m.id !== messageId) return m;
            const variants = m.variants && m.variants.length ? [...m.variants] : [m.content];
            variants.push('');
            return { ...m, variants, variantIndex: variants.length - 1, content: '' };
          }),
        };
      })
    );
  }, []);

  // Write streaming text into the active variant (and mirror to content).
  const patchVariant = useCallback((sessionId: string, messageId: string, text: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          messages: s.messages.map((m) => {
            if (m.id !== messageId) return m;
            const variants = m.variants ? [...m.variants] : [text];
            const idx = m.variantIndex ?? variants.length - 1;
            variants[idx] = text;
            return { ...m, variants, content: text };
          }),
        };
      })
    );
  }, []);

  // Switch which variant is shown.
  const setVariant = useCallback((sessionId: string, messageId: string, index: number) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          messages: s.messages.map((m) => {
            if (m.id !== messageId || !m.variants) return m;
            const i = Math.max(0, Math.min(index, m.variants.length - 1));
            return { ...m, variantIndex: i, content: m.variants[i] };
          }),
        };
      })
    );
  }, []);

  // Merge fields into one message in place (used for streaming tokens).
  const patchMessage = useCallback(
    (sessionId: string, messageId: string, patch: Partial<Message>) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const messages = s.messages.map((m) =>
            m.id === messageId ? { ...m, ...patch } : m
          );
          return { ...s, messages };
        })
      );
    },
    []
  );

  const deleteSession = useCallback((id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    setActiveSessionId((cur) => (cur === id ? null : cur));
  }, []);

  // Star / unstar a chat (does not bump updatedAt, so date order is preserved).
  const togglePin = useCallback((id: string) => {
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)));
  }, []);

  // Archive / unarchive a chat (archiving also unpins it).
  const toggleArchive = useCallback((id: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === id ? { ...s, archived: !s.archived, pinned: s.archived ? s.pinned : false } : s
      )
    );
  }, []);

  // ── Folders / projects ──
  const createFolder = useCallback(
    (name: string): string => {
      const folder: Folder = { id: uuidv4(), name: name.trim() || 'New folder' };
      persistFolders([...folders, folder]);
      return folder.id;
    },
    [folders, persistFolders]
  );
  const renameFolder = useCallback(
    (id: string, name: string) => {
      persistFolders(folders.map((f) => (f.id === id ? { ...f, name: name.trim() || f.name } : f)));
    },
    [folders, persistFolders]
  );
  const setFolderInstructions = useCallback(
    (id: string, instructions: string) => {
      persistFolders(folders.map((f) => (f.id === id ? { ...f, instructions } : f)));
    },
    [folders, persistFolders]
  );
  const deleteFolder = useCallback(
    (id: string) => {
      persistFolders(folders.filter((f) => f.id !== id));
      // Un-file any chats that were in this folder.
      setSessions((prev) => prev.map((s) => (s.folderId === id ? { ...s, folderId: null } : s)));
    },
    [folders, persistFolders]
  );
  const assignFolder = useCallback((chatId: string, folderId: string | null) => {
    setSessions((prev) => prev.map((s) => (s.id === chatId ? { ...s, folderId } : s)));
  }, []);

  // Wipe all conversations and start fresh.
  const clearAllSessions = useCallback(() => {
    const fresh: ChatSession = {
      id: uuidv4(),
      title: 'New Chat',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
  }, []);

  // Delete a user message (+ its paired AI reply if present).
  const deleteMessage = useCallback((sessionId: string, messageId: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const idx = s.messages.findIndex((m) => m.id === messageId);
        if (idx === -1) return s;
        const toRemove = new Set([messageId]);
        if (s.messages[idx + 1]?.role === 'assistant') {
          toRemove.add(s.messages[idx + 1].id);
        }
        const messages = s.messages.filter((m) => !toRemove.has(m.id));
        return { ...s, messages, updatedAt: Date.now() };
      })
    );
  }, []);

  // Edit a user message and trim everything after it.
  const updateMessage = useCallback(
    (sessionId: string, messageId: string, newContent: string) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const idx = s.messages.findIndex((m) => m.id === messageId);
          if (idx === -1) return s;
          const messages = s.messages
            .slice(0, idx + 1)
            .map((m) =>
              m.id === messageId
                ? { ...m, content: newContent, timestamp: Date.now() }
                : m
            );
          return { ...s, messages, updatedAt: Date.now() };
        })
      );
    },
    []
  );

  return {
    sessions,
    flushSave,
    activeSession,
    activeSessionId,
    setActiveSessionId,
    createSession,
    updateSession,
    addUploadedFile,
    addMessage,
    patchMessage,
    beginVariant,
    patchVariant,
    setVariant,
    deleteSession,
    togglePin,
    toggleArchive,
    folders,
    createFolder,
    renameFolder,
    setFolderInstructions,
    deleteFolder,
    assignFolder,
    clearAllSessions,
    deleteMessage,
    updateMessage,
  };
}
