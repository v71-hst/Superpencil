// Tidy up (src/model/tidy.ts): which arrangement a loose handful of layers is taken for and where each one goes.
// No browser. Usage: node tidy-unit.mjs
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `superpen-tidy-${process.pid}.mjs`);
await build({ entryPoints: [path.join(here, '..', 'src', 'model', 'tidy.ts')], bundle: true, format: 'esm', outfile: out, logLevel: 'error' });
const { tidyPlan, spacingOf, spaceEvenly, regularGrid } = await import(pathToFileURL(out).href);
fs.rmSync(out, { force: true });

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== '' ? ' — ' + JSON.stringify(info) : ''}`);
  if (!cond) failed++;
};
const b = (key, x, y, w = 100, h = 40) => ({ key, x, y, w, h });
const moved = (boxes, plan) => boxes.map(o => ({ ...o, ...plan.to.get(o.key) }));
const pos = plan => Object.fromEntries([...plan.to].map(([k, p]) => [k, [p.x, p.y]]));
const same = (a, c) => JSON.stringify(a) === JSON.stringify(c);
const overlaps = l => l.some((p, i) => l.some((q, j) => j > i && p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));

let p = tidyPlan([b('b', 113, 4), b('a', 0, 0), b('c', 222, -6)]);
ok('a crooked row becomes a row, in left-to-right order', p.kind === 'row' && same(p.rows, [['a', 'b', 'c']]), p.rows);
ok('its layers line up with the usual space between them', same(pos(p), { a: [0, -6], b: [111, -6], c: [222, -6] }), pos(p));
p = tidyPlan([b('a', 0, 0), b('b', 7, 60), b('c', -5, 130)]);
ok('a crooked column becomes a column', p.kind === 'column' && p.gapY === 25 && same(p.rows, [['a'], ['b'], ['c']]), p);
p = tidyPlan([b('icon', 0, 80, 40, 40), b('card', 60, 0, 200, 200), b('dot', 280, 95, 10, 10)]);
ok('different sizes centred on a line stay centred', p.kind === 'row' && p.alignY === 'center' && same(pos(p), { icon: [0, 80], card: [60, 0], dot: [280, 95] }), pos(p));
p = tidyPlan([b('a', 0, 0), b('b', 300, 45), b('c', 600, 90)]);
ok('a gentle slope is a row', p.kind === 'row', p.kind);
p = tidyPlan([b('a', 0, 0), b('b', 110, 300), b('c', 220, 600)]);
ok('a steep one is a column', p.kind === 'column', p.kind);
p = tidyPlan([b('a', 5, 5), b('b', 5, 5), b('c', 5, 5)]);
ok('a pile is spread into a row', p.kind === 'row' && p.gapX === 16 && same(Object.values(pos(p)).map(v => v[0]), [5, 121, 237]), pos(p));
p = tidyPlan([b('a', 0, 0), b('b', 116, 0), b('c', 232, 0), b('d', 0, 56), b('f', 232, 56)]);
ok('a grid keeps its empty place', p.kind === 'grid' && same(p.rows, [['a', 'b', 'c'], ['d', null, 'f']]), p.rows);
ok('which is not a regular grid', !regularGrid([b('a', 0, 0), b('b', 0, 0), b('c', 0, 0), b('d', 0, 0), b('f', 0, 0)], p));
p = tidyPlan([b('a', 0, 0), b('b', 120, 0)], 40);
ok('a given gap is used', same(pos(p), { a: [0, 0], b: [140, 0] }), pos(p));
ok('one layer: nothing to tidy', tidyPlan([b('a', 0, 0)]) === null);
ok('even spacing is read as one number', spacingOf([b('a', 0, 0), b('b', 120, 0), b('c', 240, 0)]) === 20 && spacingOf([b('a', 0, 0), b('b', 120, 0), b('c', 260, 0)]) === null);
const e = spaceEvenly([b('a', 0, 0), b('b', 110, 0), b('c', 400, 0)], 'x');
ok('space evenly keeps the ends', e.get('a') === 0 && e.get('b') === 200 && e.get('c') === 400, [...e]);

// Grids shaken by up to a fifth of the space around them come back as themselves, and tidying twice changes nothing.
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
let wrong = 0, again = 0, hit = 0;
for (let t = 0; t < 2000; t++) {
  const cols = 2 + Math.floor(rnd() * 5), rows = 2 + Math.floor(rnd() * 5), w = 30 + Math.floor(rnd() * 200), h = 30 + Math.floor(rnd() * 200), gap = 8 + Math.floor(rnd() * 30);
  const l = [];
  const shake = () => Math.round((rnd() - 0.5) * 0.4 * Math.min(w, h));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) l.push(b(`${r}.${c}`, c * (w + gap) + shake(), r * (h + gap) + shake(), w, h));
  const plan = tidyPlan(l.sort(() => rnd() - 0.5));
  if (plan.kind !== 'grid' || !plan.rows.every((r, ri) => r.every((k, ci) => k === `${ri}.${ci}`))) wrong++;
  const m = moved(l, plan);
  if (overlaps(m)) hit++;
  const p2 = tidyPlan(m);
  if (!same(pos(p2), pos(plan))) again++;
}
ok('2000 shaken grids are recognised', wrong === 0, wrong);
ok('nothing overlaps afterwards', hit === 0, hit);
ok('tidying twice changes nothing', again === 0, again);
// Any mess at all: never an overlap, every layer placed, steady the second time.
wrong = again = hit = 0;
let far = 0;
for (let t = 0; t < 4000; t++) {
  const l = Array.from({ length: 2 + Math.floor(rnd() * 14) }, (_, i) => b('n' + i, Math.floor(rnd() * 900), Math.floor(rnd() * 700), 10 + Math.floor(rnd() * 200), 10 + Math.floor(rnd() * 200)));
  const plan = tidyPlan(l);
  if (plan.to.size !== l.length || plan.rows.flat().filter(Boolean).length !== l.length || [...plan.to.values()].some(v => !Number.isFinite(v.x + v.y))) wrong++;
  const m = moved(l, plan);
  if (overlaps(m)) hit++;
  const p2 = tidyPlan(m);
  if (!same(pos(p2), pos(plan))) {
    again++;
    for (const [k, v] of p2.to) far = Math.max(far, Math.abs(v.x - plan.to.get(k).x), Math.abs(v.y - plan.to.get(k).y));
  }
}
ok('4000 random messes: every layer gets a place', wrong === 0, wrong);
ok('random messes: nothing overlaps', hit === 0, hit);
console.log(`     (random messes that move again when tidied a second time: ${again} of 4000, by up to ${far})`);
process.exit(failed ? 1 : 0);
