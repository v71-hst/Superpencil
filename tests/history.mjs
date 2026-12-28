// Version history in the editor (src/editor/history.ts, src/ui/VersionHistory.tsx). In a browser the versions live in
// memory and the same rules decide when one is kept; the store on disk and the extension's side are in history-unit.mjs.
// Usage: node history.mjs <url of any design on the dev server> [screenshot prefix]     (dev server: imports /src)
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
const file = path.join(workspace, '__history.spen');
const rect = (id, x) => ({ type: 'rectangle', id, name: id, x, y: 10, width: 50, height: 50, fill: '#FF0000' });
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      { type: 'frame', id: 'hHome', name: 'Home', x: 0, y: 0, width: 400, height: 300, fill: '#FFFFFF', layout: 'none', children: [rect('hA', 10), rect('hB', 80)] },
      { type: 'frame', id: 'hShop', name: 'Shop', x: 500, y: 0, width: 400, height: 300, fill: '#203040', layout: 'none', children: [rect('hC', 10)] },
    ],
  }),
);

const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
page.on('dialog', d => d.accept().catch(() => {}));
await page.goto(`${origin}/?file=__history.spen`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
const S = (fn, ...a) => page.evaluate(fn, ...a);
const ai = operations => S(ops => window.__penAgent('applyOps', { operations: ops }), operations);
const open = async () => {
  await S(() => window.__penStore.setState({ modal: 'history' }));
  await page.waitForSelector('.vh, .vh-empty b', { timeout: 5000 });
  await sleep(700);
};
const close = () => S(() => window.__penStore.setState({ modal: null }));
const rows = () => S(() => [...document.querySelectorAll('.vh-item')].map(b => b.querySelector('b').textContent));
const text = sel => S(s => document.querySelector(s)?.textContent ?? '', sel);
const press = label => S(l => [...document.querySelectorAll('.vh button, .vh-empty button')].find(b => b.textContent.trim() === l)?.click(), label);
const ids = () => S(() => window.__penStore.getState().doc.children.flatMap(n => [n.id, ...(n.children ?? []).map(c => c.id)]).join());

try {
  await open();
  ok('no versions: it says when one is kept', /No earlier versions yet/.test(await text('.vh-empty')) && /before an AI/.test(await text('.vh-empty')));
  if (shots) await page.screenshot({ path: `${shots}-empty.png` });
  await close();
  // The first picture is taken once the design has been at rest for a moment.
  await sleep(9000);

  const start = await ids();
  await ai([{ op: 'delete', id: 'hB' }]);
  await ai([{ op: 'update', id: 'hA', props: { fill: '#00FF00' } }]);
  await open();
  ok('two AI edits in a row: one version, from before the first', (await rows()).join() === 'Before AI edit', (await rows()).join());
  ok('it says what is different now', /1 removed|1 layer removed/.test(await text('.vh-diff')) && /changed/.test(await text('.vh-diff')) && /In Home\./.test(await text('.vh-diff')), await text('.vh-diff'));
  await page.waitForFunction(() => document.querySelector('.vh-big img')?.complete, { timeout: 5000 }).catch(() => {});
  const pic = await S(async () => {
    const i = document.querySelector('.vh-big img');
    if (!i) return null;
    const c = new OffscreenCanvas(i.naturalWidth, i.naturalHeight).getContext('2d');
    c.drawImage(i, 0, 0);
    const k = i.naturalWidth / 400;
    return { w: i.naturalWidth, h: i.naturalHeight, b: [...c.getImageData(100 * k, 30 * k, 1, 1).data] };
  });
  ok('its picture shows the layer the AI deleted', pic && Math.max(pic.w, pic.h) <= 480 && pic.b[0] > 200 && pic.b[1] < 60, JSON.stringify(pic));
  ok('one blue button', (await S(() => document.querySelectorAll('.modal .primary').length)) === 1);
  if (shots) await page.screenshot({ path: `${shots}-dark.png` });

  const past = await S(() => window.__penStore.getState().past.length);
  await press('Restore');
  await sleep(500);
  ok('Restore brings it back and closes the window', (await ids()) === start && (await S(() => window.__penStore.getState().modal)) === null, await ids());
  ok('as one edit', (await S(() => window.__penStore.getState().past.length)) === past + 1);
  await S(() => window.__penStore.getState().undo());
  ok('that undo takes back', !(await ids()).includes('hB'));
  await S(() => window.__penStore.getState().redo());
  await open();
  ok('what was there before restoring is a version too', (await rows()).join() === 'Before restoring,Before AI edit', (await rows()).join());

  await page.type('.vh-now input', 'Good one');
  await page.keyboard.press('Enter');
  await sleep(900);
  ok('a version saved by hand, with its name', (await rows())[0] === 'Good one', (await rows()).join());
  ok('the same as now: nothing to restore', /The same as your design now/.test(await text('.vh-diff')) && (await S(() => document.querySelector('.vh .primary').disabled)));
  await S(() => document.querySelectorAll('.vh-item')[1].click());
  await sleep(300);
  await press('Name and keep');
  await sleep(100);
  await page.keyboard.type('Without B');
  await page.keyboard.press('Enter');
  await sleep(500);
  ok('naming an older one', (await rows())[1] === 'Without B', (await rows()).join());
  await press('Delete');
  await sleep(50);
  const still = (await rows()).length;
  await press('Delete for good?');
  await sleep(500);
  ok('deleting asks once more', still === 3 && (await rows()).join() === 'Good one,Before AI edit', (await rows()).join());

  await close();
  await S(() => window.__penStore.getState().edit(d => { d.children[1].children[0].x = 200; }));
  await S(async () => (await import('/src/editor/fileio.ts')).saveDoc());
  await sleep(500);
  await S(async () => (await import('/src/editor/fileio.ts')).saveDoc());
  await sleep(300);
  await open();
  ok('saving keeps one, saving again without changes does not', (await rows()).join() === 'Saved,Good one,Before AI edit', (await rows()).join());

  // A version arriving while a name is being typed: the newest was only chosen by default, and stays chosen.
  await press('Name and keep');
  await sleep(100);
  await page.keyboard.type('Half a na');
  await S(() => window.__penStore.getState().edit(d => { d.children[1].children[0].x = 210; }));
  await ai([{ op: 'update', id: 'hC', props: { fill: '#0000FF' } }]);
  await sleep(1200);
  const typing = await S(() => ({ typed: document.querySelector('.vh-actions input')?.value, chosen: document.querySelector('.vh-item[aria-pressed="true"] b')?.textContent }));
  ok('a new version does not take the one being named away', typing.typed === 'Half a na' && typing.chosen === 'Saved' && (await rows()).join() === 'Before AI edit,Saved,Good one,Before AI edit', JSON.stringify(typing) + (await rows()).join());
  await page.keyboard.press('Escape');
  await sleep(100);

  // Keyboard: every version and button can be reached, and the list says which one is chosen.
  await S(() => [...document.querySelectorAll('.vh-item')].find(b => b.querySelector('b').textContent === 'Good one').focus());
  await page.keyboard.press('Enter');
  await sleep(100);
  ok('Enter chooses a version', (await S(() => document.querySelector('.vh-item[aria-pressed="true"] b').textContent)) === 'Good one');

  await page.setViewport({ width: 420, height: 800 });
  await sleep(300);
  const narrow = await S(() => {
    const a = document.querySelector('.vh-side').getBoundingClientRect(), b = document.querySelector('.vh-main').getBoundingClientRect(), body = document.querySelector('.modal-body');
    return { stacked: b.top >= a.bottom, fits: body.scrollWidth <= body.clientWidth };
  });
  ok('one column in a narrow window, nothing cut off', narrow.stacked && narrow.fits, JSON.stringify(narrow));
  if (shots) {
    await page.screenshot({ path: `${shots}-narrow.png` });
    await page.setViewport({ width: 1400, height: 900 });
    await S(() => window.__penStore.setState({ uiTheme: 'light' }));
    await sleep(300);
    await page.screenshot({ path: `${shots}-light.png` });
  }
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
