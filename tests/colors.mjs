// The colours under the colour picker (src/ui/DocColors.tsx): your colours, the colours in this design, recent ones;
// picking one in a single undo step, gradient stops, the right-click menu (select, replace everywhere, make it a
// variable), Escape, a short window, both themes. The counting itself is tested without a browser: colors-unit.mjs.
// Usage: node colors.mjs <url of any design on the dev server> [shot dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { launchOptions } from './browser.mjs';
const [, , url, shots] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const origin = new URL(url).origin;
const workspace = (await (await fetch(origin + '/api/info')).json()).workspace;
const file = path.join(workspace, '__colors.spen');
const many = Array.from({ length: 24 }, (_, i) => ({ type: 'rectangle', id: 'm' + i, x: 10 + (i % 12) * 30, y: 200 + Math.floor(i / 12) * 30, width: 20, height: 20, fill: `#${(40 + i * 8).toString(16)}80C0`.toUpperCase() }));
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    variables: { brand: { type: 'color', value: '#0A6CFF' }, ink: { type: 'color', value: '#111114' } },
    children: [
      {
        type: 'frame', id: 'cHome', name: 'Home', x: 0, y: 0, width: 400, height: 300, fill: '#FFFFFF', layout: 'none',
        children: [
          { type: 'rectangle', id: 'cA', name: 'A', x: 10, y: 10, width: 50, height: 50, fill: '#FF0000' },
          { type: 'rectangle', id: 'cB', name: 'B', x: 80, y: 10, width: 50, height: 50, fill: '#f00', stroke: '#00FF00', strokeWidth: 2 },
          { type: 'rectangle', id: 'cC', name: 'C', x: 150, y: 10, width: 50, height: 50, fill: '#00FF00', effect: { type: 'shadow', shadowType: 'outer', color: '#FF0000', offset: { x: 0, y: 4 }, blur: 8 } },
          { type: 'rectangle', id: 'cG', name: 'G', x: 220, y: 10, width: 50, height: 50, fill: { type: 'gradient', gradientType: 'linear', rotation: 90, colors: [{ color: '#000000', position: 0 }, { color: '#FFFFFF', position: 1 }] } },
          { type: 'text', id: 'cT', name: 'T', x: 10, y: 100, content: 'Hello', fontSize: 24, fill: '$brand' },
          ...many,
        ],
      },
    ],
  }),
);

const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 1000 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.evaluateOnNewDocument(() => localStorage.removeItem('pen.recentColors'));
await page.goto(`${origin}/?file=__colors.spen`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
const S = (fn, ...a) => page.evaluate(fn, ...a);
const node = id => S(id => {
  const f = l => { for (const n of l) { if (n.id === id) return n; const c = n.children && f(n.children); if (c) return c; } };
  return JSON.parse(JSON.stringify(f(window.__penStore.getState().doc.children) ?? null));
}, id);
const steps = () => S(() => window.__penStore.getState().past.length);
const undo = () => S(() => window.__penStore.getState().undo());
const shot = name => (shots ? page.screenshot({ path: path.join(shots, `colors-${name}.png`) }) : null);
/** Selects a layer and opens the picker of its nth colour in the design panel (0: the fill). */
const openPicker = async (id, nth = 0) => {
  await page.keyboard.press('Escape');
  await S(() => window.__penStore.getState().select([]));
  await sleep(100);
  await S(id => window.__penStore.getState().select([id]), id);
  await sleep(250);
  const b = (await page.$$('.right-panel .swatch-btn'))[nth];
  await b.click();
  await page.waitForSelector('.paint-pop');
  await sleep(150);
};
const swatch = color => page.$(`.dc-swatch[title^="${color}"]`);
const colors = () => S(() => [...document.querySelectorAll('.dc-group')].map(g => ({ head: g.querySelector('.sub-label').textContent, list: [...g.querySelectorAll('.dc-swatch, .var-item')].map(b => b.title.split(',')[0]) })));
const menuItem = async text => {
  const items = await page.$$('.menu .menu-item');
  for (const i of items) if ((await i.evaluate(e => e.textContent)).startsWith(text)) return i;
  return null;
};
const inWindow = () => S(() => { const r = document.querySelector('.paint-pop').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight, scrolls: document.querySelector('.paint-pop').scrollHeight > document.querySelector('.paint-pop').clientHeight + 1 }; });

try {
  // 1. What it lists.
  await openPicker('cA');
  const lists = await colors();
  ok('your colours, then the design\'s, most used first', lists[0]?.head === 'Your colours' && lists[0].list.join() === 'brand,ink' && lists[1]?.head === 'In this design' && lists[1].list[0] === '#FF0000' && lists[1].list[1] === '#00FF00', JSON.stringify(lists).slice(0, 200));
  ok('two rows, and a button for the rest', lists[1].list.length === 16);
  await shot('dark');
  await (await page.$('.dc-all')).click();
  await sleep(100);
  ok('Show all shows them all', (await colors())[1].list.length === 28, String((await colors())[1].list.length));
  await (await page.$('.dc-all')).click();
  await (await swatch('#FF0000')).hover();
  await sleep(50);
  ok('hover says the colour and how many layers', (await colors())[1].head === '#FF0000 · 3 layers', (await colors())[1].head);
  const w = await inWindow();
  ok('the picker is on the screen', w.top >= 0 && w.bottom <= w.h, JSON.stringify(w));

  // 2. Picking: one undo step each, however fast.
  const before = await steps();
  await (await swatch('#00FF00')).click();
  await page.click('.var-item');
  await sleep(100);
  ok('a colour of the design and a variable (as a variable)', (await node('cA')).fill === '$brand');
  ok('each pick is a step of its own', (await steps()) === before + 2, `${(await steps()) - before}`);
  await undo();
  ok('undo goes back one pick', (await node('cA')).fill === '#00FF00');
  await undo();
  ok('and then to the start', (await node('cA')).fill === '#FF0000');

  // 3. Recent: added when a drag ends, not on the way.
  const box = await (await page.$('.sv-box')).boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 20 + i * 12, box.y + 20 + i * 5);
  const during = await S(() => JSON.parse(localStorage.getItem('pen.recentColors') ?? '[]'));
  await page.mouse.up();
  await sleep(100);
  const after = await S(() => JSON.parse(localStorage.getItem('pen.recentColors') ?? '[]'));
  const dragged = (await node('cA')).fill;
  ok('recent: one colour per drag', during.length === 1 && after.length === 2 && after[0] === dragged, JSON.stringify({ during, after, dragged }));
  await undo();
  await sleep(600);
  ok('the drag was one step', (await node('cA')).fill === '#FF0000', (await node('cA')).fill);
  await openPicker('cC');
  const rec = (await colors()).find(g => g.head === 'Recent');
  ok('recent: there for the next layer', rec?.list[0] === after[0], JSON.stringify(rec));

  // 4. Gradient: the selected stop.
  await openPicker('cG');
  const stops = await page.$$('.grad-stop');
  await stops[1].click();
  await sleep(100);
  await (await swatch('#FF0000')).click();
  await sleep(100);
  const g = await node('cG');
  ok('gradient: goes to the selected stop', g.fill.colors[1].color === '#FF0000' && g.fill.colors[0].color === '#000000', JSON.stringify(g.fill.colors));
  await undo();

  // 5. The right-click menu.
  await openPicker('cA');
  await (await swatch('#FF0000')).click({ button: 'right' });
  await sleep(150);
  const items = await S(() => [...document.querySelectorAll('.menu .menu-item, .menu .menu-head')].map(e => e.textContent));
  const onTop = await S(() => { const r = document.querySelector('.menu .menu-item').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 10, r.top + 10)?.closest('.menu'); });
  ok('right-click: a menu over the picker', onTop && items.join('|') === '#FF0000 · 3 layers|Select layers using it|Replace everywhere…|Make it a variable…', items.join('|'));
  await shot('menu');
  await page.keyboard.press('Escape');
  await sleep(100);
  ok('Escape closes the menu only', await S(() => !document.querySelector('.menu') && !!document.querySelector('.paint-pop')));

  await (await swatch('#FF0000')).click({ button: 'right' });
  await sleep(150);
  await (await menuItem('Replace everywhere')).click();
  await sleep(150);
  ok('replace: the form takes the picker\'s place, its button waits for a new colour', await S(() => !!document.querySelector('.dc-box') && document.querySelector('.dc-primary').disabled));
  await page.keyboard.press('Escape');
  await sleep(100);
  ok('Escape goes back to the picker', await S(() => !document.querySelector('.dc-box') && !!document.querySelector('.paint-pop .sv-box')));
  await (await swatch('#FF0000')).click({ button: 'right' });
  await sleep(150);
  await (await menuItem('Replace everywhere')).click();
  await sleep(150);
  await page.click('.paint-pop .field input');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('123456');
  await page.keyboard.press('Enter');
  await sleep(150);
  const text = await S(() => document.querySelector('.dc-text').textContent);
  ok('replace: says what will change', text === 'Changes 3 layers.', text);
  ok('replace: nothing has changed yet', (await node('cA')).fill === '#FF0000');
  await shot('replace');
  const n0 = await steps();
  await page.click('.dc-primary');
  await sleep(200);
  const [a, b, c] = [await node('cA'), await node('cB'), await node('cC')];
  ok('replace: fill, short spelling and shadow, in one step', a.fill === '#123456' && b.fill === '#123456' && c.effect.color === '#123456' && c.fill === '#00FF00' && (await steps()) === n0 + 1, JSON.stringify([a.fill, b.fill, c.effect.color]));
  await undo();
  ok('replace: one undo brings all of it back', (await node('cA')).fill === '#FF0000' && (await node('cB')).fill === '#f00' && (await node('cC')).effect.color === '#FF0000');

  // 6. Make it a variable, from the button for the colour being edited.
  await openPicker('cA');
  await page.click('.dc-more');
  await sleep(150);
  await (await menuItem('Make it a variable')).click();
  await sleep(150);
  ok('variable: a name is suggested and selected', await S(() => document.querySelector('.dc-box input')?.value === 'red' && document.activeElement === document.querySelector('.dc-box input')));
  await shot('variable');
  await page.keyboard.type('danger');
  await page.keyboard.press('Enter');
  await sleep(200);
  ok('variable: made, and every use points at it', (await S(() => window.__penStore.getState().doc.variables.danger?.value)) === '#FF0000' && (await node('cA')).fill === '$danger' && (await node('cB')).fill === '$danger' && (await node('cC')).effect.color === '$danger');
  await undo();

  // 7. Select the layers behind a colour.
  await openPicker('cA');
  await (await swatch('#00FF00')).click({ button: 'right' });
  await sleep(150);
  await (await menuItem('Select layers')).click();
  await sleep(200);
  const sel = await S(() => window.__penStore.getState().selection);
  ok('select: a fill and a stroke, and the picker closes', sel.join() === 'cB,cC' && (await S(() => !document.querySelector('.paint-pop'))), sel.join());

  // 8. A shadow's picker offers them too; a click in the variables table opens it over the dialog.
  await openPicker('cT');
  ok('a layer on a variable shows it as chosen', await S(() => document.querySelector('.var-item.on')?.title.startsWith('brand')));
  await S(() => window.__penStore.setState({ modal: 'variables' }));
  await sleep(200);
  await (await page.$('.var-table .swatch-btn')).click();
  await sleep(200);
  ok('from the variables table: over the dialog', await S(() => { const r = document.querySelector('.paint-pop').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 30, r.top + 80)?.closest('.paint-pop'); }));
  await S(() => window.__penStore.setState({ modal: null }));

  // 9. A short window: scrolls inside.
  await page.setViewport({ width: 1000, height: 420 });
  await sleep(300);
  await openPicker('cA');
  const s = await inWindow();
  ok('a short window: on the screen, scrolls inside', s.top >= 0 && s.bottom <= s.h && s.scrolls, JSON.stringify(s));
  await S(() => { const p = document.querySelector('.paint-pop'); p.scrollTop = p.scrollHeight; });
  const vars = await S(() => document.querySelector('.dc-vars').clientHeight);
  ok('the lists are not squeezed', vars >= 56, `${vars}px for two rows`);
  await shot('short');
  await page.setViewport({ width: 1400, height: 1000 });
  await S(() => window.__penStore.setState({ uiTheme: 'light' }));
  await openPicker('cA');
  await shot('light');
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
