// Turns a traced outline (a closed polygon that follows pixel edges, so it zig-zags in small steps and has little
// notches where colours were quantised) into a clean path: few smooth cubic curves, with sharp corners only where the
// shape really has a corner. It is what a person does by hand after tracing:
//   1. resample the outline evenly and smooth it, which removes the pixel steps and notches;
//   2. find the real corners (a big turn over a few pixels, not a one-pixel blip);
//   3. between corners, fit cubic Bézier curves with as few pieces as hold the shape within a tolerance
//      (least-squares fitting with Newton reparameterisation, after Philip J. Schneider, "An Algorithm for
//      Automatically Fitting Digitized Curves", Graphics Gems, 1990).
export type Pt = { x: number; y: number };

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const len = (a: Pt) => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const norm = (a: Pt): Pt => {
  const l = len(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};

export type FitOptions = {
  /** Largest distance (in the outline's units) a fitted curve may stray from the smoothed outline. */
  tolerance: number;
  /** Turns sharper than this (degrees, measured over `cornerSpan`) stay corners. */
  cornerAngle: number;
  /** How far either side of a point (in units) the corner test looks: blips shorter than this are smoothed away. */
  cornerSpan: number;
  /** Smoothing passes over the resampled outline. */
  smoothing: number;
  /** Spacing of the resampled points. */
  step: number;
};

/** Even spacing along a closed polygon. */
function resample(poly: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  const n = poly.length;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const d = dist(a, b);
    if (d < 1e-9) continue;
    let t = carry;
    while (t < d) {
      out.push({ x: a.x + ((b.x - a.x) * t) / d, y: a.y + ((b.y - a.y) * t) / d });
      t += step;
    }
    carry = t - d;
  }
  return out.length >= 3 ? out : poly.slice();
}

/** Turning angle (degrees) at each point, between the directions to the points `span` back and `span` ahead. */
function turning(p: Pt[], span: number): number[] {
  const n = p.length;
  return p.map((pt, i) => {
    const a = p[(i - span + n) % n], b = p[(i + span) % n];
    const u = norm(sub(pt, a)), v = norm(sub(b, pt));
    return (Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI;
  });
}

/** Smoothing that leaves corner points where they are (and their neighbours pull towards them, not around them). */
function smooth(p: Pt[], fixed: Set<number>, passes: number): Pt[] {
  let cur = p;
  const n = p.length;
  for (let k = 0; k < passes; k++) {
    cur = cur.map((pt, i) => {
      if (fixed.has(i)) return pt;
      const a = cur[(i - 1 + n) % n], b = cur[(i + 1) % n];
      return { x: (a.x + 2 * pt.x + b.x) / 4, y: (a.y + 2 * pt.y + b.y) / 4 };
    });
  }
  return cur;
}

/**
 * Indices of corners: local maxima of the turning angle above the threshold, at least `span` apart. The turn is
 * measured over `span` and over twice that, taking the larger: a corner in an anti-aliased picture is spread over a
 * few pixels, and only the longer measure sees all of its turn (gentle curves still turn little over either).
 */
function corners(p: Pt[], span: number, angle: number): number[] {
  const short = turning(p, span), long = turning(p, span * 2);
  const turn = short.map((t, i) => Math.max(t, long[i] * 0.85));
  const n = p.length;
  const found: number[] = [];
  for (let i = 0; i < n; i++) {
    if (turn[i] < angle) continue;
    let peak = true;
    for (let k = 1; k <= span; k++) if (turn[(i + k) % n] > turn[i] || turn[(i - k + n) % n] > turn[i]) peak = false;
    if (peak && (!found.length || i - found[found.length - 1] > span)) found.push(i);
  }
  if (found.length > 1 && found[0] + n - found[found.length - 1] <= span) found.pop();
  return found;
}

// ---------- Schneider cubic fitting ----------

type Bez = [Pt, Pt, Pt, Pt];

function bezPt(b: Bez, t: number): Pt {
  const mt = 1 - t;
  const a = mt * mt * mt, c = 3 * mt * mt * t, d = 3 * mt * t * t, e = t * t * t;
  return { x: a * b[0].x + c * b[1].x + d * b[2].x + e * b[3].x, y: a * b[0].y + c * b[1].y + d * b[2].y + e * b[3].y };
}
function bezD1(b: Bez, t: number): Pt {
  const mt = 1 - t;
  return add(add(mul(sub(b[1], b[0]), 3 * mt * mt), mul(sub(b[2], b[1]), 6 * mt * t)), mul(sub(b[3], b[2]), 3 * t * t));
}
function bezD2(b: Bez, t: number): Pt {
  return add(mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * (1 - t)), mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t));
}

function chordParams(d: Pt[]): number[] {
  const u = [0];
  for (let i = 1; i < d.length; i++) u.push(u[i - 1] + dist(d[i], d[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map(x => x / total);
}

function generate(d: Pt[], u: number[], t1: Pt, t2: Pt): Bez {
  const first = d[0], last = d[d.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < d.length; i++) {
    const t = u[i], mt = 1 - t;
    const b0 = mt * mt * mt, b1 = 3 * mt * mt * t, b2 = 3 * mt * t * t, b3 = t * t * t;
    const a1 = mul(t1, b1), a2 = mul(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const tmp = sub(d[i], add(mul(first, b0 + b1), mul(last, b2 + b3)));
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let alpha1 = det ? (x0 * c11 - x1 * c01) / det : 0;
  let alpha2 = det ? (c00 * x1 - c01 * x0) / det : 0;
  const segLen = dist(first, last);
  const eps = 1e-6 * segLen;
  if (alpha1 < eps || alpha2 < eps) alpha1 = alpha2 = segLen / 3;
  return [first, add(first, mul(t1, alpha1)), add(last, mul(t2, alpha2)), last];
}

function maxError(d: Pt[], b: Bez, u: number[]): { err: number; at: number } {
  let err = 0, at = Math.floor(d.length / 2);
  for (let i = 1; i < d.length - 1; i++) {
    const e = dist(bezPt(b, u[i]), d[i]);
    if (e > err) {
      err = e;
      at = i;
    }
  }
  return { err, at };
}

function reparam(d: Pt[], u: number[], b: Bez): number[] {
  return u.map((t, i) => {
    const p = bezPt(b, t), q1 = bezD1(b, t), q2 = bezD2(b, t);
    const diff = sub(p, d[i]);
    const num = dot(diff, q1), den = dot(q1, q1) + dot(diff, q2);
    const nt = den ? t - num / den : t;
    return Math.max(0, Math.min(1, nt));
  });
}

function fit(d: Pt[], t1: Pt, t2: Pt, tol: number, out: Bez[], depth = 0) {
  if (d.length === 2) {
    const l = dist(d[0], d[1]) / 3;
    out.push([d[0], add(d[0], mul(t1, l)), add(d[1], mul(t2, l)), d[1]]);
    return;
  }
  let u = chordParams(d);
  let b = generate(d, u, t1, t2);
  let { err, at } = maxError(d, b, u);
  if (err <= tol) return void out.push(b);
  if (err <= tol * 4) {
    for (let k = 0; k < 6; k++) {
      u = reparam(d, u, b);
      b = generate(d, u, t1, t2);
      ({ err, at } = maxError(d, b, u));
      if (err <= tol) return void out.push(b);
    }
  }
  if (depth > 40) return void out.push(b);
  // Split at the worst point, with a shared tangent there so the join is smooth.
  at = Math.max(1, Math.min(d.length - 2, at));
  const tc = norm(sub(d[at - 1], d[at + 1]));
  fit(d.slice(0, at + 1), t1, tc, tol, out, depth + 1);
  fit(d.slice(at), mul(tc, -1), t2, tol, out, depth + 1);
}

const r = (v: number) => Math.round(v * 100) / 100;

/**
 * SVG path data (M ... C ... Z) for a closed traced outline. `scale` multiplies the result (the trace may have been
 * made at a smaller size than the picture).
 */
export function fitClosedOutline(poly: Pt[], o: FitOptions, scale = 1): string {
  if (poly.length < 3) return '';
  let p = resample(poly, o.step);
  if (p.length < 6) {
    return 'M ' + p.map(q => `${r(q.x * scale)} ${r(q.y * scale)}`).join(' L ') + ' Z';
  }
  const span = Math.max(2, Math.round(o.cornerSpan / o.step));
  // Corners found on the raw outline survive the smoothing; then look again on the smooth one.
  const pre = new Set(corners(p, span, o.cornerAngle + 10));
  p = smooth(p, pre, o.smoothing);
  const cs = corners(p, span, o.cornerAngle);
  const n = p.length;
  // Tangent at a point: along the outline, from the points either side (one-sided at corners).
  const tangentAt = (i: number, dir: 1 | -1, corner: boolean): Pt => {
    if (corner) return norm(sub(p[(i + dir * Math.min(span, 3) + n) % n], p[i]));
    return mul(norm(sub(p[(i + 2) % n], p[(i - 2 + n) % n])), dir);
  };
  const beziers: Bez[] = [];
  const tol = o.tolerance;
  if (!cs.length) {
    // A smooth closed loop (a circle, a blob): cut it at its leftmost point, tangent continuous across the seam.
    let s = 0;
    for (let i = 1; i < n; i++) if (p[i].x < p[s].x) s = i;
    const ring = [...p.slice(s), ...p.slice(0, s), p[s]];
    fit(ring, tangentAt(s, 1, false), tangentAt(s, -1, false), tol, beziers);
  } else {
    for (let k = 0; k < cs.length; k++) {
      const a = cs[k], b = cs[(k + 1) % cs.length];
      const piece: Pt[] = [];
      for (let i = a; ; i = (i + 1) % n) {
        piece.push(p[i]);
        if (i === b && piece.length > 1) break;
      }
      // A run that is (nearly) straight is one line.
      const chord = sub(piece[piece.length - 1], piece[0]);
      const cl = len(chord);
      const straight = cl > 0 && piece.every(q => Math.abs((q.x - piece[0].x) * chord.y - (q.y - piece[0].y) * chord.x) / cl <= tol * 0.6);
      if (straight || piece.length <= 2) {
        const l = cl / 3, t = norm(chord);
        beziers.push([piece[0], add(piece[0], mul(t, l)), sub(piece[piece.length - 1], mul(t, l)), piece[piece.length - 1]]);
      } else fit(piece, tangentAt(a, 1, true), tangentAt(b, -1, true), tol, beziers);
    }
  }
  const s = (q: Pt) => `${r(q.x * scale)} ${r(q.y * scale)}`;
  let dstr = `M ${s(beziers[0][0])}`;
  for (const b of beziers) {
    // Straight pieces (handles on the chord) are written as lines: cleaner to edit.
    const chord = sub(b[3], b[0]);
    const cl = len(chord);
    const onLine = (q: Pt) => (cl ? Math.abs((q.x - b[0].x) * chord.y - (q.y - b[0].y) * chord.x) / cl : 0) < 0.05;
    dstr += onLine(b[1]) && onLine(b[2]) ? ` L ${s(b[3])}` : ` C ${s(b[1])} ${s(b[2])} ${s(b[3])}`;
  }
  return dstr + ' Z';
}
