'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import {
  FridayClient,
  fridayReducer,
  initialFridayState,
  launchFriday,
  type ClientMessage,
} from '@/lib/friday';

/** Connects to the Friday companion on this PC while `active` is true (Friday mode is open). */
export function useFriday(active: boolean) {
  const [state, dispatch] = useReducer(fridayReducer, initialFridayState);
  const client = useRef<FridayClient | null>(null);
  const autoLaunched = useRef(false);

  const start = useCallback(() => {
    launchFriday();
    dispatch({ type: 'launched' });
  }, []);

  // Friday is not running: ask Windows to start it, once per visit. No .bat file needed.
  useEffect(() => {
    if (active && state.conn === 'offline' && !autoLaunched.current) {
      autoLaunched.current = true;
      start();
    }
  }, [active, state.conn, start]);

  useEffect(() => {
    if (!active) return;
    const c = new FridayClient({
      onMessage: (msg) => dispatch({ type: 'server', msg }),
      onConn: (status) => dispatch({ type: 'conn', status }),
    });
    client.current = c;
    c.connect();
    return () => {
      c.close();
      client.current = null;
    };
  }, [active]);

  const send = useCallback((m: ClientMessage) => client.current?.send(m) ?? false, []);

  return useMemo(
    () => ({
      state,
      runTask: (text: string) => {
        const t = text.trim();
        if (!t) return false;
        const ok = send({ type: 'task', text: t });
        if (ok) dispatch({ type: 'local_task', text: t });
        return ok;
      },
      stop: () => send({ type: 'stop' }),
      pause: () => send({ type: 'pause' }),
      resume: () => send({ type: 'resume' }),
      setVoice: (on: boolean) => send({ type: 'voice', on }),
      approve: (id: string, allow: boolean) => send({ type: 'approve', id, allow }),
      start,
      retry: () => {
        client.current?.forgetToken();
        client.current?.close();
        client.current?.connect();
      },
      clearError: () => dispatch({ type: 'clear_error' }),
    }),
    [state, send, start]
  );
}
