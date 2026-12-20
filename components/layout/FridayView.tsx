'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, Check, ExternalLink, Loader2, Menu, Mic, MicOff, Play, ShieldAlert, Square, Timer, X } from 'lucide-react';
import { FridayOrb } from '@/components/fx/FridayOrb';
import { Button } from '@/components/ui/button';
import { useFriday } from '@/hooks/useFriday';
import { useFridayHere } from '@/hooks/useFridayHere';
import { useIsMobile } from '@/hooks/useIsMobile';
import { orbState, statusLine } from '@/lib/friday';
import { hereLine, hereOrb, type FridayHere } from '@/lib/fridayHere';
import { cn } from '@/lib/utils';

/** On Windows the Friday desktop app can work the mouse, keyboard and screen. Everywhere else Friday runs in this page. */
function isWindowsPc(): boolean {
  return typeof navigator !== 'undefined' && /Windows NT/.test(navigator.userAgent);
}

const LANGS = [
  ['en-IN', 'English'],
  ['ta-IN', 'தமிழ்'],
  ['hi-IN', 'हिन्दी'],
] as const;
const LANG_KEY = 'close_ai_friday_lang';
const MIC_KEY = 'close_ai_friday_mic';

function saved(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

/** Counts down to `until`. */
function Clock({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return <span className="tabular-nums">{s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`}</span>;
}

function Countdown({ at, ms }: { at: number; ms: number }) {
  const [left, setLeft] = useState(ms);
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, ms - (Date.now() - at))), 250);
    return () => clearInterval(id);
  }, [at, ms]);
  return <span className="tabular-nums">{Math.ceil(left / 1000)}s</span>;
}

export function FridayView({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const [windows] = useState(isWindowsPc);
  // On Windows the desktop app does the work. 'page' only after it could not be started or was refused.
  const [mode, setMode] = useState<'app' | 'page'>(windows ? 'app' : 'page');
  const [tried, setTried] = useState(false); // Run already tried to start the app and it did not come
  const [lang, setLang] = useState(() => saved(LANG_KEY, 'en-IN'));
  const [micPref] = useState(() => saved(MIC_KEY, 'on') === 'on');
  const [text, setText] = useState('');
  const isMobile = useIsMobile();

  const inPage = useRef<FridayHere | null>(null);
  const pc = useFriday(windows, (request) => {
    setMode('page');
    if (!request) return;
    setTried(true);
    if (request.text === null) inPage.current?.wake();
    else void inPage.current?.ask(request.text);
  });
  const { state } = pc;
  const desktop = windows && state.conn === 'ready';
  const starting = windows && !desktop && mode === 'app';
  const { state: here, friday } = useFridayHere(!desktop && !starting, lang, micPref);
  useEffect(() => {
    inPage.current = friday;
  }, [friday]);

  // A typed task leaves the session open for the next one, but Friday is not doing anything.
  const working = state.running && (state.voice || (state.phase !== 'finished' && state.phase !== 'failed'));
  const busy = desktop ? working : starting ? pc.queued !== null : here.phase !== 'idle';
  const last = state.log[state.log.length - 1];
  const line = desktop
    ? !state.running && last && last.kind !== 'task' && last.kind !== 'you'
      ? last.text
      : statusLine(state)
    : starting
      ? state.conn === 'pairing'
        ? statusLine(state)
        : 'Starting Friday on this PC…'
      : hereLine(here);
  const caption = starting && pc.queued ? (pc.queued.text ? `Next: ${pc.queued.text}` : 'Then say what to do.') : desktop ? (state.running ? state.caption : '') : here.phase === 'thinking' ? here.heard : '';
  const error = desktop ? state.error : here.error;

  /** One button, one meaning: Friday takes over now. With text it does that; without, it listens. */
  const run = (t: string | null) => {
    if (windows && (desktop || !tried)) {
      if (!desktop) setMode('app');
      pc.control(t);
    } else if (t) void friday.ask(t);
    else friday.wake();
    setText('');
  };
  const onRun = () => {
    if (!busy) run(text.trim() || null);
    else if (desktop) pc.stop();
    else if (starting) pc.cancelRequest();
    else friday.stop();
  };

  return (
    <main className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70"
        style={{ background: 'radial-gradient(50% 45% at 50% 38%, rgba(47,107,255,0.2), transparent 70%)' }}
      />

      <header className="relative z-10 flex h-16 flex-shrink-0 items-center gap-2 px-3 sm:px-5">
        <Button variant="ghost" size="icon" className="max-sm:size-11 md:hidden" onClick={onToggleSidebar} aria-label="Toggle sidebar">
          <Menu />
        </Button>
        <span className="flex-1" />
        {!desktop && !starting && (
          <>
            <select
              value={lang}
              onChange={(e) => {
                setLang(e.target.value);
                save(LANG_KEY, e.target.value);
              }}
              aria-label="Language you speak"
              className="h-11 rounded-full border border-[var(--line)] bg-[var(--base)] px-3 text-sm text-[var(--ink-2)] outline-none focus-visible:border-[var(--accent)] sm:h-9"
            >
              {LANGS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              size="icon"
              className="max-sm:size-11"
              aria-pressed={here.mic}
              aria-label={here.mic ? 'Turn the microphone off' : 'Turn the microphone on'}
              title={here.mic ? 'Listening for “Friday”. Click to turn the microphone off.' : 'The microphone is off'}
              onClick={() => {
                friday.setMic(!here.mic);
                save(MIC_KEY, here.mic ? 'off' : 'on');
              }}
            >
              {here.mic ? <Mic className="text-emerald-300" /> : <MicOff />}
            </Button>
          </>
        )}
      </header>

      <div className="relative z-10 min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-xl flex-col items-center justify-center gap-5 px-4 py-4">
          <motion.div animate={{ scale: busy ? 1.06 : 1 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }}>
            <FridayOrb state={desktop ? orbState(state) : starting ? 'connecting' : hereOrb(here)} size={isMobile ? 180 : 230} />
          </motion.div>

          <div className="text-center">
            <h1 className="text-4xl font-semibold tracking-tight text-[var(--ink)] sm:text-5xl">Friday</h1>
            <p className="mx-auto mt-3 max-w-prose text-base text-[var(--ink-2)]" aria-live="polite">
              {line}
            </p>
            {caption && <p className="mx-auto mt-1.5 max-w-prose text-sm text-[var(--ink-3)]">{caption}</p>}
          </div>

          <Button
            size="lg"
            variant={busy ? 'secondary' : 'default'}
            className="h-14 min-w-44 rounded-full text-base"
            onClick={onRun}
          >
            {busy ? <Square /> : <Play />} {busy ? 'Stop' : 'Run'}
          </Button>

          {!desktop && here.tap && (
            <div className="space-y-2 text-center">
              <Button asChild size="lg" variant="secondary" className="h-12 rounded-full">
                <a href={here.tap.url} target="_blank" rel="noopener noreferrer" onClick={() => friday.tapped()}>
                  <ExternalLink /> Open {here.tap.label}
                </a>
              </Button>
              <p className="text-xs text-[var(--ink-3)]">Allow pop-ups for this site and Friday opens it without this tap.</p>
            </div>
          )}

          {!desktop && here.timerEnds !== null && (
            <div className="flex items-center gap-2 rounded-full border border-[var(--line)] py-1 pl-4 pr-1 text-sm text-[var(--ink-2)]">
              <Timer className="size-4" /> <Clock until={here.timerEnds} />
              <Button size="icon" variant="ghost" className="max-sm:size-11" aria-label="Cancel timer" onClick={() => friday.clearTimer()}>
                <X />
              </Button>
            </div>
          )}

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="alert"
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300"
              >
                <span>{error}</span>
                <button onClick={() => (desktop ? pc.clearError() : friday.clearError())} className="underline">
                  Dismiss
                </button>
              </motion.div>
            )}

              {desktop && state.approval && (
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
                        <Button size="sm" className="max-sm:h-11 max-sm:px-5" onClick={() => pc.approve(state.approval!.id, true)}>
                          <Check /> Allow
                        </Button>
                        <Button size="sm" variant="secondary" className="max-sm:h-11" onClick={() => pc.approve(state.approval!.id, false)}>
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

          {desktop && state.running && state.steps.length > 0 && (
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

          {windows && !desktop && !starting && (
            <div className="space-y-2 text-center text-sm text-[var(--ink-3)]">
              <p className="mx-auto max-w-prose">
                {pc.blocked
                  ? 'This browser blocks Friday on this PC. Click the icon left of the address, allow “Apps on device”, then try again.'
                  : state.conn === 'denied'
                    ? 'Friday was not allowed to control this PC. Try again and click Allow in the Friday window.'
                    : 'The Friday app is not running, so Friday can only answer and open sites here, not control this PC.'}
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setTried(false);
                  setMode('app');
                  pc.control(null);
                }}
              >
                Try again
              </Button>
            </div>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) run(text.trim());
        }}
        className="relative z-10 flex-shrink-0 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5"
      >
        <div className="mx-auto flex max-w-xl items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--base)]/90 py-1.5 pl-5 pr-1.5 backdrop-blur focus-within:border-[var(--accent)]/60">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            placeholder="Or type here"
            aria-label="Type a request for Friday"
            className="min-w-0 flex-1 bg-transparent text-base text-[var(--ink)] outline-none placeholder:text-[var(--ink-4)] sm:text-sm"
          />
          <Button type="submit" size="icon" variant="secondary" className={cn('max-sm:size-11', !text.trim() && 'opacity-50')} aria-label="Send" disabled={!text.trim()}>
            <ArrowUp />
          </Button>
        </div>
      </form>
    </main>
  );
}
