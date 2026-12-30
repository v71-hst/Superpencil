// The editor inside the Superpencil app (src/app/hostApi.ts, state.ts, src/editor/host.ts), in a simulated page (jsdom:
// neither a browser nor the app is started). This script plays Rust: it takes `host_connect` and `host_message` and
// answers through the channel. At the end the same page with VS Code's API, which must not notice any of it.
// Usage: node apphost-dom.mjs
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { checker, load } from './bundle.mjs';
const { ok, same, done } = checker();
const VSCODE = process.argv[2] === 'vscode';

const w = new JSDOM('<!doctype html><html class="dark"><body><div id="root"></div><input id="field"></body></html>', { url: 'http://localhost/', pretendToBeVisual: true }).window;
const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
for (const k of ['window', 'document', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'MessageEvent', 'CustomEvent', 'DOMRect', 'getComputedStyle', 'location', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser', 'HTMLIFrameElement', 'SVGElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'AbortController']) if (k === 'window' || w[k]) set(k, k === 'window' ? w : w[k]);
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) set(k, w[k].bind(w));
let lightSystem = false;
const watching = [];
const mm = () => ({ get matches() { return lightSystem; }, addEventListener: (_, f) => watching.push(f), removeEventListener() {} });
set('matchMedia', mm), (w.matchMedia = mm);
set('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }), (w.ResizeObserver = globalThis.ResizeObserver);
set('innerWidth', 1400), set('innerHeight', 900), set('devicePixelRatio', 1);
set('CSS', { escape: String });
set('IS_REACT_ACT_ENVIRONMENT', true);
set('navigator', { userAgent: 'node', clipboard: {} });
set('fetch', async url => { fetched.push(String(url)); throw new Error('no server'); });
const fetched = [];
const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 3000) => { for (const end = Date.now() + ms; !f() && Date.now() < end; ) await wait(10); return f(); };

// ---- Rust, played here
const callbacks = new Map();
let nextId = 1, index = 0, channel = null, running = 0, mostAtOnce = 0, refuse = null, hold = null;
const calls = [], got = [];
const app = { version: '3.0.0', platform: 'windows', memoryGb: 64, recents: [{ path: 'C:\\d\\kit\\old.spen', name: 'old.spen', dir: 'C:\\d\\kit', t: 1, exists: true }, { path: 'C:\\gone.spen', name: 'gone.spen', dir: 'C:\\', t: 1, exists: false }, { path: 'C:\\d\\a.spen', name: 'a.spen', dir: 'C:\\d', t: 2, exists: true }], settings: { theme: 'light', onboarded: true }, chats: { node: true, claudeCode: 'available', claudeDesktop: 'missing', codex: 'missing' } };
const answers = {
  appState: () => app,
  setSetting: m => ((app.settings = { ...app.settings, [m.key]: m.value }), true),
  openDesign: m => (m.path === 'C:\\bad.spen' ? { error: 'The file is not there any more.' } : m.path ? { ok: true } : { cancelled: true }),
  newDesign: () => ({ ok: true }),
  forgetRecent: () => true,
  recentPicture: () => null,
  connect: () => ({ ok: true, message: 'Claude Code is connected.' }),
  copyAssets: () => ({ map: { './images/a.png': './images/a-2.png' }, copied: 1 }),
  writeFile: () => true,
};
const say = m => callbacks.get(channel)({ index: index++, message: structuredClone(m) });
w.__TAURI_INTERNALS__ = {
  transformCallback(cb) { callbacks.set(nextId, cb); return nextId++; },
  unregisterCallback(id) { callbacks.delete(id); },
  async invoke(cmd, args) {
    calls.push(cmd);
    if (cmd === 'host_connect') { channel = args.channel.id; return; }
    mostAtOnce = Math.max(mostAtOnce, ++running);
    await (hold ?? wait(1));
    running--;
    const m = JSON.parse(JSON.stringify(args.m));
    if (refuse === m.type) throw 'Rust said no';
    got.push(m);
    if (m.id !== undefined && m.type in answers) setTimeout(() => say({ type: 'response', id: m.id, result: answers[m.type](m) }), 1);
  },
};
const types = () => got.filter(m => m.type !== 'log').map(m => m.type);
const last = t => got.filter(m => m.type === t).pop();

const posted = [];
if (VSCODE) {
  w.acquireVsCodeApi = () => ({ postMessage: m => posted.push(m), getState() {}, setState() {} });
  set('acquireVsCodeApi', w.acquireVsCodeApi);
}

const m = await load('App.tsx', 'editor/host.ts', 'editor/store.ts', 'editor/keys.ts', 'editor/fileio.ts', 'editor/libraries.ts', 'app/state.ts', 'app/hostApi.ts', "export { TopBar } from './ui/Chrome.tsx';", "export { Modals } from './ui/Modals.tsx';", "export { createRoot } from 'react-dom/client';", "export { act } from 'react-dom/test-utils';", "export { createElement, Fragment } from 'react';");
const s = () => m.useStore.getState();
const { act, createElement: h } = m;
const $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)];
const press = async (key, o = {}, el = document.body) => { const e = new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o }); await act(async () => { el.dispatchEvent(e); await wait(); }); return e; };
const click = async el => act(async () => { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await wait(); });
const item = label => $$('.menu-item').find(x => x.querySelector('span:not(.kbd):not(.check):not(.mi-icon)')?.textContent === label);
const design = (fill = '#ff0000') => ({ version: '2.25', children: [{ type: 'rectangle', id: 'r', x: 0, y: 0, width: 50, height: 40, fill }, { type: 'rectangle', id: 'p', x: 90, y: 0, width: 50, height: 40, fill: { type: 'image', url: './images/a.png' } }] });
const text = doc => JSON.stringify(doc, null, 2);
const paint = fill => s().edit(d => { d.children[0].fill = fill; });
const fill = () => s().doc.children[0].fill;
const errors = [];
console.error = (...a) => void errors.push(a.map(String).join(' ').slice(0, 300));

if (VSCODE) {
  ok('VS Code: it is VS Code, not the app', m.inVsCode && !m.inApp && m.hosted && m.appApi === null);
  m.installShortcuts();
  m.installVsCodeBridge();
  const tell = data => w.dispatchEvent(new w.MessageEvent('message', { data, source: w }));
  tell({ type: 'load', text: text(design()), fileName: 'v.spen', baseUri: 'https://x/', theme: 'light', memoryGb: 64 });
  ok('VS Code: a design opens, in the theme it says', s().file?.name === 'v.spen' && s().uiTheme === 'light');
  paint('#00ff00');
  const e = await press('z', { ctrlKey: true });
  ok('VS Code: Ctrl+Z is left to it, with the last edit sent', fill() === '#00ff00' && !e.defaultPrevented && posted.some(x => x.type === 'edit'));
  for (const k of ['o', 'n', ',', 'F5']) ok(`VS Code: ${k} is left alone`, !(await press(k, { ctrlKey: k !== 'F5' })).defaultPrevented);
  await m.saveDoc();
  paint('#0000ff');
  tell({ type: 'saved' });
  ok('VS Code: saved as before', posted.some(x => x.type === 'save') && !m.isDirty(s()));
  tell({ type: 'start', state: app });
  tell({ type: 'moved', fileName: 'other.spen', baseUri: 'https://y/' });
  ok('VS Code: the app\'s messages mean nothing', !!s().doc && s().file.name === 'v.spen' && m.vscodeBaseUri() === 'https://x/');
  const root = m.createRoot($('#root'));
  await act(async () => root.render(h(m.TopBar)));
  ok('VS Code: the file name is only a name', $('span.tb-file')?.textContent === 'v.spen' && !$('button.tb-file'));
  ok('VS Code: nothing went to Tauri', !calls.length && !posted.some(x => ['appState', 'flushed'].includes(x.type)), calls);
  done();
}

// ---- starting
ok('it is the app, not VS Code', m.inApp && !m.inVsCode && m.hosted);
ok('no dev server is looked for', (await m.serverAvailable) === false && !fetched.length, fetched);
const root = m.createRoot($('#root'));
await act(async () => root.render(h(m.App)));
await until(() => types().includes('ready'));
ok('it connects once, then says ready', calls[0] === 'host_connect' && calls.filter(c => c === 'host_connect').length === 1 && types()[0] === 'ready', calls);
ok('nothing is shown before Rust answers', !$('.home') && !m.useAppState.getState().start && !document.body.textContent.includes('Loading'));
await act(async () => { say({ type: 'start', state: app }); await wait(300); });
ok('start: no design, the state is known', !s().doc && m.useAppState.getState().start && m.useAppState.getState().state?.version === '3.0.0');
ok('start: something is shown', $('#root').textContent.trim().length > 0, errors);
ok('the theme is the user\'s choice', s().uiTheme === 'light' && document.documentElement.className === 'light');
ok('Ctrl+O and Ctrl+N work on the start page', (await press('o', { ctrlKey: true })).defaultPrevented && (await press('n', { ctrlKey: true })).defaultPrevented && (await until(() => m.useAppState.getState().projectDialog)) && !types().includes('newDesign') && !('path' in last('openDesign')));
m.useAppState.setState({ projectDialog: null });
ok('a closed dialog is no error', (await m.openDesign()) === false && (await m.openDesign('C:\\x.spen')) === true);
ok('an error is the sentence', (await m.openDesign('C:\\bad.spen').catch(e => e.message)) === 'The file is not there any more.');
const drop = async files => act(async () => { const e = new w.Event('drop', { bubbles: true, cancelable: true }); e.dataTransfer = { files, types: ['Files'], items: [] }; $('#root > div').dispatchEvent(e); await wait(30); return e; });
await drop([{ name: 'dropped.pen', type: '', text: async () => text(design('#123456')) }]);
await until(() => last('newDesign')?.name);
ok('a dropped design is opened as a new one', last('newDesign').name === 'dropped' && JSON.parse(last('newDesign').text).children[0].fill === '#123456' && !s().doc);
const asked = types().filter(t => t === 'newDesign').length;
await drop([{ name: 'broken.pen', type: '', text: async () => '{}' }]);
ok('a file that is no design says so first', types().filter(t => t === 'newDesign').length === asked && /Not a/.test(s().toast?.text), s().toast);
await act(async () => root.unmount());

// ---- a design. The top bar alone: the canvas needs a real browser.
const bar = document.body.appendChild(document.createElement('div'));
const root2 = m.createRoot(bar);
await act(async () => root2.render(h(m.Fragment, null, h(m.TopBar), h(m.Modals))));
m.installShortcuts();
const open = async (o = {}) => act(async () => { say({ type: 'load', text: text(design()), fileName: 'a.spen', baseUri: 'http://design.localhost/one/', path: 'C:\\d\\a.spen', theme: 'dark', memoryGb: 64, ...o }); await wait(20); });
await open();
ok('load in a window that showed the start page', s().file?.name === 'a.spen' && s().file.path === null && !m.useAppState.getState().start);
ok('its theme does not replace the choice', s().uiTheme === 'light');
ok('the path is in the tooltip', $('button.tb-file')?.title === 'C:\\d\\a.spen');
ok('files beside it', m.makeUrlResolver(null)('./images/a.png') === 'http://design.localhost/one/images/a.png');
ok('no dot yet', !$('.tb-file .dot'));

const before = got.length;
await act(async () => paint('#00ff00'));
ok('the dot shows unsaved changes', !!$('.tb-file .dot'));
await act(async () => { await until(() => got.slice(before).some(x => x.type === 'edit')); });
ok('an edit reaches Rust', JSON.parse(last('edit').text).children[0].fill === '#00ff00');
ok('Ctrl+Z is the editor\'s own', (await press('z', { ctrlKey: true })).defaultPrevented && fill() === '#ff0000');
await press('Z', { ctrlKey: true, shiftKey: true });
ok('and so is redo', fill() === '#00ff00');

// ---- order
const from = got.length;
hold = wait(30);
await act(async () => { paint('#000001'); await press('s', { ctrlKey: true }); paint('#000002'); m.flushEdits(); m.post({ type: 'save' }); });
hold = null;
await until(() => got.slice(from).filter(x => x.type === 'save').length === 2);
const seq = got.slice(from).filter(x => ['edit', 'save'].includes(x.type)).map(x => (x.type === 'edit' ? JSON.parse(x.text).children[0].fill : 'save'));
ok('edits and saves arrive in order', same(seq, ['#000001', 'save', '#000002', 'save']), seq);
ok('one message at a time', mostAtOnce === 1, mostAtOnce);
await act(async () => { say({ type: 'saved' }); await wait(); });
ok('saved', !m.isDirty(s()) && !$('.tb-file .dot'));
await act(async () => { await press('s', { ctrlKey: true }); paint('#000003'); say({ type: 'saved' }); await wait(); });
ok('an edit made while it was being saved is still unsaved', m.isDirty(s()) && s().savedDoc.children[0].fill === '#000002');

refuse = 'edit';
await act(async () => { paint('#000004'); m.flushEdits(); await wait(20); });
refuse = null;
ok('a message that failed does not stop the next', (await m.request('writeFile', { relPath: 'x', dataUrl: 'data:,' })) === true);
refuse = 'writeFile';
ok('and what it carried is sent again', await (async () => { const n = got.length; m.flushEdits(); await until(() => got.length > n); return JSON.parse(last('edit').text).children[0].fill === '#000004'; })());
ok('nor leave anyone waiting', (await m.request('writeFile', {})) === null);
refuse = 'connect';
ok('the reason is passed on', (await m.connectChat('codex').catch(e => e.message)) === 'Rust said no');
refuse = null;
ok('connecting a chat', (await m.connectChat('claude-code')) === 'Claude Code is connected.');

// ---- closing, notices
await act(async () => { paint('#000005'); say({ type: 'flush', id: 7 }); await until(() => types().includes('flushed')); });
ok('flush: the last edit, then the answer', same(types().slice(-2), ['edit', 'flushed']) && last('flushed').id === 7 && JSON.parse(last('edit').text).children[0].fill === '#000005', types().slice(-4));
await act(async () => { say({ type: 'notice', text: 'The file could not be saved.' }); await wait(); });
ok('a notice is a toast', s().toast?.text === 'The file could not be saved.');
w.dispatchEvent(new w.MessageEvent('message', { data: { type: 'start' }, source: w }));
ok('a page inside this one cannot speak for Rust', !!s().doc);

// ---- changed on disk
await act(async () => { s().select(['r']); s().set({ view: { x: 5, y: 6, zoom: 2 } }); say({ type: 'update', text: text(design('#abcdef')) }); await wait(20); });
ok('changed on disk: shown, view and selection kept', fill() === '#abcdef' && same(s().view, { x: 5, y: 6, zoom: 2 }) && same(s().selection, ['r']) && !m.isDirty(s()));
hold = wait(40);
await act(async () => { paint('#111111'); m.flushEdits(); say({ type: 'update', text: text(design('#abcdef')) }); });
hold = null;
await wait(60);
ok('an edit that crossed it on the way does not win in Rust alone', JSON.parse(last('edit').text).children[0].fill === '#abcdef' && fill() === '#abcdef');
await press('z', { ctrlKey: true });
await press('z', { ctrlKey: true });
await press('z', { ctrlKey: true });
ok('undo goes back to what was here', fill() === '#000005' && m.isDirty(s()));
await press('z', { ctrlKey: true });
ok('and on from there', fill() === '#000004', fill());

// ---- Save as
await act(async () => { await press('S', { ctrlKey: true, shiftKey: true }); await until(() => types().includes('saveAs')); });
const steps = s().past.length;
await act(async () => { say({ type: 'moved', fileName: 'b.spen', baseUri: 'http://design.localhost/two/', path: 'C:\\e\\b.spen' }); await until(() => s().doc.children[1].fill.url === './images/a-2.png'); });
ok('moved: another file, the same design', s().file.name === 'b.spen' && s().file.path === null && $('button.tb-file').title === 'C:\\e\\b.spen' && same(s().selection, ['r']) && s().view.zoom === 2 && fill() === '#000004');
ok('its pictures come along from the old folder', last('copyAssets').sourceDir === 'C:\\d\\' && same(last('copyAssets').paths, ['./images/a.png']) && m.makeUrlResolver(null)('./images/a-2.png') === 'http://design.localhost/two/images/a-2.png', last('copyAssets'));
ok('and undo still has its steps', s().past.length === steps + 1);

// ---- the file menu
await click($('button.tb-file'));
const labels = $$('.menu-item').map(x => x.querySelector('span').textContent);
ok('the file menu', same(labels, ['Home', 'New design…', 'Open…', 'Open recent', 'Save', 'Save as…', 'Save a copy as .pen (pen.dev)…', 'Save a copy as .spen (Superpencil)…', 'Show in Explorer', 'Version history', 'Settings']), labels);
await click(item('Home'));
await until(() => last('goHome'));
ok('Home: to the start page', !!last('goHome') && JSON.parse(localStorage.getItem('pen.showProject')).project === '');
{
  const n = got.length;
  await click($('.topbar .tb-pill button[aria-label=Home]'));
  await until(() => got.slice(n).some(x => x.type === 'goHome'));
  ok('and its button, first in the top row', $$('.topbar button')[0].getAttribute('aria-label') === 'Home' && got.slice(n).some(x => x.type === 'goHome'));
}
await click($('button.tb-file'));
await click(item('Open recent'));
ok('recent designs that are still there', !!item('old.spen') && !!item('a.spen') && !item('gone.spen'));
await click(item('old.spen'));
await until(() => last('openDesign')?.path === app.recents[0].path);
ok('one of them opens', last('openDesign').path === app.recents[0].path);
for (const [label, type, check] of [['Save a copy as .pen (pen.dev)…', 'saveCopy', x => x.ext === '.pen'], ['Show in Explorer', 'revealDesign', () => true]]) {
  await click($('button.tb-file'));
  const n = got.length;
  await click(item(label));
  await until(() => got.slice(n).some(x => x.type === type));
  ok(label, check(got.slice(n).find(x => x.type === type) ?? {}));
}
await click($('button.tb-file'));
await click(item('Settings'));
ok('Settings', m.useAppState.getState().settingsOpen);
const layers = s().doc.children.length;
await press('Delete');
ok('keys do not reach the canvas behind them', s().doc.children.length === layers && s().selection.length === 1);
await press(',', { ctrlKey: true });
ok('Ctrl+, closes them again', !m.useAppState.getState().settingsOpen);

// ---- the theme
await act(async () => { await m.setSetting('theme', 'dark'); });
ok('a new theme, at once and kept', s().uiTheme === 'dark' && app.settings.theme === 'dark' && localStorage.getItem('pen.uiTheme') === 'dark');
await act(async () => { lightSystem = true; await m.setSetting('theme', 'system'); });
ok('the system\'s theme', s().uiTheme === 'light');
await act(async () => { lightSystem = false; watching.forEach(f => f()); });
ok('follows when that changes', s().uiTheme === 'dark');
await act(async () => { const p = m.refreshAppState(); const q = m.setSetting('onboarded', false); await p; await q; });
ok('an answer on its way does not undo a setting', m.useAppState.getState().state.settings.onboarded === false);
await act(async () => { s().set({ modal: 'settings' }); await wait(); });
const select = $('.modal select');
await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(select, 'light'); select.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(20); });
ok('the theme in the editor\'s settings is the same one', s().uiTheme === 'light' && app.settings.theme === 'light');
await act(async () => s().set({ modal: null }));

// ---- the browser keeps out
const f5 = await press('F5'), print = await press('p', { ctrlKey: true }, $('#field'));
ok('F5 and Ctrl+P do nothing of the browser\'s', f5.defaultPrevented && print.defaultPrevented);
const menu = el => { const e = new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
ok('no browser menu, except in a field', menu(bar) && !menu($('#field')));

// ---- a file that is no design, and back to the start page
await open({ text: '{ broken' });
ok('text that is no design says so', !!s().loadError);
await open({ dirty: true });
ok('a design with changes Rust still has to save', m.isDirty(s()) && !s().loadError);
await act(async () => { paint('#000009'); say({ type: 'start', state: app }); await wait(300); });
ok('start again: closed, and nothing is sent any more', !s().doc && !s().file && m.useAppState.getState().start && !got.some(x => x.type === 'edit' && x.text.includes('#000009')));
ok('nothing but the refused messages was reported', errors.every(e => /Rust said no|ReactDOMTestUtils|not wrapped|getContext/.test(e)), errors);

const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'vscode'], { encoding: 'utf8' });
process.stdout.write(child.stdout), process.stdout.write(child.stderr);
ok('VS Code: all of it', child.status === 0);
done();
