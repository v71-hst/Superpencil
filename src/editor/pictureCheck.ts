// Finds what is wrong with a picture itself: the defects of shading and textures made by a script or saved badly, which
// hardly show on a zoomed-out canvas and do show in the game. Works on pixels only (no page), so it is tested in node.
// Cautious on purpose: photos, drawings and flat artwork must come out clean.

export type Pixels = { width: number; height: number; data: ArrayLike<number> };
export type PictureProblem = { kind: 'bands' | 'cut' | 'fringe' | 'soft'; strong: boolean; message: string };

/** Up to `n` whole numbers spread evenly over 0..size-1. */
const spread = (size: number, n: number) => Array.from({ length: Math.min(size, n) }, (_, i) => Math.floor(((i + 0.5) * size) / Math.min(size, n)));

/** Shading in steps: long flat runs that climb by a level or a few at a time. */
function bands({ width: w, height: h, data }: Pixels): PictureProblem | null {
  const light = (i: number) => Math.round((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) * (data[i + 3] / 255));
  const alpha = (i: number) => data[i + 3];
  let worst: { share: number; step: number; width: number; count: number; dark: boolean } | null = null;
  for (const value of [light, alpha])
    for (const across of [true, false]) {
      const size = across ? w : h;
      if (size < 48) continue;
      let covered = 0, steps = 0, climbed = 0, runs = 0, most = 0, level = 0, seen = 0;
      const lines = spread(across ? h : w, 32);
      for (const line of lines) {
        const at = (k: number) => value((across ? line * w + k : k * w + line) * 4);
        // Runs of one value; a pixel or two in between is the soft edge a resize leaves, not a run of its own.
        const list: { v: number; n: number }[] = [];
        for (let k = 0, n = 1; k < size; k += n, n = 1) {
          const v = at(k);
          level += v, seen++;
          while (k + n < size && at(k + n) === v) n++;
          if (n > 2 || !list.length) list.push({ v, n });
          else list[list.length - 1].n += n;
        }
        for (let a = 0; a < list.length - 1; ) {
          const way = Math.sign(list[a + 1].v - list[a].v);
          let b = a;
          while (b + 1 < list.length && Math.sign(list[b + 1].v - list[b].v) === way && way && Math.abs(list[b + 1].v - list[b].v) <= 12 && list[b + 1].n >= 5 && list[b].n >= 5) b++;
          // The first and last of a climb may be plain areas beside the shading: only what lies between counts.
          const inner = list.slice(a + 1, b);
          if (inner.length >= 3) {
            const px = inner.reduce((t, r) => t + r.n, 0);
            covered += px, runs += inner.length, steps += b - a, climbed += Math.abs(list[b].v - list[a].v);
            most = Math.max(most, b - a + 1);
          }
          a = Math.max(b, a + 1);
        }
      }
      const share = covered / (size * lines.length);
      if (share < 0.12) continue;
      const found = { share, step: climbed / steps, width: covered / runs, count: most, dark: level / Math.max(1, seen) < 90 };
      if (!worst || found.step * found.share > worst.step * worst.share) worst = found;
    }
  if (!worst) return null;
  // One level at a time is the finest a picture can do: it only shows as wide bands in the dark.
  const strong = worst.step >= 1.8;
  if (!strong && !(worst.dark && worst.width >= 12)) return null;
  return { kind: 'bands', strong, message: `its shading is in about ${worst.count} steps, each ${Math.round(worst.width)} pixels wide, which ${strong ? 'shows as bands' : 'can show as bands on a dark screen'}` };
}

/** A glow or a shadow that had not faded out yet where the picture ends: its box shows as a line. */
function cut({ width: w, height: h, data }: Pixels): PictureProblem | null {
  if (w < 24 || h < 24) return null;
  const a = (x: number, y: number) => data[(y * w + x) * 4 + 3];
  let most = 0, clear = 0, seen = 0;
  for (const y of spread(h, 64)) for (const x of spread(w, 64)) most = Math.max(most, a(x, y)), clear += a(x, y) < 8 ? 1 : 0, seen++;
  if (most < 24) return null;
  const sides: [string, number, (k: number, deep: number) => number, number][] = [
    ['top', w, (k, d) => a(k, d), h],
    ['bottom', w, (k, d) => a(k, h - 1 - d), h],
    ['left', h, (k, d) => a(d, k), w],
    ['right', h, (k, d) => a(w - 1 - d, k), w],
  ];
  const bad: string[] = [];
  let left = 0;
  for (const [name, length, at, depth] of sides) {
    let hits = 0, level = 0;
    const spots = spread(length, 64);
    for (const k of spots) {
      const edge = at(k, 0);
      if (edge < 6 || edge >= most * 0.35 || Math.abs(at(k, 1) - edge) >= 14) continue;
      // Faint, and rising smoothly all the way in: the tail of a fade. (Clouds and other surfaces go up and down.)
      const inwards = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map(d => at(k, Math.round(depth * d)));
      if (inwards.every((v, i) => v >= (i ? inwards[i - 1] : edge) - 1 && v - (i ? inwards[i - 1] : edge) < most * 0.35) && inwards[5] > edge + 12) hits++, (level = Math.max(level, edge));
    }
    if (hits >= spots.length * 0.25) bad.push(name), (left = Math.max(left, level));
  }
  if (!bad.length) return null;
  return { kind: 'cut', strong: left >= 12, message: `its shading is cut off at the ${bad.length === 4 ? 'edges of its box' : bad.join(' and ')} with ${Math.round((left / 255) * 100)}% still showing, so the box shows as a line` };
}

/** A light rim left by the background a picture was cut out of. (Dark ones are not told apart from fire, smoke and outlines.) */
function fringe({ width: w, height: h, data }: Pixels): PictureProblem | null {
  const lum = (i: number) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  let edges = 0, light = 0;
  const skip = Math.max(1, Math.floor(Math.sqrt((w * h) / 1_000_000)));
  for (let y = 3; y < h - 3; y += skip)
    for (let x = 3; x < w - 3; x++) {
      const i = (y * w + x) * 4, a = data[i + 3];
      if (a < 60 || a > 215) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        // From clear to solid within a few pixels: an edge, not a glow.
        const out = i - (dy * w + dx) * 8, inn = i + (dy * w + dx) * 12;
        if (data[out + 3] > 20 || data[inn + 3] < 250) continue;
        edges++;
        if (lum(i) - lum(inn) > 70) light++;
        break;
      }
    }
  if (edges < 60 || light < edges * 0.6) return null;
  return { kind: 'fringe', strong: true, message: 'it has a light rim left from the background it was cut out of' };
}

/** `shown`: how many design units wide and high the whole picture is drawn. */
export function checkPicture(img: Pixels, shown?: { w: number; h: number }): PictureProblem[] {
  const out = [bands(img), cut(img), fringe(img)].filter((x): x is PictureProblem => !!x);
  if (shown && img.width > 0 && img.height > 0) {
    const by = Math.max(shown.w / img.width, shown.h / img.height);
    if (by >= 1.5 && Math.max(shown.w, shown.h) >= 48) out.push({ kind: 'soft', strong: by >= 2.5, message: `it has ${img.width}×${img.height} pixels and is drawn ${by.toFixed(1)} times that size, so it looks soft and every flaw is enlarged` });
  }
  return out;
}

/** What to do about it, in a few words. */
export const PICTURE_ADVICE: Record<PictureProblem['kind'], string> = {
  bands: 'use a gradient, or a texture fill such as vignette or glow, instead',
  cut: 'use a texture fill such as glow, or a picture that fades out before its edge',
  fringe: 'use Remove background on the original picture',
  soft: 'use a larger picture, or a texture fill if it is only a surface',
};
