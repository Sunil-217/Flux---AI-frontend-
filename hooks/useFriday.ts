'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import {
  FridayClient,
  fridayReducer,
  initialFridayState,
  type ClientMessage,
} from '@/lib/friday';

/** Connects to the Friday companion on this PC while `active` is true (Friday mode is open). */
export function useFriday(active: boolean) {
  const [state, dispatch] = useReducer(fridayReducer, initialFridayState);
  const client = useRef<FridayClient | null>(null);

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
      retry: () => {
        client.current?.forgetToken();
        client.current?.close();
        client.current?.connect();
      },
      clearError: () => dispatch({ type: 'clear_error' }),
    }),
    [state, send]
  );
}
