// The texture library (src/textures, render/texturePack.ts, render/textureFiles.ts): that every texture has its file, how
// each way of placing one is drawn by Skia, the HTML, SVG and Roblox exports, and the search. No browser (Skia in node).
// Usage: node texturelib.mjs [picture.png]
import fs from 'node:fs';
import path from 'node:path';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const read = [];
globalThis.fetch = async file => (read.push(String(file)), fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 }));
const m = await load(
  'render/texture.ts', 'render/texturePack.ts', 'render/textureFiles.ts', 'skia/kit.ts', 'skia/fonts.ts', 'skia/painter.ts', 'layout/layout.ts', 'model/resolve.ts', 'model/scale.ts',
  "export { buildPlan } from './roblox/plan.ts';", "export { planScript } from './roblox/luau.ts';", "export { useStore } from './editor/store.ts';", "export { nodeToHtml } from './export/html.ts';", "export { drawPicture } from './editor/robloxExport.ts';", "export { linearEndpoints } from './render/paint.ts';", "export { findTextures, GUIDE_TOPICS } from '../extension/guide.ts';", "export { imageStamp } from './skia/images.ts';",
);
const { ok, same, done } = checker();
const { PACK, CATEGORIES, GRADIENTS, searchPack, textureOf, textureFill, textureInfo } = m;
const tex = (kind, more = {}) => ({ type: 'texture', kind, ...more });
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), files = path.join(here, '..', 'src', 'textures', 'files');

// ---------- the list ----------
const names = fs.readdirSync(files).map(f => f.replace(/\.webp$/, ''));
ok('every texture has its file, and every file its texture', names.length === PACK.size && names.every(n => PACK.has(n)), names.filter(n => !PACK.has(n)));
ok('709 of them in 5 categories, each described', PACK.size === 709 && CATEGORIES.length === 5 && [...PACK.values()].every(t => t.label && t.tags && [128, 256, 512].includes(t.size) && ['tile', 'cover', 'contain', 'stretch'].includes(t.fit)), [...PACK.values()].filter(t => ![128, 256, 512].includes(t.size))[0]);
ok('no name is a built-in one, whatever its case', !m.TEXTURE_KINDS.some(k => PACK.has(k)) && new Set(names.map(n => n.toLowerCase())).size === names.length);
ok('a name that does not exist is no texture', textureOf(tex('Nothing')) === null && textureOf(tex('constructor')) === null && !!textureInfo('Sunburst20') && textureInfo('Sunburst20').amount === 0.8);
ok('search: words, more than one, none that fit', searchPack('sword').length > 0 && searchPack('sword').every(t => /sword/i.test(t.key + t.tags)) && searchPack('lightning edge')[0].key === 'LightningEdge' && searchPack('sunbursts').some(t => t.key === 'Sunburst20') && searchPack('qqqq').length === 0 && searchPack('', 'Halftones').length === 163);
ok('gradient presets: 138, sorted stops, top to bottom', GRADIENTS.length === 138 && GRADIENTS.every(g => g.colors.length >= 2 && g.colors.every((c, i) => /^#[0-9A-F]{6}$/.test(c.color) && c.position >= (g.colors[i - 1]?.position ?? 0) && c.position <= 1)) && (e => Math.abs(e.y2 - 1) < 1e-9 && Math.abs(e.x1 - 0.5) < 1e-9)(m.linearEndpoints({ rotation: GRADIENTS.find(g => g.name === 'Legendary').rotation })));
const answer = m.findTextures('gold');
ok('the AI finds textures and ready gradients', answer.includes('GoldFoil') && answer.includes('"color":"#FFF3B0"') && m.findTextures('wood').includes('Made here') && m.findTextures('qqqq').startsWith('Nothing matches') && m.GUIDE_TOPICS.textures.includes('find:') && Math.max(...['a', 'pattern', 'halftone'].map(q => m.findTextures(q).length)) < 6000, answer.slice(0, 300));

// ---------- read when needed ----------
const ck = await m.loadKit();
await m.loadBundledFonts(ck);
function paint(layers, W = 300, H = 200, pending = new Set()) {
  const doc = { version: '2.25', children: [{ id: 'root', type: 'frame', layout: 'none', x: 0, y: 0, width: W, height: H, children: layers }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  const root = m.layoutTree(new m.TreeBuilder().build(doc, m.defaultTheme(doc))[0], m.skiaMeasureText(ctx), { doc });
  const s = ck.MakeSurface(W, H), c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.drawPicture(m.recordPicture(ctx, root, undefined, false, pending));
  s.flush();
  const img = s.makeImageSnapshot();
  const px = img.readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  const at = (x, y) => [...px.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];
  /** How much of a part is covered, 0..1. */
  const ink = (x0, y0, x1, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += px[(y * W + x) * 4 + 3]; return n / 255 / ((x1 - x0) * (y1 - y0)); };
  return { at, ink, png: () => img.encodeToBytes() };
}
const box = (id, x, y, w, h, fill, more = {}) => ({ id, type: 'rectangle', x, y, width: w, height: h, fill, ...more });
const full = (kind, more) => box('a', 0, 0, 300, 200, tex(kind, { amount: 1, ...more }));
{
  const waits = new Set(), before = m.imageStamp(['texture:Sunburst20']);
  ok('a picture that is not there yet is left out, and named', paint([full('Sunburst20')], 300, 200, waits).ink(0, 0, 300, 200) === 0 && waits.has('texture:Sunburst20') && m.textureLoading('Sunburst20'), [...waits]);
  await m.loadTextures(tex('Sunburst20'));
  const after = new Set(), ink = paint([full('Sunburst20')], 300, 200, after).ink(0, 0, 300, 200);
  ok('what waited for it is drawn again, with it', m.imageStamp(['texture:Sunburst20']) > before && ink > 0.3 && ink < 0.7 && after.size === 0, ink);
  const n = read.length;
  paint([full('Sunburst20', { color: '#ff0000' })]);
  ok('another colour reads nothing', read.length === n);
  await m.texturesOf({ props: { stroke: { fill: [tex('DotFade')] } }, children: [{ props: { fill: ['#fff', tex('IconSwords')] }, children: [] }] });
  ok('everything in a layer is read before an export', textureFill(tex('DotFade'), 9, 9) && textureFill(tex('IconSwords'), 9, 9) && !m.textureLoading('IconSwords'));
}
const used = ['Vignette', 'RadialSoft', 'Linear', 'PaintDrips', 'Curtain', 'FoldedPaper', 'StripeVertical', 'GoldFoil', 'CornerGlow', 'DotSides', 'HaloSharpOuter', 'ComicBurst', 'SmokeFloor', 'LightningEdge', 'StripeDiagonal'].filter(k => PACK.has(k));
await m.loadTextures(used.map(k => tex(k)));
ok('the ones this looks at are there', used.length === 15 && used.every(k => textureFill(tex(k), 10, 10)), used);

// ---------- placed ----------
let p = paint([full('Linear')]);
ok('one that repeats across is as high as the layer, strong at the bottom', p.ink(0, 180, 300, 200) > 0.85 && p.ink(0, 0, 300, 20) < 0.15 && Math.abs(p.ink(0, 100, 30, 120) - p.ink(270, 100, 300, 120)) < 0.02, [p.ink(0, 180, 300, 200), p.ink(0, 0, 300, 20)]);
p = paint([full('Linear', { scale: 0.5 })]);
ok('made smaller it stays at the bottom', p.ink(0, 190, 300, 200) > 0.85 && p.ink(0, 0, 300, 99) === 0 && p.ink(0, 105, 300, 120) < 0.3, [p.ink(0, 190, 300, 200), p.ink(0, 0, 300, 99)]);
p = paint([full('Linear', { angle: 180, scale: 0.5 })]);
ok('turned round it is at the top', p.ink(0, 0, 300, 10) > 0.85 && p.ink(0, 101, 300, 200) === 0);
p = paint([full('Linear', { angle: 90 })]);
ok('turned a quarter, clockwise: at the left', p.ink(0, 0, 20, 200) > 0.85 && p.ink(280, 0, 300, 200) < 0.15, [p.ink(0, 0, 20, 200), p.ink(280, 0, 300, 200)]);
p = paint([full('Linear', { angle: 270, scale: 0.5 })]);
ok('and at the right', p.ink(290, 0, 300, 200) > 0.85 && p.ink(0, 0, 149, 200) === 0, [p.ink(290, 0, 300, 200), p.ink(0, 0, 149, 200)]);
p = paint([full('PaintDrips', { scale: 0.5 })]);
ok('drips hang from the top', p.ink(0, 0, 300, 8) > 0.9 && p.ink(0, 101, 300, 200) === 0, p.ink(0, 0, 300, 8));
p = paint([full('RadialSoft')]);
ok('a round one stays round, in the middle', p.ink(140, 90, 160, 110) > 0.9 && p.ink(0, 0, 50, 200) === 0 && p.ink(250, 0, 300, 200) === 0, p.ink(140, 90, 160, 110));
p = paint([full('RadialSoft', { center: { x: 0, y: 0.5 }, scale: 2 })]);
ok('and can be moved and made larger', p.ink(0, 90, 10, 110) > 0.9 && p.ink(210, 0, 300, 200) === 0 && p.ink(120, 90, 130, 110) > 0.05, p.ink(0, 90, 10, 110));
p = paint([full('Vignette')]);
ok('edges follow the shape of the layer', p.ink(0, 0, 8, 8) > 0.8 && p.ink(292, 192, 300, 200) > 0.8 && p.ink(140, 90, 160, 110) < 0.05 && p.at(0, 0)[3] > 200, [p.ink(0, 0, 8, 8), p.at(0, 0)]);
p = paint([full('Sunburst20')]);
ok('rays fill it to the edges', p.ink(0, 0, 20, 200) > 0.2 && p.ink(280, 0, 300, 200) > 0.2);
p = paint([full('CornerGlow', { color: '#ff0000' })]);
const q = paint([full('CornerGlow', { angle: 90 })]);
ok('a corner turns to the next one; the colour is the one asked for', p.ink(0, 0, 20, 20) > 0.5 && p.ink(280, 0, 300, 20) < 0.2 && q.ink(280, 0, 300, 20) > 0.5 && q.ink(0, 0, 20, 20) < 0.2 && same(p.at(2, 2).slice(0, 3), [255, 0, 0]), [p.ink(0, 0, 20, 20), q.ink(280, 0, 300, 20), p.at(2, 2)]);
const tile = s => textureFill(tex('StripeVertical', { scale: s }), 300, 200).picture;
ok('a pattern has a size of its own', tile(1).tile && tile(1).size.w === 256 && tile(2).size.w === 512 && textureFill(tex('StripeVertical', { fit: 'cover' }), 300, 200).picture.size.w === 300);
p = paint([full('GoldFoil', { color: '#0000ff' })]);
ok('a colour mesh keeps its colours and covers the layer', p.ink(0, 0, 300, 200) > 0.99 && p.at(150, 100)[0] > p.at(150, 100)[2] && textureFill(tex('GoldFoil'), 300, 200).picture.size.w === 300, p.at(150, 100));
p = paint([{ id: 't', type: 'text', x: 0, y: 0, content: 'MMMM', fontSize: 90, fontWeight: 800, fill: ['#ff0000', tex('StripeDiagonal', { amount: 1, color: '#0000ff', scale: 0.25 })], stroke: ['#00ff00', tex('StripeDiagonal', { amount: 1, scale: 0.25 })], strokeWidth: 4 }]);
const seen = []; for (let y = 0; y < 110; y++) for (let x = 0; x < 300; x++) seen.push(p.at(x, y));
ok('letters and outlines show it too', seen.some(c => c[2] > 250 && c[0] < 5 && c[1] < 5) && seen.some(c => c[0] > 250 && c[1] < 5) && seen.some(c => c[0] > 250 && c[1] > 250 && c[2] > 250));
const big = m.scaleSubtree(box('a', 0, 0, 10, 10, [tex('StripeVertical'), tex('Sunburst20'), tex('DotFade'), tex('GoldFoil')]), 2).fill;
ok('the scale tool makes only what has a size of its own larger', same(big.map(f => f.scale ?? 1), [2, 1, 1, 1]), big);

if (process.argv[2]) {
  const cards = [['#7A2BE0', [tex('Sunburst20', { amount: 0.25 }), tex('DotFade', { amount: 0.35 })]], ['#1b2230', [tex('LightningEdge', { color: '#5cc8ff' })]], ['#2b2f36', [tex('GoldFoil')]], ['#c03028', [tex('PaintDrips', { color: '#701410' })]], ['#14532d', [tex('IconSwords', { amount: 0.25, scale: 0.6 }), tex('Vignette', { color: '#000000', amount: 0.6 })]], ['#334155', [tex('ComicBurst', { color: '#FFD93D', amount: 1 })]]];
  fs.writeFileSync(process.argv[2], paint(cards.map(([c, t], i) => box(`c${i}`, 20 + (i % 3) * 390, 20 + Math.floor(i / 3) * 270, 370, 250, [c, ...t], { cornerRadius: 14 })), 1200, 560).png());
}

// ---------- exports ----------
const open = (...kids) => m.useStore.getState().openDoc({ version: '2.25', children: [{ id: 'h', type: 'frame', layout: 'none', x: 0, y: 0, width: 400, height: 300, fill: '#ffffff', children: kids }] }, { name: 'x.spen', path: null });
open(box('a', 0, 0, 100, 60, ['#405060', tex('Linear', { scale: 0.5 })]), box('b', 0, 100, 200, 60, tex('RadialSoft')));
let html = m.nodeToHtml('h');
ok('HTML: repeated one way, at its side', /background-size:30px 30px, 100% 100%/.test(html) && /background-position:0px 30px, 0 0/.test(html) && /background-repeat:repeat-x, no-repeat/.test(html), html.replace(/base64,[^&"]+/g, '...').slice(0, 700));
ok('HTML: once, in the middle', /background-size:60px 60px/.test(html) && /background-position:70px 0px/.test(html));
open({ id: 'e', type: 'ellipse', x: 0, y: 200, width: 80, height: 60, fill: ['#405060', tex('RadialSoft')] }, { id: 'f', type: 'ellipse', x: 100, y: 200, width: 80, height: 60, fill: tex('Linear') });
html = m.nodeToHtml('h');
ok('SVG shapes: the same', /patternUnits="userSpaceOnUse" width="80" height="60"><image href="data:image\/png[^"]+" x="10" y="0" width="60" height="60"/.test(html) && /patternUnits="userSpaceOnUse" width="60" height="60"><image/.test(html), html.replace(/base64,[^&"]+/g, '...').slice(0, 1500));

const plan = (kids, settings) => {
  const doc = { version: '2.25', children: [{ id: 'r', type: 'frame', name: 'R', layout: 'none', x: 0, y: 0, width: 400, height: 300, fill: '#101418', children: kids }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  return m.buildPlan({ layout: m.layoutTree(new m.TreeBuilder().build(doc, m.defaultTheme(doc))[0], m.skiaMeasureText(ctx), { doc }), doc, measure: m.skiaMeasureText(ctx), settings });
};
const find = (o, id) => (o.id === id ? o : o.children.map(c => find(c, id)).find(Boolean));
let r = plan([box('a', 0, 0, 200, 100, ['#405060', tex('Linear', { color: '#ff8800' })]), box('b', 0, 100, 90, 40, ['#405060', tex('Linear')]), box('c', 0, 150, 200, 50, ['#405060', tex('Sunburst20')]), box('d', 0, 200, 200, 50, ['#405060', tex('RadialSoft')]), box('e', 200, 0, 200, 50, ['#405060', tex('Vignette')]), box('f', 200, 50, 200, 50, ['#405060', tex('StripeVertical')]), box('g', 200, 100, 200, 50, ['#405060', tex('GoldFoil', { color: '#00ff00' })])]);
const props = id => find(r.root, id).props;
ok('Roblox: white once, tinted, whatever the size', r.pictures.length === 6 && same(props('a').ImageColor3, ['color', 'ff8800']) && find(r.root, 'a').picture === find(r.root, 'b').picture && props('a').ImageTransparency === 0.6, r.pictures.map(x => x.name));
ok('Roblox: repeated across at full height', props('a').ScaleType === 'Tile' && same(props('a').TileSize, ['udim2', 0, 100, 1, 0]), props('a'));
ok('Roblox: fill, fit, stretch and tile are its own', same(['c', 'd', 'e', 'f'].map(i => props(i).ScaleType), ['Crop', 'Fit', 'Stretch', 'Tile']) && same(props('f').TileSize, ['udim2', 0, 256, 0, 256]));
ok('Roblox: a colour mesh has no tint', !props('g').ImageColor3 && props('g').ScaleType === 'Tile', props('g'));
r = plan([box('a', 0, 0, 200, 100, ['#405060', tex('RadialSoft', { color: '#ff8800', scale: 2, center: { x: 0, y: 0 }, amount: 0.5 })])]);
const drawn = r.pictures[0];
ok('Roblox: a place it has no word for is a picture, still white and tinted', r.pictures.length === 1 && !drawn.png && drawn.w === 200 && drawn.node.props.fill.color === '#ffffff' && drawn.node.props.fill.amount === 1 && props('a').ScaleType === 'Stretch' && props('a').ImageTransparency === 0.5 && same(props('a').ImageColor3, ['color', 'ff8800']), [drawn.node.props, props('a')]);
ok('Roblox: fractions of the screen', (t => t[3] === 1 && t[2] === 0 && t[1] > 0)(find(plan([box('a', 0, 0, 200, 100, ['#405060', tex('Linear')])], { resize: 'scale' }).root, 'a').props.TileSize));
ok('Roblox: the script has it', /TileSize/.test(m.planScript(plan([box('a', 0, 0, 200, 100, ['#405060', tex('Linear')])]))));
done();
