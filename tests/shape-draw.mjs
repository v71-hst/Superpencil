// Shape recipes as Skia draws them, and as the Roblox export carries them over: fill, outline, shadows, clipping and
// masks follow the shape, and what sticks out of the box is there. No browser. Usage: node shape-draw.mjs [picture.png]
import fs from 'node:fs';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const { loadKit, recordPicture, buildPlan, layoutTree, TreeBuilder, defaultTheme, SHAPE_PRESETS } = await load('skia/kit.ts', 'skia/painter.ts', 'roblox/plan.ts', 'layout/layout.ts', 'model/resolve.ts', 'model/shapePresets.ts');
const { ok, same, done } = checker();
const ck = await loadKit();
const measure = () => ({ w: 10, h: 10 });

function paint(root, doc, W, H, dx = 0, dy = 0, back) {
  const s = ck.MakeSurface(W, H), c = s.getCanvas();
  c.clear(back ? ck.parseColorString(back) : ck.TRANSPARENT);
  c.translate(dx, dy);
  c.drawPicture(recordPicture({ ck, doc, resolveUrl: u => u }, root));
  s.flush();
  const img = s.makeImageSnapshot();
  const px = img.readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  return { at: (x, y) => [...px.slice(((y + dy) * W + x + dx) * 4, ((y + dy) * W + x + dx) * 4 + 4)], png: () => img.encodeToBytes() };
}
/** A 200 x 100 layer with 40 px around it to see what sticks out. */
function draw(layer, kids) {
  const doc = { version: '2.25', children: [{ id: 'a', type: 'frame', layout: 'none', x: 0, y: 0, width: 200, height: 100, fill: '#ff0000', ...layer, children: kids ?? [] }] };
  return paint(layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], measure, { doc }), doc, 280, 180, 40, 40).at;
}
const is = (c, r, g, b) => c[3] > 250 && Math.abs(c[0] - r) < 12 && Math.abs(c[1] - g) < 12 && Math.abs(c[2] - b) < 12;
const clear = c => c[3] < 5;
const cut = 'corners: cut 30', notch = 'corners: sharp\ntop: notch(center, 60, deep 30, smooth 0)';

let at = draw({ shape: cut });
ok('the fill follows the corners', clear(at(5, 5)) && clear(at(194, 94)) && is(at(100, 50), 255, 0, 0) && is(at(20, 20), 255, 0, 0));
at = draw({ shape: notch });
ok('and the notch', clear(at(100, 10)) && is(at(100, 40), 255, 0, 0) && is(at(2, 2), 255, 0, 0));
at = draw({ shape: 'corners: sharp\nbottom: tail(center, 40, deep 30, round 0)' });
ok('a tail outside the box is filled too', is(at(100, 115), 255, 0, 0) && clear(at(60, 115)));
at = draw({ shape: 'hole: circle(50, center, 40)' });
ok('a hole is a hole', clear(at(50, 50)) && is(at(100, 50), 255, 0, 0));
at = draw({ shape: cut, stroke: '#0000ff', strokeWidth: 6 });
ok('an inner outline runs along the cut corner, inside', is(at(18, 17), 0, 0, 255) && clear(at(10, 10)) && is(at(100, 3), 0, 0, 255) && is(at(100, 12), 255, 0, 0), [at(18, 17), at(100, 3)]);
at = draw({ shape: cut, stroke: '#0000ff', strokeWidth: 6, strokeAlignment: 'outer' });
ok('an outer one outside', is(at(13, 13), 0, 0, 255) && is(at(100, -3), 0, 0, 255) && is(at(100, 2), 255, 0, 0), at(13, 13));
at = draw({ shape: cut, effect: { type: 'shadow', shadowType: 'outer', color: '#00ff00', offset: { x: 0, y: 20 }, blur: 0 } });
ok('the shadow has the same shape', is(at(100, 110), 0, 255, 0) && clear(at(5, 110)) && clear(at(5, 5)) && is(at(100, 50), 255, 0, 0));
at = draw({ shape: cut, effect: { type: 'shadow', shadowType: 'outer', color: '#00ff00', offset: { x: 0, y: 0 }, blur: 0, spread: 8 } });
ok('spread makes it larger all round, the cut corner too', is(at(100, -5), 0, 255, 0) && is(at(12, 12), 0, 255, 0) && clear(at(2, 2)), [at(12, 12), at(2, 2)]);
at = draw({ shape: cut, effect: { type: 'shadow', shadowType: 'inner', color: '#00ff00', offset: { x: 0, y: 10 }, blur: 0 } });
ok('an inner shadow follows it from inside', is(at(100, 5), 0, 255, 0) && is(at(20, 16), 0, 255, 0) && is(at(100, 50), 255, 0, 0) && clear(at(5, 5)), [at(100, 5), at(20, 16)]);
const blue = [{ id: 'k', type: 'rectangle', x: 0, y: 0, width: 200, height: 100, fill: '#0000ff' }];
ok('what is in it is not cut off by itself', is(draw({ shape: cut }, blue)(5, 5), 0, 0, 255));
at = draw({ shape: cut, clip: true }, blue);
ok('but clipped to the shape when the frame clips', clear(at(5, 5)) && is(at(100, 50), 0, 0, 255));
at = draw({ fill: '#ffffff' }, [{ id: 'm', type: 'rectangle', mask: true, x: 0, y: 0, width: 200, height: 100, shape: notch }, ...blue]);
ok('as a mask it clips what comes after it', is(at(100, 10), 255, 255, 255) && is(at(100, 50), 0, 0, 255));
const gradient = { type: 'gradient', gradientType: 'linear', rotation: 270, colors: [{ color: '#ff0000', position: 0 }, { color: '#0000ff', position: 1 }] };
at = draw({ shape: notch, fill: gradient });
ok('gradients work in it', at(4, 50)[0] > 200 && at(195, 50)[2] > 200 && clear(at(100, 10)));
at = draw({ type: 'rectangle', shape: undefined, cornerRadius: 30 });
ok('a layer without a recipe is drawn as before', clear(at(2, 2)) && is(at(40, 2), 255, 0, 0));

// ---------- Roblox ----------
const plan = (layer, more = {}) => {
  const doc = { version: '2.25', children: [{ id: 'root', type: 'frame', layout: 'none', x: 0, y: 0, width: 400, height: 300, fill: '#202020', children: [layer], ...more }] };
  const pl = buildPlan({ layout: layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], measure, { doc }), doc, measure });
  return { doc, pl, obj: pl.root.children.find(o => o.id === layer.id) };
};
const panel = (id, more, children = []) => ({ id, type: 'frame', name: id, layout: 'none', x: 20, y: 20, width: 240, height: 120, fill: '#ff0000', ...more, children });
const label = { id: 'l', type: 'rectangle', x: 40, y: 40, width: 40, height: 20, fill: '#ffffff' };
const drawn = ({ doc }, p) => paint(layoutTree(p.node, measure, { doc }), doc, Math.round(p.w), Math.round(p.h)).at;

let q = plan(panel('bar', { shape: 'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)' }, [label]));
ok('a notched bar is a picture with its contents on it', q.obj.class === 'ImageLabel' && q.obj.props.ScaleType === 'Stretch' && q.obj.children.some(c => c.id === 'l') && q.pl.pictures.length === 1 && q.pl.pictures[0].w === 240 && !q.obj.children.some(c => c.class === 'UICorner'), q.obj);
ok('and only the shape is in the picture', clear(drawn(q, q.pl.pictures[0])(120, 10)) && is(drawn(q, q.pl.pictures[0])(60, 50), 255, 0, 0));
q = plan(panel('cut', { shape: 'corners: cut 18', stroke: '#0000ff', strokeWidth: 2 }, [label]));
let pic = q.pl.pictures[0];
const k = pic.px.w / pic.w;
ok('shaped corners become a small 9-slice picture', q.obj.props.ScaleType === 'Slice' && pic.w < 80 && pic.h < 80 && Math.abs((q.obj.props.SliceScale ?? 1) * k - 1) < 0.01, [q.obj.props, pic.w]);
const [, l, t, r, b] = q.obj.props.SliceCenter;
ok('whose corners lie outside the part that stretches', l / k >= 18 && t / k >= 18 && (pic.px.w - r) / k >= 18 && (pic.px.h - b) / k >= 18 && r > l && b > t, q.obj.props.SliceCenter);
const q2 = plan({ ...panel('cut', { shape: 'corners: cut 18', stroke: '#0000ff', strokeWidth: 2 }), width: 360, height: 200 });
ok('and one upload serves another size', q2.pl.pictures[0].id === pic.id);
q = plan(panel('soft', { shape: 'corners: cut 18', effect: { type: 'shadow', shadowType: 'outer', color: '#00000080', offset: { x: 0, y: 6 }, blur: 12 } }, [label]));
let art = q.obj.children.find(c => c.id === 'soft#art');
ok('with a shadow the art is larger than the box, behind what is in it', q.obj.class === 'Frame' && q.obj.props.BackgroundTransparency === 1 && art?.props.ZIndex === 0 && art.props.Size[2] >= 36 && art.props.Size[2] === art.props.Size[4] && !!art.picture, art);
q = plan(panel('talk', { shape: 'corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)' }, [label]));
art = q.obj.children.find(c => c.id === 'talk#art');
pic = q.pl.pictures[0];
const pad = (pic.w - 240) / 2;
ok('a tail is in the picture, whole', pad >= 14 && art.props.Size[2] === pad * 2 && [22, 24, 26, 28, 30].some(x => is(drawn(q, pic)(Math.round(pad + x), Math.round(pad + 124)), 255, 0, 0)), [pad, art.props.Size]);
q = plan({ ...panel('list', { shape: 'corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)', layout: 'vertical', gap: 8, padding: 12 }, [label]) });
ok('in a list the art stays out of the list', q.obj.children.some(c => c.id === 'list#art') && !q.obj.children.some(c => c.class === 'UIListLayout') && q.obj.children.some(c => c.id === 'list#content' && c.children.some(x => x.class === 'UIListLayout')), q.obj.children.map(c => c.id));
q = plan(panel('mirror', { shape: 'corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)', flipX: true }));
pic = q.pl.pictures[0];
{
  const side = (pic.w - 240) / 2, top = (pic.h - 120) / 2, at = drawn(q, pic);
  const tail = from => [22, 24, 26, 28, 30].some(x => is(at(Math.round(side + (from === 'left' ? x : 240 - x)), Math.round(top + 124)), 255, 0, 0));
  ok('a mirrored shape is one picture, with its tail on the other side', q.pl.pictures.length === 1 && tail('right') && !tail('left'), [pic.w, pic.h]);
}
ok('no preset breaks the export', SHAPE_PRESETS.every(p => { const x = plan({ id: 'p', type: 'rectangle', x: 30, y: 60, width: p.w, height: p.h, shape: p.shape, fill: '#ffffff' }); return x.pl.pictures.length === 1 && !!x.obj; }));

// Every preset, to look at.
const out = process.argv[2];
if (out) {
  const cols = 7, cw = 200, ch = 150;
  const kids = SHAPE_PRESETS.map((p, i) => {
    const f = Math.min((cw - 60) / p.w, (ch - 60) / p.h, 1);
    return { id: p.id, type: 'group', x: (i % cols) * cw, y: Math.floor(i / cols) * ch, children: [{ id: p.id + '-s', type: 'rectangle', x: (cw - p.w * f) / 2, y: (ch - p.h * f) / 2, width: p.w * f, height: p.h * f, shape: p.shape.replace(/(?<![\w.%-])(\d+)(?![\w.%])/g, n => String(n * f)), fill: '#c9c9ce', stroke: '#3d99ff', strokeWidth: 1.5 }] };
  });
  const doc = { version: '2.25', children: [{ id: 'all', type: 'frame', layout: 'none', x: 0, y: 0, width: cols * cw, height: Math.ceil(SHAPE_PRESETS.length / cols) * ch, fill: '#17171b', children: kids }] };
  const root = layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], measure, { doc });
  fs.writeFileSync(out, paint(root, doc, root.w, root.h).png());
}
done();
