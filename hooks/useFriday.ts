'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import {
  FridayClient,
  fridayReducer,
  initialFridayState,
  launchFriday,
  remoteSocketUrl,
  type ClientMessage,
  type RemoteTarget,
} from '@/lib/friday';
import { API_BASE, getToken } from '@/services/api';

/**
 * Connects to Friday while `active` is true (Friday mode is open): the companion on this PC, or with `remote` a PC
 * linked to the account. Pass a new `remote` object to reconnect (for example after typing a code).
 */
export function useFriday(active: boolean, remote: RemoteTarget | null = null) {
  const [state, dispatch] = useReducer(fridayReducer, initialFridayState);
  const client = useRef<FridayClient | null>(null);
  const autoLaunched = useRef(false);

  const start = useCallback(() => {
    launchFriday();
    dispatch({ type: 'launched' });
  }, []);

  // Friday is not running: ask Windows to start it, once per visit. No .bat file needed.
  useEffect(() => {
    if (active && !remote && state.conn === 'offline' && !autoLaunched.current) {
      autoLaunched.current = true;
      start();
    }
  }, [active, remote, state.conn, start]);

  useEffect(() => {
    if (!active) return;
    dispatch({ type: 'reset' });
    const c = new FridayClient({
      ...(remote ? { url: remoteSocketUrl(API_BASE), remote: { ...remote, auth: getToken } } : {}),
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
  }, [active, remote]);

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
        if (state.conn === 'denied') client.current?.forgetToken(); // otherwise keep the pairing
        client.current?.close();
        client.current?.connect();
      },
      clearError: () => dispatch({ type: 'clear_error' }),
    }),
    [state, send, start]
  );
}
