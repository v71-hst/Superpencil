// Vectorize (src/render/vectorize.ts + curveFit.ts): traced shapes come out smooth and simple, not jagged. Draws a
// test picture in the page (a light ring on black with a block that has sharp corners and a round hole, all
// anti-aliased, like a flat icon), traces it the old way (imagetracerjs' own paths) and the new way, and compares:
// how many pieces the outlines have, how many tiny segments (the notches), how closely each matches the picture, and
// whether the block's corners stay sharp. Saves the three pictures when a shot dir is given.
// Usage: node vectorize.mjs <url of any design on the dev server> [shot dir]     (dev server: imports /src)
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
const errors = [];
page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__penStore?.getState().doc, { timeout: 60000 });

const r = await page.evaluate(async () => {
  const W = 700, H = 500;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#DEDEDE';
  // A thick elliptical ring (the mug's rim).
  g.beginPath();
  g.ellipse(340, 150, 320, 110, 0, 0, Math.PI * 2);
  g.ellipse(340, 160, 250, 70, 0, 0, Math.PI * 2);
  g.fill('evenodd');
  // A block with sharp corners and a round hole.
  g.beginPath();
  g.rect(420, 260, 200, 200);
  g.arc(520, 360, 45, 0, Math.PI * 2);
  g.fill('evenodd');
  const src = c.toDataURL('image/png');
  const orig = g.getImageData(0, 0, W, H).data;

  const { vectorizeImage } = await import('/src/render/vectorize.ts');
  // The tracer itself, the old way: load its script directly (the page can't import the package by name).
  await new Promise((res, rej) => {
    const el = document.createElement('script');
    el.src = '/node_modules/imagetracerjs/imagetracer_v1.2.6.js';
    el.onload = res;
    el.onerror = rej;
    document.head.appendChild(el);
  });
  const ImageTracer = window.ImageTracer;
  const oldSvg = ImageTracer.imagedataToSVG(g.getImageData(0, 0, W, H), { numberofcolors: 2, ltres: 0.9, qtres: 0.9, pathomit: 9, roundcoords: 2, colorquantcycles: 3, strokewidth: 0, viewbox: true });
  const neu = await vectorizeImage(src, { colors: 2, detail: 0.5 });

  // Paths of the light colour only (the shapes), as SVG path data.
  const lightPaths = svg => [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')].filter(p => {
    const f = p.getAttribute('fill') ?? '';
    const m = f.match(/\d+/g);
    return m && +m[0] > 128 && p.getAttribute('opacity') !== '0';
  }).map(p => p.getAttribute('d'));
  const stats = ds => {
    let pieces = 0, tiny = 0;
    const ends = [];
    for (const d of ds) {
      const tok = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi);
      let cmd = '', cur = null, i = 0;
      const num = () => +tok[i++];
      while (i < tok.length) {
        if (/[a-z]/i.test(tok[i])) cmd = tok[i++].toUpperCase();
        if (cmd === 'Z') continue;
        const n = cmd === 'C' ? 6 : cmd === 'Q' ? 4 : 2;
        const v = Array.from({ length: n }, num);
        const end = { x: v[n - 2], y: v[n - 1] };
        if (cmd !== 'M') {
          pieces++;
          if (cur && Math.hypot(end.x - cur.x, end.y - cur.y) < 2) tiny++;
        }
        ends.push(end);
        cur = end;
      }
    }
    return { pieces, tiny, ends };
  };
  // How much of the picture each result reproduces: draw it back and compare light/dark per pixel.
  const match = async svg => {
    const img = new Image();
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    doc.documentElement.setAttribute('width', String(W));
    doc.documentElement.setAttribute('height', String(H));
    if (!doc.documentElement.getAttribute('xmlns')) doc.documentElement.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(doc));
    await img.decode();
    const k = document.createElement('canvas');
    k.width = W;
    k.height = H;
    const kg = k.getContext('2d', { willReadFrequently: true });
    kg.fillStyle = '#000';
    kg.fillRect(0, 0, W, H);
    kg.drawImage(img, 0, 0, W, H);
    const out = kg.getImageData(0, 0, W, H).data;
    let same = 0, total = 0;
    for (let i = 0; i < out.length; i += 4) {
      const a = orig[i] > 110, b = out[i] > 110;
      // Edge pixels (anti-aliased in the source) are not counted either way.
      if (orig[i] > 30 && orig[i] < 200) continue;
      total++;
      if (a === b) same++;
    }
    return { share: same / total, png: k.toDataURL('image/png') };
  };
  const o = stats(lightPaths(oldSvg)), n = stats(lightPaths(neu.svg));
  const mo = await match(oldSvg), mn = await match(neu.svg);
  const corners = [[420, 260], [620, 260], [620, 460], [420, 460]];
  const sharp = corners.map(([x, y]) => Math.min(...n.ends.map(e => Math.hypot(e.x - x, e.y - y))));
  return { old: { pieces: o.pieces, tiny: o.tiny, share: mo.share }, neu: { pieces: n.pieces, tiny: n.tiny, share: mn.share }, sharp, src, oldPng: mo.png, newPng: mn.png, newSvg: neu.svg.slice(0, 300) };
});
console.log('old tracer:', JSON.stringify(r.old));
console.log('new        :', JSON.stringify(r.neu));
ok('far fewer pieces than the old tracer', r.neu.pieces * 3 <= r.old.pieces, `${r.old.pieces} -> ${r.neu.pieces}`);
ok('no tiny notch segments', r.neu.tiny === 0, `${r.old.tiny} -> ${r.neu.tiny}`);
ok('still matches the picture closely', r.neu.share > 0.995, `${(r.neu.share * 100).toFixed(2)}% (old ${(r.old.share * 100).toFixed(2)}%)`);
ok('the block keeps sharp corners', r.sharp.every(d => d < 2), r.sharp.map(d => d.toFixed(2)).join(', '));
ok('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
if (shots) {
  const save = (name, d) => fs.writeFileSync(`${shots}/${name}`, Buffer.from(d.slice(d.indexOf(',') + 1), 'base64'));
  save('vectorize-source.png', r.src);
  save('vectorize-old.png', r.oldPng);
  save('vectorize-new.png', r.newPng);
}
await browser.close();
