// The times and curves of the opening (stage.ts draws it, paint.ts paints it). Only sums: nothing here touches the page.

export const clamp = (x: number, from = 0, to = 1) => Math.min(to, Math.max(from, x));
/** Slow, fast, slow: from 0 at `a` to 1 at `b`. */
export const ease = (a: number, b: number, t: number) => ((t = clamp((t - a) / (b - a))), t * t * (3 - 2 * t));
/** Fast, then slower and slower. */
export const out = (a: number, b: number, t: number) => 1 - (1 - clamp((t - a) / (b - a))) ** 3;

/** The interface's own curve (styles.css, --ease). */
export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/**
 * The film, in seconds. The paint's own moments are in the POUR shader (paint.ts), which must agree: it lands at 1.38, is
 * the bucket at 2.5, the drop turns blue from 2.9 and is the button at 4.1. `end`: from here on nothing changes.
 */
export const FILM = { land: 1.38, gather: 1.8, name: 2.35, letter: 0.045, rise: 0.62, drop: 3.1, button: 3.5, word: 3.85, end: 5 };
/** After Start: the bucket is lifted out and the paint comes in. */
export const LEAVE = 0.9;
/** How long paint takes: to run over the room, to reach a chat, to cover its row, to go back. */
export const PAINT = { half: 0.9, flood: 0.6, reach: 0.55, cover: 0.7, back: 0.45, key: 0.35 };

// ---------- the edge between dark and light ----------

export type Lean = { by: number; at: number };
/**
 * Where the light paint begins at height y, in units of which 1000 fit the window's height; `wide` is its width in them.
 * The same line as edge() in the SPLIT shader (paint.ts).
 */
export function edgeAt(y: number, wide: number, split: number, wave: number, lean: Lean): number {
  const q = (y - lean.at) / 170;
  return wide * (1 - split) + 230 * (1 - 2 * split) + 46 * Math.sin(y * 0.0062 + 0.4 + wave) + 20 * Math.sin(y * 0.0151 + 1.7 - wave * 1.7) + 9 * Math.sin(y * 0.031 + wave * 2.3) + lean.by * Math.exp(-q * q);
}
/** The painted part as an SVG path in pixels: it begins where the thick rim of the paint has become flat. */
export function paintedPart(width: number, height: number, split: number, wave: number, lean: Lean, rim = 44): string {
  const k = height / 1000, wide = width / k, line: string[] = [];
  for (let y = -20; y <= 1020; y += 20) {
    const slope = (edgeAt(y + 4, wide, split, wave, lean) - edgeAt(y - 4, wide, split, wave, lean)) / 8;
    line.push(`${((edgeAt(y, wide, split, wave, lean) + rim * Math.hypot(1, slope)) * k).toFixed(1)} ${(y * k).toFixed(1)}`);
  }
  return `M${line.join('L')}L${width} ${height + 20}L${width} -20Z`;
}

// ---------- the start page ----------

export type Tile = { x: number; y: number; w: number; h: number };
/**
 * Lays pictures of different shapes in rows that are all exactly `width` wide, the first row higher than the others.
 * `label` is the room above each picture, `gap` between them. A last row that is not full keeps its height.
 */
export function layRows(ratios: number[], width: number, first: number, rest: number, gap = 40, label = 26, between = 29): { tiles: Tile[]; height: number } {
  const tiles: Tile[] = [];
  let y = 0;
  for (let i = 0, row = 0; i < ratios.length; row++) {
    const want = row ? rest : first;
    let n = 0, sum = 0;
    // One more as long as the row comes nearer to the height it should have.
    while (i + n < ratios.length) {
      const next = sum + ratios[i + n], now = n ? (width - gap * (n - 1)) / sum : Infinity, then = (width - gap * n) / next;
      if (n && (then <= 60 || Math.abs(Math.log(then / want)) > Math.abs(Math.log(now / want)))) break;
      sum = next;
      n++;
    }
    const full = (width - gap * (n - 1)) / sum, h = i + n >= ratios.length ? Math.min(full, want) : full;
    let x = 0;
    for (const r of ratios.slice(i, i + n)) {
      tiles.push({ x, y: y + label, w: r * h, h });
      x += r * h + gap;
    }
    y += label + h + between;
    i += n;
  }
  return { tiles, height: Math.max(0, y - between) };
}
