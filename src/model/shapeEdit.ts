// Changing a shape recipe by hand: what the handles on the canvas and in SVG Playground do, and what a feature starts as
// when it is put on an edge. Recipe text in, recipe text out (tests/shape-unit.mjs).
import { EDGES, WHOLE_EDGE, formatShape, makeFeature, parseShape, shapeOutline, type Edge, type Feature, type FeatureKind, type Len, type Outline, type Placed, type Pos } from './shape';

/** `place`: slide along the edge; `start`, `end`: the two sides; `tip`: how deep (and, for most, where). */
export type HandleKind = 'place' | 'start' | 'end' | 'tip';
export type ShapeHandle = { index: number; kind: HandleKind; x: number; y: number; /** Direction it moves in, for the cursor. */ dir: 'along' | 'inward' | 'both'; vertical: boolean };

export function shapeHandles(o: Outline): ShapeHandle[] {
  const out: ShapeHandle[] = [];
  for (const p of o.placed) {
    const vertical = Math.abs(p.along[1]) > Math.abs(p.along[0]);
    const put = (kind: HandleKind, q: readonly number[], dir: ShapeHandle['dir']) => out.push({ index: p.index, kind, x: q[0], y: q[1], dir, vertical });
    if (WHOLE_EDGE.has(p.feature.kind)) {
      // The depth of a row of bites is their size: nothing to pull.
      if (p.feature.kind !== 'scallop') put('tip', p.tip, p.feature.kind === 'point' ? 'both' : 'inward');
      continue;
    }
    put('start', p.a, 'along');
    put('end', p.b, 'along');
    if (p.feature.kind === 'tail') put('place', p.mid, 'along');
    put('tip', p.tip, 'both');
  }
  return out;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** A place on an edge in the words the recipe used before; `snap`: how close counts as the middle, the start or the end. */
function placeAt(before: Pos, m: number, p: Placed, half: number, snap: number, ends: boolean): Pos {
  if (Math.abs(m - p.length / 2) <= snap) return 'center';
  if (ends && m - half <= p.from + snap) return 'start';
  if (ends && m + half >= p.to - snap) return 'end';
  m = Math.max(0, Math.min(p.length, m));
  if (typeof before === 'object' && 'px' in before) return { px: before.px < 0 ? -Math.max(1, Math.round(p.length - m)) : Math.round(m) };
  return { pct: r1((m / Math.max(1, p.length)) * 100) };
}

/**
 * The recipe after pulling a handle by (dx, dy), in the box's units. `text` is the recipe when the drag began, so a drag
 * never adds up rounding. Pulling a notch through its edge turns it inside out.
 */
export function pullHandle(text: string, w: number, h: number, radius: unknown, index: number, kind: HandleKind, dx: number, dy: number, snap = 0): string {
  const s = parseShape(text);
  const p = shapeOutline(s, w, h, radius).placed.find(x => x.index === index);
  const f = s.features[index];
  if (!p || !f) return text;
  const along = dx * p.along[0] + dy * p.along[1], inward = dx * p.inward[0] + dy * p.inward[1];
  const wide = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]);
  const where = (p.mid[0] - p.a[0]) * p.along[0] + (p.mid[1] - p.a[1]) * p.along[1];
  // The middle along the whole edge: from the edge's start, not from the feature's side.
  const middle = middleOf(p, s.skew, w, h) + (kind === 'start' || kind === 'end' ? 0 : along);
  if (kind === 'start' || kind === 'end') {
    const grow = (kind === 'end' ? along : -along) * (f.at === 'start' || f.at === 'end' ? 1 : 2);
    const size = Math.max(4, wide + grow);
    // Half a circle stays half a circle.
    const round = f.kind === 'bite' && Math.abs(f.deep - wide / 2) < 0.6;
    f.width = 'pct' in f.width ? { pct: r1((size / Math.max(1, p.length)) * 100) } : ({ px: Math.round(size) } as Len);
    if (round) f.deep = Math.round(size) / 2;
    return formatShape(s);
  }
  if (kind === 'tip') {
    const signed = (f.out ? -f.deep : f.deep) + inward;
    if (f.kind === 'slant') {
      // Its two ends: pulled past the edge, it leans the other way.
      const d = f.deep < 0 ? -Math.max(0, -f.deep + inward) : Math.max(0, f.deep + inward);
      f.deep = Math.round(d);
      return formatShape(s);
    }
    f.deep = Math.max(1, Math.round(Math.abs(signed)));
    f.out = signed < 0;
    if (f.kind === 'notch' || f.kind === 'bump') f.kind = f.out ? 'bump' : 'notch';
    if (f.kind === 'tail') f.lean = Math.abs(f.lean + along) <= snap ? 0 : Math.round(f.lean + along);
    if (f.kind === 'tail' || (WHOLE_EDGE.has(f.kind) && f.kind !== 'point')) return formatShape(s);
  }
  const half = f.kind === 'point' ? 0 : where + (f.kind === 'notch' || f.kind === 'bump' ? f.smooth : f.kind === 'tab' ? f.foot : 0);
  if (Math.abs(along) > 0.01) f.at = placeAt(f.at, middle, p, half, snap, f.kind !== 'point');
  return formatShape(s);
}

/** How far the middle of a placed feature is from the start of its edge. */
function middleOf(p: Placed, skew: number, w: number, h: number): number {
  const e = p.feature.edge;
  const start = e === 'top' ? [Math.max(0, skew), 0] : e === 'bottom' ? [Math.max(0, -skew), h] : e === 'left' ? [Math.max(0, skew), 0] : [w + Math.min(0, skew), 0];
  const q = p.feature.kind === 'point' ? p.tip : p.mid;
  return (q[0] - start[0]) * p.along[0] + (q[1] - start[1]) * p.along[1];
}

/** A new feature that suits a w × h box: the usual one, smaller where the box is. */
export function newFeature(kind: FeatureKind, edge: Edge, w: number, h: number, at?: Pos): Feature {
  const f = makeFeature(kind, edge);
  const flat = edge === 'top' || edge === 'bottom';
  const long = flat ? w : h, across = flat ? h : w;
  const wide = 'px' in f.width ? f.width.px : 0;
  const k = Math.min(1, kind === 'wave' || kind === 'zigzag' || kind === 'scallop' ? long / Math.max(1, wide * 3) : (long * 0.45) / Math.max(1, wide + 2 * (f.smooth + f.foot)), (across * (f.out ? 0.6 : 0.5)) / Math.max(1, f.deep));
  if (k < 1) {
    const small = (v: number) => (v ? Math.max(1, Math.round(v * k)) : 0);
    f.width = { px: small(wide) };
    for (const key of ['deep', 'smooth', 'round', 'foot', 'gap'] as const) f[key] = small(f[key]);
  }
  if (kind === 'bite') f.deep = 'px' in f.width ? f.width.px / 2 : f.deep;
  if (at) f.at = at;
  return f;
}

/** The recipe with a feature added. One that takes a whole edge replaces what is there, and the other way round. */
export function addFeature(text: string, f: Feature): string {
  const s = parseShape(text);
  s.features = s.features.filter(x => x.edge !== f.edge || (!WHOLE_EDGE.has(f.kind) && !WHOLE_EDGE.has(x.kind)));
  // Where another one is already: beside it.
  if (f.at === 'center' && !WHOLE_EDGE.has(f.kind) && s.features.some(x => x.edge === f.edge && x.at === 'center')) f = { ...f, at: { pct: 25 } };
  s.features.push(f);
  return formatShape(s);
}

/** The edge nearest to a point of the box, and how far along it that point is. */
export function nearestEdge(x: number, y: number, w: number, h: number): { edge: Edge; at: Pos } {
  const off: Record<Edge, number> = { top: Math.abs(y), bottom: Math.abs(h - y), left: Math.abs(x), right: Math.abs(w - x) };
  // Beside the box counts by how far from the side it is.
  for (const e of EDGES) off[e] += e === 'top' || e === 'bottom' ? Math.max(0, -x, x - w) : Math.max(0, -y, y - h);
  const edge = EDGES.reduce((a, b) => (off[b] < off[a] ? b : a));
  const t = edge === 'top' || edge === 'bottom' ? x / Math.max(1, w) : y / Math.max(1, h);
  return { edge, at: Math.abs(t - 0.5) < 0.06 ? 'center' : { pct: Math.round(Math.max(0, Math.min(1, t)) * 100) } };
}

/** The recipe with one of its features changed. */
export function editShape(text: string, change: (s: ReturnType<typeof parseShape>) => void): string {
  const s = parseShape(text);
  change(s);
  return formatShape(s);
}
