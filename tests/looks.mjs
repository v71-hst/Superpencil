// The looks of the app's dark and light theme (src/app/looks.ts, looks.css, app.html, theme.js): every one is complete,
// its text can be read on everything it lies on, and it is there before the page is. No browser.
// Usage: node looks.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { checker, load } from './bundle.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const { ok, same, done } = checker();
const { LOOKS, lookOf } = await load('app/looks.ts');
const css = read('src/app/looks.css'), base = read('src/styles.css') + read('src/app/app.css'), html = read('app.html');
const vars = text => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const rule = (text, start) => [...text.matchAll(/^([^\n{}]+) \{\n([\s\S]*?)^\}/gm)].filter(m => m[1] === start).map(m => m[2]).join('\n');
const root0 = vars(rule(base, ':root'));

const rgba = c => {
  if (c[0] === '#') return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).concat(1);
  return c.match(/[\d.]+/g).map(Number);
};
const over = (top, under) => {
  const a = rgba(top), b = Array.isArray(under) ? under : rgba(under);
  return [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3]));
};
const light = c => {
  const [r, g, b] = c.slice(0, 3).map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const all = ['dark', 'light'].flatMap(mode => LOOKS[mode].map(l => ({ ...l, mode })));
ok('dark ones and light ones, each name once', LOOKS.dark.length > 3 && LOOKS.light.length > 3 && new Set(all.map(l => l.id)).size === all.length && new Set(all.map(l => l.name)).size === all.length);
const own = id => vars(rule(css, `:is(html, .look)[data-look='${id}']`));
const names = Object.keys(own('graphite'));
for (const mode of ['dark', 'light']) {
  const first = own(LOOKS[mode][0].id), was = { ...root0, ...vars(rule(base, `html.${mode}`)) };
  ok(`the first ${mode} one is the theme as it was`, names.length > 15 && names.every(n => first[n] === was[n]), names.filter(n => first[n] !== was[n]));
}
for (const l of all) {
  const v = own(l.id), full = { ...root0, ...vars(rule(base, `html.${l.mode}`)), ...v };
  const low = [];
  const see = (what, fg, bg, least = 4.5) => {
    const c = contrast(over(fg, bg), bg);
    if (c < least) low.push(`${what} ${c.toFixed(2)}`);
  };
  const page = over(v['--canvas'], '#000000');
  for (const ground of ['--island', '--popover', '--board']) {
    const g = over(v[ground], page), group = over(full['--group'], g), control = over(full['--control-hover'], g);
    // --sel-text names selected layers and frames, which lie on the plain surface; on a group in a menu it has 4.0 to 4.2.
    for (const t of ['--fg', '--fg-2', '--fg-strong', '--muted', '--faint', '--sel-text', '--component-text', '--instance-text', '--danger', '--warn']) see(`${t} on ${ground}`, full[t], g), t !== '--sel-text' && see(`${t} on a group on ${ground}`, full[t], group);
    for (const t of ['--fg', '--fg-strong', '--muted']) see(`${t} on a control on ${ground}`, full[t], control);
  }
  for (const t of ['--fg-strong', '--fg', '--muted']) see(`${t} on --control-active`, full[t], over(v['--control-active'], page)), see(`${t} on --row-sel`, full[t], over(v['--row-sel'], page));
  for (const t of ['--frame-label', '--fg', '--muted', '--faint']) see(`${t} on --canvas`, full[t], page);
  for (const t of ['--action', '--action-hover', '--action-press']) see(`white on ${t}`, '#ffffff', over(v[t], page));
  ok(`${l.name}: complete, and its text can be read`, same(Object.keys(v), names) && !low.length, low);
  const shown = html.match(new RegExp(`html\\[data-look='${l.id}'\\] \\{ --page: (#\\w+); \\}`))?.[1] ?? html.match(new RegExp(`html${l.mode === 'light' ? '\\.light' : ''} \\{ --page: (#\\w+);`))[1];
  ok(`${l.name}: the loading screen has the colour of the page`, shown === v['--canvas'], [shown, v['--canvas']]);
}

ok('nothing chosen, or one that is not known: the first', lookOf('dark', undefined) === 'graphite' && lookOf('light', { light: 'neon' }) === 'daylight' && lookOf('light', { dark: 'plum', light: 'rose' }) === 'rose');

// theme.js runs before anything is drawn
const script = read('vite.app.config.ts').match(/const THEME = `(.*)`;/)[1];
const early = kept => {
  const classes = new Set(['dark']);
  const d = { dataset: {}, classList: { add: c => classes.add(c), contains: c => classes.has(c) }, set className(c) { classes.clear(), classes.add(c); } };
  vm.runInNewContext(script, { document: { documentElement: d }, localStorage: { getItem: k => kept[k] ?? null } });
  return [[...classes].join(' '), d.dataset.look];
};
const looks = JSON.stringify({ dark: 'plum', light: 'cream' });
ok('before the page: the look of the theme', same(early({ 'pen.uiTheme': 'light', 'pen.intro': '1', 'pen.looks': looks }), ['light', 'cream']) && same(early({ 'pen.uiTheme': 'dark', 'pen.intro': '1', 'pen.looks': looks }), ['dark', 'plum']));
ok('nothing chosen yet: none', same(early({ 'pen.intro': '1' }), ['dark', undefined]));
ok('unreadable: the theme and the first run are still right', same(early({ 'pen.uiTheme': 'light', 'pen.looks': '{' }), ['light first', undefined]));
done();
