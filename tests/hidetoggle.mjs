// Hide / show in the layers panel, Ctrl+Shift+H and the context menu (ops.ts setLayersHidden).
// - A layer inside an instance that its component hides: the eye shows it, and hides it again.
// - A quick double-click on the eye toggles twice and does not open rename.
// - Ctrl+Shift+H on a mixed selection hides all, then shows all (it used to flip each one).
// Usage: node hidetoggle.mjs <url of any design>     (adds four test frames to the open file; use a copy)
import puppeteer from 'puppeteer-core';
import { launchOptions } from './browser.mjs';
const [, , url] = process.argv;
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc && window.__penAgent, { timeout: 60000 });
await new Promise(r => setTimeout(r, 1500));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const r = await page.evaluate(() =>
  window.__penAgent('applyOps', {
    operations: [
      { op: 'insert', node: { type: 'frame', id: 'htComp', name: 'HT comp', reusable: true, x: -3000, y: 0, width: 120, height: 60, fill: '#333', children: [{ type: 'frame', id: 'htBadge', name: 'HT badge', enabled: false, width: 20, height: 20, fill: '#f00' }] } },
      { op: 'instantiate', component: 'htComp', props: { x: -2800, y: 0 } },
      { op: 'insert', node: { type: 'frame', id: 'htA', name: 'HT A', x: -3000, y: 200, width: 50, height: 50, fill: '#0f0' } },
      { op: 'insert', node: { type: 'frame', id: 'htB', name: 'HT B', x: -2900, y: 200, width: 50, height: 50, fill: '#00f', enabled: false } },
    ],
  }),
);
if (r?.error) console.log('setup', JSON.stringify(r));
// instantiate picks the instance's id.
const INST = r?.results?.find(x => x.op === 'instantiate')?.id;
const KEY = `${INST}/htBadge`;
const hidden = k => page.evaluate(async k => (await import('/src/editor/tree.ts')).currentTree()?.byKey.get(k)?.props.enabled === false, k);
// Open the layers tab with the instance expanded.
await page.evaluate(INST => window.__penStore.setState({ leftOpen: true, expanded: { ...window.__penStore.getState().expanded, [INST]: true } }), INST);
await sleep(500);
const eye = async () => {
  const h = await page.$(`[data-row="${KEY}"] .row-actions button`);
  if (!h) return null;
  await page.hover(`[data-row="${KEY}"]`);
  return h;
};
ok('the component hides the badge in the instance', await hidden(KEY));
let b = await eye();
ok('the row for the instance badge is listed', !!b);
if (b) {
  await b.click();
  await sleep(250);
  ok('the eye shows a layer its component hides', !(await hidden(KEY)));
  await (await eye()).click();
  await sleep(250);
  ok('and hides it again', await hidden(KEY));
  // A quick double-click: two toggles, back where it was, and no rename box.
  await (await eye()).click({ count: 2, delay: 30 });
  await sleep(300);
  ok('a double-click on the eye toggles twice', await hidden(KEY));
  ok('and does not open rename', !(await page.$(`[data-row="${KEY}"] input`)));
}
// Ctrl+Shift+H on a mixed selection: all hidden, then all shown.
await page.evaluate(() => window.__penStore.getState().select(['htA', 'htB']));
await page.click('#pen-canvas', { offset: { x: 5, y: 5 } }).catch(() => {});
await page.evaluate(() => window.__penStore.getState().select(['htA', 'htB']));
await page.keyboard.down('Control');
await page.keyboard.down('Shift');
await page.keyboard.press('KeyH');
await page.keyboard.up('Shift');
await page.keyboard.up('Control');
await sleep(200);
const both1 = [await hidden('htA'), await hidden('htB')];
ok('Ctrl+Shift+H on a mixed selection hides both', both1[0] && both1[1], JSON.stringify(both1));
await page.keyboard.down('Control');
await page.keyboard.down('Shift');
await page.keyboard.press('KeyH');
await page.keyboard.up('Shift');
await page.keyboard.up('Control');
await sleep(200);
const both2 = [await hidden('htA'), await hidden('htB')];
ok('pressed again, it shows both', !both2[0] && !both2[1], JSON.stringify(both2));
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
