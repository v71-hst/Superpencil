// Frame times while zooming with a mouse wheel: Ctrl+wheel notches every 60 ms, in for 2 s then out for 2 s, around a
// point on the canvas. Reports screen-refresh intervals (p50 / p95 / worst, frames over 25 ms and 50 ms), long tasks
// and the renderer's work counters for the run. For comparing builds: same design, same PC, same moment.
// Usage: node zoomglide.mjs <url of a make-big.mjs design> [runs=3]     (PEN_PROD=1 build)
import puppeteer from 'puppeteer-core';
import { launchOptions } from './browser.mjs';
const [, , url, runsArg = '3'] = process.argv;
const browser = await puppeteer.launch(launchOptions({ headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'] }));
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 1000 });
// PEN_ZOOM='{"smoothness":0}' etc.: zoom settings for the run (smoothZoom.ts).
if (process.env.PEN_ZOOM) await page.evaluateOnNewDocument(z => localStorage.setItem('pen.zoomSettings', z), process.env.PEN_ZOOM);
// PEN_PERF=1: performance mode on for the run.
if (process.env.PEN_PERF) await page.evaluateOnNewDocument(() => localStorage.setItem('pen.perfMode', '1'));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc && window.__penAgent, { timeout: 90000 });
await new Promise(r => setTimeout(r, 8000));
const stat = a => {
  const s = [...a].sort((x, y) => x - y);
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { frames: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), worst: +s[s.length - 1].toFixed(1), over25: s.filter(x => x > 25).length, over50: s.filter(x => x > 50).length };
};
const all = [];
for (let run = 0; run < Number(runsArg); run++) {
  // Start from the same view each run.
  await page.evaluate(() => window.__penStore.getState().setView({ zoom: 0.5, x: 0, y: 0 }));
  await new Promise(r => setTimeout(r, 1500));
  const prof = process.env.PEN_PROFILE && run === 0 ? await page.createCDPSession() : null;
  if (prof) {
    await prof.send('Profiler.enable');
    await prof.send('Profiler.setSamplingInterval', { interval: 200 });
    await prof.send('Profiler.start');
  }
  const r = await page.evaluate(async () => {
    const before = (await window.__penAgent('diagnose')).renderer?.skia ?? {};
    const gaps = [];
    const longs = [];
    const po = new PerformanceObserver(l => l.getEntries().forEach(e => longs.push(e.duration)));
    try { po.observe({ type: 'longtask', buffered: false }); } catch {}
    let last = performance.now(), on = true;
    const tick = t => { gaps.push(t - last); last = t; if (on) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    const el = document.elementFromPoint(800, 500);
    const send = dy => el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, clientX: 800, clientY: 500, ctrlKey: true, bubbles: true, cancelable: true }));
    for (const dy of [-100, 100]) {
      const t0 = performance.now();
      while (performance.now() - t0 < 2000) {
        send(dy);
        await new Promise(r => setTimeout(r, 60));
      }
    }
    await new Promise(r => setTimeout(r, 600));
    on = false;
    po.disconnect();
    const after = (await window.__penAgent('diagnose')).renderer?.skia ?? {};
    return { gaps: gaps.slice(1), longs, before, after };
  });
  if (prof) {
    // Self time by function, the top 25.
    const { profile } = await prof.send('Profiler.stop');
    const self = new Map();
    const dt = profile.timeDeltas;
    const byId = new Map(profile.nodes.map(n => [n.id, n]));
    profile.samples.forEach((id, i) => {
      const n = byId.get(id);
      const f = n.callFrame;
      const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`;
      self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
    });
    const top = [...self.entries()].filter(([k]) => !/^\(idle\)|^\(program\)|^\(garbage/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25);
    for (const [k, ms] of top) console.log(`  ${ms.toFixed(0).padStart(6)} ms  ${k}`);
    // Who calls the layout-forcing measurement: callers (3 levels up) by time.
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const who = new Map();
    profile.samples.forEach((id, i) => {
      if (byId.get(id).callFrame.functionName !== 'getBoundingClientRect') return;
      const chain = [];
      let p = parent.get(id);
      for (let d = 0; d < 4 && p; d++, p = parent.get(p)) { const f = byId.get(p).callFrame; chain.push(`${f.functionName || 'anon'}@${f.lineNumber + 1}:${f.columnNumber + 1}`); }
      const k = chain.join(' < ');
      who.set(k, (who.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
    });
    for (const [k, ms] of [...who.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`  gBCR ${ms.toFixed(0).padStart(4)} ms  ${k}`);
  }
  const s = stat(r.gaps);
  const pick = o => ({ recorded: o.pictures?.recordings ?? o.pictures?.recorded, raster: o.textures?.rasterised ?? o.copies?.rasterised });
  console.log(`run ${run + 1}:`, JSON.stringify({ ...s, longTasks: r.longs.length, longestTask: Math.round(Math.max(0, ...r.longs)) }), JSON.stringify({ before: pick(r.before), after: pick(r.after) }));
  all.push(...r.gaps);
}
console.log('all runs:', JSON.stringify(stat(all)));
await browser.close();
