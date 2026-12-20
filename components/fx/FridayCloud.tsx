'use client';

import { useEffect, useRef } from 'react';
import type { OrbState } from '@/lib/friday';

/** Scalloped cloud orb (Friday's mark), drawn on a canvas. Motion follows the agent state. */
export function FridayCloud({ state, size = 180 }: { state: OrbState; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      const st = stateRef.current;
      const c = size / 2;
      const busy = st === 'thinking' || st === 'acting' || st === 'connecting';
      const breathe = reduce ? 0 : Math.sin(t * (busy ? 3.2 : 1.4)) * (busy ? 0.03 : 0.018);
      const base = size * 0.34 * (1 + breathe);
      const spin = reduce ? 0 : st === 'thinking' ? t * 0.9 : st === 'connecting' ? t * 0.5 : 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      if (st === 'listening' && !reduce) {
        for (let i = 0; i < 3; i++) {
          const p = ((t * 0.7 + i / 3) % 1);
          ctx.beginPath();
          ctx.arc(c, c, base * (1.05 + p * 0.5), 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(75,152,255,${0.5 * (1 - p)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      const lobes = 8;
      const amp = 0.062;
      ctx.beginPath();
      for (let i = 0; i <= 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        const r = base * (1 + amp * Math.cos(lobes * a + spin * 2));
        const x = c + r * Math.cos(a + spin * 0.3);
        const y = c + r * Math.sin(a + spin * 0.3);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(c - base * 0.25, c - base * 0.3, base * 0.1, c, c, base * 1.1);
      g.addColorStop(0, '#a6ecff');
      g.addColorStop(0.35, '#4b98ff');
      g.addColorStop(0.7, '#2457f0');
      g.addColorStop(1, '#0a1966');
      ctx.fillStyle = g;
      ctx.shadowColor = 'rgba(47,107,255,0.45)';
      ctx.shadowBlur = size * 0.12;
      ctx.fill();
      ctx.shadowBlur = 0;

      // glyph
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = size * 0.035;
      if (st === 'done') {
        ctx.strokeStyle = '#7ff0d0';
        ctx.beginPath();
        ctx.moveTo(c - base * 0.3, c + base * 0.02);
        ctx.lineTo(c - base * 0.06, c + base * 0.26);
        ctx.lineTo(c + base * 0.34, c - base * 0.2);
        ctx.stroke();
      } else if (st === 'error') {
        ctx.strokeStyle = '#ff6b6b';
        ctx.beginPath();
        ctx.moveTo(c - base * 0.22, c - base * 0.22);
        ctx.lineTo(c + base * 0.22, c + base * 0.22);
        ctx.moveTo(c + base * 0.22, c - base * 0.22);
        ctx.lineTo(c - base * 0.22, c + base * 0.22);
        ctx.stroke();
      } else {
        const slide = st === 'acting' && !reduce ? Math.sin(t * 4) * base * 0.06 : 0;
        ctx.fillStyle = 'rgba(8,16,70,0.9)';
        ctx.beginPath();
        ctx.moveTo(c - base * 0.12 + slide, c - base * 0.22);
        ctx.lineTo(c + base * 0.26 + slide, c);
        ctx.lineTo(c - base * 0.12 + slide, c + base * 0.22);
        ctx.closePath();
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}
