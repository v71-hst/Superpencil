// Texture fills (src/render/texture.ts): that tiles meet at their edges and shading has no bands, then drawn by Skia
// itself, and as they come out of the HTML and Roblox exports. No browser (Skia runs in node).
// Usage: node texture-draw.mjs [picture.png]
import fs from 'node:fs';
import { unzlibSync } from 'fflate';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
globalThis.fetch = async file => new Response(fs.readFileSync(file));
const m = await load(
  'render/texture.ts', 'skia/kit.ts', 'skia/fonts.ts', 'skia/painter.ts', 'layout/layout.ts', 'model/resolve.ts', 'model/scale.ts',
  "export { buildPlan } from './roblox/plan.ts';", "export { planScript } from './roblox/luau.ts';", "export { planSheet } from './roblox/sheet.ts';", "export { useStore } from './editor/store.ts';", "export { setSkiaGeometry } from './editor/measure.ts';",
  "export { nodeToHtml, nodeToHtmlDocument } from './export/html.ts';", "export { mapColors } from './editor/docColors.ts';", "export { drawPicture } from './editor/robloxExport.ts';",
);
const { ok, same, done } = checker();
const { TEXTURES, TEXTURE_KINDS, textureOf, textureFill, makeTexture, texturePng, textureKey } = m;
const tex = (kind, more = {}) => ({ type: 'texture', kind, ...more });
const pic = (kind, more = {}, w = 300, h = 200, below = []) => textureFill(tex(kind, more), w, h, below);

// ---------- the pictures ----------
ok('nothing else is a texture', [null, 'paper', {}, { type: 'texture' }, tex('velvet'), tex('toString'), { type: 'image', kind: 'paper' }].every(f => textureOf(f) === null && textureFill(f, 10, 10) === null));
const odd = textureOf(tex('paper', { amount: 9, scale: -4, seed: 'x', color: 7, center: 'here', angle: NaN }));
ok('odd settings are kept within bounds', odd.amount === 1 && odd.scale === 0.1 && odd.seed === 1 && odd.color === '#FFFFFF' && odd.center.x === 0.5 && odd.angle === 0, odd);
/** Light as more than nothing, shade as less. */
const signed = p => Float32Array.from({ length: p.w * p.h }, (_, i) => (p.data[i * 4 + 3] / 255) * (p.data[i * 4] > 127 ? 1 : -1));
const seams = [], uneven = [];
for (const kind of TEXTURE_KINDS) {
  const tiles = TEXTURES[kind].group !== 'Shading';
  for (const more of kind === 'lines' ? [{}, { angle: 45 }, { angle: 30 }, { angle: 117 }, { angle: 90 }] : kind === 'dots' ? [{}, { angle: 45 }, { weight: 1 }] : kind === 'brushed' || kind === 'wood' ? [{}, { angle: 90 }] : [{}, { scale: 0.7 }]) {
    const { picture: p } = pic(kind, more), v = signed(p), { w, h } = p;
    if (p.data.length !== w * h * 4 || p.tile !== tiles || w > 1024 || h > 1024) uneven.push(kind);
    if (!tiles) continue;
    // From one tile to the next must be no larger a step than between two lines inside it.
    const step = (a, b, across) => { let s = 0; const n = across ? h : w; for (let i = 0; i < n; i++) s += Math.abs(across ? v[i * w + a] - v[i * w + b] : v[a * w + i] - v[b * w + i]); return s / n; };
    for (const across of [true, false]) {
      const n = across ? w : h, inside = [];
      for (let i = 0; i < n - 1; i++) inside.push(step(i, i + 1, across));
      const usual = Math.max(...inside);
      if (step(n - 1, 0, across) > usual * 1.02 + 0.01) seams.push([kind, more, across, step(n - 1, 0, across), usual]);
    }
  }
}
ok('every texture is a picture of a sensible size', !uneven.length, uneven);
ok('tiles meet at their edges, at every angle', !seams.length, seams);
ok('the same recipe is the same picture', TEXTURE_KINDS.every(k => { const a = m.makeTexture({ ...textureOf(tex(k)), seed: 5 }, 90, 60).data.slice(); for (let i = 0; i < 12; i++) makeTexture({ ...textureOf(tex('leather')), seed: 100 + i }, 9, 9); return Buffer.compare(a, makeTexture({ ...textureOf(tex(k)), seed: 5 }, 90, 60).data) === 0; }));
ok('another seed is another one', TEXTURE_KINDS.filter(k => TEXTURES[k].uses.includes('seed')).every(k => Buffer.compare(pic(k, { seed: 1 }).picture.data, pic(k, { seed: 2 }).picture.data) !== 0));
ok('size and strength need no new picture for a surface', same(['paper', 'wood', 'topo'].map(k => pic(k, { scale: 3, amount: 0.9 }).key), ['paper', 'wood', 'topo'].map(k => pic(k, {}, 40, 40).key)) && pic('paper', { scale: 3 }).picture.size.w === 3 * pic('paper').picture.size.w && pic('paper').picture.size.w === 512);
{
  const { picture: p } = pic('glow', {}, 640, 360), edge = [];
  for (let x = 0; x < p.w; x++) edge.push(p.data[x * 4 + 3], p.data[((p.h - 1) * p.w + x) * 4 + 3]);
  for (let y = 0; y < p.h; y++) edge.push(p.data[y * p.w * 4 + 3], p.data[(y * p.w + p.w - 1) * 4 + 3]);
  ok('a glow is nothing where its box ends', Math.max(...edge) === 0 && p.data[((p.h / 2) * p.w + p.w / 2) * 4 + 3] > 240, Math.max(...edge));
}
{
  // Over a dark colour: how far the average of 8 x 8 pixels is from what the shading should be there, in steps of 256.
  const under = [20, 24, 31], far = (dither, amount) => {
    const t = { ...textureOf(tex('vignette')), amount }, exact = makeTexture(t, 960, 540, 0), p = makeTexture(t, 960, 540, dither);
    let sum = 0, n = 0;
    for (let by = 0; by + 8 <= p.h; by += 8)
      for (let bx = 0; bx + 8 <= p.w; bx += 8) {
        let got = 0, want = 0;
        for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) {
          const i = (y * p.w + x) * 4 + 3;
          got += Math.round(under[2] * (1 - (p.data[i] / 255) * amount));
          want += under[2] * (1 - (exact.data[i] / 255) * amount);
        }
        sum += ((got - want) / 64) ** 2;
        n++;
      }
    return Math.sqrt(sum / n);
  };
  const dither = m.ditherFor(textureOf(tex('vignette', { amount: 0.2 })), 1, { r: 20, g: 24, b: 31, a: 1 }), with_ = far(dither, 0.2), without = far(0, 0.2);
  ok('soft shading on a dark colour has no bands', dither > 6 && with_ < 0.1 && without > with_ * 2, { dither, with_, without });
  ok('it is scattered no more than its colours need', m.ditherFor(textureOf(tex('vignette')), 1, { r: 255, g: 255, b: 255, a: 1 }) <= 2 && m.ditherFor(textureOf(tex('paper')), 1, null) === 0);
}
{
  const { picture: p } = pic('dots'), png = texturePng(p);
  const view = new DataView(png.buffer), rows = unzlibSync(png.subarray(41, 41 + view.getUint32(33)));
  let good = true;
  for (let y = 0; y < p.h; y++) for (let i = 0; i < p.w * 4; i++) if (rows[y * (p.w * 4 + 1) + 1 + i] !== p.data[y * p.w * 4 + i]) good = false;
  ok('the PNG has exactly those pixels', good && view.getUint32(16) === p.w && view.getUint32(20) === p.h);
  ok('its see-through pixels are not black', p.data[3] === 0 && p.data[0] === 255);
}

// ---------- drawn ----------
const ck = await m.loadKit();
await m.loadBundledFonts(ck);
function paint(layers, W = 300, H = 200, k = 1) {
  const doc = { version: '2.25', variables: { ink: { type: 'color', value: '#ff0000' } }, children: [{ id: 'root', type: 'frame', layout: 'none', x: 0, y: 0, width: W, height: H, children: layers }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  const root = m.layoutTree(new m.TreeBuilder().build(doc, m.defaultTheme(doc))[0], m.skiaMeasureText(ctx), { doc });
  const s = ck.MakeSurface(Math.round(W * k), Math.round(H * k)), c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.scale(k, k);
  c.drawPicture(m.recordPicture(ctx, root));
  s.flush();
  const img = s.makeImageSnapshot(), w = Math.round(W * k), h = Math.round(H * k);
  const px = img.readPixels(0, 0, { width: w, height: h, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  const at = (x, y) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
  const all = (x0, y0, x1, y1) => { const out = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.push(at(x, y)); return out; };
  return { at, all, png: () => img.encodeToBytes() };
}
const box = (id, x, y, w, h, fill, more = {}) => ({ id, type: 'rectangle', x, y, width: w, height: h, fill, ...more });
const spread = list => { const g = list.map(c => c[1]); return Math.max(...g) - Math.min(...g); };
let p = paint([box('a', 10, 10, 200, 100, ['#405060', tex('paper')]), box('b', 10, 120, 200, 60, tex('grid', { color: '$ink', amount: 1 }))]);
ok('a texture lies over the colour under it', spread(p.all(20, 20, 200, 100)) > 8 && p.all(20, 20, 200, 100).every(c => c[3] === 255), spread(p.all(20, 20, 200, 100)));
const mean = list => list.reduce((s, c) => s + c[1], 0) / list.length;
ok('and leaves its tone alone', Math.abs(mean(p.all(20, 20, 200, 100)) - 0x50) < 6, mean(p.all(20, 20, 200, 100)));
ok('a pattern starts at the corner of the layer, in the colour of its variable', same(p.at(10, 150), [255, 0, 0, 255]) && p.at(20, 130)[3] === 0 && same(p.at(42, 130), [255, 0, 0, 255]), [p.at(10, 150), p.at(20, 130), p.at(42, 130)]);
p = paint([box('a', 0, 0, 300, 200, ['#808080', tex('grain', { amount: 1 })])], 300, 200, 0.05);
ok('far away it is an even tone', spread(p.all(0, 0, 15, 10)) < 24, spread(p.all(0, 0, 15, 10)));
p = paint([box('a', 0, 0, 300, 200, ['#808080', tex('lines', { amount: 1, scale: 2 })])]);
ok('scale makes a pattern larger', same(p.at(150, 5).slice(0, 3), [255, 255, 255]) && same(p.at(150, 20).slice(0, 3), [128, 128, 128]) && same(p.at(150, 40).slice(0, 3), [255, 255, 255]), [p.at(150, 5), p.at(150, 20), p.at(150, 40)]);
p = paint([{ id: 'e', type: 'ellipse', x: 0, y: 0, width: 200, height: 200, fill: ['#336699', tex('bevel', { amount: 1 })] }]);
ok('shapes are filled with it and cut it off', p.at(3, 3)[3] === 0 && p.at(100, 4)[0] > 150 && p.at(100, 195)[0] < 40, [p.at(100, 4), p.at(100, 195)]);
const word = more => ({ id: 't', type: 'text', x: 0, y: 0, content: 'MMMM', fontSize: 90, fontWeight: 800, fill: ['#ff0000', tex('lines', { amount: 1, color: '#0000ff', scale: 0.5 })], ...more });
p = paint([word()]);
let inks = p.all(0, 0, 300, 110).filter(c => c[3] === 255);
ok('letters show it, over their colour', inks.some(c => c[0] > 250 && c[2] < 5) && inks.some(c => c[2] > 250 && c[0] < 5) && p.at(299, 199)[3] === 0, inks.length);
p = paint([word({ stroke: ['#00ff00', tex('dots', { amount: 1, color: '#ffffff', scale: 0.5, weight: 0.8 })], strokeWidth: 4 })]);
inks = p.all(0, 0, 300, 120);
ok('and so does their outline', inks.some(c => c[1] > 250 && c[0] < 5) && inks.some(c => c[0] > 250 && c[1] > 250));
p = paint([box('s', 20, 20, 200, 100, undefined, { stroke: ['#000000', tex('grid', { amount: 1, scale: 0.25, weight: 0.2 })], strokeWidth: 10 })]);
ok('and the outline of a box', p.all(20, 20, 220, 30).some(c => c[0] > 250 && c[3] === 255) && p.at(100, 70)[3] === 0);
p = paint([box('a', 0, 0, 100, 100, ['#336699', { ...tex('camo', { amount: 1 }), enabled: false }, tex('camo', { amount: 0 })])]);
ok('hidden, or of no strength, it is not there', spread(p.all(0, 0, 100, 100)) === 0);
const scaled = m.scaleSubtree(box('a', 0, 0, 10, 10, ['#000000', tex('paper'), tex('vignette')]), 2);
ok('the scale tool makes the grain larger, not the shading', scaled.fill[1].scale === 2 && scaled.fill[2].scale === undefined, scaled.fill);

if (process.argv[2]) {
  const W = 1200, cards = [['#7a5230', [tex('wood', { amount: 0.45 }), tex('vignette', { amount: 0.4 })], 'WOOD'], ['#5d6670', [tex('brushed'), tex('scratches'), tex('bevel')], 'STEEL'], ['#1b2230', [tex('hex', { color: '#4fb7ff', amount: 0.2 }), tex('glow', { color: '#4fb7ff', center: { x: 0.5, y: 0 }, scale: 1.6 })], 'SCI-FI'], ['#d9c9a3', [tex('paper', { amount: 0.3 }), tex('grunge', { amount: 0.18 }), tex('vignette', { amount: 0.35, shade: '#5a3d1a' })], 'PARCHMENT'], ['#262a2f', [tex('carbon', { amount: 0.5 }), tex('sheen', { angle: 25 })], 'CARBON'], ['#4b5a35', [tex('camo', { amount: 0.35 }), tex('fabric', { amount: 0.3 })], 'CANVAS']];
  const big = paint(cards.flatMap(([c, t, name], i) => [box(`c${i}`, 20 + (i % 3) * 390, 20 + Math.floor(i / 3) * 270, 370, 250, [c, ...t], { cornerRadius: 14 }), { id: `n${i}`, type: 'text', x: 44 + (i % 3) * 390, y: 190 + Math.floor(i / 3) * 270, content: name, fontSize: 44, fontWeight: 800, fill: ['#ffffff', tex('grunge', { amount: 0.8, scale: 0.4 })] }]), W, 560);
  fs.writeFileSync(process.argv[2], big.png());
}

// ---------- the HTML export ----------
const wrap = (...kids) => ({ version: '2.25', children: [{ id: 'h', type: 'frame', layout: 'none', x: 0, y: 0, width: 400, height: 300, fill: '#ffffff', children: kids }] });
m.useStore.getState().openDoc(wrap(box('a', 0, 0, 100, 60, ['#405060', tex('paper')]), box('b', 0, 100, 200, 60, ['#405060', tex('paper')]), { id: 'e', type: 'ellipse', x: 0, y: 200, width: 60, height: 60, fill: ['#405060', tex('dots')] }), { name: 'x.spen', path: null });
let html = m.nodeToHtml('h');
ok('HTML: a repeated picture over the colour', /background-image:url\(&quot;data:image\/png;base64,[^)]+\), linear-gradient\(/.test(html) && /background-size:512px 512px, 100% 100%/.test(html) && /background-repeat:repeat, no-repeat/.test(html), html.replace(/base64,[^&"]+/g, '...').slice(0, 900));
ok('HTML: a pattern in a shape', /<pattern id="[^"]+" patternUnits="userSpaceOnUse" width="16" height="16"><image href="data:image\/png/.test(html));
const page = m.nodeToHtmlDocument('h');
ok('HTML page: written once when two layers use it', (page.match(/--texture-1:url/g) ?? []).length === 1 && (page.match(/var\(--texture-1\)/g) ?? []).length === 2 && page.length < html.length * 0.7, [page.length, html.length]);

// ---------- Roblox ----------
const plan = (kids, settings, more = {}) => {
  const doc = { version: '2.25', children: [{ id: 'r', type: 'frame', name: 'R', layout: 'none', x: 0, y: 0, width: 400, height: 300, fill: '#101418', children: kids, ...more }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  return m.buildPlan({ layout: m.layoutTree(new m.TreeBuilder().build(doc, m.defaultTheme(doc))[0], m.skiaMeasureText(ctx), { doc }), doc, measure: m.skiaMeasureText(ctx), settings });
};
const find = (o, id) => (o.id === id ? o : o.children.map(c => find(c, id)).find(Boolean));
let r = plan([box('a', 0, 0, 200, 100, ['#405060', tex('paper')], { cornerRadius: 8 }), box('b', 0, 120, 90, 40, ['#aa3300', tex('paper', { amount: 0.5, scale: 2 })])]);
let a = find(r.root, 'a'), b = find(r.root, 'b');
ok('Roblox: the colour stays a colour, the texture repeats over it', a.class === 'ImageLabel' && same(a.props.BackgroundColor3, ['color', '405060']) && !a.props.BackgroundTransparency && a.props.ScaleType === 'Tile' && same(a.props.TileSize, ['udim2', 0, 512, 0, 512]) && a.props.ImageTransparency === 0.84 && a.children.some(c => c.class === 'UICorner'), a);
ok('Roblox: one upload for every size, colour and strength', r.pictures.length === 1 && r.pictures[0].px.w === 512 && a.picture === b.picture && same(b.props.TileSize, ['udim2', 0, 1024, 0, 1024]) && b.props.ImageTransparency === 0.5, r.pictures.map(x => [x.name, x.px, x.why]));
const file = await m.drawPicture(r.pictures[0]);
ok('Roblox: the file is the texture itself', file.width === 512 && file.dataUrl.startsWith('data:image/png;base64,') && Buffer.compare(Buffer.from(file.dataUrl.slice(22), 'base64'), Buffer.from(texturePng(pic('paper').picture))) === 0);
r = plan([box('a', 0, 0, 200, 100, ['#405060', tex('hex', { color: '#ff8800' })]), box('b', 0, 120, 90, 40, ['#405060', tex('hex', { color: '#00ff0080' })])]);
ok('Roblox: one colour is a tint, not another upload', r.pictures.length === 1 && same(find(r.root, 'a').props.ImageColor3, ['color', 'ff8800']) && same(find(r.root, 'b').props.ImageColor3, ['color', '00ff00']) && find(r.root, 'b').props.ImageTransparency === 0.94, [find(r.root, 'a').props, find(r.root, 'b').props]);
const grad = { type: 'gradient', gradientType: 'linear', rotation: 180, colors: [{ color: '#223344', position: 0 }, { color: '#112233', position: 1 }] };
r = plan([{ id: 'p', type: 'frame', name: 'P', layout: 'vertical', x: 0, y: 0, width: 200, height: 200, cornerRadius: 12, padding: 8, gap: 4, fill: [grad, tex('grain'), tex('vignette')], children: [box('k1', 0, 0, 50, 20, '#ffffff'), box('k2', 0, 0, 50, 20, '#ffffff')] }]);
a = find(r.root, 'p');
const layers = a.children.filter(c => c.name === 'Texture');
ok('Roblox: several, over a gradient, are pictures of their own under the contents', a.class === 'Frame' && a.children.some(c => c.class === 'UIGradient') && layers.length === 2 && layers.every(l => l.props.ZIndex === 0 && same(l.props.Size, ['udim2', 1, 0, 1, 0]) && l.children[0].class === 'UICorner' && l.picture) && layers[0].props.ScaleType === 'Tile' && layers[1].props.ScaleType === 'Stretch' && same(layers[1].props.ImageColor3, ['color', '000000']), a.children.map(c => [c.name, c.props]));
ok('Roblox: and outside the list', !a.children.some(c => c.class === 'UIListLayout') && find(a, 'p#content').children.some(c => c.class === 'UIListLayout'));
r = plan([box('a', 0, 0, 200, 100, ['#405060', tex('paper')])], { sizes: 'scale' });
ok('Roblox: sizes as fractions', find(r.root, 'a').props.TileSize[1] > 0 || find(r.root, 'a').props.TileSize[2] === 512, find(r.root, 'a').props.TileSize);
ok('Roblox: the script and the values have it', /TileSize/.test(m.planScript(r)) && /TileSize/.test(m.planSheet(r)) && /Tile/.test(m.planSheet(r)));
r = plan([{ id: 't', type: 'text', x: 0, y: 0, content: 'Hi', fontSize: 40, fill: ['#ffffff', tex('grunge')] }]);
ok('Roblox: textured letters are a picture', find(r.root, 't').class === 'ImageLabel' && r.pictures.length === 1);
done();
