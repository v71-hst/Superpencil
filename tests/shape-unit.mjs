// Shape recipes (src/model/shape.ts) and the presets of SVG Playground. No browser. Usage: node shape-unit.mjs
import { checker, load } from './bundle.mjs';
const { parseShape, formatShape, scaleShape, shapeOutline, layerOutline, recipeOf, onlyCorners, findPresets, presetById, SHAPE_PRESETS, SHAPE_GROUPS, scaleSubtree } = await load('model/shape.ts', 'model/shapePresets.ts', 'model/scale.ts');
const { ok, same, done } = checker();
const draw = (text, w, h, r) => shapeOutline(parseShape(text), w, h, r);
/** The points an outline goes through (the ends of its lines and curves), one list per closed part. */
const points = d => d.split('Z').filter(Boolean).map(p => [...p.matchAll(/[MLC]([^MLC]+)/g)].map(m => m[1].trim().split(/[ ,]+/).map(Number).slice(-2)));
const has = (o, x, y, near = 0.02) => points(o.d).flat().some(p => Math.abs(p[0] - x) <= near && Math.abs(p[1] - y) <= near);
/** Shoelace area of the points: below 0 when it runs the other way round. */
const area = pts => pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2;

// ---------- reading and writing ----------
let s = parseShape('corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)');
ok('the recipe of the first drawing is read', !s.problems.length && s.corners.every(c => c.style === 'round' && c.a === 18) && same(s.features[0], { kind: 'notch', edge: 'top', out: false, at: 'center', width: { px: 84 }, deep: 34, smooth: 14, round: 0, foot: 0, lean: 0, gap: 0 }), s);
ok('with the box line and semicolons too', same(parseShape('bar = box(fill × 64); corners: round 18; top: notch(center, 84, deep 34, smooth 14)'), s));
ok('and with other ways to write a number', same(parseShape('corners: round 18px\ntop: notch(center, 84px, depth: 34, smooth=14)'), s));
ok('and by place alone', same(parseShape('corners: 18\ntop: notch(center, 84, 34, smooth 14)'), s));
const corners = t => parseShape('corners: ' + t).corners.map(c => `${c.style} ${c.a}x${c.b}`);
ok('corners: one, two or four', same(corners('cut 12'), Array(4).fill('cut 12x12')) && same(corners('cut 12, round 8'), ['cut 12x12', 'round 8x8', 'cut 12x12', 'round 8x8']) && same(corners('round 1 2 3 4'), ['round 1x1', 'round 2x2', 'round 3x3', 'round 4x4']) && same(corners('sharp, step 40x16, pill, concave'), ['sharp 0x0', 'step 40x16', 'round 9999x9999', 'concave nullxnull']));
ok('one corner on its own', same(parseShape('corners: round 14\ntop-right: concave 30').corners.map(c => c.style + c.a), ['round14', 'concave30', 'round14', 'round14']));
ok('sides and all put the same thing on several edges', same(parseShape('sides: bite(center, 28)').features.map(f => f.edge), ['left', 'right']) && parseShape('all: scallop(12, gap 8)').features.length === 4);
ok('places: from the end, a percentage, words', same(['end-40', '-40', '30%', 'start', '40', 'middle'].map(p => parseShape(`top: bite(${p}, 10)`).features[0].at), [{ px: -40 }, { px: -40 }, { pct: 30 }, 'start', { px: 40 }, 'center']));
ok('a bite is a half circle, a tab has feet as round as its top', parseShape('top: bite(center, 40)').features[0].deep === 20 && parseShape('top: tab(start, 90, high 20, round 6)').features[0].foot === 6);
ok('in and out', parseShape('left: point(14, in)').features[0].out === false && parseShape('left: point(in 14)').features[0].deep === 14 && parseShape('top: notch(center, 60, deep -20)').features[0].out === true && parseShape('bottom: slant(-20)').features[0].deep === -20);
for (const [text, want] of [['corners: wobbly 4', 'not a corner style'], ['top: blob(3)', 'not something an edge can have'], ['top: notch(over there, 3)', 'not a place'], ['top: notch(center, 84, wide)', 'notch'], ['banana', 'cannot read'], ['top: wave(60) bite(center, 9)', 'takes all of it'], ['hole: star(4)', 'not a hole'], ['skew: lots', 'skew is a number']]) {
  const p = parseShape(text).problems;
  ok(`says what is wrong with "${text}"`, p.length >= 1 && p.some(x => x.includes(want)), p);
}
ok('one bad line does not lose the rest', parseShape('corners: cut 9\nnonsense\ntop: bite(center, 20)').features.length === 1 && parseShape('corners: cut 9\nnonsense').corners[0].a === 9);
ok('text that is not a recipe never throws', [undefined, null, 4, '', '(((', ':::', 'top: notch(', 'corners:', 'corners: ,,,'].every(t => Array.isArray(parseShape(t).problems)));
for (const p of SHAPE_PRESETS) {
  const r = parseShape(p.shape), o = shapeOutline(r, p.w, p.h);
  if (r.problems.length || o.problems.length || formatShape(r) !== p.shape || !o.d || /NaN|Infinity|undefined/.test(o.d)) ok(`preset ${p.id}`, false, [r.problems, o.problems, formatShape(r), o.d]);
}
ok('38 presets, each read, drawn and written back as it was', SHAPE_PRESETS.length === 38 && new Set(SHAPE_PRESETS.map(p => p.id)).size === 38);
ok('as many per group as in the drawing', same(SHAPE_GROUPS.map(g => findPresets('', g.id).length), [5, 5, 3, 6, 6, 5, 8]));
ok('found by name or by what it is for', findPresets('speech')[0].group === 'bubbles' && findPresets('hud').length >= 2 && findPresets('notched bar')[0].id === 'notched-bar' && !findPresets('zebra').length);

// ---------- the outline ----------
let o = draw('corners: sharp', 100, 50);
ok('a plain box', o.d === 'M0 0L100 0L100 50L0 50L0 0Z' || o.d === 'M0 0L100 0L100 50L0 50Z', o.d);
o = draw('top: bite(center, 20)', 100, 50, 8);
ok('without a corners line the layer\'s own radius counts', has(o, 8, 0) && has(o, 100, 42));
ok('also four different ones', has(draw('top: bite(center, 20)', 100, 50, [4, 0, 12, 0]), 4, 0) && has(draw('top: bite(center, 20)', 100, 50, [4, 0, 12, 0]), 88, 50));
const notch = 'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)';
for (const w of [240, 360, 520]) {
  o = draw(notch, w, 64);
  ok(`the notch is as wide and as deep at ${w} px, and the corners as round`, has(o, w / 2 - 56, 0) && has(o, w / 2 + 56, 0) && has(o, w / 2, 34) && has(o, 18, 0) && has(o, w, 46) && !o.problems.length, o.d);
}
o = draw(notch, 100, 64);
ok('too narrow for it: squeezed into what is there, and said so', has(o, 50, 34) && has(o, 18, 0) && o.problems.length === 1 && points(o.d)[0].every(p => p[0] >= -0.01 && p[0] <= 100.01), [o.d, o.problems]);
o = draw('corners: round 40', 50, 30);
ok('corners too large for the box shrink together', has(o, 15, 0) && has(o, 35, 0) && has(o, 50, 15), o.d);
ok('a pill is round at any size', has(draw('corners: pill', 300, 40), 20, 0) && has(draw('corners: pill', 30, 200), 15, 0));
o = draw('corners: cut 40x10', 200, 100);
ok('a corner longer along one side', has(o, 40, 0) && has(o, 0, 10) && has(o, 160, 0) && has(o, 200, 10), o.d);
o = draw('corners: step 12', 100, 80);
ok('stepped corners', has(o, 12, 12) && has(o, 88, 12) && has(o, 88, 68) && has(o, 12, 68), o.d);
o = draw('corners: concave 20', 100, 80);
const mid = 20 * Math.SQRT1_2;
ok('concave corners curve into the box', o.d.includes('C') && has(o, 20, 0) && has(o, 0, 20) && o.over.top === 0 && Math.abs(curveMid(o.d, 0)[0] - (100 - mid)) < 0.05, curveMid(o.d, 0));
function curveMid(d, i) {
  const seg = [...d.matchAll(/([MLC])([^MLCZ]+)/g)].map(m => [m[1], m[2].trim().split(/[ ,]+/).map(Number)]);
  const at = seg.map((x, k) => (x[0] === 'C' ? k : -1)).filter(k => k >= 0);
  const k = at[(i + 1) % at.length], a = seg[k - 1][1].slice(-2), c = seg[k][1];
  return [0, 1].map(j => (a[j] + 3 * c[j] + 3 * c[j + 2] + c[j + 4]) / 8);
}
o = draw('corners: round 10', 100, 100);
const m0 = curveMid(o.d, 0);
ok('a round corner is a circle', Math.abs(Math.hypot(m0[0] - 90, m0[1] - 10) - 10) < 0.02, m0);

o = draw('corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)', 240, 80);
ok('a tail sticks out of the box, and says by how much', o.over.bottom > 12 && o.over.bottom <= 16.01 && o.over.top === 0 && has(o, 20, 80) && has(o, 44, 80), [o.over, o.d]);
ok('start and end stay clear of the corners', has(draw('corners: round 20\nbottom: tail(end, 24, deep 16)', 240, 80), 220, 80));
const left = draw('corners: sharp\nbottom: bite(40, 20)', 200, 50), top = draw('corners: sharp\ntop: bite(40, 20)', 200, 50);
ok('places count from the left on the bottom as on the top', has(left, 30, 50) && has(left, 50, 50) && has(top, 30, 0) && has(top, 50, 0));
ok('and from the top on both sides', has(draw('corners: sharp\nleft: bite(30, 20)', 50, 200), 0, 20) && has(draw('corners: sharp\nright: bite(30, 20)', 50, 200), 50, 20));
ok('end-40 is 40 before the end', has(draw('corners: sharp\ntop: bite(end-40, 20)', 200, 50), 150, 0));
o = draw('corners: round 14\ntop: tab(start, 108, high 34, round 10, foot 12)', 300, 150);
ok('a tab at the start stands on the side of the panel', has(o, 0, -24) && has(o, 10, -34) && has(o, 98, -34) && has(o, 120, 0) && !has(o, 14, 0) && o.over.top === 34, o.d);
ok('elsewhere it has feet on both sides', has(draw('corners: round 14\ntop: tab(center, 100, high 34, foot 12)', 300, 150), 88, 0));
o = draw('corners: sharp\ntop: bite(60%, 40) bite(55%, 40)', 200, 80);
ok('two that would overlap are put side by side, in order', o.placed.length === 2 && Math.abs(o.placed[0].mid[0] - o.placed[1].mid[0]) >= 39.9 && o.placed.every(p => p.mid[0] >= 20 && p.mid[0] <= 180), o.placed.map(p => p.mid));
o = draw('corners: sharp\nsides: point(26)', 200, 80);
ok('points stick out on both sides', has(o, -26, 40) && has(o, 226, 40) && o.over.left === 26 && o.over.right === 26);
ok('or go in', has(draw('corners: sharp\nleft: point(22, in)', 220, 60), 22, 30));
ok('a point elsewhere on its edge', has(draw('corners: sharp\nright: point(at 25%, 20)', 100, 80), 120, 20) && formatShape(parseShape('right: point(at 25%, 20)')) === 'right: point(at 25%, 20)');
ok('a slant moves the end of its edge, or its start', has(draw('corners: sharp\nbottom: slant(34)', 360, 120), 360, 86) && has(draw('corners: sharp\nbottom: slant(-34)', 360, 120), 0, 86) && has(draw('corners: sharp\nright: slant(20)', 100, 80), 80, 80));
o = draw('corners: sharp\nskew: 30', 200, 60);
ok('skew stays inside the box', has(o, 30, 0) && has(o, 200, 0) && has(o, 170, 60) && has(o, 0, 60) && same(o.over, { top: 0, right: 0, bottom: 0, left: 0 }), o.d);
o = draw('corners: sharp\nbottom: wave(60, deep 16)', 360, 80);
const low = points(o.d)[0].map(p => p[1]).filter(y => y > 40);
ok('a wave starts and ends on the edge, whole waves only', Math.max(...low) === 80 && Math.min(...low) === 64 && low.filter(y => y === 64).length === 6, low);
ok('at another width it has other waves, as deep', points(draw('corners: sharp\nbottom: wave(60, deep 16)', 250, 80).d)[0].filter(p => p[1] === 64).length === 4);
ok('teeth', points(draw('corners: sharp\nbottom: zigzag(20, deep 9)', 100, 80).d)[0].filter(p => p[1] === 71).length === 5);
o = draw('corners: sharp\nall: scallop(12, gap 8)', 200, 236);
ok('bites with even spaces', o.placed.length === 4 && points(o.d)[0].filter(p => p[1] === 6).length === 10, points(o.d)[0].filter(p => p[1] === 6).length);
for (const p of SHAPE_PRESETS) {
  const parts = points(draw(p.shape, p.w, p.h).d);
  if (!(area(parts[0]) > 0) || parts.slice(1).some(h => area(h) >= 0)) ok(`${p.id}: holes run the other way`, false);
}
ok('holes run the other way round than the outline, for either fill rule', points(draw(presetById('punch-card').shape, 240, 150).d).length === 3);
ok('nothing to draw in an empty box', draw(notch, 0, 64).d === '' && draw(notch, 100, NaN).d === '');
let worst = '';
for (const p of SHAPE_PRESETS) for (const [w, h] of [[1, 1], [8, 300], [300, 8], [40, 40], [2000, 1200]]) {
  const q = draw(p.shape, w, h);
  if (!q.d || /NaN|Infinity/.test(q.d)) worst = `${p.id} ${w}x${h}`;
}
ok('every preset draws at any size, also silly ones', worst === '', worst);

// ---------- layers ----------
ok('only frames and rectangles have one', recipeOf('frame', { shape: notch }) === notch && recipeOf('text', { shape: notch }) === null && recipeOf('frame', { shape: ' ' }) === null && recipeOf('frame', {}) === null);
ok('the outline of a layer is remembered', layerOutline('frame', { shape: notch }, 300, 64) === layerOutline('frame', { shape: notch }, 300, 64) && layerOutline('rectangle', { cornerRadius: 4 }, 300, 64) === null);
ok('corners alone can be stretched by their middle', onlyCorners(parseShape('corners: cut 18, sharp')) && !onlyCorners(parseShape(notch)) && !onlyCorners(parseShape('skew: 9')));
ok('scaling scales the pixels, not the percentages or a pill', scaleShape('corners: pill\ntop: notch(30%, 60, deep 24, smooth 12)\nbottom: bite(end-40, 20)\nhole: dots(68%, 6, gap 8)', 2) === 'corners: pill\ntop: notch(30%, 120, deep 48, smooth 24)\nbottom: bite(end-80, 40)\nhole: dots(68%, 12, gap 16)', scaleShape('corners: pill\ntop: notch(30%, 60, deep 24, smooth 12)\nbottom: bite(end-40, 20)\nhole: dots(68%, 6, gap 8)', 2));
const node = scaleSubtree({ type: 'frame', id: 'a', width: 360, height: 64, shape: notch }, 0.5);
ok('the Scale tool takes the shape along', node.shape === 'corners: round 9\ntop: notch(center, 42, deep 17, smooth 7)' && node.width === 180, node.shape);
const big = points(draw(notch, 360, 64).d)[0], half = points(draw(node.shape, 180, 32).d)[0];
ok('so it looks the same at half the size', big.every((p, i) => Math.abs(p[0] / 2 - half[i][0]) < 0.01 && Math.abs(p[1] / 2 - half[i][1]) < 0.01));
done();
