// Pasting and dropping pictures (src/editor/pictures.ts, ops.ts paste, extension/clipboardPictures.ts), in a simulated
// page (jsdom: no browser is started). On Windows also the script that reads copied files and pictures, run on data of
// its own: the real clipboard is neither read nor changed.
// Usage: node pictures-dom.mjs
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { checker, load } from './bundle.mjs';
const { ok, done } = checker();

const w = new JSDOM('<!doctype html><html><body><div id="canvas"></div><input id="field"></body></html>', { url: 'http://localhost/', pretendToBeVisual: true }).window;
const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
for (const k of ['window', 'document', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent', 'DOMRect', 'getComputedStyle', 'location', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser', 'SVGElement', 'HTMLInputElement']) set(k, k === 'window' ? w : w[k]);
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) set(k, w[k].bind(w));
set('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); w.matchMedia = globalThis.matchMedia;
set('innerWidth', 1400), set('innerHeight', 900), set('devicePixelRatio', 1);
set('CSS', { escape: String });
set('FileReader', w.FileReader);
// Node's own blobs cannot be read by jsdom's reader.
class Reader { readAsDataURL(b) { b.arrayBuffer().then(a => { this.result = `data:${b.type};base64,${Buffer.from(a).toString('base64')}`; this.onload(); }); } }
set('FileReader', Reader);
/** A "picture" is its size as text: createImageBitmap reads it back. */
const pic = (size, type = 'image/png') => new Blob([size], { type });
const file = (size, name, type = 'image/png') => new File([size], name, { type });
set('createImageBitmap', async b => { const m = /^(\d+)x(\d+)/.exec(await b.text()); if (!m) throw new Error('not a picture'); return { width: +m[1], height: +m[2], close() {} }; });

/** The clipboard the page sees, and what the extension answers. */
let clip = { text: '', items: [] };
let outside = { files: [] };
const asked = [];
const files = new Map();
set('navigator', { userAgent: 'node', clipboard: { read: async () => { if (clip.refuse) throw new Error('refused'); return clip.items; }, readText: async () => clip.text } });
const answer = m => {
  if (m.type === 'clipboardRead') return { text: clip.text, sameFile: true };
  if (m.type === 'clipboardPictures') return outside;
  if (m.type === 'writeFile') return files.set(m.relPath, m.dataUrl) && true;
  return null;
};
w.acquireVsCodeApi = () => ({ postMessage(m) { if (m.id === undefined || m.type === 'log') return; asked.push(m.type); setTimeout(() => w.dispatchEvent(Object.assign(new w.Event('message'), { data: { type: 'response', id: m.id, result: answer(m) } })), 1); }, getState() {}, setState() {} });
set('acquireVsCodeApi', w.acquireVsCodeApi);
const item = (type, blob) => ({ types: [type], getType: async () => blob });

const m = await load('editor/ops.ts', 'editor/pictures.ts', 'editor/store.ts', 'editor/tree.ts', 'editor/host.ts', "export { setSkiaGeometry } from './editor/measure.ts';", "export { indexDoc } from './model/doc.ts';");
ok('the page takes itself for VS Code', m.inVsCode === true);
m.installVsCodeBridge?.();
m.watchPasteEvents();
const at = { screen: { x: 0, y: 0, w: 800, h: 600 }, col: { x: 1000, y: 0, w: 300, h: 600 }, inner: { x: 100, y: 100, w: 50, h: 40 } };
m.setSkiaGeometry({ drawn: () => true, rootOf: k => k, size: k => at[k] && { w: at[k].w, h: at[k].h }, worldRect: k => at[k] ?? null, chainAt: () => null });
const s = () => m.useStore.getState();
const doc = () => ({ version: '2.25', children: [
  { type: 'frame', id: 'screen', name: 'Screen', layout: 'none', x: 0, y: 0, width: 800, height: 600, children: [{ type: 'rectangle', id: 'inner', x: 100, y: 100, width: 50, height: 40, cornerRadius: 6, fill: '#ff0000' }] },
  { type: 'frame', id: 'col', name: 'Column', layout: 'vertical', x: 1000, y: 0, width: 300, height: 600, children: [] },
] });
const fresh = (...selection) => { s().openDoc(doc(), { name: 't.spen', path: null }); m.useStore.setState({ selection, toast: null }); asked.length = 0; files.clear(); outside = { files: [] }; clip = { text: '', items: [] }; };
const node = id => m.indexDoc(s().doc).byId.get(id);
const added = () => s().selection.map(node);
const said = () => JSON.stringify(s().toast ?? '');

fresh();
clip.items = [item('image/png', pic('320x200'))];
await m.paste();
let [n] = added();
ok('a copied picture is pasted at its own size', n?.type === 'rectangle' && n.width === 320 && n.height === 200 && n.fill.type === 'image', added());
ok('it is saved next to the design', /^\.\/images\/pasted-\w+\.png$/.test(n?.fill.url) && files.has(n.fill.url.slice(2)), [n?.fill, [...files.keys()]]);
ok('the extension is not bothered', !asked.includes('clipboardPictures'), asked);
ok('and it says so', /320×200/.test(said()), said());
const url = n?.fill.url;
await m.paste();
ok('the same picture again is the same file', added()[0].fill.url === url && files.size === 1 && s().doc.children.length === 4);
s().undo();
ok('one paste is one undo', s().doc.children.length === 3);
await m.paste({ x: 40, y: 50 });
ok('Paste here: its corner at the click', added()[0].x === 40 && added()[0].y === 50, added());

fresh('screen');
clip.items = [item('image/png', pic('1600x600'))];
await m.paste();
[n] = node('screen').children.slice(-1);
ok('into the selected frame, made to fit, in the middle', n.width === 800 && n.height === 300 && n.x === 0 && n.y === 150, n);
fresh('inner');
clip.items = [item('image/png', pic('100x100'))];
await m.paste();
ok('next to the selected layer when that is not a frame', node('screen').children.length === 2 && node('screen').children[1].x === 350);
fresh('col');
clip.items = [item('image/png', pic('100x100'))];
await m.paste();
ok('a frame with a layout places it itself', node('col').children.length === 1 && !('x' in node('col').children[0]), node('col').children);
fresh('inner');
clip.items = [item('image/png', pic('100x100'))];
await m.paste(undefined, 'replace');
[n] = node('screen').children;
ok('Replace with clipboard: in its place, at its size', node('screen').children.length === 1 && n.x === 100 && n.width === 50 && n.height === 40 && n.cornerRadius === 6 && n.fill.type === 'image', n);

const pasteEvent = (list, target = w.document.body) => { const e = Object.assign(new w.Event('paste', { bubbles: true }), {}); Object.defineProperty(e, 'clipboardData', { value: { files: list } }); target.dispatchEvent(e); };
fresh();
let p = m.paste();
pasteEvent([file('64x64', 'coin icon.png'), file('32x32', 'gem.webp', 'image/webp'), file('zip', 'notes.zip', 'application/zip')]);
await p;
ok('picture files copied in Explorer: a layer each, with their names', added().length === 2 && added()[0].name === 'coin icon' && added()[1].name === 'gem' && /^\.\/images\/coin-icon-\w+\.png$/.test(added()[0].fill.url) && /\.webp$/.test(added()[1].fill.url), added());
ok('next to each other', added()[1].x === added()[0].x + 64 + 24, added().map(x => x.x));
fresh();
pasteEvent([file('10x10', 'a.png')], w.document.querySelector('#field'));
await m.paste();
ok('a paste into a text field is not for the canvas', !s().selection.length && /Nothing to paste/.test(said()), said());

fresh();
clip.refuse = true;
outside = { files: [{ name: 'fire.png', dataUrl: 'data:image/png;base64,' + Buffer.from('12x34').toString('base64') }] };
await m.paste();
ok('what the page is not given comes from the extension', added()[0]?.name === 'fire' && added()[0].width === 12 && added()[0].height === 34, added());
fresh();
outside = { error: 'try again' };
await m.paste();
ok('a clipboard that cannot be read is said', /try again/.test(said()), said());
fresh();
clip.text = 'just words';
await m.paste();
ok('text is said to be text, without looking further', /text/.test(said()) && !asked.includes('clipboardPictures'), [said(), asked]);
fresh();
clip.items = [item('image/png', new Blob(['broken'], { type: 'image/png' }))];
await m.paste();
ok('a broken picture adds nothing and says so', s().doc.children.length === 2 && /could not/i.test(said()), said());
fresh();
clip.text = JSON.stringify({ penNodes: [{ type: 'rectangle', id: 'x', width: 9, height: 9 }] });
clip.items = [item('image/png', pic('5x5'))];
await m.paste();
ok('copied layers come before a picture', added()[0].width === 9);

fresh();
await m.addPictureFiles([file('200x100', 'drop.png')], { at: { x: 400, y: 300 }, centred: true, parent: 'screen' });
ok('dropped on a frame: in it, its middle at the pointer', node('screen').children[1]?.x === 300 && node('screen').children[1].y === 250, node('screen').children);

// ---------- the extension's side ----------
const out = path.join(os.tmpdir(), `clip-${process.pid}.mjs`);
await build({ entryPoints: [path.join(import.meta.dirname, '..', 'extension', 'clipboardPictures.ts')], bundle: true, platform: 'node', format: 'esm', outfile: out });
const x = await import(pathToFileURL(out).href);
fs.rmSync(out);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clip-test-'));
fs.writeFileSync(path.join(dir, 'Bild ä.png'), 'png!');
fs.writeFileSync(path.join(dir, 'notes.txt'), 'no');
if (process.platform === 'win32') {
  const reply = text => async () => ({ ok: true, out: Buffer.from(text) });
  const got = await x.clipboardPictures(reply(`files\r\n${path.join(dir, 'Bild ä.png')}\r\n${path.join(dir, 'notes.txt')}\r\n${path.join(dir, 'gone.png')}\r\n`));
  ok('extension: copied files, only the pictures that exist', got.length === 1 && got[0].name === 'Bild ä.png' && got[0].dataUrl === 'data:image/png;base64,' + Buffer.from('png!').toString('base64'), got);
  ok('extension: nothing there', (await x.clipboardPictures(reply('none\r\n'))).length === 0);
  ok('extension: a refusal is an error', await x.clipboardPictures(async () => ({ ok: false, out: Buffer.alloc(0) })).then(() => false, () => true));
  const target = path.join(dir, 'out.png');
  const ps = data => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-STA', '-Command', x.windowsScript(target, data)], { encoding: 'utf8' }).trim().split(/\r?\n/);
  const data = body => `$(${body};,$o)`;
  ok('Windows script: files', ps(data(`$o=New-Object System.Windows.Forms.DataObject;$o.SetData('FileDrop',[string[]]@('C:\\a b\\ä.png','C:\\c.jpg'))`)).join('|') === 'files|C:\\a b\\ä.png|C:\\c.jpg');
  ok('Windows script: a copied picture', ps(data(`$o=New-Object System.Windows.Forms.DataObject;$o.SetData('Bitmap',(New-Object System.Drawing.Bitmap 7,5))`))[0] === 'image' && fs.readFileSync(target).readUInt32BE(16) === 7 && fs.readFileSync(target).readUInt32BE(20) === 5);
  ok('Windows script: a see-through PNG as it is', ps(data(`$o=New-Object System.Windows.Forms.DataObject;$o.SetData('PNG',(New-Object IO.MemoryStream (,[byte[]](1,2,3)))) `))[0] === 'image' && [...fs.readFileSync(target)].join() === '1,2,3');
  ok('Windows script: text only', ps(data(`$o=New-Object System.Windows.Forms.DataObject;$o.SetText('hi')`))[0] === 'none');
}
fs.rmSync(dir, { recursive: true, force: true });
done();
