// Version history without a browser: which versions are let go (thin), when one is kept (HistorySession), what differs
// between two in plain words (diffDocs), the store on disk (extension/history.ts) in a temporary folder, and the whole
// extension with a stand-in for VS Code: AI edits, saving, restoring, opening a copy, closing the tab.
// Usage: node history-unit.mjs
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'superpen-history-'));
const out = path.join(tmp, 'history.mjs');
await build({
  stdin: { contents: "export * from './extension/history'; export * from './src/editor/historyCore';", resolveDir: path.join(here, '..'), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
});
const { thin, HistorySession, diffDocs, describeDiff, DiskStore, DesignHistory, historyDirOf, historyOf, moveHistory, samePath, sweepHistory } = await import(pathToFileURL(out).href);

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info !== '' ? ` — ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
  if (!cond) failed++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HOUR = 3_600_000, DAY = 24 * HOUR;
const now = new Date(2026, 11, 28, 15, 30).getTime();
const V = (id, t, reason = 'auto', more = {}) => ({ id, t, reason, hash: id, bytes: 1000, ...more });
const kept = (list, caps) => { const gone = new Set(thin(list, now, caps)); return list.filter(v => !gone.has(v.id)); };
const PIC = 'data:image/jpeg;base64,' + Buffer.from('a picture').toString('base64');

try {
  // ---------- clearing out ----------
  let list = Array.from({ length: 60 }, (_, i) => V('d' + i, now - i * 20 * 60_000));
  ok('everything from the last day stays', kept(list).length === 60);
  const at = (days, h, m) => new Date(2026, 11, 28 - days, h, m).getTime();
  list = [V('a', at(3, 10, 5)), V('b', at(3, 10, 40)), V('c', at(3, 11, 2)), V('now', now)];
  ok('after a day: one an hour, the last of the hour', kept(list).map(v => v.id).join() === 'b,c,now', kept(list).map(v => v.id));
  list = [V('a', at(3, 10, 5)), V('ai1', at(3, 10, 20), 'ai'), V('ai2', at(3, 10, 40), 'ai'), V('s', at(3, 10, 55), 'saved'), V('now', now)];
  ok('the version from before the first AI edit of that hour is the one that stays', kept(list).map(v => v.id).join() === 'ai1,now', kept(list).map(v => v.id));
  list = [V('a', at(20, 9, 0)), V('b', at(20, 13, 0)), V('n', at(20, 14, 0), 'auto', { name: 'Good one' }), V('m', at(20, 14, 5), 'manual'), V('c', at(20, 18, 0)), V('d', at(21, 9, 0)), V('now', now)];
  ok('after a week: one a day; named and hand-kept ones always stay', kept(list).map(v => v.id).join() === 'n,m,c,d,now', kept(list).map(v => v.id));
  ok('clearing out again changes nothing more', (() => { const once = kept(list); return thin(once, now).length === 0; })());
  ok('the only version stays, however old', thin([V('x', now - 900 * DAY)], now).length === 0);
  list = Array.from({ length: 300 }, (_, i) => V('x' + i, now - (300 - i) * 4 * 60_000, 'auto', i === 7 ? { name: 'kept' } : {}));
  let k = kept(list);
  ok('at most 200, the named one among them', k.length === 200 && k.some(v => v.id === 'x7') && k.at(-1).id === 'x299', k.length);
  ok('over the limit the past gets coarser, it is not cut off', k[0].t < now - 18 * HOUR && k.filter(v => v.t > now - HOUR).length >= 10, { oldestHours: Math.round((now - k[0].t) / HOUR), lastHour: k.filter(v => v.t > now - HOUR).length });
  list = Array.from({ length: 40 }, (_, i) => V('b' + i, now - (40 - i) * 30 * 60_000, 'auto', { bytes: 20 * 1024 * 1024 }));
  k = kept(list);
  ok('at most 200 MB', k.length === 10 && k[0].id === 'b0' && k.at(-1).id === 'b39', k.map(v => Math.round((now - v.t) / 60_000) + ' min'));
  list = [...Array.from({ length: 12 }, (_, i) => V('n' + i, now - DAY - i * HOUR, 'auto', { bytes: 30 * 1024 * 1024, name: 'n' })), ...Array.from({ length: 8 }, (_, i) => V('u' + i, now - i * 60_000, 'auto', { bytes: 1024 }))];
  k = kept(list);
  ok('named versions over the limit do not push out the newest five', k.filter(v => v.name).length === 12 && k.filter(v => !v.name).length === 5, k.length);

  list = Array.from({ length: 260 }, (_, i) => V('x' + i, now - (260 - i) * 5 * 60_000, i % 13 ? (i % 2 ? 'saved' : 'auto') : i % 26 ? 'restore' : 'ai'));
  k = kept(list);
  ok('over the limit saves and pauses go first; versions from before an AI edit or a restore stay', k.length === 200 && ['ai', 'restore'].every(x => k.filter(v => v.reason === x).length === 10), k.length);
  list = Array.from({ length: 40 }, (_, i) => V('t' + i, now - (40 - i) * 10 * 60_000));
  ok('a limit on how many go for their age, the oldest first', thin(list, now + 365 * DAY, undefined, 5).join() === 't0,t1,t2,t3,t4' && thin(list, now + 365 * DAY, undefined, 0).length === 0, thin(list, now + 365 * DAY, undefined, 5));

  // ---------- what differs ----------
  const rect = (id, more = {}) => ({ type: 'rectangle', id, name: id, width: 10, height: 10, ...more });
  const screen = (id, children, more = {}) => ({ type: 'frame', id, name: id, children, ...more });
  const base = { version: '2.21', children: [screen('Home', [rect('a'), rect('b'), rect('c')]), screen('Shop', [rect('d')])], variables: { x: { type: 'color', value: '#f00' } } };
  const copy = v => JSON.parse(JSON.stringify(v));
  ok('the same design: nothing to say', describeDiff(diffDocs(base, copy(base))) === '');
  ok('key order and undefined values are not differences', describeDiff(diffDocs({ children: [{ id: 'q', type: 'text', name: 'n', x: undefined }], version: '1' }, { version: '1', children: [{ name: 'n', type: 'text', id: 'q' }] })) === '');
  let next = copy(base);
  next.children[0].children.push(rect('n1'), rect('n2'), rect('n3'));
  next.children[1].children = [];
  next.children[0].children[0].fill = '#fff';
  let d = diffDocs(base, next);
  ok('added, removed, changed', describeDiff(d) === '3 layers added, 1 removed, 1 changed', describeDiff(d));
  ok('and in which screens', d.places.join() === 'Home,Shop', d.places);
  next = copy(base);
  next.children[0].children.reverse();
  ok('a new order inside a screen is one change', describeDiff(diffDocs(base, next)) === '1 layer changed', describeDiff(diffDocs(base, next)));
  next = copy(base);
  next.children[1].children.push(next.children[0].children.shift());
  ok('a layer moved to another screen is one change', describeDiff(diffDocs(base, next)) === '1 layer changed', describeDiff(diffDocs(base, next)));
  next = copy(base);
  next.children[0].children.splice(1, 0, rect('new'));
  ok('an inserted layer does not count its neighbours as changed', describeDiff(diffDocs(base, next)) === '1 layer added', describeDiff(diffDocs(base, next)));
  next = { ...copy(base), comments: [{ id: 'c' }], sections: [] };
  next.variables.x.value = '#0f0';
  ok('variables, comments and sections', describeDiff(diffDocs(base, next)) === 'Changed: 1 variable, comments and sections', describeDiff(diffDocs(base, next)));
  const big = { version: '2.21', children: Array.from({ length: 200 }, (_, s) => screen('S' + s, Array.from({ length: 200 }, (_, i) => rect(`r${s}-${i}`, { x: i, y: s, fill: '#123456' })))) };
  const big2 = copy(big);
  big2.children[5].children[5].x = 999;
  let t0 = performance.now();
  d = diffDocs(big, big2);
  ok('40,000 layers are compared quickly', d.changed === 1 && performance.now() - t0 < 1500, `${Math.round(performance.now() - t0)} ms`);

  // ---------- when one is kept ----------
  const make = (o = {}) => {
    let rev = 1, content = 'v1', clock = 0;
    const log = [];
    const store = {
      add: async (c, reason, opts) => { const e = { id: `id${log.length}`, c, reason, name: opts.name, pic: opts.picture?.of, t: opts.t }; log.push(e); return e; },
      setPicture: async (id, p) => { log.find(e => e.id === id).pic = p.of; },
    };
    const s = new HistorySession({ rev: () => rev, content: () => content }, store, { clock: () => clock, ...o });
    const edit = (c, ms = 0) => { rev++; content = c; clock += ms; s.changed(); };
    return { s, log, edit, ai: (c, ms) => { s.beforeAi(); edit(c, ms); s.aiDone(); }, wait: ms => (clock += ms), seen: async () => { await s.idle(); return log.map(e => `${e.reason}:${e.c}`).join(' '); } };
  };
  let h = make();
  h.s.start();
  h.s.close();
  ok('only looking at a design keeps nothing', (await h.seen()) === '');
  h = make();
  h.s.start();
  h.edit('v2');
  h.edit('v3');
  h.s.saved();
  h.s.saved();
  ok('the design as it was opened, and once per save with changes', (await h.seen()) === 'opened:v1 saved:v3', await h.seen());
  h = make();
  h.s.start();
  h.ai('ai1', 1000); h.ai('ai2', 60_000); h.ai('ai3', 100_000);
  const burst = await h.seen();
  h.wait(130_000);
  h.ai('ai4');
  ok('one version before a burst of AI edits, another before the next burst', burst === 'ai:v1' && (await h.seen()) === 'ai:v1 ai:ai3', await h.seen());
  h = make();
  h.s.start();
  h.ai('ai1', 1000); h.ai('ai2', 1000);
  h.edit('mine', 1000);
  h.ai('ai3', 1000); h.ai('ai4', 1000);
  ok('an edit by the user between two AI edits is kept, although the AI never pauses', (await h.seen()) === 'ai:v1 ai:mine', await h.seen());
  h = make();
  h.s.start();
  for (let i = 1; i <= 65; i++) h.ai('ai' + i, 60_000);
  ok('an AI that never pauses gets a new version every half hour', (await h.seen()) === 'ai:v1 ai:ai31 ai:ai62', await h.seen());
  h = make();
  h.s.start();
  h.edit('v2', 3 * HOUR);
  await h.s.idle();
  ok('"When you opened it" has the time it was opened, not of the first change', h.log[0].reason === 'opened' && h.log[0].t === 0, h.log[0]);
  h = make({ autoMs: 40 });
  h.s.start();
  h.edit('v2'); h.edit('v3');
  await sleep(90);
  await sleep(60);
  ok('while working: one version a while after the first change, none while nothing changes', (await h.seen()) === 'opened:v1 auto:v3', await h.seen());
  h = make();
  h.s.start();
  h.edit('v2');
  await h.s.close();
  ok('closing the design keeps what was not kept yet', (await h.seen()) === 'opened:v1 auto:v2', await h.seen());
  h = make();
  h.s.start();
  h.s.picture({ dataUrl: PIC, of: 'Home' });
  h.edit('v2');
  h.s.saved();
  await h.s.idle();
  const before = h.log.map(e => e.pic ?? '-').join();
  h.s.picture({ dataUrl: PIC, of: 'Shop' });
  await sleep(5);
  ok('a picture goes to the version it shows, also when it comes later', before === 'Home,-' && h.log.map(e => e.pic ?? '-').join() === 'Home,Shop', h.log.map(e => e.pic ?? '-'));
  const bad = new HistorySession({ rev: () => 1, content: () => 'x' }, { add: async () => { throw new Error('disk full'); } });
  ok('a full disk never reaches the editor', (await bad.keepNow()) === null && (await bad.beforeRestore()) === null);

  // ---------- on disk ----------
  const root = path.join(tmp, 'history');
  const design = path.join(tmp, 'My design.spen');
  // The files are thinned by the real clock.
  const today = Date.now();
  const T = (n, extra = '') => JSON.stringify({ version: '2.21', children: [rect('r' + n)] }, null, 2) + extra;
  fs.writeFileSync(design, T(0));
  const stamp = fs.statSync(design).mtimeMs;
  const st = new DiskStore(design, root);
  ok('no history yet: an empty list and no folder', (await st.list()).length === 0 && !fs.existsSync(st.dir));
  const text = T(1, '\r\n é 日本 \u2028');
  const a = await st.add(text, 'saved', { t: today - 3000 });
  ok('a version comes back exactly as it was', (await st.read(a.id)) === text);
  const a2 = await st.add(text, 'auto', { t: today - 2000 });
  ok('the same text again makes no new version', a2.id === a.id && (await st.list()).length === 1 && (await st.list())[0].reason === 'saved');
  const a3 = await st.add(text, 'ai', { t: today - 1000 });
  ok('but "Saved" becomes "Before AI edit" when an AI starts from it', a3.id === a.id && (await st.list())[0].reason === 'ai');
  const b = await st.add(T(2), 'saved', { t: today, picture: { dataUrl: PIC, of: 'Home' } });
  ok('its picture', (await st.picture(b.id)) === PIC && (await st.list())[1].pic === 'Home' && (await st.picture(a.id)) === null);
  await st.setPicture(a.id, { dataUrl: PIC, of: 'Shop' });
  await st.rename(a.id, '  Before the redesign ');
  ok('a later picture and a name', (await st.picture(a.id)) === PIC && (await st.list())[0].name === 'Before the redesign');
  await st.rename(a.id, ' ');
  ok('an empty name takes it away', !('name' in (await st.list())[0]));
  await st.rename(a.id, 'Kept');
  ok('nothing is left behind but the list, versions and pictures', fs.readdirSync(st.dir).sort().join() === [`${a.id}.jpg`, `${a.id}.json.gz`, `${b.id}.jpg`, `${b.id}.json.gz`, 'index.bak.json', 'index.json'].sort().join(), fs.readdirSync(st.dir));
  let threw = '';
  for (const id of ['../../x', 'none-ff', '']) await st.read(id).then(() => (threw += id + '!'), () => (threw += '.'));
  ok('an id is only ever a version', threw === '...', threw);

  fs.writeFileSync(path.join(st.dir, 'index.json'), '{"versions": [{"id"');
  let l = await st.list();
  ok('a damaged list: the copy from just before is used, and versions it lacks are found by their files', l.length === 2 && l[0].id === a.id && l[1].id === b.id, l.map(v => `${v.reason}/${v.name ?? ''}`));
  fs.rmSync(path.join(st.dir, 'index.json'));
  fs.writeFileSync(path.join(st.dir, 'index.bak.json'), 'nonsense');
  l = await st.list();
  ok('no list at all: every version is still there with its time', l.length === 2 && l[0].t === today - 3000 && l[1].t === today && l.every(v => v.reason === 'found' && v.pic), l.map(v => v.reason));
  const c = await st.add(T(3), 'saved', { t: today + 1000 });
  ok('and the next one writes a good list again', JSON.parse(fs.readFileSync(path.join(st.dir, 'index.json'), 'utf8')).versions.length === 3);
  await st.remove(b.id);
  ok('deleted: the version and its picture', (await st.list()).map(v => v.id).join() === `${a.id},${c.id}` && !fs.readdirSync(st.dir).some(n => n.startsWith(b.id)));
  fs.writeFileSync(path.join(st.dir, 'lock'), '');
  fs.utimesSync(path.join(st.dir, 'lock'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await st.rename(c.id, 'After a crash');
  ok('a lock left by a crashed window does not block', (await st.list())[1].name === 'After a crash');

  fs.writeFileSync(path.join(st.dir, 'lock'), '');
  fs.utimesSync(path.join(st.dir, 'lock'), new Date(Date.now() + 400 * DAY), new Date(Date.now() + 400 * DAY));
  t0 = Date.now();
  await st.rename(c.id, 'After a wrong clock');
  ok('nor one from the future', Date.now() - t0 < 2000 && (await st.list())[1].name === 'After a wrong clock');

  // A virus scanner or a backup program holding a file: every read or rename of `name` fails while `held` says so.
  const real = { readFile: fs.promises.readFile, rename: fs.promises.rename, readdir: fs.promises.readdir };
  const hold = (fn, arg, name) => (fs.promises[fn] = (...x) => (String(x[arg]).endsWith(name) ? Promise.reject(Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })) : real[fn](...x)));
  const letGo = () => Object.assign(fs.promises, real);
  const files = d => fs.readdirSync(d).filter(n => n.endsWith('.gz')).length;
  hold('readFile', 0, 'index.json');
  let said = await st.list().then(() => '', e => e.message);
  let said2 = await st.add(T(30), 'saved').then(() => '', e => e.message);
  letGo();
  ok('a list in use by another program is not taken for a damaged one', /in use by another program/.test(said) && /in use/.test(said2) && files(st.dir) === 2 && (await st.list())[1].name === 'After a wrong clock', said);
  hold('readFile', 0, 'index.json');
  setTimeout(letGo, 100);
  ok('held for a moment only: nobody notices', (await st.list()).length === 2);
  hold('readdir', 0, path.basename(st.dir));
  said = await st.list().then(() => '', e => e.message);
  letGo();
  ok('a folder that cannot be read is not "no versions"', /in use/.test(said), said);
  hold('rename', 1, 'index.json');
  said = await st.add(T(31), 'saved').then(() => '', e => e.message);
  letGo();
  ok('a version whose entry cannot be written leaves nothing behind', said !== '' && files(st.dir) === 2 && !fs.readdirSync(st.dir).some(n => /tmp|lock/.test(n)), fs.readdirSync(st.dir));
  const lone = `${(today + 5000).toString(36)}-abcdef.json.gz`;
  fs.copyFileSync(path.join(st.dir, `${c.id}.json.gz`), path.join(st.dir, lone));
  fs.utimesSync(path.join(st.dir, lone), new Date(today - 9 * DAY), new Date(today - 9 * DAY));
  await st.add(T(32), 'saved', { t: today + 9000 });
  l = await st.list();
  ok('a version missing from the list is listed again, never deleted', l.some(v => lone.startsWith(v.id) && v.reason === 'found') && (await st.read(lone.slice(0, -8))) === T(3), l.map(v => v.name ?? v.reason));

  const hurt = new DiskStore(path.join(tmp, 'hurt.spen'), path.join(tmp, 'h3'));
  const h1 = await hurt.add(T(1), 'saved');
  fs.truncateSync(path.join(hurt.dir, `${h1.id}.json.gz`), 40);
  const h2 = await hurt.add(T(1), 'manual');
  said = await hurt.read(h1.id).then(() => '', e => e.message);
  ok('a damaged newest version is not reused for a new one, and says so in plain words', h2.id !== h1.id && (await hurt.read(h2.id)) === T(1) && /damaged/.test(said) && !/unexpected/.test(said), said);

  // The clock jumps a year ahead, one version is kept, and it is set right again.
  const clocky = new DiskStore(path.join(tmp, 'clocky.spen'), path.join(tmp, 'h3'));
  for (let i = 0; i < 20; i++) await clocky.add(T(i), 'auto', { t: Date.now() - (20 - i) * 120_000 });
  const dateNow = Date.now;
  Date.now = () => dateNow() + 365 * DAY;
  try { await clocky.add(T(50), 'auto'); await clocky.add(T(51), 'auto'); } finally { Date.now = dateNow; }
  const afterJump = (await clocky.list()).length;
  await clocky.add(T(52), 'saved');
  const again = await clocky.add(T(52), 'saved');
  ok('a clock that is a year ahead for a moment does not clear the history', afterJump >= 17 && (await clocky.list()).length === afterJump + 1 && again.t < dateNow() + 1000, `22 kept -> ${afterJump}`);

  const small = new DiskStore(path.join(tmp, 'small.spen'), root, { count: 8, bytes: 1e9 });
  for (let i = 0; i < 20; i++) await small.add(T(i), 'auto', { t: Date.now() - (20 - i) * 60_000 });
  l = await small.list();
  ok('versions over the limit are deleted from disk too', l.length === 8 && fs.readdirSync(small.dir).filter(n => n.endsWith('.gz')).length === 8 && l.at(-1).hash !== l[0].hash, l.length);

  // Two windows with the same design open: another process adds at the same time.
  const shared = path.join(tmp, 'shared.spen');
  const child = path.join(tmp, 'other.mjs');
  fs.writeFileSync(child, `import { DiskStore } from ${JSON.stringify(pathToFileURL(out).href)};
const s = new DiskStore(process.argv[2], process.argv[3]);
for (let i = 0; i < 15; i++) await s.add(process.argv[4] + i, 'auto');`);
  const codes = await Promise.all(['x', 'y', 'z'].map(w => new Promise(r => spawn(process.execPath, [child, shared, root, w], { stdio: 'inherit' }).on('exit', r))));
  const sh = new DiskStore(shared, root);
  l = await sh.list();
  const texts = new Set(await Promise.all(l.map(v => sh.read(v.id))));
  ok('three windows writing at once lose nothing', codes.every(x => x === 0) && l.length === 45 && texts.size === 45 && !fs.existsSync(path.join(sh.dir, 'lock')), `${l.length} versions`);

  // ---------- an open design, as the extension uses it ----------
  const doc = { uri: { scheme: 'file', fsPath: design }, version: 1, text: T(0), getText() { return this.text; } };
  const type = t => { doc.version++; doc.text = t; dh.session.changed(); };
  const dh = new DesignHistory(doc, path.join(tmp, 'h2'));
  dh.session.start(doc.text);
  for (const n of [10, 11]) {
    await dh.handle({ op: 'beforeAi' });
    type(T(n));
    dh.session.aiDone();
  }
  dh.session.saved();
  await dh.handle({ op: 'setPicture', dataUrl: PIC, of: 'Home' });
  await sleep(100);
  l = await dh.handle({ op: 'list' });
  ok('AI edits, then a save', l.map(v => v.reason).join() === 'ai,saved' && l[1].pic === 'Home', l.map(v => v.reason));
  const back = await dh.handle({ op: 'text', version: l[0].id });
  type(T(12));
  await dh.handle({ op: 'beforeRestore' });
  type(back);
  await dh.handle({ op: 'keep', name: 'Back again' });
  l = await dh.handle({ op: 'list' });
  ok('restoring keeps what was there first', l.map(v => v.name ?? v.reason).join() === 'ai,saved,restore,Back again' && (await dh.handle({ op: 'text', version: l[2].id })) === T(12) && back === T(0), l.map(v => v.name ?? v.reason));
  ok('the design file itself was never touched', fs.readFileSync(design, 'utf8') === T(0) && fs.statSync(design).mtimeMs === stamp);
  ok('a design that is not a file has no history', historyOf({ uri: { scheme: 'git', fsPath: design }, version: 1, getText: () => '' }) === null);

  // ---------- renaming and moving ----------
  const there = async f => (await new DiskStore(f, root).list()).length;
  const had = await there(design);
  const moved = path.join(tmp, 'sub', 'Renamed.spen');
  await moveHistory(design, moved, root);
  ok('renaming the design takes its versions along', had >= 4 && (await there(moved)) === had && (await there(design)) === 0);
  await moveHistory(moved, shared, root);
  l = await sh.list();
  ok('onto a name that had versions: both are kept, in one list by time', (await there(moved)) === 0 && l.length === 45 + had && l.every((v, i) => !i || l[i - 1].t <= v.t) && l.some(v => v.name === 'After a wrong clock') && (await sh.read(a.id)) === text, l.length);
  const F = (...p) => path.join(tmp, 'Designs', ...p);
  for (const f of [F('one.spen'), F('deep', 'two.spen'), path.join(tmp, 'Designs2', 'three.spen')]) await new DiskStore(f, root).add(f, 'saved');
  const oldName = process.platform === 'win32' ? F().toUpperCase() : F();
  await moveHistory(oldName, path.join(tmp, 'New place'), root);
  const N = (...p) => path.join(tmp, 'New place', ...p);
  ok('renaming a folder takes along every design in it, and only those', (await Promise.all([N('one.spen'), N('deep', 'two.spen'), path.join(tmp, 'Designs2', 'three.spen'), F('one.spen'), F('deep', 'two.spen')].map(there))).join() === '1,1,1,0,0');
  if (process.platform === 'win32') {
    await moveHistory(N('one.spen'), N('ONE.spen'), root);
    ok('a new name that differs only in capitals', (await there(N('one.spen'))) === 1);
    ok('capitals do not make another file', samePath(design, design.toUpperCase()));
  }

  // ---------- designs that are gone ----------
  const swept = path.join(tmp, 'swept');
  const put = async (f, ...x) => { const d = new DiskStore(f, swept); await d.add(f, 'saved'); for (const name of x) await d.rename((await d.list())[0].id, name); return path.basename(d.dir); };
  const gone = await put(path.join(tmp, 'gone.spen'));
  const named = await put(path.join(tmp, 'gone too.spen'), 'Named');
  const exists = await put(design);
  const unplugged = await put(path.join(tmp, 'not plugged in', 'usb.spen'));
  // A drive that is not there: a drive letter on Windows; elsewhere a path under a folder that does not exist (a Windows
  // path would be a relative name there, inside a folder that does exist).
  const noDrive = await put(process.platform === 'win32' ? 'Q:\\nowhere\\at all.spen' : '/superpencil-no-such-drive/nowhere/at all.spen');
  await sweepHistory(swept, Date.now() + 360 * DAY);
  const early = fs.readdirSync(swept).length;
  await sweepHistory(swept, Date.now() + 900 * DAY);
  ok('versions of a deleted design go after a year; not when named, nor when its folder or drive is not there', early === 5 && fs.readdirSync(swept).sort().join() === [named, exists, unplugged, noDrive].sort().join() && !!gone, `${early} -> ${fs.readdirSync(swept).length}`);

  // ---------- cost ----------
  const huge = JSON.stringify(big, null, 2);
  const hs = new DiskStore(path.join(tmp, 'huge.spen'), root);
  let worst = 0, last = performance.now();
  const tick = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 5);
  t0 = performance.now();
  const hv = await hs.add(huge, 'saved');
  const took = performance.now() - t0;
  clearInterval(tick);
  ok('40,000 layers are kept without holding up the extension', worst < 250, `${(huge.length / 1e6).toFixed(1)} MB of text -> ${(hv.bytes / 1e6).toFixed(2)} MB on disk in ${Math.round(took)} ms, longest pause ${Math.round(worst)} ms`);

  // ---------- the whole extension, with a stand-in for VS Code: the editor's messages and an AI's calls ----------
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home);
  process.env.HOME = process.env.USERPROFILE = home; // everything under ~/.pen-editor goes here
  const ext = path.join(tmp, 'extension.cjs');
  await build({ entryPoints: [path.join(here, '..', 'extension', 'extension.ts')], bundle: true, platform: 'node', format: 'cjs', external: ['vscode'], outfile: ext, logLevel: 'error' });
  const uri = (f, scheme = 'file') => ({ scheme, fsPath: f, path: f.replace(/\\/g, '/'), toString: () => `${scheme}:///${f.replace(/\\/g, '/')}` });
  const on = {}, listen = k => fn => ((on[k] ??= []).push(fn), { dispose() {} });
  const nothing = { dispose() {} };
  let provider;
  const file = path.join(tmp, 'app.spen');
  fs.writeFileSync(file, T(0));
  const BY_USER = 1, AFTER_DELAY = 2;
  const design_ = (f, text, scheme) => ({
    uri: uri(f, scheme), version: 1, text, isDirty: false, lineCount: 1,
    getText() { return this.text; },
    set(t) { this.version++; this.text = t; for (const f of on.change ?? []) f({ document: this, contentChanges: [1] }); },
    async save(reason = BY_USER) {
      for (const f of on.willSave ?? []) f({ document: this, reason });
      fs.writeFileSync(this.uri.fsPath, this.text);
      for (const f of on.save ?? []) f(this);
      return true;
    },
  });
  const td = design_(file, T(0));
  let copyTo;
  /** How many of the next edits VS Code refuses (the document changed while they were on their way). */
  let refuse = 0;
  const docs = new Map([[td.uri.toString(), td]]);
  const opened = [];
  const fake = {
    Uri: { file: uri, joinPath: (u, ...p) => uri(path.join(u.fsPath, ...p)) },
    Range: class {}, RelativePattern: class {}, WorkspaceEdit: class { replace(u, _r, t) { this.u = u; this.t = t; } },
    ColorThemeKind: {}, TextDocumentSaveReason: { Manual: BY_USER, AfterDelay: AFTER_DELAY }, StatusBarAlignment: {}, TreeItem: class {}, ThemeIcon: class {}, EventEmitter: class { event = () => nothing; fire() {} },
    workspace: {
      workspaceFolders: [], onDidChangeTextDocument: listen('change'), onDidSaveTextDocument: listen('save'), onWillSaveTextDocument: listen('willSave'), onDidRenameFiles: listen('rename'), onDidChangeWorkspaceFolders: () => nothing,
      createFileSystemWatcher: () => ({ dispose() {}, onDidChange: () => nothing, onDidCreate: () => nothing, onDidDelete: () => nothing }),
      applyEdit: async e => (await sleep(30), refuse-- > 0 ? false : (docs.get(e.u.toString()).set(e.t), true)),
      findFiles: async () => [],
      fs: { readFile: async () => Buffer.from('<head></head>'), writeFile: async (u, b) => fs.writeFileSync(u.fsPath, b) },
    },
    window: {
      activeColorTheme: {}, onDidChangeWindowState: () => nothing, onDidChangeActiveColorTheme: () => nothing, showInformationMessage: async () => undefined, showWarningMessage: async () => undefined,
      registerCustomEditorProvider: (_t, p) => ((provider = p), nothing), registerTreeDataProvider: () => nothing, createTreeView: () => nothing, showSaveDialog: async () => copyTo,
      createOutputChannel: () => ({ appendLine() {} }), tabGroups: { onDidChangeTabs: () => nothing, all: [], activeTabGroup: {} }, onDidChangeActiveTextEditor: () => nothing,
    },
    commands: { registerCommand: () => nothing, executeCommand: async (c, u) => void (c === 'vscode.openWith' && opened.push(u.fsPath)) },
    env: {},
  };
  const Module = (await import('node:module')).default;
  const load = Module._load;
  Module._load = (id, ...r) => (id === 'vscode' ? fake : load(id, ...r));
  const extension = Module.createRequire(import.meta.url)(ext);
  fs.mkdirSync(path.join(tmp, 'dist'));
  fs.writeFileSync(path.join(tmp, 'dist', 'mcp.cjs'), '');
  const ctx = { subscriptions: [], extensionPath: tmp, extensionUri: uri(tmp), globalState: { get: () => true, update: async () => {} } };
  extension.activate(ctx);
  // The editor's side of the messages: answers AI calls the way the real one does, by changing the text.
  let hear, closed, n = 0;
  const answers = new Map();
  const say = m => hear(m);
  const ask = (op, more = {}) => new Promise(r => (answers.set(++n, r), say({ type: 'history', id: n, op, ...more })));
  const panel = {
    onDidDispose: f => (closed ??= [], closed.push(f), nothing),
    webview: {
      asWebviewUri: u => u, cspSource: 'x', onDidReceiveMessage: f => ((hear = f), nothing),
      postMessage: m => {
        if (m.type === 'response') answers.get(m.id)?.(m.result);
        if (m.type === 'mcp') void act(m).then(result => say({ type: 'mcpResult', id: m.id, result }), e => say({ type: 'mcpResult', id: m.id, error: e.message }));
      },
    },
  };
  // What src/editor/host.ts and history.ts do; the real ones take over further down.
  let asked = 0;
  const act = async m => {
    if (m.keep && m.method !== 'restoreVersion') asked++, await ask('beforeAi');
    if (m.method === 'applyOps') say({ type: 'edit', text: m.params.text });
    if (m.method === 'restoreVersion') {
      const old = await ask('text', { version: m.params.version });
      if (old.error) throw new Error(old.error);
      await ask('beforeRestore');
      say({ type: 'edit', text: old });
      await ask('settled');
    }
    await sleep(20);
    return { ok: true };
  };
  // The same design open in a git view, before the design itself: an old revision, with the same path.
  const revision = design_(file, 'an old revision', 'git');
  await provider.resolveCustomTextEditor(revision, { onDidDispose: () => nothing, webview: { asWebviewUri: u => u, cspSource: 'x', onDidReceiveMessage: () => nothing, postMessage() {} } });
  await provider.resolveCustomTextEditor(td, panel);
  say({ type: 'ready' });
  const dir = path.join(home, '.pen-editor', 'bridges');
  for (let i = 0; i < 50 && !(fs.existsSync(dir) && fs.readdirSync(dir).length); i++) await sleep(20);
  const info = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8'));
  const rpc = async (method, params) => (await (await fetch(`http://127.0.0.1:${info.port}/rpc`, { method: 'POST', headers: { 'x-pen-token': info.token }, body: JSON.stringify({ method, params, session: { id: 'chat', label: 'Chat' } }) })).json());
  const call = (method, write, params = {}) => rpc('call', { path: file, method, write, params });
  const names = async () => (await ask('list')).map(v => v.name ?? v.reason).join();
  await rpc('claim', { path: file });
  await call('tree', false);
  ok('an AI that only reads keeps nothing', (await names()) === '');
  await call('applyOps', true, { text: T(20) });
  await call('applyOps', true, { text: T(21) });
  l = await ask('list');
  ok('an old revision in a git view is not taken for the design', td.text === T(21) && revision.text === 'an old revision');
  ok('the first AI edit keeps the design from before it; the second does not, and does not wait', asked === 1 && l.map(v => v.reason).join() === 'ai' && (await ask('text', { version: l[0].id })) === T(0), l.map(v => v.reason));
  say({ type: 'edit', text: T(22) });
  const mine = await ask('keep', { name: 'Mine' });
  ok('a version saved by hand has the edit that was still on its way', (await ask('text', { version: mine.id })) === T(22));
  await td.save();
  ok('saving without further changes adds nothing', (await names()) === 'ai,Mine', await names());
  say({ type: 'edit', text: T(25) });
  await ask('settled');
  await td.save(AFTER_DELAY);
  const afterAuto = await names();
  await td.save();
  ok("VS Code's auto save keeps no version, saving yourself does", afterAuto === 'ai,Mine' && (await names()) === 'ai,Mine,saved', `${afterAuto} -> ${await names()}`);
  refuse = 1;
  for (const n of [26, 27, 28]) say({ type: 'edit', text: T(n) });
  await ask('settled');
  ok('an edit VS Code refuses is made again, and edits stay in order', td.text === T(28));
  refuse = 6;
  say({ type: 'edit', text: T(29) });
  const no = await ask('settled');
  refuse = 0;
  ok('refused for good: the editor is told', /did not accept/.test(no?.error ?? ''), no);
  const vs = (await rpc('versions', { path: file })).result;
  say({ type: 'edit', text: T(23) });
  await sleep(60);
  const rr = await rpc('restoreVersion', { path: file, version: vs[0].id });
  ok('an AI can list the versions and go back to one; what was there is kept first', rr.result?.ok && td.text === T(0) && (await names()) === 'ai,Mine,saved,restore' && (await ask('text', { version: (await ask('list'))[3].id })) === T(23), await names());
  ok('a wrong id is explained', /no such version|no longer there/.test((await rpc('restoreVersion', { path: file, version: 'nope' })).error ?? ''));
  await rpc('release', {});
  ok('going back needs the edit lock', /lock/.test((await rpc('restoreVersion', { path: file, version: vs[0].id })).error ?? ''));
  copyTo = uri(path.join(tmp, 'copy.spen'));
  await ask('openCopy', { version: mine.id, t: mine.t });
  ok('open a copy: a new file with that version, opened', fs.readFileSync(copyTo.fsPath, 'utf8') === T(22) && opened.includes(copyTo.fsPath));
  copyTo = td.uri;
  ok('but never over the design itself', /another name/.test((await ask('openCopy', { version: mine.id, t: mine.t })).error ?? '') && fs.readFileSync(file, 'utf8') === T(25));
  if (process.platform === 'win32') {
    copyTo = uri(path.join(path.dirname(file), 'APP.SPEN'));
    ok('nor when its name is typed in capitals', /another name/.test((await ask('openCopy', { version: mine.id, t: mine.t })).error ?? '') && fs.readFileSync(file, 'utf8') === T(25));
  }
  say({ type: 'edit', text: T(24) });
  await sleep(60);
  for (const f of closed) f();
  await sleep(150);
  const stay = await new DiskStore(file, path.join(home, '.pen-editor', 'history')).list();
  ok('closing the tab keeps the last state; all of it is in the home folder, not the project', stay.at(-1).reason === 'auto' && fs.readdirSync(tmp).filter(f => /history|\.gz|index/.test(f)).join() === 'history,history.mjs', stay.map(v => v.name ?? v.reason));

  // ---------- the same with the editor's own side: src/editor/host.ts, history.ts and store.ts ----------
  const web = path.join(tmp, 'web.mjs');
  const stub = { name: 'stub', setup(b) {
    b.onResolve({ filter: /\/(agent|offscreen|tree|scripts)$/ }, a => ({ path: a.path.split('/').pop(), namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ resolveDir: path.join(here, '..', 'src', 'editor'), loader: 'ts', contents: {
      // agent.ts itself needs the canvas: its restoreVersion, and an edit that takes its time to reach the file.
      agent: `import { useStore } from './store'; import { restoreVersion } from './history';
        export async function handleAgentRequest(method, params) {
          if (method === 'restoreVersion') { await restoreVersion(String(params.version), put => put()); return { ok: true }; }
          useStore.getState().edit(d => { d.children.push({ type: 'rectangle', id: params.id }); });
          return { ok: true };
        }`,
      offscreen: 'export const renderNodeImage = async () => { throw new Error("no canvas here"); };',
      tree: 'export const currentTree = () => null, builderIndex = () => null;',
      scripts: 'export const invalidateAssets = () => {};',
    }[a.path] }));
  } };
  await build({
    stdin: { contents: "export { installVsCodeBridge, flushEdits } from './src/editor/host'; export { historyClient, restoreVersion, forgetVersion } from './src/editor/history'; export { useStore } from './src/editor/store';", resolveDir: path.join(here, '..'), loader: 'ts' },
    bundle: true, format: 'esm', platform: 'browser', outfile: web, logLevel: 'error', plugins: [stub], loader: { '.css': 'empty', '.wasm': 'empty' }, define: { 'import.meta.env': '{}' },
  });
  let toWeb, toExt, sent = [];
  const mem = new Map();
  const g = {
    acquireVsCodeApi: () => ({ postMessage: m => (sent.push(m), m = JSON.parse(JSON.stringify(m)), setTimeout(() => toExt?.(m), 2)), getState() {}, setState() {} }),
    localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) },
    window: { addEventListener: (e, f) => e === 'message' && (toWeb = f), innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1, matchMedia: () => ({ matches: false, addEventListener() {} }) },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, documentElement: { classList: { contains: () => false } }, body: {} },
    location: { search: '', href: 'http://x/', hostname: 'x' }, innerWidth: 1200, innerHeight: 800, devicePixelRatio: 1,
    requestAnimationFrame: f => setTimeout(f, 5),
  };
  for (const [key, value] of Object.entries(g)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  Object.assign(window, g);
  const { installVsCodeBridge, historyClient, restoreVersion, forgetVersion, useStore } = await import(pathToFileURL(web).href);
  const store = useStore.getState;
  const shut = [];
  const openReal = async (name, text, older = []) => {
    const f = path.join(tmp, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    const d = design_(f, text);
    docs.set(d.uri.toString(), d);
    const ds = new DiskStore(f, path.join(home, '.pen-editor', 'history'));
    for (const [i, o] of older.entries()) await ds.add(o, 'saved', { t: Date.now() - (older.length - i) * 60_000 });
    useStore.setState({ doc: null, file: null, loadError: undefined });
    await provider.resolveCustomTextEditor(d, {
      onDidDispose: x => (shut.push(x), nothing),
      webview: { asWebviewUri: u => u, cspSource: 'x', onDidReceiveMessage: x => ((toExt = x), nothing), postMessage: m => (m = JSON.parse(JSON.stringify(m)), setTimeout(() => toWeb({ data: m }), 2)) },
    });
    return { d, f, ds };
  };
  const ids = t => JSON.parse(t).children.map(x => x.id).join();
  const add = id => store().edit(x => void x.children.push(rect(id)));

  let o = await openReal('real.spen', T(0), [T(90)]);
  installVsCodeBridge();
  await sleep(50);
  await rpc('claim', { path: o.f });
  const real2 = (method, params) => rpc('call', { path: o.f, method, write: true, params });
  add('mine1');
  await real2('applyOps', { id: 'ai1' });
  l = await historyClient().list();
  ok('an AI edit right after your own: the version before it has your edit', l[0].reason === 'ai' && ids(await o.ds.read(l[0].id)) === 'r0,mine1' && ids(o.d.text) === 'r0,mine1,ai1', l.map(v => v.reason));
  await real2('applyOps', { id: 'ai2' });
  await sleep(300);
  await real2('applyOps', { id: 'ai3' });
  const quiet = (await historyClient().list()).length;
  add('mine2');
  await real2('applyOps', { id: 'ai4' });
  l = await historyClient().list();
  ok('your edit between two AI edits gets its own version, further AI edits do not', quiet === 3 && l.length === 4 && ids(await o.ds.read(l[0].id)) === 'r0,mine1,ai1,ai2,ai3,mine2', { quiet, now: l.length });
  add('mine3');
  let rv = await rpc('restoreVersion', { path: o.f, version: l.at(-1).id });
  l = await historyClient().list();
  ok('an AI going back right after your edit: the edit is in the version kept first', rv.result?.ok && ids(o.d.text) === 'r90' && l[0].reason === 'restore' && ids(await o.ds.read(l[0].id)).endsWith('ai4,mine3'), rv);
  store().undo();
  await sleep(320);
  ok('and Ctrl+Z takes it back', ids(o.d.text).endsWith('ai4,mine3'), ids(o.d.text));

  // The file is broken from outside (merge markers) while the design is open.
  const good = o.d.text, broken = '<<<<<<< HEAD\n' + good;
  o.d.set(broken);
  await sleep(20);
  ok('text that is not a design: the editor knows, and leaves it alone', !!store().loadError && (toExt, o.d.text === broken));
  const same_ = await historyClient().keepNow('Broken');
  const last_ = (await historyClient().list()).find(v => v.reason === 'restore');
  rv = await rpc('restoreVersion', { path: o.f, version: last_.id });
  ok('going back to what the editor still shows really changes the file', rv.result?.ok && JSON.stringify(JSON.parse(o.d.text)) === JSON.stringify(JSON.parse(good)) && !store().loadError && (await o.ds.read(same_.id)) === broken, rv.error ?? '');
  refuse = 1;
  await restoreVersion((await historyClient().list()).at(-1).id);
  ok('the Restore button waits until the file has it, also when VS Code refuses once', ids(o.d.text) === 'r90');
  refuse = 6;
  const refusedAt = o.d.text;
  said = await restoreVersion(last_.id).then(() => '', e => e.message);
  refuse = 0;
  ok('and says so when it did not work', /did not accept/.test(said) && o.d.text === refusedAt, said);
  sent = [];
  forgetVersion();
  for (let i = 0; i < 3; i++) await historyClient().doc(last_.id);
  ok('comparing the same version again does not read it again', sent.filter(m => m.op === 'text').length === 1, sent.length);

  o = await openReal('cut off.spen', T(5).slice(0, 60), [T(4), T(5)]);
  toExt({ type: 'ready' });
  await sleep(50);
  l = await historyClient().list();
  ok('a design that cannot be opened still has its versions', !store().doc && !!store().loadError && l.length === 2, store().loadError);
  await restoreVersion(l[0].id);
  await sleep(20);
  l = await historyClient().list();
  ok('and Restore opens it again, keeping the broken text as a version', store().doc?.children[0].id === 'r5' && store().file.name === 'cut off.spen' && !store().loadError && o.d.text === T(5) && l[0].reason === 'restore' && (await o.ds.read(l[0].id)) === T(5).slice(0, 60), l.map(v => v.reason));
  o.d.set('{ broken again');
  await sleep(20);
  useStore.setState({ doc: null });
  await rpc('claim', { path: o.f });
  rv = await rpc('restoreVersion', { path: o.f, version: l[1].id });
  ok('an AI can do that too', rv.result?.ok && o.d.text === T(5), rv.error ?? '');

  // Renaming its folder while it is open, then VS Code closes with work that is not kept yet.
  o = await openReal(path.join('Designs', 'open.spen'), T(1));
  toExt({ type: 'ready' });
  await sleep(50);
  add('late');
  await sleep(300);
  for (const f of on.rename) f({ files: [{ oldUri: uri(path.join(tmp, 'Designs')), newUri: uri(path.join(tmp, 'Later')) }] });
  for (const s of ctx.subscriptions) s.dispose?.();
  await extension.deactivate();
  l = await new DiskStore(path.join(tmp, 'Later', 'open.spen'), path.join(home, '.pen-editor', 'history')).list();
  ok('VS Code closing waits until the last work is kept, under the new folder name', l.map(v => v.reason).join() === 'opened,auto' && !fs.existsSync(o.ds.dir), l.map(v => v.reason));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0); // the sessions above still have their 10 minute timers
