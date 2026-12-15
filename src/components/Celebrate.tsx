import { useEffect, useRef, useState } from 'react';

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Number that counts up from 0 once (ease-out), or shows the final value at once with reduced motion. */
export function CountUp({ value, format, durationMs = 1100, delayMs = 0 }: {
  value: number; format: (n: number) => string; durationMs?: number; delayMs?: number;
}) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delayMs;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / durationMs));
      setShown(value * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs, delayMs]);
  // Land exactly on the real value (no float drift in the last frame).
  return <>{format(shown >= value ? value : shown)}</>;
}

const COLORS = ['#f5c542', '#f26a21', '#ffffff', '#38bdf8', '#34d399', '#f472b6'];

/**
 * One-off confetti burst over the page. Plays once per `onceKey` (remembered in this browser),
 * never with reduced motion. `big` throws more pieces (the viewer is on the podium).
 */
export function Confetti({ onceKey, big = false, delayMs = 900 }: { onceKey: string; big?: boolean; delayMs?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (reducedMotion()) return;
    try {
      if (localStorage.getItem(onceKey)) return;
    } catch {
      /* storage blocked: still play once for this view */
    }
    // Mark as played only when it actually starts (a StrictMode re-mount cancels the first timer).
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(onceKey, '1');
      } catch {
        /* ignore */
      }
      setOn(true);
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [onceKey, delayMs]);

  useEffect(() => {
    if (!on) return;
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth, H = window.innerHeight;
    c.width = W * dpr;
    c.height = H * dpr;
    ctx.scale(dpr, dpr);
    const n = big ? 170 : 90;
    const parts = Array.from({ length: n }, (_, i) => {
      const fromLeft = i % 2 === 0;
      return {
        x: fromLeft ? -10 : W + 10,
        y: H * (0.35 + Math.random() * 0.25),
        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 7),
        vy: -(7 + Math.random() * 8),
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 8,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        color: COLORS[i % COLORS.length],
      };
    });
    let raf = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      const age = now - t0;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = age > 2600 ? Math.max(0, 1 - (age - 2600) / 900) : 1;
      for (const p of parts) {
        p.vy += 0.28;
        p.vx *= 0.99;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
        ctx.restore();
      }
      if (age < 3500) raf = requestAnimationFrame(frame);
      else setOn(false);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [on, big]);

  if (!on) return null;
  return <canvas ref={ref} className="confetti" aria-hidden="true" />;
}
