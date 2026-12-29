// SVG Playground's ways in and out of a design (src/editor/playground.ts), and shapes in the exported HTML. No browser.
// Usage: node playground-unit.mjs
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
globalThis.DOMRect = class { constructor(x, y, width, height) { Object.assign(this, { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height }); } };
const { useStore, setSkiaGeometry, currentTree, openPlayground, currentDraft, keepDraft, applyDraft, savedShapes, saveShape, forgetShape, shapesInDesign, canBecomePath, shapeToPath, canHaveShape, indexDoc, nodeToHtml, nodeOverhang, pathBox } = await load(
  'editor/store.ts',
  'editor/tree.ts',
  'editor/playground.ts',
  'model/doc.ts',
  'render/geometry.ts',
  "export { setSkiaGeometry } from './editor/measure.ts';",
  "export { nodeToHtml, nodeOverhang } from './export/html.ts';",
);
const { ok, same, done } = checker();
const s = () => useStore.getState();
const node = id => indexDoc(s().doc).byId.get(id);
// Sizes as the document says them; one that fills its parent is 300 wide.
const sizeOf = k => { const p = currentTree()?.byKey.get(k)?.props; return p ? { w: typeof p.width === 'number' ? p.width : 300, h: typeof p.height === 'number' ? p.height : 50 } : null; };
setSkiaGeometry({ drawn: () => true, rootOf: k => k, size: sizeOf, worldRect: () => null, chainAt: () => null });
const bubble = 'corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)', notch = 'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)';
const open = children => s().openDoc({ version: '2.25', children }, { name: 't.spen', path: null });
const box = (id, more = {}) => ({ type: 'frame', id, name: id, layout: 'none', x: 10, y: 20, width: 240, height: 80, fill: '#ff0000', children: [], ...more });

open([box('a', { shape: bubble }), box('b', { cornerRadius: 12 }), box('row', { layout: 'horizontal', children: [box('fill', { width: 'fill_container', shape: notch })] }), { type: 'text', id: 't', content: 'x' }]);

// ---------- in ----------
openPlayground();
ok('it opens on a shape to start with', s().modal === 'playground' && currentDraft().target === null && currentDraft().shape.includes('notch'));
openPlayground('a');
ok('on a layer: its shape and its size', same([currentDraft().target, currentDraft().shape, currentDraft().w, currentDraft().h], ['a', bubble, 240, 80]));
openPlayground('b');
ok('on a plain box: nothing yet, but its corner radius counts', currentDraft().shape === '' && currentDraft().radius === 12);
openPlayground();
ok('by itself again: not the layer that was open last', currentDraft().target === null && currentDraft().shape.includes('notch'));
useStore.setState({ tool: 'pen' });
openPlayground();
ok('a tool that is half done does not go on behind it', s().tool === 'select');
ok('only frames and rectangles have a shape', canHaveShape({ type: 'frame' }) && canHaveShape({ type: 'rectangle' }) && !canHaveShape({ type: 'text' }) && !canHaveShape(null));

// ---------- out ----------
openPlayground('a');
applyDraft({ ...currentDraft(), shape: notch });
ok('the layer takes the new shape and keeps the rest', node('a').shape === notch && node('a').width === 240 && node('a').fill === '#ff0000' && s().modal === null && same(s().selection, ['a']), node('a'));
s().undo();
ok('one step back', node('a').shape === bubble);
openPlayground('a');
applyDraft({ ...currentDraft(), w: 300 });
ok('its size only when it was changed there', node('a').width === 300 && node('a').height === 80);
openPlayground('fill');
applyDraft({ ...currentDraft(), w: 500, shape: bubble });
ok('a layer that fills its parent goes on filling it', node('fill').width === 'fill_container' && node('fill').shape === bubble);
openPlayground('b');
applyDraft({ ...currentDraft(), shape: '  ' });
ok('no recipe is no shape', !('shape' in node('b')));
s().select([]);
let before = s().doc.children.length;
keepDraft({ name: 'Bubble', w: 200, h: 60, shape: bubble, target: null });
openPlayground();
applyDraft(currentDraft());
let made = node(s().selection[0]);
ok('a new shape is a frame of its own, picked', s().doc.children.length === before + 1 && made.type === 'frame' && made.name === 'Bubble' && made.shape === bubble && made.width === 200 && made.layout === 'none', made);
s().select(['b']);
applyDraft({ name: 'In', w: 100, h: 40, shape: notch, target: null });
made = node(s().selection[0]);
ok('with a frame selected it goes in there, in the middle', node('b').children.length === 1 && same([made.x, made.y], [70, 20]), made);
keepDraft({ name: 'gone', w: 10, h: 10, shape: notch, target: 'nothing' });
s().select([]);
before = s().doc.children.length;
applyDraft(currentDraft());
ok('the layer was deleted meanwhile: a new one', s().doc.children.length === before + 1);

// ---------- kept shapes ----------
ok('nothing kept at first', savedShapes().length === 0);
saveShape({ name: 'Mine', w: 200, h: 60, shape: notch });
saveShape({ name: 'Other', w: 100, h: 60, shape: bubble });
ok('kept, the newest first', same(savedShapes().map(x => x.name), ['Other', 'Mine']));
saveShape({ name: 'Mine', w: 220, h: 60, shape: bubble });
ok('the same name again replaces it', savedShapes().length === 2 && savedShapes()[1].w === 220 && savedShapes()[1].shape === bubble);
forgetShape(savedShapes()[0].id);
ok('and can be removed', same(savedShapes().map(x => x.name), ['Mine']));
localStorage.setItem('pen.savedShapes', '{"no": 1');
ok('a damaged list is an empty one', savedShapes().length === 0);
const used = shapesInDesign();
ok('the shapes in this design, each once', used.length === new Set(used.map(x => x.shape)).size && used.some(x => x.shape === bubble) && used.some(x => x.shape === notch));

// ---------- into points ----------
open([box('a', { shape: bubble, cornerRadius: 9, gap: 4 }), box('kid', { shape: bubble, children: [box('in')] }), box('comp', { shape: bubble, reusable: true }), box('plain')]);
ok('only a shape with nothing in it', canBecomePath('a') && !canBecomePath('kid') && !canBecomePath('comp') && !canBecomePath('plain') && !canBecomePath('nope'));
shapeToPath('a');
let p = node('a');
ok('it is a path now, with its points open', p.type === 'path' && !('shape' in p) && !('children' in p) && !('layout' in p) && !('cornerRadius' in p) && s().pathEdit?.key === 'a' && p.fill === '#ff0000', p);
const [bx, by, bw, bh] = pathBox(p.geometry);
ok('as large as the bubble with its tail, in the same place', p.x === 10 && p.y === 20 && p.width === 240 && p.height > 94 && p.height <= 96.1 && Math.abs(p.viewBox[3] - p.height) < 0.01 && Math.abs(bx) < 0.1 && Math.abs(by) < 0.1 && Math.abs(bw - 240) < 0.1 && Math.abs(bh - p.height) < 0.3, [p.x, p.y, p.width, p.height, p.viewBox, pathBox(p.geometry)]);
s().undo();
ok('and back', node('a').shape === bubble && node('a').type === 'frame');

// ---------- the HTML of a shape ----------
let html = null;
try {
  open([box('h', { shape: notch, stroke: '#0000ff', strokeWidth: 2, clip: true, children: [box('in', { width: 20, height: 20, fill: '#00ff00' })] }), box('plain')]);
  html = nodeToHtml('h');
} catch (e) {
  html = String(e.stack);
}
ok('drawn as an SVG path behind its contents, not as a filled box', /<path d="M[^"]*" fill="rgb\(255,0,0\)"/.test(html) && !/background[^;"]*(#ff0000|rgb\(255, ?0, ?0\))/i.test(html), html.slice(0, 900));
ok('with its outline', /stroke="rgb\(0,0,255\)"/.test(html) && /stroke-width="[24]"/.test(html), html.slice(-900));
ok('what is in it is cut off by the shape', /clip-path:\s*path\(/.test(html), html.slice(0, 900));
ok('a plain box is a plain box', !/<svg/.test(nodeToHtml('plain')));
open([box('t', { shape: bubble })]);
ok('a tail reaches out of the box', nodeOverhang('t').bottom > 14 && nodeOverhang('t').top === 0 && nodeOverhang('t').left === 0, nodeOverhang('t'));
done();
