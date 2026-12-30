'use client';
import { useEffect } from 'react';

// Every gallery tile answers the pointer: it tilts toward it, the object lifts off the plinth,
// and a soft light follows the finger. One listener for the whole page; nothing on touch-only
// screens or when reduced motion is asked for.
export default function TiltTiles() {
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let current: HTMLElement | null = null;
    let raf = 0;
    let last: PointerEvent | null = null;
    const apply = () => {
      raf = 0;
      if (!current || !last) return;
      const r = current.getBoundingClientRect();
      const x = (last.clientX - r.left) / r.width, y = (last.clientY - r.top) / r.height;
      const k = current.classList.contains('big') ? 4 : 7;
      current.style.setProperty('--ry', `${(x - 0.5) * k}deg`);
      current.style.setProperty('--rx', `${(0.5 - y) * k}deg`);
      current.style.setProperty('--mx', `${x * 100}%`);
      current.style.setProperty('--my', `${y * 100}%`);
    };
    const reset = (el: HTMLElement) => {
      el.classList.remove('tilting');
      el.style.removeProperty('--rx'); el.style.removeProperty('--ry');
    };
    const move = (e: PointerEvent) => {
      const el = (e.target as HTMLElement)?.closest?.('.tile') as HTMLElement | null;
      if (el !== current) {
        if (current) reset(current);
        current = el;
        current?.classList.add('tilting');
      }
      last = e;
      if (current && !raf) raf = requestAnimationFrame(apply);
    };
    const leave = () => { if (current) reset(current); current = null; };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerleave', leave);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
