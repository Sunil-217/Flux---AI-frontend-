'use client';

import { useCallback, useEffect, useState } from 'react';
import { forgetRemoteToken } from '@/lib/friday';
import { apiError, linkFridayDevice, listFridayDevices, removeFridayDevice, type FridayDevice } from '@/services/api';

/** The PCs linked to this account. */
export function useFridayDevices() {
  const [devices, setDevices] = useState<FridayDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      listFridayDevices().then(
        (d) => {
          setDevices(d);
          setError(null);
        },
        (e) => setError(apiError(e, 'Could not load your PCs. Check the connection and try again.'))
      ),
    []
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const link = useCallback(
    async (code: string) => {
      const d = await linkFridayDevice(code);
      await refresh();
      return d;
    },
    [refresh]
  );

  const remove = useCallback(
    async (id: number) => {
      await removeFridayDevice(id);
      forgetRemoteToken(id);
      await refresh();
    },
    [refresh]
  );

  return { devices, error, refresh, link, remove };
}
