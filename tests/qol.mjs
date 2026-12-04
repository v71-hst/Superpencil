// The 1.3.0 quality-of-life set: paste in place, replace with clipboard, copy / paste style, select matching,
// copy as PNG, auto-scroll at the canvas edges, saved views, the quick switcher (Ctrl+P), Roblox screens (device
// frames + the shading of what Roblox's top bar and the device cover).
// Usage: node qol.mjs <url of any design on the dev server>     (dev server: imports /src)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { launchOptions } from './browser.mjs';
const [, , url] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const origin = new URL(url).origin;
const workspace = (await (await fetch(origin + '/api/info')).json()).workspace;
const file = path.join(workspace, '__qol.spen');
fs.writeFileSync(
  file,
  JSON.stringify({
    version: '2.21',
    children: [
      {
        type: 'frame', id: 'qHome', name: 'Home', x: 0, y: 0, width: 400, height: 300, fill: '#FFFFFF', layout: 'none',
        children: [
          { type: 'rectangle', id: 'qA', name: 'Red A', x: 10, y: 10, width: 50, height: 50, fill: '#FF0000', cornerRadius: 12, stroke: '#000000', strokeWidth: 3 },
          { type: 'rectangle', id: 'qB', name: 'Red B', x: 80, y: 10, width: 50, height: 50, fill: '#FF0000' },
          { type: 'rectangle', id: 'qC', name: 'Blue C', x: 150, y: 10, width: 50, height: 50, fill: '#0000FF' },
          { type: 'text', id: 'qT', name: 'Title', x: 10, y: 100, content: 'Hello', fontFamily: 'Inter', fontSize: 24, fontWeight: '700', fill: '#111111' },
        ],
      },
      { type: 'frame', id: 'qShop', name: 'Shop Screen', x: 3000, y: 0, width: 400, height: 300, fill: '#EEEEEE', layout: 'none', children: [] },
    ],
  }),
);

const browser = await puppeteer.launch(launchOptions({ headless: true }));
await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
page.on('dialog', d => d.accept().catch(() => {}));
await page.goto(`${origin}/?file=__qol.spen`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
const S = fn => page.evaluate(fn);
const node = id => page.evaluate(id => {
  const f = (l) => { for (const n of l) { if (n.id === id) return n; const c = n.children && f(n.children); if (c) return c; } };
  return JSON.parse(JSON.stringify(f(window.__penStore.getState().doc.children) ?? null));
}, id);
const select = ids => page.evaluate(ids => window.__penStore.getState().select(ids), ids);
const ops = (fn, ...a) => page.evaluate(async (fn, a) => (await import('/src/editor/ops.ts'))[fn](...a), fn, a);
const tools = (fn, ...a) => page.evaluate(async (fn, a) => (await import('/src/editor/layerTools.ts'))[fn](...a), fn, a);
const view = () => S(() => ({ ...window.__penStore.getState().view }));
const children = () => S(() => window.__penStore.getState().doc.children.map(n => ({ id: n.id, name: n.name, type: n.type, x: n.x, y: n.y })));
const homeKids = () => S(() => window.__penStore.getState().doc.children[0].children.map(n => ({ id: n.id, name: n.name, x: n.x, y: n.y })));
const focus = () => page.evaluate(() => document.getElementById('pen-canvas')?.focus());

try {
  // 1. Paste in place: same parent, same position.
  await select(['qA']);
  await ops('copySelection');
  await ops('paste', undefined, 'inPlace');
  await sleep(150);
  const kids = await homeKids();
  const copyA = kids.at(-1);
  ok('paste in place: same parent, same spot', kids.length === 5 && copyA.name === 'Red A' && copyA.x === 10 && copyA.y === 10, JSON.stringify(copyA));

  // 1b. Replace with clipboard: Blue C becomes a copy of Red A, where Blue C was.
  await select(['qC']);
  await ops('paste', undefined, 'replace');
  await sleep(150);
  const afterReplace = await homeKids();
  const atC = afterReplace.find(n => n.x === 150 && n.y === 10);
  ok('replace with clipboard: swapped in place', !afterReplace.some(n => n.id === 'qC') && atC?.name === 'Red A', JSON.stringify(afterReplace.map(n => n.name)));

  // 2. Copy / paste style: A's corners and stroke onto B; text style only onto text.
  await select(['qA']);
  await tools('copyStyle');
  await select(['qB']);
  await tools('pasteStyle');
  const b = await node('qB');
  ok('paste style: fills, corners and stroke copied', b.cornerRadius === 12 && b.stroke === '#000000' && b.strokeWidth === 3 && b.fill === '#FF0000', JSON.stringify(b));
  await select(['qT']);
  await tools('copyStyle');
  await select(['qB']);
  await tools('pasteStyle');
  const b2 = await node('qB');
  ok('a text style does not put font settings on a rectangle', b2.fontSize === undefined && b2.fill === '#111111' && b2.cornerRadius === undefined, JSON.stringify(b2));

  // 3. Select matching: same fill.
  await page.evaluate(() => window.__penStore.getState().edit(d => { d.children[0].children.find(n => n.id === 'qB').fill = '#FF0000'; }));
  await select(['qA']);
  await tools('selectMatching', 'fill');
  const sel = await S(() => window.__penStore.getState().selection);
  ok('select matching: every layer with the same fill', sel.length === 4 && sel.includes('qA') && sel.includes('qB'), JSON.stringify(sel));

  // 4. Copy as PNG: a picture on the clipboard.
  await select(['qHome']);
  await tools('copyAsPng');
  const img = await S(async () => {
    try {
      const items = await navigator.clipboard.read();
      const it = items.find(i => i.types.includes('image/png'));
      if (!it) return null;
      const bmp = await createImageBitmap(await it.getType('image/png'));
      return { w: bmp.width, h: bmp.height };
    } catch (e) {
      return String(e);
    }
  });
  ok('copy as PNG: the layer at twice its size', img && img.w === 800 && img.h === 600, JSON.stringify(img));

  // 6. Auto-scroll: drag a layer to the right edge and hold: the view scrolls and the layer keeps up.
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 1, x: 300, y: 200 }));
  await sleep(300);
  await select([]);
  const r0 = await page.evaluate(async () => { const r = (await import('/src/editor/measure.ts')).nodeScreenRect('qB'); return r && { left: r.left, top: r.top }; });
  const v0 = await view();
  await page.mouse.move(r0.left + 20, r0.top + 20);
  await page.mouse.down();
  await page.mouse.move(r0.left + 120, r0.top + 20, { steps: 5 });
  await page.mouse.move(1395, r0.top + 20, { steps: 10 });
  await sleep(700);
  const v1 = await view();
  const bMid = await node('qB');
  await page.mouse.up();
  await sleep(200);
  const bEnd = await node('qB');
  ok('dragging to the edge scrolls the canvas', v1.x < v0.x - 100, `${v0.x} -> ${v1.x}`);
  ok('the dragged layer keeps moving with the scroll', bEnd.x > 1395 - 300 - 10 + 100, `layer x ${bEnd.x} (mid-drag ${bMid.x})`);

  // 7. Saved views: Ctrl+Alt+1 saves, Alt+1 travels back.
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 0.5, x: 100, y: 50 }));
  await sleep(200);
  await focus();
  await page.keyboard.down('Control');
  await page.keyboard.down('Alt');
  await page.keyboard.press('Digit1');
  await page.keyboard.up('Alt');
  await page.keyboard.up('Control');
  const savedDoc = await S(() => window.__penStore.getState().doc.savedViews);
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 2, x: -4000, y: -900 }));
  await sleep(100);
  await page.keyboard.down('Alt');
  await page.keyboard.press('Digit1');
  await page.keyboard.up('Alt');
  await sleep(900);
  const back = await view();
  ok('saved view: kept in the design, and Alt+1 goes back', !!savedDoc?.['1'] && Math.abs(back.zoom - 0.5) < 1e-3 && Math.abs(back.x - 100) < 1 && Math.abs(back.y - 50) < 1, JSON.stringify({ savedDoc, back }));

  // 5. Quick switcher: Ctrl+P, type, Enter.
  await select([]);
  await focus();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyP');
  await page.keyboard.up('Control');
  await sleep(200);
  const opened = await S(() => !!document.querySelector('.qs-input'));
  await page.keyboard.type('shop scr');
  await sleep(100);
  const firstRow = await S(() => document.querySelector('.qs-row.active .qs-label')?.textContent);
  await page.keyboard.press('Enter');
  await sleep(900);
  const picked = await S(() => window.__penStore.getState().selection);
  ok('Ctrl+P opens the switcher; typing finds a frame; Enter selects it', opened && firstRow === 'Shop Screen' && picked[0] === 'qShop', JSON.stringify({ opened, firstRow, picked }));
  await focus();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyP');
  await page.keyboard.up('Control');
  await sleep(150);
  await page.keyboard.type('>zoom to fit');
  await sleep(100);
  const cmd = await S(() => document.querySelector('.qs-row.active .qs-label')?.textContent);
  await page.keyboard.press('Escape');
  ok('">" lists commands', cmd === 'Zoom to fit', cmd);

  // 8. Roblox screens.
  await page.evaluate(async () => (await import('/src/editor/robloxScreens.ts')).createRobloxScreen('iphone-16-pro'));
  // It travels into view: measure once it has arrived.
  await page.waitForFunction(() => !window.__penCamera?.moving(), { timeout: 5000 }).catch(() => {});
  await sleep(300);
  const phone = (await children()).at(-1);
  const pn = await node(phone.id);
  ok('a Roblox screen frame is the device size', pn.width === 874 && pn.height === 402 && pn.robloxDevice === 'iphone-16-pro', JSON.stringify({ w: pn.width, h: pn.height, d: pn.robloxDevice }));
  const covers = await S(() => [...document.querySelectorAll('.roblox-cover')].map(e => ({ w: parseFloat(e.style.width), h: parseFloat(e.style.height), t: e.textContent })));
  const z = (await view()).zoom;
  const bar = covers.find(c => /top bar/.test(c.t ?? '') || Math.abs(c.h / z - 58) < 0.5);
  const notches = covers.filter(c => Math.abs(c.w / z - 62) < 0.5);
  ok('it shades the 58 px top bar and both 62 px notches', !!bar && Math.abs(bar.h / z - 58) < 0.5 && notches.length === 2, JSON.stringify(covers.map(c => ({ w: +(c.w / z).toFixed(1), h: +(c.h / z).toFixed(1) }))));
  await page.evaluate(async id => (await import('/src/editor/robloxScreens.ts')).setFrameDevice(id, 'iphone-16-pro', true), phone.id);
  const pp = await node(phone.id);
  ok('portrait swaps the size', pp.width === 402 && pp.height === 874 && pp.robloxPortrait === true, `${pp.width}×${pp.height}`);
  await page.evaluate(async () => (await import('/src/editor/robloxScreens.ts')).setRobloxSettings({ overlay: false }));
  await sleep(100);
  const hidden = await S(() => document.querySelectorAll('.roblox-cover').length);
  await page.evaluate(async () => (await import('/src/editor/robloxScreens.ts')).setRobloxSettings({ overlay: true }));
  ok('the shading can be turned off', hidden === 0, String(hidden));
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  fs.rmSync(file, { force: true });
}
