// Texture fills in the design panel's paint popover used by hand, in a simulated page (jsdom: no browser is started).
// Usage: node texturepanel-dom.mjs [folder to write the popover's HTML to]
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
const write = name => { if (process.argv[2]) fs.writeFileSync(`${process.argv[2]}/${name}.html`, document.querySelector('.paint-pop').outerHTML); };
const slide = async (label, v) => { const el = document.querySelector(`.tex-slide input[aria-label="${label}"]`); await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(el, String(v)); el.dispatchEvent(new w.Event('input', { bubbles: true })); }); };
const labels = () => $$('.paint-pop .tex-slide > span').map(x => x.textContent);
const thumb = name => document.querySelector(`.tex-thumb[aria-label="${name}"]`);
const settle = async () => { for (let i = 0; i < 40; i++) await act(async () => { await new Promise(r => setTimeout(r, 5)); }); };

s().openDoc({ version: '2.25', children: [
  { type: 'frame', id: 'box', name: 'Box', layout: 'none', x: 0, y: 0, width: 200, height: 100, fill: '#335577', stroke: '#ffffff', strokeWidth: 2, children: [] },
] }, { name: 't.spen', path: null });
await act(async () => m.useStore.setState({ selection: ['box'] }));
const root = m.createRoot(document.querySelector('#root'));
await act(async () => root.render(m.createElement(m.RightPanel)));

await click($$('.paint-row .swatch-btn')[0]);
const kinds = () => document.querySelector('.paint-pop .popover-head select');
ok('the paint popover offers Texture', [...kinds().options].some(o => o.value === 'texture'), [...kinds().options].map(o => o.value));
await pick(kinds(), 'texture');
ok('it goes over the colour, which stays', JSON.stringify(node('box').fill) === JSON.stringify(['#335577', { type: 'texture', kind: 'paper' }]), node('box').fill);
ok('and is what the popover shows now', kinds().value === 'texture' && thumb('Paper').classList.contains('on') && $$('.tex-thumb').length === 21);
await settle();
ok('every texture has its picture', $$('.tex-thumb').every(t => /^url\("?data:image\/png/.test(t.style.backgroundImage)), $$('.tex-thumb').map(t => t.style.backgroundImage.length));
write('paper');
ok('only the settings it has', labels().join() === 'Strength,Size', labels());
await slide('Strength', 0.4);
await slide('Size', 2);
ok('its sliders change it', node('box').fill[1].amount === 0.4 && node('box').fill[1].scale === 2, node('box').fill[1]);
await click(document.querySelector('.tex-name button'));
ok('another one like it', node('box').fill[1].seed >= 1 && node('box').fill[1].scale === 2);
await click(thumb('Lines'));
ok('another kind: what still means something stays', node('box').fill[1].kind === 'lines' && node('box').fill[1].scale === 2 && node('box').fill[1].angle === 45 && !('amount' in node('box').fill[1]), node('box').fill[1]);
ok('with its own settings', labels().join() === 'Strength,Size,Line width' && $$('.tex-colors .sub-label').map(x => x.textContent).join() === 'Color', [labels(), $$('.tex-colors .sub-label').map(x => x.textContent)]);
await click(thumb('Glow'));
ok('a glow has a place', labels().join() === 'Strength,Reach,Across,Down');
await slide('Down', 0.1);
ok('which can be moved', JSON.stringify(node('box').fill[1].center) === '{"x":0.5,"y":0.1}', node('box').fill[1]);
await click(thumb('Vignette'));
ok('a vignette has one dark colour', $$('.tex-colors .paint-label').map(x => x.textContent).join() === '000000');
await click(thumb('Wood'));
const upright = $$('.tex-slide input[type=checkbox]')[0];
await act(async () => upright.click());
ok('wood can stand upright', node('box').fill[1].angle === 90);
write('wood');
ok('the row says what it is and how strong', $$('.paint-row')[0].textContent.startsWith('Wood') && $$('.paint-row .paint-opacity input')[0].value === '35', $$('.paint-row')[0].textContent);
await pick(kinds(), 'color');
ok('back to a colour', typeof node('box').fill[1] === 'string', node('box').fill);
await pick(kinds(), 'texture');
ok('a paint that lies over another is swapped, not doubled', node('box').fill.length === 2 && node('box').fill[1].kind === 'paper', node('box').fill);

// ---------- the library ----------
const shelf = () => document.querySelector('.tex-find select'), find = document.querySelector('.tex-find input');
const look = async v => { await act(async () => { Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(find, v); find.dispatchEvent(new w.Event('input', { bubbles: true })); }); };
ok('the library is behind a list of shelves', [...shelf().options].map(o => o.value).join() === 'Basics,Patterns,Halftones,Gradients,Color Meshes,Special FX' && find.placeholder === 'Search 730 textures', find.placeholder);
await pick(shelf(), 'Special FX');
ok('a shelf shows all it has, from one sheet of pictures', $$('.tex-thumb').length === 109 && new Set($$('.tex-thumb').map(t => t.style.backgroundImage)).size === 1 && /SpecialFX\.webp/.test($$('.tex-thumb')[0].style.backgroundImage) && new Set($$('.tex-thumb').map(t => t.style.backgroundPosition)).size === 109 && fs.existsSync(/url\("?([^")]+)/.exec($$('.tex-thumb')[0].style.backgroundImage)[1]), $$('.tex-thumb')[0]?.getAttribute('style'));
await slide('Strength', 0.9);
await click(thumb('Sunburst20') ?? thumb('Sunburst 20') ?? $$('.tex-thumb')[1]);
ok('picked: a texture like any other, over the colour', node('box').fill.length === 2 && node('box').fill[1].type === 'texture' && node('box').fill[1].kind === 'Sunburst20' && !('amount' in node('box').fill[1]), node('box').fill);
ok('with the settings it has', labels().join() === 'Strength,Size,Placed,Across,Down' && $$('.tex-colors .sub-label').map(x => x.textContent).join() === 'Color', labels());
ok('the row names it and shows it', /^Sunburst ?20/.test($$('.paint-row')[0].textContent) && /SpecialFX/.test($$('.paint-row .swatch-btn i')[0].getAttribute('style')), [$$('.paint-row')[0].textContent, $$('.paint-row .swatch-btn i')[0].getAttribute('style')]);
write('library');
await click(document.querySelector('.tex-name button[title="Turn it a quarter"]'));
ok('it turns', node('box').fill[1].angle === 90);
await pick($$('.tex-slide select')[0], 'contain');
ok('and sits in the layer as told', node('box').fill[1].fit === 'contain');
await slide('Size', 2);
await look('swords');
ok('the search looks on every shelf', $$('.tex-thumb')[0].title === 'Icon Swords' && $$('.tex-thumb').some(t => t.title === 'Slash Arc') && !shelf(), $$('.tex-thumb').map(t => t.title));
await click($$('.tex-thumb')[0]);
ok('from as large as the layer to a pattern: its size starts afresh', node('box').fill[1].kind === 'IconSwords' && !('scale' in node('box').fill[1]) && !('fit' in node('box').fill[1]) && !('angle' in node('box').fill[1]), node('box').fill[1]);
await look('paper');
ok('and among the built-in ones', $$('.tex-thumb')[0].title === 'Paper');
await look('zzzz');
ok('or says there is none', document.querySelector('.tex-none').textContent.includes('zzzz'));
await look('');
await pick(shelf(), 'Color Meshes');
await click($$('.tex-thumb')[0]);
ok('a colour mesh has no colour to set', !$$('.tex-colors .sub-label').length && labels().join() === 'Strength,Size,Placed', labels());

// ---------- gradient presets ----------
await pick(kinds(), 'linear');
ok('presets are closed at first', !$$('.paint-pop .tex-thumb').length);
await click($$('.grad-presets-head button')[0]);
ok('opened: a group of them', $$('.paint-pop .tex-thumb').length === 12 && $$('.paint-pop .tex-thumb').every(t => /^linear-gradient\(-\d+deg/.test(t.style.background)) && /^linear-gradient\(-180deg/.test(thumb('Legendary').style.background), $$('.paint-pop .tex-thumb').map(t => t.style.background).slice(0, 2));
write('presets');
await click(thumb('Legendary'));
ok('one click: an ordinary gradient', JSON.stringify(node('box').fill[1]) === JSON.stringify({ ...node('box').fill[1], type: 'gradient', gradientType: 'linear', rotation: 180, colors: [{ color: '#FFE27A', position: 0 }, { color: '#FF8A00', position: 1 }] }) && node('box').fill.length === 2, node('box').fill);
await pick(kinds(), 'radial');
await click(thumb('Epic'));
ok('a round one stays round', node('box').fill[1].gradientType === 'radial' && node('box').fill[1].colors[0].color === '#D79BFF', node('box').fill[1]);
ok('nothing went wrong on the way', !errors.length, errors);
process.exit(bad ? 1 : 0);
