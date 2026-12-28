// See it on every device in the real editor: the panel opens from the menu and leaves the canvas usable, shows the
// screen at each device's size, follows edits, finds problems and selects them, turns, scales to fit, opens larger,
// adds a screen as one undo step, and never touches the document by itself. The screenshot tool's `devices` too.
// The logic alone: devices-unit.mjs.
// Usage: node devices.mjs <url of any design on the dev server> [folder for screenshots]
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
const file = path.join(workspace, '__devices.spen');
const button = (id, name, x, y, fill) => ({ type: 'frame', id, name, x, y, width: 120, height: 60, fill, layout: 'none', children: [{ type: 'text', id: id + 'T', name: 'Label', x: 10, y: 20, content: name, fontFamily: 'Inter', fontSize: 16, fill: '#FFFFFF' }] });
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      {
        type: 'frame', id: 'dShop', name: 'Shop', x: 0, y: 0, width: 1920, height: 1080, fill: '#0000FF', layout: 'vertical', clip: true,
        children: [
          { type: 'frame', id: 'dBar', name: 'Bar', width: 'fill_container', height: 100, justifyContent: 'end', children: [{ type: 'rectangle', id: 'dEnd', name: 'End', width: 80, height: 100, fill: '#00FF00' }] },
          { type: 'frame', id: 'dBody', name: 'Body', width: 'fill_container', height: 'fill_container', layout: 'none', children: [button('dBuy', 'BuyButton', 1700, 100, '#FF0000'), button('dPlay', 'PlayButton', 20, 40, '#FF0000')] },
        ],
      },
      { type: 'frame', id: 'dOther', name: 'Other', x: 3000, y: 0, width: 400, height: 700, fill: '#FF00FF', layout: 'none', children: [] },
      { type: 'frame', id: 'dSmall', name: 'Chip', x: 0, y: 1300, width: 100, height: 40, fill: '#FFFF00', layout: 'none', children: [] },
    ],
  }),
);

const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1500, height: 950 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
page.on('dialog', d => d.accept().catch(() => {}));
await page.goto(`${origin}/?file=__devices.spen`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
const S = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async name => shots && (fs.mkdirSync(shots, { recursive: true }), await page.screenshot({ path: path.join(shots, `devices-${name}.png`) }));
/** Every device drawn and nothing waiting. */
const drawn = async () => {
  await sleep(600);
  await page.waitForFunction(() => document.querySelector('.dv-card') && [...document.querySelectorAll('.dv-card')].every(c => c.querySelector('img')) && !/Updating/.test(document.querySelector('.dv-status')?.textContent ?? ''), { timeout: 30000 });
};
const cards = () => S(() => [...document.querySelectorAll('.dv-card')].map(c => ({ name: c.querySelector('.dv-name').textContent, size: c.querySelector('.dv-size').textContent, src: c.querySelector('img')?.src ?? '', problems: [...c.querySelectorAll('.dv-problem')].map(p => p.textContent) })));
const card = async name => (await cards()).find(c => c.name.startsWith(name));
/** Colour of a device's picture at (x, y), 0..1. */
const pixel = (name, x, y) => S(async (name, x, y) => {
  const c = [...document.querySelectorAll('.dv-card')].find(c => c.querySelector('.dv-name').textContent.startsWith(name));
  const img = c.querySelector('img');
  await img.decode();
  const k = document.createElement('canvas');
  k.width = img.naturalWidth;
  k.height = img.naturalHeight;
  const g = k.getContext('2d');
  g.drawImage(img, 0, 0);
  return [...g.getImageData(Math.floor(x * k.width), Math.floor(y * k.height), 1, 1).data].join();
}, name, x, y);
const click = (sel, text) => S((sel, text) => [...document.querySelectorAll(sel)].find(e => !text || e.textContent.includes(text) || e.title.includes(text))?.click(), sel, text ?? '');
const st = () => S(() => { const s = window.__penStore.getState(); return { selection: s.selection, past: s.past.length, dirty: s.doc !== s.savedDoc, count: s.doc.children.length, dock: s.dockHeight, modal: s.modal }; });
const childW = () => S(() => window.__penStore.getState().doc.children[0].children[1].children.length);

try {
  await S(() => { localStorage.removeItem('pen.devicePreview'); window.__doc0 = window.__penStore.getState().doc; });
  await S(() => window.__penStore.getState().select(['dPlay']));
  await S(() => window.__penStore.setState({ modal: 'devices' }));
  await page.waitForSelector('.dv-dock');
  ok('it is a panel, not a dialog', !(await page.$('.modal-backdrop')) && (await st()).modal === null);
  await drawn();
  await shot('dark');
  const first = await cards();
  ok('five devices, phones first', first.length === 5 && /iPhone 7/.test(first[0].name) && /PC 1080p/.test(first[4].name), first.map(c => c.name).join(', '));
  ok('it shows the screen of the selected layer', await S(() => document.querySelector('.dv-head select').value) === 'dShop');
  // The green box is kept at the right edge by the layout; a picture that was only cropped would not have it.
  const green = await pixel('iPhone 7', 0.95, 0.05);
  ok('the screen is laid out again at the phone size', green === '0,255,0,255', green);
  const p = await card('iPhone 7');
  ok('its problems are told in words', p.problems.some(t => /off the screen/.test(t)), p.problems.join(' | '));
  ok('the PC at the design size has no layer off the screen', !(await card('PC 1080p')).problems.some(t => /off the screen/.test(t)));
  const s0 = await st();
  ok('the document, its history and its saved state are untouched', (await S(() => window.__doc0 === window.__penStore.getState().doc)) && s0.past === 0 && !s0.dirty, JSON.stringify(s0));
  const free = await S(() => { const d = document.querySelector('.dv-dock').getBoundingClientRect(); const e = document.elementFromPoint(innerWidth / 2, d.top - 40); return { over: !!e?.closest('#pen-canvas'), top: d.top, bottom: innerHeight - d.bottom, dock: window.__penStore.getState().dockHeight }; });
  ok('the canvas above it is free', free.over && free.top > 400 && free.dock > 100, JSON.stringify(free));

  // Follows edits, and only those of this screen.
  await S(() => window.__penStore.getState().edit(d => { d.children[1].fill = '#00FFFF'; }));
  await sleep(1500);
  ok('an edit on another screen draws nothing again', (await card('iPhone 7')).src === p.src);
  await S(() => window.__penStore.getState().edit(d => { d.children[0].children[0].children[0].fill = '#FFFFFF'; }));
  await drawn();
  const white = await pixel('iPhone 7', 0.95, 0.05);
  ok('an edit on this one shows', white === '255,255,255,255', white);

  // A problem selects its layers.
  await click('.dv-card:first-child .dv-problem', 'off the screen');
  const sel = (await st()).selection;
  ok('a problem selects its layers in the design', sel.length === 1 && sel[0] === 'dBuy', JSON.stringify(sel));
  await S(() => window.__penStore.getState().select(['dSmall']));
  await sleep(200);
  ok('selecting a small layer beside the screens does not change the screen', (await S(() => document.querySelector('.dv-head select').value)) === 'dShop');
  await S(() => window.__penStore.getState().select(['dOther']));
  await drawn();
  ok('selecting another screen does, and an upright one turns the phones', (await S(() => document.querySelector('.dv-head select').value)) === 'dOther' && /375 × 667/.test((await card('iPhone 7')).size), (await card('iPhone 7')).size);
  await S(() => window.__penStore.getState().select(['dShop']));
  await drawn();

  // Turn, scale to fit.
  await click('.dv-head .seg button', 'upright');
  await drawn();
  ok('phones and tablets turn, computers do not', /375 × 667/.test((await card('iPhone 7')).size) && /1920 × 1080/.test((await card('PC 1080p')).size));
  await click('.dv-head .seg button', 'side');
  await click('.dv-seg button', 'Scale to fit');
  await drawn();
  const fitted = await card('iPhone 7');
  ok('scaled to fit: nothing is off the screen', !fitted.problems.some(t => /off the screen/.test(t)), fitted.problems.join(' | '));
  await shot('fit');
  await click('.dv-seg button', 'Real size');

  // Ticks, remembered.
  await click('.dv-devices');
  await page.waitForSelector('.dv-picker');
  const pick = await S(() => { const r = document.querySelector('.dv-picker').getBoundingClientRect(); return { left: r.left, right: r.right - innerWidth, top: r.top }; });
  ok('the list of devices is inside the window', pick.left >= 0 && pick.right <= 0 && pick.top >= 0, JSON.stringify(pick));
  await shot('picker');
  await click('.dv-pick .check-row', 'Xbox');
  await page.waitForFunction(() => document.querySelectorAll('.dv-card').length === 6);
  ok('ticks are remembered', JSON.parse(await S(() => localStorage.getItem('pen.devicePreview'))).on.includes('console'));
  await page.mouse.click(700, 200);
  await sleep(100);
  ok('a click elsewhere closes the list', !(await page.$('.dv-picker')));
  await drawn();

  // Larger view.
  await S(() => window.__penStore.getState().select(['dPlay']));
  await click('.dv-open');
  await page.waitForSelector('.dv-large');
  await sleep(800);
  await shot('large');
  const before = await childW();
  await page.keyboard.press('Delete');
  ok('Delete does not reach the design behind the larger view', (await childW()) === before);
  await page.keyboard.press('ArrowRight');
  await sleep(100);
  ok('the arrow keys go to the next device', /iPhone 16 Pro Max/.test(await S(() => document.querySelector('.dv-large-title').textContent)));
  await page.keyboard.press('ArrowLeft');
  await sleep(100);
  const past = (await st()).past;
  await click('.dv-make');
  await page.waitForFunction(() => !window.__penCamera?.moving(), { timeout: 5000 }).catch(() => {});
  await sleep(500);
  const made = await S(() => { const s = window.__penStore.getState(); const n = s.doc.children[1]; return { sel: s.selection, id: n.id, name: n.name, x: n.x, y: n.y, w: n.width, h: n.height, dev: n.robloxDevice, past: s.past.length }; });
  ok('Make this a screen: a copy at that size, right of the design, selected, one undo step', made.sel[0] === made.id && made.w === 667 && made.h === 375 && made.x === 2000 && made.y === 0 && made.dev === 'iphone-7' && made.past === past + 1, JSON.stringify(made));
  const seen = await S(async id => { const r = (await import('/src/editor/measure.ts')).nodeScreenRect(id); const d = document.querySelector('.dv-dock').getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right, dock: d.top }; }, made.id);
  ok('it is in view, clear of the panel', seen && seen.top > 60 && seen.bottom < seen.dock && seen.left > 0 && seen.right < 1500, JSON.stringify(seen));
  ok('the panel goes on showing the design', (await S(() => document.querySelector('.dv-head select').value)) === 'dShop');
  await S(() => window.__penStore.getState().undo());
  ok('one undo takes it away', (await st()).count === 3);

  // The screenshot tool.
  await S(() => { window.__doc1 = window.__penStore.getState().doc; });
  const sheet = await S(async () => { const r = await (await import('/src/editor/agent.ts')).handleAgentRequest('screenshot', { id: 'dBuy', devices: ['iphone-7', 'ipad-10:portrait'] }); return { w: r.width, h: r.height, text: r.text, png: r.dataUrl.startsWith('data:image/png') }; });
  ok('screenshot with devices: a sheet and the problems with ids', sheet.png && sheet.w > 600 && /iPhone 7.*667×375.*off the screen.*#dBuy/.test(sheet.text) && /portrait\) 820×1180/.test(sheet.text), sheet.text);
  const bad = await S(async () => (await import('/src/editor/agent.ts')).handleAgentRequest('screenshot', { id: 'dShop', devices: ['nokia'] }).then(() => '', e => String(e.message)));
  ok('an unknown device is answered with the ones there are', /iphone-7/.test(bad), bad.slice(0, 80));
  ok('it leaves the document alone', await S(() => window.__doc1 === window.__penStore.getState().doc));

  // A narrow pane, and the light theme.
  await S(() => window.__penStore.setState({ uiTheme: 'light' }));
  await page.setViewport({ width: 560, height: 760 });
  await drawn();
  await shot('narrow-light');
  const narrow = await S(() => { const d = document.querySelector('.dv-dock').getBoundingClientRect(); return { left: d.left, right: innerWidth - d.right, share: d.height / innerHeight, wide: document.querySelector('.dv-head').scrollWidth - document.querySelector('.dv-head').clientWidth }; });
  ok('in a narrow pane it takes the width and leaves the design more than half', narrow.left >= 0 && narrow.right >= 0 && narrow.share < 0.5 && narrow.wide <= 0, JSON.stringify(narrow));
  await page.setViewport({ width: 1500, height: 950 });
  await sleep(300);
  await shot('light');

  await click('.dv-head .icon-btn', 'Close');
  await sleep(100);
  ok('closed: gone, and the canvas has its room back', !(await page.$('.dv-dock')) && (await st()).dock === undefined && !(await S(() => document.body.classList.contains('dv-open'))));
  ok('no page errors', !errors.length, errors.join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
