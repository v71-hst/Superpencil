// Smooth zoom (src/editor/smoothZoom.ts): a wheel notch glides to a fixed step instead of jumping, the point under
// the pointer stays put, fast notches add up, Ctrl+Shift is the fine step, a touchpad pinch applies as it comes,
// Z + drag zooms, the settings change all of it and are kept, and "wheel zooms" swaps pan and zoom.
// Usage: node smoothzoom.mjs <url of any design>     (dev server: it imports /src)
import puppeteer from 'puppeteer-core';
import { launchOptions } from './browser.mjs';
const [, , url] = process.argv;
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await new Promise(r => setTimeout(r, 1500));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const view = () => page.evaluate(() => ({ ...window.__penStore.getState().view }));
const setView = v => page.evaluate(v => window.__penStore.getState().setView(v), v);
const settings = p => page.evaluate(p => localStorage.setItem('pen.zoomSettings', JSON.stringify(p)), p);
// A point on the canvas, and the world point under it.
const P = { x: 700, y: 450 };
// The editor's own conversion (needs the dev server, which serves /src).
const worldAt = (_v, p) => page.evaluate(async p => (await import('/src/editor/measure.ts')).clientToWorld(p.x, p.y), p);
const wheel = (dy, opts = {}) =>
  page.evaluate(
    ({ dy, opts, P }) => {
      const el = document.elementFromPoint(P.x, P.y);
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, clientX: P.x, clientY: P.y, bubbles: true, cancelable: true, ...opts }));
    },
    { dy, opts, P },
  );
// Zoom values seen every 8 ms for `ms`.
const trace = ms => page.evaluate(ms => new Promise(r => { const out = []; const t0 = performance.now(); const iv = setInterval(() => { out.push(window.__penStore.getState().view.zoom); if (performance.now() - t0 > ms) { clearInterval(iv); r(out); } }, 8); }), ms);
const close = (a, b, tol = 0.002) => Math.abs(a / b - 1) < tol;

await setView({ zoom: 1, x: 0, y: 0 });
const w0 = await worldAt(await view(), P);

// One notch: glides (several values in between), ends at exactly +15%.
await wheel(-100, { ctrlKey: true });
const seen = await trace(450);
const v1 = await view();
const between = new Set(seen.filter(z => z > 1.001 && z < 1.149).map(z => z.toFixed(4))).size;
ok('a wheel notch glides instead of jumping', between >= 4, `${between} values in between`);
ok('it ends at one step (15%)', close(v1.zoom, 1.15), v1.zoom.toFixed(4));
const w1 = await worldAt(v1, P);
ok('the point under the pointer stays put', Math.hypot(w1.x - w0.x, w1.y - w0.y) < 0.05, JSON.stringify({ w0, w1 }));

// Fast notches add up: five in a row reach 1.15^5 from where they started.
await setView({ zoom: 1, x: 0, y: 0 });
for (let i = 0; i < 5; i++) {
  await wheel(-100, { ctrlKey: true });
  await sleep(15);
}
await sleep(700);
ok('fast notches add up', close((await view()).zoom, Math.pow(1.15, 5), 0.003), (await view()).zoom.toFixed(4));

// Fine zoom: Ctrl+Shift divides the step by 4.
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(-100, { ctrlKey: true, shiftKey: true });
await sleep(600);
ok('Ctrl+Shift+wheel is the fine step (15% / 4)', close((await view()).zoom, 1.0375), (await view()).zoom.toFixed(4));

// A pinch (Ctrl + small fractional deltas) applies at once.
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(-12.5, { ctrlKey: true });
const pinch = (await view()).zoom;
ok('a touchpad pinch applies as it comes', close(pinch, Math.exp(12.5 * 0.0035)), pinch.toFixed(4));

// Z + drag: right zooms in around the press.
await setView({ zoom: 1, x: 0, y: 0 });
await page.mouse.move(P.x, P.y);
await page.keyboard.down('z');
await page.mouse.down();
await page.mouse.move(P.x + 100, P.y, { steps: 5 });
await page.mouse.up();
await page.keyboard.up('z');
const vd = await view();
const wd = await worldAt(vd, P);
ok('Z + drag right zooms in around where it was pressed', close(vd.zoom, Math.exp(0.6), 0.01) && Math.hypot(wd.x - w0.x, wd.y - w0.y) < 0.05, `${vd.zoom.toFixed(3)}`);

// Settings: smoothness 0 jumps, a 40% step, and they stay after a reload. Wheel zooms without Ctrl.
await settings({ smoothness: 0, wheelStep: 0.4, wheelZooms: true });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(-100);
ok('smoothness 0 is instant, the step is the setting, and the plain wheel zooms', close((await view()).zoom, 1.4), (await view()).zoom.toFixed(4));
const before = await view();
await wheel(100, { ctrlKey: true });
const after = await view();
ok('with "wheel zooms", Ctrl+wheel pans instead', after.zoom === before.zoom && after.y !== before.y, JSON.stringify({ before, after }));
await page.evaluate(() => localStorage.removeItem('pen.zoomSettings'));

// Something else changing the view mid-glide wins (zoom to fit while a glide is under way).
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(-100, { ctrlKey: true });
await sleep(30);
await setView({ zoom: 0.5, x: 10, y: 10 });
await sleep(400);
ok('a view change from elsewhere stops the glide', (await view()).zoom === 0.5, (await view()).zoom);
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
