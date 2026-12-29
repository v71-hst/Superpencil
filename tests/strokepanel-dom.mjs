// The stroke and outline controls of the design panel used by hand, in a simulated page (jsdom: no browser is started).
// Usage: node strokepanel-dom.mjs [folder to write the panel's HTML to]
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { load } from './bundle.mjs';
const dom = new JSDOM('<!doctype html><html class="dark"><body><div id="root"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const w = dom.window;
const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
for (const k of ['window', 'document', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'CustomEvent', 'DOMRect', 'getComputedStyle', 'location', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser', 'HTMLIFrameElement', 'SVGElement', 'HTMLInputElement', 'HTMLTextAreaElement']) if (k === 'window' || w[k]) set(k, k === 'window' ? w : w[k]);
set('navigator', { userAgent: 'node', clipboard: {} });
set('innerWidth', 1400), set('innerHeight', 900), set('devicePixelRatio', 1);
for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) set(k, w[k].bind(w));
const mm = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }); set('matchMedia', mm); w.matchMedia = mm;
set('ResizeObserver', class { observe() {} disconnect() {} }); w.ResizeObserver = globalThis.ResizeObserver;
set('CSS', { escape: String });
set('IS_REACT_ACT_ENVIRONMENT', true);
w.Element.prototype.setPointerCapture = () => {};
class PE extends w.MouseEvent { constructor(t, o) { super(t, o); this.pointerId = 1; } }
w.PointerEvent = PE; set('PointerEvent', PE);
const m = await load('ui/RightPanel.tsx', 'editor/store.ts', 'editor/tree.ts', 'model/doc.ts', "export { setSkiaGeometry } from './editor/measure.ts';", "export { createRoot } from 'react-dom/client';", "export { act } from 'react';", "export { createElement } from 'react';");
let bad = 0;
const ok = (n, c, i) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(i)?.slice(0, 500))); if (!c) bad++; };
const errors = []; const ce = console.error; console.error = (...a) => { errors.push(String(a[0]).slice(0, 300) + ' ' + String(a[1] ?? '').slice(0, 100)); };
const sizeOf = k => { const p = m.currentTree()?.byKey.get(k)?.props; return p ? { w: p.width ?? 100, h: p.height ?? 40 } : null; };
m.setSkiaGeometry({ drawn: () => true, rootOf: k => k, size: sizeOf, worldRect: k => ({ x: 0, y: 0, ...sizeOf(k) }), chainAt: () => null });
const s = () => m.useStore.getState();
const { act } = m;
const $$ = q => [...document.querySelectorAll(q)];
const click = async el => { await act(async () => { el.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); }); };
const pick = async (el, v) => { await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new w.Event('change', { bubbles: true })); }); };
const type = async (el, v) => {
  await act(async () => { el.focus(); await new Promise(r => setTimeout(r, 25)); });
  await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new w.Event('input', { bubbles: true })); });
  await act(async () => { el.blur(); });
};
const select = async (...keys) => { await act(async () => m.useStore.setState({ selection: keys })); };
const node = id => m.indexDoc(s().doc).byId.get(id);
const section = title => $$('.section').find(x => x.querySelector('.section-head')?.textContent.trim() === title);
const sel = (title, label) => { const row = [...section(title).querySelectorAll('.row2')].find(r => [...r.querySelectorAll('.sub-label')].some(l => l.textContent === label)); const i = [...row.querySelectorAll('.sub-label')].findIndex(l => l.textContent === label); return row.querySelectorAll('select')[i]; };
const lengths = title => [...sel(title, 'Style').closest('.row2').querySelectorAll('input')];
const write = name => { if (process.argv[2]) fs.writeFileSync(`${process.argv[2]}/${name}.html`, document.querySelector('.right-panel').outerHTML); };

s().openDoc({ version: '2.25', children: [
  { type: 'frame', id: 'box', name: 'Box', layout: 'none', x: 0, y: 0, width: 200, height: 100, fill: '#333333', stroke: '#ffffff', strokeWidth: 2, children: [] },
  { type: 'text', id: 't', name: 'Title', x: 0, y: 200, content: 'Title', fontSize: 40, fill: '#ffffff' },
  { type: 'text', id: 't2', name: 'Other', x: 0, y: 300, content: 'Other', fontSize: 40, fill: '#ffffff' },
] }, { name: 't.spen', path: null });
await act(async () => m.useStore.setState({ selection: ['box'] }));
const root = m.createRoot(document.querySelector('#root'));
await act(async () => root.render(m.createElement(m.RightPanel)));

ok('a box has a Stroke section with a style', !!section('Stroke') && sel('Stroke', 'Style').value === 'solid' && !lengths('Stroke').length);
await pick(sel('Stroke', 'Style'), 'dashed');
ok('dashed: lengths that fit the width', JSON.stringify(node('box').strokeDash) === '[6,4]' && lengths('Stroke').length === 2, node('box').strokeDash);
write('dashed');
await type(lengths('Stroke')[0], '12');
await type(lengths('Stroke')[1], '3');
ok('each length has a field', JSON.stringify(node('box').strokeDash) === '[12,3]', node('box').strokeDash);
await type(lengths('Stroke')[1], '0');
ok('a gap cannot be nothing', node('box').strokeDash[1] === 0.5 && sel('Stroke', 'Style').value === 'dashed', node('box').strokeDash);
await type(lengths('Stroke')[0], '8, 3, 2, 3');
ok('a longer pattern can be typed in', JSON.stringify(node('box').strokeDash) === '[8,3,2,3]' && lengths('Stroke').length === 1 && lengths('Stroke')[0].value === '8, 3, 2, 3', [node('box').strokeDash, lengths('Stroke').map(i => i.value)]);
await type(lengths('Stroke')[0], 'nonsense');
ok('and nonsense changes nothing', JSON.stringify(node('box').strokeDash) === '[8,3,2,3]' && lengths('Stroke')[0].value === '8, 3, 2, 3');
await pick(sel('Stroke', 'Style'), 'dotted');
ok('dotted: round dots a width apart', JSON.stringify(node('box').strokeDash) === '[0,4]' && node('box').strokeLinecap === 'round' && lengths('Stroke').length === 1);
await pick(sel('Stroke', 'Style'), 'solid');
ok('solid again: nothing is left of it in the file', !('strokeDash' in node('box')) && !('strokeLinecap' in node('box')), node('box'));
await act(async () => s().undo());
ok('and back', JSON.stringify(node('box').strokeDash) === '[0,4]' && node('box').strokeLinecap === 'round');

await select('t');
ok('a text has an Outline section, empty', !!section('Outline') && !section('Stroke') && !section('Outline').querySelector('select'));
await click(section('Outline').querySelector('.section-head button'));
ok('+ gives it an outline around the letters', node('t').stroke === '#000000' && node('t').strokeWidth === 2 && sel('Outline', 'Position').value === 'outer' && sel('Outline', 'Join').value === 'round', node('t'));
write('outline');
await pick(sel('Outline', 'Join'), 'miter');
ok('sharp corners are written down', node('t').strokeLinejoin === 'miter');
await pick(sel('Outline', 'Join'), 'round');
ok('the usual ones are not', !('strokeLinejoin' in node('t')));
await pick(sel('Outline', 'Position'), 'center');
ok('its position can be changed', node('t').strokeAlignment === 'center');

await select('box', 't2');
ok('with boxes the section is about the boxes', !!section('Stroke') && !section('Outline'));
await pick(sel('Stroke', 'Style'), 'dashed');
ok('and leaves the text alone', !('strokeDash' in node('t2')) && node('box').strokeDash.length === 2);
ok('nothing went wrong on the way', !errors.length, errors);
process.exit(bad ? 1 : 0);
