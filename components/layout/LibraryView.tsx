'use client';

/**
 * The Library — Close AI's accumulated-intelligence surface.
 *
 * Three views over REAL workspace data, computed from the user's sessions:
 *  · Research  — every cited reply ever produced, across all sessions, newest
 *                first, with citation counts and one-click resume.
 *  · Knowledge — every source ever attached, deduplicated, typed, with the
 *                sessions that depend on it (the knowledge graph, as a list).
 *  · Memory    — the full ledger of what the AI remembers, with per-fact
 *                forget. No fabricated metadata: facts are shown in learned
 *                order (the backend doesn't store per-fact timestamps).
 *
 * This is the surface that makes leaving costly: thirty days of reports,
 * sources, and memories live here, one click from any of them.
 */

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { getMemoryFacts, deleteMemoryFact, clearMemory } from '@/services/api';
import { ConfirmModal } from '@/components/layout/Dialogs';
import { Logo } from '@/components/layout/Logo';
import type { ChatSession, Folder } from '@/types';

type Tab = 'research' | 'knowledge' | 'memory';

function relTime(ts?: number): string {
  if (!ts) return '';
  const s = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d}d ago`;
}

function sourceKind(name: string): 'video' | 'repo' | 'page' | 'doc' {
  const n = name.toLowerCase();
  if (n.includes('youtube') || n.includes('youtu.be')) return 'video';
  if (n.includes('github')) return 'repo';
  if (n.startsWith('http')) return 'page';
  return 'doc';
}

const KIND_NAME: Record<string, string> = {
  doc: 'Document',
  page: 'Web page',
  repo: 'Repository',
  video: 'Video',
};

/** First ~150 chars of a report, stripped of markdown furniture. */
function excerpt(md: string): string {
  return md
    .replace(/^#+\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
}

export function LibraryView({
  sessions,
  folders,
  onOpenSession,
  onClose,
}: {
  sessions: ChatSession[];
  folders: Folder[];
  onOpenSession: (id: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('research');
  const [query, setQuery] = useState('');
  const [facts, setFacts] = useState<string[]>([]);
  const [confirmWipe, setConfirmWipe] = useState(false);

  useEffect(() => {
    getMemoryFacts()
      .then(setFacts)
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const projectName = useMemo(() => {
    const map = new Map(folders.map((f) => [f.id, f.name]));
    return (s: ChatSession) => (s.folderId ? map.get(s.folderId) ?? null : null);
  }, [folders]);

  // ── Research corpus: every cited assistant reply, across all sessions ──
  const reports = useMemo(() => {
    const out: {
      key: string;
      sessionId: string;
      sessionTitle: string;
      project: string | null;
      when: string;
      ts: number;
      cites: number;
      sources: string[];
      text: string;
    }[] = [];
    for (const s of sessions) {
      for (const m of s.messages ?? []) {
        const n = m.sources?.length ?? 0;
        if (m.role !== 'assistant' || n === 0) continue;
        out.push({
          key: `${s.id}-${m.id}`,
          sessionId: s.id,
          sessionTitle: s.title,
          project: projectName(s),
          when: relTime(m.timestamp),
          ts: m.timestamp ?? 0,
          cites: n,
          sources: (m.sources ?? [])
            .map((src) => String(src.metadata?.filename ?? src.source ?? ''))
            .filter(Boolean)
            .slice(0, 3),
          text: excerpt(m.content),
        });
      }
    }
    return out.sort((a, b) => b.ts - a.ts);
  }, [sessions, projectName]);

  // ── Knowledge layer: every source, deduped, with dependent sessions ──
  const knowledge = useMemo(() => {
    const map = new Map<string, { name: string; kind: string; usedIn: { id: string; title: string }[] }>();
    for (const s of sessions) {
      for (const src of s.uploadedFiles ?? []) {
        const rec = map.get(src) ?? { name: src, kind: sourceKind(src), usedIn: [] };
        rec.usedIn.push({ id: s.id, title: s.title });
        map.set(src, rec);
      }
    }
    return [...map.values()].sort((a, b) => b.usedIn.length - a.usedIn.length);
  }, [sessions]);

  const q = query.trim().toLowerCase();
  const shownReports = q
    ? reports.filter(
        (r) =>
          r.sessionTitle.toLowerCase().includes(q) ||
          r.text.toLowerCase().includes(q) ||
          r.sources.some((s) => s.toLowerCase().includes(q))
      )
    : reports;
  const shownKnowledge = q
    ? knowledge.filter(
        (k) => k.name.toLowerCase().includes(q) || k.usedIn.some((u) => u.title.toLowerCase().includes(q))
      )
    : knowledge;
  const newestFirstFacts = useMemo(() => [...facts].reverse(), [facts]);
  const shownFacts = q
    ? newestFirstFacts.filter((f) => f.toLowerCase().includes(q))
    : newestFirstFacts;

  const forget = (displayIndex: number) => {
    const fact = shownFacts[displayIndex];
    const stored = facts.lastIndexOf(fact);
    if (stored === -1) return;
    deleteMemoryFact(stored)
      .then(setFacts)
      .catch(() => toast.error('Could not remove that.'));
  };

  if (typeof document === 'undefined') return null;
  const ease = [0.22, 1, 0.36, 1] as const;
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'research', label: 'Research', count: reports.length },
    { key: 'knowledge', label: 'Knowledge', count: knowledge.length },
    { key: 'memory', label: 'Memory', count: facts.length },
  ];
  const card =
    'group w-full rounded-2xl border border-[var(--line)] bg-[var(--fill)] p-4 text-left transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--fill-hover)]';
  const empty = (msg: string) => (
    <div className="mx-auto max-w-sm py-16 text-center">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--ink-4)]">
        <svg className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.25c-2.5-1.5-5.5-1.5-8 0v11.5c2.5-1.5 5.5-1.5 8 0m0-11.5c2.5-1.5 5.5-1.5 8 0v11.5c-2.5-1.5-5.5-1.5-8 0m0-11.5v11.5" />
        </svg>
      </div>
      <p className="text-sm leading-relaxed text-[var(--ink-3)]">{msg}</p>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-[var(--base)]">
      <header className="relative flex h-16 flex-shrink-0 items-center gap-3 border-b border-[var(--line)] bg-[var(--panel)]/80 px-4 backdrop-blur-xl sm:px-6">
        <Logo size={28} />
        <h1 className="text-base font-semibold tracking-tight text-[var(--ink)]">Library</h1>
        <div className="flex-1" />
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 rounded-full border border-[var(--line)] px-4 py-1.5 text-sm font-medium text-[var(--ink-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--ink)]"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Back to app
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease }}>
            <h2 className="text-[2rem] font-semibold leading-tight tracking-tight text-[var(--ink)] sm:text-[2.4rem]">
              Everything you&apos;ve learned
            </h2>
            <p className="mt-1.5 text-sm text-[var(--ink-3)]">Cited research, the sources behind it, and what the AI remembers about you.</p>
          </motion.div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div role="tablist" className="inline-flex w-fit rounded-full border border-[var(--line)] bg-[var(--fill)] p-1">
              {tabs.map((tb) => (
                <button
                  key={tb.key}
                  role="tab"
                  aria-selected={tab === tb.key}
                  onClick={() => setTab(tb.key)}
                  className={`relative rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors ${tab === tb.key ? 'text-[var(--ink)]' : 'text-[var(--ink-3)] hover:text-[var(--ink)]'}`}
                >
                  {tab === tb.key && (
                    <motion.span
                      layoutId="library-pill"
                      className="absolute inset-0 rounded-full bg-[var(--fill-strong)]"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    />
                  )}
                  <span className="relative z-10">
                    {tb.label}
                    {tb.count > 0 && <span className="ml-1.5 tabular-nums text-[var(--ink-4)]">{tb.count}</span>}
                  </span>
                </button>
              ))}
            </div>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the library…"
              aria-label="Search the library"
              className="w-full rounded-full border border-[var(--line)] bg-[var(--fill)] px-4 py-2 text-sm text-[var(--ink)] outline-none transition-[border-color,box-shadow] placeholder:text-[var(--ink-4)] focus:border-[var(--accent)]/70 focus:ring-4 focus:ring-[var(--accent)]/10 sm:w-64"
            />
          </div>

          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease }}
            className="mt-6"
          >
            {/* ── Research ── */}
            {tab === 'research' &&
              (shownReports.length === 0 ? (
                empty(q ? 'No reports match your search.' : 'No cited research yet. Run Research in any session and the report lives here.')
              ) : (
                <ul className="space-y-3">
                  {shownReports.map((r) => (
                    <li key={r.key}>
                      <button onClick={() => onOpenSession(r.sessionId)} className={card}>
                        <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--ink-4)]">
                          <span className="text-[13.5px] font-medium text-[var(--ink)]">{r.sessionTitle}</span>
                          {r.project && <span className="rounded-full border border-[var(--line)] px-2 py-px text-[10px]">{r.project}</span>}
                          <span className="rounded-full bg-[var(--base)] px-2 py-px text-[10.5px] text-[var(--accent-fg)]">
                            {r.cites} citation{r.cites === 1 ? '' : 's'}
                          </span>
                          {r.when && <span>{r.when}</span>}
                          <span className="ml-auto text-[var(--accent-fg)] opacity-0 transition-opacity group-hover:opacity-100">Resume →</span>
                        </div>
                        <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-3)]">{r.text}…</p>
                        {r.sources.length > 0 && <p className="mt-2 truncate text-[11px] text-[var(--ink-4)]">{r.sources.join(' · ')}</p>}
                      </button>
                    </li>
                  ))}
                </ul>
              ))}

            {/* ── Knowledge ── */}
            {tab === 'knowledge' &&
              (shownKnowledge.length === 0 ? (
                empty(q ? 'No sources match your search.' : 'No sources attached yet. Pages, videos, repos and documents you add are indexed here.')
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {shownKnowledge.map((k) => (
                    <li key={k.name} className="rounded-2xl border border-[var(--line)] bg-[var(--fill)] p-4">
                      <span className="inline-block rounded-full bg-[var(--base)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--accent-fg)]">
                        {KIND_NAME[k.kind]}
                      </span>
                      <p className="mt-2 truncate text-[13.5px] font-medium text-[var(--ink)]" title={k.name}>
                        {k.name}
                      </p>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--ink-4)]">
                        Used in {k.usedIn.length} session{k.usedIn.length === 1 ? '' : 's'}:{' '}
                        {k.usedIn.slice(0, 3).map((u, i) => (
                          <span key={u.id}>
                            {i > 0 && ' · '}
                            <button onClick={() => onOpenSession(u.id)} className="text-[var(--accent-fg)] transition-opacity hover:opacity-75">
                              {u.title}
                            </button>
                          </span>
                        ))}
                        {k.usedIn.length > 3 && ` · +${k.usedIn.length - 3} more`}
                      </p>
                    </li>
                  ))}
                </ul>
              ))}

            {/* ── Memory ── */}
            {tab === 'memory' && (
              <>
                {facts.length > 0 && (
                  <div className="flex items-center justify-between pb-3">
                    <p className="text-[12px] text-[var(--ink-4)]">
                      {facts.length} fact{facts.length === 1 ? '' : 's'} · newest first · applied to every reply
                    </p>
                    <button onClick={() => setConfirmWipe(true)} className="rounded-full px-3 py-1 text-[12px] font-medium text-[var(--fx-danger)] transition-colors hover:bg-[color-mix(in_srgb,var(--fx-danger)_10%,transparent)]">
                      Forget everything
                    </button>
                  </div>
                )}
                {shownFacts.length === 0 ? (
                  empty(q ? 'No memories match your search.' : 'Nothing remembered yet. Durable facts about you are learned as you work.')
                ) : (
                  <ul className="space-y-2">
                    {shownFacts.map((f, i) => (
                      <li key={`${i}-${f.slice(0, 20)}`} className="group flex items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--fill)] px-4 py-3">
                        <span className="flex-1 text-[13px] leading-relaxed text-[var(--ink-2)]">{f}</span>
                        <button
                          onClick={() => forget(i)}
                          title="Forget this"
                          aria-label={`Forget: ${f}`}
                          className="mt-0.5 flex-shrink-0 rounded-full p-1 text-[var(--ink-4)] opacity-0 transition-opacity hover:text-[var(--fx-danger)] focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </motion.div>
        </div>
      </div>

      {confirmWipe && (
        <ConfirmModal
          title="Forget everything"
          message="Every remembered fact will be permanently deleted. Replies will no longer be personalized."
          confirmLabel="Forget all"
          danger
          onConfirm={() => {
            clearMemory()
              .then(() => {
                setFacts([]);
                toast.success('Memory cleared');
              })
              .catch(() => toast.error('Could not clear memory.'));
            setConfirmWipe(false);
          }}
          onClose={() => setConfirmWipe(false)}
        />
      )}
    </div>,
    document.body
  );
}
