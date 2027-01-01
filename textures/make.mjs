// Makes the texture library from a texture pack: small picture files, one sheet of thumbnails per category, the list the
// editor and the AI search, and the gradient presets. Only needed when the pack changes; what it makes is committed.
//
//   node textures/make.mjs <folder with TextureLibrary.lua>      needs ffmpeg on PATH
//
// A texture in the library never changes its look afterwards: designs name it and expect the same pixels. Add, don't edit.
//
// What is kept of a picture is only what cannot be worked out: a white texture is its see-throughness (one channel), a
// soft one is stored at the smallest size that gives the same picture back, and WebP is lossy only where nobody can tell.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), from = process.argv[2];
if (!from) throw new Error('which folder?');
const out = path.join(here, '..', 'src', 'textures');

/** ffmpeg with bytes in and bytes out. */
const ff = (args, input) =>
  new Promise((done, fail) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['pipe', 'pipe', 'pipe'] }), got = [];
    let err = '';
    p.stdout.on('data', d => got.push(d));
    p.stderr.on('data', d => (err += d));
    p.stdin.on('error', () => {});
    p.on('error', fail);
    p.on('close', c => (c ? fail(new Error(err)) : done(Buffer.concat(got))));
    p.stdin.end(input);
  });
const decode = (file, fmt) => ff(['-i', file, '-f', 'rawvideo', '-pix_fmt', fmt, '-']);
const encode = (px, fmt, w, h, lossless, q = 90) =>
  ff(['-f', 'rawvideo', '-pix_fmt', fmt, '-s', `${w}x${h}`, '-i', '-', '-c:v', 'libwebp', '-pix_fmt', lossless ? 'bgra' : 'yuv420p', ...(lossless ? ['-lossless', '1', '-q:v', '100'] : ['-q:v', String(q)]), '-compression_level', '6', '-f', 'webp', '-'], px);

const text = fs.readFileSync(path.join(from, 'TextureLibrary.lua'), 'utf8');
const entries = [...text.matchAll(/\["(\w+)"\] = \{ Name = "([^"]+)", Category = "([^"]+)", File = "([^"]+)", Size = (\d+), Tile = "(\w*)", Tags = "([^"]*)"/g)].map(m => ({ key: m[1], name: m[2], category: m[3], file: m[4], size: +m[5], tile: m[6], tags: m[7] }));
if (!entries.length || entries.some(e => /[|\n\\/.]/.test(e.key + e.name + e.tags) || e.file.includes('..'))) throw new Error('not a list this script reads');

const half = (a, n) => {
  const m = n / 2, o = Buffer.alloc(m * m);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const i = y * 2 * n + x * 2; o[y * m + x] = Math.round((a[i] + a[i + 1] + a[i + n] + a[i + n + 1]) / 4); }
  return o;
};
/** How far a picture stored m wide is from the original n wide when it is drawn n wide: on average, and at worst. */
const apart = (a, n, b, m, tile) => {
  const k = m / n, wrapX = tile.includes('x'), wrapY = tile.includes('y'), at = (i, wrap) => (wrap ? (i + m) % m : Math.min(m - 1, Math.max(0, i)));
  let sum = 0, worst = 0;
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) * k - 0.5, j = Math.floor(v), fy = v - j, r0 = at(j, wrapY) * m, r1 = at(j + 1, wrapY) * m;
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) * k - 0.5, i = Math.floor(u), fx = u - i, c0 = at(i, wrapX), c1 = at(i + 1, wrapX);
      const top = b[r0 + c0] * (1 - fx) + b[r0 + c1] * fx, low = b[r1 + c0] * (1 - fx) + b[r1 + c1] * fx;
      const d = Math.abs(a[y * n + x] - (top + (low - top) * fy));
      sum += d;
      if (d > worst) worst = d;
    }
  }
  return { mean: sum / (n * n), worst };
};

/** Pictures that belong to the edges or corners of a layer follow its shape; others keep theirs. */
const EDGES = /Corner|Vignette|Diagonal|Edge|Frame|Box|Pill|Steps(Square|Diamond)|^Gloss|Horizon|ShineBar|Pyramid|Pillow|EllipseFloor|Sunrise|Diamond$|LightConeTrio/;
/** Rays and the like fill the layer, even where the picture fades before its edge. */
const FULL = /Spotlight|^LightRays|^Sunburst|^SpeedLines|Ripple$|^GlassCrack/;
/** Large soft shapes: they repeat, but one of them is meant to fill the layer. */
const WHOLE = /^(Mesh|Silk|LiquidChrome|GrainMesh)/;
const THUMB = 96, COLUMNS = 20, GREY = [0x5b, 0x62, 0x70];

async function convert(e) {
  const mesh = e.category === 'Color Meshes', n = e.size;
  const rgba = await decode(path.join(from, e.file), 'rgba');
  if (rgba.length !== n * n * 4) throw new Error(`${e.key}: not ${n} x ${n}`);
  const a = Buffer.alloc(n * n);
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3];
  let data, lossy = false, side = n;
  if (mesh) {
    data = await encode(rgba, 'rgba', n, n, false, 92);
    lossy = true;
  } else {
    let kept = a;
    while (side > 64) {
      const s = half(kept, side), d = apart(a, n, s, side / 2, e.tile);
      if (d.mean > 0.45 || d.worst > 7) break;
      (kept = s), (side /= 2);
    }
    data = await encode(kept, 'gray', side, side, true);
    // Squeezed a little, so that what was empty or full still is after the loss (loader.ts stretches it again).
    const q = Buffer.from(kept.map(v => Math.round(3 + (v * 249) / 255)));
    // Not for gradients: they are small as they are, and a loss shows as bands.
    for (const quality of e.category === 'Gradients' ? [] : [82, 92]) {
      const l = await encode(q, 'gray', side, side, false, quality);
      if (l.length > data.length * 0.75) break;
      const back = (await ff(['-i', '-', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], l)).map(v => Math.min(255, Math.max(0, Math.round(((v - 3) * 255) / 249))));
      const d = apart(kept, side, back, side, e.tile);
      if (d.mean > 1.3 || d.worst > 48) continue;
      (data = l), (lossy = true);
      break;
    }
  }
  // Where it is strongest: a picture that repeats one way sits there when it is made smaller than the layer.
  const band = (lo, hi, down) => { let s = 0; for (let y = lo; y < hi; y++) for (let x = 0; x < n; x++) s += down ? a[y * n + x] : a[x * n + y]; return s / ((hi - lo) * n * 255); };
  let place = '';
  if (e.tile === 'x' || e.tile === 'y') {
    const first = band(0, n / 8, e.tile === 'x'), last = band(n - n / 8, n, e.tile === 'x');
    place = Math.max(first, last) < 0.15 || Math.abs(first - last) < 0.15 ? 'middle' : first > last ? 'start' : 'end';
  } else if (!e.tile) {
    let rim = 0;
    for (let i = 0; i < n; i++) rim = Math.max(rim, a[i], a[(n - 1) * n + i], a[i * n], a[i * n + n - 1]);
    place = EDGES.test(e.key) ? 'stretch' : rim > 10 || FULL.test(e.key) ? 'cover' : 'contain';
  }
  else if (mesh || WHOLE.test(e.key)) place = 'cover';
  // The thumbnail: part of a tile at about the size it is drawn, all of anything else.
  const thumb = Buffer.alloc(THUMB * THUMB * 3), view = e.tile === 'xy' && !mesh ? Math.round(n * (e.category === 'Halftones' ? 0.5 : e.category === 'Patterns' ? 0.6 : 0.75)) : n, step = view / THUMB;
  for (let y = 0; y < THUMB; y++)
    for (let x = 0; x < THUMB; x++) {
      const sum = [0, 0, 0];
      let count = 0;
      for (let yy = Math.floor(y * step); yy < (y + 1) * step; yy++) for (let xx = Math.floor(x * step); xx < (x + 1) * step; xx++) { const i = (yy * n + xx) * 4, k = rgba[i + 3] / 255; for (let c = 0; c < 3; c++) sum[c] += GREY[c] + (rgba[i + c] - GREY[c]) * k * (mesh ? 1 : 0.85); count++; }
      for (let c = 0; c < 3; c++) thumb[(y * THUMB + x) * 3 + c] = Math.round(sum[c] / count);
    }
  return { ...e, data, lossy, side, place, thumb };
}

const made = new Array(entries.length);
let next = 0;
await Promise.all(Array.from({ length: Math.max(2, os.cpus().length - 4) }, async () => { while (next < entries.length) { const i = next++; made[i] = await convert(entries[i]); } }));

for (const d of ['files', 'sheets']) fs.rmSync(path.join(out, d), { recursive: true, force: true }), fs.mkdirSync(path.join(out, d), { recursive: true });
const categories = [...new Set(made.map(m => m.category))];
for (const c of categories) {
  const list = made.filter(m => m.category === c), rows = Math.ceil(list.length / COLUMNS), W = COLUMNS * THUMB, sheet = Buffer.alloc(W * rows * THUMB * 3);
  list.forEach((m, i) => { for (let y = 0; y < THUMB; y++) m.thumb.copy(sheet, ((Math.floor(i / COLUMNS) * THUMB + y) * W + (i % COLUMNS) * THUMB) * 3, y * THUMB * 3, (y + 1) * THUMB * 3); });
  fs.writeFileSync(path.join(out, 'sheets', `${c.replace(/ /g, '')}.webp`), await encode(sheet, 'rgb24', W, rows * THUMB, false, 86));
}
for (const m of made) fs.writeFileSync(path.join(out, 'files', `${m.key}.webp`), m.data);

const spaced = k => k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
const line = m => [m.key, m.name === spaced(m.key) ? '' : m.name, m.tile, m.size / 2, m.place, m.lossy ? 1 : 0, m.tags].join('|');
fs.writeFileSync(path.join(out, 'list.ts'), `// Made by textures/make.mjs: every texture of the library, by category. Name | label when it is not the name | the ways it
// repeats | its size in design units | how it sits in a layer | lossy file | words to search for.
export const LIST: Record<string, string> = {
${categories.map(c => `  ${JSON.stringify(c)}: \`\n${made.filter(m => m.category === c).map(line).join('\n')}\`,`).join('\n')}
};
`);

// Roblox turns a gradient clockwise from "left to right"; a design's 0 is upward and it turns the other way.
const presets = fs.readFileSync(path.join(from, 'GradientPresets.lua'), 'utf8');
const groups = new Map();
let count = 0;
for (const m of presets.matchAll(/\["?([^"\]\n]+)"?\] = \{ Group = "([^"]+)", Rotation = (-?[\d.]+), Stops = \{((?: *\{[^{}]*\},?)+) *\}/g)) {
  const stops = [...m[4].matchAll(/\{ *([\d.]+), *"([0-9a-fA-F]{6})" *\}/g)].map(s => `${+(+s[1]).toFixed(4)} ${s[2].toUpperCase()}`);
  groups.set(m[2], [...(groups.get(m[2]) ?? []), `${spaced(m[1]).trim()}|${(((270 - +m[3]) % 360) + 360) % 360}|${stops.join(',')}`]);
  count++;
}
fs.writeFileSync(path.join(out, 'presets.ts'), `// Made by textures/make.mjs: gradients to start from. Name | rotation | position and colour of each stop.
export const PRESETS: Record<string, string> = {
${[...groups].map(([g, l]) => `  ${JSON.stringify(g)}: \`\n${l.join('\n')}\`,`).join('\n')}
};
`);
const mb = n => (n / 1048576).toFixed(1) + ' MB';
for (const c of categories) { const l = made.filter(m => m.category === c); console.log(c, l.length, mb(l.reduce((s, m) => s + m.data.length, 0)), 'lossy', l.filter(m => m.lossy).length, 'smaller', l.filter(m => m.side < m.size).length); }
console.log('all', mb(made.reduce((s, m) => s + m.data.length, 0)), 'presets', count);
