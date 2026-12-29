// Pictures of the Roblox export, drawn by Skia itself: the art sits where the layer is, with room around it for its
// shadow and outline, and an icon-like shape fills its file. No browser (Skia runs in node). Usage: node roblox-draw.mjs
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const { loadKit, recordPicture, buildPlan, layoutTree, TreeBuilder, defaultTheme } = await load('skia/kit.ts', 'skia/painter.ts', 'roblox/plan.ts', 'layout/layout.ts', 'model/resolve.ts');
const { ok, done } = checker();
const ck = await loadKit();
const measure = () => ({ w: 10, h: 10 });

function draw(layer, k = 1) {
  const doc = { version: '2.25', children: [{ id: 'root', type: 'frame', layout: 'none', x: 700, y: 300, width: 400, height: 300, children: [layer, { id: 'other', type: 'rectangle', x: 0, y: 0, width: 400, height: 300, fill: '#0000ff' }] }] };
  const plan = buildPlan({ layout: layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], measure, { doc }), doc, measure });
  const p = plan.pictures[0];
  const pic = recordPicture({ ck, doc, resolveUrl: u => u }, layoutTree(p.node, measure, { doc }));
  const W = Math.round(p.w * k), H = Math.round(p.h * k);
  const s = ck.MakeSurface(W, H), c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.scale(k, k);
  c.drawPicture(pic);
  s.flush();
  const px = s.makeImageSnapshot().readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  const at = (x, y) => [...px.slice((Math.round(y * k) * W + Math.round(x * k)) * 4, (Math.round(y * k) * W + Math.round(x * k)) * 4 + 4)];
  return { p, at, pad: (p.w - layer.width) / 2 };
}
const square = 'M0 0L60 0L60 40L0 40L0 0Z';
const red = c => c[0] > 240 && c[1] < 20 && c[2] < 20 && c[3] > 250;

let d = draw({ id: 'a', type: 'path', geometry: square, x: 50, y: 90, width: 60, height: 40, fill: '#ff0000' });
ok('a plain shape fills its picture, from corner to corner', d.pad === 0 && red(d.at(1, 1)) && red(d.at(58, 38)), [d.pad, d.at(1, 1)]);
d = draw({ id: 'a', type: 'path', geometry: square, x: 50, y: 90, width: 60, height: 40, rotation: 30, opacity: 0.4, fill: '#ff0000' });
ok('turning and opacity are the object\'s, not the picture\'s', red(d.at(1, 1)) && red(d.at(58, 38)), d.at(1, 1));
d = draw({ id: 'a', type: 'path', geometry: square, x: 50, y: 90, width: 60, height: 40, fill: '#ff0000', effect: { type: 'shadow', shadowType: 'outer', color: '#000000', offset: { x: 0, y: 10 }, blur: 8 } });
const { pad } = d;
ok('a shadow gets room on all sides, and the shape stays in the middle', pad >= 18 && red(d.at(pad + 1, pad + 1)) && red(d.at(pad + 58, pad + 38)) && !red(d.at(pad - 2, pad + 5)), pad);
ok('nothing of the shadow is cut off', d.at(pad + 30, pad + 46)[3] > 100 && [d.at(pad + 30, d.p.h - 1), d.at(0, pad + 20), d.at(d.p.w - 1, pad + 20)].every(c => c[3] < 6), [d.at(pad + 30, pad + 46), d.at(pad + 30, d.p.h - 1)]);
d = draw({ id: 'g', type: 'group', x: 30, y: 30, width: 0, children: [{ id: 'p1', type: 'path', geometry: square, x: 20, y: 10, width: 60, height: 40, fill: '#ff0000' }, { id: 'p2', type: 'path', geometry: square, x: 90, y: 10, width: 60, height: 40, fill: '#ff0000' }] });
ok('a group that starts away from its corner is drawn whole', d.p.w === 130 && red(d.at(1, 1)) && red(d.at(128, 38)) && d.at(65, 20)[3] === 0, [d.p.w, d.at(1, 1), d.at(128, 38)]);
done();
