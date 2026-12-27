// Copy and paste between designs (src/editor/crossCopy.ts) and the right-click menu (src/ui/ContextMenu.tsx).
// Writes two designs into the served folder: A has a colour variable, a component, a frame with an instance of it,
// a layer using the variable and a picture fill; B has none of these. Copies the frame in A and pastes it in B: the
// instance must arrive detached, the variable added, the frame in view; pasted back into A, the instance stays an
// instance. Then the right-click menu on the canvas and on a layer row: it selects what was clicked, "Copy node ID"
// puts the id on the clipboard, "Paste here" pastes at the click. Last, extension/copyAssets.ts on folders on disk.
// Usage: node crosscopy.mjs <url of any design on the dev server>     (dev server: imports /src)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchOptions } from './browser.mjs';
import { copyAssets } from '../extension/copyAssets.ts';
const [, , url] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

const origin = new URL(url).origin;
const workspace = (await (await fetch(origin + '/api/info')).json()).workspace;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
fs.mkdirSync(path.join(workspace, 'images'), { recursive: true });
fs.writeFileSync(path.join(workspace, 'images', '__cc-pic.png'), PNG);
const A = {
  version: '2.21',
  variables: { ccBrand: { type: 'color', value: '#FF3366' } },
  children: [
    { type: 'frame', id: 'ccBtn', name: 'CC Button', reusable: true, x: 0, y: 0, width: 120, height: 40, fill: '#222222', layout: 'none', children: [{ type: 'rectangle', id: 'ccBtnDot', x: 10, y: 10, width: 20, height: 20, fill: '$ccBrand' }] },
    {
      type: 'frame', id: 'ccScreen', name: 'CC Screen', x: 200, y: 0, width: 300, height: 400, fill: '#FFFFFF', layout: 'none',
      children: [
        { type: 'ref', id: 'ccInst', ref: 'ccBtn', x: 20, y: 20 },
        { type: 'rectangle', id: 'ccBar', x: 20, y: 80, width: 200, height: 30, fill: '$ccBrand' },
        { type: 'rectangle', id: 'ccPic', x: 20, y: 130, width: 100, height: 100, fill: { type: 'image', url: './images/__cc-pic.png', mode: 'cover' } },
      ],
    },
  ],
};
const B = { version: '2.21', children: [{ type: 'frame', id: 'bHome', name: 'B Home', x: 5000, y: 5000, width: 200, height: 200, fill: '#EEEEEE', layout: 'none', children: [] }] };
const fa = path.join(workspace, '__cc-a.spen'), fb = path.join(workspace, '__cc-b.spen');
fs.writeFileSync(fa, JSON.stringify(A));
fs.writeFileSync(fb, JSON.stringify(B));

const browser = await puppeteer.launch(launchOptions({ headless: true }));
await browser.defaultBrowserContext().overridePermissions(origin, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
// Leaving a design with unsaved changes asks first: say yes (these are throwaway files).
page.on('dialog', d => d.accept().catch(() => {}));
const open = async file => {
  await page.goto(`${origin}/?file=${file}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(f => window.__penStore?.getState().doc && window.__penStore.getState().file?.path?.endsWith(f), { timeout: 60000 }, file);
  await sleep(1500);
};
const ops = (fn, arg) => page.evaluate(async (fn, arg) => (await import('/src/editor/ops.ts'))[fn](arg), fn, arg);
const doc = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__penStore.getState().doc)));
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const find = (n, pred) => (pred(n) ? n : (n.children ?? []).map(c => find(c, pred)).find(Boolean));
const refsIn = n => (n.type === 'ref' ? 1 : 0) + (n.children ?? []).reduce((a, c) => a + refsIn(c), 0);

try {
  await open('__cc-a.spen');
  await page.evaluate(() => window.__penStore.getState().select(['ccScreen']));
  await ops('copySelection');
  const payload = JSON.parse(await clip());
  ok('a copy carries the layers, a detached version, the variables it uses and where it came from', payload.penNodes?.[0]?.id === 'ccScreen' && refsIn(payload.detached[0]) === 0 && payload.variables?.ccBrand?.value === '#FF3366' && /__cc-a\.spen$/.test(payload.source), JSON.stringify({ vars: Object.keys(payload.variables ?? {}), source: payload.source }));

  // Into B: no component, no variable there.
  await open('__cc-b.spen');
  await page.evaluate(() => window.__penStore.getState().select([]));
  await ops('paste');
  await sleep(300);
  const db = await doc();
  const pasted = db.children.find(n => n.name === 'CC Screen');
  ok('pasted into another design', !!pasted, db.children.map(n => n.name).join(', '));
  ok('an instance of a component the design lacks arrives as plain layers', pasted && refsIn(pasted) === 0 && !!find(pasted, n => n.name === 'CC Button' || (n.children ?? []).some(c => c.fill === '$ccBrand')), pasted ? JSON.stringify(pasted.children.map(c => c.type)) : '');
  ok('the variable it uses is added', db.variables?.ccBrand?.value === '#FF3366', JSON.stringify(db.variables));
  const v = await page.evaluate(() => ({ ...window.__penStore.getState().view }));
  const cx = (700 - v.x) / v.zoom, cy = (450 - v.y) / v.zoom;
  ok('it lands in view, not at its old position', pasted && Math.abs(pasted.x + 150 - cx) < 400 / v.zoom + 50 && Math.abs(pasted.y + 200 - cy) < 400 / v.zoom + 50 && !(pasted.x === 200 && pasted.y === 0), pasted ? `${pasted.x},${pasted.y}` : '');
  ok('the picture reference still points at the file', !!find(pasted, n => n.fill?.url === './images/__cc-pic.png'));
  const note = await page.evaluate(() => window.__penStore.getState().toast?.text ?? '');
  ok('the user is told what happened', /detached/.test(note) && /variable/.test(note), (note.match(/Pasted from another design[^\n]*/) ?? [''])[0]);

  // Back into A, its own design: the instance stays an instance.
  await open('__cc-a.spen');
  await page.evaluate(() => window.__penStore.getState().select([]));
  await ops('paste');
  await sleep(300);
  const da = await doc();
  const again = da.children.filter(n => n.name === 'CC Screen');
  ok('pasted back into the same design, instances stay instances', again.length === 2 && refsIn(again[1]) === 1, `${again.length} screens`);

  // Right-click menu on the canvas, on a layer that is not selected.
  await page.evaluate(() => window.__penStore.getState().select([]));
  const box = await page.evaluate(async () => {
    const m = await import('/src/editor/measure.ts');
    const r = m.nodeScreenRect('ccBar');
    return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y, { button: 'right' });
  await sleep(200);
  const labels = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map(b => b.textContent));
  const selAfter = await page.evaluate(() => window.__penStore.getState().selection);
  ok('right-click opens the menu and selects what was clicked', labels.includes('Copy as') && labels.some(l => l.startsWith('Paste here')) && selAfter.length === 1, `${selAfter} | ${labels.length} items`);
  // Copying the id lives in the "Copy as" submenu (2.0).
  await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].find(b => b.textContent === 'Copy as').click());
  await sleep(150);
  await page.evaluate(() => [...document.querySelectorAll('.menu.sub .menu-item')].find(b => b.textContent === 'Node ID').click());
  await sleep(200);
  ok('"Copy as > Node ID" puts the id on the clipboard', (await clip()) === selAfter[0], await clip());

  // Paste here: copy the bar, right-click empty canvas far from everything, Paste here.
  await page.evaluate(() => window.__penStore.getState().select(['ccBar']));
  await ops('copySelection');
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 1, x: -3000, y: -3000 }));
  await sleep(300);
  await page.mouse.click(600, 500, { button: 'right' });
  await sleep(200);
  await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].find(b => b.textContent.startsWith('Paste here')).click());
  await sleep(400);
  const placed = (await doc()).children.at(-1);
  const at = await page.evaluate(async () => (await import('/src/editor/measure.ts')).clientToWorld(600, 500));
  ok('"Paste here" pastes where you clicked', placed.type === 'rectangle' && Math.abs(placed.x - at.x) <= 1 && Math.abs(placed.y - at.y) <= 1, `${placed.x},${placed.y} vs ${Math.round(at.x)},${Math.round(at.y)}`);

  // On a layer row.
  await page.evaluate(() => window.__penStore.setState({ leftOpen: true }));
  await sleep(300);
  const row = await page.$('[data-row="ccBtn"]');
  if (row) {
    await row.click({ button: 'right' });
    await sleep(200);
  }
  const rowLabels = await page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].map(b => b.textContent));
  ok('right-click on a layer row opens the menu for it', !!row && rowLabels.some(l => l.startsWith('Remove component')) && (await page.evaluate(() => window.__penStore.getState().selection.join())) === 'ccBtn', rowLabels.slice(0, 4).join(', '));
  ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  await browser.close();
  for (const f of [fa, fb, path.join(workspace, 'images', '__cc-pic.png')]) fs.rmSync(f, { force: true });
}

// copyAssets (the extension's file copying when pasting from a design in another folder).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-assets-'));
const src = path.join(tmp, 'src'), dst = path.join(tmp, 'dst');
fs.mkdirSync(path.join(src, 'images'), { recursive: true });
fs.mkdirSync(path.join(src, 'shaders'), { recursive: true });
fs.mkdirSync(dst);
fs.writeFileSync(path.join(src, 'images', 'a.png'), PNG);
fs.writeFileSync(path.join(src, 'shaders', 's.glsl'), 'void main(){}');
const r1 = copyAssets(src, dst, ['./images/a.png', './shaders/s.glsl', './images/missing.png']);
ok('files are copied next to the other design at the same paths', r1.copied === 2 && fs.existsSync(path.join(dst, 'images', 'a.png')) && fs.existsSync(path.join(dst, 'shaders', 's.glsl')) && Object.keys(r1.map).length === 0, JSON.stringify(r1));
const r2 = copyAssets(src, dst, ['./images/a.png']);
ok('the same file already there is not copied again', r2.copied === 0 && Object.keys(r2.map).length === 0, JSON.stringify(r2));
fs.writeFileSync(path.join(src, 'images', 'a.png'), Buffer.concat([PNG, Buffer.from([0])]));
const r3 = copyAssets(src, dst, ['./images/a.png']);
ok('a different file with the same name gets a new name, and the reference follows', r3.copied === 1 && r3.map['./images/a.png'] === './images/a-2.png' && fs.existsSync(path.join(dst, 'images', 'a-2.png')), JSON.stringify(r3));
fs.rmSync(tmp, { recursive: true, force: true });
