// Shape recipes (SVG Playground): the outline of a box in a few words, e.g.
//
//   corners: round 18
//   top: notch(center, 84, deep 34, smooth 14)
//
// A frame or rectangle carries one in its `shape` property. The box gives the size, the recipe gives the corners and what
// is cut out of (or sticks out of) the edges, in pixels: so a bar keeps its notch and its corners at any width, where a
// path would stretch them. Everything here is plain text and numbers in, path data out: no editor, no drawing, so the
// canvas, the exports, the MCP server and the tests all use the same outline.
//
// The outline is a polygon (the box, with the points, slants and skew the recipe asks for) walked clockwise from the top
// left. Corners are made at its vertices, features on its edges.

export type CornerStyle = 'round' | 'squircle' | 'concave' | 'cut' | 'step' | 'sharp';
/** `a` along the horizontal side, `b` along the vertical one; null: the layer's own corner radius. */
export type Corner = { style: CornerStyle; a: number | null; b: number | null };
export type Edge = 'top' | 'right' | 'bottom' | 'left';
export type FeatureKind = 'notch' | 'bump' | 'bite' | 'tab' | 'tail' | 'point' | 'slant' | 'wave' | 'zigzag' | 'scallop';
/** A place or length along an edge: pixels (below 0: from the end), a percentage, or a word. */
export type Pos = { px: number } | { pct: number } | 'start' | 'center' | 'end';
export type Len = { px: number } | { pct: number };
export type Feature = {
  kind: FeatureKind;
  edge: Edge;
  /** Out of the box instead of into it. */
  out: boolean;
  at: Pos;
  width: Len;
  deep: number;
  /** notch, bump: how far the shoulders run out past the width. */
  smooth: number;
  /** tab, tail, point: rounding of its own corners. */
  round: number;
  /** tab: rounding where it meets the edge. */
  foot: number;
  /** tail: how far its tip leans towards the end (below 0: towards the start). */
  lean: number;
  /** scallop: space between two bites. */
  gap: number;
};
export type Hole =
  | { kind: 'circle'; x: Pos; y: Pos; size: number }
  | { kind: 'slot'; x: Pos; y: Pos; w: Len; h: number; round: number }
  | { kind: 'dots'; x: Pos; size: number; gap: number };
export type Shape = {
  /** Top left, top right, bottom right, bottom left. Null: the recipe does not say, so the layer's corner radius counts. */
  corners: [Corner, Corner, Corner, Corner] | null;
  features: Feature[];
  /** How far the top is pushed to the right (below 0: to the left), inside the box. */
  skew: number;
  holes: Hole[];
  /** What could not be read or used, in words. The rest of the recipe still counts. */
  problems: string[];
};

export const EDGES: readonly Edge[] = ['top', 'right', 'bottom', 'left'];
export const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const;
export const CORNER_STYLES: readonly CornerStyle[] = ['round', 'squircle', 'concave', 'cut', 'step', 'sharp'];
export const FEATURE_KINDS: readonly FeatureKind[] = ['notch', 'bump', 'bite', 'tab', 'tail', 'point', 'slant', 'wave', 'zigzag', 'scallop'];
/** Features that take up a whole edge: it holds one of these, or any number of the others. */
export const WHOLE_EDGE: ReadonlySet<FeatureKind> = new Set(['point', 'slant', 'wave', 'zigzag', 'scallop']);

/** What each number of a feature starts at, and which numbers it has. `size` is its first number after the place. */
export const FEATURE_NUMBERS: Record<FeatureKind, { out: boolean; numbers: Partial<Record<'width' | 'deep' | 'smooth' | 'round' | 'foot' | 'lean' | 'gap', number>> }> = {
  notch: { out: false, numbers: { width: 84, deep: 34, smooth: 14 } },
  bump: { out: true, numbers: { width: 84, deep: 24, smooth: 14 } },
  bite: { out: false, numbers: { width: 32, deep: 16 } },
  tab: { out: true, numbers: { width: 96, deep: 28, round: 10, foot: 10 } },
  tail: { out: true, numbers: { width: 26, deep: 16, lean: 0, round: 2 } },
  point: { out: true, numbers: { deep: 20, round: 0 } },
  slant: { out: false, numbers: { deep: 28 } },
  wave: { out: false, numbers: { width: 60, deep: 12 } },
  zigzag: { out: false, numbers: { width: 16, deep: 8 } },
  scallop: { out: false, numbers: { width: 12, gap: 6 } },
};

/** A radius that is always as round as the box can be. */
const PILL = 9999;
const r2 = (v: number) => Math.round(v * 100) / 100 || 0;
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

// ---------- reading ----------

const EDGE_WORDS: Record<string, Edge[]> = {
  top: ['top'], right: ['right'], bottom: ['bottom'], left: ['left'],
  sides: ['left', 'right'], ends: ['left', 'right'], 'top and bottom': ['top', 'bottom'], all: ['top', 'right', 'bottom', 'left'],
};
const STYLE_WORDS: Record<string, CornerStyle> = { round: 'round', rounded: 'round', squircle: 'squircle', smooth: 'squircle', concave: 'concave', bite: 'concave', inverted: 'concave', cut: 'cut', chamfer: 'cut', bevel: 'cut', step: 'step', stepped: 'step', sharp: 'sharp', square: 'sharp', none: 'sharp', pill: 'round' };
const KIND_WORDS: Record<string, FeatureKind> = { notch: 'notch', bump: 'bump', raise: 'bump', bite: 'bite', tab: 'tab', tail: 'tail', arrow: 'tail', pointer: 'tail', point: 'point', chevron: 'point', slant: 'slant', wave: 'wave', zigzag: 'zigzag', teeth: 'zigzag', scallop: 'scallop', perforated: 'scallop' };
const NUMBER = /^([+-]?\d*\.?\d+)(px|%)?$/;

const sharp = (): Corner => ({ style: 'sharp', a: 0, b: 0 });
export const makeFeature = (kind: FeatureKind, edge: Edge): Feature => {
  const f = FEATURE_NUMBERS[kind], n = f.numbers;
  return { kind, edge, out: f.out, at: 'center', width: { px: n.width ?? 0 }, deep: n.deep ?? 0, smooth: n.smooth ?? 0, round: n.round ?? 0, foot: n.foot ?? 0, lean: n.lean ?? 0, gap: n.gap ?? 0 };
};

/** "center", "30%", "40", "end-20", "-20" as a place; null when it is none of those. */
export function readPos(s: string): Pos | null {
  const t = s.replace(/\s+/g, '').toLowerCase();
  if (t === 'start' || t === 'center' || t === 'end') return t;
  if (t === 'middle' || t === 'centre') return 'center';
  const end = t.match(/^end-(\d*\.?\d+)(px)?$/);
  if (end) return { px: -Number(end[1]) };
  const start = t.match(/^start\+(\d*\.?\d+)(px)?$/);
  if (start) return { px: Number(start[1]) };
  const m = t.match(NUMBER);
  return m ? (m[2] === '%' ? { pct: Number(m[1]) } : { px: Number(m[1]) }) : null;
}
const readLen = (s: string): Len | null => {
  const m = s.trim().toLowerCase().match(NUMBER);
  return m ? (m[2] === '%' ? { pct: Math.abs(Number(m[1])) } : { px: Math.abs(Number(m[1])) }) : null;
};
const readNumber = (s: string): number | null => {
  const m = s.trim().toLowerCase().match(NUMBER);
  return m && m[2] !== '%' ? Number(m[1]) : null;
};

/** One corner: "round 18", "cut 24x12", "step", "sharp", "12" (round). */
function readCorner(s: string, bad: (m: string) => void): Corner | null {
  const words = s.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let style: CornerStyle = 'round', a: number | null = null, b: number | null = null;
  for (const w of words) {
    if (STYLE_WORDS[w]) {
      style = STYLE_WORDS[w];
      if (w === 'pill') a = b = PILL;
      continue;
    }
    const two = w.match(/^(\d*\.?\d+)(?:px)?[x×](\d*\.?\d+)(?:px)?$/);
    const n = readNumber(w);
    if (two) [a, b] = [Number(two[1]), Number(two[2])];
    else if (n !== null) a = b = Math.max(0, n);
    else {
      bad(`"${w}" is not a corner style (${CORNER_STYLES.join(', ')}) or a size`);
      return null;
    }
  }
  return style === 'sharp' ? sharp() : { style, a, b };
}

/** "corners: ..." with one, two or four entries, or a style and four sizes. */
function readCorners(s: string, bad: (m: string) => void): [Corner, Corner, Corner, Corner] | null {
  const parts = s.split(',').map(x => x.trim()).filter(Boolean);
  const four = parts.length === 1 && s.trim().match(/^([a-z]+)\s+((?:\d*\.?\d+(?:px)?\s*){2,4})$/i);
  const list = four ? four[2].trim().split(/\s+/).map(n => `${four[1]} ${n}`) : parts;
  const read = list.map(x => readCorner(x, bad));
  if (!read.length || read.some(c => !c)) return null;
  const c = read as Corner[];
  if (c.length === 1) return [{ ...c[0] }, { ...c[0] }, { ...c[0] }, { ...c[0] }];
  if (c.length === 2) return [{ ...c[0] }, { ...c[1] }, { ...c[0] }, { ...c[1] }];
  if (c.length === 4) return [c[0], c[1], c[2], c[3]];
  bad('corners takes one entry, two (top left and bottom right, then the other two) or four (from the top left, clockwise)');
  return null;
}

/** The words of "name(a, b 3, c)" lists: every call, with its arguments as text. */
function calls(s: string): { name: string; args: string[] }[] | null {
  const out: { name: string; args: string[] }[] = [];
  let rest = s.trim();
  while (rest) {
    const m = rest.match(/^([a-z][a-z-]*)\s*(?:\(([^()]*)\))?\s*[,+&]?\s*(?:and\s+)?/i);
    if (!m) return null;
    out.push({ name: m[1].toLowerCase(), args: (m[2] ?? '').split(',').map(x => x.trim()).filter(Boolean) });
    rest = rest.slice(m[0].length);
  }
  return out;
}

function readFeature(name: string, args: string[], edge: Edge, bad: (m: string) => void): Feature | null {
  const kind = KIND_WORDS[name];
  if (!kind) {
    bad(`"${name}" is not something an edge can have (${FEATURE_KINDS.join(', ')})`);
    return null;
  }
  const f = makeFeature(kind, edge);
  const has = FEATURE_NUMBERS[kind].numbers;
  // A place comes first in features that have one; the numbers after it are the width and the depth.
  const placed = !WHOLE_EDGE.has(kind) || kind === 'point';
  const order: ('at' | 'width' | 'deep' | 'gap')[] = kind === 'point' || kind === 'slant' ? ['deep'] : placed ? ['at', 'width', 'deep'] : kind === 'scallop' ? ['width', 'gap'] : ['width', 'deep'];
  let next = 0, deepSaid = false, footSaid = false;
  for (const arg of args) {
    let word = arg.toLowerCase();
    // "in", "out", and "in 14": the direction and the depth in one.
    const way = word.match(/^(in|out)(?:\s+(\S+))?$/);
    if (way) {
      f.out = way[1] === 'out';
      if (!way[2]) continue;
      word = `deep ${way[2]}`;
    }
    const named = word.match(/^([a-z]+)\s*[:=]?\s*(.+)$/);
    const key = named && !readPos(word) ? named[1] : null;
    const value = key ? named![2] : word;
    if (key === 'at' || (!key && order[next] === 'at')) {
      const p = readPos(value);
      if (!p) return bad(`"${arg}" is not a place on the edge (start, center, end, 30%, 40, end-40)`), null;
      f.at = p;
      if (!key) next++;
      continue;
    }
    const name2 = key ? ({ width: 'width', wide: 'width', length: 'width', long: 'width', size: 'width', deep: 'deep', depth: 'deep', high: 'deep', height: 'deep', tall: 'deep', smooth: 'smooth', round: 'round', radius: 'round', foot: 'foot', lean: 'lean', gap: 'gap' } as Record<string, keyof typeof has>)[key] : (order[next] as 'width' | 'deep' | 'gap' | undefined);
    if (!name2 && key && order[next] === 'at') return bad(`"${arg}" is not a place on the edge (start, center, end, 30%, 40, end-40)`), null;
    if (!name2 || !(name2 in has)) {
      bad(key ? `a ${kind} has no "${key}" (it has ${Object.keys(has).join(', ')})` : `a ${kind} does not know what to do with "${arg}"`);
      continue;
    }
    if (!key) next++;
    if (name2 === 'width') {
      const l = readLen(value);
      if (!l) return bad(`"${arg}" is not a width`), null;
      f.width = l;
      continue;
    }
    const n = readNumber(value);
    if (n === null) return bad(`"${arg}" is not a number of pixels`), null;
    if (name2 === 'deep') deepSaid = true;
    if (name2 === 'foot') footSaid = true;
    // Only a slant and a lean have a direction of their own; a negative depth elsewhere means the other way.
    if (name2 === 'deep' && n < 0 && kind !== 'slant') {
      f.out = !f.out;
      f.deep = -n;
    } else f[name2] = name2 === 'lean' || name2 === 'deep' ? n : Math.max(0, n);
  }
  // A bite is a half circle unless it says otherwise; a tab's feet are as round as its top.
  if (kind === 'bite' && !deepSaid) f.deep = 'px' in f.width ? f.width.px / 2 : 16;
  if (kind === 'tab' && !footSaid) f.foot = f.round;
  return f;
}

function readHole(name: string, args: string[], bad: (m: string) => void): Hole | null {
  const plain: string[] = [];
  const named: Record<string, string> = {};
  for (const a of args) {
    const m = a.toLowerCase().match(/^(gap|round|radius|size)\s*[:=]?\s*(.+)$/);
    if (m) named[m[1] === 'radius' ? 'round' : m[1]] = m[2];
    else plain.push(a);
  }
  const x = readPos(plain[0] ?? 'center');
  const y = readPos(plain[1] ?? 'center');
  const n = (s: string | undefined, d: number) => (s === undefined ? d : (readNumber(s) ?? NaN));
  if (name === 'circle' && x && y) {
    const size = n(plain[2] ?? named.size, 16);
    if (size > 0) return { kind: 'circle', x, y, size };
  } else if (name === 'slot' && x && y) {
    const w = readLen(plain[2] ?? '40'), h = n(plain[3], 12);
    if (w && h > 0) return { kind: 'slot', x, y, w, h, round: Math.max(0, n(named.round, h / 2) || 0) };
  } else if (name === 'dots' && x) {
    const size = n(plain[1] ?? named.size, 5), gap = n(named.gap, 8);
    if (size > 0 && gap >= 0) return { kind: 'dots', x, size, gap };
  }
  bad(`"${name}(${args.join(', ')})" is not a hole: use circle(x, y, size), slot(x, y, width, height, round 6) or dots(x, size, gap 8)`);
  return null;
}

/** Reads a recipe. Never fails: what it cannot use is listed in `problems` and the rest counts. */
export function parseShape(text: unknown): Shape {
  const s: Shape = { corners: null, features: [], skew: 0, holes: [], problems: [] };
  if (typeof text !== 'string') return s;
  const bad = (m: string) => s.problems.length < 12 && !s.problems.includes(m) && s.problems.push(m);
  const own: [number, Corner][] = [];
  for (const raw of text.split(/[\n;]/)) {
    const line = raw.trim();
    // "bar = box(fill × 64)": how the size is written in the Playground's drawings. The layer has the size.
    if (!line || line.startsWith('//') || /^(?:[\w -]+=\s*)?box\s*\(.*\)$/i.test(line)) continue;
    const m = line.match(/^([a-z][a-z -]*?)\s*:\s*(.*)$/i) ?? line.match(/^([a-z-]+)\s+(.*)$/i);
    const key = m?.[1].toLowerCase().replace(/\s+/g, ' ') ?? '', value = m?.[2] ?? '';
    if (key === 'corners' || key === 'corner') s.corners = readCorners(value, bad) ?? s.corners;
    else if ((CORNER_NAMES as readonly string[]).includes(key.replace(/ /g, '-'))) {
      const c = readCorner(value, bad);
      if (c) own.push([(CORNER_NAMES as readonly string[]).indexOf(key.replace(/ /g, '-')), c]);
    } else if (key === 'skew') {
      const n = readNumber(value);
      if (n === null) bad(`"${line}": skew is a number of pixels`);
      else s.skew = n;
    } else if (key === 'hole' || key === 'holes') {
      const list = calls(value);
      if (!list) bad(`cannot read "${line}"`);
      for (const c of list ?? []) {
        const h = readHole(c.name, c.args, bad);
        if (h) s.holes.push(h);
      }
    } else if (EDGE_WORDS[key]) {
      const list = calls(value);
      if (!list?.length) bad(`cannot read "${line}"`);
      for (const c of list ?? []) {
        for (const edge of EDGE_WORDS[key]) {
          const f = readFeature(c.name, c.args, edge, bad);
          if (!f) break;
          s.features.push(f);
        }
      }
    } else bad(`cannot read "${line}": a line starts with corners, top, right, bottom, left, sides, all, skew or hole`);
  }
  if (own.length) {
    s.corners ??= [0, 1, 2, 3].map(() => ({ style: 'round', a: null, b: null })) as Shape['corners'];
    for (const [i, c] of own) s.corners![i] = c;
  }
  for (const e of EDGES) {
    const on = s.features.filter(f => f.edge === e);
    const whole = on.find(f => WHOLE_EDGE.has(f.kind));
    if (whole && on.length > 1) {
      bad(`the ${e} edge has a ${whole.kind}, which takes all of it: the rest on that edge is left out`);
      s.features = s.features.filter(f => f.edge !== e || f === whole);
    }
  }
  return s;
}

// ---------- writing ----------

export const posText = (p: Pos) => (typeof p === 'string' ? p : 'pct' in p ? `${r2(p.pct)}%` : p.px < 0 ? `end-${r2(-p.px)}` : String(r2(p.px)));
const lenText = (l: Len) => ('pct' in l ? `${r2(l.pct)}%` : String(r2(l.px)));
const cornerText = (c: Corner) => (c.style === 'sharp' ? 'sharp' : c.style === 'round' && c.a !== null && c.a >= PILL ? 'pill' : c.a === null || c.b === null ? c.style : c.a === c.b ? `${c.style} ${r2(c.a)}` : `${c.style} ${r2(c.a)}x${r2(c.b)}`);

export function featureText(f: Feature): string {
  const n = FEATURE_NUMBERS[f.kind];
  const args: string[] = [];
  if (!WHOLE_EDGE.has(f.kind) || (f.kind === 'point' && f.at !== 'center')) args.push(f.kind === 'point' ? `at ${posText(f.at)}` : posText(f.at));
  if ('width' in n.numbers) args.push(lenText(f.width));
  const word = f.out && (f.kind === 'tab' || f.kind === 'bump') ? 'high' : 'deep';
  if ('deep' in n.numbers && !(f.kind === 'bite' && 'px' in f.width && Math.abs(f.deep - f.width.px / 2) < 0.01)) args.push(f.kind === 'point' || f.kind === 'slant' ? String(r2(f.deep)) : `${word} ${r2(f.deep)}`);
  for (const k of ['smooth', 'round', 'foot', 'lean', 'gap'] as const) {
    if (!(k in n.numbers) || (k === 'foot' && f.foot === f.round) || (k === 'lean' && !f.lean) || (k === 'round' && f.kind !== 'tab' && f.round === n.numbers.round)) continue;
    args.push(`${k} ${r2(f[k])}`);
  }
  if (f.out !== n.out) args.push(f.out ? 'out' : 'in');
  return `${f.kind}(${args.join(', ')})`;
}

export function cornersText(c: readonly Corner[]): string {
  const t = c.map(cornerText);
  if (t.every(x => x === t[0])) return t[0];
  if (t[0] === t[2] && t[1] === t[3]) return `${t[0]}, ${t[1]}`;
  return t.join(', ');
}

export const holeText = (h: Hole) =>
  h.kind === 'circle' ? `circle(${posText(h.x)}, ${posText(h.y)}, ${r2(h.size)})`
  : h.kind === 'slot' ? `slot(${posText(h.x)}, ${posText(h.y)}, ${lenText(h.w)}, ${r2(h.h)}${Math.abs(h.round - h.h / 2) < 0.01 ? '' : `, round ${r2(h.round)}`})`
  : `dots(${posText(h.x)}, ${r2(h.size)}, gap ${r2(h.gap)})`;

/** The recipe as text, one thing per line. Reading it back gives the same shape. */
export function formatShape(s: Shape): string {
  const out: string[] = [];
  if (s.corners) out.push(`corners: ${cornersText(s.corners)}`);
  if (s.skew) out.push(`skew: ${r2(s.skew)}`);
  const left = [...s.features];
  while (left.length) {
    const f = left.shift()!;
    const t = featureText(f);
    const same = (e: Edge) => left.findIndex(x => x.edge === e && featureText(x) === t);
    const everywhere = f.edge === 'top' ? (['right', 'bottom', 'left'] as Edge[]).map(same) : [];
    if (everywhere.length && everywhere.every(i => i >= 0)) {
      everywhere.sort((a, b) => b - a).forEach(i => left.splice(i, 1));
      out.push(`all: ${t}`);
      continue;
    }
    const other = f.edge === 'left' ? same('right') : f.edge === 'right' ? same('left') : -1;
    if (other >= 0) left.splice(other, 1);
    out.push(`${other >= 0 ? 'sides' : f.edge}: ${t}`);
  }
  for (const h of s.holes) out.push(`hole: ${holeText(h)}`);
  return out.join('\n');
}

/** Every length of a recipe times `k` (the Scale tool); percentages stay. */
export function scaleShape(text: string, k: number): string {
  const s = parseShape(text);
  const pos = (p: Pos): Pos => (typeof p === 'object' && 'px' in p ? { px: p.px * k } : p);
  const len = (l: Len): Len => ('px' in l ? { px: l.px * k } : l);
  if (s.corners) s.corners = s.corners.map(c => ({ ...c, a: c.a === null || c.a >= PILL ? c.a : c.a * k, b: c.b === null || c.b >= PILL ? c.b : c.b * k })) as Shape['corners'];
  s.skew *= k;
  s.features = s.features.map(f => ({ ...f, at: pos(f.at), width: len(f.width), deep: f.deep * k, smooth: f.smooth * k, round: f.round * k, foot: f.foot * k, lean: f.lean * k, gap: f.gap * k }));
  s.holes = s.holes.map(h => (h.kind === 'circle' ? { ...h, x: pos(h.x), y: pos(h.y), size: h.size * k } : h.kind === 'slot' ? { ...h, x: pos(h.x), y: pos(h.y), w: len(h.w), h: h.h * k, round: h.round * k } : { ...h, x: pos(h.x), size: h.size * k, gap: h.gap * k }));
  return formatShape(s);
}

// ---------- drawing ----------

type P = [number, number];
/** A line to `p`, or a curve to it with two handles. */
type Seg = { p: P; c1?: P; c2?: P };

const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k];
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const len = (a: P) => Math.hypot(a[0], a[1]);
const unit = (a: P): P => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l] : [0, 0];
};
/** How far a cubic's handles reach for a quarter circle of radius 1. */
const K = 0.5522847498;

/** Where a feature is on its edge, and the handles the Playground shows for it: its middle, its two sides and its tip. */
export type Placed = { feature: Feature; index: number; a: P; b: P; mid: P; tip: P; along: P; inward: P; length: number; from: number; to: number };
export type Outline = { d: string; /** How far it sticks out of the box on each side. */ over: { top: number; right: number; bottom: number; left: number }; placed: Placed[]; problems: string[] };

const at = (p: Pos, size: number, half: number): number => (p === 'start' ? half : p === 'end' ? size - half : p === 'center' ? size / 2 : 'pct' in p ? (size * p.pct) / 100 : p.px < 0 ? size + p.px : p.px);
const ofLen = (l: Len, size: number) => ('pct' in l ? (size * l.pct) / 100 : l.px);

/** The room a feature takes along its edge, on both sides of its middle. */
function halfOf(f: Feature, size: number): number {
  const w = ofLen(f.width, size) / 2;
  return f.kind === 'notch' || f.kind === 'bump' ? w + f.smooth : f.kind === 'tab' ? w + f.foot : w;
}

/**
 * A feature as segments along its edge, in the edge's own units: x runs from its start (the top or the left end) and y
 * into the box. `m` is its middle, `k` how much its width was squeezed to fit.
 */
function drawFeature(f: Feature, m: number, size: number, k: number, deep: number, open: 'start' | 'end' | null): Seg[] {
  const y = f.out ? -deep : deep;
  const w = (ofLen(f.width, size) / 2) * k;
  if (f.kind === 'notch' || f.kind === 'bump') {
    const s = f.smooth * k, half = w + s;
    const c1 = Math.min(half, s * 1.15), c2 = w * 0.72;
    return [
      { p: [m - half, 0] },
      { c1: [m - half + c1, 0], c2: [m - c2, y], p: [m, y] },
      { c1: [m + c2, y], c2: [m + half - c1, 0], p: [m + half, 0] },
    ];
  }
  if (f.kind === 'bite') {
    return [
      { p: [m - w, 0] },
      { c1: [m - w, y * K], c2: [m - w * K, y], p: [m, y] },
      { c1: [m + w * K, y], c2: [m + w, y * K], p: [m + w, 0] },
    ];
  }
  if (f.kind === 'tab') {
    const sign = Math.sign(y) || 1, tall = Math.abs(y);
    // The feet and the round top share the height, the round top also the width.
    let foot = f.foot * k, r = Math.min(f.round * k, w);
    const q = Math.min(1, tall / Math.max(1e-6, foot + r));
    foot *= q;
    r *= q;
    const out: Seg[] = [];
    const a = m - w, b = m + w;
    const g = 1 - K;
    // Open: the tab stands on the box's side, which runs on into it.
    if (open === 'start') out.push({ p: [a, 0] }, { p: [a, y - sign * r] });
    else out.push({ p: [a - foot, 0] }, { c1: [a - foot * g, 0], c2: [a, sign * foot * g], p: [a, sign * foot] }, { p: [a, y - sign * r] });
    out.push({ c1: [a, y - sign * r * g], c2: [a + r * g, y], p: [a + r, y] }, { p: [b - r, y] }, { c1: [b - r * g, y], c2: [b, y - sign * r * g], p: [b, y - sign * r] });
    if (open === 'end') out.push({ p: [b, 0] });
    else out.push({ p: [b, sign * foot] }, { c1: [b, sign * foot * g], c2: [b + foot * g, 0], p: [b + foot, 0] });
    return out;
  }
  // A tail: straight sides, or, the more it leans, sides that sweep towards its tip.
  const lean = f.lean * k;
  const tip: P = [m + lean, y], a: P = [m - w, 0], b: P = [m + w, 0];
  const bent = Math.min(1, Math.abs(lean) / Math.max(1, w));
  const near = lean < 0 ? a : b, far = lean < 0 ? b : a;
  const sideOf = (from: P, hook: boolean): [P, P] => {
    const mid = lerp(from, tip, 0.5);
    const q = lerp(mid, hook ? [m + lean * 0.25, y * 0.25] : lerp(from, tip, 0.42), bent);
    return [lerp(from, q, 2 / 3), lerp(tip, q, 2 / 3)];
  };
  const [n1, n2] = sideOf(near, true), [f1, f2] = sideOf(far, false);
  let sa: Seg & { from: P } = lean < 0 ? { from: a, c1: n1, c2: n2, p: tip } : { from: a, c1: f1, c2: f2, p: tip };
  let sb: Seg & { from: P } = lean < 0 ? { from: tip, c1: f2, c2: f1, p: b } : { from: tip, c1: n2, c2: n1, p: b };
  const out: Seg[] = [{ p: a }];
  if (f.round > 0) {
    // The tip is cut off at both sides and closed with a curve that points at it.
    const cut = (s: Seg & { from: P }, t: number): [Seg & { from: P }, Seg & { from: P }] => {
      const p01 = lerp(s.from, s.c1!, t), p12 = lerp(s.c1!, s.c2!, t), p23 = lerp(s.c2!, s.p, t);
      const p012 = lerp(p01, p12, t), p123 = lerp(p12, p23, t), p = lerp(p012, p123, t);
      return [{ from: s.from, c1: p01, c2: p012, p }, { from: p, c1: p123, c2: p23, p: s.p }];
    };
    const back = Math.min(0.45, (f.round * 1.4) / Math.max(1, Math.hypot(w, y)));
    sa = cut(sa, 1 - back)[0];
    sb = cut(sb, back)[1];
    out.push(sa, { c1: lerp(sa.p, tip, 2 / 3), c2: lerp(sb.from, tip, 2 / 3), p: sb.from }, sb);
  } else out.push(sa, sb);
  return out;
}

/** An edge that is a pattern from corner to corner. */
function drawPattern(f: Feature, from: number, to: number, size: number): Seg[] {
  const room = to - from;
  const y = f.out ? -f.deep : f.deep;
  const step = Math.max(2, ofLen(f.width, size) + (f.kind === 'scallop' ? f.gap : 0));
  const out: Seg[] = [{ p: [from, 0] }];
  if (room < 2) return out;
  if (f.kind === 'scallop') {
    const d = Math.min(ofLen(f.width, size), room);
    const n = Math.max(1, Math.min(400, Math.round((room - f.gap) / step)));
    const lead = (room - n * d) / (n + 1), r = d / 2, h = f.out ? -r : r;
    // With no gap asked for, the bites share the whole edge between them.
    const tight = f.gap === 0 || lead < 0;
    const dd = tight ? room / n : d, rr = tight ? dd / 2 : r;
    for (let i = 0; i < n; i++) {
      const a = tight ? from + i * dd : from + lead + i * (d + lead);
      const m = a + rr;
      out.push({ p: [a, 0] }, { c1: [a, h * K], c2: [m - rr * K, h], p: [m, h] }, { c1: [m + rr * K, h], c2: [a + dd, h * K], p: [a + dd, 0] });
    }
    out.push({ p: [to, 0] });
    return out;
  }
  const n = Math.max(1, Math.min(400, Math.round(room / step))), w = room / n;
  for (let i = 0; i < n; i++) {
    const a = from + i * w, m = a + w / 2, b = a + w;
    if (f.kind === 'zigzag') out.push({ p: [m, y] }, { p: [b, 0] });
    // The handles of the cubic closest to half a cosine wave.
    else out.push({ c1: [a + w * 0.1821, 0], c2: [m - w * 0.1821, y], p: [m, y] }, { c1: [m + w * 0.1821, y], c2: [b - w * 0.1821, 0], p: [b, 0] });
  }
  return out;
}

/** The same segments walked the other way. */
function backwards(segs: Seg[]): Seg[] {
  const out: Seg[] = [{ p: segs[segs.length - 1].p }];
  for (let i = segs.length - 1; i > 0; i--) out.push({ p: segs[i - 1].p, c1: segs[i].c2, c2: segs[i].c1 });
  return out;
}

type Vertex = { p: P; corner: Corner };
/** A side of the polygon: `edge` when features can sit on it, `flip` when it is walked from its end to its start. */
type Side = { edge: Edge | null; flip: boolean };

/** Outline of a w × h box with this recipe; `radius` is the layer's own corner radius (a number, or four from the top left). */
export function shapeOutline(s: Shape, w: number, h: number, radius?: unknown): Outline {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!(w > 0 && h > 0)) return { d: '', over: none, placed: [], problems: [] };
  const problems: string[] = [];
  const own = Array.isArray(radius) ? [0, 1, 2, 3].map(i => Math.max(0, num(radius[i]))) : [0, 0, 0, 0].fill(Math.max(0, num(radius)));
  const corners = (s.corners ?? [0, 1, 2, 3].map(() => ({ style: 'round' as const, a: null, b: null }))).map((c, i) => ({ style: c.style, a: c.a ?? own[i], b: c.b ?? own[i] }));

  // ---------- the polygon ----------
  const skew = Math.max(-w * 0.9, Math.min(w * 0.9, s.skew));
  const tl: P = [Math.max(0, skew), 0], tr: P = [w + Math.min(0, skew), 0], br: P = [w - Math.max(0, skew), h], bl: P = [Math.max(0, -skew), h];
  const whole = (e: Edge, kind: FeatureKind) => s.features.find(f => f.edge === e && f.kind === kind);
  // A slant moves the end of its edge into the box (below 0: its start).
  for (const e of EDGES) {
    const f = whole(e, 'slant');
    if (!f) continue;
    const most = (e === 'top' || e === 'bottom' ? h : w) * 0.95;
    const d = Math.max(-most, Math.min(most, f.deep));
    const [a, b] = { top: [tl, tr], bottom: [bl, br], left: [tl, bl], right: [tr, br] }[e];
    const p = d < 0 ? a : b, i = e === 'top' || e === 'bottom' ? 1 : 0;
    p[i] += (e === 'top' || e === 'left' ? 1 : -1) * Math.abs(d) * (f.out ? -1 : 1);
  }
  const verts: Vertex[] = [], sides: Side[] = [];
  const walk: [Edge, P, P, number, boolean][] = [['top', tl, tr, 0, false], ['right', tr, br, 1, false], ['bottom', br, bl, 2, true], ['left', bl, tl, 3, true]];
  const tips = new Map<Edge, P>();
  for (const [edge, a, b, i, flip] of walk) {
    verts.push({ p: a, corner: corners[i] as Corner });
    const f = whole(edge, 'point');
    if (!f) {
      sides.push({ edge, flip });
      continue;
    }
    const dir = unit(sub(b, a)), l = len(sub(b, a));
    const inward: P = [-dir[1], dir[0]];
    const room = Math.abs(inward[0]) > Math.abs(inward[1]) ? w : h;
    const place = Math.max(0, Math.min(l, at(f.at, l, 0)));
    const tip = add(add(a, dir, flip ? l - place : place), inward, f.out ? -f.deep : Math.min(f.deep, room * 0.95));
    tips.set(edge, tip);
    sides.push({ edge: null, flip });
    verts.push({ p: tip, corner: { style: f.round > 0 ? 'round' : 'sharp', a: f.round, b: f.round } });
    sides.push({ edge: null, flip });
  }
  const n = verts.length;
  const dirs = verts.map((v, i) => unit(sub(verts[(i + 1) % n].p, v.p)));
  const lens = verts.map((v, i) => len(sub(verts[(i + 1) % n].p, v.p)));

  // A tab at the very start or end of an edge stands on the box's side: that corner is the tab's own.
  const onSide = (f: Feature) => f.kind === 'tab' && f.out && (f.at === 'start' || f.at === 'end') && Math.abs(s.skew) < 0.01;
  const edgeSide = (e: Edge) => sides.findIndex(x => x.edge === e);
  for (const f of s.features) {
    const i = onSide(f) ? edgeSide(f.edge) : -1;
    if (i < 0) continue;
    const first = (f.at === 'start') !== sides[i].flip;
    verts[first ? i : (i + 1) % n].corner = sharp();
  }

  // ---------- corners ----------
  // How much of the side before and after it each corner takes.
  const take = verts.map((v, i) => {
    const { style, a, b } = v.corner as { style: CornerStyle; a: number; b: number };
    if (style === 'sharp' || (a <= 0 && b <= 0)) return { style: 'sharp' as CornerStyle, before: 0, after: 0 };
    const into = dirs[(i + n - 1) % n], out = dirs[i];
    // `a` belongs to the more horizontal of the two sides.
    const flat = Math.abs(out[0]) >= Math.abs(into[0]);
    let before = flat ? b : a, after = flat ? a : b;
    const turn = Math.atan2(into[0] * out[1] - into[1] * out[0], into[0] * out[0] + into[1] * out[1]);
    if (Math.abs(turn) < 1e-3) return { style: 'sharp' as CornerStyle, before: 0, after: 0 };
    // A radius takes more of the sides the sharper the corner is.
    if (style === 'round') (before *= Math.tan(Math.abs(turn) / 2)), (after *= Math.tan(Math.abs(turn) / 2));
    // A squircle starts turning earlier than a circle that looks as round.
    if (style === 'squircle') (before *= 1.272), (after *= 1.272);
    return { style, before, after };
  });
  // Too big for the box: all of them shrink together, so they keep their shape (as CSS does it).
  let fit = 1;
  for (let i = 0; i < n; i++) {
    const both = take[i].after + take[(i + 1) % n].before;
    if (both > lens[i]) fit = Math.min(fit, lens[i] / both);
  }
  const f3 = (v: number) => String(Math.round(v * 1000) / 1000 || 0);
  const parts: string[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let last: P | null = null;
  const seen = (p: P) => ((x0 = Math.min(x0, p[0])), (x1 = Math.max(x1, p[0])), (y0 = Math.min(y0, p[1])), (y1 = Math.max(y1, p[1])));
  const go = (seg: Seg) => {
    const still = last && Math.abs(last[0] - seg.p[0]) < 1e-4 && Math.abs(last[1] - seg.p[1]) < 1e-4;
    if (last && !seg.c1 && still) return;
    if (!last) parts.push(`M${f3(seg.p[0])} ${f3(seg.p[1])}`);
    else if (seg.c1 && seg.c2) {
      parts.push(`C${[...seg.c1, ...seg.c2, ...seg.p].map(f3).join(' ')}`);
      // The curve's own reach, not its handles'.
      for (let t = 1; t < 8; t++) seen(cubicAt(last, seg.c1, seg.c2, seg.p, t / 8));
    } else parts.push(`L${f3(seg.p[0])} ${f3(seg.p[1])}`);
    seen(seg.p);
    last = seg.p;
  };

  const placed: Placed[] = [];
  const corner = (i: number) => {
    const t = take[i], v = verts[i].p, into = dirs[(i + n - 1) % n], out = dirs[i];
    const p = add(v, into, -t.before * fit), q = add(v, out, t.after * fit);
    if (t.style === 'sharp') return go({ p: v });
    go({ p });
    if (t.style === 'cut') return go({ p: q });
    if (t.style === 'step') return go({ p: add(p, out, t.after * fit) }), go({ p: q });
    if (t.style === 'concave') {
      // Around the corner itself: it leaves each side at a right angle.
      const cross = into[0] * out[1] - into[1] * out[0];
      const side = cross >= 0 ? 1 : -1;
      const n1: P = [-into[1] * side, into[0] * side], n2: P = [-out[1] * side, out[0] * side];
      const turn = Math.abs(Math.atan2(Math.abs(cross), into[0] * out[0] + into[1] * out[1]));
      const k = (4 / 3) * Math.tan((Math.PI - turn) / 4);
      return go({ c1: add(p, n1, t.before * fit * k), c2: add(q, n2, t.after * fit * k), p: q });
    }
    let k = 0.72;
    if (t.style === 'round') {
      const turn = Math.abs(Math.atan2(into[0] * out[1] - into[1] * out[0], into[0] * out[0] + into[1] * out[1]));
      // Handle length over radius, then over the length taken of the side (radius × tan(turn / 2)).
      k = ((4 / 3) * Math.tan(turn / 4)) / Math.tan(turn / 2);
    }
    go({ c1: add(p, into, t.before * fit * k), c2: add(q, out, -t.after * fit * k), p: q });
  };

  // ---------- the walk ----------
  for (let i = 0; i < n; i++) {
    corner(i);
    const { edge, flip } = sides[i];
    const on = edge ? s.features.map((f, index) => ({ f, index })).filter(x => x.f.edge === edge && x.f.kind !== 'slant') : [];
    if (!on.length) continue;
    const L = lens[i];
    const head = take[i].after * fit, tail = take[(i + 1) % n].before * fit;
    // Along the edge from its start (top or left), whichever way it is walked.
    const lo = flip ? tail : head, hi = L - (flip ? head : tail);
    const along: P = flip ? [-dirs[i][0], -dirs[i][1]] : dirs[i];
    const origin = flip ? verts[(i + 1) % n].p : verts[i].p;
    const inward: P = [-dirs[i][1], dirs[i][0]];
    const put = (q: P): P => add(add(origin, along, q[0]), inward, q[1]);
    const place = (segs: Seg[]) => (flip ? backwards(segs) : segs).forEach(g => go({ p: put(g.p), c1: g.c1 && put(g.c1), c2: g.c2 && put(g.c2) }));
    const deepest = (edge === 'top' || edge === 'bottom' ? h : w) * 0.95;
    const limit = (f: Feature) => (f.out ? f.deep : Math.min(f.deep, deepest));
    const mark = (f: Feature, index: number, a: number, b: number, m: number, tip: P) => placed.push({ feature: f, index, a: put([a, 0]), b: put([b, 0]), mid: put([m, 0]), tip: put(tip), along, inward, length: L, from: lo, to: hi });
    const pattern = on.find(x => WHOLE_EDGE.has(x.f.kind));
    if (pattern) {
      const f = { ...pattern.f, deep: limit(pattern.f) };
      place(drawPattern(f, lo, hi, L));
      mark(pattern.f, pattern.index, lo, hi, (lo + hi) / 2, [(lo + hi) / 2, f.out ? -f.deep : f.deep]);
      continue;
    }
    // Side by side, in order, inside the room between the corners; squeezed together when there is too little of it.
    const items = on.map(x => {
      const open = onSide(x.f) ? (x.f.at as 'start' | 'end') : null;
      const half = halfOf(x.f, L);
      const foot = open ? x.f.foot : 0;
      return { ...x, open, half, a: half - (open === 'start' ? foot : 0), b: half - (open === 'end' ? foot : 0), m: 0 };
    });
    const room = Math.max(0, hi - lo);
    const need = items.reduce((t, x) => t + x.a + x.b, 0);
    const k = need > room ? room / Math.max(1e-6, need) : 1;
    if (k < 0.98) problems.push(`the ${edge} edge is too short for what is on it at ${Math.round(w)} × ${Math.round(h)}: it is squeezed to ${Math.round(k * 100)}%`);
    for (const x of items) {
      x.a *= k;
      x.b *= k;
      x.m = x.f.at === 'start' ? lo + x.a : x.f.at === 'end' ? hi - x.b : at(x.f.at, L, 0);
    }
    items.sort((p, q) => p.m - q.m);
    let edge0 = lo;
    for (const x of items) (x.m = Math.max(x.m, edge0 + x.a)), (edge0 = x.m + x.b);
    edge0 = hi;
    for (const x of [...items].reverse()) (x.m = Math.min(x.m, edge0 - x.b)), (edge0 = x.m - x.a);
    const segs: Seg[] = [];
    for (const x of items) {
      const deep = limit(x.f);
      segs.push(...drawFeature(x.f, x.m, L, k, deep, x.open));
      const half = (ofLen(x.f.width, L) / 2) * k;
      mark(x.f, x.index, x.m - half, x.m + half, x.m, [x.m + (x.f.kind === 'tail' ? x.f.lean * k : 0), x.f.out ? -deep : deep]);
    }
    place(segs);
  }
  for (const [edge, tip] of tips) {
    const f = whole(edge, 'point')!;
    const [, a, b, , flip] = walk.find(x => x[0] === edge)!;
    const dir = unit(sub(b, a));
    const along: P = flip ? [-dir[0], -dir[1]] : dir;
    placed.push({ feature: f, index: s.features.indexOf(f), a, b, mid: lerp(a, b, 0.5), tip, along, inward: [-dir[1], dir[0]], length: len(sub(b, a)), from: 0, to: len(sub(b, a)) });
  }
  for (const f of s.features) {
    if (f.kind !== 'slant') continue;
    const [, a, b, , flip] = walk.find(x => x[0] === f.edge)!;
    const [from, to] = flip ? [b, a] : [a, b];
    const flat = f.edge === 'top' || f.edge === 'bottom';
    const inward: P = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] }[f.edge] as P;
    placed.push({ feature: f, index: s.features.indexOf(f), a: from, b: to, mid: lerp(from, to, 0.5), tip: f.deep < 0 ? from : to, along: flat ? [1, 0] : [0, 1], inward, length: len(sub(to, from)), from: 0, to: len(sub(to, from)) });
  }
  parts.push('Z');
  const over = { top: Math.max(0, -y0), right: Math.max(0, x1 - w), bottom: Math.max(0, y1 - h), left: Math.max(0, -x0) };
  for (const g of s.holes) parts.push(holePath(g, w, h, take.map(t => Math.max(t.before, t.after) * fit), f3));
  return { d: parts.join(''), over, placed, problems };
}

function cubicAt(a: P, b: P, c: P, d: P, t: number): P {
  const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t;
  return [a[0] * p + b[0] * q + c[0] * r + d[0] * s, a[1] * p + b[1] * q + c[1] * r + d[1] * s];
}

/** Holes run the other way round than the outline, so they are holes whichever fill rule is used. */
function holePath(g: Hole, w: number, h: number, corners: number[], f3: (v: number) => string): string {
  const slot = (cx: number, cy: number, sw: number, sh: number, r: number) => {
    const x = cx - sw / 2, y = cy - sh / 2, X = cx + sw / 2, Y = cy + sh / 2;
    r = Math.min(r, sw / 2, sh / 2);
    const k = r * (1 - K);
    const c = (...v: number[]) => `C${v.map(f3).join(' ')}`;
    const l = (a: number, b: number) => `L${f3(a)} ${f3(b)}`;
    return `M${f3(x + r)} ${f3(y)}${c(x + k, y, x, y + k, x, y + r)}${l(x, Y - r)}${c(x, Y - k, x + k, Y, x + r, Y)}${l(X - r, Y)}${c(X - k, Y, X, Y - k, X, Y - r)}${l(X, y + r)}${c(X, y + k, X - k, y, X - r, y)}Z`;
  };
  if (g.kind === 'circle') return slot(at(g.x, w, g.size / 2), at(g.y, h, g.size / 2), g.size, g.size, g.size / 2);
  if (g.kind === 'slot') {
    const sw = Math.min(ofLen(g.w, w), w);
    return slot(at(g.x, w, sw / 2), at(g.y, h, g.h / 2), sw, g.h, g.round);
  }
  // A line of dots from top to bottom, clear of what may be cut out of those edges.
  const x = at(g.x, w, g.size / 2), pad = Math.max(g.size + g.gap, Math.max(...corners));
  const room = h - pad * 2;
  const n = Math.max(1, Math.min(200, Math.floor((room + g.gap) / Math.max(1, g.size + g.gap))));
  const first = (h - (n * g.size + (n - 1) * g.gap)) / 2 + g.size / 2;
  return Array.from({ length: n }, (_, i) => slot(x, first + i * (g.size + g.gap), g.size, g.size, g.size / 2)).join('');
}

// ---------- for layers ----------

const read = new Map<string, Shape>();
/** parseShape, remembered: a recipe is read once, however often it is drawn. The result must not be changed. */
export function shapeOf(text: string): Shape {
  let s = read.get(text);
  if (!s) {
    if (read.size > 500) read.clear();
    read.set(text, (s = parseShape(text)));
  }
  return s;
}

/** The recipe of a layer with these properties, or null: only frames and rectangles have one. */
export function recipeOf(type: string, p: { shape?: unknown }): string | null {
  return (type === 'frame' || type === 'rectangle') && typeof p.shape === 'string' && p.shape.trim() ? p.shape : null;
}

const drawn = new Map<string, Outline>();
/** The outline of a frame or rectangle that has a recipe, or null when it is a plain box. */
export function layerOutline(type: string, p: { shape?: unknown; cornerRadius?: unknown }, w: number, h: number): Outline | null {
  const text = recipeOf(type, p);
  if (!text) return null;
  const key = `${text}|${w}|${h}|${Array.isArray(p.cornerRadius) ? p.cornerRadius.join() : p.cornerRadius}`;
  let o = drawn.get(key);
  if (!o) {
    if (drawn.size > 2000) drawn.clear();
    drawn.set(key, (o = shapeOutline(shapeOf(text), w, h, p.cornerRadius)));
  }
  return o;
}

/** Whether the outline can be stretched by its middle (9-slice): corners only, nothing on the edges. */
export function onlyCorners(s: Shape): boolean {
  return !s.features.length && !s.holes.length && !s.skew;
}
