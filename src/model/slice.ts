// 9-slice pictures: a panel or button picture whose corners keep their size while its edges and middle stretch, as
// Roblox's ScaleType.Slice does. On an image fill: `slice: [left, top, right, bottom]` in pixels of the picture itself,
// and `sliceScale` (Roblox's SliceScale) for how big the corners are drawn. Such a fill also has `mode: "stretch"`, which
// is what an editor that does not know these keys shows. Only numbers here (tests/slice-unit.mjs).

export type Slice = { left: number; top: number; right: number; bottom: number; scale: number };

const ok = (v: unknown): v is number => typeof v === 'number' && isFinite(v) && v >= 0;

/** The fill's slices, or null when it has none (or they are not usable). */
export function sliceOf(f: any): Slice | null {
  const s = f && typeof f === 'object' && f.type === 'image' ? f.slice : null;
  if (!Array.isArray(s) || s.length !== 4 || !s.every(ok) || !s.some(v => v > 0)) return null;
  const scale = typeof f.sliceScale === 'number' && isFinite(f.sliceScale) && f.sliceScale > 0 ? f.sliceScale : 1;
  return { left: s[0], top: s[1], right: s[2], bottom: s[3], scale };
}

/** Two margins that do not overlap in `size` pixels: together they leave at least one pixel to stretch. */
function within(a: number, b: number, size: number): [number, number] {
  const room = Math.max(0, size - 1);
  if (a + b <= room) return [a, b];
  const k = room / (a + b);
  return [a * k, b * k];
}

export type Piece = { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number };

/**
 * The (up to) nine pieces of an iw×ih picture in a w×h box: where each is in the picture and in the box. In a box too
 * small for its corners they all shrink by the same factor, so they keep their shape. `scale` in the result is how big
 * a picture pixel is drawn in the corners.
 */
export function slicePieces(iw: number, ih: number, w: number, h: number, s: Slice): { pieces: Piece[]; scale: number } {
  if (!(iw > 0 && ih > 0 && w > 0 && h > 0)) return { pieces: [], scale: s.scale };
  const [l, r] = within(s.left, s.right, iw);
  const [t, b] = within(s.top, s.bottom, ih);
  const k = Math.min(s.scale, l + r > 0 ? w / (l + r) : Infinity, t + b > 0 ? h / (t + b) : Infinity);
  const sx = [0, l, iw - r, iw], sy = [0, t, ih - b, ih];
  const dx = [0, l * k, w - r * k, w], dy = [0, t * k, h - b * k, h];
  const pieces: Piece[] = [];
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 3; x++) {
      const p = { sx: sx[x], sy: sy[y], sw: sx[x + 1] - sx[x], sh: sy[y + 1] - sy[y], dx: dx[x], dy: dy[y], dw: dx[x + 1] - dx[x], dh: dy[y + 1] - dy[y] };
      if (p.sw > 0 && p.sh > 0 && p.dw > 1e-6 && p.dh > 1e-6) pieces.push(p);
    }
  return { pieces, scale: k };
}

/**
 * Margins to start from, read off the picture (RGBA bytes): from the middle outwards, how far neighbouring columns
 * (rows) are practically the same, so stretching them shows nothing. A soft gradient across the picture counts as the
 * same. Where the middle is busy, a third is used.
 */
export function guessSlice(data: ArrayLike<number>, w: number, h: number): [number, number, number, number] {
  const alike = (a: number, b: number, step: number, n: number) => {
    let far = 0;
    for (let i = 0; i < n; i++) {
      const p = a + i * step, q = b + i * step;
      // Colour only counts as far as it can be seen.
      const pa = data[p + 3], qa = data[q + 3];
      let d = Math.abs(pa - qa);
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(data[p + c] * pa - data[q + c] * qa) / 255);
      if (d > 24) return false;
      if (d > 8) far++;
    }
    return far <= n * 0.02;
  };
  const side = (size: number, same: (i: number, j: number) => boolean): [number, number] => {
    const mid = size >> 1;
    let lo = mid, hi = mid;
    while (lo > 0 && same(lo, lo - 1)) lo--;
    while (hi < size - 1 && same(hi, hi + 1)) hi++;
    const third = Math.floor(size / 3);
    if (hi - lo < Math.max(2, size * 0.04)) return [third, third];
    // Alike to the very edge: nothing on this side has to keep its size.
    return [lo, size - 1 - hi];
  };
  const [left, right] = side(w, (i, j) => alike(i * 4, j * 4, w * 4, h));
  const [top, bottom] = side(h, (i, j) => alike(i * w * 4, j * w * 4, 4, w));
  return left + top + right + bottom === 0 ? [Math.floor(w / 3), Math.floor(h / 3), Math.floor(w / 3), Math.floor(h / 3)] : [left, top, right, bottom];
}
