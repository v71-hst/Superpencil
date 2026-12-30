// Draws the installer's pictures and the app's icons from media/icon.svg and media/mark.svg (Skia in node, no browser).
//   node app/desktop/installer/make-art.mjs [preview.png]
// Writes installer/sidebar-<dpi>.bmp, installer/header-<dpi>.bmp and icons/*. With a file name it also draws how the
// installer's first page looks with them, about as Windows lays it out.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..', '..');
const icons = path.join(here, '..', 'icons');
const require = createRequire(import.meta.url);
const CK = await require('canvaskit-wasm')({ locateFile: f => path.join(root, 'node_modules', 'canvaskit-wasm', 'bin', f) });

// ---------- the logo ----------
const svg = f => fs.readFileSync(path.join(root, 'media', f), 'utf8');
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const iconSvg = svg('icon.svg');
const [, tx, ty, scale] = iconSvg.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/).map(Number);
const iconParts = [...iconSvg.matchAll(/<path [^>]*>/g)].map(m => attrs(m[0]));
const corner = Number(attrs(iconSvg.match(/<rect [^>]*>/)[0]).rx);
const markSvg = svg('mark.svg');
const [bx, by, bw] = attrs(markSvg.match(/<svg [^>]*>/)[0]).viewBox.split(' ').map(Number);
const markParts = [...markSvg.matchAll(/<path [^>]*>/g)].map(m => attrs(m[0]).d);

const color = (hex, a = 1) => {
  const n = parseInt(hex.slice(1), 16);
  return CK.Color(n >> 16, (n >> 8) & 255, n & 255, a);
};
const paint = (hex, a = 1, width = 0) => {
  const p = new CK.Paint();
  p.setAntiAlias(true);
  p.setColor(color(hex, a));
  if (width) p.setStyle(CK.PaintStyle.Stroke), p.setStrokeWidth(width);
  return p;
};

/** The bucket alone, in a box of `size`. */
function mark(c, x, y, size, hex = '#ffffff') {
  c.save();
  c.translate(x, y);
  c.scale(size / bw, size / bw);
  c.translate(-bx, -by);
  for (const d of markParts) {
    const p = CK.Path.MakeFromSVGString(d);
    p.setFillType(CK.FillType.EvenOdd);
    c.drawPath(p, paint(hex));
  }
  c.restore();
}

/** The app's icon. Small ones fill their box and leave out what would only be a grey smudge. */
function appIcon(c, size, inset = 0) {
  const s = size - inset * 2;
  const k = s / 512;
  const r = CK.RRectXY(CK.XYWHRect(inset, inset, s, s), corner * k, corner * k);
  c.drawRRect(r, paint('#000000'));
  c.save();
  c.clipRRect(r, CK.ClipOp.Intersect, true);
  c.translate(inset + s / 2, inset + s / 2);
  const grow = size <= 24 ? 1.16 : size <= 48 ? 1.08 : 1;
  c.scale(k * grow, k * grow);
  c.translate(-256, -256);
  c.translate(tx, ty);
  c.scale(scale, scale);
  for (const a of iconParts) {
    const p = CK.Path.MakeFromSVGString(a.d);
    if (a.fill && a.fill !== 'none') c.drawPath(p, paint(a.fill));
    else {
      const w = paint(a.stroke, 1, Number(a['stroke-width']));
      w.setStrokeCap(CK.StrokeCap.Round);
      c.drawPath(p, w);
    }
  }
  c.restore();
  // The edge the banner has too: a black square would be lost on a black taskbar.
  if (size >= 32) {
    const w = Math.max(1, s / 128);
    c.drawRRect(CK.RRectXY(CK.XYWHRect(inset + w / 2, inset + w / 2, s - w, s - w), corner * k - w / 2, corner * k - w / 2), paint('#ffffff', 0.16, w));
  }
}

/** A design file in the file manager: a sheet of paper with the bucket on it. */
function docIcon(c, size) {
  const px = Math.max(1, Math.round(size / 64));
  const w = Math.round(size * 0.78), h = size - px * 2;
  const x = Math.round((size - w) / 2), y = px;
  const fold = Math.round(size * 0.22), r = size * 0.07;
  const sheet = CK.Path.MakeFromSVGString(
    `M${x + r} ${y}H${x + w - fold}L${x + w} ${y + fold}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`,
  );
  c.drawPath(sheet, paint('#f4f4f6'));
  c.save();
  c.clipPath(sheet, CK.ClipOp.Intersect, true);
  c.drawPath(sheet, paint('#8a8f99', 1, px * 2));
  c.restore();
  c.drawPath(CK.Path.MakeFromSVGString(`M${x + w - fold} ${y}V${y + fold}H${x + w}Z`), paint('#a9aeb8'));
  const m = size * (size <= 24 ? 0.72 : 0.62);
  mark(c, (size - m) / 2 - size * 0.005, y + h - m - size * (size <= 24 ? 0 : 0.07), m, '#0c0c0f');
}

// ---------- pixels and files ----------
/** What `draw` paints on nothing, as RGBA (not premultiplied). */
function pixels(w, h, draw) {
  const s = CK.MakeSurface(w, h);
  const c = s.getCanvas();
  c.clear(CK.TRANSPARENT);
  draw(c);
  s.flush();
  const out = c.readPixels(0, 0, { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB });
  const copy = new Uint8Array(out);
  s.delete();
  return copy;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = b => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(rgba, w, h) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0), head.writeUInt32BE(h, 4), (head[8] = 8), (head[9] = 6);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** 24 bits, bottom row first: what NSIS reads. */
function bmp(rgb, w, h) {
  const row = (w * 3 + 3) & ~3;
  const out = Buffer.alloc(54 + row * h);
  out.write('BM', 0, 'latin1');
  out.writeUInt32LE(out.length, 2), out.writeUInt32LE(54, 10), out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18), out.writeInt32LE(h, 22), out.writeUInt16LE(1, 26), out.writeUInt16LE(24, 28), out.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3, o = 54 + (h - 1 - y) * row + x * 3;
      (out[o] = rgb[i + 2]), (out[o + 1] = rgb[i + 1]), (out[o + 2] = rgb[i]);
    }
  return out;
}
/** Sizes up to 128 as bitmaps with a mask, 256 as a PNG: every reader of .ico files knows both. */
function ico(draw, sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
  const images = sizes.map(n => {
    const p = pixels(n, n, c => draw(c, n));
    if (n >= 256) return png(p, n, n);
    const maskRow = ((n + 31) >> 5) * 4;
    const b = Buffer.alloc(40 + n * n * 4 + maskRow * n);
    b.writeUInt32LE(40, 0), b.writeInt32LE(n, 4), b.writeInt32LE(n * 2, 8), b.writeUInt16LE(1, 12), b.writeUInt16LE(32, 14), b.writeUInt32LE(n * n * 4 + maskRow * n, 20);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = (y * n + x) * 4, up = n - 1 - y, o = 40 + (up * n + x) * 4;
        (b[o] = p[i + 2]), (b[o + 1] = p[i + 1]), (b[o + 2] = p[i]), (b[o + 3] = p[i + 3]);
        if (p[i + 3] < 128) b[40 + n * n * 4 + up * maskRow + (x >> 3)] |= 128 >> (x & 7);
      }
    return b;
  });
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2), head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((n, k) => {
    const o = 6 + 16 * k;
    (head[o] = n & 255), (head[o + 1] = n & 255);
    head.writeUInt16LE(1, o + 4), head.writeUInt16LE(32, o + 6), head.writeUInt32LE(images[k].length, o + 8), head.writeUInt32LE(at, o + 12);
    at += images[k].length;
  });
  return Buffer.concat([head, ...images]);
}
/** macOS keeps room around an icon: the square is 824 of 1024. */
const macIcon = (c, n) => appIcon(c, n, (n * 100) / 1024);
function icns() {
  const parts = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]].map(([type, n]) => {
    const data = png(pixels(n, n, c => macIcon(c, n)), n, n);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1'), head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const all = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1'), head.writeUInt32BE(all.length + 8, 4);
  return Buffer.concat([head, all]);
}

// ---------- the installer's pictures ----------
/** The page's colour; the same as MUI_BGCOLOR in hooks.nsh, so a picture runs into the page without an edge. */
const PAGE = [0x0c, 0x0c, 0x0f];
const BLUE = [0x3d, 0x94, 0xff], MAGENTA = [0xd9, 0x46, 0xef];
const smooth = t => ((t = Math.min(1, Math.max(0, t))), t * t * (3 - 2 * t));
const bayer = (x, y) => {
  let v = 0;
  for (let i = 0, a = x ^ y; i < 3; i++) v += (((a >> i) & 1) * 2 + ((y >> i) & 1)) << (2 * (2 - i));
  return (v + 0.5) / 64;
};
/** Glows worked out exactly and dithered (dark glows show bands otherwise), with `draw` on top. */
function picture(w, h, glows, fade, draw) {
  const top = pixels(w, h, draw);
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, a = top[i * 4 + 3] / 255, d = bayer(x & 7, y & 7), f = fade(x / w, y / h);
      const at = [...PAGE];
      for (const g of glows) {
        const q = Math.hypot((x / w - g.x) / g.rx, (y / h - g.y) / g.ry);
        const t = smooth(1 - q) * g.a * f;
        for (let k = 0; k < 3; k++) at[k] += (g.c[k] - at[k]) * t;
      }
      for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.min(255, Math.floor(at[k] * (1 - a) + top[i * 4 + k] * a + d));
    }
  return rgb;
}
const dots = (c, w, h, step, r, strength) => {
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) {
    const a = strength(x / w, y / h);
    if (a > 0.01) c.drawCircle(Math.round(x) + 0.5, Math.round(y) + 0.5, r, paint('#ffffff', a));
  }
};

/** The picture beside the first and the last page: the bucket, picked on the canvas. */
function sidebar(w, h) {
  const k = Math.min(w / 164, h / 314);
  const keep = x => 1 - smooth((x - 0.2) / 0.8);
  return picture(w, h, [{ x: 0, y: 0.02, rx: 1.25, ry: 0.72, c: BLUE, a: 0.46 }, { x: 0.1, y: 1.04, rx: 1.15, ry: 0.55, c: MAGENTA, a: 0.36 }], x => keep(x), c => {
    dots(c, w, h, 14 * k, 0.62 * k, x => 0.26 * keep(x));
    const line = Math.max(1, Math.round(1.25 * k)), s = Math.round(84 * k);
    const x = Math.round((w - s) / 2 - 3 * k) + line / 2, y = Math.round((h - s) / 2) + line / 2;
    mark(c, x + s * 0.1, y + s * 0.1, s * 0.8);
    c.drawRect(CK.XYWHRect(x, y, s, s), paint('#3d94ff', 1, line));
    const q = Math.round(6 * k);
    for (const [hx, hy] of [[x, y], [x + s, y], [x, y + s], [x + s, y + s]]) {
      const box = CK.XYWHRect(Math.round(hx - q / 2), Math.round(hy - q / 2), q, q);
      c.drawRect(box, paint('#ffffff'));
      c.drawRect(CK.XYWHRect(box[0] + line / 2, box[1] + line / 2, q - line, q - line), paint('#3d94ff', 1, line));
    }
  });
}
/** The strip at the top right of the pages between. */
function header(w, h) {
  const k = Math.min(w / 150, h / 57);
  const keep = x => smooth(x / 0.7);
  return picture(w, h, [{ x: 0.95, y: 0.1, rx: 0.95, ry: 1.7, c: BLUE, a: 0.34 }, { x: 1, y: 1.2, rx: 0.7, ry: 1, c: MAGENTA, a: 0.24 }], x => keep(x), c => {
    dots(c, w, h, 11 * k, 0.55 * k, x => 0.22 * keep(x));
    const s = 38 * k;
    mark(c, w - s - 14 * k, (h - s) / 2, s);
  });
}

/** What the two pictures measure at each display scale: MS Shell Dlg, 8 points, is what Windows sizes the pages by. */
const SIZES = { 96: [[164, 314], [150, 57]], 120: [[218, 386], [200, 70]], 144: [[245, 482], [225, 88]], 168: [[300, 579], [275, 105]], 192: [[327, 603], [300, 109]], 240: [[436, 748], [400, 136]] };
for (const [dpi, [s, t]] of Object.entries(SIZES)) {
  fs.writeFileSync(path.join(here, `sidebar-${dpi}.bmp`), bmp(sidebar(...s), ...s));
  fs.writeFileSync(path.join(here, `header-${dpi}.bmp`), bmp(header(...t), ...t));
}

fs.mkdirSync(icons, { recursive: true });
for (const [name, n] of [['32x32.png', 32], ['64x64.png', 64], ['128x128.png', 128], ['128x128@2x.png', 256], ['icon.png', 512]]) fs.writeFileSync(path.join(icons, name), png(pixels(n, n, c => appIcon(c, n)), n, n));
fs.writeFileSync(path.join(icons, 'icon.ico'), ico((c, n) => appIcon(c, n)));
fs.writeFileSync(path.join(icons, 'design.ico'), ico(docIcon));
fs.writeFileSync(path.join(icons, 'icon.icns'), icns());

// ---------- the preview ----------
if (process.argv[2]) {
  const W = 1240, H = 1090;
  const load = name => CK.Typeface.MakeFreeTypeFaceFromData(new Uint8Array(fs.readFileSync(name)).buffer);
  const faces = [400, 700].map(n => load(path.join(root, 'node_modules', '@fontsource', 'inter', 'files', `inter-latin-${n}-normal.woff`)));
  const image = (rgb, w, h) => {
    const p = new Uint8Array(w * h * 4).fill(255);
    for (let i = 0; i < w * h; i++) p.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
    return CK.MakeImage({ width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Opaque, colorSpace: CK.ColorSpace.SRGB }, p, w * 4);
  };
  const out = pixels(W, H, c => {
    c.clear(color('#5b6068'));
    const text = (s, x, y, size, bold, hex) => c.drawText(s, x, y, paint(hex), new CK.Font(faces[bold ? 1 : 0], size));
    const page = (x, y, k, dpi) => {
      const [side, head] = SIZES[dpi];
      const w = 497 * k, h = 360 * k, body = side[1];
      c.drawRect(CK.XYWHRect(x, y, w, h), paint('#f0f0f0'));
      c.drawRect(CK.XYWHRect(x, y, w, body), paint('#0c0c0f'));
      c.drawImage(image(sidebar(...side), ...side), x, y);
      text('Superpencil', x + 180 * k, y + 32 * k, 16 * k, true, '#f2f2f4');
      text('Design screens, with your AI chat working beside you.', x + 180 * k, y + 82 * k, 11 * k, false, '#f2f2f4');
      const y2 = y + h + 24;
      c.drawRect(CK.XYWHRect(x, y2, w, 130 * k), paint('#f0f0f0'));
      c.drawRect(CK.XYWHRect(x, y2, w, head[1]), paint('#0c0c0f'));
      c.drawImage(image(header(...head), ...head), x + w - head[0], y2);
      text('Installing', x + 15 * k, y2 + 20 * k, 11 * k, true, '#f2f2f4');
    };
    page(20, 20, 1, 96);
    page(540, 20, 1.36, 120);
    let x = 20;
    for (const [n, draw] of [16, 24, 32, 48, 64, 128].flatMap(n => [[n, appIcon], [n, docIcon]])) {
      const p = pixels(n, n, d => draw(d, n));
      const im = CK.MakeImage({ width: n, height: n, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }, p, n * 4);
      c.drawImage(im, x, 750);
      c.drawRect(CK.XYWHRect(x - 4, 900, n + 8, 150), paint('#101014'));
      c.drawImage(im, x, 910);
      x += n + 24;
    }
  });
  fs.writeFileSync(process.argv[2], png(out, W, H));
}
