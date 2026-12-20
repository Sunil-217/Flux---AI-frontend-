'use client';

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Menu, Mic, Pause, Play, Send, Square, X, ShieldAlert, Loader2 } from 'lucide-react';
import { FridayOrb } from '@/components/fx/FridayOrb';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useFriday } from '@/hooks/useFriday';
import { LinkForm, PcPicker } from '@/components/friday/RemotePc';
import { useDictation } from '@/hooks/useDictation';
import { useFridayDevices } from '@/hooks/useFridayDevices';
import { useIsMobile } from '@/hooks/useIsMobile';
import { isStarting, orbState, statusLine, type FridayState, type RemoteTarget } from '@/lib/friday';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  'Open Calculator and multiply 25 by 4',
  'Open Notepad and type a short to-do list',
  'Look at my screen and tell me what is open',
];

/** Friday itself only runs on Windows. Everything else (phones, tablets, Macs, Linux) uses a linked PC. */
function isWindowsPc(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT/.test(navigator.userAgent);
}

const SPEECH_LANGS = [
  ['en-IN', 'EN'],
  ['ta-IN', 'தமிழ்'],
  ['hi-IN', 'हिन्दी'],
] as const;
const SPEECH_LANG_KEY = 'close_ai_friday_lang';

function savedLang(): string {
  try {
    return localStorage.getItem(SPEECH_LANG_KEY) ?? 'en-IN';
  } catch {
    return 'en-IN';
  }
}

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

function RemoteOffline({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--fill)]/60 p-5 text-center text-sm text-[var(--ink-2)] backdrop-blur"
    >
      <p>Turn on {name}, sign in to Windows and make sure Friday is running. This page connects by itself.</p>
      <Button size="sm" variant="secondary" className="mt-4 h-10" onClick={onRetry}>
        Retry now
      </Button>
    </motion.div>
  );
}

export function FridayView({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const [here] = useState(isWindowsPc);
  const pcs = useFridayDevices();
  // null = the default: this PC on Windows, otherwise the first linked PC that is on.
  const [picked, setPicked] = useState<number | 'here' | null>(null);
  const [linked, setLinked] = useState<RemoteTarget | null>(null); // the PC just linked, with its one-time code
  const [adding, setAdding] = useState(false);

  const list = pcs.devices;
  const auto = here ? 'here' : ((list?.find((d) => d.online) ?? list?.[0])?.id ?? null);
  const selected = picked !== null && (picked === 'here' || list?.some((d) => d.id === picked)) ? picked : auto;
  const pc = typeof selected === 'number' ? list?.find((d) => d.id === selected) : undefined;
  const remote = useMemo<RemoteTarget | null>(
    () => (typeof selected !== 'number' ? null : linked?.deviceId === selected ? linked : { deviceId: selected }),
    [selected, linked]
  );

  const f = useFriday(selected !== null, remote);
  const { state } = f;
  const isMobile = useIsMobile();
  const [text, setText] = useState('');
  const [lang, setLang] = useState(savedLang);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const runTask = f.runTask;
  const onSpoken = (t: string) => {
    if (runTask(t)) setText('');
  };
  const dictation = useDictation(setText, onSpoken, setVoiceError);
  const nothingLinked = selected === null && list !== null;
  const needLink = adding || nothingLinked || (pc !== undefined && state.conn === 'need_code');

  const link = async (code: string) => {
    const d = await pcs.link(code);
    setLinked({ deviceId: d.id, code });
    setPicked(d.id);
    setAdding(false);
  };
  const onMic = () => {
    setVoiceError(null);
    if (!pc) f.setVoice(!state.voice);
    else if (dictation.listening) dictation.stop();
    else dictation.start(lang);
  };
  const micOn = pc ? dictation.listening : state.voice;
  const line = (n: number) =>
    nothingLinked ? 'Use Friday from here' : selected === null ? (pcs.error ? 'Could not connect' : 'Loading your PCs…') : statusLine(state, n, pc?.name);
  const ready = selected !== null && state.conn === 'ready';
  const now = useNow(state.conn === 'offline');
  const orb = selected === null ? 'idle' : orbState(state);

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
          <Badge tone={selected === null ? 'neutral' : connTone(state)} className="min-w-0">
            <span className={cn('size-1.5 rounded-full bg-current', ready && 'animate-pulse')} />
            <span className="max-w-[34vw] truncate sm:max-w-none">
              {ready ? (pc ? pc.name : `Connected${state.version ? ` · ${state.version}` : ''}`) : nothingLinked ? 'Not linked' : line(now)}
            </span>
          </Badge>
          <AnimatePresence>
            {ready && state.running && (
              <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="max-sm:size-11 max-sm:p-0"
                  aria-label={state.paused ? 'Resume' : 'Pause'}
                  onClick={() => (state.paused ? f.resume() : f.pause())}
                >
                  {state.paused ? <Play /> : <Pause />} <span className="max-sm:hidden">{state.paused ? 'Resume' : 'Pause'}</span>
                </Button>
                <Button size="sm" variant="destructive" className="max-sm:size-11 max-sm:p-0" aria-label="Stop" onClick={f.stop}>
                  <Square /> <span className="max-sm:hidden">Stop</span>
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        <div className="relative z-10 min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-5 px-4 pb-6 pt-4">
            <motion.div animate={{ scale: state.running ? 1.06 : 1 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }}>
              <FridayOrb state={orb} size={isMobile ? 168 : 230} />
            </motion.div>

            <div className="text-center">
              <AnimatePresence mode="wait">
                <motion.p
                  key={line(now)}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="text-xl font-semibold tracking-tight text-[var(--ink)]"
                  aria-live="polite"
                >
                  {line(now)}
                </motion.p>
              </AnimatePresence>
              {state.caption && ready && <p className="mx-auto mt-2 max-w-prose text-sm text-[var(--ink-3)]">{state.caption}</p>}
            </div>

            {list !== null && !needLink && (
              <PcPicker
                devices={list}
                selected={selected}
                canUseHere={here}
                onSelect={(id) => setPicked(id)}
                onAdd={() => setAdding(true)}
                onRemove={(id) => void pcs.remove(id).catch(() => pcs.refresh())}
              />
            )}

            {needLink ? (
              <LinkForm
                key={adding ? 'add' : (pc?.id ?? 'first')}
                again={adding ? undefined : pc?.name}
                onLink={link}
                onCancel={adding ? () => setAdding(false) : undefined}
              />
            ) : selected === null ? (
              pcs.error && (
                <div className="text-center text-sm text-[var(--ink-3)]">
                  <p>{pcs.error}</p>
                  <Button size="sm" variant="secondary" className="mt-3 h-10" onClick={() => void pcs.refresh()}>
                    Retry
                  </Button>
                </div>
              )
            ) : pc ? (
              state.conn === 'offline' && <RemoteOffline name={pc.name} onRetry={f.retry} />
            ) : (
              !ready && <Offline state={state} now={now} onStart={f.start} onRetry={f.retry} />
            )}

            {voiceError && (
              <p role="alert" className="text-center text-xs text-amber-300">
                {voiceError}
              </p>
            )}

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
                        <Button size="sm" className="max-sm:h-11 max-sm:px-5" onClick={() => f.approve(state.approval!.id, true)}>
                          <Check /> Allow
                        </Button>
                        <Button size="sm" variant="secondary" className="max-sm:h-11" onClick={() => f.approve(state.approval!.id, false)}>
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

            {ready && state.steps.length > 0 && (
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
                    className="rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs max-sm:py-3 text-[var(--ink-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--ink)]"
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
          className="relative z-10 flex-shrink-0 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5"
        >
          {pc && ready && (
            <div className="mx-auto mb-2 flex max-w-2xl justify-center gap-1" role="group" aria-label="Voice language">
              {SPEECH_LANGS.map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  onClick={() => {
                    setLang(code);
                    try {
                      localStorage.setItem(SPEECH_LANG_KEY, code);
                    } catch {
                      /* private mode */
                    }
                  }}
                  className={cn(
                    'h-9 min-w-11 rounded-full px-3 text-xs transition-colors',
                    lang === code ? 'bg-[var(--fill-strong)] text-[var(--ink)]' : 'text-[var(--ink-3)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="mx-auto flex max-w-2xl items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--base)]/90 py-1.5 pl-5 pr-1.5 shadow-xl shadow-black/20 backdrop-blur focus-within:border-[var(--accent)]/60">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!ready}
              maxLength={2000}
              placeholder={
                !ready
                  ? 'Friday is not connected'
                  : dictation.listening
                    ? 'Listening…'
                    : state.running && !state.voice
                      ? 'Correct Friday…'
                      : isMobile
                        ? 'Ask Friday…'
                        : 'Ask Friday to do something on your PC…'
              }
              aria-label="Task for Friday"
              className="min-w-0 flex-1 bg-transparent text-base text-[var(--ink)] outline-none sm:text-sm placeholder:text-[var(--ink-4)]"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant={micOn ? 'default' : 'secondary'}
                  disabled={!ready}
                  onClick={onMic}
                  aria-pressed={micOn}
                  aria-label={pc ? (micOn ? 'Stop listening' : 'Speak a task') : micOn ? 'End voice session' : 'Start voice session'}
                  className={cn('max-sm:size-11', micOn && 'animate-pulse')}
                >
                  <Mic />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{micOn ? (pc ? 'Stop listening' : 'End voice session') : 'Talk to Friday'}</TooltipContent>
            </Tooltip>
            <Button type="submit" className="max-sm:size-11 max-sm:p-0" aria-label="Run" disabled={!ready || !text.trim()}>
              <Send /> <span className="max-sm:hidden">Run</span>
            </Button>
          </div>
        </form>
      </main>
    </TooltipProvider>
  );
}
