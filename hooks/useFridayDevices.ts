'use client';

import { useEffect, useState } from 'react';
import { apiError, listFridayDevices, type FridayDevice } from '@/services/api';

const POLL_MS = 8000;

/** The PCs with Friday on this account. While `waiting`, looks again every few seconds so a PC that comes on is found. */
export function useFridayDevices(enabled: boolean, waiting: boolean) {
  const [devices, setDevices] = useState<FridayDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    const load = () =>
      listFridayDevices().then(
        (d) => {
          if (gone) return;
          setDevices(d);
          setError(null);
        },
        (e) => !gone && setError(apiError(e, 'Could not reach Flux. Check the connection.'))
      );
    void load();
    const id = waiting ? setInterval(() => void load(), POLL_MS) : undefined;
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [enabled, waiting]);

  return { devices, error };
}
