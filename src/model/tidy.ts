// Tidy up: puts a loose handful of layers into a neat row, column or grid. Only numbers here (boxes in, new corners
// out), so it runs in node (tests/tidy-unit.mjs); src/editor/tidy.ts applies the result to the design.

export type Box = { key: string; x: number; y: number; w: number; h: number };
export type Align = 'start' | 'center' | 'end';
export type TidyPlan = {
  /** 'stack': rows under each other that do not share columns, such as a title over two buttons. */
  kind: 'row' | 'column' | 'grid' | 'stack';
  /** Space between neighbours: sideways and downwards. */
  gapX: number;
  gapY: number;
  /** How layers of different sizes sit in their row (y) and column (x). */
  alignX: Align;
  alignY: Align;
  /** The layers in reading order; null is an empty place in a grid. */
  rows: (string | null)[][];
  /** New top-left corner of every layer, not rounded. */
  to: Map<string, { x: number; y: number }>;
};

type Axis = 'x' | 'y';
const size = (b: Box, a: Axis) => (a === 'x' ? b.w : b.h);
const DEFAULT_GAP = 16; // for layers that lie on top of each other

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** How much two layers cover each other along `a`, as a part of the smaller one (0 or less: not at all). */
const share = (p: Box, q: Box, a: Axis) => (Math.min(p[a] + size(p, a), q[a] + size(q, a)) - Math.max(p[a], q[a])) / Math.max(1e-6, Math.min(size(p, a), size(q, a)));

/**
 * Why tidying would pull a design apart instead of lining it up: 'on top' when a layer lies on a larger one (a button's
 * text on its background), 'beside' when one stands beside several stacked ones (a picture with a title and a subtitle).
 */
export function whyNot(boxes: Box[]): 'on top' | 'beside' | null {
  const area = (b: Box) => b.w * b.h;
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const p = boxes[i], q = boxes[j];
      // Copies of one size in a pile are fine: they get spread out.
      if (share(p, q, 'x') > 0.9 && share(p, q, 'y') > 0.9 && Math.min(area(p), area(q)) < 0.8 * Math.max(area(p), area(q))) return 'on top';
    }
  for (const row of lines(boxes, 'y'))
    for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length; j++) if (share(row[i], row[j], 'x') >= 0.5 && share(row[i], row[j], 'y') <= 0) return 'beside';
  return null;
}

/** Boxes that share a line along `a` (a row when a = 'y'): each overlaps the largest one in it by at least half. */
function lines(boxes: Box[], a: Axis): Box[][] {
  const out: { ref: Box; items: Box[] }[] = [];
  for (const b of [...boxes].sort((p, q) => p[a] + size(p, a) / 2 - q[a] - size(q, a) / 2)) {
    const last = out[out.length - 1];
    if (last) {
      const { ref } = last;
      if (share(ref, b, a) >= 0.5) {
        last.items.push(b);
        if (size(b, a) > size(ref, a)) last.ref = b;
        continue;
      }
    }
    out.push({ ref: b, items: [b] });
  }
  return out.map(l => l.items);
}

/** The alignment the layers are closest to already. */
function nearestAlign(groups: Box[][], a: Axis): Align {
  let best: Align = 'start', cost = Infinity;
  for (const m of ['start', 'center', 'end'] as const) {
    let c = 0;
    for (const g of groups) {
      const mid = median(g.map(b => anchor(b, a, m)));
      for (const b of g) c += Math.abs(anchor(b, a, m) - mid);
    }
    if (c < cost - 0.01) (best = m), (cost = c);
  }
  return best;
}

function arrange(boxes: Box[]): { kind: TidyPlan['kind']; rows: (Box | null)[][] } {
  const byX = (l: Box[]) => [...l].sort((p, q) => p.x - q.x || p.y - q.y);
  const rows = lines(boxes, 'y').map(byX);
  const cols = lines(boxes, 'x');
  if (rows.length === 1) return { kind: 'row', rows };
  // One layer per row: a column, or a slanted line. The longer way it runs is the way it was meant.
  if (rows.every(r => r.length === 1)) {
    if (cols.length === 1) return { kind: 'column', rows };
    const span = (a: Axis) => Math.max(...boxes.map(b => b[a] + size(b, a) / 2)) - Math.min(...boxes.map(b => b[a] + size(b, a) / 2));
    return span('x') > span('y') ? { kind: 'row', rows: [byX(boxes)] } : { kind: 'column', rows };
  }
  // A layer as wide as several in another row (a title over two buttons): the rows have nothing to do with each other.
  if (boxes.some(b => rows.some(r => !r.includes(b) && r.filter(o => share(b, o, 'x') >= 0.5).length > 1))) return { kind: 'stack', rows };
  // A grid that already has clear columns keeps its empty places; otherwise each row fills up from the left.
  const colOf = new Map<Box, number>();
  cols.forEach((c, i) => c.forEach(b => colOf.set(b, i)));
  const clear = rows.every(r => new Set(r.map(b => colOf.get(b))).size === r.length) && rows.length * cols.length <= boxes.length * 2;
  const n = clear ? cols.length : Math.max(...rows.map(r => r.length));
  return {
    kind: 'grid',
    rows: rows.map(r => {
      const line: (Box | null)[] = Array(n).fill(null);
      r.forEach((b, i) => (line[clear ? colOf.get(b)! : i] = b));
      return line;
    }),
  };
}

const anchor = (b: Box, a: Axis, m: Align) => b[a] + (m === 'start' ? 0 : m === 'center' ? size(b, a) / 2 : size(b, a));

/**
 * The spaces between neighbours along `a`, measured
 * between the cells, not between the layers: a small layer in a big cell does not make the space bigger.
 */
function gapsAlong(lists: (Box | null)[][], a: Axis, cells: number[], m: Align): number[] {
  const out: number[] = [];
  const part = m === 'start' ? 0 : m === 'center' ? 0.5 : 1;
  for (const l of lists)
    for (let i = 1; i < l.length; i++) {
      const p = l[i - 1], q = l[i];
      if (p && q) out.push(anchor(q, a, m) - cells[i] * part - (anchor(p, a, m) - cells[i - 1] * part) - cells[i - 1]);
    }
  return out;
}
const usual = (g: number[]) => {
  if (!g.length) return DEFAULT_GAP;
  const m = Math.round(median(g));
  return m < 0 ? DEFAULT_GAP : m;
};
const solid = (l: (Box | null)[]) => l.filter((b): b is Box => !!b);

function read(boxes: Box[]) {
  const { kind, rows } = arrange(boxes);
  if (kind === 'stack') {
    // Every row is a block of its own: lined up inside like a row, and with the other blocks like a column.
    const lines = rows.map(solid);
    const edge = (l: Box[], a: Axis) => Math.min(...l.map(b => b[a]));
    const blocks = lines.map((l): Box => ({ key: '', x: edge(l, 'x'), y: edge(l, 'y'), w: Math.max(...l.map(b => b.x + b.w)) - edge(l, 'x'), h: Math.max(...l.map(b => b.h)) }));
    const alignX = nearestAlign([blocks], 'x');
    const alignY = nearestAlign(lines, 'y');
    const rowH = blocks.map(b => b.h);
    // The top of each row is where its layers' shared line says it is, as for the rows of a grid.
    const gapsY = gapsAlong([lines.map(l => l[0])], 'y', rowH, alignY);
    return { kind, rows, alignX, alignY, colW: [], rowH, gapsX: lines.flatMap(l => l.slice(1).map((b, i) => b.x - l[i].x - l[i].w)), gapsY };
  }
  const cols = rows[0].map((_, i) => rows.map(r => r[i]));
  const alignX = kind === 'row' ? 'start' : nearestAlign(cols.map(solid), 'x');
  const alignY = kind === 'column' ? 'start' : nearestAlign(rows.map(solid), 'y');
  const colW = cols.map(c => Math.max(...solid(c).map(b => b.w)));
  const rowH = rows.map(r => Math.max(...solid(r).map(b => b.h)));
  return { kind, rows, alignX, alignY, colW, rowH, gapsX: gapsAlong(rows, 'x', colW, alignX), gapsY: gapsAlong(cols, 'y', rowH, alignY) };
}

/** Where each layer goes. `gap` sets the space between them; without it the space they mostly have now is kept. */
export function tidyPlan(boxes: Box[], gap?: number): TidyPlan | null {
  if (boxes.length < 2) return null;
  let plan = planOnce(boxes, gap);
  // Rows that were pushed straight can turn out to share columns: go on until tidying again would change nothing.
  for (let i = 0; i < 4 && plan.kind === 'stack'; i++) {
    const next = planOnce(boxes.map(b => ({ ...b, ...plan.to.get(b.key)! })), gap);
    const done = next.kind === 'stack' && [...next.to].every(([k, p]) => Math.abs(p.x - plan.to.get(k)!.x) + Math.abs(p.y - plan.to.get(k)!.y) < 0.5);
    plan = next;
    if (done) break;
  }
  return plan;
}

function planOnce(boxes: Box[], gap?: number): TidyPlan {
  const { kind, rows, alignX, alignY, colW, rowH, gapsX, gapsY } = read(boxes);
  const gapX = gap ?? usual(gapsX);
  const gapY = gap ?? usual(gapsY);
  const place = (from: number, room: number, own: number, m: Align) => from + (m === 'start' ? 0 : m === 'center' ? (room - own) / 2 : room - own);
  const to: TidyPlan['to'] = new Map();
  const left = Math.min(...boxes.map(b => b.x));
  const rowW = rows.map(r => solid(r).reduce((t, b) => t + b.w + gapX, -gapX));
  const widest = Math.max(...rowW);
  let y = Math.min(...boxes.map(b => b.y));
  rows.forEach((r, ri) => {
    let x = kind === 'stack' ? place(left, widest, rowW[ri], alignX) : left;
    r.forEach((b, ci) => {
      const room = kind === 'stack' ? b!.w : colW[ci];
      if (b) to.set(b.key, { x: place(x, room, b.w, alignX), y: place(y, rowH[ri], b.h, alignY) });
      x += room + gapX;
    });
    y += rowH[ri] + gapY;
  });
  return { kind, gapX, gapY, alignX, alignY, rows: rows.map(r => r.map(b => b?.key ?? null)), to };
}

/** The space between the layers as they are now: one number when it is the same everywhere, null when it is not. */
export function spacingOf(boxes: Box[]): number | null {
  if (boxes.length < 2) return null;
  const { gapsX, gapsY } = read(boxes);
  const g = [...gapsX, ...gapsY];
  return g.length && Math.max(...g) - Math.min(...g) <= 1.01 ? Math.max(0, Math.round(median(g))) : null;
}

/** Equal space between layers along one axis; the first and last stay where they are. */
export function spaceEvenly(boxes: Box[], a: Axis): Map<string, number> {
  const to = new Map<string, number>();
  if (boxes.length < 3) return to;
  const s = [...boxes].sort((p, q) => p[a] + size(p, a) / 2 - q[a] - size(q, a) / 2);
  const first = s[0], last = s[s.length - 1];
  const gap = (last[a] - first[a] - s.slice(0, -1).reduce((t, b) => t + size(b, a), 0)) / (s.length - 1);
  let at = first[a];
  for (const b of s) {
    to.set(b.key, at);
    at += size(b, a) + gap;
  }
  return to;
}

/** Whether a grid can be rows of auto layout inside a column without anything moving: full rows, equal columns. */
export function regularGrid(boxes: Box[], plan: TidyPlan): boolean {
  const by = new Map(boxes.map(b => [b.key, b]));
  const width: number[] = [];
  return plan.rows.every(r => {
    let ended = false;
    return r.every((k, i) => {
      if (!k) return (ended = true);
      const w = by.get(k)!.w;
      return !ended && Math.abs((width[i] ??= w) - w) < 0.5;
    });
  });
}
