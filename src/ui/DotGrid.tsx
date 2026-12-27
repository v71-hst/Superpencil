// The dotted canvas background (SuperWire's look). The dots belong to the world: they slide with a pan and spread
// with a zoom, and whenever they would get too dense or too sparse the spacing doubles or halves, so the screen always
// shows a calm grid of 18 to 36 px. The dots shrink as the grid tightens, so zoomed out it never looks heavy.
//
// Cost: one oversized tiled box under the Skia canvas, updated outside React. A pan only moves it (a compositor
// transform, no repaint); its tile size changes only on a zoom. Off: Zoom menu > Background dots (localStorage
// pen.dots = '0').
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { useStore } from '../editor/store';

const BASE = 24; // world units between dots at 100%
const listeners = new Set<() => void>();
let on = (() => {
  try {
    return localStorage.getItem('pen.dots') !== '0';
  } catch {
    return true;
  }
})();

export function dotsOn() {
  return on;
}

export function setDotsOn(v: boolean) {
  on = v;
  try {
    localStorage.setItem('pen.dots', v ? '1' : '0');
  } catch {
    // Storage blocked: the choice lasts for this session.
  }
  listeners.forEach(l => l());
}

/** Screen spacing for a zoom: the world step, doubled or halved into 18..36 px. */
export function dotStep(zoom: number) {
  let s = BASE * zoom;
  while (s < 18) s *= 2;
  while (s > 36) s /= 2;
  return s;
}

/** Dot radius in px for a spacing: 0.6 px on the tightest grid up to 1 px on the widest. */
export function dotRadius(step: number) {
  return 0.6 + ((step - 18) / 18) * 0.4;
}

export function DotGrid() {
  const shown = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => on,
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    let step = 0;
    const apply = (v: { x: number; y: number; zoom: number }) => {
      const el = ref.current;
      if (!el) return;
      const s = dotStep(v.zoom);
      if (s !== step) {
        step = s;
        el.style.backgroundSize = `${s}px ${s}px`;
        el.style.setProperty('--dot-r', `${dotRadius(s).toFixed(2)}px`);
        el.style.inset = `${-Math.ceil(s)}px`;
      }
      // Offset within one tile: the box is a tile larger on every side, so the shift never shows an edge.
      const ox = ((v.x % s) + s) % s;
      const oy = ((v.y % s) + s) % s;
      el.style.transform = `translate(${ox}px, ${oy}px)`;
    };
    apply(useStore.getState().view);
    return useStore.subscribe((st, prev) => {
      if (st.view !== prev.view) apply(st.view);
    });
  }, [shown]);
  return shown ? <div className="dot-grid" ref={ref} aria-hidden /> : null;
}
