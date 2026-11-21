// read_video: a video file becomes labelled frames an AI can read (src/editor/videoTools.ts), with this script
// acting as the MCP agent. The page records a small WebM itself (six colours, half a second each; like every
// browser recording it has no length in its header, which the reader has to work out), and when ffmpeg is on the
// PATH an H.264 MP4 is made too. Checks: size and length, the default sheet, frames at exact times (by colour),
// where the cells of a sheet are, every / start / end, several sheets, and the messages for files that cannot be read.
// Usage: node video.mjs <url of any design> [shot dir]     (dev server or PEN_PROD)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launchOptions } from './browser.mjs';
const [, , url, shots] = process.argv;
const browser = await puppeteer.launch(launchOptions({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] }));
const page = await browser.newPage();
await page.setViewport({ width: 1300, height: 850 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc && window.__penAgent, { timeout: 60000 });
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const A = (m, p) => page.evaluate((m, p) => window.__penAgent(m, p), m, p);
const save = (name, dataUrl) => shots && fs.writeFileSync(`${shots}/${name}`, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
// Colours of points of a returned picture, and its size.
const look = (dataUrl, points) =>
  page.evaluate(
    async (dataUrl, points) => {
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, at: points.map(([x, y]) => [...ctx.getImageData(x < 0 ? img.width / 2 : x, y < 0 ? img.height / 2 : y, 1, 1).data.slice(0, 3)]) };
    },
    dataUrl,
    points,
  );
const COLOURS = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 0, 255], [0, 255, 255]];
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 90);

// The fixture: recorded in the page, written next to the design.
const workspace = (await (await fetch(new URL('/api/info', url))).json()).workspace;
const webm = path.join(workspace, '__read-video-test.webm');
const mp4 = path.join(workspace, '__read-video-test.mp4');
const junk = path.join(workspace, '__read-video-junk.mp4');
const b64 = await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 180;
  const ctx = c.getContext('2d');
  const colours = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF'];
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8' });
  const parts = [];
  rec.ondataavailable = e => parts.push(e.data);
  let t0 = performance.now();
  const paint = () => {
    const t = (performance.now() - t0) / 1000;
    ctx.fillStyle = colours[Math.min(5, Math.floor(t / 0.5))];
    ctx.fillRect(0, 0, 320, 180);
    // Something different in every frame, so every frame is recorded.
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 2 + ((t * 30) % 8), 2);
  };
  paint();
  rec.start();
  t0 = performance.now();
  const iv = setInterval(paint, 30);
  await new Promise(r => setTimeout(r, 3050));
  clearInterval(iv);
  await new Promise(r => {
    rec.onstop = r;
    rec.stop();
  });
  const buf = new Uint8Array(await new Blob(parts).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
});
fs.writeFileSync(webm, Buffer.from(b64, 'base64'));
fs.writeFileSync(junk, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 251)));

try {
  // The default: twelve frames over the whole clip, on one sheet.
  const d = await A('readVideo', { file: webm });
  ok('size and length are read (a recording with no length in its header)', d.width === 320 && d.height === 180 && d.duration > 2.6 && d.duration < 3.6, `${d.width}×${d.height}, ${d.duration.toFixed(2)} s`);
  ok('the default is twelve frames on one sheet', d.times.length === 12 && d.images.length === 1 && /12 frames on 1 sheet \(4 across/.test(d.text), d.text.split('\n')[1]);
  ok('the text says what to do next', /320×180/.test(d.text) && /Sound is not read/.test(d.text) && /start and end/.test(d.text) && /Times \(seconds\): 0, /.test(d.text));
  save('video-sheet.jpg', d.images[0]);

  // Stills at exact times: each is the colour that was on screen then.
  const mids = [0.25, 0.75, 1.25, 1.75, 2.25, 2.75];
  const st = await A('readVideo', { file: webm, times: mids, layout: 'frames' });
  const centres = [];
  for (const im of st.images) centres.push((await look(im, [[-1, -1]])).at[0]);
  const stSize = await look(st.images[0], []);
  ok('stills are the frames at the times asked for', st.images.length === 6 && centres.every((c, i) => near(c, COLOURS[i])), JSON.stringify(centres));
  ok('a still is the video at its own size with a label bar above', stSize.w === 320 && stSize.h === 180 + 24, `${stSize.w}×${stSize.h}`);
  save('video-still.jpg', st.images[2]);

  // The same six on a sheet: three across, each cell where the layout says, label bars black.
  const sh = await A('readVideo', { file: webm, times: mids });
  const cells = mids.map((_, j) => [6 + (j % 3) * 326 + 160, 6 + Math.floor(j / 3) * 210 + 24 + 90]);
  const bars = mids.map((_, j) => [6 + (j % 3) * 326 + 300, 6 + Math.floor(j / 3) * 210 + 12]);
  const seen = await look(sh.images[0], [...cells, ...bars]);
  ok('a sheet puts each frame in its cell, in order', seen.w === 6 + 3 * 326 && seen.h === 6 + 2 * 210 && seen.at.slice(0, 6).every((c, i) => near(c, COLOURS[i])), `${seen.w}×${seen.h} ${JSON.stringify(seen.at.slice(0, 6))}`);
  ok('each cell has a label bar', seen.at.slice(6).every(c => c.every(v => v < 60)), JSON.stringify(seen.at.slice(6)));

  // every / start / end / count
  const ev = await A('readVideo', { file: webm, start: 0, end: 2, every: 1 });
  ok('every: one frame per step from start to end', JSON.stringify(ev.times) === '[0,1,2]', JSON.stringify(ev.times));
  const win = await A('readVideo', { file: webm, start: 1, end: 2, count: 5 });
  ok('start and end: the frames are spread over just that part', win.times.length === 5 && win.times[0] === 1 && Math.abs(win.times[4] - 2) < 1e-6 && Math.abs(win.times[2] - 1.5) < 1e-6, JSON.stringify(win.times));
  const many = await A('readVideo', { file: webm, count: 30 });
  ok('more frames than fit go on a second sheet', many.times.length === 30 && many.images.length === 2 && /30 frames on 2 sheets/.test(many.text), many.text.split('\n')[1]);
  const one = await A('readVideo', { file: webm, count: 1 });
  ok('one frame is taken from the middle', one.times.length === 1 && Math.abs(one.times[0] - d.duration / 2) < 0.2, JSON.stringify(one.times));

  // Files that cannot be read say so.
  const bad = await A('readVideo', { file: junk }).then(() => '', e => String(e.message ?? e));
  ok('a file that is not really a video says how to convert it', /cannot be decoded here/.test(bad) && /ffmpeg/.test(bad), bad.slice(0, 120));
  const gone = await A('readVideo', { file: path.join(workspace, 'no-such-video.mp4') }).then(() => '', e => String(e.message ?? e));
  ok('a missing file says so', /could not be read/.test(gone), gone.slice(0, 120));

  // H.264 MP4, the usual kind of video, when ffmpeg is here to make one.
  let made = false;
  try {
    const src = c => ['-f', 'lavfi', '-i', `color=c=${c}:s=320x180:d=1:r=30`];
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...src('red'), ...src('0x00FF00'), ...src('blue'), '-filter_complex', 'concat=n=3:v=1:a=0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4], { stdio: 'pipe' });
    made = true;
  } catch {
    console.log('SKIP H.264 MP4 (ffmpeg is not on the PATH)');
  }
  if (made) {
    const h = await A('readVideo', { file: mp4, times: [0.5, 1.5, 2.5], layout: 'frames' });
    const cs = [];
    for (const im of h.images) cs.push((await look(im, [[-1, -1]])).at[0]);
    ok('an H.264 MP4 is read: length and frames', Math.abs(h.duration - 3) < 0.1 && cs.every((c, i) => near(c, COLOURS[i])), `${h.duration.toFixed(2)} s ${JSON.stringify(cs)}`);
  }

  const left = await page.evaluate(() => document.querySelectorAll('video').length);
  ok('nothing is left on the page, and no page errors', left === 0 && errors.length === 0, errors.slice(0, 2).join(' | '));
} finally {
  for (const f of [webm, mp4, junk]) fs.rmSync(f, { force: true });
  await browser.close();
}
