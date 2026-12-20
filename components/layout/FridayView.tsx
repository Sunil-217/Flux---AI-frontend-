'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Menu, Mic, Pause, Play, Send, Square, X, ShieldAlert, Loader2 } from 'lucide-react';
import { FridayOrb } from '@/components/fx/FridayOrb';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useFriday } from '@/hooks/useFriday';
import { isStarting, orbState, statusLine, type FridayState } from '@/lib/friday';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  'Open Calculator and multiply 25 by 4',
  'Open Notepad and type a short to-do list',
  'Look at my screen and tell me what is open',
];

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function Countdown({ at, ms }: { at: number; ms: number }) {
  const [left, setLeft] = useState(ms);
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, ms - (Date.now() - at))), 250);
    return () => clearInterval(id);
  }, [at, ms]);
  return <span className="tabular-nums">{Math.ceil(left / 1000)}s</span>;
}

function connTone(s: FridayState): 'live' | 'warn' | 'error' | 'neutral' {
  if (s.conn === 'ready') return 'live';
  if (s.conn === 'denied') return 'error';
  if (s.conn === 'offline') return 'warn';
  return 'neutral';
}

function Offline({ state, now, onStart, onRetry }: { state: FridayState; now: number; onStart: () => void; onRetry: () => void }) {
  const denied = state.conn === 'denied';
  const starting = isStarting(state, now);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--fill)]/60 p-5 text-center backdrop-blur"
    >
      {denied ? (
        <p className="text-sm text-[var(--ink-2)]">Friday was not allowed on the PC. Allow this page in the dialog to use Friday mode.</p>
      ) : starting ? (
        <p className="flex items-center justify-center gap-2 text-sm text-[var(--ink-2)]">
          <Loader2 className="animate-spin" /> Starting Friday on your PC… if the browser asks, choose Open.
        </p>
      ) : (
        <div className="space-y-1.5 text-sm">
          <p className="text-[var(--ink-2)]">Friday runs on your PC because it moves the mouse and reads the screen.</p>
          <p className="text-[var(--ink-3)]">
            Press Start. First time only: run <code className="rounded bg-[var(--fill)] px-1">backend\friday\run.bat</code> once. After that it starts
            by itself when you sign in.
          </p>
        </div>
      )}
      {!starting && (
        <div className="mt-4 flex justify-center gap-2">
          {!denied && (
            <Button size="sm" onClick={onStart}>
              <Play /> Start Friday
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {denied ? 'Ask again' : 'Retry now'}
          </Button>
        </div>
      )}
    </motion.div>
  );
}

const LABEL: Record<string, string> = { task: 'You', you: 'Heard', said: 'Friday', done: 'Done', stopped: 'Stopped' };

export function FridayView({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const f = useFriday(true);
  const { state } = f;
  const [text, setText] = useState('');
  const ready = state.conn === 'ready';
  const now = useNow(state.conn === 'offline');
  const orb = orbState(state);

  const submit = () => {
    if (f.runTask(text)) setText('');
  };

  return (
    <TooltipProvider delayDuration={200}>
      <main className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {/* ambient glow behind the orb */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[60%] opacity-70"
          style={{ background: 'radial-gradient(60% 60% at 50% 30%, rgba(47,107,255,0.22), transparent 70%)' }}
        />

        <header className="fx-header relative z-10 flex h-16 flex-shrink-0 items-center gap-3 px-3 sm:px-5">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={onToggleSidebar} aria-label="Toggle sidebar">
            <Menu />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold leading-none text-[var(--ink)]">Friday</h1>
            <p className="fx-label mt-1 truncate leading-none !tracking-[0.16em]">Your PC, by voice or text</p>
          </div>
          <Badge tone={connTone(state)}>
            <span className={cn('size-1.5 rounded-full bg-current', ready && 'animate-pulse')} />
            {ready ? `Connected${state.version ? ` · ${state.version}` : ''}` : statusLine(state, now)}
          </Badge>
          <AnimatePresence>
            {ready && state.running && (
              <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => (state.paused ? f.resume() : f.pause())}>
                  {state.paused ? <Play /> : <Pause />} {state.paused ? 'Resume' : 'Pause'}
                </Button>
                <Button size="sm" variant="destructive" onClick={f.stop}>
                  <Square /> Stop
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        <div className="relative z-10 min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-5 px-4 pb-6 pt-4">
            <motion.div animate={{ scale: state.running ? 1.06 : 1 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }}>
              <FridayOrb state={orb} size={230} />
            </motion.div>

            <div className="text-center">
              <AnimatePresence mode="wait">
                <motion.p
                  key={statusLine(state, now)}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="text-xl font-semibold tracking-tight text-[var(--ink)]"
                  aria-live="polite"
                >
                  {statusLine(state, now)}
                </motion.p>
              </AnimatePresence>
              {state.caption && ready && <p className="mx-auto mt-2 max-w-prose text-sm text-[var(--ink-3)]">{state.caption}</p>}
            </div>

            {!ready && <Offline state={state} now={now} onStart={f.start} onRetry={f.retry} />}

            <AnimatePresence>
              {state.error && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  role="alert"
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300"
                >
                  <span>{state.error}</span>
                  <button onClick={f.clearError} className="underline">
                    Dismiss
                  </button>
                </motion.div>
              )}

              {state.approval && (
                <motion.div
                  key={state.approval.id}
                  initial={{ opacity: 0, y: 12, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                  role="alertdialog"
                  aria-label="Friday needs your approval"
                  className="w-full rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 shadow-lg shadow-amber-500/5 backdrop-blur"
                >
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="mt-0.5 size-5 flex-shrink-0 text-amber-300" />
                    <div className="min-w-0 flex-1 space-y-3">
                      <p className="text-sm text-[var(--ink)]">{state.approval.text}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" onClick={() => f.approve(state.approval!.id, true)}>
                          <Check /> Allow
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => f.approve(state.approval!.id, false)}>
                          <X /> Don&apos;t allow
                        </Button>
                        <span className="text-xs text-[var(--ink-3)]">
                          auto-declines in <Countdown at={state.approval.at} ms={state.approval.ms} />
                        </span>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {state.steps.length > 0 && (
              <ul className="w-full space-y-1.5 rounded-2xl border border-[var(--line)] bg-[var(--fill)]/40 p-3" aria-label="Steps">
                <AnimatePresence initial={false}>
                  {state.steps.map((s, i) => (
                    <motion.li
                      key={`${i}-${s.text}`}
                      layout
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-center gap-2.5 text-sm text-[var(--ink-2)]"
                    >
                      <span
                        className={cn(
                          'flex size-5 flex-shrink-0 items-center justify-center rounded-full',
                          s.state === 'ok' && 'bg-emerald-400/15 text-emerald-300',
                          s.state === 'failed' && 'bg-red-400/15 text-red-300',
                          s.state === 'running' && 'bg-[var(--fill)] text-[var(--ink-3)]'
                        )}
                      >
                        {s.state === 'ok' ? <Check className="size-3" /> : s.state === 'failed' ? <X className="size-3" /> : <Loader2 className="size-3 animate-spin" />}
                      </span>
                      <span className="truncate">{s.text}</span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}

            {ready && !state.running && state.log.length === 0 && (
              <div className="flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s, i) => (
                  <motion.button
                    key={s}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.08 * i }}
                    whileHover={{ y: -2 }}
                    onClick={() => f.runTask(s)}
                    className="rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs text-[var(--ink-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--ink)]"
                  >
                    {s}
                  </motion.button>
                ))}
              </div>
            )}

            {state.log.length > 0 && (
              <div className="w-full space-y-2.5 border-t border-[var(--line)] pt-4" aria-label="History">
                {state.log.slice(-12).map((l, i) => (
                  <p key={`${l.at}-${i}`} className="text-sm">
                    <span className="fx-label mr-2 !tracking-[0.12em]">{LABEL[l.kind] ?? l.kind}</span>
                    <span className="text-[var(--ink-2)]">{l.text}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="relative z-10 flex-shrink-0 px-3 pb-4 sm:px-5"
        >
          <div className="mx-auto flex max-w-2xl items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--base)]/90 py-1.5 pl-5 pr-1.5 shadow-xl shadow-black/20 backdrop-blur focus-within:border-[var(--accent)]/60">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!ready}
              maxLength={2000}
              placeholder={ready ? (state.running && !state.voice ? 'Add a correction for Friday…' : 'Ask Friday to do something on your PC…') : 'Friday is not connected'}
              aria-label="Task for Friday"
              className="min-w-0 flex-1 bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--ink-4)]"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant={state.voice ? 'default' : 'secondary'}
                  disabled={!ready}
                  onClick={() => f.setVoice(!state.voice)}
                  aria-pressed={state.voice}
                  aria-label={state.voice ? 'End voice session' : 'Start voice session'}
                  className={cn(state.voice && 'animate-pulse')}
                >
                  <Mic />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{state.voice ? 'End voice session' : 'Talk to Friday'}</TooltipContent>
            </Tooltip>
            <Button type="submit" disabled={!ready || !text.trim()}>
              <Send /> Run
            </Button>
          </div>
        </form>
      </main>
    </TooltipProvider>
  );
}
