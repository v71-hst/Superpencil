// The opening of the app and the stage of the introduction, as pictures: every function here draws what there is to see at
// a moment `t` (seconds) and keeps nothing, so any moment can be looked at on its own (tests/app-preview.mjs does, in
// node). stage.ts runs the clock. All timings are in the constants below.

// ---------- timings (seconds) ----------

/** The title sequence of the first run, one shot. */
export const FILM = {
  /** The light comes up. */
  glow: [0, 1.0],
  /** The pen: when it touches down for each stroke of the mark, and lifts. */
  strokes: [
    [0.4, 1.02],
    [1.12, 1.62],
    [1.7, 2.02],
  ],
  /** Paint rises in the mark. */
  fill: [2.02, 2.36],
  /** The mark takes the weight, and the ring goes out over the dots. */
  ring: [2.3, 3.5],
  /** A light passes over the mark. */
  sweep: [2.46, 2.86],
  /** The first letter falls; each next one this much later; the time one takes to land. */
  word: 2.44,
  letter: 0.038,
  land: 0.17,
  /** The camera leans back, then goes through the mark. */
  push: [3.42, 4.32],
  lean: 0.17,
  /** The first step of the introduction starts to arrive while the camera is still moving. */
  arrive: 3.98,
  end: 4.32,
} as const;

/** Moments at which everything stands still for a blink, so that a hit is felt: [when, for how long]. */
export const HITS: readonly (readonly [number, number])[] = [
  [2.34, 0.08],
  [3.0, 0.07],
];

/** The stage of the introduction. */
export const SHOW = {
  /** Between two steps. */
  travel: 0.75,
  /** The new theme runs over the stage from where it was chosen. */
  flood: 0.7,
  /** The line from the app to a chat, and what it sets off when it lands. */
  link: 0.52,
  /** Sparks and the ring in the dots. */
  sparks: 0.85,
  ripple: 0.95,
  /** The end: everything is drawn in, then let go into the start page. */
  gather: 0.2,
  release: 0.95,
} as const;

/** Length of the film on the clock, hit-pauses included. */
export const FILM_LENGTH = FILM.end + HITS.reduce((s, h) => s + h[1], 0);

/** What the clock says -> how far the film is. */
export function filmTime(clock: number): number {
  let t = clock;
  for (const [at, rest] of HITS) {
    if (t <= at) break;
    t = Math.max(at, t - rest);
  }
  return t;
}
/** The other way round. */
export const clockAt = (t: number) => t + HITS.reduce((s, h) => s + (t > h[0] ? h[1] : 0), 0);

// ---------- movement ----------

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** How far `t` is through [from, to], 0..1. */
export const part = (t: number, [a, b]: readonly [number, number] | readonly number[]) => clamp((t - a) / (b - a));
export const easeOut = (k: number) => 1 - (1 - k) ** 3;
export const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const smooth = (k: number) => k * k * (3 - 2 * k);
/** 0 -> 1 with a little overshoot. `hz`: swings a second; `damp`: 1 = none. */
export function spring(t: number, hz = 2.6, damp = 0.55): number {
  if (t <= 0) return 0;
  const w = hz * 2 * Math.PI, d = w * Math.sqrt(1 - damp * damp);
  return 1 - Math.exp(-damp * w * t) * (Math.cos(d * t) + ((damp * w) / d) * Math.sin(d * t));
}
/** The same spring for CSS and for element.animate(): an easing of the length `seconds`. */
export function springEase(seconds: number, hz = 2.6, damp = 0.55, points = 36): string {
  const at = Array.from({ length: points + 1 }, (_, i) => (i === points ? 1 : +spring((i / points) * seconds, hz, damp).toFixed(3)));
  return `linear(${at.join(', ')})`;
}
/** Things that arrive: 700 ms, a little too far, and back. */
export const SPRING = springEase(0.7);
export const SPRING_MS = 700;
/** Numbers that look random and are the same every time. */
export function dice(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- colours ----------

export type Theme = 'dark' | 'light';
export const LOOK = {
  dark: { bg: '#0c0c0f', dot: '#4a4a53', ink: '#ffffff', line: '#3d99ff', hot: '#d946ef', head: '#ffffff', blue: '38,96,168', pink: '150,48,168', glow: 0.42 },
  light: { bg: '#f2f2f7', dot: '#b9b9c4', ink: '#111114', line: '#1a73db', hot: '#b524cc', head: '#1a73db', blue: '38,96,168', pink: '150,48,168', glow: 0.17 },
} as const;
type Look = (typeof LOOK)[Theme];

const BLUE = [61, 153, 255], PINK = [217, 70, 239];
const between = (k: number, a = BLUE, b = PINK) => a.map((v, i) => Math.round(mix(v, b[i], clamp(k))));
const rgba = (c: readonly number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a).toFixed(3)})`;

// ---------- the mark ----------

const BODY = 'M398 332A270 106 0 0 1 938 332L938 872A270 92 0 0 1 398 872Z';
const MOUTH =
  'M452.5 345A215.5 63 0 0 1 883.5 345A215.5 63 0 0 1 846 380.5L846 622A39 39 0 0 1 768 622L768 572C768 556 758 544 742 543L724 542.5C708 541 699 528 697 508C694 470 686 440 655 420C632 407 598 405.5 560 399.5A215.5 63 0 0 1 452.5 345Z';
const GAP = 'M398 612L432 601L506 573L573 536L583 540L579.2 567.1C556 583 524 600 482 617.6C456 628 428 638.5 398 649Z';
const HANDLE = 'M398 421.5C352 442 303 480 274 520C266 533 258.5 549 257 566C256 596 277 625 315 630C345 634 392 623 431 610C480 592 530 569 573 544L582.7 547.4L590 506L500 440Z';
const EYE = 'M398 480C380 491 364 502 350 513C334 525 320 541 317 556C316 565 320 570 326 570.5C350 571 378 566 398 557Z';
const RING = 'M581 557.2A52 52 0 1 0 538.4 499.7';
/** What the camera goes through: the middle of the bucket's opening. The mark's own middle is MID. */
const EYE_AT = { x: 700, y: 372 };
const MID = { x: 640, y: 595 };

/** The strokes as the pen draws them (the arcs written as curves). */
const STROKES = [
  // the bucket: up the left side, over the top, down, and back along the bottom
  'M398 872L398 332C398 273.5 518.9 226 668 226C817.1 226 938 273.5 938 332L938 872C938 922.8 817.1 964 668 964C518.9 964 398 922.8 398 872',
  // its opening and the drip
  'M846 380.5C869.8 370.2 883.5 358.1 883.5 345C883.5 310.2 787 282 668 282C549 282 452.5 310.2 452.5 345C452.5 369.3 497.2 390.3 560 399.5C598 405.5 632 407 655 420C686 440 694 470 697 508C699 528 708 541 724 542.5L742 543C758 544 768 556 768 572L768 622C768 643.5 785.5 661 807 661C828.5 661 846 643.5 846 622L846 380.5',
  // the handle
  'M398 421.5C352 442 303 480 274 520C266 533 258.5 549 257 566C256 596 277 625 315 630C345 634 392 623 431 610C480 592 530 569 573 544',
];
type Line = { x: number[]; y: number[]; at: number[]; length: number };

/** A path of M, L and C as points with their distance from the start. */
function trace(d: string): Line {
  const line: Line = { x: [], y: [], at: [], length: 0 };
  const put = (x: number, y: number) => {
    const n = line.x.length;
    if (n) line.length += Math.hypot(x - line.x[n - 1], y - line.y[n - 1]);
    line.x.push(x), line.y.push(y), line.at.push(line.length);
  };
  for (const [, c, rest] of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const v = rest.trim().split(/[\s,]+/).map(Number);
    if (c !== 'C') for (let i = 0; i < v.length; i += 2) put(v[i], v[i + 1]);
    else
      for (let i = 0; i < v.length; i += 6) {
        const x0 = line.x[line.x.length - 1], y0 = line.y[line.y.length - 1];
        for (let k = 1; k <= 20; k++) {
          const t = k / 20, u = 1 - t, a = u * u * u, b = 3 * u * u * t, e = 3 * u * t * t, f = t * t * t;
          put(a * x0 + b * v[i] + e * v[i + 2] + f * v[i + 4], a * y0 + b * v[i + 1] + e * v[i + 3] + f * v[i + 5]);
        }
      }
  }
  return line;
}
const LINES = STROKES.map(trace);

function pointOn(l: Line, dist: number): [number, number] {
  let i = 1;
  while (i < l.at.length - 1 && l.at[i] < dist) i++;
  const k = clamp((dist - l.at[i - 1]) / (l.at[i] - l.at[i - 1] || 1));
  return [mix(l.x[i - 1], l.x[i], k), mix(l.y[i - 1], l.y[i], k)];
}

/** Where the pen is: on a stroke, or in the air on its way to the next one. */
function penAt(t: number): [number, number] {
  const S = FILM.strokes;
  if (t <= S[0][0]) {
    // It comes in from below the left edge of the bucket.
    const k = easeOut(clamp((t - S[0][0] + 0.26) / 0.26));
    return [mix(120, LINES[0].x[0], k), mix(1240, LINES[0].y[0], k)];
  }
  for (let i = 0; i < S.length; i++) {
    if (t <= S[i][1]) return pointOn(LINES[i], LINES[i].length * easeInOut(part(t, S[i])) ** 0.92);
    if (i + 1 < S.length && t < S[i + 1][0]) {
      const a = pointOn(LINES[i], LINES[i].length), b = [LINES[i + 1].x[0], LINES[i + 1].y[0]];
      const k = easeInOut(part(t, [S[i][1], S[i + 1][0]]));
      return [mix(a[0], b[0], k), mix(a[1], b[1], k) - Math.sin(k * Math.PI) * 90];
    }
  }
  // Done: it flies off to the upper right.
  const last = LINES[LINES.length - 1], k = (t - S[S.length - 1][1]) / 0.3;
  return [last.x[last.x.length - 1] + k * k * 1500 + k * 260, last.y[last.y.length - 1] - k * 700 - k * k * 900];
}

// ---------- drawing ----------

export type Ctx = CanvasRenderingContext2D;
const paths = new Map<string, Path2D>();
const path = (d: string) => paths.get(d) ?? paths.set(d, new Path2D(d)).get(d)!;

/** Blue from the upper left, magenta from the lower right (the banner's light). `strength` 0..1. */
export function drawGlow(ctx: Ctx, w: number, h: number, look: Look, strength: number, px = 0, py = 0) {
  if (strength <= 0) return;
  const g = (x: number, y: number, r: number, rgb: string, a: number) => {
    const s = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [at, k] of [[0, 1], [0.25, 0.66], [0.5, 0.31], [0.75, 0.08], [1, 0]] as const) s.addColorStop(at, `rgba(${rgb},${(a * k).toFixed(4)})`);
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, w, h);
  };
  const size = Math.hypot(w, h);
  g(-w * 0.04 + px, -h * 0.08 + py, size * mix(0.4, 0.66, strength), look.blue, look.glow * strength);
  g(w * 1.03 + px, h * 1.06 + py, size * mix(0.35, 0.58, strength), look.pink, look.glow * 0.8 * strength);
}

export type Ripple = { x: number; y: number; r: number; force: number };

/**
 * The dots of the canvas. `zoom` spreads them from (cx, cy); `streak` draws them out along the way they go (a fast camera);
 * a ripple pushes them outwards and lights them as it passes.
 */
export function drawDots(ctx: Ctx, w: number, h: number, look: Look, o: { step?: number; size?: number; alpha: number; zoom?: number; x?: number; y?: number; streak?: number; streakX?: number; ripples?: Ripple[]; clear?: number }) {
  if (o.alpha <= 0.004) return;
  const step = (o.step ?? 24) * (o.zoom ?? 1), size = (o.size ?? 1.6) * Math.min(1.6, Math.max(0.8, o.zoom ?? 1));
  const cx = w / 2, cy = h / 2;
  const mod = (v: number) => ((v % step) + step) % step;
  const x0 = mod(cx + (o.x ?? 0)) - step, y0 = mod(cy + (o.y ?? 0)) - step;
  const ripples = o.ripples?.filter(r => r.force > 0.02) ?? [];
  const lit: number[] = [];
  ctx.globalAlpha = o.alpha;
  ctx.fillStyle = look.dot;
  ctx.strokeStyle = look.dot;
  ctx.lineWidth = size;
  const drawn = !!(o.streak || o.streakX);
  if (drawn) ctx.beginPath();
  for (let y = y0; y < h + step; y += step)
    for (let x = x0; x < w + step; x += step) {
      let dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (o.clear && d < o.clear) continue; // calm behind the mark
      if (drawn) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * (o.streak ?? 0) + (o.streakX ?? 0), y + dy * (o.streak ?? 0) + 0.01);
        continue;
      }
      let px = x, py = y, light = 0;
      for (const r of ripples) {
        dx = x - r.x, dy = y - r.y;
        const from = Math.hypot(dx, dy) || 1, band = Math.exp(-(((from - r.r) / 46) ** 2)) * r.force;
        if (band < 0.02) continue;
        px += (dx / from) * 13 * band, py += (dy / from) * 13 * band;
        light = Math.max(light, band);
      }
      if (light > 0.06) lit.push(px, py, light);
      else ctx.fillRect(px - size / 2, py - size / 2, size, size);
    }
  if (drawn) ctx.stroke();
  for (let i = 0; i < lit.length; i += 3) {
    const k = lit[i + 2], s = size * (1 + k * 1.1);
    ctx.globalAlpha = clamp(o.alpha + k * 0.8);
    ctx.fillStyle = rgba(between(lit[i] / w), 1);
    ctx.fillRect(lit[i] - s / 2, lit[i + 1] - s / 2, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Sparks thrown from a point; `age` in seconds. The same seed throws the same ones. */
export function drawSparks(ctx: Ctx, x: number, y: number, age: number, o: { seed?: number; count?: number; reach?: number; up?: number } = {}) {
  if (age < 0 || age > SHOW.sparks) return;
  const roll = dice(o.seed ?? 7), n = o.count ?? 22, reach = o.reach ?? 150;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + roll() * 0.5, v = reach * (0.35 + roll() * 0.65), life = SHOW.sparks * (0.45 + roll() * 0.55), tint = roll(), thick = 1.4 + roll() * 1.6;
    if (age > life) continue;
    const at = (s: number) => {
      const out = v * (1 - Math.exp(-7 * s));
      return [x + Math.cos(a) * out, y + Math.sin(a) * out - (o.up ?? 0) * s + 190 * s * s] as const;
    };
    const [x1, y1] = at(age), [x0, y0] = at(Math.max(0, age - 0.035));
    ctx.globalAlpha = (1 - age / life) ** 0.8;
    ctx.strokeStyle = rgba(between(tint), 1);
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1 + 0.01, y1);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** The mark, painted up to `level` (0..1) from below. Units of the mark; the caller has set the camera. */
function drawInk(ctx: Ctx, look: Look, level: number, t: number, alpha: number) {
  if (level <= 0 || alpha <= 0) return;
  ctx.save();
  if (level < 1) {
    // The surface of the paint still swings while it rises.
    const top = mix(990, 200, level), wave = 26 * (1 - level) + 6;
    ctx.beginPath();
    ctx.moveTo(150, 1100);
    for (let x = 150; x <= 1050; x += 30) ctx.lineTo(x, top + Math.sin(x / 95 + t * 17) * wave);
    ctx.lineTo(1050, 1100);
    ctx.closePath();
    ctx.clip();
  }
  ctx.globalAlpha = alpha;
  const ink = (d: string, c: string) => {
    ctx.fillStyle = c;
    ctx.fill(path(d));
  };
  if (alpha < 1) {
    // Fading, nothing may lie over anything else: the bucket with its opening cut out, and the handle beside it.
    ctx.fillStyle = look.ink;
    ctx.fill(path(BODY + MOUTH), 'evenodd');
    ctx.save();
    ctx.beginPath();
    ctx.rect(200, 380, 198, 300);
    ctx.clip();
    ctx.fill(path(HANDLE + EYE), 'evenodd');
    ctx.restore();
  } else ink(BODY, look.ink), ink(GAP, look.bg), ink(HANDLE, look.ink), ink(EYE, look.bg), ink(MOUTH, look.bg);
  ctx.strokeStyle = look.bg, ctx.lineWidth = 20, ctx.lineCap = 'round';
  ctx.stroke(path(RING));
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** The outline as far as the pen has come. `width` in pixels of the screen. */
function drawLines(ctx: Ctx, t: number, zoom: number, width: number, alpha: number) {
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = width / zoom;
  const g = ctx.createLinearGradient(300, 226, 900, 964);
  g.addColorStop(0, rgba(BLUE, 1));
  g.addColorStop(1, rgba(PINK, 1));
  ctx.strokeStyle = g;
  LINES.forEach((l, i) => {
    const far = l.length * easeInOut(part(t, FILM.strokes[i])) ** 0.92;
    if (t <= FILM.strokes[i][0]) return;
    ctx.beginPath();
    ctx.moveTo(l.x[0], l.y[0]);
    for (let k = 1; k < l.x.length && l.at[k] < far; k++) ctx.lineTo(l.x[k], l.y[k]);
    ctx.lineTo(...pointOn(l, far));
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

/** A bright point with light around it. `unit`: one pixel of the screen. */
function drawHead(ctx: Ctx, x: number, y: number, unit: number, look: Look) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, 34 * unit);
  for (const [at, a] of [[0, 0.75], [0.16, 0.42], [0.4, 0.14], [1, 0]] as const) g.addColorStop(at, rgba(BLUE, a));
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, 34 * unit, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = look.head;
  ctx.beginPath();
  ctx.arc(x, y, 4.6 * unit, 0, Math.PI * 2);
  ctx.fill();
}

/** The point of the pen: a bright head and the way it just came, longer the faster it goes. */
function drawPen(ctx: Ctx, t: number, zoom: number, look: Look) {
  const S = FILM.strokes, from = S[0][0] - 0.26, to = S[S.length - 1][1] + 0.3;
  if (t < from || t > to + 0.12) return;
  const n = 22, gap = 0.0065;
  let [x, y] = penAt(Math.min(t, to));
  for (let i = 0; i < n; i++) {
    const [a, b] = penAt(clamp(t - (i + 1) * gap, from, to)), k = 1 - i / n;
    ctx.lineCap = i ? 'butt' : 'round';
    ctx.globalAlpha = k * k * 0.85;
    ctx.strokeStyle = i < 4 ? look.head : rgba(between(i / n), 1);
    ctx.lineWidth = (1.5 + 6.5 * k) / zoom;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(a + 0.01, b);
    ctx.stroke();
    x = a, y = b;
  }
  if (t < to) {
    [x, y] = penAt(t);
    drawHead(ctx, x, y, 1 / zoom, look);
  }
  ctx.globalAlpha = 1;
}

const WORD = 'Superpencil';
export const WORD_FONT = "'Superpencil Title', Inter, 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif";

function drawWord(ctx: Ctx, t: number, x: number, y: number, size: number, look: Look, alpha: number) {
  if (t < FILM.word || alpha <= 0) return;
  ctx.font = `800 ${size}px ${WORD_FONT}`;
  ctx.textBaseline = 'alphabetic';
  const tight = -size * 0.028, ends = [...WORD].map((_, i) => ctx.measureText(WORD.slice(0, i + 1)).width + tight * i);
  const left = x - ends[ends.length - 1] / 2;
  [...WORD].forEach((c, i) => {
    const age = t - FILM.word - i * FILM.letter;
    if (age <= 0) return;
    const wide = ctx.measureText(c).width, at = left + ends[i] - wide;
    // It falls faster and faster, hits the line, gives way a little and comes back.
    const fall = clamp(age / FILM.land), high = (1 - fall * fall) * size * 0.95, after = age - FILM.land;
    const press = after > 0 ? Math.exp(-after * 13) * Math.cos(after * 30) * 0.2 : -0.12 * fall;
    ctx.save();
    ctx.globalAlpha = alpha * clamp(fall * 1.6);
    ctx.translate(at + wide / 2, y - high);
    ctx.scale(1 + press * 0.55, 1 - press);
    ctx.fillStyle = look.ink;
    ctx.fillText(c, -wide / 2, 0);
    // Letters of "pencil" land hot and cool down.
    const heat = i < 5 ? 0 : after < 0 ? 1 : clamp(1 - after / 0.75);
    if (heat > 0) {
      ctx.globalAlpha *= smooth(heat);
      ctx.fillStyle = rgba(between((i - 5) / 5), 1);
      ctx.fillText(c, -wide / 2, 0);
    }
    ctx.restore();
  });
}

/** Where things are in the title sequence, for a window of that size. */
export function filmLayout(w: number, h: number) {
  const mark = Math.min(h * 0.4, w * 0.36, 400);
  return { scale: mark / 738, x: w / 2, y: h * 0.45 - mark * 0.06, word: clamp(mark * 0.235, 30, 78), wordY: h * 0.45 - mark * 0.06 + mark / 2 + clamp(mark * 0.36, 48, 122) };
}

/** The title sequence at `t` (film time: see filmTime). At FILM.end it is the empty stage of the introduction. */
export function drawFilm(ctx: Ctx, w: number, h: number, t: number, theme: Theme = 'dark') {
  const look = LOOK[theme], at = filmLayout(w, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = look.bg;
  ctx.fillRect(0, 0, w, h);

  // The camera: a slow approach while the pen draws, a step back, then through the opening of the bucket.
  const u = part(t, FILM.push), lean = FILM.lean / (FILM.push[1] - FILM.push[0]);
  const back = u < lean ? smooth(u / lean) : 1, go = u <= lean ? 0 : (u - lean) / (1 - lean);
  const drift = mix(0.94, 1.02, smooth(clamp(t / FILM.push[0])));
  const far = Math.exp(Math.log(46) * go ** 1.75) - 1;
  const cam = drift * (1 - 0.07 * back * (1 - go)) + far;
  const hit = t > FILM.fill[1] ? Math.exp(-(t - FILM.fill[1]) * 7) * Math.sin((t - FILM.fill[1]) * 24) * 0.055 : -0.03 * smooth(part(t, FILM.fill));
  const zoom = at.scale * cam * (1 + hit);
  /** From the middle of the mark to its opening, which the camera steers to. */
  const aim = smooth(clamp(go * 1.5));
  const fx = mix(MID.x, EYE_AT.x, aim), fy = mix(MID.y, EYE_AT.y, aim);
  const sx = at.x, sy = mix(at.y, h / 2, aim);

  drawGlow(ctx, w, h, look, easeOut(part(t, FILM.glow)) * (0.9 + 0.1 * Math.sin(t * 2.2)));

  // The dots: the ring runs through them; when the camera goes, they fly by and the next ones come up.
  const ringAge = t - FILM.ring[0], ring = part(t, FILM.ring);
  const ripples = ringAge > 0 && ring < 1 ? [{ x: at.x, y: at.y, r: easeOut(ring) * Math.hypot(w, h) * 0.62, force: (1 - ring) ** 0.8 }] : [];
  const seen = smooth(clamp((t - 0.1) / 0.9)), clear = mix(at.scale * 560, 0, easeOut(go));
  const speed = go > 0 && go < 1 ? Math.sin(go * Math.PI) * 0.1 : 0;
  drawDots(ctx, w, h, look, { alpha: 0.85 * seen * (1 - smooth(clamp(go * 1.7))), zoom: 1 + go * 2.2, streak: go > 0.04 ? speed : 0, ripples, clear });
  if (go > 0.3) drawDots(ctx, w, h, look, { alpha: 0.85 * smooth(clamp((go - 0.3) / 0.6)), zoom: mix(0.62, 1, easeOut(clamp((go - 0.3) / 0.7))), streak: go < 0.95 ? speed * 0.45 : 0 });

  if (go < 1) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(zoom, zoom);
    ctx.translate(-fx, -fy);
    // Close up the paint would fill the window with white: it is gone before that, the outline goes by instead.
    const paint = 1 - smooth(clamp((cam - 1.05) / 1.9));
    drawInk(ctx, look, easeOut(part(t, FILM.fill)), t, paint);
    const light = part(t, FILM.sweep);
    if (light > 0 && light < 1) {
      ctx.save();
      ctx.clip(path(BODY));
      const x = mix(150, 1150, easeInOut(light)), g = ctx.createLinearGradient(x - 150, 0, x + 150, 90);
      g.addColorStop(0, rgba(BLUE, 0));
      g.addColorStop(0.5, rgba(between(light), 0.55));
      g.addColorStop(1, rgba(PINK, 0));
      ctx.fillStyle = g;
      ctx.fillRect(150, 150, 1000, 900);
      ctx.restore();
    }
    const drying = 1 - smooth(part(t, [FILM.fill[0] + 0.16, FILM.fill[1] + 0.2])), passing = go > 0 ? clamp(go * 6) * (1 - smooth(clamp((go - 0.55) / 0.4))) : 0;
    drawLines(ctx, t, zoom, mix(2.4, 4, clamp(go * 2)), Math.max(drying, passing));
    drawPen(ctx, t, zoom, look);
    ctx.restore();

    // The hit: a thin ring, and sparks from where the paint touched the rim.
    if (ring > 0 && ring < 0.7) {
      ctx.globalAlpha = 0.4 * (1 - ring / 0.7);
      ctx.lineWidth = mix(3, 0.6, ring / 0.7);
      ctx.strokeStyle = rgba(between(ring * 1.2), 1);
      ctx.beginPath();
      ctx.arc(at.x, at.y, Math.max(1, easeOut(ring) * Math.hypot(w, h) * 0.62), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    drawSparks(ctx, at.x, at.y - at.scale * 230, ringAge, { seed: 11, count: 34, reach: at.scale * 860, up: 90 });
    const k = cam / 1.02;
    drawWord(ctx, t, sx + (at.x - sx) * k, sy + (at.wordY - at.y) * k, at.word * Math.min(k, 6), look, 1 - smooth(clamp(go * 3.2)));
  }
}

// ---------- the stage of the introduction ----------

export type Effect =
  | { kind: 'sparks'; born: number; x: number; y: number; seed: number; count?: number; reach?: number }
  | { kind: 'ripple'; born: number; x: number; y: number; force?: number }
  /** The other theme, running out from a point. `from` is the theme that is being covered. */
  | { kind: 'flood'; born: number; x: number; y: number; from: Theme }
  /** The end: the dots are drawn to the middle, then thrown out. */
  | { kind: 'release'; born: number; x: number; y: number };
export type Link = { x1: number; y1: number; x2: number; y2: number; /** When the pen started on it; null: it was there already. */ born: number | null };
export type Scene = {
  t: number;
  theme: Theme;
  /** Position along the steps (0 = the first), and how fast it is changing (steps a second). */
  at: number;
  speed: number;
  /** The pointer, -1..1 from the middle. */
  px: number;
  py: number;
  effects: Effect[];
  links: Link[];
  /** The canvas moved and zoomed by hand in the first step: where the dot in the middle is now, and how large things are. */
  view: { x: number; y: number; k: number };
};
/** Distance between dots at a zoom: doubled or halved into 18 to 36 px, as in the editor (ui/DotGrid.tsx). */
export function dotStep(k: number) {
  let s = 24 * k;
  while (s < 18) s *= 2;
  while (s > 36) s /= 2;
  return s;
}

export const lasts = (e: Effect) => (e.kind === 'sparks' ? SHOW.sparks : e.kind === 'ripple' ? SHOW.ripple : e.kind === 'flood' ? SHOW.flood : SHOW.gather + SHOW.release);

function drawLink(ctx: Ctx, l: Link, t: number, look: Look) {
  const k = l.born === null ? 1 : easeInOut(clamp((t - l.born) / SHOW.link)), bend = (l.x2 - l.x1) * 0.5;
  if (k <= 0) return;
  const line = trace(`M${l.x1} ${l.y1}C${l.x1 + bend} ${l.y1} ${l.x2 - bend} ${l.y2} ${l.x2} ${l.y2}`);
  const to = line.length * k, after = l.born === null ? 9 : t - l.born - SHOW.link;
  const draw = (from: number, end: number, width: number, alpha: number, colour: string) => {
    ctx.globalAlpha = clamp(alpha);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(...pointOn(line, Math.max(0, from)));
    for (let i = 0; i < line.at.length; i++) if (line.at[i] > from && line.at[i] < end) ctx.lineTo(line.x[i], line.y[i]);
    ctx.lineTo(...pointOn(line, end));
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  draw(0, to, 2, 0.9, look.line);
  // It lights up when it lands, and settles.
  if (after > 0 && after < 0.9) draw(0, to, 7, 0.4 * (1 - after / 0.9) ** 2, rgba(between(0.35), 1));
  if (k < 1) {
    draw(to - 70, to, 5, 0.7, rgba(BLUE, 1));
    drawHead(ctx, ...pointOn(line, to), 0.8, look);
  }
  ctx.globalAlpha = 1;
}

/** Light, two sheets of dots at different depths, and what is going on between them. */
export function drawStage(ctx: Ctx, w: number, h: number, s: Scene) {
  const ripples: Ripple[] = [];
  for (const e of s.effects) {
    const age = s.t - e.born;
    if (e.kind === 'ripple' && age >= 0 && age < SHOW.ripple) ripples.push({ x: e.x, y: e.y, r: easeOut(age / SHOW.ripple) * 520, force: (1 - age / SHOW.ripple) * (e.force ?? 1) });
    if (e.kind === 'release') {
      if (age < SHOW.gather) ripples.push({ x: e.x, y: e.y, r: mix(420, 30, easeOut(age / SHOW.gather)), force: 0.7 });
      else if (age < SHOW.gather + SHOW.release) ripples.push({ x: e.x, y: e.y, r: easeOut((age - SHOW.gather) / SHOW.release) * Math.hypot(w, h) * 0.62, force: 1 - (age - SHOW.gather) / SHOW.release });
    }
  }
  const sheet = (theme: Theme) => {
    const look = LOOK[theme];
    ctx.globalAlpha = 1;
    ctx.fillStyle = look.bg;
    ctx.fillRect(0, 0, w, h);
    drawGlow(ctx, w, h, look, 1, -s.px * 26 - s.at * 30, -s.py * 18);
    const travel = -s.at * 264, fast = Math.abs(s.speed) > 0.35 ? -s.speed * 5 : 0;
    const v = s.view;
    drawDots(ctx, w, h, look, { alpha: 0.85, step: dotStep(v.k), x: travel + v.x - s.px * 7, y: v.y - s.py * 5, streakX: ripples.length ? 0 : fast, ripples });
    drawDots(ctx, w, h, look, { alpha: theme === 'dark' ? 0.55 : 0.7, step: 168, size: 3.4, x: travel * 2.1 + v.x * 1.5 - s.px * 22 + 40, y: v.y * 1.5 - s.py * 15 + 60, streakX: ripples.length ? 0 : fast * 2.1, ripples });
    for (const l of s.links) drawLink(ctx, l, s.t, look);
  };
  const flood = s.effects.find(e => e.kind === 'flood' && s.t - e.born < SHOW.flood) as Extract<Effect, { kind: 'flood' }> | undefined;
  if (flood) {
    const k = clamp((s.t - flood.born) / SHOW.flood), r = Math.max(1, mix(0, Math.hypot(Math.max(flood.x, w - flood.x), Math.max(flood.y, h - flood.y)), easeInOut(k)));
    sheet(flood.from);
    ctx.save();
    ctx.beginPath();
    ctx.arc(flood.x, flood.y, r, 0, Math.PI * 2);
    ctx.clip();
    sheet(s.theme);
    ctx.restore();
    ctx.globalAlpha = 0.7 * (1 - k);
    ctx.strokeStyle = LOOK.dark.line;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(flood.x, flood.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else sheet(s.theme);
  for (const e of s.effects) {
    if (e.kind === 'sparks') drawSparks(ctx, e.x, e.y, s.t - e.born, { seed: e.seed, count: e.count, reach: e.reach });
    if (e.kind === 'release') drawSparks(ctx, e.x, e.y, s.t - e.born - SHOW.gather, { seed: 23, count: 46, reach: Math.min(w, h) * 0.55 });
  }
}

/** For those who asked for less movement: the finished title, coming up and going away. `k` 0..1. */
export function drawCalmTitle(ctx: Ctx, w: number, h: number, k: number, theme: Theme = 'dark') {
  const look = LOOK[theme], at = filmLayout(w, h);
  drawStage(ctx, w, h, { t: 0, theme, at: 0, speed: 0, px: 0, py: 0, effects: [], links: [], view: { x: 0, y: 0, k: 1 } });
  const alpha = smooth(clamp(k / 0.3)) * (1 - smooth(clamp((k - 0.75) / 0.25)));
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(at.scale, at.scale);
  ctx.translate(-MID.x, -MID.y);
  drawInk(ctx, look, 1, 0, alpha);
  ctx.restore();
  drawWord(ctx, FILM.push[0] + 9, at.x, at.wordY, at.word, look, alpha);
}
