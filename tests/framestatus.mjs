// Design status on top-level frames (editor/frameStatus.ts): out of date (red) / up to date (green).
// - Alt+R / Alt+G mark the selection; pressed again they clear it. Stored as `status` on the layer, one undo step.
// - The canvas draws an outline and a corner tag (overlay only); small frames get the outline without the tag.
// - The right-click menu, the design panel and the layers panel show and set it; a layer inside a screen marks the screen.
// - Screenshots of the design (what exports see) do not include it.
// Usage: node framestatus.mjs <url of any design> [shot.png]     (adds test frames to the open file; use a copy)
import puppeteer from 'puppeteer-core';
import { launchOptions } from './browser.mjs';
const [, , url, shot] = process.argv;
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: shot ? 2 : 1 });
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
const scene = (name, x, title) => ({
  type: 'frame', id: name, name: title, x, y: 0, width: 420, height: 240, layout: 'none', clip: true,
  fill: { type: 'gradient', gradientType: 'radial', colors: [{ color: '#1d4a6b', position: 0 }, { color: '#070b12', position: 1 }] },
  children: [
    { type: 'ellipse', id: name + 'P', x: 50, y: 60, width: 120, height: 120, fill: '#5f8f7e' },
    { type: 'frame', id: name + 'C', x: 270, y: 30, width: 130, height: 170, cornerRadius: 6, fill: '#0d1117E8', layout: 'vertical', gap: 8, padding: 12,
      children: [{ type: 'text', id: name + 'T', content: title.split(' | ')[0].toUpperCase(), fontSize: 14, fontWeight: '700', fill: '#FFFFFF' }] },
  ],
});
const r = await page.evaluate(ops => window.__penAgent('applyOps', { operations: ops }), [
  { op: 'insert', node: scene('stOld', -6000, 'HubPlanet | PICKED 12-13: 32 Card') },
  { op: 'insert', node: scene('stNew', -5540, 'HubPlanet | v2 card (new design)') },
  { op: 'insert', node: { type: 'frame', id: 'stTiny', name: 'Tiny', x: -5080, y: 0, width: 60, height: 40, fill: '#333' } },
]);
if (r?.error) console.log('setup', JSON.stringify(r));
const prop = k => page.evaluate(async k => (await import('/src/editor/tree.ts')).currentTree()?.byKey.get(k)?.props.status ?? null, k);
const marks = () => page.evaluate(() => [...document.querySelectorAll('.status-mark')].map(m => ({ s: m.dataset.status, tag: m.querySelector('.status-tag')?.textContent ?? null, w: m.getBoundingClientRect().width })));
const key = async (code) => {
  await page.keyboard.down('Alt');
  await page.keyboard.press(code);
  await page.keyboard.up('Alt');
  await sleep(200);
};
const select = keys => page.evaluate(k => window.__penStore.getState().select(k), keys);
await page.evaluate(() => window.__penStore.getState().setView({ zoom: 1, x: 6080, y: 120 }));
await page.click('#pen-canvas', { offset: { x: 1300, y: 860 } }).catch(() => {});

// Keys.
await select(['stOld']);
await key('KeyR');
ok('Alt+R marks a frame out of date', (await prop('stOld')) === 'outdated');
await select(['stNew']);
await key('KeyG');
ok('Alt+G marks a frame up to date', (await prop('stNew')) === 'current');
await sleep(300);
let m = await marks();
ok('the canvas outlines both, with their tags', m.length === 2 && m.some(x => x.s === 'outdated' && /out of date/i.test(x.tag)) && m.some(x => x.s === 'current' && /up to date/i.test(x.tag)), JSON.stringify(m));
await key('KeyG');
ok('Alt+G again clears it', (await prop('stNew')) === null);
await page.keyboard.down('Control');
await page.keyboard.press('KeyZ');
await page.keyboard.up('Control');
await sleep(200);
ok('undo brings it back (one step each)', (await prop('stNew')) === 'current');

// A layer inside a screen marks the screen; small frames get no tag.
await select(['stNewP']);
await key('KeyR');
ok('Alt+R on a layer inside a screen marks the screen', (await prop('stNewP')) === null && (await prop('stNew')) === 'outdated', String(await prop('stNew')));
await key('KeyG');
await select(['stTiny']);
await key('KeyR');
await sleep(300);
m = await marks();
const tiny = m.find(x => x.w < 90);
ok('a small frame gets the outline without the tag', !!tiny && tiny.tag === null, JSON.stringify(tiny));
await key('KeyR');

// Design panel.
await select(['stOld']);
await page.evaluate(() => window.__penStore.setState({ rightOpen: true }));
await sleep(300);
const seg = await page.evaluate(() => [...document.querySelectorAll('.status-seg button')].map(b => ({ t: b.textContent, on: b.classList.contains('on') })));
ok('the design panel shows the status', seg.length === 3 && seg.find(b => b.on)?.t === 'Out of date', JSON.stringify(seg));
await page.evaluate(() => [...document.querySelectorAll('.status-seg button')].find(b => b.textContent === 'Up to date').click());
await sleep(200);
ok('and sets it', (await prop('stOld')) === 'current');
await page.evaluate(() => [...document.querySelectorAll('.status-seg button')].find(b => b.textContent === 'Out of date').click());
await sleep(200);

// Right-click menu on the canvas.
const box = await page.evaluate(async () => { const r = (await import('/src/editor/measure.ts')).nodeScreenRect('stNew'); return { x: r.left + 110, y: r.top + 120 }; }); // on the planet: a layer inside the screen
await page.mouse.click(box.x, box.y, { button: 'right' });
await sleep(300);
const menu = await page.evaluate(() => [...document.querySelectorAll('.menu *')].map(e => e.childElementCount === 0 ? e.textContent : '').filter(Boolean));
ok('the right-click menu has the status (of the screen, right-clicked inside it)', ['Status of the screen', 'Up to date', 'Out of date', 'Clear status'].every(t => menu.includes(t)), menu.filter(t => /date|Status/.test(t)).join(', '));
await page.evaluate(() => [...document.querySelectorAll('.menu *')].find(e => e.childElementCount === 0 && e.textContent === 'Out of date').closest('button, [role=menuitem], .menu-item, div').click());
await sleep(200);
ok('and sets it', (await prop('stNew')) === 'outdated', String(await prop('stNew')));
await page.keyboard.press('Escape');
await select(['stNew']);
await key('KeyG');
await key('KeyG');
if ((await prop('stNew')) !== 'current') {
  await select(['stNew']);
  await key('KeyG');
}

// Layers panel.
await page.evaluate(() => window.__penStore.setState({ leftOpen: true, leftTab: 'layers' }));
await sleep(300);
const dots = await page.evaluate(() => ({ old: document.querySelector('[data-row="stOld"] .row-status')?.className, now: document.querySelector('[data-row="stNew"] .row-status')?.className }));
ok('the layers panel shows a dot per marked frame', /outdated/.test(dots.old ?? '') && /current/.test(dots.now ?? ''), JSON.stringify(dots));

// The design itself (what screenshots and exports see) has no marker.
const png = await page.evaluate(() => window.__penAgent('screenshot', { id: 'stOld', scale: 1 }));
const red = await page.evaluate(async src => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, 4).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 120 && d[i + 2] < 120) n++;
  return n;
}, png.dataUrl);
ok('a screenshot of the frame has no red outline', red === 0, `${red} red pixels on the top rows`);

if (shot) {
  await select([]);
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 1.2, x: 7400, y: 160 }));
  await sleep(600);
  await page.screenshot({ path: shot });
  console.log('screenshot', shot);
}
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
