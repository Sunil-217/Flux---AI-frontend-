'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { FridayClient, fridayReducer, initialFridayState, launchFriday, START_WAIT_MS, type ClientMessage } from '@/lib/friday';

/** What to do the moment the app answers: run this text, or (null) listen to the microphone. */
type Request = { text: string | null };
/** A first connection also waits for the person to click Allow in the Friday window. */
const ALLOW_WAIT_MS = 65_000;

/** True when the user has told this browser not to let the site reach apps on this device. */
async function appsBlocked(): Promise<boolean> {
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const p = await navigator.permissions.query({ name: name as PermissionName });
      if (p.state === 'denied') return true;
    } catch {
      /* this browser has no such permission */
    }
  }
  return false;
}

/**
 * The Friday desktop app on this Windows PC, which works the mouse, keyboard and screen. Connects while `active` is true.
 * `control()` is the Run button: it starts the app if needed and hands it the request as soon as it answers.
 */
export function useFriday(active: boolean, onUnavailable: (request: Request | null) => void) {
  const [state, dispatch] = useReducer(fridayReducer, initialFridayState);
  const [blocked, setBlocked] = useState(false);
  const [queued, setQueued] = useState<Request | null>(null); // shown while the app starts
  const client = useRef<FridayClient | null>(null);
  const autoLaunched = useRef(false);
  const request = useRef<Request | null>(null);
  const deadline = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unavailable = useRef(onUnavailable);
  useEffect(() => {
    unavailable.current = onUnavailable;
  });

  const perform = useCallback((r: Request) => {
    const c = client.current;
    if (!c) return false;
    if (r.text === null) return c.send({ type: 'voice', on: true });
    const ok = c.send({ type: 'task', text: r.text });
    if (ok) dispatch({ type: 'local_task', text: r.text });
    return ok;
  }, []);

  const giveUpIn = useCallback((ms: number) => {
    clearTimeout(deadline.current);
    deadline.current = setTimeout(() => {
      const r = request.current;
      request.current = null;
      setQueued(null);
      unavailable.current(r);
      void appsBlocked().then(setBlocked); // only a hint for the message: some browsers say "denied" and still connect
    }, ms);
  }, []);

  const launch = useCallback(() => {
    launchFriday();
    dispatch({ type: 'launched' });
    client.current?.hurry();
    giveUpIn(START_WAIT_MS);
  }, [giveUpIn]);

  // Friday is not running: ask Windows to start it as soon as Friday mode opens.
  useEffect(() => {
    if (active && state.conn === 'offline' && !autoLaunched.current) {
      autoLaunched.current = true;
      launch();
    }
  }, [active, state.conn, launch]);

  useEffect(() => {
    if (!active) return;
    dispatch({ type: 'reset' });
    let wasReady = false;
    const c = new FridayClient({
      onMessage: (msg) => {
        dispatch({ type: 'server', msg });
        if (msg.type === 'welcome') {
          clearTimeout(deadline.current);
          setBlocked(false);
          const r = request.current;
          request.current = null;
          setQueued(null);
          if (r) perform(r);
        } else if (msg.type === 'pair_pending') giveUpIn(ALLOW_WAIT_MS);
        else if (msg.type === 'pair_denied') giveUpIn(0);
      },
      onConn: (status) => {
        dispatch({ type: 'conn', status });
        if (status === 'ready') wasReady = true;
        else if (status === 'offline' && wasReady) {
          wasReady = false; // Friday was closed: do not start it again by ourselves
          unavailable.current(null);
        }
      },
    });
    client.current = c;
    c.connect();
    const onVisible = () => document.visibilityState === 'visible' && c.wake();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(deadline.current);
      request.current = null;
      c.close();
      client.current = null;
    };
  }, [active, perform, giveUpIn]);

  const send = useCallback((m: ClientMessage) => client.current?.send(m) ?? false, []);

  return useMemo(
    () => ({
      state,
      blocked,
      queued,
      control: (text: string | null) => {
        if (state.conn === 'ready' && perform({ text })) return;
        request.current = { text };
        setQueued({ text });
        if (state.conn === 'pairing') return; // waiting for Allow: it runs right after
        if (state.conn === 'denied') client.current?.forgetToken();
        launch();
      },
      cancelRequest: () => {
        request.current = null;
        setQueued(null);
      },
      stop: () => send({ type: 'stop' }),
      approve: (id: string, allow: boolean) => send({ type: 'approve', id, allow }),
      clearError: () => dispatch({ type: 'clear_error' }),
    }),
    [state, blocked, queued, send, perform, launch]
  );
}
