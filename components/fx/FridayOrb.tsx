'use client';

import dynamic from 'next/dynamic';
import { useState, useSyncExternalStore } from 'react';
import { FridayCloud } from '@/components/fx/FridayCloud';
import type { OrbState } from '@/lib/friday';

const Orb3D = dynamic(() => import('@/components/fx/FridayOrb3D'), { ssr: false });

let webgl: boolean | null = null;

/** Checked once: every call would create another WebGL context, and past ~16 the browser kills the orb's own. */
function webglOk(): boolean {
  if (webgl === null) {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      webgl = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

/** Friday's orb: three.js scene when WebGL is available (and motion is allowed), the 2D cloud otherwise. */
export function FridayOrb({ state, size = 220 }: { state: OrbState; size?: number }) {
  const [lost, setLost] = useState(false); // the graphics driver dropped us (common on phones): use the 2D cloud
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
      {mode === '3d' && !lost && <Orb3D state={state} onLost={() => setLost(true)} />}
      {(mode === '2d' || lost) && <FridayCloud state={state} size={size} />}
    </div>
  );
}
