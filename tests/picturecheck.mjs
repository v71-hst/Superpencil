// The check of pictures in Lint (src/editor/pictureCheck.ts): it finds what is wrong and leaves good pictures alone.
// Usage: node picturecheck.mjs [pictures.png ...]   (with pictures: only says what it finds in each)
import fs from 'node:fs';
import { load } from './bundle.mjs';
const m = await load('editor/pictureCheck.ts', 'render/texture.ts', "export { loadKit } from './skia/kit.ts';");
if (process.argv[2]) {
  const ck = await m.loadKit();
  for (const file of process.argv.slice(2)) {
    const img = ck.MakeImageFromEncoded(fs.readFileSync(file));
    if (!img) { console.log(file, 'cannot be read'); continue; }
    const width = img.width(), height = img.height();
    const data = img.readPixels(0, 0, { width, height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
    const t = performance.now(), found = m.checkPicture({ width, height, data });
    console.log(`${file} (${width}x${height}, ${Math.round(performance.now() - t)} ms): ${found.map(p => p.message).join('; ') || 'fine'}`);
    img.delete();
  }
  process.exit(0);
}
let bad = 0;
const ok = (n, c, i) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(i)?.slice(0, 500))); if (!c) bad++; };
const make = (width, height, f) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(f(x, y), (y * width + x) * 4);
  return { width, height, data };
};
const kinds = (img, shown) => m.checkPicture(img, shown).map(p => p.kind).join();
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------- wrong ----------
let r = m.checkPicture(make(400, 300, (x, y) => { const v = 20 + Math.floor((y / 300) * 12) * 4; return [v, v, v + 10, 255]; }));
ok('a gradient in steps', r.length === 1 && r[0].kind === 'bands' && r[0].strong && /12 steps, each 25 pixels/.test(r[0].message), r);
r = m.checkPicture(make(400, 300, (x, y) => [0, 0, 0, Math.round(Math.hypot(x - 200, y - 150) / 250 * 25) * 6]));
ok('see-through shading in steps', r.some(p => p.kind === 'bands' && p.strong), r);
r = m.checkPicture(make(900, 500, x => { const v = 18 + Math.round((x / 900) * 24); return [v, v, v, 255]; }));
ok('a dark gradient without any scatter, as a remark', r.length === 1 && r[0].kind === 'bands' && !r[0].strong, r);
r = m.checkPicture(make(200, 200, (x, y) => { const d = Math.hypot(x - 100, y - 100) / 130, n = random(); return [255, 200, 90, Math.max(0, Math.floor((1 - d) * 200 + n))]; }));
ok('a glow cut off by its box', r.length === 1 && r[0].kind === 'cut' && r[0].strong && /edges of its box/.test(r[0].message), r);
r = m.checkPicture(make(200, 200, (x, y) => { const d = Math.hypot(x - 100, y - 140) / 90, n = random(); return [255, 200, 90, Math.max(0, Math.floor((1 - d) * 200 + n))]; }));
ok('and which side of it', r.length === 1 && /at the bottom with/.test(r[0].message), r);
const disc = rim => make(200, 200, (x, y) => { const a = Math.max(0, Math.min(1, (80 - Math.hypot(x - 100, y - 100)) / 3)); return a > 0 && a < 1 ? [...rim, Math.round(a * 255)] : [40, 60, 90, a * 255]; });
ok('a white rim from the old background', kinds(disc([240, 240, 240])) === 'fringe', kinds(disc([240, 240, 240])));
ok('a dark edge can be meant (fire, smoke, outlines)', kinds(disc([5, 8, 12])) === '');
ok('a small picture drawn large', kinds(disc([40, 60, 90]), { w: 600, h: 600 }) === 'soft');

// ---------- right ----------
ok('the same picture at its size, cleanly cut out', kinds(disc([40, 60, 90]), { w: 200, h: 200 }) === '', kinds(disc([40, 60, 90])));
ok('a gradient with its steps scattered', kinds(make(900, 500, x => { const v = Math.floor(18 + (x / 900) * 24 + random()); return [v, v, v, 255]; })) === '');
ok('a bright gradient as fine as a picture can be', kinds(make(256, 256, x => [x, x, x, 255])) === '');
ok('a scrim over the lower half', kinds(make(300, 200, (x, y) => [0, 0, 0, Math.max(0, Math.floor((y - 60) * 1.4 + random()))])) === '', m.checkPicture(make(300, 200, (x, y) => [0, 0, 0, Math.max(0, Math.floor((y - 60) * 1.4 + random()))])));
ok('flat artwork in three tones', kinds(make(300, 300, (x, y) => (x < 100 ? [50, 50, 60, 255] : x < 200 ? [58, 58, 70, 255] : [66, 66, 80, 255]))) === '');
ok('a photo (noise over shapes)', kinds(make(300, 300, (x, y) => { const v = 90 + 60 * Math.sin(x / 40) * Math.cos(y / 30) + random() * 6; return [v, v * 0.9, v * 0.7, 255]; })) === '');
ok('an even see-through panel', kinds(make(200, 100, () => [0, 0, 0, 120])) === '');
ok('an icon that touches its edges', kinds(make(64, 64, (x, y) => [255, 255, 255, Math.max(0, Math.min(255, (32 - Math.hypot(x - 31.5, y - 31.5)) * 255))])) === '');
const noisy = [];
for (const kind of m.TEXTURE_KINDS) {
  // As it is saved for Roblox: the picture with its strength in it.
  for (const under of ['#101418', '#808890']) {
    const t = m.textureFill({ type: 'texture', kind }, 480, 300, [under]), p = t.picture;
    const found = kinds({ width: p.w, height: p.h, data: p.data });
    if (found) noisy.push(`${kind} on ${under}: ${found}`);
  }
}
ok('none of the built-in textures', !noisy.length, noisy);
process.exit(bad ? 1 : 0);
