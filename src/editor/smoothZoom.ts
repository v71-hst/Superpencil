// The camera: every way the canvas view moves, on one animation loop with one set of settings.
//
// - ZOOM: each input moves a target zoom and the view glides to it around the point under the pointer (re-read every
//   step, so moving the mouse mid-glide zooms towards where it is now). Fast notches add up.
// - WHEEL PAN: a mouse wheel reports whole notches (100 px at once); those glide the same way. Touchpads already send
//   many small steps and are applied as they come.
// - DRAG PAN (Space / middle mouse / hand tool) follows the pointer exactly; let go while moving and the view coasts
//   and slows down (momentum), until any click or other input stops it.
// - FLIGHTS: zoom to fit, zoom to selection, zoom to a layer, 100%... travel to the new view instead of cutting to it.
// - ARROW KEYS with nothing selected pan the view (with a selection they still nudge it).
// Each part is a setting (Settings dialog, "Movement"). Anything else that changes the view mid-move (an agent, a
// benchmark, another zoom-to) wins: the loop notices the view is not where it left it and stops.
import { useSyncExternalStore } from 'react';
import { useStore } from './store';
import { canvasRect as measureCanvas, markUserViewChange } from './ops';
import { viewChangeSource } from './diagnostics';

export type ZoomSettings = {
  // ---- zoom ----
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
  // ---- pan ----
  /** Wheel scrolling glide: 0 = instant, 1 = very soft. */
  panSmoothness: number;
  /** Wheel / touchpad scroll distance, 1 = normal. */
  scrollSpeed: number;
  /** Coast after letting go of a drag-pan. */
  momentum: boolean;
  /** How far it coasts: 0 = stops almost at once, 1 = long glide. */
  momentumGlide: number;
  /** Arrow keys pan the view when nothing is selected, this many screen pixels (Shift: 4x). */
  arrowPan: number;
  // ---- flights ----
  /** Zoom to fit / selection / layer / 100%: travel time in ms (0 = cut straight there). */
  flyMs: number;
  /**
   * Classic movement: the way the canvas moved before 1.2.0, for slower PCs. Every input applies at once (no glide,
   * no coasting, no travelling), the wheel zooms about 40% a notch, and arrows only nudge. Fewest draws per second.
   */
  classic: boolean;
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
  panSmoothness: 0.4,
  scrollSpeed: 1,
  momentum: true,
  momentumGlide: 0.35,
  arrowPan: 60,
  flyMs: 320,
  classic: false,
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

// The canvas's box, measured once per input rather than on every animation step: measuring after the overlays have
// moved forces the browser to lay out the whole page first, which cost several ms a frame during a glide.
let rectCache: { r: DOMRect; t: number } | null = null;
function canvasRect(): DOMRect {
  const now = performance.now();
  if (!rectCache || now - rectCache.t > 500) rectCache = { r: measureCanvas(), t: now };
  return rectCache.r;
}
/** A new input: measure again (a panel may have opened since). */
function freshRect() {
  rectCache = null;
}
type View = { x: number; y: number; zoom: number };

// ---- the loop ----
let raf = 0;
let lastT = 0;
/** The view the loop last set: if the store's view differs, something else moved it and the loop stops. */
let lastSet: View | null = null;
// zoom glide
let zooming = false;
let target = 1;
let anchorX = 0;
let anchorY = 0;
// wheel-pan glide: view offset still to travel (screen px)
let panX = 0;
let panY = 0;
// momentum: px per ms
let velX = 0;
let velY = 0;
// flight
let flight: { from: View; to: View; t0: number; ms: number } | null = null;

export function zoomAnimating() {
  return raf !== 0;
}
export const cameraMoving = zoomAnimating;
// For test scripts: whether the view is still gliding, coasting or travelling.
if (typeof window !== 'undefined') (window as any).__penCamera = { moving: () => raf !== 0 };

/** Stops every movement where it is. */
export function stopCamera() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  zooming = false;
  panX = panY = velX = velY = 0;
  flight = null;
  lastSet = null;
}
export const stopZoomGlide = stopCamera;

const same = (a: View, b: View) => Math.abs(a.zoom - b.zoom) <= 1e-9 * a.zoom && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

function put(v: View, source: 'user' | 'zoomTo') {
  if (source === 'user') markUserViewChange();
  else viewChangeSource('zoomTo');
  useStore.getState().setView(v);
  lastSet = { ...v };
}

function kick() {
  if (raf) return;
  lastT = performance.now();
  lastSet = { ...useStore.getState().view };
  raf = requestAnimationFrame(step);
}

const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

function step(t: number) {
  raf = 0;
  const cur = useStore.getState().view;
  if (lastSet && !same(cur, lastSet)) return stopCamera();
  // Glides and coasting are worked out exactly for any step length, so a slow frame (a slow PC, a heavy design)
  // never stretches a move: it lands when it would have anyway. The cap only guards against a tab coming back
  // after a long pause.
  const dt = Math.min(250, Math.max(1, t - lastT));
  lastT = t;

  if (flight) {
    const p = Math.min(1, (t - flight.t0) / flight.ms);
    const e = easeInOut(p);
    const { from, to } = flight;
    // Zoom in log space; position by the world point at the middle of the canvas, so it travels in a straight line.
    const c = canvasRect();
    const mx = c.width / 2, my = c.height / 2;
    const z = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * e);
    const fx = (mx - from.x) / from.zoom, fy = (my - from.y) / from.zoom;
    const tx = (mx - to.x) / to.zoom, ty = (my - to.y) / to.zoom;
    const wx = fx + (tx - fx) * e, wy = fy + (ty - fy) * e;
    put(p >= 1 ? to : { zoom: z, x: mx - wx * z, y: my - wy * z }, 'zoomTo');
    if (p < 1) raf = requestAnimationFrame(step);
    else flight = null;
    return;
  }

  let { x, y, zoom } = cur;
  let more = false;

  if (zooming) {
    const gap = Math.log(target / zoom);
    let nz: number;
    if (Math.abs(gap) < 0.004) {
      nz = target;
      zooming = false;
    } else {
      // Time constant: smoothness 0.5 -> 100 ms, 1 -> 185 ms. Each step covers the same share of what is left.
      const k = 1 - Math.exp(-dt / (15 + settings.smoothness * 170));
      nz = clampZoom(zoom * Math.exp(gap * k));
      more = true;
    }
    const c = canvasRect();
    const ax = anchorX - c.left, ay = anchorY - c.top;
    x = ax - (ax - x) * (nz / zoom);
    y = ay - (ay - y) * (nz / zoom);
    zoom = nz;
  }

  if (panX || panY) {
    if (Math.abs(panX) < 0.5 && Math.abs(panY) < 0.5) {
      x += panX;
      y += panY;
      panX = panY = 0;
    } else {
      const k = 1 - Math.exp(-dt / (15 + settings.panSmoothness * 170));
      x += panX * k;
      y += panY * k;
      panX -= panX * k;
      panY -= panY * k;
      more = true;
    }
  }

  if (velX || velY) {
    // Friction: glide 0 -> 60 ms, 0.35 -> 218 ms, 1 -> 510 ms time constant. The distance is the exact integral
    // of the slowing speed over the step, so a long frame covers the same ground as several short ones.
    const tau = 60 + settings.momentumGlide * 450;
    const decay = Math.exp(-dt / tau);
    x += velX * tau * (1 - decay);
    y += velY * tau * (1 - decay);
    velX *= decay;
    velY *= decay;
    if (Math.hypot(velX, velY) < 0.01) velX = velY = 0;
    else more = true;
  }

  put({ x, y, zoom }, 'user');
  if (more) raf = requestAnimationFrame(step);
}

function anchorFor(cx?: number, cy?: number) {
  const c = canvasRect();
  if (settings.anchor === 'center' || cx === undefined || cy === undefined) return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  return { x: cx, y: cy };
}

/** Puts a view in place at once (keeping lastSet in step so a running loop is not confused). */
function applyNow(v: View) {
  put(v, 'user');
}

/** Zoom by `factor` around a point, gliding unless `instant` (or smoothness is 0). */
export function smoothZoomBy(factor: number, cx?: number, cy?: number, instant = false) {
  if (!raf) freshRect();
  const cur = useStore.getState().view;
  flight = null;
  velX = velY = 0;
  const a = anchorFor(cx, cy);
  anchorX = a.x;
  anchorY = a.y;
  // Keep adding to a glide that is under way, so fast scrolling adds up instead of restarting from where it is.
  const gliding = zooming && raf && lastSet && same(cur, lastSet);
  target = clampZoom((gliding ? target : cur.zoom) * factor);
  if (instant || settings.smoothness <= 0.001) {
    zooming = false;
    const c = canvasRect();
    const ax = anchorX - c.left, ay = anchorY - c.top;
    const k = target / cur.zoom;
    applyNow({ zoom: target, x: ax - (ax - cur.x) * k, y: ay - (ay - cur.y) * k });
    return;
  }
  zooming = true;
  kick();
}

/** Glide to an exact zoom (keyboard 0 = 100%, menu items). */
export function smoothZoomTo(zoom: number, cx?: number, cy?: number) {
  const cur = useStore.getState().view;
  zooming = false;
  smoothZoomBy(zoom / cur.zoom, cx, cy, settings.classic);
}

/** Pan the view by (dx, dy) screen pixels, gliding unless `instant` (or pan smoothness is 0). */
export function smoothPanBy(dx: number, dy: number, instant = false) {
  if (!raf) freshRect();
  flight = null;
  velX = velY = 0;
  if (instant || settings.panSmoothness <= 0.001) {
    const cur = useStore.getState().view;
    applyNow({ zoom: cur.zoom, x: cur.x + dx + (raf ? 0 : 0), y: cur.y + dy });
    return;
  }
  panX += dx;
  panY += dy;
  kick();
}

/** Travel to a view (zoom to fit / selection / a layer). `instant` (or flyMs 0) cuts straight there. */
export function flyTo(to: View, instant = false) {
  if (!raf) freshRect();
  stopCamera();
  const from = { ...useStore.getState().view };
  if (instant || settings.classic || settings.flyMs <= 0 || same(from, to)) {
    put(to, 'zoomTo');
    lastSet = null;
    return;
  }
  // Long trips take a little longer, short ones a little less, so speed feels even.
  const c = canvasRect();
  const dist = Math.hypot((to.x - from.x) / c.width, (to.y - from.y) / c.height) + Math.abs(Math.log(to.zoom / from.zoom)) / 2;
  const ms = settings.flyMs * Math.min(1.5, Math.max(0.6, 0.6 + dist * 0.4));
  flight = { from, to: { ...to }, t0: performance.now(), ms };
  kick();
}

/**
 * One step of a drag-pan (Space / middle mouse / hand tool) or of the drag auto-scroll: moves the view by (dx, dy)
 * screen px at once. It goes through the loop's own bookkeeping, so a zoom glide that is under way (Ctrl+wheel or a
 * pinch during the drag, or the wheel turning while the middle button is held) carries on around the pointer
 * instead of being cancelled, and the drag never re-applies an offset measured at the old zoom (the cause of the
 * view being thrown somewhere else when zooming while panning). `cx, cy`: where the pointer is now.
 */
export function dragPanBy(dx: number, dy: number, cx?: number, cy?: number) {
  if (!dx && !dy) return;
  const cur = useStore.getState().view;
  if (zooming && cx !== undefined && cy !== undefined && settings.anchor === 'pointer') {
    anchorX = cx;
    anchorY = cy;
  }
  put({ zoom: cur.zoom, x: cur.x + dx, y: cur.y + dy }, 'user');
}

/** Let go of a drag-pan moving at (vx, vy) px/ms: coast if momentum is on. */
export function releasePan(vx: number, vy: number) {
  if (!settings.momentum || settings.classic) return;
  const speed = Math.hypot(vx, vy);
  // Only a real flick coasts (0.6 px/ms is about a third of the screen in half a second); a careful pan stops dead.
  if (speed < 0.6) return;
  // Never fling faster than 6 px/ms (a wild flick shouldn't throw the view off into nowhere).
  const k = Math.min(1, 6 / speed);
  flight = null;
  zooming = false;
  velX = vx * k;
  velY = vy * k;
  kick();
}

/** A mouse-wheel notch (as opposed to a touchpad's or a pinch's many small steps). */
export function isWheelNotch(e: WheelEvent) {
  const d = e.deltaY || e.deltaX;
  return e.deltaMode === 1 || e.deltaMode === 2 || (Math.abs(d) >= 40 && Number.isInteger(d));
}

/**
 * A wheel event that should zoom (Ctrl+wheel, a pinch, or the plain wheel when "wheel zooms" is on). Mouse notches
 * become fixed steps that glide; touchpad deltas are applied as they come unless "smooth touchpad" is on.
 */
export function wheelZoom(e: WheelEvent, cx: number, cy: number) {
  if (settings.classic) {
    // As before 1.2.0: one step per event, at once.
    const fine = e.shiftKey && (e.ctrlKey || e.metaKey) ? settings.fineFactor : 1;
    const f = Math.exp((-(e.deltaY || (e.shiftKey ? e.deltaX : 0)) * (e.deltaMode === 1 ? 0.05 : 0.0035)) / fine);
    smoothZoomBy(Math.min(4, Math.max(0.25, f)), cx, cy, true);
    return;
  }
  const fine = e.shiftKey && (e.ctrlKey || e.metaKey);
  // Shift turns vertical wheel movement into horizontal on some systems.
  const dy = e.deltaY || (e.shiftKey ? e.deltaX : 0);
  if (!dy) return;
  if (isWheelNotch(e)) {
    const notches = e.deltaMode === 1 ? dy / 3 : e.deltaMode === 2 ? dy : dy / 100;
    const stepSize = settings.wheelStep / (fine ? settings.fineFactor : 1);
    smoothZoomBy(Math.min(4, Math.max(0.25, Math.pow(1 + stepSize, -notches))), cx, cy);
    return;
  }
  const factor = Math.exp((-dy * 0.0035 * settings.trackpadSpeed) / (fine ? settings.fineFactor : 1));
  smoothZoomBy(Math.min(4, Math.max(0.25, factor)), cx, cy, !settings.smoothTrackpad);
}

/** A wheel event that should pan. Shift scrolls sideways; notches glide, touchpads apply as they come. */
export function wheelPan(e: WheelEvent) {
  const mul = (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1) * settings.scrollSpeed;
  const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * mul;
  const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * mul;
  if (!dx && !dy) return;
  smoothPanBy(-dx, -dy, settings.classic || !isWheelNotch(e));
}

/** Arrow keys with nothing selected. */
export function arrowPan(key: string, big: boolean) {
  const d = settings.arrowPan * (big ? 4 : 1);
  const dx = key === 'ArrowLeft' ? d : key === 'ArrowRight' ? -d : 0;
  const dy = key === 'ArrowUp' ? d : key === 'ArrowDown' ? -d : 0;
  smoothPanBy(dx, dy);
}

/** Drag zoom (Z + drag, Ctrl+Space + drag): right or up zooms in, around where the drag started. */
export function dragZoomFactor(dx: number, dy: number) {
  return Math.exp((dx - dy) * 0.006 * settings.dragSpeed);
}

export function dragZoomTo(zoom: number, cx: number, cy: number) {
  if (!raf) freshRect();
  stopCamera();
  const cur = useStore.getState().view;
  const c = canvasRect();
  const z = clampZoom(zoom);
  const ax = cx - c.left, ay = cy - c.top;
  markUserViewChange();
  useStore.getState().setView({ zoom: z, x: ax - (ax - cur.x) * (z / cur.zoom), y: ay - (ay - cur.y) * (z / cur.zoom) });
}
