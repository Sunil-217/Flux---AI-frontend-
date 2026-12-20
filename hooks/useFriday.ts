'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { FridayClient, fridayReducer, initialFridayState, launchFriday, type ClientMessage } from '@/lib/friday';

/** The Friday desktop app on this Windows PC. Connects while `active` is true. */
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
    dispatch({ type: 'reset' });
    const c = new FridayClient({
      onMessage: (msg) => dispatch({ type: 'server', msg }),
      onConn: (status) => dispatch({ type: 'conn', status }),
    });
    client.current = c;
    c.connect();
    const onVisible = () => document.visibilityState === 'visible' && c.wake();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      c.close();
      client.current = null;
    };
  }, [active]);

  const send = useCallback((m: ClientMessage) => client.current?.send(m) ?? false, []);

  return useMemo(
    () => ({
      state,
      runTask: (text: string) => {
        const ok = send({ type: 'task', text });
        if (ok) dispatch({ type: 'local_task', text });
        return ok;
      },
      stop: () => send({ type: 'stop' }),
      setVoice: (on: boolean) => send({ type: 'voice', on }),
      approve: (id: string, allow: boolean) => send({ type: 'approve', id, allow }),
      start,
      retry: () => {
        if (state.conn === 'denied') client.current?.forgetToken(); // otherwise keep the pairing
        client.current?.close();
        client.current?.connect();
      },
      clearError: () => dispatch({ type: 'clear_error' }),
    }),
    [state, send, start]
  );
}
