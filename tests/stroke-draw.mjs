// Dashed outlines and the outlines of text, drawn by Skia itself, and as they come out of the HTML export and the
// Roblox export. No browser (Skia runs in node). Usage: node stroke-draw.mjs [picture.png]
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
globalThis.fetch = async file => new Response(fs.readFileSync(file));
const { loadKit, loadBundledFonts, recordPicture, skiaMeasureText, layoutTree, TreeBuilder, defaultTheme, dashOf, dashedBox, buildPlan, planSheet, useStore, setSkiaGeometry, nodeToHtml, svgToNodes } = await load(
  'skia/kit.ts', 'skia/fonts.ts', 'skia/painter.ts', 'layout/layout.ts', 'model/resolve.ts', 'roblox/plan.ts', 'roblox/sheet.ts',
  "export { dashOf } from './render/paint.ts';", "export { dashedBox } from './render/geometry.ts';", "export { useStore } from './editor/store.ts';", "export { setSkiaGeometry } from './editor/measure.ts';",
  "export { nodeToHtml } from './export/html.ts';", "export { svgToNodes } from './model/svgImport.ts';",
);
const { ok, same, done } = checker();
const ck = await loadKit();
await loadBundledFonts(ck);

function paint(layers, W = 300, H = 200, k = 1) {
  const doc = { version: '2.25', children: [{ id: 'root', type: 'frame', layout: 'none', x: 0, y: 0, width: W, height: H, children: layers }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  const root = layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], skiaMeasureText(ctx), { doc });
  const s = ck.MakeSurface(W * k, H * k), c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.scale(k, k);
  c.drawPicture(recordPicture(ctx, root));
  s.flush();
  const img = s.makeImageSnapshot();
  const px = img.readPixels(0, 0, { width: W * k, height: H * k, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  const at = (x, y) => [...px.slice((Math.round(y * k) * W * k + Math.round(x * k)) * 4, (Math.round(y * k) * W * k + Math.round(x * k)) * 4 + 4)];
  /** How many of the pixels pass, and where the first and last of them are. */
  const count = test => {
    let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < H * k; y++) for (let x = 0; x < W * k; x++) if (test([...px.slice((y * W * k + x) * 4, (y * W * k + x) * 4 + 4)])) n++, (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y));
    return { n, x0, y0, x1, y1 };
  };
  return { at, count, png: () => img.encodeToBytes(), child: root.children[0] };
}
const blue = c => c[3] > 200 && c[2] > 200 && c[0] < 60, red = c => c[3] > 200 && c[0] > 200 && c[2] < 60, clear = c => c[3] < 8;
/** Runs of painted and empty pixels along a line. */
const runs = (at, x0, x1, y, painted = c => c[3] > 128) => {
  const out = [];
  for (let x = x0; x < x1; x++) {
    const on = painted(at(x, y));
    if (out.length && out[out.length - 1][0] === on) out[out.length - 1][1]++;
    else out.push([on, 1]);
  }
  return out;
};

// ---------- the pattern ----------
ok('a pattern is read', same(dashOf([6, 4]), [6, 4]) && same(dashOf([6]), [6, 6]) && same(dashOf('6, 4'), [6, 4]) && same(dashOf([1, 2, 3]), [1, 2, 3, 1, 2, 3]) && same(dashOf([0, 8]), [0, 8]));
ok('and what is none is a solid line', [undefined, null, [], [0, 0], [6, 0], [-1, 4], ['x', 4], 'none', {}, ''].every(v => dashOf(v) === undefined));

// ---------- boxes ----------
const box = { id: 'a', type: 'rectangle', x: 50, y: 50, width: 200, height: 100, stroke: '#0000ff', strokeWidth: 4 };
let p = paint([{ ...box, strokeDash: [20, 10] }]);
let r = runs(p.at, 51, 200, 52, blue);
ok('a box has dashes and gaps of the lengths asked for', r[0][0] && Math.abs(r[0][1] - 20) <= 2 && r.slice(1, -1).every(([on, n]) => Math.abs(n - (on ? 20 : 10)) <= 1), r);
ok('inside the box', clear(p.at(60, 48)) && clear(p.at(60, 56)) && p.count(blue).x0 === 50 && p.count(blue).x1 === 249);
p = paint([{ ...box, strokeDash: [20, 10], strokeAlignment: 'outer' }]);
ok('or outside it', p.count(blue).x0 === 46 && p.count(blue).y0 === 46 && clear(p.at(60, 52)), p.count(blue));
p = paint([{ ...box, strokeDash: [20, 10], strokeAlignment: 'center' }]);
ok('or on its edge', p.count(blue).x0 === 48 && p.count(blue).x1 === 251, p.count(blue));
p = paint([{ ...box, strokeDash: [6, 0] }]);
ok('without gaps it is a solid line', runs(p.at, 50, 250, 52, blue).length === 1);
p = paint([{ ...box, cornerRadius: 50, strokeDash: [20, 10] }]);
ok('dashes go round the corners', clear(p.at(52, 52)) && clear(p.at(54, 60)) && p.count(blue).n > 4 * 260 && p.count(blue).n < 4 * 400, p.count(blue));
ok('corners larger than the box shrink together, as the solid ones do', dashedBox(200, 100, [999, 999, 999, 999], 4, 'inner')[0].d.startsWith('M50 2') && dashedBox(200, 100, [999, 999, 999, 999], 4, 'inner')[0].d.includes('A48 48'), dashedBox(200, 100, [999, 999, 999, 999], 4, 'inner')[0].d);
p = paint([{ ...box, strokeWidth: { top: 0, right: 0, bottom: 4, left: 0 }, strokeDash: [10, 10] }]);
ok('one side alone is a dashed line', clear(p.at(55, 52)) && blue(p.at(55, 148)) && clear(p.at(65, 148)) && clear(p.at(52, 100)));
p = paint([{ ...box, strokeWidth: { top: 4, right: 4, bottom: 4, left: 4 }, strokeDash: [20, 10] }]);
ok('four equal sides are one line round the box', p.count(blue).n === paint([{ ...box, strokeDash: [20, 10] }]).count(blue).n);
p = paint([{ ...box, strokeWidth: 8, strokeDash: [0, 20], strokeLinecap: 'round' }]);
r = runs(p.at, 60, 240, 54, blue);
ok('dots are whole and round', r.length > 14 && r.slice(1, -1).every(([on, n]) => Math.abs(n - (on ? 8 : 12)) <= 1) && blue(p.at(74, 51)) && clear(p.at(70, 50)) && clear(p.at(77, 50)), r);
p = paint([{ ...box, stroke: { type: 'gradient', gradientType: 'linear', rotation: 270, colors: [{ color: '#ff0000', position: 0 }, { color: '#0000ff', position: 1 }] }, strokeDash: [20, 10] }]);
ok('a gradient runs across the dashes', p.at(60, 52)[0] > 200 && p.at(241, 52)[2] > 200 && runs(p.at, 51, 200, 52).length > 8, [p.at(60, 52), p.at(241, 52)]);

// ---------- shapes ----------
p = paint([{ id: 'a', type: 'line', x: 20, y: 50, width: 200, height: 0, stroke: '#0000ff', strokeWidth: 4, strokeDash: [20, 10] }]);
ok('a line', runs(p.at, 20, 220, 50, blue).length === 13, runs(p.at, 20, 220, 50, blue));
p = paint([{ id: 'a', type: 'path', geometry: 'M0 0L200 0', x: 20, y: 50, width: 200, height: 0, stroke: '#0000ff', strokeWidth: 4, strokeDash: [20, 10] }]);
ok('a path', runs(p.at, 20, 220, 50, blue).length === 13);
p = paint([{ ...box, type: 'ellipse', width: 100, strokeDash: [10, 10] }]);
const whole = paint([{ ...box, type: 'ellipse', width: 100 }]).count(blue).n;
ok('a circle: half of it is left', Math.abs(p.count(blue).n / whole - 0.5) < 0.06, p.count(blue).n / whole);
p = paint([{ ...box, type: 'frame', shape: 'corners: cut 30', strokeDash: [20, 10], children: [] }]);
ok('a box with a shape', runs(p.at, 82, 218, 52, blue).length > 6 && clear(p.at(52, 52)));

// ---------- text ----------
const text = { id: 't', type: 'text', x: 20, y: 20, content: 'HIOT', fontFamily: 'Inter', fontSize: 80, fontWeight: '700', fill: '#ff0000' };
const bare = paint([text]).count(red), line = { stroke: '#0000ff', strokeWidth: 6 };
p = paint([{ ...text, ...line }]);
let letters = p.count(red), outline = p.count(blue);
ok('an outline goes around the letters, six pixels wide', bare.x0 - outline.x0 >= 5 && bare.x0 - outline.x0 <= 7 && bare.y0 - outline.y0 >= 5 && outline.y1 - bare.y1 >= 5, { bare, outline });
ok('and the letters stay as they were', Math.abs(letters.n - bare.n) / bare.n < 0.03, [letters.n, bare.n]);
ok('without making the text larger', p.child.w === paint([text]).child.w && p.child.h === paint([text]).child.h);
// See-through pixels belong at the outline's outer edge only: none has a letter next to it.
const seam = (() => {
  let n = 0;
  for (let y = 1; y < 199; y++) for (let x = 1; x < 299; x++) if (p.at(x, y)[3] < 245 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => red(p.at(x + i, y + j)))) n++;
  return n;
})();
ok('nothing shows through between a letter and its outline', seam === 0, seam);
p = paint([{ ...text, ...line, strokeAlignment: 'center' }]);
ok('on the edge: half of it lies on the letters', p.count(red).n < letters.n * 0.8 && bare.x0 - p.count(blue).x0 >= 2 && bare.x0 - p.count(blue).x0 <= 4, [p.count(red).n, p.count(blue).x0]);
p = paint([{ ...text, ...line, strokeWidth: 3, strokeAlignment: 'inner' }]);
ok('inside: nothing sticks out', p.count(blue).n > 500 && p.count(c => c[3] > 8).x0 >= bare.x0 - 1 && p.count(red).n < bare.n, [p.count(blue), bare]);
p = paint([{ ...text, ...line, fill: '#ff000000' }]);
ok('letters one can see through are holes, not filled with the outline', p.count(blue).n > 1000 && Math.abs(p.count(blue).n - outline.n) / outline.n < 0.05 && p.count(red).n === 0, [p.count(blue).n, outline.n]);
p = paint([{ ...text, ...line, letterSpacing: -14, stroke: '#0000ff80' }]);
ok('a see-through outline is even where the letters meet', p.count(c => c[2] > 200 && c[0] < 40 && c[3] > 140 && c[3] < 250).n < 40, p.count(c => c[2] > 200 && c[0] < 40 && c[3] > 140 && c[3] < 250));
const grad = { type: 'gradient', gradientType: 'linear', rotation: 270, colors: [{ color: '#ff0000', position: 0 }, { color: '#00ff00', position: 1 }] };
p = paint([{ ...text, ...line, fill: grad }]);
ok('letters filled with a gradient keep it', p.count(blue).n > 1000 && p.count(c => c[0] > 200 && c[1] < 60).n > 300 && p.count(c => c[1] > 200 && c[0] < 60).n > 300);
p = paint([{ ...text, ...line, stroke: grad, fill: '#0000ff' }]);
ok('an outline can be a gradient', p.count(c => c[0] > 200 && c[1] < 60 && c[2] < 60).n > 200 && p.count(c => c[1] > 200 && c[0] < 60 && c[2] < 60).n > 200);
const shade = { type: 'shadow', shadowType: 'outer', color: '#00ff00', offset: { x: 0, y: 30 }, blur: 0 };
const green = c => c[3] > 200 && c[1] > 200 && c[0] < 60 && c[2] < 60;
p = paint([{ ...text, ...line, effect: shade }]);
ok('the shadow is one of letters and outline together, under both', Math.abs(p.count(green).y1 - outline.y1 - 30) <= 1 && Math.abs(p.count(green).x0 - outline.x0) <= 1 && Math.abs(p.count(red).n - letters.n) < 10 && Math.abs(p.count(blue).n - outline.n) < 10, [p.count(green), outline]);
p = paint([{ ...text, ...line, underline: true }]);
ok('underlined text still has its line', p.count(red).n > letters.n + 200);
p = paint([{ ...text, ...line, textGrowth: 'fixed-width-height', width: 260, height: 160, textAlign: 'center', textAlignVertical: 'bottom' }]);
const mid = p.count(red);
ok('letters and outline sit together in a box of its own size', Math.abs((mid.x0 + mid.x1) / 2 - 150) < 3 && Math.abs(mid.x0 - p.count(blue).x0 - 6) <= 1 && Math.abs(p.count(blue).y1 - mid.y1 - 6) <= 1, [mid, p.count(blue)]);
p = paint([{ ...text, ...line, strokeWidth: 0 }]);
ok('a width of 0 is no outline', p.count(blue).n === 0 && p.count(red).n === bare.n);

// ---------- the HTML export ----------
const dom = new JSDOM('<!doctype html><body></body>');
globalThis.DOMParser = dom.window.DOMParser;
const html = layer => {
  const doc = { version: '2.25', children: [{ id: 'h', type: 'frame', layout: 'none', x: 0, y: 0, width: 300, height: 200, children: [layer] }] };
  useStore.setState({ doc, status: 'ready', view: { x: 0, y: 0, zoom: 1 }, selection: [], editingKey: null });
  const ctx = { ck, doc, resolveUrl: u => u };
  setSkiaGeometry(useStore.getState().tree?.roots ?? new TreeBuilder().build(doc, defaultTheme(doc)), k => (k === 'h' ? layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], skiaMeasureText(ctx), { doc }) : null));
  return nodeToHtml('h');
};
let h = html({ ...box, strokeDash: [20, 10], cornerRadius: 8 });
ok('HTML: a dashed box is an SVG line with the same dashes', /stroke-dasharray="20 10"/.test(h) && h.includes(dashedBox(200, 100, [8, 8, 8, 8], 4, 'inner')[0].d) && !/outline:/.test(h), h.slice(-600));
h = html({ ...box });
ok('HTML: a solid one is still an outline', /outline:4px solid/.test(h.replace(/: /g, ':')) && !/<svg/.test(h), h.slice(-300));
h = html({ ...text, ...line });
ok('HTML: text has a stroke behind its letters', /-webkit-text-stroke: ?12px/.test(h) && /paint-order: ?stroke fill/.test(h), h.slice(-500));
h = html({ ...text, ...line, fill: grad });
ok('HTML: under gradient letters it is a copy that is not read out', (h.match(/HIOT/g) ?? []).length === 2 && /aria-hidden="true"/.test(h) && h.indexOf('-webkit-text-stroke') < h.indexOf('background-clip'), h.slice(-900));

// ---------- SVG in ----------
{
  // It reads colours with a canvas, which this page does not have; the ones here are already written out.
  globalThis.document.createElement = () => ({ getContext: () => ({ fillStyle: '' }) });
  const icon = svgToNodes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="#00ff00" stroke-width="2" stroke-linecap="round"><path d="m9 18 6-6-6-6"/><path d="M1 1h4" stroke="#ff0000"/></svg>').node.children;
  ok('an icon whose line is set on the outer svg keeps it', icon.length === 2 && icon[0].stroke === '#00FF00' && icon[0].strokeWidth === 4 && icon[0].strokeLinecap === 'round' && !icon[0].fill && icon[1].stroke === '#FF0000', icon);
  const made = svgToNodes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20" width="200" height="40"><g stroke-dasharray="6 3"><path d="M0 10L100 10" stroke="#000000" stroke-width="2"/></g><path d="M0 15L100 15" stroke="#000000"/></svg>');
  const flat = n => [n, ...(n.children ?? []).flatMap(flat)];
  const paths = flat(made.node).filter(n => n.type === 'path');
  ok('SVG: dashes come in with the size of the drawing', paths.length === 2 && same(paths[0].strokeDash, [12, 6]) && paths[0].strokeWidth === 4 && !paths[1].strokeDash, paths);
}

// ---------- Roblox ----------
const plan = (layer, settings) => {
  const doc = { version: '2.25', children: [{ id: 'root', type: 'frame', name: 'Root', layout: 'none', x: 0, y: 0, width: 300, height: 200, fill: '#222222', children: [layer] }] };
  const measure = skiaMeasureText({ ck, doc, resolveUrl: u => u });
  return buildPlan({ layout: layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], measure, { doc }), doc, measure, settings });
};
const strokeOf = q => q.root.children[0].children.find(c => c.class === 'UIStroke');
const small = { ...text, fontSize: 40 };
let q = plan({ ...small, ...line, strokeWidth: 3 });
ok('Roblox: the outline of text is a UIStroke on the letters', same(strokeOf(q)?.props, { Color: ['color', '0000ff'], Thickness: 3, Transparency: 0, ApplyStrokeMode: 'Contextual' }) && q.root.children[0].class === 'TextLabel' && !q.notes.length, [strokeOf(q), q.notes]);
ok('Roblox: and the sheet says so', /UIStroke: Color #0000ff \| Thickness 3 \| Transparency 0 \| ApplyStrokeMode Contextual/.test(planSheet(q)), planSheet(q).split('\n').filter(l => /UIStroke/.test(l)));
q = plan({ ...small, ...line, strokeAlignment: 'center' });
ok('Roblox: one on the edge is half as wide around them, and that is said', strokeOf(q).props.Thickness === 3 && q.notes.length === 1, q.notes);
q = plan({ ...small, ...line, strokeAlignment: 'inner' });
ok('Roblox: one inside them is left out, and that is said', !strokeOf(q) && q.notes.length === 1, q.notes);
q = plan({ ...small, ...line, stroke: grad });
ok('Roblox: a gradient goes on the outline', strokeOf(q).children[0]?.class === 'UIGradient');
q = plan({ ...small, ...line, strokeWidth: 3 }, { resize: 'scale' });
ok('Roblox: as a fraction it is one of the text size', strokeOf(q).props.StrokeSizingMode === 'ScaledSize' && Math.abs(strokeOf(q).props.Thickness - 3 / 48) < 0.005, strokeOf(q).props);
q = plan({ ...box, fill: '#333333', strokeDash: [20, 10] });
ok('Roblox: a dashed box is a picture with its background', q.pictures.length === 1 && q.pictures[0].why === 'a dashed outline' && q.root.children[0].class === 'ImageLabel' && !strokeOf(q), [q.pictures.map(x => x.why), q.root.children[0].class]);
q = plan({ ...box, fill: '#333333', strokeDash: [20, 10], roblox: { as: 'frame' } });
ok('Roblox: set to Frame it gets a solid outline, and that is said', !q.pictures.length && strokeOf(q)?.props.Thickness === 4 && q.notes.length === 1, q.notes);
q = plan({ id: 'a', type: 'line', x: 20, y: 50, width: 200, height: 0, stroke: '#0000ff', strokeWidth: 4, strokeDash: [20, 10] });
ok('Roblox: a dashed line is a picture, a solid one a thin box', q.pictures.length === 1 && !plan({ id: 'a', type: 'line', x: 20, y: 50, width: 200, height: 0, stroke: '#0000ff', strokeWidth: 4 }).pictures.length);

if (process.argv[2]) {
  const white = { fill: '#ffffff', fontSize: 34, x: 24, stroke: '#1a1a1a' };
  const sheet = paint([
    { id: 'bg', type: 'rectangle', x: 0, y: 0, width: 560, height: 420, fill: '#6f8f7a' },
    { ...text, ...white, id: 't1', y: 14, content: 'Around, 4 wide', strokeWidth: 4 },
    { ...text, ...white, id: 't2', y: 64, content: 'On the edge, 2', strokeWidth: 2, strokeAlignment: 'center' },
    { ...text, ...white, id: 't3', y: 114, content: 'Inside, 1.5', strokeWidth: 1.5, strokeAlignment: 'inner', stroke: '#c0392b' },
    { ...text, ...white, id: 't4', y: 164, content: 'Hollow', strokeWidth: 2, fill: '#ffffff00', stroke: '#ffffff' },
    { ...text, ...white, id: 't5', y: 214, content: 'WAVE miter MAW', strokeWidth: 4, strokeLinejoin: 'miter' },
    { ...text, ...white, id: 't6', y: 264, content: 'Shadow of both', strokeWidth: 3, effect: { type: 'shadow', shadowType: 'outer', color: '#00000090', offset: { x: 0, y: 5 }, blur: 4 } },
    { ...text, ...white, id: 't7', y: 314, content: 'Gradient', strokeWidth: 4, fill: { ...grad, rotation: 180, colors: [{ color: '#fff3b0', position: 0 }, { color: '#ff9f1c', position: 1 }] }, stroke: '#5a2a00' },
    { ...text, ...white, id: 't8', y: 364, content: 'Stitched', strokeWidth: 2, strokeDash: [5, 4], stroke: '#ffe08a', fill: '#7a3b2e' },
    { ...box, id: 'b1', x: 340, y: 20, width: 190, height: 50, stroke: '#ffffff', strokeWidth: 2, strokeDash: [6, 4], cornerRadius: 12 },
    { ...box, id: 'b2', x: 340, y: 90, width: 190, height: 50, stroke: '#ffffff', strokeWidth: 4, strokeDash: [0, 9], strokeLinecap: 'round', cornerRadius: 25 },
    { ...box, id: 'b3', x: 340, y: 160, width: 190, height: 50, stroke: '#ffffff', strokeWidth: { top: 0, right: 0, bottom: 2, left: 0 }, strokeDash: [6, 4] },
    { ...box, id: 'b4', type: 'ellipse', x: 340, y: 230, width: 80, height: 80, stroke: '#ffffff', strokeWidth: 3, strokeDash: [14, 4, 2, 4] },
    { ...box, id: 'b5', type: 'frame', shape: 'corners: cut 16', x: 440, y: 230, width: 90, height: 80, stroke: '#ffffff', strokeWidth: 2, strokeDash: [8, 5], children: [] },
    { id: 'b6', type: 'path', geometry: 'M0 40C40 0 60 0 95 20S150 40 190 0', x: 340, y: 340, width: 190, height: 40, stroke: '#ffffff', strokeWidth: 3, strokeDash: [10, 6], strokeLinecap: 'round' },
  ], 560, 420, 2);
  fs.writeFileSync(process.argv[2], sheet.png());
}
done();
