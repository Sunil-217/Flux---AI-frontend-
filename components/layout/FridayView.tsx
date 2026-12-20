'use client';

import { useEffect, useState } from 'react';
import { FridayCloud } from '@/components/fx/FridayCloud';
import { useFriday } from '@/hooks/useFriday';
import { orbState, statusLine, type FridayState } from '@/lib/friday';

const SUGGESTIONS = [
  'Open Calculator and multiply 25 by 4',
  'Open Notepad and type a short to-do list',
  'Take a look at my screen and tell me what is open',
];

function Countdown({ at, ms }: { at: number; ms: number }) {
  const [left, setLeft] = useState(ms);
  useEffect(() => {
    const id = setInterval(() => setLeft(Math.max(0, ms - (Date.now() - at))), 250);
    return () => clearInterval(id);
  }, [at, ms]);
  return <span className="tabular-nums">{Math.ceil(left / 1000)}s</span>;
}

function Offline({ state, onRetry }: { state: FridayState; onRetry: () => void }) {
  const denied = state.conn === 'denied';
  return (
    <div className="mx-auto max-w-md text-center space-y-3 text-sm text-[var(--ink-2)]">
      {denied ? (
        <p>Friday was not allowed on the PC. Allow this page in the dialog to use Friday mode.</p>
      ) : (
        <>
          <p>Friday runs on your PC (it moves the mouse and reads the screen), so the Friday app has to be open.</p>
          <p className="text-[var(--ink-3)]">
            Start it with <code className="px-1 rounded bg-[var(--fill)]">start-flux.bat</code> or{' '}
            <code className="px-1 rounded bg-[var(--fill)]">friday\run.bat</code>. The first time, click Allow in the
            dialog that appears on the PC.
          </p>
        </>
      )}
      <button onClick={onRetry} className="fx-press px-4 py-1.5 rounded-lg bg-[var(--fill-strong)] text-[var(--ink)] text-xs font-medium">
        {denied ? 'Ask again' : 'Retry now'}
      </button>
    </div>
  );
}

export function FridayView({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const f = useFriday(true);
  const { state } = f;
  const [text, setText] = useState('');
  const ready = state.conn === 'ready';

  const submit = () => {
    if (f.runTask(text)) setText('');
  };

  return (
    <main className="relative flex-1 flex flex-col h-full min-w-0 overflow-hidden">
      <header className="fx-header relative flex items-center gap-2 sm:gap-3 px-3 sm:px-4 h-16 flex-shrink-0">
        <button
          onClick={onToggleSidebar}
          className="md:hidden flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-lg text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--fill)]"
          aria-label="Toggle sidebar"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold leading-none text-[var(--ink)]">Friday</h1>
          <p className="fx-label mt-1 truncate leading-none !tracking-[0.16em]">
            {ready ? `Connected${state.version ? ` · ${state.version}` : ''}` : statusLine(state)}
          </p>
        </div>
        {ready && state.running && (
          <div className="flex items-center gap-2">
            <button onClick={() => (state.paused ? f.resume() : f.pause())} className="fx-press px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--fill)] text-[var(--ink)]">
              {state.paused ? 'Resume' : 'Pause'}
            </button>
            <button onClick={f.stop} className="fx-press px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 text-red-400">
              Stop
            </button>
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 py-8 flex flex-col items-center gap-6">
          <FridayCloud state={orbState(state)} size={170} />
          <div className="text-center">
            <p className="text-base font-medium text-[var(--ink)]" aria-live="polite">{statusLine(state)}</p>
            {state.caption && ready && (
              <p className="mt-1.5 text-sm text-[var(--ink-3)] max-w-prose">{state.caption}</p>
            )}
          </div>

          {!ready && <Offline state={state} onRetry={f.retry} />}

          {state.error && (
            <div role="alert" className="w-full rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex justify-between gap-3">
              <span>{state.error}</span>
              <button onClick={f.clearError} className="underline">Dismiss</button>
            </div>
          )}

          {state.approval && (
            <div role="alertdialog" aria-label="Friday needs your approval" className="w-full rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 space-y-3">
              <p className="text-sm text-[var(--ink)]">{state.approval.text}</p>
              <div className="flex items-center gap-2">
                <button onClick={() => f.approve(state.approval!.id, true)} className="fx-press px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium">
                  Allow
                </button>
                <button onClick={() => f.approve(state.approval!.id, false)} className="fx-press px-4 py-1.5 rounded-lg bg-[var(--fill)] text-[var(--ink)] text-xs font-medium">
                  Don&apos;t allow
                </button>
                <span className="text-xs text-[var(--ink-3)]">
                  auto-declines in <Countdown at={state.approval.at} ms={state.approval.ms} />
                </span>
              </div>
            </div>
          )}

          {state.steps.length > 0 && (
            <ul className="w-full space-y-1.5" aria-label="Steps">
              {state.steps.map((s, i) => (
                <li key={i} className="flex items-center gap-2 text-sm text-[var(--ink-2)]">
                  <span
                    className={`w-4 text-center ${s.state === 'ok' ? 'text-emerald-400' : s.state === 'failed' ? 'text-red-400' : 'text-[var(--ink-4)]'}`}
                    aria-hidden="true"
                  >
                    {s.state === 'ok' ? '✓' : s.state === 'failed' ? '✕' : '•'}
                  </span>
                  <span className="truncate">{s.text}</span>
                </li>
              ))}
            </ul>
          )}

          {ready && !state.running && state.log.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => f.runTask(s)} className="fx-press px-3 py-1.5 rounded-full border border-[var(--line)] text-xs text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--fill)]">
                  {s}
                </button>
              ))}
            </div>
          )}

          {state.log.length > 0 && (
            <div className="w-full space-y-2 border-t border-[var(--line)] pt-4" aria-label="History">
              {state.log.slice(-12).map((l, i) => (
                <p key={i} className="text-sm">
                  <span className="fx-label mr-2 !tracking-[0.12em]">{l.kind === 'task' ? 'You' : l.kind === 'you' ? 'Heard' : l.kind === 'said' ? 'Friday' : l.kind === 'done' ? 'Done' : 'Stopped'}</span>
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
        className="flex-shrink-0 px-3 sm:px-4 pb-4"
      >
        <div className="mx-auto max-w-2xl flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--base)] pl-4 pr-1.5 py-1.5">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={!ready}
            maxLength={2000}
            placeholder={ready ? (state.running && !state.voice ? 'Add a correction for Friday…' : 'Ask Friday to do something on your PC…') : 'Friday is not connected'}
            aria-label="Task for Friday"
            className="flex-1 min-w-0 bg-transparent outline-none text-sm text-[var(--ink)] placeholder:text-[var(--ink-4)]"
          />
          <button
            type="button"
            disabled={!ready}
            onClick={() => f.setVoice(!state.voice)}
            aria-pressed={state.voice}
            aria-label={state.voice ? 'End voice session' : 'Start voice session'}
            className={`fx-press w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-40 ${state.voice ? 'bg-[var(--accent)] text-white' : 'bg-[var(--fill)] text-[var(--ink-2)]'}`}
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 14a3 3 0 003-3V6a3 3 0 10-6 0v5a3 3 0 003 3zm5-3a5 5 0 01-10 0m5 5v4" /></svg>
          </button>
          <button
            type="submit"
            disabled={!ready || !text.trim()}
            className="fx-press px-4 h-9 rounded-full bg-[var(--accent)] text-white text-xs font-medium disabled:opacity-40"
          >
            Run
          </button>
        </div>
      </form>
    </main>
  );
}
