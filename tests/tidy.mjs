// Tidy up in the editor: the panel's section, the keys, one undo step, even spacing, and "Make auto layout".
// (Where things go is checked without a browser in tidy-unit.mjs.)
// Usage: node tidy.mjs <url of any design on the dev server>     (dev server: imports /src)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { launchOptions } from './browser.mjs';
const [, , url] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info !== '' ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const origin = new URL(url).origin;
const workspace = (await (await fetch(origin + '/api/info')).json()).workspace;
const file = path.join(workspace, '__tidy.spen');
const rect = (id, x, y, w = 100, h = 40) => ({ type: 'rectangle', id, name: id, x, y, width: w, height: h, fill: '#3366FF' });
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      { type: 'frame', id: 'home', name: 'Home', x: 0, y: 0, width: 800, height: 600, fill: '#FFFFFF', layout: 'none', children: [rect('b', 133, 24), rect('a', 20, 20), rect('c', 242, 14), rect('g1', 20, 200), rect('g2', 136, 204), rect('g3', 22, 256), rect('g4', 135, 255)] },
      {
        type: 'frame', id: 'more', name: 'More', x: 0, y: 800, width: 800, height: 600, fill: '#FFFFFF', layout: 'none',
        children: [
          ...['p', 'q'].map((id, i) => ({ type: 'group', id, name: id, x: 20 + i * 160, y: 20, children: [{ ...rect(id + 'i', 10, 0, 32, 32) }, { type: 'text', id: id + 't', x: 50, y: 6, content: 'A longer label', fontFamily: 'Inter', fontSize: 14, fill: '#111111' }] })),
          rect('bg', 20, 200, 300, 200),
          rect('on', 40, 220),
        ],
      },
      { type: 'frame', id: 'flow', name: 'Flow', x: 1000, y: 0, width: 400, height: 100, gap: 10, children: [rect('f1', 0, 0), rect('f2', 0, 0)] },
    ],
  }),
);
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
try {
  await page.goto(`${origin}/?file=__tidy.spen`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
  await sleep(1500);
  const kids = i => page.evaluate(i => JSON.parse(JSON.stringify(window.__penStore.getState().doc.children[i].children)), i);
  const select = ids => page.evaluate(ids => window.__penStore.getState().select(ids), ids).then(() => sleep(150));
  const at = (l, id) => l.find(n => n.id === id);
  const button = text => page.evaluate(t => [...document.querySelectorAll('.right-panel .rp-btn')].find(b => b.textContent.includes(t))?.click() ?? 'none', text).then(() => sleep(150));

  await select(['a', 'b', 'c']);
  await button('Tidy up');
  let k = await kids(0);
  ok('Tidy up makes a straight row', at(k, 'a').y === at(k, 'b').y && at(k, 'b').y === at(k, 'c').y && at(k, 'c').x - at(k, 'b').x === at(k, 'b').x - at(k, 'a').x, JSON.stringify(['a', 'b', 'c'].map(i => [at(k, i).x, at(k, i).y])));
  await page.evaluate(() => window.__penStore.getState().undo());
  k = await kids(0);
  ok('one undo puts them back', at(k, 'b').x === 133 && at(k, 'b').y === 24 && at(k, 'c').y === 14);

  await select(['g1', 'g2', 'g3', 'g4']);
  await page.evaluate(() => document.getElementById('pen-canvas')?.focus());
  await page.keyboard.down('Control'), await page.keyboard.down('Alt'), await page.keyboard.press('t'), await page.keyboard.up('Alt'), await page.keyboard.up('Control');
  await sleep(150);
  k = await kids(0);
  ok('Ctrl+Alt+T makes a grid', at(k, 'g1').x === at(k, 'g3').x && at(k, 'g2').x === at(k, 'g4').x && at(k, 'g1').y === at(k, 'g2').y && at(k, 'g3').y === at(k, 'g4').y);

  await page.keyboard.down('Shift'), await page.keyboard.press('A'), await page.keyboard.up('Shift');
  await sleep(200);
  k = await kids(0);
  const grid = k.find(n => n.name === 'Grid');
  ok('Shift+A turns it into rows in a column', grid?.layout === 'vertical' && grid.children.length === 2 && grid.children.every(r => r.children.length === 2), JSON.stringify(grid)?.slice(0, 300));
  const where = await page.evaluate(async () => {
    const { worldRectOf } = await import('/src/editor/ops.ts');
    return ['g1', 'g4'].map(worldRectOf);
  });
  ok('and nothing moves', Math.abs(where[0].x - 20) <= 1 && Math.abs(where[0].y - 200) <= 1 && Math.abs(where[1].x - where[0].x - 116) <= 3, JSON.stringify(where));

  const rects = ids => page.evaluate(async ids => (await import('/src/editor/ops.ts')).worldRectOf && ids.map((await import('/src/editor/ops.ts')).worldRectOf), ids);
  const before = await rects(['p', 'q']);
  await select(['p', 'q']);
  await page.evaluate(async () => (await import('/src/editor/tidy.ts')).makeAutoLayout());
  await sleep(200);
  const after = await rects(['p', 'q']);
  ok('groups with text keep their size and place in an auto layout', after.every((a, i) => Math.abs(a.x - before[i].x) <= 1.5 && Math.abs(a.w - before[i].w) <= 1.5), JSON.stringify({ before, after }));

  await select(['bg', 'on']);
  await page.evaluate(async () => (await import('/src/editor/tidy.ts')).tidyUp());
  ok('a layer on its background is not pulled off it', at(await kids(1), 'on').x === 40 && (await page.evaluate(() => /on top/.test(document.querySelector('.toast')?.textContent ?? ''))));

  await page.evaluate(() => { document.querySelector('#pen-canvas').focus(); });
  await select(['on']);
  const box = await page.evaluate(() => { const r = [...document.querySelectorAll('.right-panel .check-row')].find(x => /mask/i.test(x.textContent))?.getBoundingClientRect(); return r && { x: r.x + 8, y: r.y + r.height / 2 }; });
  if (box) {
    await page.mouse.click(box.x, box.y);
    await sleep(150);
    const on = at(await kids(1), 'on').mask;
    await page.keyboard.press('Space');
    await sleep(150);
    ok('Space after clicking a tick box does not flip it back', on === true && at(await kids(1), 'on').mask === true);
  }

  await select(['f1', 'f2']);
  await page.evaluate(async () => (await import('/src/editor/tidy.ts')).tidyUp());
  ok('layers an auto layout places are left alone, and it says why', await page.evaluate(() => /auto layout/.test(document.querySelector('.toast')?.textContent ?? '')) && (await kids(2))[1].x === 0);
  ok('no page errors', !errors.length, errors.join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
