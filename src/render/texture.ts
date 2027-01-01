// Textures as a fill: { type: 'texture', kind: 'paper', ... }. The design keeps the recipe, not a picture: the picture is
// made here, the same one every time, for the canvas, the exports and Roblox alike.
//
// What these get right where a picture made with a quick script usually does not:
// - surfaces and patterns are small tiles whose edges meet, so any size of layer has no seams and no stretching;
// - shading is worked out in fractions and scattered over neighbouring steps (dither below) as strongly as the colours
//   under it need, so a soft dark gradient has no bands;
// - shading ends at nothing before its box does, so it has no visible edge;
// - see-through pixels keep the colour of the ink, so nothing gets a dark rim where the picture is scaled.
//
// A pixel is either the light side (`color`) or the dark side (`shade`) of the texture, more or less see-through: a
// texture lies over whatever fill is under it.
//
// A kind with a capital letter is one of the library's (texturePack.ts): a picture file, read when it is first shown.
import { zlibSync } from 'fflate';
import { parseColor, type RGBA } from './paint';
import { PACK, PACK_AMOUNT, type Fit, type PackTexture } from './texturePack';

export type TextureKind =
  | 'grain' | 'paper' | 'brushed' | 'concrete' | 'wood' | 'fabric' | 'carbon' | 'leather' | 'scratches' | 'clouds' | 'grunge' | 'camo'
  | 'dots' | 'lines' | 'grid' | 'hex' | 'topo'
  | 'vignette' | 'glow' | 'sheen' | 'bevel';
type Setting = 'scale' | 'weight' | 'angle' | 'seed' | 'shade' | 'center' | 'fit';
export type TextureInfo = { label: string; group: 'Surface' | 'Pattern' | 'Shading' | 'Library'; amount: number; weight?: number; uses: Setting[]; about: string; pack?: PackTexture };

/** Every texture: its name, how strong it is unless told otherwise, and which settings mean something to it. */
export const TEXTURES: Record<TextureKind, TextureInfo> = {
  grain: { label: 'Grain', group: 'Surface', amount: 0.12, uses: ['scale', 'seed', 'shade'], about: 'fine even noise, like film' },
  paper: { label: 'Paper', group: 'Surface', amount: 0.16, uses: ['scale', 'seed', 'shade'], about: 'soft tooth with a few fibres' },
  brushed: { label: 'Brushed metal', group: 'Surface', amount: 0.22, uses: ['scale', 'angle', 'seed', 'shade'], about: 'long fine streaks; angle 0 or 90' },
  concrete: { label: 'Concrete', group: 'Surface', amount: 0.28, uses: ['scale', 'seed', 'shade'], about: 'cloudy stone with small pits' },
  wood: { label: 'Wood', group: 'Surface', amount: 0.35, uses: ['scale', 'angle', 'seed', 'shade'], about: 'grain lines and pores; angle 0 or 90' },
  fabric: { label: 'Fabric', group: 'Surface', amount: 0.25, uses: ['scale', 'seed', 'shade'], about: 'plain woven threads' },
  carbon: { label: 'Carbon fibre', group: 'Surface', amount: 0.35, uses: ['scale', 'shade'], about: 'twill weave with a sheen' },
  leather: { label: 'Leather', group: 'Surface', amount: 0.3, uses: ['scale', 'seed', 'shade'], about: 'small rounded cells with creases' },
  scratches: { label: 'Scratches', group: 'Surface', amount: 0.35, uses: ['scale', 'seed', 'shade'], about: 'worn metal: thin scratches in every direction' },
  clouds: { label: 'Clouds', group: 'Surface', amount: 0.3, uses: ['scale', 'seed', 'shade'], about: 'large soft smoke' },
  grunge: { label: 'Grunge', group: 'Surface', amount: 0.4, uses: ['scale', 'seed', 'shade'], about: 'dirty worn patches' },
  camo: { label: 'Camouflage', group: 'Surface', amount: 0.5, uses: ['scale', 'seed', 'shade'], about: 'hard-edged blotches in both colours' },
  dots: { label: 'Dots', group: 'Pattern', amount: 0.12, weight: 0.25, uses: ['scale', 'weight', 'angle'], about: 'round dots every 16; angle 45 staggers them' },
  lines: { label: 'Lines', group: 'Pattern', amount: 0.1, weight: 0.5, uses: ['scale', 'weight', 'angle'], about: 'stripes every 16 at any angle: 0 level (scanlines with a small scale), 45 hazard stripes' },
  grid: { label: 'Grid', group: 'Pattern', amount: 0.1, weight: 0.03, uses: ['scale', 'weight'], about: 'square grid of 32' },
  hex: { label: 'Honeycomb', group: 'Pattern', amount: 0.12, weight: 0.06, uses: ['scale', 'weight'], about: 'hexagon outlines with sides of 16' },
  topo: { label: 'Contour lines', group: 'Pattern', amount: 0.14, weight: 0.3, uses: ['scale', 'weight', 'seed'], about: 'height lines of a map' },
  vignette: { label: 'Vignette', group: 'Shading', amount: 0.5, uses: ['scale'], about: 'the edges and corners get darker' },
  glow: { label: 'Glow', group: 'Shading', amount: 0.35, uses: ['scale', 'center'], about: 'soft light from a point' },
  sheen: { label: 'Sheen', group: 'Shading', amount: 0.2, uses: ['scale', 'angle', 'center'], about: 'a band of light across' },
  bevel: { label: 'Bevel', group: 'Shading', amount: 0.3, uses: ['scale', 'angle', 'shade'], about: 'light along the top edge, shade along the bottom; angle turns the light' },
};
export const TEXTURE_KINDS = Object.keys(TEXTURES) as TextureKind[];
/** The kinds that only darken: their one colour is `shade`. */
const DARK = new Set<string>(['vignette']);

const packInfo = new Map<string, TextureInfo>();
/** What is known about a kind, built in or from the library; null for a name that is neither. */
export function textureInfo(kind: unknown): TextureInfo | null {
  if (typeof kind !== 'string') return null;
  if (Object.hasOwn(TEXTURES, kind)) return TEXTURES[kind as TextureKind];
  const pack = PACK.get(kind);
  if (!pack) return null;
  let info = packInfo.get(kind);
  if (!info) packInfo.set(kind, (info = { label: pack.label, group: 'Library', amount: PACK_AMOUNT[pack.category], uses: pack.tile === 'xy' ? ['scale', 'angle', 'fit'] : pack.tile ? ['scale', 'angle'] : ['scale', 'angle', 'fit', 'center'], about: pack.tags, pack }));
  return info;
}
/** Whether it lies on the layer like a material, at a size of its own, rather than following the layer's. */
export function ownSize(f: any): boolean {
  const info = textureInfo(f?.kind);
  return !!info && info.group !== 'Shading' && (!info.pack || (info.pack.tile === 'xy' && (textureOf(f)?.fit ?? 'tile') === 'tile'));
}

export type Texture = { kind: string; fit: Fit; color: string; shade: string; amount: number; scale: number; weight: number; angle: number; seed: number; center: { x: number; y: number } };
export type TexturePicture = {
  /** Pixels, and their colours (not premultiplied). */
  w: number;
  h: number;
  data: Uint8Array;
  /** Repeated every `size` design units; otherwise stretched over the layer, unless `repeat` says more. */
  tile: boolean;
  size: { w: number; h: number };
  /** One `size` large picture at a place of its own, repeated one way or not at all (library textures). */
  repeat?: 'x' | 'y' | 'none';
  at?: { x: number; y: number };
};

export const isTexture = (f: any): boolean => !!f && typeof f === 'object' && f.type === 'texture' && textureInfo(f.kind) !== null;
const num = (v: any, d: number, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A texture fill with everything filled in and within bounds, or null when it is none. */
export function textureOf(f: any): Texture | null {
  if (!isTexture(f)) return null;
  const kind = f.kind as string, info = textureInfo(kind)!, pack = info.pack;
  return {
    kind,
    fit: !pack ? 'tile' : pack.tile === 'x' || pack.tile === 'y' ? 'tile' : ['cover', 'contain', 'stretch'].includes(f.fit) || (f.fit === 'tile' && pack.tile) ? f.fit : pack.fit,
    color: typeof f.color === 'string' ? f.color : '#FFFFFF',
    shade: typeof f.shade === 'string' ? f.shade : '#000000',
    amount: num(f.amount, info.amount, 0, 1),
    scale: num(f.scale, 1, 0.1, 8),
    weight: num(f.weight, info.weight ?? 0, 0.01, 1),
    angle: ((num(f.angle, 0, -3600, 3600) % 360) + 360) % 360,
    seed: Math.round(num(f.seed, 1, 0, 99999)),
    center: { x: num(f.center?.x, 0.5, -1, 2), y: num(f.center?.y, 0.5, -1, 2) },
  };
}

// ---------- noise that repeats ----------

function hash(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}
const rand = (x: number, y: number, s: number) => hash(x, y, s) / 4294967296;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mod = (a: number, b: number) => ((a % b) + b) % b;

type Field = Float32Array;

/** Scales a field to an even strength (its standard deviation becomes `to`), around zero. */
function level(f: Field, to = 0.42): Field {
  let sum = 0, sq = 0;
  for (let i = 0; i < f.length; i++) sum += f[i];
  const mean = sum / f.length;
  for (let i = 0; i < f.length; i++) sq += (f[i] - mean) ** 2;
  const k = to / Math.max(1e-6, Math.sqrt(sq / f.length));
  for (let i = 0; i < f.length; i++) f[i] = (f[i] - mean) * k;
  return f;
}

/** Adds gradient noise with cx by cy cells over the whole field: its edges meet because the cells wrap around. */
function addNoise(out: Field, W: number, H: number, cx: number, cy: number, seed: number, gain: number) {
  const gx = new Float32Array(cx * cy), gy = new Float32Array(cx * cy);
  for (let y = 0; y < cy; y++)
    for (let x = 0; x < cx; x++) {
      const a = rand(x, y, seed) * Math.PI * 2;
      gx[y * cx + x] = Math.cos(a);
      gy[y * cx + x] = Math.sin(a);
    }
  const xi = new Int32Array(W), xn = new Int32Array(W), xf = new Float32Array(W), xs = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    // Half a pixel in: a pixel never lies on a corner of the cells, where this noise is always nothing.
    const u = ((x + 0.5) / W) * cx, i = Math.floor(u), t = u - i;
    xi[x] = i % cx;
    xn[x] = (i + 1) % cx;
    xf[x] = t;
    xs[x] = t * t * t * (t * (t * 6 - 15) + 10);
  }
  for (let y = 0; y < H; y++) {
    const v = ((y + 0.5) / H) * cy, j = Math.floor(v), t = v - j;
    const s = t * t * t * (t * (t * 6 - 15) + 10);
    const r0 = (j % cy) * cx, r1 = ((j + 1) % cy) * cx;
    for (let x = 0, i = y * W; x < W; x++, i++) {
      const a = xi[x], b = xn[x], fx = xf[x], k = xs[x];
      const n00 = gx[r0 + a] * fx + gy[r0 + a] * t, n10 = gx[r0 + b] * (fx - 1) + gy[r0 + b] * t;
      const n01 = gx[r1 + a] * fx + gy[r1 + a] * (t - 1), n11 = gx[r1 + b] * (fx - 1) + gy[r1 + b] * (t - 1);
      const top = n00 + (n10 - n00) * k, bottom = n01 + (n11 - n01) * k;
      out[i] += (top + (bottom - top) * s) * gain;
    }
  }
}

/** Several sizes of that noise on top of each other. */
function clouds(W: number, H: number, cx: number, cy: number, octaves: number, seed: number, gain = 0.5): Field {
  const f = new Float32Array(W * H);
  for (let o = 0, g = 1; o < octaves; o++, g *= gain) {
    const x = cx << o, y = cy << o;
    if (x > W / 2 || y > H / 2) break;
    addNoise(f, W, H, x, y, seed + o * 101, g);
  }
  return f;
}

/** Independent noise per pixel, close to a bell curve. */
function white(W: number, H: number, seed: number): Field {
  const f = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const h = hash(x, y, seed);
    f[i] = ((h & 1023) + ((h >>> 10) & 1023) + ((h >>> 20) & 1023)) / 1023 - 1.5;
  }
  return f;
}

/** Blurs along one direction, around the edges, `r` pixels to each side; three passes come close to a real blur. */
function blur(f: Field, W: number, H: number, r: number, across: boolean): Field {
  const n = across ? W : H, lines = across ? H : W, step = across ? 1 : W, next = across ? W : 1;
  const R = Math.min(Math.floor(r), Math.floor((n - 1) / 2)), part = Math.min(1, r - Math.floor(r));
  if (R <= 0 && part < 0.01) return f;
  // One line with its other end repeated on both sides.
  const pad = R + 1, row = new Float32Array(n + 2 * pad);
  const size = 2 * R + 1 + 2 * part;
  for (let pass = 0; pass < 3; pass++)
    for (let l = 0; l < lines; l++) {
      const at = l * next;
      for (let i = 0, o = at; i < n; i++, o += step) row[pad + i] = f[o];
      for (let i = 0; i < pad; i++) (row[i] = row[n + i]), (row[pad + n + i] = row[pad + i]);
      let sum = 0;
      for (let i = pad - R; i <= pad + R; i++) sum += row[i];
      for (let i = 0, o = at; i < n; i++, o += step) {
        f[o] = (sum + part * (row[i] + row[i + 2 * pad])) / size;
        sum += row[i + 2 * pad] - row[i + 1];
      }
    }
  return f;
}

const soft = (W: number, H: number, seed: number, r: number) => blur(blur(white(W, H, seed), W, H, r, true), W, H, r, false);

/** A field read between its pixels, around its edges. */
function read(f: Field, W: number, H: number, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0;
  const xa = mod(x0, W), xb = (xa + 1) % W, ya = mod(y0, H) * W, yb = ((mod(y0, H) + 1) % H) * W;
  return (f[ya + xa] * (1 - a) + f[ya + xb] * a) * (1 - b) + (f[yb + xa] * (1 - a) + f[yb + xb] * a) * b;
}

/** Distances to the nearest and second nearest of n by n scattered points, in cells. */
function cells(W: number, H: number, n: number, seed: number): { near: Field; edge: Field } {
  const near = new Float32Array(W * H), edge = new Float32Array(W * H);
  const px = new Float32Array(n * n), py = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) (px[y * n + x] = 0.1 + 0.8 * rand(x, y, seed)), (py[y * n + x] = 0.1 + 0.8 * rand(x, y, seed + 5));
  for (let y = 0, i = 0; y < H; y++) {
    const v = ((y + 0.5) / H) * n, cy = Math.floor(v);
    for (let x = 0; x < W; x++, i++) {
      const u = ((x + 0.5) / W) * n, cx = Math.floor(u);
      let a = 9, b = 9;
      for (let j = -1; j <= 1; j++)
        for (let k = -1; k <= 1; k++) {
          const c = mod(cy + j, n) * n + mod(cx + k, n);
          const dx = cx + k + px[c] - u, dy = cy + j + py[c] - v, d = dx * dx + dy * dy;
          if (d < a) (b = a), (a = d);
          else if (d < b) b = d;
        }
      near[i] = Math.sqrt(a);
      edge[i] = Math.sqrt(b) - near[i];
    }
  }
  return { near, edge };
}

const fill = (W: number, H: number, at: (i: number, x: number, y: number) => number): Field => {
  const f = new Float32Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) f[i] = at(i, x, y);
  return f;
};

function turned(f: Field, S: number): Field {
  return fill(S, S, (_, x, y) => f[x * S + y]);
}

// ---------- the textures: 1 is all light, -1 all shade, 0 nothing ----------

/** A square surface S pixels wide, and how many pixels a design unit gets at scale 1. */
function surface(t: Texture): { S: number; per: number; v: Field } {
  const s = t.seed * 1009 + 17;
  switch (t.kind) {
    case 'paper': {
      const S = 512, tooth = level(soft(S, S, s, 0.32), 0.27), mottle = level(clouds(S, S, 8, 8, 5, s + 1, 0.62), 0.13);
      const v = fill(S, S, i => tooth[i] + mottle[i]);
      // Fibres: short, bent, some lighter and some darker than the sheet.
      for (let k = 0; k < 340; k++) fibre(v, S, rand(k, 1, s) * S, rand(k, 2, s) * S, rand(k, 3, s) * 6.283, 8 + 26 * rand(k, 4, s), rand(k, 6, s) < 0.6 ? 0.9 : -0.8, (rand(k, 5, s) - 0.5) * 0.16);
      return { S, per: 1, v };
    }
    case 'brushed': {
      const S = 512, long = level(blur(white(S, S, s), S, S, 90, true), 0.27), short = level(blur(white(S, S, s + 1), S, S, 14, true), 0.17);
      const v = fill(S, S, i => long[i] + short[i]);
      return { S, per: 1, v: t.angle % 180 >= 45 && t.angle % 180 < 135 ? turned(v, S) : v };
    }
    case 'concrete': {
      const S = 512, big = level(clouds(S, S, 4, 4, 7, s, 0.72), 0.24), fine = level(soft(S, S, s + 1, 0.3), 0.14);
      const v = fill(S, S, i => big[i] + fine[i]);
      for (let k = 0; k < 150; k++) {
        const x = rand(k, 1, s) * S, y = rand(k, 2, s) * S, r = 0.7 + 2.6 * rand(k, 3, s) ** 3;
        pit(v, S, x, y, r, 0.75);
      }
      return { S, per: 1, v };
    }
    case 'wood': {
      const S = 512, sway = level(clouds(S, S, 2, 2, 2, s, 0.3), 0.5), gaps = clouds(S, S, 1, 6, 2, s + 1, 0.4);
      const hairs = level(blur(white(S, S, s + 2), S, S, 26, true), 0.17), pores = blur(white(S, S, s + 3), S, S, 5, true);
      level(pores, 1);
      const v = fill(S, S, (i, _, y) => {
        const at = (y / S) * 21 + sway[i] + gaps[i] * 1.5, ring = mod(at, 1);
        // A year's ring: it darkens slowly and ends at once, and no two years are alike.
        const dark = ring < 0.86 ? (ring / 0.86) ** 2.6 : 1 - smooth(0.86, 1, ring);
        return 0.22 - (0.45 + 0.4 * rand(mod(Math.floor(at), 21), 3, s)) * dark + hairs[i] - 0.4 * smooth(1.7, 2.6, pores[i]);
      });
      return { S, per: 1, v: t.angle % 180 >= 45 && t.angle % 180 < 135 ? turned(v, S) : v };
    }
    case 'fabric': {
      const P = 8, S = 384, uneven = level(clouds(S, S, 24, 24, 3, s), 0.13), fuzz = level(soft(S, S, s + 1, 0.4), 0.09);
      return {
        S,
        per: 2,
        v: fill(S, S, (i, x, y) => {
          const cx = Math.floor(x / P), cy = Math.floor(y / P), over = (cx + cy) % 2 === 0;
          const u = (x + 0.5) / P - cx - 0.5, w = (y + 0.5) / P - cy - 0.5;
          const side = over ? w : u, along = over ? u : w;
          // A thread is round, and goes under its neighbours at both ends.
          const round = Math.sqrt(Math.max(0, 1 - (2.05 * side) ** 2)), dips = 1 - (2 * along) ** 4;
          return 1.1 * round * dips - 0.62 + (over ? 0.06 : -0.06) + uneven[i] + fuzz[i];
        }),
      };
    }
    case 'carbon': {
      const P = 12, S = P * 16;
      return {
        S,
        per: 2,
        v: fill(S, S, (_, x, y) => {
          const cx = Math.floor(x / P), cy = Math.floor(y / P), up = mod(cx + cy, 4) < 2;
          // Two over, two under: a tow shows for two squares, brightest in its middle.
          const u = (x + 0.5) / P, w = (y + 0.5) / P;
          const start = up ? cx - mod(cx + cy, 4) : cy - (mod(cx + cy, 4) - 2);
          const along = ((up ? u : w) - start) / 2, side = mod(up ? w : u, 1) - 0.5;
          const sheen = Math.sin(Math.PI * along) ** 1.5, strands = 0.07 * Math.cos(side * Math.PI * 8);
          return (up ? 0.75 : 0.35) * sheen - 0.45 - 0.5 * smooth(0.36, 0.5, Math.abs(side)) + strands;
        }),
      };
    }
    case 'leather': {
      const S = 448, a = cells(S, S, 26, s), wave = level(clouds(S, S, 3, 3, 3, s + 1), 0.07), fine = level(soft(S, S, s + 2, 0.5), 0.05);
      // Pebbles: rounded towards the creases between them, lit from above.
      const up = fill(S, S, i => smooth(0, 0.5, a.edge[i]) * (1 - 0.35 * a.near[i]));
      return { S, per: 1.75, v: fill(S, S, (i, x, y) => 1.15 * up[i] - 0.62 + 2.2 * (up[i] - up[mod(y - 1, S) * S + x]) + wave[i] + fine[i]) };
    }
    case 'scratches': {
      const S = 768, v = new Float32Array(S * S);
      for (let k = 0; k < 420; k++) {
        const deep = rand(k, 1, s) ** 4, long = 14 + 210 * rand(k, 2, s) ** 2.6;
        scratch(v, S, rand(k, 3, s) * S, rand(k, 4, s) * S, rand(k, 5, s) * Math.PI * 2, long, 0.18 + 0.75 * deep, (rand(k, 6, s) - 0.5) * 0.004);
      }
      const rub = level(clouds(S, S, 4, 4, 4, s + 3), 0.07);
      for (let i = 0; i < v.length; i++) v[i] += rub[i];
      return { S, per: 1.5, v };
    }
    case 'clouds': {
      const S = 512, warpX = clouds(S, S, 2, 2, 4, s), warpY = clouds(S, S, 2, 2, 4, s + 50), base = clouds(S, S, 2, 2, 6, s + 90, 0.5);
      return { S, per: 1, v: level(fill(S, S, (i, x, y) => read(base, S, S, x + warpX[i] * 120, y + warpY[i] * 120)), 0.42) };
    }
    case 'grunge': {
      const S = 512, a = level(clouds(S, S, 3, 3, 8, s, 0.66), 1), b = level(clouds(S, S, 5, 5, 7, s + 40, 0.7), 1), fine = level(soft(S, S, s + 2, 0.35), 1);
      const v = fill(S, S, i => {
        // Dirt gathers in patches that break up at their edges; between them the surface is rubbed lighter.
        const dirt = smooth(-0.5, 2.1, a[i] + 0.55 * fine[i]) * (0.72 + 0.28 * smooth(-1.2, 1.2, b[i])), rubbed = smooth(0.5, 2.2, b[i] + 0.4 * fine[i]);
        return -0.95 * dirt + 0.34 * rubbed * (1 - dirt) + 0.05 * fine[i];
      });
      for (let k = 0; k < 90; k++) pit(v, S, rand(k, 1, s) * S, rand(k, 2, s) * S, 0.5 + 2 * rand(k, 3, s) ** 4, 0.6);
      return { S, per: 1, v };
    }
    case 'camo': {
      const S = 640, a = level(clouds(S, S, 4, 5, 3, s, 0.4), 1), b = level(clouds(S, S, 4, 5, 3, s + 60, 0.4), 1);
      // Hard edges, one pixel soft whatever the slope of the noise there.
      const edge = (f: Field, i: number, x: number, y: number, at: number) => {
        const gx = f[y * S + ((x + 1) % S)] - f[y * S + mod(x - 1, S)], gy = f[((y + 1) % S) * S + x] - f[mod(y - 1, S) * S + x];
        return Math.min(1, Math.max(0, 0.5 + (f[i] - at) / Math.max(1e-4, Math.hypot(gx, gy) / 2)));
      };
      return { S, per: 1.25, v: fill(S, S, (i, x, y) => { const dark = edge(a, i, x, y, 0.45); return edge(b, i, x, y, 0.55) * (1 - dark) - dark; }) };
    }
    case 'topo': {
      const S = 768, f = level(clouds(S, S, 3, 3, 3, s, 0.36), 1.9), wide = 0.4 + t.weight * 5;
      return {
        S,
        per: 2,
        v: fill(S, S, (i, x, y) => {
          const gx = (f[y * S + ((x + 1) % S)] - f[y * S + mod(x - 1, S)]) / 2, gy = (f[((y + 1) % S) * S + x] - f[mod(y - 1, S) * S + x]) / 2;
          const d = Math.abs(mod(f[i] + 0.5, 1) - 0.5) / Math.max(0.004, Math.hypot(gx, gy));
          return Math.min(1, Math.max(0, wide / 2 + 0.5 - d));
        }),
      };
    }
    default: {
      const S = 256;
      return { S, per: 1, v: level(white(S, S, s), 0.45) };
    }
  }
}

/** A small dent: dark, with light on its lower edge. */
function pit(v: Field, S: number, x: number, y: number, r: number, deep: number) {
  const R = Math.ceil(r + 2);
  for (let j = -R; j <= R; j++)
    for (let i = -R; i <= R; i++) {
      const px = Math.floor(x) + i, py = Math.floor(y) + j;
      const d = Math.hypot(px + 0.5 - x, py + 0.5 - y), at = mod(py, S) * S + mod(px, S);
      v[at] -= deep * Math.min(1, Math.max(0, r + 0.5 - d));
      const rim = Math.hypot(px + 0.5 - x, py - 0.4 - y);
      v[at] += 0.35 * deep * Math.min(1, Math.max(0, r + 0.5 - rim)) * (d > r ? 1 : 0);
    }
}

/** Adds to the four pixels around a point. */
function put(v: Field, S: number, px: number, py: number, k: number) {
  const x0 = Math.floor(px), y0 = Math.floor(py), a = px - x0, b = py - y0;
  const xa = mod(x0, S), xb = (xa + 1) % S, ya = mod(y0, S) * S, yb = ((mod(y0, S) + 1) % S) * S;
  v[ya + xa] += k * (1 - a) * (1 - b);
  v[ya + xb] += k * a * (1 - b);
  v[yb + xa] += k * (1 - a) * b;
  v[yb + xb] += k * a * b;
}

function fibre(v: Field, S: number, x: number, y: number, angle: number, long: number, k: number, bend: number) {
  for (let d = 0; d < long; d += 0.5) {
    put(v, S, x, y, k * 0.5 * Math.sin((Math.PI * d) / long) ** 0.5);
    angle += bend * 0.5;
    x += Math.cos(angle) * 0.5;
    y += Math.sin(angle) * 0.5;
  }
}

/** A thin, slightly curved line, light with a shade next to it, thinning out at both ends. */
function scratch(v: Field, S: number, x: number, y: number, angle: number, long: number, deep: number, bend: number) {
  for (let d = 0; d < long; d += 0.5) {
    const k = deep * 0.5 * Math.sin((Math.PI * d) / long) ** 0.7;
    put(v, S, x, y, k);
    put(v, S, x + 0.9, y + 0.9, -0.55 * k);
    angle += bend * 0.5;
    x += Math.cos(angle) * 0.5;
    y += Math.sin(angle) * 0.5;
  }
}

/** Dots, lines, grids and honeycombs: the smallest tile that repeats, drawn at the size asked for. */
function pattern(t: Texture): { W: number; H: number; per: number; v: Field } {
  // Two pixels to a unit, more when the pattern is very small, fewer when a tile would get too large.
  const cell = { dots: 16, lines: 16, grid: 32, hex: 16 }[t.kind as 'dots'] * t.scale;
  const per = Math.max(0.5, Math.min(4, Math.max(2, 12 / cell), 400 / cell));
  const P = Math.max(2, Math.round(cell * per));
  const ink = (d: number) => Math.min(1, Math.max(0, d + 0.5));
  if (t.kind === 'grid') {
    const line = Math.max(1, Math.round(P * t.weight));
    return { W: P, H: P, per: P / cell, v: fill(P, P, (_, x, y) => (x < line || y < line ? 1 : 0)) };
  }
  if (t.kind === 'dots') {
    const lean = Math.round(t.angle / 45) % 2 === 1;
    const S = lean ? Math.max(3, Math.round(P * Math.SQRT2)) : P, r = (t.weight * P) / 2;
    const near = (x: number, y: number, cx: number, cy: number) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    return {
      W: S,
      H: S,
      per: P / cell,
      v: fill(S, S, (_, x, y) => {
        let d = near(x, y, S / 2, S / 2);
        if (lean) for (const [cx, cy] of [[0, 0], [S, 0], [0, S], [S, S]]) d = Math.min(d, near(x, y, cx, cy));
        else if (r > S / 2 - 1) for (const [cx, cy] of [[-S / 2, S / 2], [S * 1.5, S / 2], [S / 2, -S / 2], [S / 2, S * 1.5]]) d = Math.min(d, near(x, y, cx, cy));
        return ink(r - d);
      }),
    };
  }
  if (t.kind === 'hex') {
    // Columns of pointed hexagons: one tile holds two rows.
    const W = Math.max(4, Math.round(Math.sqrt(3) * P)), H = Math.max(6, 3 * P), half = Math.max(0.5, (t.weight * P) / 2);
    const edge = (x: number, y: number) => {
      const qx = Math.abs(x), qy = Math.abs(y);
      return (Math.sqrt(3) / 2) * P - Math.max(qx, qx / 2 + (qy * Math.sqrt(3)) / 2);
    };
    return {
      W,
      H,
      per: P / cell,
      v: fill(W, H, (_, x, y) => {
        const u = ((x + 0.5) / W) * Math.sqrt(3) * P, w = y + 0.5, a = Math.sqrt(3) * P;
        let d = -9;
        for (const [cx, cy] of [[a / 2, P], [0, 2.5 * P], [a, 2.5 * P], [a / 2, 4 * P], [0, -0.5 * P], [a, -0.5 * P]]) d = Math.max(d, edge(u - cx, w - cy));
        return ink(half - d);
      }),
    };
  }
  // Lines: the tile is one period along each side, so any angle repeats without a seam.
  const a = t.angle % 180, near = (b: number) => Math.abs(a - b) < 3 || Math.abs(a - b - 180) < 3;
  const rad = ((near(0) ? 0 : near(90) ? 90 : a) * Math.PI) / 180;
  const nx = Math.sin(rad), ny = Math.cos(rad);
  const W = Math.abs(nx) < 1e-6 ? 4 : Math.max(2, Math.round(P / Math.abs(nx))), H = Math.abs(ny) < 1e-6 ? 4 : Math.max(2, Math.round(P / Math.abs(ny)));
  const straight = Math.abs(nx) < 1e-6 || Math.abs(ny) < 1e-6, thick = straight ? Math.max(1, Math.round(P * t.weight)) : P * t.weight;
  return {
    W,
    H,
    per: P / cell,
    v: fill(W, H, (_, x, y) => {
      if (straight) return (Math.abs(nx) < 1e-6 ? y : x) < thick ? 1 : 0;
      const phase = mod((nx > 0 ? x + 0.5 : -x - 0.5) / W + (ny > 0 ? y + 0.5 : -y - 0.5) / H, 1);
      return t.weight >= 0.999 ? 1 : ink(thick / 2 - Math.abs(phase - 0.5) * P);
    }),
  };
}

/** Light and shade over a whole w x h layer, W x H pixels of it. */
function shading(t: Texture, w: number, h: number, W: number, H: number): Field {
  const rad = (t.angle * Math.PI) / 180;
  if (t.kind === 'vignette') {
    const side = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.abs(((i + 0.5) / n) * 2 - 1) ** 2.4);
    const X = side(W), Y = side(H), from = Math.max(0, 1 - 0.62 * t.scale);
    const table = Float32Array.from({ length: 2049 }, (_, i) => -smooth(from, 1.02, (i / 2048) ** (1 / 2.4)));
    return fill(W, H, (_, x, y) => {
      const at = ((X[x] + Y[y]) / 2) * 2048, i = Math.floor(at);
      return i >= 2048 ? table[2048] : table[i] + (table[i + 1] - table[i]) * (at - i);
    });
  }
  if (t.kind === 'glow') {
    const r = 0.5 * t.scale;
    return fill(W, H, (_, x, y) => {
      const d = (((x + 0.5) / W - t.center.x) / r) ** 2 + (((y + 0.5) / H - t.center.y) / r) ** 2;
      return d >= 1 ? 0 : (1 - d) ** 3 * 0.75 + (1 - d) ** 8 * 0.25;
    });
  }
  if (t.kind === 'sheen') {
    // Bands along `angle` measured from upright, so 25 leans like the light on glass.
    const nx = Math.cos(rad), ny = Math.sin(rad), long = Math.abs(nx) * w + Math.abs(ny) * h, half = 0.16 * t.scale * long;
    const band = (d: number, r: number) => (Math.abs(d) >= r ? 0 : (1 - (d / r) ** 2) ** 2);
    return fill(W, H, (_, x, y) => {
      const d = ((x + 0.5) / W - t.center.x) * w * nx + ((y + 0.5) / H - t.center.y) * h * ny;
      return 0.8 * band(d, half) + 0.45 * band(d - half * 1.55, half * 0.34);
    });
  }
  const deep = Math.max(1, 0.3 * t.scale * Math.min(w, h)), lx = Math.sin(rad), ly = Math.cos(rad);
  const near = (d: number) => (d >= deep ? 0 : (1 - d / deep) ** 2);
  return fill(W, H, (_, x, y) => {
    const u = ((x + 0.5) / W) * w, v = ((y + 0.5) / H) * h;
    return Math.max(-1, Math.min(1, ly * (near(v) - near(h - v)) + lx * (near(w - u) - near(u))));
  });
}

// ---------- the picture ----------

const DITHER = [0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
/** How far shading is scattered, in steps of its 256: enough for one step of what comes out on the colour under it. */
export function ditherFor(t: Texture, opacity: number, under: RGBA | null): number {
  if (TEXTURES[t.kind].group !== 'Shading') return 0;
  const apart = (c: string) => {
    const ink = parseColor(c);
    return ink && under ? Math.max(Math.abs(ink.r - under.r), Math.abs(ink.g - under.g), Math.abs(ink.b - under.b)) / 255 : 0.5;
  };
  const contrast = Math.max(DARK.has(t.kind) ? 0 : apart(t.color), DARK.has(t.kind) || TEXTURES[t.kind].uses.includes('shade') ? apart(t.shade) : 0);
  const want = 1 / Math.max(0.015, contrast * t.amount * opacity);
  return DITHER.find(d => d >= want) ?? 64;
}

/** Longest side shading is worked out at. */
const SHADING_SIDE = 1024;
const made = new Map<string, TexturePicture>();
/** The last few surfaces without their colours: these are what takes time (a colour being picked only needs new ink). */
const shapes = new Map<string, { S: number; per: number; v: Field }>();
function shapeOf(t: Texture) {
  const key = [t.kind, TEXTURES[t.kind].uses.includes('seed') ? t.seed : 0, t.kind === 'topo' ? t.weight : 0, t.angle % 180 >= 45 && t.angle % 180 < 135].join('|');
  const s = shapes.get(key) ?? surface(t);
  shapes.delete(key);
  shapes.set(key, s);
  if (shapes.size > 6) shapes.delete(shapes.keys().next().value!);
  return s;
}
let bytes = 0;

/** What tells one texture picture from another. Strength and (for surfaces) scale are not in it: those are applied when it is drawn. */
export function textureKey(t: Texture, w: number, h: number, dither: number): string {
  const { pack } = textureInfo(t.kind)!;
  if (pack) return packKey(t, pack);
  const info = TEXTURES[t.kind as TextureKind], on = (s: Setting) => info.uses.includes(s);
  const base = [t.kind, DARK.has(t.kind) ? '' : t.color, DARK.has(t.kind) || on('shade') ? t.shade : '', on('seed') ? t.seed : 0, on('weight') ? t.weight : 0];
  if (info.group === 'Surface' || t.kind === 'topo') return [...base, on('angle') ? (t.angle % 180 >= 45 && t.angle % 180 < 135 ? 90 : 0) : 0].join('|');
  if (info.group === 'Pattern') return [...base, t.scale, t.angle % 180].join('|');
  const px = shadingSize(w, h);
  return [...base, t.scale, on('angle') ? t.angle : 0, on('center') ? `${t.center.x},${t.center.y}` : '', px.w, px.h, t.kind === 'bevel' || t.kind === 'sheen' ? Math.round((w / h) * 100) : 0, dither].join('|');
}

function shadingSize(w: number, h: number) {
  const long = Math.max(w, h, 1), k = Math.min(1, SHADING_SIDE / long) * Math.max(1, Math.min(4, 128 / long));
  // In steps, so that a layer being dragged larger does not make a new picture for every pixel.
  const step = (n: number) => (n > 256 ? Math.round(n / 8) * 8 : Math.max(2, Math.round(n)));
  return { w: step(w * k), h: step(h * k) };
}

// ---------- the library ----------

/** A library picture, n by n: how see-through each pixel is, or (one with colours of its own) red, green, blue and that. */
export type PackPixels = { n: number; data: Uint8Array };
let packSource: (key: string) => PackPixels | null = () => null;
/** Where the pictures come from (textureFiles.ts). Null: not there yet; whoever asked hears when it is. */
export const setPackSource = (fn: typeof packSource) => void (packSource = fn);

/** Quarter turns, clockwise. */
const turns = (t: Texture) => Math.round(t.angle / 90) % 4;
const packKey = (t: Texture, pack: PackTexture) => [t.kind, pack.colored ? '' : t.color, turns(t)].join('|');

function packData(t: Texture, pack: PackTexture, key: string): { n: number; data: Uint8Array } | null {
  const have = made.get(key);
  if (have) {
    made.delete(key);
    made.set(key, have);
    return { n: have.w, data: have.data };
  }
  const src = packSource(t.kind);
  if (!src) return null;
  const { n } = src, q = turns(t), data = new Uint8Array(n * n * 4), ink = parseColor(t.color) ?? { r: 255, g: 255, b: 255, a: 1 };
  for (let y = 0, o = 0; y < n; y++)
    for (let x = 0; x < n; x++, o += 4) {
      const i = q === 0 ? y * n + x : q === 1 ? (n - 1 - x) * n + y : q === 2 ? (n - 1 - y) * n + (n - 1 - x) : x * n + (n - 1 - y);
      if (pack.colored) {
        data[o] = src.data[i * 4];
        data[o + 1] = src.data[i * 4 + 1];
        data[o + 2] = src.data[i * 4 + 2];
        data[o + 3] = src.data[i * 4 + 3];
      } else {
        data[o] = ink.r;
        data[o + 1] = ink.g;
        data[o + 2] = ink.b;
        data[o + 3] = Math.round(src.data[i] * ink.a);
      }
    }
  keep(key, { w: n, h: n, data, tile: true, size: { w: n, h: n } });
  return { n, data };
}

/** Where a library texture goes in a w x h layer. */
function packPlace(t: Texture, pack: PackTexture, w: number, h: number): Pick<TexturePicture, 'tile' | 'size' | 'repeat' | 'at'> {
  const k = t.scale;
  if (pack.tile === 'xy') {
    const s = t.fit === 'tile' ? pack.size : t.fit === 'contain' ? Math.min(w, h) : Math.max(w, h);
    return { tile: true, size: t.fit === 'stretch' ? { w: w * k, h: h * k } : { w: s * k, h: s * k } };
  }
  const q = turns(t);
  if (pack.tile) {
    // As high (or wide) as the layer, on the side it is strongest on.
    const across = (pack.tile === 'x') === (q % 2 === 0), s = Math.max(1, (across ? h : w) * k);
    const [sx, sy] = [[0, 1], [-1, 0], [0, -1], [1, 0]].map(([x, y]) => (pack.tile === 'x' ? [x * pack.side, y * pack.side] : [y * pack.side, -x * pack.side]))[q];
    const put = (room: number, side: number) => (side < 0 ? 0 : side > 0 ? room - s : (room - s) / 2);
    return { tile: false, size: { w: s, h: s }, repeat: across ? 'x' : 'y', at: across ? { x: 0, y: put(h, sy) } : { x: put(w, sx), y: 0 } };
  }
  const s = t.fit === 'contain' ? Math.min(w, h) : Math.max(w, h), size = t.fit === 'stretch' ? { w: w * k, h: h * k } : { w: s * k, h: s * k };
  return { tile: false, size, repeat: 'none', at: { x: t.center.x * w - size.w / 2, y: t.center.y * h - size.h / 2 } };
}

/** The picture of a texture for a w x h layer. The same settings give the same pixels, always. */
export function makeTexture(t: Texture, w: number, h: number, dither = 0): TexturePicture {
  const key = textureKey(t, w, h, dither);
  const info = TEXTURES[t.kind as TextureKind];
  const surfaceLike = info.group === 'Surface' || t.kind === 'topo';
  // A surface is one picture at every scale, only drawn larger.
  const sized = (p: TexturePicture) => (surfaceLike ? { ...p, size: { w: p.size.w * t.scale, h: p.size.h * t.scale } } : p);
  const have = made.get(key);
  if (have) {
    made.delete(key);
    made.set(key, have);
    return sized(have);
  }
  let W: number, H: number, v: Field, size = { w, h };
  if (surfaceLike) {
    const s = shapeOf(t);
    (W = H = s.S), (v = s.v), (size = { w: s.S / s.per, h: s.S / s.per });
  } else if (info.group === 'Pattern') {
    const p = pattern(t);
    (W = p.W), (H = p.H), (v = p.v), (size = { w: p.W / p.per, h: p.H / p.per });
  } else {
    const px = shadingSize(w, h);
    (W = px.w), (H = px.h), (v = shading(t, w, h, W, H));
  }
  const light = parseColor(t.color) ?? { r: 255, g: 255, b: 255, a: 1 }, dark = parseColor(t.shade) ?? { r: 0, g: 0, b: 0, a: 1 };
  const flat = !info.uses.includes('shade'), only = DARK.has(t.kind) ? dark : light;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const n = v[i], ink = flat ? only : n < 0 ? dark : light, o = i * 4;
      let a = Math.min(1, Math.abs(n)) * 255 * ink.a;
      // Between two steps, some pixels get the one and some the other: on average exactly what was asked for.
      const r = rand(x, y, 901);
      // Never by more than there is, so that it still fades to nothing.
      if (dither) a += (r + rand(x, y, 902) - 1) * Math.min(dither, a);
      data[o] = ink.r;
      data[o + 1] = ink.g;
      data[o + 2] = ink.b;
      data[o + 3] = Math.max(0, Math.min(255, Math.floor(a + (dither ? 0.5 : r))));
    }
  const out: TexturePicture = { w: W, h: H, data, tile: info.group !== 'Shading', size };
  keep(key, out);
  return sized(out);
}

function keep(key: string, out: TexturePicture) {
  made.set(key, out);
  bytes += out.data.length;
  for (const [k, old] of made) {
    if (bytes <= 48 * 1024 * 1024 || old === out) break;
    made.delete(k);
    bytes -= old.data.length;
  }
}

/** The colour under a fill, for how strongly its shading has to be scattered: a solid one, or the middle of a gradient. */
export function colorUnder(fills: any[]): RGBA | null {
  for (let i = fills.length - 1; i >= 0; i--) {
    const f = fills[i];
    if (!f || f.enabled === false || isTexture(f)) continue;
    if (typeof f === 'string' || f.type === 'color') return parseColor(typeof f === 'string' ? f : f.color);
    const list = (f.type === 'gradient' ? (f.colors ?? []).map((s: any) => parseColor(s?.color)) : []).filter(Boolean) as RGBA[];
    if (!list.length) return null;
    const mean = (k: 'r' | 'g' | 'b' | 'a') => list.reduce((s, c) => s + c[k], 0) / list.length;
    return { r: mean('r'), g: mean('g'), b: mean('b'), a: mean('a') };
  }
  return null;
}

/**
 * A texture fill of a w x h layer, ready to draw: the picture, and how strongly to draw it; null as long as a picture of
 * the library is still being read. `below`: the fills under it.
 * `ink`: a colour to make the picture in instead of its own, for something that colours it afterwards.
 */
export function textureFill(f: any, w: number, h: number, below: any[] = [], ink?: string): { key: string; picture: TexturePicture; alpha: number } | null {
  const own = textureOf(f);
  if (!own || !(w > 0) || !(h > 0)) return null;
  const pack = textureInfo(own.kind)!.pack;
  if (pack) {
    const t = ink ? { ...own, color: ink } : own, key = packKey(t, pack), p = packData(t, pack, key);
    return p && { key, picture: { w: p.n, h: p.n, data: p.data, ...packPlace(t, pack, w, h) }, alpha: own.amount * num(f.opacity, 1, 0, 1) };
  }
  const opacity = num(f.opacity, 1, 0, 1), dither = ditherFor(own, opacity, colorUnder(below));
  const t = ink ? { ...own, color: ink, shade: ink } : own;
  return { key: textureKey(t, w, h, dither), picture: makeTexture(t, w, h, dither), alpha: t.amount * opacity };
}

// ---------- as a file ----------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

/** A PNG of exactly these pixels. (A canvas would turn the colour of see-through pixels black.) `alpha` weakens it. */
export function texturePng(p: TexturePicture, alpha = 1): Uint8Array {
  const rows = new Uint8Array(p.h * (p.w * 4 + 1));
  for (let y = 0; y < p.h; y++) rows.set(p.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), y * (p.w * 4 + 1) + 1);
  if (alpha < 1) for (let y = 0; y < p.h; y++) for (let x = 0, o = y * (p.w * 4 + 1) + 4; x < p.w; x++, o += 4) rows[o] = Math.min(255, Math.floor(rows[o] * alpha + rand(x, y, 903)));
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(body.length + 12), view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    let c = 0xffffffff;
    for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
    view.setUint32(body.length + 8, (c ^ 0xffffffff) >>> 0);
    return out;
  };
  const head = new Uint8Array(13), hv = new DataView(head.buffer);
  hv.setUint32(0, p.w);
  hv.setUint32(4, p.h);
  head.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlibSync(rows, { level: 6 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let at = 0;
  for (const x of parts) out.set(x, at), (at += x.length);
  return out;
}

const urls = new Map<string, string>();
/** The same as an address that can stand in a page or an SVG. */
export function textureUrl(key: string, p: TexturePicture, alpha = 1): string {
  const k = `${key}|${Math.round(alpha * 1000)}`;
  let url = urls.get(k);
  if (!url) {
    const png = texturePng(p, alpha);
    let s = '';
    for (let i = 0; i < png.length; i += 8192) s += String.fromCharCode(...png.subarray(i, i + 8192));
    url = 'data:image/png;base64,' + btoa(s);
    if (urls.size > 40) urls.delete(urls.keys().next().value!);
    urls.set(k, url);
  }
  return url;
}
