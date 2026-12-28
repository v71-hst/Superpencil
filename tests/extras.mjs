// The 2.1.0 extras in the editor: rename many, swap component, 9-slice controls, asking Claude, the guide.
// What they work out is checked without a browser in rename-, slice-, swap-, comments-unit.mjs and slice-draw.mjs.
// Usage: node extras.mjs <url of any design on the dev server> <screenshot folder>     (dev server)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { launchOptions } from './browser.mjs';
const [, , url, shots = '.'] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info !== '' ? ': ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const origin = new URL(url).origin;
const workspace = (await (await fetch(origin + '/api/info')).json()).workspace;
const file = path.join(workspace, '__extras.spen');
const svg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect x="2" y="2" width="92" height="92" rx="20" fill="#3366ff" stroke="#fff" stroke-width="4"/></svg>');
const slot = (id, x, y) => ({ type: 'rectangle', id, name: 'Rectangle', x, y, width: 60, height: 60, fill: '#888888' });
const button = (id, name, fill, text) => ({ type: 'frame', id, name, reusable: true, y: 700, width: 160, height: 50, fill, children: [{ type: 'text', id: text, name: 'Label', content: name, fontFamily: 'Inter', fontSize: 16, fill: '#ffffff' }] });
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      { type: 'frame', id: 'home', name: 'Home', x: 0, y: 0, width: 800, height: 600, fill: '#222222', layout: 'none', children: [slot('s4', 90, 90), slot('s1', 20, 20), slot('s2', 90, 20), slot('s3', 20, 90), { type: 'rectangle', id: 'pic', name: 'Panel', x: 300, y: 40, width: 400, height: 120, fill: { type: 'image', url: svg, mode: 'stretch' } }, { type: 'ref', id: 'buy', ref: 'red', x: 300, y: 300, descendants: { t1: { content: 'Buy now' } } }] },
      { ...button('red', 'Red', '#cc3333', 't1'), x: 0 },
      { ...button('blue', 'Blue', '#3333cc', 't2'), x: 200 },
    ],
  }),
);
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
const shot = name => page.screenshot({ path: path.join(shots, `extras-${name}.png`) });
try {
  await page.goto(`${origin}/?file=__extras.spen`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
  await sleep(1500);
  const node = id => page.evaluate(id => { const w = l => { for (const n of l) { if (n.id === id) return n; const r = w(n.children ?? []); if (r) return r; } }; return JSON.parse(JSON.stringify(w(window.__penStore.getState().doc.children) ?? null)); }, id);
  const select = ids => page.evaluate(ids => window.__penStore.getState().select(ids), ids).then(() => sleep(150));
  const undo = () => page.evaluate(() => window.__penStore.getState().undo());
  const click = (sel, text = '') => page.evaluate((sel, text) => { const b = [...document.querySelectorAll(sel)].find(x => x.textContent.includes(text)); b?.click(); return !!b; }, sel, text).then(async r => (await sleep(200), r));

  // Rename many
  await select(['s4', 's1', 's2', 's3']);
  await page.evaluate(() => document.getElementById('pen-canvas')?.focus());
  await page.keyboard.down('Control'), await page.keyboard.press('r'), await page.keyboard.up('Control');
  await sleep(300);
  ok('Ctrl+R with several layers opens the dialog', !!(await page.$('.rename-many')));
  await page.click('.rename-many .text-input', { clickCount: 3 });
  await page.keyboard.type('Slot ##');
  await shot('rename');
  await page.keyboard.press('Enter');
  await sleep(200);
  ok('they are named in reading order', (await Promise.all(['s1', 's2', 's3', 's4'].map(node))).map(n => n.name).join() === 'Slot 01,Slot 02,Slot 03,Slot 04');
  await undo();
  ok('one undo gives the old names back', (await node('s1')).name === 'Rectangle' && (await node('s4')).name === 'Rectangle');

  // Swap component
  await select(['buy']);
  await click('.right-panel .rp-btn', 'Swap component');
  await sleep(600);
  await shot('swap');
  ok('the dialog offers the other component only', (await page.$$eval('.swap-item', l => l.map(x => x.textContent))).join() === 'Blue');
  await click('.swap-item', 'Blue');
  const buy = await node('buy');
  ok('the instance is swapped and keeps its words', buy.ref === 'blue' && buy.descendants?.t2?.content === 'Buy now' && buy.x === 300, JSON.stringify(buy));

  // 9-slice
  await select(['pic']);
  await click('.right-panel .paint-row .swatch-btn');
  await page.evaluate(() => { const s = [...document.querySelectorAll('.paint-pop select')].find(x => [...x.options].some(o => o.value === 'slice')); s.value = 'slice'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(800);
  await shot('slice');
  let fill = (await node('pic')).fill;
  ok('choosing 9-slice finds the lines', fill.mode === 'stretch' && fill.slice?.every(v => v >= 14 && v <= 30), JSON.stringify(fill.slice));
  const line = await (await page.$('.slice-line[data-slice="left"]'))?.boundingBox();
  if (line) {
    await page.mouse.move(line.x + 5, line.y + 40), await page.mouse.down(), await page.mouse.move(line.x + 25, line.y + 40, { steps: 4 }), await page.mouse.up();
    await sleep(200);
  }
  ok('a line can be dragged', !!line && (await node('pic')).fill.slice[0] > fill.slice[0], JSON.stringify((await node('pic')).fill.slice));
  await page.keyboard.press('Escape');
  await page.mouse.click(1000, 850);

  // Asking Claude
  await select(['pic']);
  await page.evaluate(async () => (await import('/src/editor/comments.ts')).askAbout(['pic']));
  await sleep(300);
  await page.keyboard.type('make it red');
  await shot('comment');
  await page.keyboard.press('Enter');
  await sleep(200);
  ok('a comment sent to Claude waits for it', await page.evaluate(async () => (await import('/src/editor/comments.ts')).sentToClaude(window.__penStore.getState().doc).length === 1 && /Waiting for Claude/.test(document.querySelector('.comment-pop')?.textContent ?? '')));
  await click('.comment-head .icon-btn');
  ok('and closes', !(await page.$('.comment-pop')));

  // The guide
  ok('the guide is not offered to test browsers', !(await page.$('.tour-offer')));
  await select([]);
  await click('.right-panel .rp-row', 'Show me around');
  for (let i = 1; i <= 6; i++) {
    await sleep(400);
    const card = await page.evaluate(() => { const r = document.querySelector('.tour-card')?.getBoundingClientRect(); return r && { x: r.left, y: r.top, r: r.right, b: r.bottom, text: document.querySelector('.tour-foot span').textContent }; });
    ok(`stop ${i} is on screen`, card && card.x >= 0 && card.y >= 0 && card.r <= 1400 && card.b <= 900 && card.text === `${i} of 6`, JSON.stringify(card));
    await shot(`guide-${i}`);
    await click('.tour-card .rp-btn.primary');
  }
  ok('and ends', !(await page.$('.tour-card')));
  ok('no page errors', !errors.length, errors.join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
