// A design's fills as the one background a Roblox object has: a colour, or a colour sequence (UIGradient). Fills that
// are more than that (two gradients, a picture under a tint, a mesh) give null and become a picture.
import { parseColor, type RGBA } from '../render/paint';

export type Stop = { t: number; c: RGBA };
export type Gradient = { type: 'Linear' | 'Radial' | 'Elliptical'; rotation: number; offset: [number, number]; scale: number; stops: Stop[] };
export type Look = { color: RGBA; gradient?: Gradient };

const num = (v: any, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const CLEAR: RGBA = { r: 0, g: 0, b: 0, a: 0 };

/** `top` painted over `under`. */
export function over(under: RGBA, top: RGBA): RGBA {
  const a = top.a + under.a * (1 - top.a);
  if (a <= 0) return { ...CLEAR, r: top.r, g: top.g, b: top.b };
  const mix = (k: 'r' | 'g' | 'b') => (top[k] * top.a + under[k] * under.a * (1 - top.a)) / a;
  return { r: mix('r'), g: mix('g'), b: mix('b'), a };
}

function at(stops: Stop[], t: number): RGBA {
  if (t <= stops[0].t) return stops[0].c;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    if (t > b.t) continue;
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
    const m = (x: number, y: number) => x + (y - x) * k;
    return { r: m(a.c.r, b.c.r), g: m(a.c.g, b.c.g), b: m(a.c.b, b.c.b), a: m(a.c.a, b.c.a) };
  }
  return stops[stops.length - 1].c;
}

/** Stops moved by `map`, cut to 0..1 with a stop at each end (a ColorSequence needs both), 20 at most. */
export function fitStops(stops: Stop[], map: (t: number) => number = t => t): Stop[] {
  const moved = stops.map(s => ({ t: map(s.t), c: s.c }));
  const inside = moved.filter(s => s.t > 0.0005 && s.t < 0.9995);
  const keep: Stop[] = [];
  // Two colours at one place (a hard edge) need a hair between them.
  for (const s of inside) keep.push(keep.length && s.t <= keep[keep.length - 1].t ? { t: Math.min(0.999, keep[keep.length - 1].t + 0.001), c: s.c } : s);
  const all = [{ t: 0, c: at(moved, 0) }, ...keep, { t: 1, c: at(moved, 1) }];
  if (all.length <= 20) return all;
  return Array.from({ length: 20 }, (_, i) => ({ t: i / 19, c: at(all, i / 19) }));
}

/** One gradient fill of a w x h box, or null when Roblox has nothing like it. */
export function gradientOf(f: any, w: number, h: number): Gradient | null {
  const op = num(f.opacity, 1);
  const stops: Stop[] = (Array.isArray(f.colors) ? f.colors : [])
    .map((s: any) => ({ t: num(s?.position), c: parseColor(s?.color) ?? CLEAR }))
    .map((s: Stop) => ({ t: s.t, c: { ...s.c, a: s.c.a * op } }))
    .sort((a: Stop, b: Stop) => a.t - b.t);
  if (!stops.length) return null;
  if (stops.length === 1) stops.push({ ...stops[0], t: 1 });
  const cx = num(f.center?.x, 0.5), cy = num(f.center?.y, 0.5);
  const type = f.gradientType ?? 'linear';
  if (type === 'linear') {
    // The design turns counter-clockwise from "up"; Roblox clockwise from "right".
    const rot = num(f.rotation), rad = (rot * Math.PI) / 180;
    const dx = -Math.sin(rad), dy = -Math.cos(rad), len = num(f.size?.height, 1);
    const shift = (cx - 0.5) * dx + (cy - 0.5) * dy;
    let angle = (((-rot - 90) % 360) + 360) % 360;
    if (angle > 180) angle -= 360;
    return { type: 'Linear', rotation: Math.round(angle * 100) / 100, offset: [0, 0], scale: 1, stops: fitStops(stops, t => 0.5 + shift + (t - 0.5) * len) };
  }
  if (type === 'radial') {
    const sx = num(f.size?.width, 1), sy = num(f.size?.height, 1);
    const offset: [number, number] = [cx - 0.5, cy - 0.5];
    if (sx <= 0 || sy <= 0) return null;
    if (Math.abs(sx - sy) < 0.005) return { type: 'Elliptical', rotation: 0, offset, scale: sx, stops: fitStops(stops) };
    // A round one in a box that is not square.
    if (Math.abs(sx * w - sy * h) < 1) return { type: 'Radial', rotation: 0, offset, scale: (sx * w * 2) / (w + h), stops: fitStops(stops) };
  }
  return null;
}

/** The fills of a w x h box, the last on top, as one look. Images are not handled here: null. */
export function flatten(fills: any[], w: number, h: number): Look | null {
  let color = CLEAR;
  let gradient: Gradient | undefined;
  for (const f of fills) {
    if (f && typeof f === 'object' && f.blendMode && f.blendMode !== 'normal') return null;
    const solid = typeof f === 'string' ? parseColor(f) : f?.type === 'color' ? parseColor(f.color) : null;
    if (typeof f === 'string' || f?.type === 'color') {
      if (!solid) continue;
      const c = { ...solid, a: solid.a * num(f?.opacity, 1) };
      if (c.a >= 0.999) gradient = undefined;
      if (gradient) gradient = { ...gradient, stops: gradient.stops.map(s => ({ t: s.t, c: over(s.c, c) })) };
      else color = over(color, c);
      continue;
    }
    if (f?.type !== 'gradient') return null;
    const g = gradientOf(f, w, h);
    if (!g) return null;
    if (gradient && !g.stops.every(s => s.c.a >= 0.999)) return null;
    gradient = { ...g, stops: g.stops.map(s => ({ t: s.t, c: over(color, s.c) })) };
  }
  return { color, gradient };
}
