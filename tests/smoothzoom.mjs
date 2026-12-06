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
// PEN_PERF=1: run everything with performance mode on (the camera must behave the same).
if (process.env.PEN_PERF) await page.evaluateOnNewDocument(() => localStorage.setItem('pen.perfMode', '1'));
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

// One notch: glides (several values in between), ends at exactly +15%. The values are read every animation frame
// in the page, starting in the same task as the notch: how many frames there are depends on the machine (a stalled
// frame now lands as far into the glide as the clock says), so the check is that the zoom does not reach the step
// at once and passes through values on the way.
const glide = await page.evaluate(P => new Promise(r => {
  const z = () => window.__penStore.getState().view.zoom;
  document.elementFromPoint(P.x, P.y).dispatchEvent(new WheelEvent('wheel', { deltaY: -100, deltaMode: 0, clientX: P.x, clientY: P.y, ctrlKey: true, bubbles: true, cancelable: true }));
  const first = z(), out = [], t0 = performance.now();
  const f = () => { out.push(z()); if (performance.now() - t0 < 650) requestAnimationFrame(f); else r({ first, out }); };
  requestAnimationFrame(f);
}), P);
const v1 = await view();
const between = new Set(glide.out.filter(z => z > 1.001 && z < 1.149).map(z => z.toFixed(4))).size;
ok('a wheel notch glides instead of jumping', glide.first < 1.001 && between >= 2, `first ${glide.first.toFixed(4)}, ${between} values in between`);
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
await sleep(500);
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
// ---- pan, momentum, flights, arrows ----
const traceView = ms => page.evaluate(ms => new Promise(r => { const out = []; const t0 = performance.now(); const iv = setInterval(() => { const v = window.__penStore.getState().view; out.push({ ...v }); if (performance.now() - t0 > ms) { clearInterval(iv); r(out); } }, 8); }), ms);
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(100);
const scroll = await traceView(500);
const mid = new Set(scroll.filter(v => v.y < -1 && v.y > -99).map(v => v.y.toFixed(1))).size;
ok('a wheel notch scroll glides', mid >= 4 && Math.abs(scroll.at(-1).y + 100) < 0.6, `${mid} in between, ends at ${scroll.at(-1).y.toFixed(2)}`);
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(7.5);
ok('a touchpad scroll follows at once', Math.abs((await view()).y + 7.5) < 1e-6, (await view()).y);

// Momentum: a fast space-drag let go while moving keeps going, then stops; a click catches it.
await setView({ zoom: 1, x: 0, y: 0 });
await page.mouse.move(400, 450);
await page.keyboard.down('Space');
await page.mouse.down();
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(400 + i * 40, 450);
  await sleep(10);
}
await page.mouse.up();
await page.keyboard.up('Space');
const atRelease = (await view()).x;
await sleep(150);
const coasting = (await view()).x;
await sleep(1500);
const stopped = (await view()).x;
await sleep(200);
ok('a flick-pan coasts on and then stops', coasting > atRelease + 20 && stopped >= coasting && Math.abs((await view()).x - stopped) < 0.01, JSON.stringify({ atRelease, coasting, stopped }));
await setView({ zoom: 1, x: 0, y: 0 });
await page.keyboard.down('Space');
await page.mouse.down();
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(400 + i * 40, 450);
  await sleep(10);
}
await page.mouse.up();
await page.keyboard.up('Space');
await sleep(60);
await page.mouse.down({ button: 'middle' });
await page.mouse.up({ button: 'middle' });
const caught = (await view()).x;
await sleep(300);
ok('a press catches a coasting view', Math.abs((await view()).x - caught) < 0.01, `${caught} -> ${(await view()).x}`);

// Zoom to fit travels: in-between views, ending exactly where an instant fit ends.
await page.evaluate(async () => { const o = await import('/src/editor/ops.ts'); o.zoomToFit(true); });
const fitView = await view();
await setView({ zoom: 3, x: -2000, y: -900 });
await page.evaluate(async () => { const o = await import('/src/editor/ops.ts'); o.zoomToFit(); });
const fly = await traceView(700);
const flyMid = fly.filter(v => Math.abs(v.zoom - 3) > 0.01 && Math.abs(v.zoom / fitView.zoom - 1) > 0.01).length;
const end = await view();
ok('zoom to fit travels there instead of cutting', flyMid >= 5 && close(end.zoom, fitView.zoom, 1e-6) && Math.abs(end.x - fitView.x) < 0.01 && Math.abs(end.y - fitView.y) < 0.01, `${flyMid} views on the way`);

// Arrows with nothing selected pan (with a selection they still nudge: features.mjs).
await page.evaluate(() => window.__penStore.getState().select([]));
await setView({ zoom: 1, x: 0, y: 0 });
await page.mouse.click(5, 5).catch(() => {});
await page.evaluate(() => document.querySelector('[tabindex]')?.focus?.());
await page.keyboard.press('ArrowRight');
await sleep(500);
ok('arrow keys pan the view when nothing is selected', Math.abs((await view()).x + 60) < 0.6, (await view()).x);
// Zooming in the middle of a drag-pan (Ctrl+wheel, a pinch, or the wheel turning while the middle button is held):
// the point you grabbed stays under the pointer, and the zoom still finishes. (The pan used to be re-applied from
// where the drag started, at the new zoom, which threw the view somewhere else on the next move.)
await setView({ zoom: 1, x: 0, y: 0 });
await page.mouse.move(400, 450);
const grabbed = await worldAt(null, { x: 400, y: 450 });
await page.mouse.down({ button: 'middle' });
await page.mouse.move(500, 450, { steps: 4 });
await page.evaluate(() => document.elementFromPoint(500, 450).dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, clientX: 500, clientY: 450, bubbles: true, cancelable: true })));
await sleep(60);
await page.mouse.move(520, 450, { steps: 2 });
await sleep(500);
await page.mouse.move(560, 470, { steps: 4 });
await page.mouse.up({ button: 'middle' });
await sleep(50);
const held = await worldAt(null, { x: 560, y: 470 });
ok('zooming mid-pan keeps the grabbed point under the pointer', Math.hypot(held.x - grabbed.x, held.y - grabbed.y) < 0.5, JSON.stringify({ grabbed, held }));
ok('and the zoom finishes', close((await view()).zoom, 1.15, 0.003), (await view()).zoom.toFixed(4));
// Classic movement (Settings > Movement > Style): everything at once, as before 1.2.0.
await settings({ classic: true });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await sleep(1500);
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(-100, { ctrlKey: true });
ok('classic: a wheel notch zooms at once, about 42%', close((await view()).zoom, Math.exp(0.35)), (await view()).zoom.toFixed(4));
await setView({ zoom: 1, x: 0, y: 0 });
await wheel(100);
ok('classic: a wheel scroll moves at once', Math.abs((await view()).y + 100) < 1e-6, (await view()).y);
await page.evaluate(async () => { const o = await import('/src/editor/ops.ts'); o.zoomToFit(true); });
const cFit = await view();
await setView({ zoom: 3, x: -2000, y: -900 });
await page.evaluate(async () => { const o = await import('/src/editor/ops.ts'); o.zoomToFit(); });
ok('classic: zoom to fit cuts straight there', close((await view()).zoom, cFit.zoom, 1e-6), (await view()).zoom);
await setView({ zoom: 1, x: 0, y: 0 });
await page.mouse.move(400, 450);
await page.keyboard.down('Space');
await page.mouse.down();
for (let i = 1; i <= 8; i++) {
  await page.mouse.move(400 + i * 40, 450);
  await sleep(10);
}
await page.mouse.up();
await page.keyboard.up('Space');
const cRel = (await view()).x;
await sleep(300);
ok('classic: a flick-pan does not coast', Math.abs((await view()).x - cRel) < 0.01 && !(await page.evaluate(() => window.__penCamera.moving())), `${cRel} -> ${(await view()).x}`);
await page.evaluate(() => localStorage.removeItem('pen.zoomSettings'));
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
