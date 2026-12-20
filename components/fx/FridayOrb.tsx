'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import { FridayCloud } from '@/components/fx/FridayCloud';
import type { OrbState } from '@/lib/friday';

const Orb3D = dynamic(() => import('@/components/fx/FridayOrb3D'), { ssr: false });

function webglOk(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Friday's orb: three.js scene when WebGL is available (and motion is allowed), the 2D cloud otherwise. */
export function FridayOrb({ state, size = 220 }: { state: OrbState; size?: number }) {
  // 'pending' on the server and the first client render, then the real answer (no setState-in-effect).
  const mode = useSyncExternalStore(
    () => () => {},
    (): 'pending' | '3d' | '2d' => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      return !reduce && webglOk() ? '3d' : '2d';
    },
    () => 'pending' as const
  );

  return (
    <div style={{ width: size, height: size }} className="relative" role="img" aria-label={`Friday is ${state}`}>
      {mode === '3d' && <Orb3D state={state} />}
      {mode === '2d' && <FridayCloud state={state} size={size} />}
    </div>
  );
}
