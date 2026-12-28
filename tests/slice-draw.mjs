// A 9-slice picture drawn by Skia itself, checked pixel by pixel: corners keep their size, nothing shows between the
// pieces at any zoom or place, and the small version of a big picture lands in the same spots.
// No browser (Skia runs in node). Usage: node slice-draw.mjs [picture.png to write]
import fs from 'node:fs';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const { loadKit, recordPicture, registerImageSource, getImage } = await load('skia/kit.ts', 'skia/painter.ts', 'skia/images.ts');
const { ok, done } = checker();
const ck = await loadKit();

// Red corners, green edges, a blue middle.
const picture = (size, cut) => side => {
  const n = Math.min(side, size), k = n / size;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const ex = x < cut * k || x >= n - cut * k, ey = y < cut * k || y >= n - cut * k;
      d.set(ex && ey ? [255, 0, 0, 255] : ex || ey ? [0, 255, 0, 255] : [0, 0, 255, 255], (y * n + x) * 4);
    }
  const info = { width: n, height: n, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB };
  return Promise.resolve({ w0: size, h0: size, make: () => ck.MakeImage(info, d, n * 4), discard() {} });
};
registerImageSource('made:small', picture(64, 16));
registerImageSource('made:big', picture(512, 128));
for (const u of ['made:small', 'made:big']) getImage(u);
await new Promise(r => setTimeout(r, 200));
ok('pictures are ready', getImage('made:small').status === 'ready' && getImage('made:big').image.width() === 256 && getImage('made:big').w === 512);

let shot = 0;
function draw(fill, w, h, { scale = 1, x = 0, y = 0 } = {}) {
  const props = { type: 'rectangle', id: 'r', width: w, height: h, fill };
  const node = { key: 'r', type: 'rectangle', props, theme: {}, children: [], src: { kind: 'real', id: 'r' } };
  const pic = recordPicture({ ck, doc: {}, resolveUrl: u => u }, { key: 'r', node, w, h, world: [1, 0, 0, 1, 0, 0], children: [] });
  const W = Math.ceil((w + x) * scale) + 4, H = Math.ceil((h + y) * scale) + 4;
  const s = ck.MakeSurface(W, H);
  const c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.scale(scale, scale);
  c.translate(x, y);
  c.drawPicture(pic);
  s.flush();
  const img = s.makeImageSnapshot();
  const px = img.readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  if (process.argv[2]) fs.writeFileSync(process.argv[2].replace(/(\.png)?$/, `-${++shot}.png`), img.encodeToBytes());
  return { at: (a, b) => [...px.slice((b * W + a) * 4, (b * W + a) * 4 + 4)], W, H };
}
const is = (p, name) => { const [r, g, b, a] = p; return a > 250 && (name === 'red' ? r > 240 && g < 15 && b < 15 : name === 'green' ? g > 240 && r < 15 && b < 15 : b > 240 && r < 15 && g < 15); };
const nine = (url, cut, extra = {}) => ({ type: 'image', url, mode: 'stretch', slice: [cut, cut, cut, cut], ...extra });

let d = draw(nine('made:small', 16), 300, 100);
ok('corners keep their 16 pixels', is(d.at(1, 1), 'red') && is(d.at(14, 14), 'red') && is(d.at(18, 2), 'green') && is(d.at(2, 18), 'green') && is(d.at(298, 98), 'red') && is(d.at(280, 98), 'green'));
ok('the middle fills the rest', is(d.at(20, 20), 'blue') && is(d.at(280, 80), 'blue'));
d = draw({ type: 'image', url: 'made:small', mode: 'stretch' }, 300, 100);
ok('without slices the corners stretch, as before', is(d.at(60, 10), 'red'));
d = draw(nine('made:small', 16, { sliceScale: 2 }), 300, 100);
ok('sliceScale makes them bigger', is(d.at(30, 30), 'red') && is(d.at(34, 34), 'blue'));
d = draw(nine('made:big', 128, { sliceScale: 0.25 }), 300, 100);
ok('a big picture from its small version: the same places', is(d.at(30, 30), 'red') && is(d.at(34, 34), 'blue') && is(d.at(100, 30), 'green'));
d = draw(nine('made:small', 16), 16, 100);
ok('too narrow: the corners shrink together', is(d.at(4, 4), 'red') && is(d.at(12, 4), 'red') && is(d.at(4, 12), 'green'));
d = draw(nine('made:small', 16, { opacity: 0.5 }), 300, 100);
ok('its opacity counts, as in an export', Math.abs(d.at(150, 50)[3] - 128) < 4, d.at(150, 50));
d = draw(nine('made:small', 16, { transform: [2, 0, 0, 2, 0, 0] }), 300, 100);
ok('a leftover crop does not move it', is(d.at(14, 14), 'red') && is(d.at(20, 20), 'blue'));

registerImageSource('made:thin', picture(33, 16));
getImage('made:thin');
await new Promise(r => setTimeout(r, 100));
d = draw(nine('made:thin', 16), 300, 100);
ok('one pixel in the middle stretches cleanly over the whole width', [18, 90, 150, 210, 281].every(x => is(d.at(x, 50), 'blue') && is(d.at(x, 4), 'green')), [18, 150, 281].map(x => d.at(x, 50)));

let gaps = 0, tried = 0;
for (const scale of [0.31, 0.5, 0.77, 1, 1.37, 2.6, 5.3])
  for (const x of [0, 0.25, 0.5, 0.83])
    for (const [w, h] of [[300, 100], [77.3, 41.7]]) {
      const s = draw(nine('made:small', 16), w, h, { scale, x, y: x });
      const x0 = Math.ceil(x * scale) + 1, x1 = Math.floor((x + w) * scale) - 1;
      const y0 = x0, y1 = Math.floor((x + h) * scale) - 1;
      for (let b = y0; b < y1; b++) for (let a = x0; a < x1; a++) (tried++, s.at(a, b)[3] < 255 && gaps++);
    }
ok(`nothing shows through between the pieces (${tried} pixels at 7 zooms)`, gaps === 0, gaps);
done();
