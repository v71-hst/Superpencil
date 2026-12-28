// See it on every device (src/editor/devicePreview.ts), with the real layer tree and layout engine and a made-up text
// measurer: a screen laid out at a device's size leaves the document and its tree alone, the problems it causes are
// found (and the ones that are how the design was drawn are not), and the copy made for a device is a whole screen.
// No browser. Usage: node devices-unit.mjs
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.join(os.tmpdir(), `superpen-devices-entry-${process.pid}.ts`);
const out = path.join(os.tmpdir(), `superpen-devices-${process.pid}.mjs`);
const src = p => JSON.stringify(path.join(here, '..', 'src', p).replace(/\\/g, '/'));
fs.writeFileSync(entry, `export * from ${src('editor/devicePreview.ts')};\nexport { TreeBuilder, indexTree, defaultTheme } from ${src('model/resolve.ts')};\nexport { buildDocIndex, allIds } from ${src('model/doc.ts')};\nexport { layoutAll, resolvedProps } from ${src('layout/layout.ts')};\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', target: 'es2022', outfile: out, logLevel: 'error', nodePaths: [path.join(here, '..', 'node_modules')] });
const m = await import(pathToFileURL(out).href);
fs.rmSync(entry, { force: true });
fs.rmSync(out, { force: true });

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== '' ? ' — ' + JSON.stringify(info) : ''}`);
  if (!cond) failed++;
};
const freeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) Object.values(Object.freeze(o)).forEach(freeze);
  return o;
};

const phone = { id: 'p', name: 'Phone', group: 'Phone', w: 667, h: 375 };
const text = (id, content, more = {}) => ({ type: 'text', id, name: id, content, fontSize: 20, ...more });
const box = (id, x, y, width, height, more = {}) => ({ type: 'rectangle', id, name: id, x, y, width, height, fill: '#ffffff', ...more });
/** Frozen all through: anything that writes to the document throws. */
const docOf = (children, more = {}) => freeze({ version: '2.21', children, ...more });
const measureFor = doc => (n, maxWidth) => {
  const p = m.resolvedProps(n, doc);
  const w = String(p.content ?? '').length * (p.fontSize ?? 14) * 0.5, line = (p.fontSize ?? 14) * 1.2;
  return maxWidth === null ? { w, h: line } : { w: Math.min(w, maxWidth), h: Math.max(1, Math.ceil(w / Math.max(1, maxWidth))) * line };
};
const treeOf = doc => {
  const roots = new m.TreeBuilder().build(doc, m.defaultTheme(doc));
  return { roots, ...m.indexTree(roots) };
};
/** Lays a screen out for a device and finds its problems. */
function look(doc, device = phone, { portrait = false, fit = false, covers = [], root = 0 } = {}) {
  const n = treeOf(doc).roots[root];
  const measure = measureFor(doc);
  const lay = r => m.layoutAll([r], measure, { doc }).get(r.key);
  const design = lay(m.screenAt(n, null, 'own'));
  const size = m.sizeOn(device, portrait);
  const f = fit ? m.fitInto(design, size) : undefined;
  const screen = fit ? design : lay(m.screenAt(n, size, device.id));
  const problems = m.findProblems({ screen, design, size, fit: f, covers, touch: device.group === 'Phone', measure, doc });
  return { screen, design, problems, kinds: Object.fromEntries(problems.map(p => [p.kind, p.keys])) };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const at = (l, key) => { const f = n => (n.key === key ? n : n.children.map(f).find(Boolean)); const n = f(l); return n && [n.x, n.y, n.w, n.h]; };

// ---------- deriving a screen ----------
{
  const doc = docOf(
    [
      { type: 'frame', id: 'btn', name: 'Play Button', reusable: true, width: 200, height: 60, layout: 'none', fill: '$accent', children: [text('lbl', 'Play')] },
      {
        type: 'frame', id: 'home', name: 'Home', x: 500, y: 900, width: 1920, height: 1080, layout: 'vertical', padding: 40, gap: 20, rotation: 5,
        children: [
          { type: 'frame', id: 'bar', width: 'fill_container', height: 80, children: [text('title', 'Home')] },
          { type: 'frame', id: 'body', width: 'fill_container', height: 'fill_container', layout: 'none', children: [box('still', 1500, 40, 100, 100)] },
          { type: 'ref', id: 'inst', ref: 'btn', width: 'fill_container' },
          { type: 'rectangle', id: 'live', width: 50, height: 50, fill: { type: 'shader', url: './wave.glsl' } },
        ],
      },
    ],
    { variables: { accent: { type: 'color', value: '#0A6CFF' } } },
  );
  const text0 = JSON.stringify(doc);
  const tree = treeOf(doc), n = tree.byKey.get('home');
  const before = tree.roots.slice(), kids = n.children.slice(), props = n.props;
  const derived = m.screenAt(n, { w: 667, h: 375 }, 'p');
  ok('the document is not written to', JSON.stringify(doc) === text0);
  ok('nor is its layer tree', tree.roots.every((r, i) => r === before[i]) && n.props === props && props === doc.children[1] && n.children.every((c, i) => c === kids[i]));
  ok('layers are shared, not copied', derived.children[0] === n.children[0] && derived.children[2] === n.children[2]);
  ok('a layer with a shader gets a key of its own', derived.children[3].key !== 'live' && m.layerKey(derived.children[3].key) === 'live', derived.children[3].key);
  ok('script output stands for its script layer', m.layerKey('scr/§0/x') === 'scr');
  const l = look(doc, phone, { root: 1 });
  ok('the screen has the device size, at 0,0, upright', same([l.screen.x, l.screen.y, l.screen.w, l.screen.h], [0, 0, 667, 375]) && l.screen.world[1] === 0, l.screen.world);
  ok('filling layers follow it', same(at(l.screen, 'bar'), [40, 40, 587, 80]) && at(l.screen, 'inst')[2] === 587, at(l.screen, 'bar'));
  ok('fixed ones stay', same(at(l.screen, 'still'), [1500, 40, 100, 100]));
  ok('the design keeps its own layout', same([l.design.w, l.design.h], [1920, 1080]) && at(l.design, 'bar')[2] === 1840);
  ok('its component comes along', l.screen.children[2].children[0].node.props.content === 'Play');
}

// ---------- problems ----------
const screen = (children, more = {}) => docOf([{ type: 'frame', id: 'root', name: 'Shop', x: 0, y: 0, width: 1920, height: 1080, layout: 'none', fill: '#111111', ...more, children }]);
{
  const l = look(screen([box('back', 0, 0, 1920, 1080), box('strip', 0, 20, 1920, 60), box('far', 1700, 30, 100, 100), box('edge', 600, 30, 100, 100), box('in', 20, 100, 100, 100)]));
  ok('layers off the screen are found, backdrops and strips are not', same(l.kinds, { off: ['far', 'edge'] }), l.kinds);
  ok('in plain words', l.problems[0].text === '2 layers go off the screen', l.problems[0].text);
  ok('one is worded as one', look(screen([box('far', 1700, 30, 100, 100)])).problems[0].text === '1 layer goes off the screen');
  const glow = look(screen([box('glow', -60, 20, 200, 200)]));
  ok('what hangs off the screen in the design too is how it was drawn', same(glow.kinds, {}), glow.kinds);
  const card = look(screen([{ type: 'frame', id: 'card', x: 500, y: 20, width: 400, height: 300, layout: 'none', fill: '#222222', children: [box('a', 10, 10, 50, 50), box('b', 300, 10, 50, 50)] }]));
  ok('a card partly off reports what is off on it', same(card.kinds, { off: ['b'] }), card.kinds);
  const plain = look(screen([{ type: 'frame', id: 'card', x: 500, y: 20, width: 400, height: 300, layout: 'none', fill: '#222222', children: [box('a', 10, 10, 50, 50)] }]));
  ok('or itself when all on it is in view', same(plain.kinds, { off: ['card'] }), plain.kinds);
  const gone = look(screen([{ type: 'frame', id: 'card', x: 900, y: 20, width: 400, height: 300, layout: 'none', children: [box('a', 10, 10, 50, 50), box('b', 300, 10, 50, 50)] }]));
  ok('a card wholly off is one layer', same(gone.kinds, { off: ['card'] }), gone.kinds);
  ok('hidden layers do not count', same(look(screen([box('x', 1700, 30, 100, 100, { enabled: false }), box('y', 1700, 30, 100, 100, { opacity: 0 })])).kinds, {}));
  const group = look(screen([{ type: 'group', id: 'g', x: 1500, y: 0, children: [box('a', 10, 10, 50, 50)] }]));
  ok('a group is what is in it', same(group.kinds, { off: ['a'] }), group.kinds);
}
{
  const list = { type: 'frame', id: 'list', x: 0, y: 0, width: 'fill_container(600)', height: 200, clip: true, gap: 10, children: [1, 2, 3].map(i => box('c' + i, 0, 0, 300, 100)) };
  const l = look(screen([{ type: 'frame', id: 'row', width: 'fill_container', height: 200, clip: true, gap: 10, children: [1, 2, 3].map(i => box('c' + i, 0, 0, 300, 100)) }], { layout: 'vertical' }));
  ok('layers a frame cuts off only on this device', same(l.kinds, { cut: ['c3'] }), l.kinds);
  ok('a list that is cut in the design as well is left alone', same(look(screen([list])).kinds, {}), look(screen([list])).kinds);
}
{
  const l = look(screen([{ type: 'frame', id: 'row', width: 'fill_container', height: 60, gap: 10, children: [{ type: 'frame', id: 'cell', width: 'fill_container', height: 60, fill: '#333333', children: [text('long', 'A very long title that needs plenty of room')] }, box('fix', 0, 0, 400, 60)] }], { layout: 'vertical' }));
  ok('text that spills out of its space', same(l.kinds, { text: ['long'] }), l.kinds);
  const fixed = look(screen([text('t', 'Many words in a small box here', { x: 20, y: 20, width: 100, height: 24, textGrowth: 'fixed-width-height' })]));
  ok('text taller than its fixed box', same(fixed.kinds, { text: ['t'] }) && fixed.problems[0].text === '1 text does not fit its space', fixed.problems);
  const squeezed = look(screen([{ type: 'frame', id: 'row', width: 'fill_container', height: 60, children: [box('fill', 0, 0, 'fill_container', 60), box('fix', 0, 0, 660, 60)] }], { layout: 'vertical', padding: [0, 10] }));
  ok('a layer squeezed to nothing', same(squeezed.kinds.gone, ['fill']), squeezed.kinds);
}
{
  const covers = [{ x: 0, y: 0, w: 47, h: 375, label: 'Notch' }, { x: 47, y: 0, w: 620, h: 58, label: 'Roblox top bar · 58' }];
  const button = (id, x, y, w, h) => ({ type: 'frame', id, name: 'CloseBtn', x, y, width: w, height: h, layout: 'none', fill: '#ff0000', children: [text(id + 'T', 'X', { x: 5, y: 5 })] });
  const l = look(screen([box('back', 0, 0, 667, 375), button('a', 300, 10, 80, 60), button('b', 10, 200, 60, 60), text('t', 'Coins', { x: 400, y: 20 }), button('c', 300, 200, 30, 30)]), phone, { covers });
  ok('buttons and text under the top bar and behind the notch, a button as one', same(l.kinds, { topbar: ['a', 't'], notch: ['b'], touch: ['c'] }), l.kinds);
  ok('nothing is covered when that is switched off', !look(screen([button('a', 300, 10, 80, 60)])).kinds.topbar);
  const pc = look(screen([button('c', 300, 200, 30, 30)]), { id: 'pc', name: 'PC', group: 'Computer', w: 1280, h: 720 });
  ok('a mouse can press a small button', same(pc.kinds, {}), pc.kinds);
}
{
  const doc = screen([box('far', 1700, 30, 100, 100), text('t', 'Shop', { x: 40, y: 200 }), { type: 'frame', id: 'b', name: 'Buy Button', x: 400, y: 400, width: 200, height: 100, layout: 'none', children: [] }]);
  const f = look(doc, phone, { fit: true });
  ok('scaled to fit: nothing goes off, small text and buttons do matter', same(f.kinds, { touch: ['b'], small: ['t'] }), f.kinds);
  ok('it is centred', Math.abs(m.fitInto({ w: 1920, h: 1080 }, { w: 960, h: 600 }).y - 30) < 0.01 && m.fitInto({ w: 1920, h: 1080 }, { w: 960, h: 600 }).x === 0);
}
for (const [name, want] of [['PlayButton', true], ['btn_close', true], ['Button / Primary', true], ['Tab 2', true], ['Buttons', false], ['Button Row', false], ['Tab Bar', false], ['Background', false], ['Stable', false]])
  ok(`"${name}" ${want ? 'is' : 'is not'} a button`, m.looksPressable({ key: 'k', type: 'frame', props: { type: 'frame', id: 'k', name }, children: [] }) === want);
ok('anything with a link is one', m.looksPressable({ type: 'text', props: { link: { to: 'x' } } }));
ok('but not a link over the whole screen', same(look(screen([box('all', 0, 0, 1920, 1080, { link: { to: 'x' } })]), phone, { covers: [{ x: 0, y: 0, w: 667, h: 58, label: 'Roblox top bar · 58' }] }).kinds, {}));

// ---------- order, turning ----------
{
  const d = (id, group, w, h) => ({ id, name: id, group, w, h });
  const g = m.inOrder([d('tv', 'Console', 1920, 1080), d('big', 'Phone', 956, 440), d('pc', 'Computer', 1920, 1080), d('small', 'Phone', 667, 375), d('lap', 'Computer', 1366, 768)]);
  ok('phones first, the smallest screen first', same(g.map(x => x.devices.map(y => y.id)), [['small', 'big'], ['lap', 'pc'], ['tv']]), g);
  ok('phones turn, computers do not', same(m.sizeOn(phone, true), { w: 375, h: 667 }) && same(m.sizeOn(d('pc', 'Computer', 1920, 1080), true), { w: 1920, h: 1080 }));
}

// ---------- making a copy ----------
{
  const doc = docOf(
    [
      { type: 'frame', id: 'btn', name: 'Buy', reusable: true, width: 200, height: 60, padding: '$pad', fill: '#fff', children: [text('lbl', 'Buy')] },
      { type: 'frame', id: 'shop', name: 'Shop', x: 0, y: 0, width: 1920, height: 1080, layout: 'none', children: [{ type: 'ref', id: 'i', ref: 'btn', x: 960, y: 540 }] },
    ],
    { variables: { pad: { type: 'number', value: 12 } } },
  );
  const ids = m.allIds(doc);
  const to = { device: phone, size: { w: 667, h: 375 }, portrait: false, x: 2000, y: 0 };
  const a = m.deviceCopy(doc.children[1], to, new Set(ids));
  ok('a copy at the device size, still using the component', a.width === 667 && a.height === 375 && a.robloxDevice === 'p' && a.name === 'Shop · Phone' && a.children[0].type === 'ref' && a.children[0].ref === 'btn' && !ids.has(a.id), a);
  const n = treeOf(doc).byKey.get('shop');
  const b = m.deviceCopy(doc.children[1], { ...to, size: { w: 960, h: 600 } }, new Set(ids), { root: n, doc, design: { w: 1920, h: 1080 } });
  const inner = b.children[0], buy = inner.children[0], label = buy.children[0];
  ok('scaled to fit: a frame of the device size around the smaller design', b.width === 960 && b.height === 600 && same([inner.x, inner.y, inner.width, inner.height], [0, 30, 960, 540]), inner);
  ok('everything in it is smaller, inside components as well', buy.type === 'frame' && same([buy.x, buy.y, buy.width, buy.height, buy.padding], [480, 270, 100, 30, 6]) && label.fontSize === 10 && !buy.reusable, buy);
  const all = [...m.buildDocIndex({ children: [b] }).byId.keys()];
  ok('with new ids', all.length === 4 && all.every(id => !ids.has(id) && !id.includes('/')), all);
  ok('placed beside the design, clear of what is there', same(m.freeSpot({ x: 0, y: 0, w: 1920, h: 1080 }, { w: 667, h: 375 }, [{ x: 0, y: 0, w: 1920, h: 1080 }, { x: 2000, y: 0, w: 500, h: 400 }, { x: 2000, y: 2000, w: 500, h: 400 }]), { x: 2580, y: 0 }));
}

console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
