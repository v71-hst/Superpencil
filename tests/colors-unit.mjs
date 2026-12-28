// The colours of a design (src/editor/docColors.ts): one spelling per colour, counting (fills, strokes, gradients,
// shadows, shader colours, changes on instances, component states), replacing one everywhere, making one a variable,
// recent colours, and how long it takes on a 40,000-layer design. No browser. Usage: node colors-unit.mjs
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.join(os.tmpdir(), `superpen-colors-entry-${process.pid}.ts`);
const out = path.join(os.tmpdir(), `superpen-colors-${process.pid}.mjs`);
const src = p => JSON.stringify(path.join(here, '..', 'src', p).replace(/\\/g, '/'));
fs.writeFileSync(entry, `export * from ${src('editor/docColors.ts')};\nexport { TreeBuilder, indexTree } from ${src('model/resolve.ts')};\nexport { produce, setAutoFreeze } from 'immer';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', target: 'es2022', outfile: out, logLevel: 'error', nodePaths: [path.join(here, '..', 'node_modules')] });
const m = await import(pathToFileURL(out).href);
fs.rmSync(entry, { force: true });
fs.rmSync(out, { force: true });
const { produce, setAutoFreeze, normalColor, colorCounts, plainColors, layersUsing, replaceColor, replaceReach, reachText, makeVariable, applyChange, variableFor, suggestName, cleanName, pushRecent, TreeBuilder, indexTree } = m;
setAutoFreeze(false); // as the editor runs it

const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want) ? '' : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
/** As the store does it: an immer edit, then the top-level layers are frozen. */
const edit = (doc, recipe) => {
  const next = produce(doc, recipe);
  for (const n of next.children) Object.freeze(n);
  return next;
};
const freeze = v => {
  if (v && typeof v === 'object') Object.values(Object.freeze(v)).forEach(freeze);
  return v;
};

// ---------- spelling ----------
eq('one spelling for the same colour', ['#FFF', '#ffffff', '#FFFFFFFF', '#ffff', 'rgb(255, 255, 255)', ' #fff '].map(normalColor), Array(6).fill('#FFFFFF'));
eq('a see-through colour keeps its alpha', ['#FF000080', '#f008', 'rgba(255,0,0,0.5)'].map(normalColor), ['#FF000080', '#FF000088', '#FF000080']);
eq('not colours', ['$brand', '', '#12', '#GGGGGG', './a.png', undefined, null, 5, {}].map(normalColor), Array(9).fill(null));

// ---------- counting ----------
const doc = freeze({
  version: '2.21',
  themes: { Mode: ['Light', 'Dark'] },
  variables: {
    brand: { type: 'color', value: '#FF0000' },
    link: { type: 'color', value: '$brand' },
    page: { type: 'color', value: [{ value: '#FFFFFF' }, { value: '#111111', theme: { Mode: 'Dark' } }] },
    gap: { type: 'number', value: 8 },
    label: { type: 'string', value: '#FF0000' },
  },
  children: [
    {
      type: 'frame', id: 'home', fill: '#FFF', stroke: { align: 'inside', thickness: 1, fill: '#f00' },
      children: [
        { type: 'rectangle', id: 'a', fill: '#FF0000', stroke: '#ff0000ff', strokeWidth: 1 }, // twice on one layer: one use
        { type: 'rectangle', id: 'b', fill: [{ type: 'color', color: '#f00', enabled: false }, { type: 'gradient', colors: [{ color: '#FF0000', position: 0 }, { color: '#00FF0000', position: 1 }] }] },
        { type: 'rectangle', id: 'c', fill: { type: 'mesh_gradient', columns: 2, rows: 2, colors: ['#FF0000', '#0000FF', '$brand', '#ffffff'] } },
        { type: 'text', id: 'd', content: '#FF0000', name: '#FF0000', fill: '$brand', effect: { type: 'shadow', color: '#00000040', offset: { x: 0, y: 4 }, blur: 8 } },
        { type: 'rectangle', id: 'e', fill: { type: 'image', url: '#FF0000' }, effect: [{ type: 'blur', radius: 4 }, { type: 'shader', url: './x.glsl', uniforms: { u_tint: '#FF0000', u_amount: 2, u_map: './p.png' } }] },
        { type: 'ref', id: 'i1', ref: 'btn', fill: '#0000FF', descendants: { 'box/t': { fill: '#FF0000' }, slot: { children: [{ type: 'rectangle', id: 'n', fill: '#FF0000' }] } } },
      ],
    },
    {
      type: 'frame', id: 'btn', reusable: true, fill: '$link',
      states: { hover: { root: { fill: '#FF0000' }, descendants: { 'box/t': { fill: '#FF0000' } } } },
      children: [
        { type: 'frame', id: 'box', children: [{ type: 'text', id: 't', content: 'Hi', fill: '#FFFFFF' }] },
        { type: 'frame', id: 'slot', children: [] },
      ],
    },
  ],
});
const reds = ['home', 'a', 'b', 'c', 'e', 'i1/box/t', 'i1/slot/n', 'btn', 't'];
eq('every place a colour can be, one use per layer', [...layersUsing(doc, ['#FF0000'])].sort(), [...reds].sort());
eq('counts', Object.fromEntries(colorCounts(doc)), { '#FFFFFF': 3, '#FF0000': 9, '#00FF0000': 1, '#0000FF': 2, $brand: 2, '#00000040': 1, $link: 1 });
eq('most used first, invisible ones left out', plainColors(doc).map(u => u.color), ['#FF0000', '#FFFFFF', '#0000FF', '#00000040']);
const tree = indexTree(new TreeBuilder().build(doc, { Mode: 'Light' }));
ok('the layers it names are the ones on the canvas', reds.every(k => tree.byKey.has(k)), reds.filter(k => !tree.byKey.has(k)).join(', '));

// ---------- replacing ----------
const theme = { Mode: 'Light' };
const count = (d, c) => colorCounts(d).get(c) ?? 0;
eq('says what will change', reachText(doc, '#FF0000', '#123456'), 'Changes 10 layers and your colour “brand”.'); // the 9, and the text that uses $brand
const swapped = edit(doc, d => applyChange(d, replaceColor(doc, '#FF0000', '#123456', theme)));
ok('replace: none of the old colour left, all of it new', count(swapped, '#FF0000') === 0 && count(swapped, '#123456') === 9, JSON.stringify(Object.fromEntries(colorCounts(swapped))));
eq('replace: a variable holding it changes too, other variables stay', swapped.variables, { ...doc.variables, brand: { type: 'color', value: '#123456' } });
const d0 = swapped.children[0].children;
ok('replace: text, names, picture addresses and other settings are left alone', d0[3].content === '#FF0000' && d0[3].name === '#FF0000' && d0[4].fill.url === '#FF0000' && d0[4].effect[1].uniforms.u_map === './p.png' && d0[1].fill[0].enabled === false && d0[1].fill[1].colors[1].color === '#00FF0000');
ok('replace: states and changes on instances', swapped.children[1].states.hover.root.fill === '#123456' && swapped.children[1].states.hover.descendants['box/t'].fill === '#123456' && d0[5].descendants['box/t'].fill === '#123456' && d0[5].descendants.slot.children[0].fill === '#123456');
ok('replace: what did not change is the same object', swapped.children[0].children[3] === doc.children[0].children[3] && swapped.children[1].children === doc.children[1].children);
const back = edit(swapped, d => applyChange(d, replaceColor(swapped, '#123456', '#FF0000', theme)));
ok('replace: and back again gives the same design', JSON.stringify(colorCounts(back).get('#FF0000')) === '9' && back.variables.brand.value === '#FF0000');
const untouched = edit(doc, d => applyChange(d, replaceColor(doc, '#ABCDEF', '#000000', theme)));
ok('replace: a colour that is not there changes nothing', untouched === doc);

const toVar = edit(doc, d => applyChange(d, replaceColor(doc, '#FF0000', '$link', theme)));
ok('colour to variable: layers point at it, variables keep their values', count(toVar, '#FF0000') === 0 && count(toVar, '$link') === 9 && toVar.variables === doc.variables, JSON.stringify(Object.fromEntries(colorCounts(toVar)))); // btn had $link already: 9 layers in all
eq('colour to variable: says so', reachText(doc, '#FF0000', '$link'), 'Changes 9 layers to your colour “link”.');
const varHex = replaceColor(doc, '$brand', '#00AA00', theme);
ok('variable to colour: only its value changes', varHex.roots.length === 0 && varHex.variables.brand.value === '#00AA00');
eq('variable to colour: counts the layers that follow it through another variable', replaceReach(doc, '$brand', '#00AA00'), { layers: 3, variables: ['brand'], otherThemes: false });
eq('a themed variable changes for the theme being looked at', [replaceColor(doc, '$page', '#EEEEEE', { Mode: 'Light' }), replaceColor(doc, '$page', '#222222', { Mode: 'Dark' })].map(c => c.variables.page.value.map(v => v.value)), [['#EEEEEE', '#111111'], ['#FFFFFF', '#222222']]);
eq('a themed variable: says other themes stay', reachText(doc, '$page', '#EEEEEE'), 'Changes your colour “page”. No layers use it yet. Other themes keep their own.');
const inTheme = replaceColor(doc, '#111111', '#333333', theme);
ok('a colour inside one theme of a variable is replaced there', inTheme.variables.page.value[1].value === '#333333' && inTheme.variables.page.value[0].value === '#FFFFFF');
const varVar = edit(doc, d => applyChange(d, replaceColor(doc, '$brand', '$page', theme)));
ok('variable to variable: layers move over', count(varVar, '$brand') === 0 && count(varVar, '$page') === 2 && varVar.variables === doc.variables);

// ---------- make it a variable ----------
const named = edit(doc, d => applyChange(d, makeVariable(doc, '#0000FF', 'accent')));
ok('make it a variable: added, and every use points at it', named.variables.accent.value === '#0000FF' && named.variables.accent.type === 'color' && count(named, '#0000FF') === 0 && count(named, '$accent') === 2 && named.children[0].children[5].fill === '$accent' && named.variables.brand === doc.variables.brand);
const resolved = indexTree(new TreeBuilder().build(named, theme)).byKey.get('i1').props.fill;
ok('make it a variable: the instance now has the variable', resolved === '$accent', resolved);
const noVars = { version: '2.21', children: [{ type: 'rectangle', id: 'x', fill: '#ABC' }] };
eq('make it a variable: works in a design without any', edit(noVars, d => applyChange(d, makeVariable(noVars, '#AABBCC', 'sky'))), { version: '2.21', children: [{ type: 'rectangle', id: 'x', fill: '$sky' }], variables: { sky: { type: 'color', value: '#AABBCC' } } });
eq('finds the variable that already has a colour', [variableFor(doc, '#FF0000'), variableFor(doc, '#0000FF'), variableFor(doc, '#FFFFFF')], ['brand', null, null]);
eq('names suggested', ['#FF0000', '#FFFFFF', '#000000', '#808080', '#0A6CFF', '#0B1E4B', '#FFE0E0', '#22C55E'].map(c => suggestName(noVars, c)), ['red', 'white', 'black', 'gray', 'blue', 'dark-blue', 'light-red', 'green']);
eq('a taken name gets a number', suggestName({ ...noVars, variables: { red: {}, 'red-2': {} } }, '#F00'), 'red-3');
eq('names are made usable', ['$brand', ' my colour ', 'a:b', '$'].map(cleanName), ['brand', 'my colour', 'a-b', '']);

// ---------- recent ----------
let r = [];
for (const c of ['#f00', '#0f0', '#00f', '#ff0', '#f0f', '#0ff', '#111', '#222', '#333']) r = pushRecent(r, c);
eq('recent: the last eight, newest first', r, ['#333333', '#222222', '#111111', '#00FFFF', '#FF00FF', '#FFFF00', '#0000FF', '#00FF00']);
eq('recent: picked again, moves to the front once', pushRecent(r, '#00F').slice(0, 3), ['#0000FF', '#333333', '#222222']);
eq('recent: trying opacities keeps one', pushRecent(pushRecent(['#FF0000'], '#FF000080'), '#FF000040'), ['#FF000040']);
ok('recent: variables and nonsense are not kept', pushRecent(r, '$brand') === r && pushRecent(r, 'red') === r && pushRecent(r, '#333') === r);

// ---------- 40,000 layers ----------
const palette = Array.from({ length: 60 }, (_, i) => '#' + ((i * 263167 + 1118481) % 16777216).toString(16).padStart(6, '0'));
let id = 0;
const layer = i => ({
  type: i % 3 ? 'rectangle' : 'text', id: 'n' + id++, name: 'Layer', x: i, y: i, width: 40, height: 40,
  fill: i % 7 ? palette[i % 60] : { type: 'gradient', gradientType: 'linear', colors: [{ color: palette[i % 60], position: 0 }, { color: '#FFFFFF', position: 1 }] },
  ...(i % 4 ? {} : { stroke: palette[(i * 7) % 60], strokeWidth: 1 }),
  ...(i % 5 ? {} : { effect: { type: 'shadow', color: '#00000040', offset: { x: 0, y: 2 }, blur: 4 } }),
});
const bigDoc = () => ({ version: '2.21', variables: {}, children: Array.from({ length: 100 }, (_, f) => ({ type: 'frame', id: 'f' + f + '_' + id, fill: '#FFFFFF', children: Array.from({ length: 20 }, (_, g) => ({ type: 'frame', id: 'g' + id++, layout: 'none', children: Array.from({ length: 19 }, (_, i) => layer(f * 31 + g * 19 + i)) })) })) });
const time = f => {
  const t = performance.now();
  const v = f();
  return [performance.now() - t, v];
};
const median = l => l.sort((a, b) => a - b)[l.length >> 1];
const cold = bigDoc();
const coldTime = time(() => colorCounts(cold))[0]; // before the engine has got used to this code: the first open of a session
const firsts = [], agains = [], cached = [], replaces = [];
let big, uses;
for (let i = 0; i < 7; i++) {
  big = bigDoc();
  const [t1, c] = time(() => colorCounts(big));
  uses = c;
  firsts.push(t1);
  cached.push(time(() => plainColors(big))[0]);
  const next = edit(big, d => void (d.children[50].children[3].children[2].fill = '#123456'));
  agains.push(time(() => colorCounts(next))[0]);
  if (colorCounts(next).get('#123456') !== 1) ok('counted again after an edit', false);
  const [t4, after] = time(() => edit(next, d => applyChange(d, replaceColor(next, normalColor(palette[5]), '#ABCDEF', theme))));
  replaces.push(t4);
  if (colorCounts(after).get('#ABCDEF') !== colorCounts(next).get(normalColor(palette[5]))) ok('replaced as many as there were', false);
}
const layers = 100 + 2000 + 38000;
{
  const doc = { version: '2.21', variables: { size: { type: 'number', value: 4 } }, children: [{ type: 'script', id: 's', inputs: { color: '#FF0000', other: '$brand', count: '#100', label: 'red', n: 3 } }] };
  const next = edit(doc, d => applyChange(d, replaceColor(doc, '#FF0000', '#00FF00', {})));
  eq("a script's colour settings count and change; what may be a number does not", [colorCounts(doc).get('#FF0000'), colorCounts(doc).get('$brand'), colorCounts(doc).has('#110000'), next.children[0].inputs], [1, 1, false, { color: '#00FF00', other: '$brand', count: '#100', label: 'red', n: 3 }]);
}
ok(`first count of ${layers} layers`, median(firsts) < 150, `${coldTime.toFixed(1)} ms the very first time, then ${median(firsts).toFixed(1)} ms; ${uses.size} colours`);
ok('count again after one edit walks only what changed', median(agains) < 8, `${median(agains).toFixed(2)} ms`);
ok('asking again is free', median(cached) < 1, `${median(cached).toFixed(3)} ms`);
ok('replace a colour across it', median(replaces) < 150, `${median(replaces).toFixed(1)} ms, one edit`);
