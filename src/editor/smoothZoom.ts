// Smooth zoom. A mouse wheel reports whole notches (100 px each on Windows); jumping straight to the next zoom level
// on every notch made zooming feel like stairs and made it hard to stop where you wanted. Instead every input moves a
// TARGET zoom, and the view glides to it a little each screen refresh, around the point under the pointer (re-read on
// every step, so moving the mouse mid-glide zooms towards where it is now). Touchpads and pinches already send many
// small steps, so by default they are applied as they come. Everything about it is a setting (Settings dialog).
import { useSyncExternalStore } from 'react';
import { useStore } from './store';
import { canvasRect, markUserViewChange } from './ops';

export type ZoomSettings = {
  /** 0 = no glide (instant), 1 = very soft. */
  smoothness: number;
  /** How much one mouse-wheel notch zooms: 0.15 = 15%. */
  wheelStep: number;
  /** Touchpad / pinch sensitivity, 1 = normal. */
  trackpadSpeed: number;
  /** Glide touchpad zooming too (off: applied as it comes, which is already smooth). */
  smoothTrackpad: boolean;
  /** Ctrl+Shift+wheel divides the step by this, for fine adjustment. */
  fineFactor: number;
  /** Zoom towards the pointer, or towards the middle of the canvas. */
  anchor: 'pointer' | 'center';
  /** The plain mouse wheel zooms (Ctrl+wheel then pans) instead of the other way round. */
  wheelZooms: boolean;
  /** Z + drag (or Ctrl+Space + drag) zoom speed, 1 = normal. */
  dragSpeed: number;
};

export const ZOOM_DEFAULTS: ZoomSettings = {
  smoothness: 0.5,
  wheelStep: 0.15,
  trackpadSpeed: 1,
  smoothTrackpad: false,
  fineFactor: 4,
  anchor: 'pointer',
  wheelZooms: false,
  dragSpeed: 1,
};

const KEY = 'pen.zoomSettings';
const MIN = 0.02;
const MAX = 256;

let settings: ZoomSettings = load();
const listeners = new Set<() => void>();

function load(): ZoomSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') return { ...ZOOM_DEFAULTS, ...raw };
  } catch {
    /* private window or bad value: defaults */
  }
  return { ...ZOOM_DEFAULTS };
}

export function zoomSettings() {
  return settings;
}

export function setZoomSettings(patch: Partial<ZoomSettings>) {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* not saved; still applies until reload */
  }
  for (const l of listeners) l();
}

export function useZoomSettings() {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => settings,
  );
}

const clampZoom = (z: number) => Math.max(MIN, Math.min(MAX, z));

/** Sets the zoom keeping the world point under (px, py) (client coordinates) where it is. */
function zoomAround(zoom: number, px: number, py: number) {
  const { view } = useStore.getState();
  const c = canvasRect();
  const wx = (px - c.left - view.x) / view.zoom;
  const wy = (py - c.top - view.y) / view.zoom;
  markUserViewChange();
  useStore.getState().setView({ zoom, x: px - c.left - wx * zoom, y: py - c.top - wy * zoom });
  lastSet = zoom;
}

// ---- the glide ----
let target = 0;
let anchorX = 0;
let anchorY = 0;
let lastSet = 0;
let raf = 0;
let lastT = 0;

export function zoomAnimating() {
  return raf !== 0;
}

/** Stops a glide where it is (the view was changed some other way: zoom to fit, a drag-zoom...). */
export function stopZoomGlide() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function step(t: number) {
  const { zoom } = useStore.getState().view;
  // Something else changed the zoom since our last step: it wins.
  if (Math.abs(zoom - lastSet) > 1e-9 * zoom) return stopZoomGlide();
  const dt = Math.min(64, Math.max(1, t - lastT));
  lastT = t;
  const gap = Math.log(target / zoom);
  if (Math.abs(gap) < 0.004) {
    zoomAround(target, anchorX, anchorY);
    raf = 0;
    return;
  }
  // Time constant: smoothness 0.5 -> 100 ms, 1 -> 185 ms. Each step covers the same share of what is left (ease-out).
  const tau = 15 + settings.smoothness * 170;
  const k = 1 - Math.exp(-dt / tau);
  zoomAround(clampZoom(zoom * Math.exp(gap * k)), anchorX, anchorY);
  raf = requestAnimationFrame(step);
}

function anchorFor(cx?: number, cy?: number) {
  const c = canvasRect();
  if (settings.anchor === 'center' || cx === undefined || cy === undefined) return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  return { x: cx, y: cy };
}

/** Zoom by `factor` around a point, gliding unless `instant` (or smoothness is 0). */
export function smoothZoomBy(factor: number, cx?: number, cy?: number, instant = false) {
  const { zoom } = useStore.getState().view;
  const a = anchorFor(cx, cy);
  anchorX = a.x;
  anchorY = a.y;
  // Keep adding to a glide that is under way, so fast scrolling adds up instead of restarting from where it is.
  const base = raf && Math.abs(zoom - lastSet) <= 1e-9 * zoom ? target : zoom;
  target = clampZoom(base * factor);
  if (instant || settings.smoothness <= 0.001) {
    stopZoomGlide();
    zoomAround(target, anchorX, anchorY);
    return;
  }
  if (!raf) {
    lastSet = zoom;
    lastT = performance.now();
    raf = requestAnimationFrame(step);
  }
}

/** Glide to an exact zoom (keyboard 0 = 100%, etc.). */
export function smoothZoomTo(zoom: number, cx?: number, cy?: number) {
  const cur = useStore.getState().view.zoom;
  stopZoomGlide();
  smoothZoomBy(zoom / cur, cx, cy);
}

/** A mouse-wheel notch (as opposed to a touchpad's or a pinch's many small steps). */
export function isWheelNotch(e: WheelEvent) {
  const dy = e.deltaY || (e.shiftKey ? e.deltaX : 0);
  return e.deltaMode === 1 || e.deltaMode === 2 || (Math.abs(dy) >= 40 && Number.isInteger(dy));
}

/**
 * A wheel event that should zoom (Ctrl+wheel, a pinch, or the plain wheel when "wheel zooms" is on). Mouse notches
 * become fixed steps that glide; touchpad deltas are applied as they come unless "smooth touchpad" is on.
 */
export function wheelZoom(e: WheelEvent, cx: number, cy: number) {
  const fine = e.shiftKey && (e.ctrlKey || e.metaKey);
  // Shift turns vertical wheel movement into horizontal on some systems.
  const dy = e.deltaY || (e.shiftKey ? e.deltaX : 0);
  if (!dy) return;
  const notch = isWheelNotch(e);
  if (notch) {
    const notches = e.deltaMode === 1 ? dy / 3 : e.deltaMode === 2 ? dy : dy / 100;
    const stepSize = settings.wheelStep / (fine ? settings.fineFactor : 1);
    const factor = Math.pow(1 + stepSize, -notches);
    smoothZoomBy(Math.min(4, Math.max(0.25, factor)), cx, cy);
    return;
  }
  const factor = Math.exp(-dy * 0.0035 * settings.trackpadSpeed / (fine ? settings.fineFactor : 1));
  smoothZoomBy(Math.min(4, Math.max(0.25, factor)), cx, cy, !settings.smoothTrackpad);
}

/** Drag zoom (Z + drag, Ctrl+Space + drag): right or up zooms in, around where the drag started. */
export function dragZoomFactor(dx: number, dy: number) {
  return Math.exp((dx - dy) * 0.006 * settings.dragSpeed);
}

export function dragZoomTo(zoom: number, cx: number, cy: number) {
  stopZoomGlide();
  zoomAround(clampZoom(zoom), cx, cy);
}
