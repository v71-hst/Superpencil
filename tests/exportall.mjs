// Export everything (src/ui/ExportAll.tsx, src/editor/exportRun.ts): the dialog's list, ticks, search and count, real
// files at several sizes with the right pixels, squares, the question about files already there, a layer that cannot be
// made, Cancel, the job going on when the dialog is closed, what is remembered, and the right panel's button for several
// layers. The picked folder is the browser's private one (OPFS) in place of the system dialog, so nothing lands on disk.
// The extension's side (folder, names, overwriting) is in export-unit.mjs, which needs no browser.
// Usage: node exportall.mjs <url of any design on the dev server> [screenshot prefix]     (dev server: imports /src)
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
const file = path.join(workspace, '__exportall.spen');
const drawing = (id, name, x, w, h, fill) => ({ type: 'group', id, name, x, y: 320, children: [{ type: 'path', id: id + 'p', x: 0, y: 0, width: w, height: h, geometry: `M0 0 H${w} V${h} H0 Z`, viewBox: [0, 0, w, h], fill }] });
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      {
        type: 'frame', id: 'eHome', name: 'Home', x: 0, y: 0, width: 800, height: 500, fill: '#FFFFFF', layout: 'none',
        children: [
          { type: 'icon', id: 'eHeart', name: 'Heart', x: 10, y: 10, width: 24, height: 24, icon: 'heart', library: 'lucide', fill: '#FF0000' },
          drawing('eCoin', 'Coin', 100, 60, 30, '#FFAA00'),
          drawing('eCoin2', 'coin', 200, 40, 40, '#00AA00'),
          { type: 'rectangle', id: 'eBox', name: 'Plain', x: 300, y: 10, width: 50, height: 50, fill: '#0000FF' },
        ],
      },
      { type: 'frame', id: 'eBtn', name: 'Buy/Button', reusable: true, x: 1000, y: 0, width: 200, height: 48, fill: '#222222', layout: 'none', children: [{ type: 'text', id: 'eBuy', x: 10, y: 10, content: 'Buy', fontFamily: 'Inter', fontSize: 18, fill: '#FFFFFF' }] },
    ],
  }),
);

const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 850 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
page.on('dialog', d => d.accept().catch(() => {}));
await page.evaluateOnNewDocument(() => {
  window.showDirectoryPicker = async () => {
    window.__picks = (window.__picks ?? 0) + 1;
    return (await navigator.storage.getDirectory()).getDirectoryHandle('picked', { create: true });
  };
});
const load = async () => {
  await page.goto(`${origin}/?file=__exportall.spen`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
  await sleep(1500);
};
const S = (fn, ...a) => page.evaluate(fn, ...a);
const open = async () => {
  await S(() => window.__penStore.setState({ modal: 'exportAll' }));
  await page.waitForSelector('.ex, .ex-talk');
  await sleep(400);
};
const close = () => S(() => window.__penStore.setState({ modal: null }));
const rows = () => S(() => [...document.querySelectorAll('.ex-row')].map(r => ({ name: r.querySelector('.name').textContent, on: r.getAttribute('aria-checked'), group: r.classList.contains('ex-group'), size: r.querySelector('.size').textContent })));
const click = (sel, text) => S((sel, text) => {
  const el = [...document.querySelectorAll(sel)].find(e => e.textContent.trim().startsWith(text));
  if (!el) throw new Error(`no ${sel} "${text}"`);
  el.click();
}, sel, text);
const countText = () => S(() => document.querySelector('.ex-count').textContent);
const phase = p => page.waitForFunction(async p => (await import('/src/editor/exportRun.ts')).exportJob().phase === p, { timeout: 60000 }, p);
const job = () => S(async () => (await import('/src/editor/exportRun.ts')).exportJob());
// Every file in the picked folder with its pixels.
const files = () => S(async () => {
  const out = {};
  const walk = async (dir, at) => {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') { await walk(h, at + name + '/'); continue; }
      const f = await h.getFile();
      if (/\.(png|jpg)$/.test(name)) {
        const b = await createImageBitmap(f);
        const c = new OffscreenCanvas(b.width, b.height).getContext('2d');
        c.drawImage(b, 0, 0);
        const px = (x, y) => [...c.getImageData(x, y, 1, 1).data];
        out[at + name] = { w: b.width, h: b.height, corner: px(0, 0), middle: px(b.width >> 1, b.height >> 1) };
      } else out[at + name] = { text: await f.text() };
    }
  };
  await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('picked', { create: true }), '');
  return out;
});
// Empties the folder but keeps it: the page holds on to the one that was picked.
const empty = () => S(async () => {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('picked', { create: true });
  const all = [];
  for await (const name of dir.keys()) all.push(name);
  for (const name of all) await dir.removeEntry(name, { recursive: true });
});
const shot = name => shots && page.screenshot({ path: `${shots}-${name}.png` });

try {
  await load();
  await S(() => localStorage.removeItem('pen.exportAll'));
  await empty();
  await open();
  const first = await rows();
  ok('groups in plain words, the plain box left out', JSON.stringify(first.map(r => r.name)) === JSON.stringify(['Components', 'Buy/Button', 'Icons and pictures', 'Heart', 'Coin', 'coin', 'Screens', 'Home']), JSON.stringify(first.map(r => r.name)));
  ok('assets are ticked, screens are not', first.filter(r => !r.group).every(r => r.on === (r.name === 'Home' ? 'false' : 'true')), JSON.stringify(first));
  ok('the count says how many', (await countText()) === '4 pictures will be made', await countText());
  await page.waitForFunction(() => document.querySelectorAll('.ex-thumb img').length >= 5, { timeout: 20000 }).catch(() => {});
  ok('every row has its small picture', (await S(() => document.querySelectorAll('.ex-thumb img').length)) === 5);
  ok('one blue button', (await S(() => document.querySelectorAll('.modal .ex-btn.primary').length)) === 1);
  await shot('choose-dark');
  await S(() => window.__penStore.setState({ uiTheme: 'light' }));
  await sleep(300);
  await shot('choose-light');
  await S(() => window.__penStore.setState({ uiTheme: 'dark' }));
  await page.setViewport({ width: 520, height: 700 });
  await sleep(400);
  await shot('choose-narrow');
  const fits = await S(() => ({ body: document.querySelector('.modal-body').scrollWidth <= document.querySelector('.modal-body').clientWidth, right: document.querySelector('.modal').getBoundingClientRect().right <= innerWidth, foot: document.querySelector('.ex-foot').getBoundingClientRect().bottom <= innerHeight }));
  ok('a 520 px pane: nothing sticks out sideways and the button is in view', fits.body && fits.right && fits.foot, JSON.stringify(fits));
  await page.setViewport({ width: 1200, height: 850 });
  await sleep(300);

  // Keyboard: Space on a row, and on a group with some ticked.
  await S(() => [...document.querySelectorAll('.ex-row')].find(r => r.textContent.includes('Heart')).focus());
  await page.keyboard.press('Space');
  const some = await rows();
  ok('Space unticks a row, its group shows it is partly ticked', some.find(r => r.name === 'Heart').on === 'false' && some.find(r => r.name === 'Icons and pictures').on === 'mixed', JSON.stringify(some));
  await click('.ex-row.ex-group', 'Icons');
  ok('ticking a group ticks all of it', (await rows()).find(r => r.name === 'Heart').on === 'true');

  // Search.
  await page.focus('.ex-search input');
  await page.keyboard.type('coi');
  ok('search by name', JSON.stringify((await rows()).filter(r => !r.group).map(r => r.name)) === '["Coin","coin"]');
  await page.keyboard.press('Escape');
  ok('Escape clears the search and leaves the dialog open', (await rows()).length === 8);
  // After a click on a row nothing in the dialog has the focus: Escape must still close it.
  const rowAt = await S(() => { const r = document.querySelector('.ex-row:not(.ex-group)').getBoundingClientRect(); return { x: r.x + 40, y: r.y + r.height / 2 }; });
  await page.mouse.click(rowAt.x, rowAt.y);
  await page.mouse.click(rowAt.x, rowAt.y);
  await page.keyboard.press('Escape');
  await sleep(200);
  ok('Escape closes the dialog after a click on a row', await S(() => !document.querySelector('.modal')));
  await S(() => void window.__penStore.setState({ modal: 'exportAll' }));
  await sleep(600);

  // Real files.
  await click('.ex-chip', '2x');
  await click('.ex-set .check-row', '1024 px');
  ok('sizes multiply the count', (await countText()) === '12 pictures will be made', await countText());
  ok('an example name with a size in it', /@1024px\.png/.test(await S(() => document.querySelector('.ex-example').textContent)));
  await click('.ex-btn', 'Export');
  await phase('done');
  await sleep(100);
  await shot('done');
  const made = await files();
  ok('12 files, names safe and numbered', JSON.stringify(Object.keys(made).sort()) === JSON.stringify(['Buy-Button.png', 'Buy-Button@1024px.png', 'Buy-Button@2x.png', 'Coin.png', 'Coin@1024px.png', 'Coin@2x.png', 'Heart.png', 'Heart@1024px.png', 'Heart@2x.png', 'coin-2.png', 'coin-2@1024px.png', 'coin-2@2x.png'].sort()), JSON.stringify(Object.keys(made)));
  const size = n => `${made[n]?.w}x${made[n]?.h}`;
  ok('pixels: 1x, 2x, 1024 on the longest side', size('Coin.png') === '60x30' && size('Coin@2x.png') === '120x60' && size('Coin@1024px.png') === '1024x512' && size('Heart@1024px.png') === '1024x1024', ['Coin.png', 'Coin@2x.png', 'Coin@1024px.png', 'Heart@1024px.png'].map(size).join(' '));
  ok('the right layer in each', made['Coin.png'].middle[0] > 240 && made['coin-2.png'].middle[1] > 150 && made['coin-2.png'].middle[0] < 20, JSON.stringify([made['Coin.png'].middle, made['coin-2.png'].middle]));
  ok('the folder was asked for once', (await S(() => window.__picks)) === 1);

  // Squares, folders, the list; the same names again: asked before replacing.
  await click('.ex-btn', 'Export more');
  await click('.ex-chip', '2x');
  await click('.ex-set .check-row', '1024 px');
  await click('.ex-set .check-row', 'Make them square');
  await click('.ex-btn', 'Export');
  await phase('ask');
  await sleep(200);
  await shot('ask');
  ok('files already there: asked first, all four named', (await job()).existing.length === 4 && (await S(() => document.querySelectorAll('.ex-names li').length)) === 4);
  await click('.ex-btn', 'Replace');
  await phase('done');
  const sq = await files();
  ok('square: 60x60, the artwork in the middle, the rest see-through', sq['Coin.png'].w === 60 && sq['Coin.png'].h === 60 && sq['Coin.png'].corner[3] === 0 && sq['Coin.png'].middle[3] === 255, JSON.stringify(sq['Coin.png']));
  ok('still no second folder question', (await S(() => window.__picks)) === 1);
  await click('.ex-btn', 'Export more');
  await click('.ex-set .check-row', 'A folder for each group');
  await click('.ex-set .check-row', 'Add a list');
  await click('.ex-btn', 'Export');
  await phase('done');
  const inFolders = await files();
  ok('group folders and the list of files', !!inFolders['Components/Buy-Button.png'] && !!inFolders['Icons and pictures/Coin.png'] && JSON.parse(inFolders['index.json']?.text ?? '{}').pictures?.length === 4, Object.keys(inFolders).join(', '));

  // Remembered for this design, outside the file.
  await load();
  await open();
  const back = await S(() => ({ boxes: [...document.querySelectorAll('.ex-set .check-row')].filter(r => r.getAttribute('aria-checked') === 'true').map(r => r.textContent), dirty: window.__penStore.getState().doc !== window.__penStore.getState().savedDoc }));
  ok('settings come back after a reload, the design is untouched', back.boxes.length === 3 && !back.dirty, JSON.stringify(back));

  // A layer that cannot be made does not stop the rest.
  await empty();
  const run = (list, settings = {}) => S(async (list, settings) => {
    const { planFiles, DEFAULTS } = await import('/src/editor/exportAll.ts');
    const { beginExport, sizer, pickPlace, clearJob } = await import('/src/editor/exportRun.ts');
    clearJob();
    await pickPlace();
    const s = { ...DEFAULTS, ...settings };
    void beginExport(planFiles(list, s, sizer()), s);
  }, list, settings);
  const it = (key, name) => ({ key, name, group: 'icons' });
  await run([it('eHeart', 'A'), it('gone', 'B'), it('eCoin', 'C')]);
  await phase('done');
  const failed = await job();
  await sleep(200);
  await shot('failed');
  ok('one failure is listed in plain words, the others are made', failed.written === 2 && failed.failures.length === 1 && failed.failures[0].why === 'It is not in the design any more.' && /B\.png/.test(await S(() => document.querySelector('.ex-names').textContent)), JSON.stringify(failed));

  // Cancel, and the memory of a long run.
  await empty();
  await run(Array.from({ length: 300 }, (_, i) => it('eHome', `Many ${i}`)), { scales: [2] });
  await phase('running');
  await page.waitForFunction(async () => (await import('/src/editor/exportRun.ts')).exportJob().done >= 5, { timeout: 60000 });
  await shot('running');
  await click('.ex-btn', 'Cancel');
  await phase('done');
  const cut = await job();
  await sleep(1000);
  const left = Object.keys(await files()).length;
  ok('Cancel stops at once and nothing more is written', cut.stopped && cut.written < 300 && left === cut.written, `${cut.written} written, ${left} files`);
  const objects = () => S(async () => (await import('/src/skia/lifetime.ts')).liveObjects().total);
  const before = await objects();
  await empty();
  await run(Array.from({ length: 60 }, (_, i) => it('eHome', `Again ${i}`)));
  await S(() => window.__penStore.setState({ modal: null }));
  await phase('idle');
  ok('closing the dialog does not stop the export; it says so when done', Object.keys(await files()).length === 60 && /60 pictures saved/.test(await S(() => window.__penStore.getState().toast?.text ?? '')));
  const after = await objects();
  ok('Skia objects are freed (60 pictures)', after - before < 30, `${before} -> ${after}`);

  // The right panel with several layers selected.
  await empty();
  await S(() => window.__penStore.getState().select(['eHeart', 'eCoin', 'eBox']));
  await sleep(300);
  await click('.rp-btn', 'Export 3 layers');
  await page.waitForFunction(() => /3 pictures saved/.test(window.__penStore.getState().toast?.text ?? ''), { timeout: 30000 });
  ok('the panel exports every selected layer', JSON.stringify(Object.keys(await files()).sort()) === '["Coin.png","Heart.png","Plain.png"]');
  await click('.rp-btn', 'Export everything');
  await page.waitForSelector('.ex');
  await sleep(300);
  const selected = await rows();
  ok('with several selected, they are a group of their own and the only ones ticked', selected[0].name === 'Selected' && selected.filter(r => !r.group && r.on === 'true').length === 3, JSON.stringify(selected));
  await close();
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
