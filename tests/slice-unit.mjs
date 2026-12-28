// 9-slice pictures (src/model/slice.ts, scale.ts). No browser. Usage: node slice-unit.mjs
import { checker, load } from './bundle.mjs';
const { sliceOf, slicePieces, guessSlice, scaleSubtree } = await load('model/slice.ts', 'model/scale.ts');
const { ok, same, done } = checker();
const S = (left, top, right, bottom, scale = 1) => ({ left, top, right, bottom, scale });
const img = extra => ({ type: 'image', url: 'a.png', mode: 'stretch', ...extra });

ok('read from the fill', same(sliceOf(img({ slice: [10, 20, 30, 40], sliceScale: 0.5 })), S(10, 20, 30, 40, 0.5)));
ok('the scale is 1 unless said', sliceOf(img({ slice: [1, 1, 1, 1] })).scale === 1);
for (const bad of [undefined, [1, 2, 3], [0, 0, 0, 0], [1, 2, 3, -4], ['1', 2, 3, 4], 'x']) ok(`not usable: ${JSON.stringify(bad)}`, sliceOf(img({ slice: bad })) === null);
ok('only pictures have slices', sliceOf({ type: 'color', slice: [1, 1, 1, 1] }) === null && sliceOf('#fff') === null && sliceOf(null) === null);

const area = (l, a, c) => l.reduce((s, p) => s + p[a] * p[c], 0);
let r = slicePieces(100, 100, 400, 200, S(20, 20, 20, 20));
ok('nine pieces that fill the box and the picture exactly', r.pieces.length === 9 && area(r.pieces, 'dw', 'dh') === 80000 && area(r.pieces, 'sw', 'sh') === 10000);
const at = (l, x, y) => l.find(p => p.dx <= x && x < p.dx + p.dw && p.dy <= y && y < p.dy + p.dh);
ok('corners keep their size', same([0, 399].map(x => [at(r.pieces, x, 0).dw, at(r.pieces, x, 199).dh]), [[20, 20], [20, 20]]));
ok('the middle takes the rest', at(r.pieces, 200, 100).dw === 360 && at(r.pieces, 200, 100).dh === 160);
r = slicePieces(100, 100, 400, 200, S(20, 20, 20, 20, 2));
ok('corners at twice the size', at(r.pieces, 0, 0).dw === 40 && r.scale === 2);
r = slicePieces(100, 100, 20, 200, S(20, 20, 20, 20));
ok('a box too narrow shrinks all corners alike', r.scale === 0.5 && at(r.pieces, 0, 0).dw === 10 && at(r.pieces, 0, 0).dh === 10 && r.pieces.length === 6, r);
r = slicePieces(100, 40, 300, 40, S(20, 0, 20, 0));
ok('sides only: three pieces', r.pieces.length === 3 && r.pieces.every(p => p.dh === 40));
r = slicePieces(10, 10, 100, 100, S(50, 50, 50, 50));
ok('margins larger than the picture still give pieces inside it', r.pieces.length > 0 && r.pieces.every(p => p.sx >= 0 && p.sx + p.sw <= 10.0001 && p.sw > 0), r.pieces);
ok('nothing to draw in an empty box', slicePieces(10, 10, 0, 10, S(1, 1, 1, 1)).pieces.length === 0 && slicePieces(0, 0, 10, 10, S(1, 1, 1, 1)).pieces.length === 0);

const paint = (w, h, f) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4);
  return d;
};
const round = (w, h, rad, fill) => (x, y) => {
  const cx = Math.max(rad - x - 0.5, x + 0.5 - (w - rad), 0), cy = Math.max(rad - y - 0.5, y + 0.5 - (h - rad), 0);
  return Math.hypot(cx, cy) > rad ? [0, 0, 0, 0] : fill(x, y);
};
let g = guessSlice(paint(96, 64, round(96, 64, 16, () => [40, 90, 200, 255])), 96, 64);
ok('a rounded panel: the lines sit at its corners', g.every(v => v >= 12 && v <= 17), g);
g = guessSlice(paint(96, 96, round(96, 96, 16, (x, y) => [40 + y, 90 + y, 200, 255])), 96, 96);
ok('a soft gradient down it changes nothing', g.every(v => v >= 12 && v <= 17), g);
let seed = 1;
const noise = () => (seed = (seed * 16807) % 2147483647) % 256;
g = guessSlice(paint(90, 90, () => [noise(), noise(), noise(), 255]), 90, 90);
ok('a busy picture: a third each', same(g, [30, 30, 30, 30]), g);
g = guessSlice(paint(60, 60, () => [9, 9, 9, 255]), 60, 60);
ok('a plain picture still gets lines to drag', g.every(v => v > 0), g);
g = guessSlice(paint(1, 1, () => [9, 9, 9, 255]), 1, 1);
ok('one pixel does not break it', g.every(v => v >= 0 && isFinite(v)), g);

const n = { type: 'rectangle', id: 'a', width: 10, height: 10, fill: ['#fff', img({ slice: [4, 4, 4, 4] })] };
scaleSubtree(n, 2);
ok('the Scale tool scales the corners too, not the cuts', n.fill[1].sliceScale === 2 && same(n.fill[1].slice, [4, 4, 4, 4]) && n.fill[0] === '#fff');
done();
