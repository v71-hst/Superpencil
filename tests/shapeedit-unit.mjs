// Changing a shape recipe with handles, chips and fields (src/model/shapeEdit.ts). No browser. Usage: node shapeedit-unit.mjs
import { checker, load } from './bundle.mjs';
const { parseShape, shapeOutline, shapeHandles, pullHandle, newFeature, addFeature, nearestEdge, editShape, SHAPE_PRESETS, FEATURE_KINDS, EDGES, formatShape } = await load('model/shape.ts', 'model/shapeEdit.ts', 'model/shapePresets.ts');
const { ok, same, done } = checker();
const W = 360, H = 64;
const bar = 'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)';
const pull = (text, i, kind, dx, dy, snap = 0, w = W, h = H) => pullHandle(text, w, h, 0, i, kind, dx, dy, snap);
const line = (t, n = 1) => t.split('\n')[n];

// ---------- the handles ----------
const at = (text, w = W, h = H) => shapeHandles(shapeOutline(parseShape(text), w, h));
ok('a notch has two sides and a depth', same(at(bar).map(x => x.kind), ['start', 'end', 'tip']) && at(bar)[2].x === 180 && at(bar)[2].y === 34, at(bar));
ok('a tail can also be slid along by its foot', same(at('bottom: tail(center, 24)').map(x => x.kind), ['start', 'end', 'place', 'tip']));
ok('a point and a slant have one, a row of bites none', at('right: point(22)').length === 1 && at('bottom: slant(34)', 360, 120).length === 1 && at('all: scallop(12)').length === 0);
ok('a slant is pulled by the end that moved', at('bottom: slant(34)', 360, 120)[0].x === 360 && at('bottom: slant(34)', 360, 120)[0].y === 86 && at('bottom: slant(-34)', 360, 120)[0].x === 0, at('bottom: slant(34)', 360, 120));

// ---------- pulling them ----------
ok('nothing moved, nothing changed', SHAPE_PRESETS.every(p => at(p.shape, p.w, p.h).every(x => pullHandle(p.shape, p.w, p.h, 0, x.index, x.kind, 0, 0) === p.shape)), SHAPE_PRESETS.flatMap(p => at(p.shape, p.w, p.h).filter(x => pullHandle(p.shape, p.w, p.h, 0, x.index, x.kind, 0, 0) !== p.shape).map(x => [p.id, x.kind, pullHandle(p.shape, p.w, p.h, 0, x.index, x.kind, 0, 0)])).slice(0, 4));
ok('deeper', line(pull(bar, 0, 'tip', 0, 10)) === 'top: notch(center, 84, deep 44, smooth 14)', pull(bar, 0, 'tip', 0, 10));
ok('pulled through the edge it becomes a bump', line(pull(bar, 0, 'tip', 0, -60)) === 'top: bump(center, 84, high 26, smooth 14)', pull(bar, 0, 'tip', 0, -60));
ok('and back', line(pull('corners: round 18\ntop: bump(center, 84, high 26, smooth 14)', 0, 'tip', 0, 60)) === 'top: notch(center, 84, deep 34, smooth 14)');
ok('wider on both sides of its middle', line(pull(bar, 0, 'end', 10, 0)) === 'top: notch(center, 104, deep 34, smooth 14)' && line(pull(bar, 0, 'start', -10, 0)) === 'top: notch(center, 104, deep 34, smooth 14)');
ok('at the start only its other side moves', line(pull('corners: round 14\ntop: tab(start, 108, high 34, round 10, foot 12)', 0, 'end', 10, 0, 0, 300, 150)) === 'top: tab(start, 118, high 34, round 10, foot 12)', pull('corners: round 14\ntop: tab(start, 108, high 34, round 10, foot 12)', 0, 'end', 10, 0, 0, 300, 150));
ok('sideways it goes somewhere else, in percent', line(pull(bar, 0, 'tip', 36, 0)) === 'top: notch(60%, 84, deep 34, smooth 14)', pull(bar, 0, 'tip', 36, 0));
ok('a place in pixels stays in pixels, also from the end', line(pull('corners: round 8\ntop: bite(120, 20)', 0, 'tip', 15, 0)) === 'top: bite(135, 20)' && line(pull('corners: round 8\ntop: bite(end-60, 20)', 0, 'tip', 15, 0)) === 'top: bite(end-45, 20)', pull('corners: round 8\ntop: bite(end-60, 20)', 0, 'tip', 15, 0));
ok('near the middle it snaps to it', line(pull('corners: round 8\ntop: bite(48%, 20)', 0, 'tip', 5, 0, 6)) === 'top: bite(center, 20)');
ok('at the end of the edge it stays there', line(pull(bar, 0, 'tip', 100, 0, 6)) === 'top: notch(end, 84, deep 34, smooth 14)', pull(bar, 0, 'tip', 100, 0, 6));
ok('a bite stays half a circle when it is made wider', line(pull('corners: round 8\ntop: bite(center, 40)', 0, 'end', 5, 0)) === 'top: bite(center, 50)', pull('corners: round 8\ntop: bite(center, 40)', 0, 'end', 5, 0));
ok('on the bottom edge deeper is up', line(pull('corners: round 8\nbottom: notch(center, 60, deep 20, smooth 10)', 0, 'tip', 0, -8)) === 'bottom: notch(center, 60, deep 28, smooth 10)');
ok('on the sides it slides up and down', line(pull('corners: round 12\nright: tab(50, 56, high 24, round 8, foot 10)', 0, 'tip', 6, 16, 0, 240, 160)) === 'right: tab(66, 56, high 30, round 8, foot 10)', pull('corners: round 12\nright: tab(50, 56, high 24, round 8, foot 10)', 0, 'tip', 6, 16, 0, 240, 160));
ok("a tail's tip leans, its foot stays", line(pull('corners: round 10\nbottom: tail(center, 24, deep 12)', 0, 'tip', -9, 4)) === 'bottom: tail(center, 24, deep 16, lean -9)', pull('corners: round 10\nbottom: tail(center, 24, deep 12)', 0, 'tip', -9, 4));
ok('its foot moves all of it', line(pull('corners: round 10\nbottom: tail(center, 24, deep 12, lean -9)', 0, 'place', 36, 0)) === 'bottom: tail(60%, 24, deep 12, lean -9)');
ok('a point can go off the middle, and in', line(pull('corners: sharp\nright: point(22)', 0, 'tip', 0, 16)) === 'right: point(at 75%, 22)' && line(pull('corners: sharp\nright: point(22)', 0, 'tip', -40, 0)) === 'right: point(18, in)', [pull('corners: sharp\nright: point(22)', 0, 'tip', 0, 16), pull('corners: sharp\nright: point(22)', 0, 'tip', -40, 0)]);
ok('a slant gets steeper', line(pull('corners: sharp\nbottom: slant(34)', 0, 'tip', 0, -10, 0, 360, 120)) === 'bottom: slant(44)' && line(pull('corners: sharp\nbottom: slant(-34)', 0, 'tip', 0, -10, 0, 360, 120)) === 'bottom: slant(-44)');
ok('waves get deeper', line(pull('corners: sharp\nbottom: wave(60, deep 16)', 0, 'tip', 30, -8, 0, 360, 80)) === 'bottom: wave(60, deep 24)');
ok('the second of two on an edge is the one that moves', /top: notch\(30%.*\n.*notch\(70%, 60, deep 30/.test(pull('corners: round 18\ntop: notch(30%, 60, deep 24, smooth 12)\ntop: notch(70%, 60, deep 24, smooth 12)', 1, 'tip', 0, 6)));
ok('one of a pair moves alone', pull('corners: round 14\nsides: bite(center, 28)', 1, 'end', 0, 6, 0, 300, 120) === 'corners: round 14\nleft: bite(center, 28)\nright: bite(center, 40)', pull('corners: round 14\nsides: bite(center, 28)', 1, 'end', 0, 6, 0, 300, 120));
ok('a handle that is not there changes nothing', pull(bar, 7, 'tip', 5, 5) === bar);

// ---------- adding ----------
let wrong = [];
for (const kind of FEATURE_KINDS) for (const edge of EDGES) for (const [w, h] of [[360, 64], [120, 120], [40, 40], [24, 200]]) {
  const t = addFeature('corners: round 6', newFeature(kind, edge, w, h));
  const s = parseShape(t), o = shapeOutline(s, w, h);
  if (s.problems.length || o.problems.length || s.features.length !== 1 || formatShape(s) !== t || /NaN/.test(o.d)) wrong.push([kind, edge, w, h, t, s.problems, o.problems]);
}
ok('every feature fits every edge of small and large boxes when it is added', !wrong.length, wrong.slice(0, 3));
ok('on a big box it has its usual size', newFeature('notch', 'top', 360, 80).width.px === 84 && newFeature('notch', 'top', 360, 80).deep === 34);
ok('one for the whole edge replaces what was on it, and only there', addFeature(bar + '\nbottom: bite(center, 20)', newFeature('zigzag', 'top', W, H)).includes('bottom: bite') && !addFeature(bar, newFeature('zigzag', 'top', W, H)).includes('notch') && !addFeature('top: wave(60)', newFeature('bite', 'top', W, H)).includes('wave'));
ok('a second one goes beside the first', parseShape(addFeature(bar, newFeature('bite', 'top', W, H))).features[1].at.pct === 25);
ok('dropped where it was let go', same(nearestEdge(90, 3, W, H), { edge: 'top', at: { pct: 25 } }) && same(nearestEdge(358, 30, W, H), { edge: 'right', at: 'center' }) && nearestEdge(180, 200, W, H).edge === 'bottom' && nearestEdge(-50, 32, W, H).edge === 'left');
ok('a field changes one thing', editShape(bar, s => (s.features[0].smooth = 20)) === bar.replace('smooth 14', 'smooth 20'));
done();
