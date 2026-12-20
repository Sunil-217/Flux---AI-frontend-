'use client';

import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import type { ChatSession } from '@/types';

export interface PaletteAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  onClose,
  sessions,
  onSelectSession,
  actions,
}: {
  onClose: () => void;
  sessions: ChatSession[];
  onSelectSession: (id: string) => void;
  actions: PaletteAction[];
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const ql = q.trim().toLowerCase();
  const matchedActions = actions.filter((a) => a.label.toLowerCase().includes(ql));
  const matchedChats = sessions
    .filter((s) => (s.messages?.length ?? 0) > 0 && s.title.toLowerCase().includes(ql))
    .slice(0, 6);

  type Item = { kind: 'action'; a: PaletteAction } | { kind: 'chat'; s: ChatSession };
  const items: Item[] = [
    ...matchedActions.map((a) => ({ kind: 'action' as const, a })),
    ...matchedChats.map((s) => ({ kind: 'chat' as const, s })),
  ];

  // Retyping restarts the selection at the top. This is a direct consequence of
  // the keystroke, so it belongs in the change handler — not an effect.
  const search = (next: string) => {
    setQ(next);
    setIdx(0);
  };

  const run = (i: number) => {
    const it = items[i];
    if (!it) return;
    if (it.kind === 'action') it.a.run();
    else onSelectSession(it.s.id);
    onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIdx((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(idx);
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  if (typeof document === 'undefined') return null;

  const nActions = matchedActions.length;
  const chatIcon = (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h8M8 14h5m-9 6l1.5-3A8 8 0 1119 9a8 8 0 01-11.5 7L4 20z" /></svg>
  );

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-start justify-center px-4 pt-[14vh]">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="absolute inset-0 bg-black/50 backdrop-blur-md"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: -10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl shadow-black/40"
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-5">
          <svg className="h-4 w-4 flex-shrink-0 text-[var(--ink-4)]" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path strokeLinecap="round" d="M21 21l-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => search(e.target.value)}
            onKeyDown={onKey}
            placeholder="Search chats or run a command…"
            aria-label="Search chats or run a command"
            className="flex-1 bg-transparent py-4 text-[15px] text-[var(--ink)] outline-none placeholder:text-[var(--ink-4)]"
          />
          <kbd className="rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[10px] text-[var(--ink-4)]">Esc</kbd>
        </div>

        <div role="listbox" className="max-h-[340px] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--ink-4)]">No results for &ldquo;{q}&rdquo;</p>
          ) : (
            items.map((it, i) => {
              const active = i === idx;
              const label = it.kind === 'action' ? it.a.label : it.s.title;
              const icon = it.kind === 'action' ? it.a.icon : chatIcon;
              const key = it.kind === 'action' ? `a:${it.a.id}` : `c:${it.s.id}`;
              const heading =
                i === 0 && nActions > 0 ? 'Actions' : i === nActions && it.kind === 'chat' ? 'Chats' : null;
              return (
                <div key={key}>
                  {heading && (
                    <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-4)]">{heading}</p>
                  )}
                  <button
                    role="option"
                    aria-selected={active}
                    ref={active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                    onMouseEnter={() => setIdx(i)}
                    onClick={() => run(i)}
                    className={`relative flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm transition-colors ${
                      active ? 'text-[var(--ink)]' : 'text-[var(--ink-2)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="palette-active"
                        className="absolute inset-0 rounded-2xl bg-[var(--fill-strong)]"
                        transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                      />
                    )}
                    <span className="relative z-10 flex size-8 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--fill)] text-[var(--ink-3)]">
                      {icon}
                    </span>
                    <span className="relative z-10 truncate">{label}</span>
                    {active && <kbd className="relative z-10 ml-auto rounded-md border border-[var(--line)] px-1.5 py-0.5 text-[10px] text-[var(--ink-4)]">↵</kbd>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-[var(--line)] px-5 py-2.5 text-[11px] text-[var(--ink-4)]">
          <span className="flex items-center gap-1.5"><kbd className="rounded border border-[var(--line)] px-1">↑</kbd><kbd className="rounded border border-[var(--line)] px-1">↓</kbd> navigate</span>
          <span className="flex items-center gap-1.5"><kbd className="rounded border border-[var(--line)] px-1">↵</kbd> select</span>
          <span className="ml-auto">{items.length} result{items.length === 1 ? '' : 's'}</span>
        </div>
      </motion.div>
    </div>,
    document.body
  );
}
