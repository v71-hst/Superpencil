// Export everything without a browser: what is offered (src/editor/exportAll.ts: icons, pictures, components, screens),
// file names (safe on Windows, collisions numbered), the plan of sizes, and writing into the picked folder
// (extension/exportFolder.ts: nothing outside it, nothing replaced without being asked).
// Usage: node export-unit.mjs     (Node 22.18+ or 24: imports the .ts files as they are)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanSettings, collect, DEFAULTS, indexText, overRoblox, pixelsOf, plainReason, planFiles, safeName, tickedAtFirst } from '../src/editor/exportAll.ts';
import { existingIn, isFolder, placeIn, recentExport, rememberFolder, safeParts, writeExport } from '../extension/exportFolder.ts';

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
};
const eq = (name, have, want) => ok(name, JSON.stringify(have) === JSON.stringify(want), JSON.stringify(have) === JSON.stringify(want) ? '' : `got ${JSON.stringify(have)}, want ${JSON.stringify(want)}`);

// ---------- what is offered ----------
let id = 0;
const node = (type, props = {}, children = [], more = {}) => ({ key: props.id ?? `n${++id}`, type, props: { x: 0, y: 0, width: 24, height: 24, ...props }, children, isComponent: !!props.reusable, ...more });
const frame = (props, children, more) => node('frame', props, children, more);
const shape = (props = {}) => node('path', props);
const none = () => null;
const names = (items, group) => items.filter(i => i.group === group).map(i => i.name);

const photo = { type: 'image', url: './images/a.png' };
const screen = frame({ id: 'home', name: 'Home', width: 800, height: 600, layout: 'none' }, [
  node('icon', { icon: 'heart' }),
  node('icon', { icon: 'heart', x: 90 }),
  node('icon', { icon: 'star' }),
  node('rectangle', { name: 'Photo', fill: photo }),
  node('rectangle', { name: 'Photo again', fill: [photo], enabled: false }),
  node('rectangle', { name: 'Plain box' }),
  node('text', { content: 'Hello' }),
  node('group', { name: 'Crown' }, [shape(), node('ellipse'), node('group', {}, [shape()])]),
  node('group', {}, [shape()]),
  node('group', { name: 'Labelled' }, [shape(), node('text', { content: 'x' })]),
  frame({ name: 'Copy of a button', width: 90 }, [shape()], { instanceOf: 'btn' }),
  frame({ name: 'Mask', mask: true }, [shape({ name: 'Inside mask' })]),
]);
const sheet = frame({ name: 'Icon sheet', width: 600, height: 300, layout: 'none' }, [
  node('group', { name: 'Coin', x: 0, width: 60, height: 60 }, [shape(), shape()]),
  node('group', { name: 'Gem', x: 100, width: 60, height: 60 }, [shape()]),
]);
const face = frame({ name: 'Face', width: 600, height: 600, layout: 'none' }, [
  node('group', { name: 'Head', width: 600, height: 600 }, [shape()]),
  node('group', { name: 'Eyes', x: 100, y: 100, width: 300, height: 80 }, [shape(), shape()]),
]);
const button = frame({ id: 'btn', name: 'Button', reusable: true, width: 200, height: 48 }, [node('icon', { icon: 'coins' }), node('text', { content: 'Buy' })]);
const logo = frame({ id: 'logo', name: 'Logo', reusable: true }, [shape({ name: 'Letter' })]);
const badge = frame({ name: 'New badge', width: 80, height: 24 }, [node('text', { content: 'NEW' })]);
const roots = [screen, sheet, face, button, logo, badge, frame({ name: 'Empty' }, []), node('note', { name: 'A note' })];
const items = collect(roots, [], none);
eq('screens are the large top-level frames', names(items, 'screens'), ['Home', 'Icon sheet']);
eq('components are offered as they are', names(items, 'components'), ['Button', 'Logo']);
eq('icons once each, pictures, named drawings, an icon sheet taken apart, one drawing kept whole', names(items, 'icons'), ['heart', 'star', 'Photo', 'Crown', 'Coin', 'Gem', 'Face', 'coins', 'New badge']);
ok('a layer is in one group only', new Set(items.map(i => i.key)).size === items.length);
eq('ticked at first: the assets, not the screens', items.filter(tickedAtFirst(items)).filter(i => i.group === 'screens').length, 0);
const onlyScreens = collect([frame({ name: 'Only', width: 900, height: 500 }, [node('text', { content: 'x' })])], [], none);
ok('with nothing but screens, those are ticked', onlyScreens.length === 1 && tickedAtFirst(onlyScreens)(onlyScreens[0]));
const sel = collect(roots, ['home', 'btn'], none);
eq('several selected layers come first and are not repeated', [names(sel, 'selected'), names(sel, 'screens'), names(sel, 'components')], [['Home', 'Button'], ['Icon sheet'], ['Logo']]);
eq('and only they are ticked', sel.filter(tickedAtFirst(sel)).map(i => i.name), ['Home', 'Button']);
ok('one selected layer changes nothing', names(collect(roots, ['home'], none), 'selected').length === 0);

// ---------- names ----------
const bad = ['Icons/Arrow', 'a\\b', 'C:\\Windows', '../../up', '..', '.', '', '   ', 'CON', 'con.png', 'Aux', 'COM1', 'lpt9.x', 'name.', 'name ', 'tab\there', 'line\nbreak', '<b>"what?"*|', '\u202Egnp.exe', '-', '💎 Gem', 'Été', 'x'.repeat(300), '💎'.repeat(200), 'nul .txt', '.hidden', '\u0000'];
const wrong = bad.filter(n => !safeParts(`${safeName(n)}.png`));
ok('every layer name becomes a file name the extension accepts', !wrong.length, wrong.map(n => JSON.stringify(n)).join(', '));
eq('readable names stay readable', ['Shop icon', 'Icons/Arrow', '💎 Gem', 'Été', '../../up'].map(n => safeName(n)), ['Shop icon', 'Icons-Arrow', '💎 Gem', 'Été', 'up']);
eq('Windows device names and empty names', ['CON', 'aux.old', 'Console', '', '...'].map(n => safeName(n)), ['_CON', '_aux.old', 'Console', 'Layer', 'Layer']);
ok('long names are cut, never through a character', [...safeName('💎'.repeat(200))].length === 80 && !/[\ud800-\udbff]$/.test(safeName('💎'.repeat(200))));

// ---------- the plan ----------
const list = (...ns) => ns.map((name, i) => ({ key: `k${i}`, name, group: 'icons' }));
const box = () => ({ w: 100, h: 50 });
const plan = (its, s, size = box) => planFiles(its, { ...DEFAULTS, ...s }, size);
const paths = fs => fs.map(f => f.path);
eq('sizes in the names', paths(plan(list('Coin'), { scales: [1, 2, 4], roblox: true })), ['Coin.png', 'Coin@2x.png', 'Coin@4x.png', 'Coin@1024px.png']);
eq('a longest side alone needs no size in the name', paths(plan(list('Coin'), { scales: [], custom: true, side: 256 })), ['Coin.png']);
eq('1024 asked for twice is made once', paths(plan(list('Coin'), { scales: [], custom: true, side: 1024, roblox: true })), ['Coin.png']);
eq('same names are numbered, upper and lower case alike, the same number at every size', paths(plan(list('Icon', 'icon', 'Icon'), { scales: [1, 2] })), ['Icon.png', 'Icon@2x.png', 'icon-2.png', 'icon-2@2x.png', 'Icon-3.png', 'Icon-3@2x.png']);
eq('a layer called like a size does not collide', paths(plan(list('Icon', 'Icon@2x', 'Icon-2', 'Icon'), { scales: [1, 2] })), ['Icon.png', 'Icon@2x.png', 'Icon@2x-2.png', 'Icon@2x-2@2x.png', 'Icon-2.png', 'Icon-2@2x.png', 'Icon-3.png', 'Icon-3@2x.png']);
const mixed = [{ key: 'a', name: 'Shop', group: 'icons' }, { key: 'b', name: 'Shop', group: 'screens' }];
eq('folders per group, each with its own names', paths(plan(mixed, { folders: true, prefix: 'ui_' })), ['Icons and pictures/ui_Shop.png', 'Screens/ui_Shop.png']);
eq('a prefix cannot leave the folder', paths(plan(list('Shop'), { prefix: '../..\\C:' })), ['CShop.png']);
eq('SVG: one file each, whatever the sizes', paths(plan(list('Coin', 'Gem'), { format: 'svg', scales: [1, 2], roblox: true })), ['Coin.svg', 'Gem.svg']);
eq('no size chosen: nothing to make', plan(list('Coin'), { scales: [] }).length, 0);
const many = plan(list(...Array(5000).fill('Vector')), { scales: [1, 2] });
ok('5000 layers with one name: 10000 different files', new Set(paths(many).map(p => p.toLowerCase())).size === 10000);
ok('every planned path is accepted by the extension', paths([...many.slice(0, 50), ...plan(bad.map((name, i) => ({ key: `b${i}`, name, group: 'icons' })), { folders: true, scales: [1, 3], prefix: 'con' })]).every(p => safeParts(p)));

eq('pixels at a scale', pixelsOf({ w: 100, h: 50 }, { scale: 3 }, false), { width: 300, height: 150, reduced: false });
eq('pixels at a longest side, up and down', [pixelsOf({ w: 100, h: 50 }, { side: 1024 }, false).height, pixelsOf({ w: 4000, h: 2000 }, { side: 1024 }, false).width], [512, 1024]);
eq('square', pixelsOf({ w: 100, h: 50 }, { scale: 2 }, true), { width: 200, height: 200, reduced: false });
eq('never larger than 8192', pixelsOf({ w: 4000, h: 1000 }, { scale: 4 }, false), { width: 8192, height: 2048, reduced: true });
const sq = plan([{ key: 'a', name: 'I', group: 'icons' }, { key: 'b', name: 'S', group: 'screens' }], { square: true });
eq('square is for artwork, screens keep their shape', sq.map(f => [f.width, f.height]), [[100, 100], [100, 50]]);
eq('larger than Roblox takes', plan(list('A'), { scales: [1, 2, 4], roblox: true }, () => ({ w: 512, h: 512 })).map(overRoblox), [false, false, true, false]);
eq('odd stored settings become the defaults', cleanSettings({ format: 'exe', scales: ['x', 2, 9], side: -4, prefix: 5, square: 'yes' }), { ...DEFAULTS, scales: [2] });
ok('nothing stored: PNG at 1x', JSON.stringify(cleanSettings(null)) === JSON.stringify(DEFAULTS));
const index = JSON.parse(indexText('a.spen', plan(list('Coin'), { scales: [2] })));
eq('the list of files', index.pictures[0], { file: 'Coin@2x.png', layer: 'Coin', id: 'k0', group: 'Icons and pictures', width: 200, height: 100 });
eq('reasons in plain words', ['layer "x" is not laid out (it may be hidden: enabled false)', 'layer "x" has no size', 'no layer "x"', 'could not make a drawing surface', 'odd'].map(plainReason), ['It is hidden.', 'There is nothing in it to draw.', 'It is not in the design any more.', 'It is too large to make at this size.', 'Odd.']);

// ---------- writing ----------
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pen-export-'));
const folder = path.join(home, 'picked');
const outside = path.join(home, 'outside');
fs.mkdirSync(folder);
fs.mkdirSync(outside);
try {
  const evil = ['../outside/a.png', '..', '.', '', '/a.png', '//server/a.png', 'C:/a.png', 'C:a.png', 'a\\..\\..\\b.png', 'x/../../a.png', 'x/./a.png', 'a//b.png', 'a.png/', 'NUL.png', 'x/con/a.png', 'COM1.svg', 'a.png.', 'a.png ', 'a.png:stream', 'a\u0000.png', 'a*.png', null, 5, {}, ['a.png'], 'a/'.repeat(9) + 'a.png', 'x'.repeat(500)];
  const let_ = evil.filter(p => placeIn(folder, p) !== null || !('error' in writeExport(folder, p, Buffer.from('x'), true)));
  ok('names that lead anywhere else are refused', !let_.length, let_.map(p => JSON.stringify(p)).join(', '));
  ok('only pictures and the list can be written', ['a.exe', 'a.bat', 'a.js', 'a', 'a.png.lnk'].every(p => 'error' in writeExport(folder, p, Buffer.from('x'), true)));
  ok('nothing was written by any of that', !fs.readdirSync(folder).length && !fs.readdirSync(outside).length && fs.readdirSync(home).length === 2, fs.readdirSync(home).join());
  const one = writeExport(folder, 'Icons/Coin@2x.png', Buffer.from('one'), false);
  ok('a picture is written, its group folder made', one.ok && fs.readFileSync(path.join(folder, 'Icons', 'Coin@2x.png'), 'utf8') === 'one', JSON.stringify(one));
  ok('the file watcher can tell it is a new export', recentExport(path.join(folder, 'Icons', 'Coin@2x.png')) && !recentExport(path.join(folder, 'other.png')));
  ok('not replaced without being asked', writeExport(folder, 'Icons/Coin@2x.png', Buffer.from('two'), false).exists === true && fs.readFileSync(path.join(folder, 'Icons', 'Coin@2x.png'), 'utf8') === 'one');
  ok('replaced when asked', writeExport(folder, 'Icons/Coin@2x.png', Buffer.from('two'), true).ok && fs.readFileSync(path.join(folder, 'Icons', 'Coin@2x.png'), 'utf8') === 'two');
  ok('and the file watcher can tell that too', recentExport(path.join(folder, 'Icons', 'Coin@2x.png')) === 'replaced');
  eq('which files are already there', existingIn(folder, ['Icons/Coin@2x.png', 'Icons/Gem.png', '../outside', null]), ['Icons/Coin@2x.png']);
  fs.mkdirSync(path.join(folder, 'dir.png'));
  ok('a folder with the file name is an error, not a crash', 'error' in writeExport(folder, 'dir.png', Buffer.from('x'), true));
  let linked = true;
  try {
    // A junction needs no rights on Windows.
    fs.symlinkSync(outside, path.join(folder, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  } catch {
    linked = false;
  }
  if (linked) ok('a link out of the folder is not followed', 'error' in writeExport(folder, 'link/a.png', Buffer.from('x'), true) && !fs.readdirSync(outside).length);
  else console.log('SKIP links cannot be made here');
  const gone = writeExport(path.join(home, 'gone'), 'a.png', Buffer.from('x'), true);
  ok('a folder that is gone stops the export', gone.stop === true && !fs.existsSync(path.join(home, 'gone')) && !isFolder(path.join(home, 'gone')) && !isFolder(undefined));
  let all = {};
  for (let i = 0; i < 150; i++) all = rememberFolder(all, `d${i}`, `f${i}`);
  all = rememberFolder(all, 'd60', 'new');
  ok('folders are remembered for the last 100 designs', Object.keys(all).length === 100 && all.d60 === 'new' && Object.keys(all).at(-1) === 'd60' && !all.d10);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exitCode = fail ? 1 : 0;
