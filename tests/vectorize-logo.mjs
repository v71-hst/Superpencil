// Vectorize on a real picture: the AI-generated paint bucket in media/icon.spen ("Reference (from ChatGPT)",
// logo-source.png), traced the old way and the new way, each compared with the hand-cleaned "Logo (clean vector)"
// frame in the same file, which is what a good trace should look like. Reports how many pieces each outline has and
// how closely each matches the clean logo, and saves old | new | clean side by side.
// Usage: copy media/icon.spen and media/logo-source.png into a served folder, then
//   node vectorize-logo.mjs <url of that icon.spen on the dev server> [shot dir]     (dev server: imports /src)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { launchOptions } from './browser.mjs';
const [, , url, shots] = process.argv;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const browser = await puppeteer.launch(launchOptions({ headless: true }));
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
if (process.env.FIT) await page.evaluateOnNewDocument(f => (window.__fitTry = JSON.parse(f)), process.env.FIT);
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });
await new Promise(r => setTimeout(r, 2500));

const r = await page.evaluate(async () => {
  const S = 1254;
  const doc = window.__penStore.getState().doc;
  const clean = doc.children.find(n => n.name === 'Logo (clean vector)');
  const ref = doc.children.find(n => n.name?.startsWith('Reference'));
  const file = window.__penStore.getState().file.path;
  const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
  const src = `/api/file?path=${encodeURIComponent(dir + ref.fill.url.replace(/^\.\//, ''))}`;

  const { vectorizeImage } = await import('/src/render/vectorize.ts');
  const { renderNodeImage } = await import('/src/skia/offscreen.ts');
  const neu = await vectorizeImage(src, { colors: 2, detail: 0.5, ...(window.__fitTry ? { fit: window.__fitTry } : {}) });

  // The old way: imagetracerjs' own paths, with the settings vectorize used before.
  await new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = '/node_modules/imagetracerjs/imagetracer_v1.2.6.js';
    el.onload = res;
    el.onerror = rej;
    document.head.appendChild(el);
  });
  const img = new Image();
  img.src = src;
  await img.decode();
  const sc = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
  const tc = document.createElement('canvas');
  tc.width = Math.round(img.naturalWidth * sc);
  tc.height = Math.round(img.naturalHeight * sc);
  tc.getContext('2d').drawImage(img, 0, 0, tc.width, tc.height);
  const oldSvg = window.ImageTracer.imagedataToSVG(tc.getContext('2d').getImageData(0, 0, tc.width, tc.height), {
    numberofcolors: 2, ltres: 0.9, qtres: 0.9, pathomit: 9, blurradius: 0, roundcoords: 2, colorquantcycles: 3, strokewidth: 0, linefilter: false, viewbox: true,
  });

  // Pixels: light (the bucket) or dark, at the logo's size.
  const toCanvas = async source => {
    const k = document.createElement('canvas');
    k.width = S;
    k.height = S;
    const g = k.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    const im = new Image();
    im.src = source;
    await im.decode();
    g.drawImage(im, 0, 0, S, S);
    return k;
  };
  const svgUrl = svg => {
    const d = new DOMParser().parseFromString(svg, 'image/svg+xml');
    d.documentElement.setAttribute('width', String(S));
    d.documentElement.setAttribute('height', String(S));
    if (!d.documentElement.getAttribute('xmlns')) d.documentElement.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(d));
  };
  const cleanCanvas = await toCanvas((await renderNodeImage(clean.id, { scale: 1, maxSize: S, format: 'png' })).dataUrl);
  const oldCanvas = await toCanvas(svgUrl(oldSvg));
  const newCanvas = await toCanvas(svgUrl(neu.svg));
  const mask = k => {
    const d = k.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, S, S).data;
    const m = new Uint8Array(S * S);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4] > 110 ? 1 : 0;
    return m;
  };
  const mc = mask(cleanCanvas), mo = mask(oldCanvas), mn = mask(newCanvas);
  // Agreement with the clean logo, counting only the bucket and the pixels near its edges (the black background
  // alone would make any trace look 95% right).
  const score = m => {
    let both = 0, either = 0;
    for (let i = 0; i < m.length; i++) {
      if (m[i] || mc[i]) either++;
      if (m[i] && mc[i]) both++;
    }
    return both / either;
  };
  // Pieces in the light paths' outlines.
  const pieces = svg =>
    [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')]
      .filter(p => {
        const m = (p.getAttribute('fill') ?? '').match(/\d+/g);
        return m && +m[0] > 128 && p.getAttribute('opacity') !== '0';
      })
      .reduce((a, p) => a + (p.getAttribute('d').match(/[LQC]/gi) ?? []).length, 0);
  const cleanPieces = clean.children.filter(c => c.name !== 'Background').reduce((a, c) => a + ((c.geometry ?? '').match(/[LQCAHVS]/gi) ?? []).length, 0);
  // Side by side: old | new | clean.
  const side = document.createElement('canvas');
  side.width = S * 3 + 40;
  side.height = S;
  const sg = side.getContext('2d');
  sg.fillStyle = '#333';
  sg.fillRect(0, 0, side.width, side.height);
  sg.drawImage(oldCanvas, 0, 0);
  sg.drawImage(newCanvas, S + 20, 0);
  sg.drawImage(cleanCanvas, 2 * S + 40, 0);
  return {
    old: { pieces: pieces(oldSvg), match: score(mo) },
    neu: { pieces: pieces(neu.svg), match: score(mn) },
    clean: { pieces: cleanPieces },
    side: side.toDataURL('image/png'),
    zoom: (() => {
      // The rim's top edge and the drip, enlarged, old | new | clean.
      const z = document.createElement('canvas');
      const crop = [440, 330, 420, 200];
      z.width = crop[2] * 2 * 3 + 40;
      z.height = crop[3] * 2;
      const zg = z.getContext('2d');
      zg.imageSmoothingEnabled = false;
      zg.fillStyle = '#333';
      zg.fillRect(0, 0, z.width, z.height);
      [oldCanvas, newCanvas, cleanCanvas].forEach((k, i) => zg.drawImage(k, crop[0], crop[1], crop[2], crop[3], i * (crop[2] * 2 + 20), 0, crop[2] * 2, crop[3] * 2));
      return z.toDataURL('image/png');
    })(),
  };
});
console.log('old trace:', JSON.stringify(r.old));
console.log('new trace:', JSON.stringify(r.neu));
console.log('clean    :', JSON.stringify(r.clean));
ok('the new trace matches the clean logo at least as well as the old one', r.neu.match >= r.old.match - 0.002, `${(r.neu.match * 100).toFixed(2)}% vs old ${(r.old.match * 100).toFixed(2)}%`);
ok('the new trace is about as simple as the hand-cleaned logo', r.neu.pieces <= r.clean.pieces * 3 && r.neu.pieces * 3 <= r.old.pieces, `${r.old.pieces} -> ${r.neu.pieces} pieces (clean logo: ${r.clean.pieces})`);
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
if (shots) {
  const save = (name, d) => fs.writeFileSync(`${shots}/${name}`, Buffer.from(d.slice(d.indexOf(',') + 1), 'base64'));
  save('logo-old-new-clean.png', r.side);
  save('logo-zoom-old-new-clean.png', r.zoom);
}
await browser.close();
