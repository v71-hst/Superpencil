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
const { thin, HistorySession, diffDocs, describeDiff, DiskStore, DesignHistory, historyDirOf, historyOf, moveHistory, sweepHistory } = await import(pathToFileURL(out).href);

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
      add: async (c, reason, opts) => { const e = { id: `id${log.length}`, c, reason, name: opts.name, pic: opts.picture?.of }; log.push(e); return e; },
      setPicture: async (id, p) => { log.find(e => e.id === id).pic = p.of; },
    };
    const s = new HistorySession({ rev: () => rev, content: () => content }, store, { clock: () => clock, ...o });
    return { s, log, edit: (c, ms = 0) => { rev++; content = c; clock += ms; s.changed(); }, wait: ms => (clock += ms), seen: async () => { await s.idle(); return log.map(e => `${e.reason}:${e.c}`).join(' '); } };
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
  h.s.beforeAi(); h.edit('ai1', 1000);
  h.s.beforeAi(); h.edit('ai2', 60_000);
  h.s.beforeAi(); h.edit('ai3', 100_000);
  const burst = await h.seen();
  h.wait(130_000);
  h.s.beforeAi(); h.edit('ai4');
  ok('one version before a burst of AI edits, another before the next burst', burst === 'ai:v1' && (await h.seen()) === 'ai:v1 ai:ai3', await h.seen());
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
  const T = (n, extra = '') => JSON.stringify({ version: '2.21', children: [rect('r' + n)] }, null, 2) + extra;
  fs.writeFileSync(design, T(0));
  const stamp = fs.statSync(design).mtimeMs;
  const st = new DiskStore(design, root);
  ok('no history yet: an empty list and no folder', (await st.list()).length === 0 && !fs.existsSync(st.dir));
  const text = T(1, '\r\n é 日本 \u2028');
  const a = await st.add(text, 'saved', { t: now - 3000 });
  ok('a version comes back exactly as it was', (await st.read(a.id)) === text);
  const a2 = await st.add(text, 'auto', { t: now - 2000 });
  ok('the same text again makes no new version', a2.id === a.id && (await st.list()).length === 1 && (await st.list())[0].reason === 'saved');
  const a3 = await st.add(text, 'ai', { t: now - 1000 });
  ok('but "Saved" becomes "Before AI edit" when an AI starts from it', a3.id === a.id && (await st.list())[0].reason === 'ai');
  const b = await st.add(T(2), 'saved', { t: now, picture: { dataUrl: PIC, of: 'Home' } });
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
  ok('no list at all: every version is still there with its time', l.length === 2 && l[0].t === now - 3000 && l[1].t === now && l.every(v => v.reason === 'found' && v.pic), l.map(v => v.reason));
  const c = await st.add(T(3), 'saved', { t: now + 1000 });
  ok('and the next one writes a good list again', JSON.parse(fs.readFileSync(path.join(st.dir, 'index.json'), 'utf8')).versions.length === 3);
  await st.remove(b.id);
  ok('deleted: the version and its picture', (await st.list()).map(v => v.id).join() === `${a.id},${c.id}` && !fs.readdirSync(st.dir).some(n => n.startsWith(b.id)));
  fs.writeFileSync(path.join(st.dir, 'lock'), '');
  fs.utimesSync(path.join(st.dir, 'lock'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  await st.rename(c.id, 'After a crash');
  ok('a lock left by a crashed window does not block', (await st.list())[1].name === 'After a crash');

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
  dh.session.beforeAi(); type(T(10));
  dh.session.beforeAi(); type(T(11));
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

  const moved = path.join(tmp, 'sub', 'Renamed.spen');
  await moveHistory(design, moved, root);
  ok('renaming the design takes its versions along', (await new DiskStore(moved, root).list()).length === 2 && (await st.list()).length === 0);
  await moveHistory(moved, shared, root);
  ok('but never over the versions of another one', (await new DiskStore(moved, root).list()).length === 2 && (await sh.list()).length === 45);
  // moved.spen does not exist and has named versions; small.spen and shared.spen do not exist and have none.
  await sweepHistory(root, Date.now() + 80 * DAY);
  const early = fs.readdirSync(root).length;
  await sweepHistory(root, Date.now() + 95 * DAY);
  ok('versions of deleted designs go after three months, unless one is named', early === 3 && fs.readdirSync(root).join() === path.basename(historyDirOf(moved, root)), `${early} -> ${fs.readdirSync(root).length}`);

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
  const uri = f => ({ scheme: 'file', fsPath: f, path: f.replace(/\\/g, '/'), toString: () => 'file:///' + f.replace(/\\/g, '/') });
  const on = {}, listen = k => fn => ((on[k] ??= []).push(fn), { dispose() {} });
  const nothing = { dispose() {} };
  let provider;
  const file = path.join(tmp, 'app.spen');
  fs.writeFileSync(file, T(0));
  const td = {
    uri: uri(file), version: 1, text: T(0), isDirty: false, lineCount: 1,
    getText() { return this.text; },
    set(t) { this.version++; this.text = t; for (const f of on.change ?? []) f({ document: td, contentChanges: [1] }); },
    async save() { fs.writeFileSync(file, this.text); for (const f of on.save ?? []) f(td); return true; },
  };
  let copyTo;
  const opened = [];
  const fake = {
    Uri: { file: uri, joinPath: (u, ...p) => uri(path.join(u.fsPath, ...p)) },
    Range: class {}, RelativePattern: class {}, WorkspaceEdit: class { replace(_u, _r, t) { this.t = t; } },
    ColorThemeKind: {}, StatusBarAlignment: {}, TreeItem: class {}, ThemeIcon: class {}, EventEmitter: class { event = () => nothing; fire() {} },
    workspace: {
      workspaceFolders: [], onDidChangeTextDocument: listen('change'), onDidSaveTextDocument: listen('save'), onDidRenameFiles: listen('rename'), onDidChangeWorkspaceFolders: () => nothing,
      createFileSystemWatcher: () => ({ dispose() {}, onDidChange: () => nothing, onDidCreate: () => nothing, onDidDelete: () => nothing }),
      applyEdit: async e => (await sleep(30), td.set(e.t), true),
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
        if (m.type === 'mcp') {
          if (m.method === 'applyOps') say({ type: 'edit', text: m.params.text });
          if (m.method === 'restoreVersion') say({ type: 'edit', text: m.params.text });
          setTimeout(() => say({ type: 'mcpResult', id: m.id, result: { ok: true } }), 60);
        }
      },
    },
  };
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
  ok('the first AI edit keeps the design from before it; the second does not', l.map(v => v.reason).join() === 'ai' && (await ask('text', { version: l[0].id })) === T(0), l.map(v => v.reason));
  say({ type: 'edit', text: T(22) });
  const mine = await ask('keep', { name: 'Mine' });
  ok('a version saved by hand has the edit that was still on its way', (await ask('text', { version: mine.id })) === T(22));
  await td.save();
  ok('saving without further changes adds nothing', (await names()) === 'ai,Mine', await names());
  const vs = (await rpc('versions', { path: file })).result;
  say({ type: 'edit', text: T(23) });
  await sleep(60);
  const rr = await rpc('restoreVersion', { path: file, version: vs[0].id });
  ok('an AI can list the versions and go back to one; what was there is kept first', rr.result?.ok && td.text === T(0) && (await names()) === 'ai,Mine,restore' && (await ask('text', { version: (await ask('list'))[2].id })) === T(23), await names());
  ok('a wrong id is explained', /no such version|no longer there/.test((await rpc('restoreVersion', { path: file, version: 'nope' })).error ?? ''));
  await rpc('release', {});
  ok('going back needs the edit lock', /lock/.test((await rpc('restoreVersion', { path: file, version: vs[0].id })).error ?? ''));
  copyTo = uri(path.join(tmp, 'copy.spen'));
  await ask('openCopy', { version: mine.id, t: mine.t });
  ok('open a copy: a new file with that version, opened', fs.readFileSync(copyTo.fsPath, 'utf8') === T(22) && opened.includes(copyTo.fsPath));
  copyTo = td.uri;
  ok('but never over the design itself', /another name/.test((await ask('openCopy', { version: mine.id, t: mine.t })).error ?? '') && fs.readFileSync(file, 'utf8') === T(22));
  say({ type: 'edit', text: T(24) });
  await sleep(60);
  for (const f of closed) f();
  await sleep(150);
  const stay = await new DiskStore(file, path.join(home, '.pen-editor', 'history')).list();
  ok('closing the tab keeps the last state; all of it is in the home folder, not the project', stay.at(-1).reason === 'auto' && fs.readdirSync(tmp).filter(f => /history|\.gz|index/.test(f)).join() === 'history,history.mjs', stay.map(v => v.name ?? v.reason));
  for (const s of ctx.subscriptions) s.dispose?.();
  extension.deactivate();
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0); // the sessions above still have their 10 minute timers
