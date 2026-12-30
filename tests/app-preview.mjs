// Pages and pictures of the app's own screens, to look at without starting the app: writes dist/app-preview/.
// loading.html (the finished picture, and it moves when opened), start-*.html, onboarding-1..4.html, settings.html, and
// film-1..8.png: the title sequence at eight moments. The pages are made for a window of 1200 x 760. No browser is used.
// Usage: node app-preview.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appState, openPage, recent } from './apppage.mjs';
import { installPath2D, makeCanvas } from './canvas2d.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'dist/app-preview');
const [W, H] = [1200, 760];
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
fs.mkdirSync(out, { recursive: true });
for (const old of fs.readdirSync(out)) fs.rmSync(path.join(out, old), { recursive: true, force: true });

const blank = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? () => ({ width: 9 }) : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : () => undefined), set: (o, k, v) => ((o[k] = v), true) });
const shop = `data:image/jpeg;base64,${fs.readFileSync(path.join(root, 'src/app/art/example-shop.jpg')).toString('base64')}`;
const designs = [
  recent('Tackle shop.spen', 0.4), recent('Harbour map.spen', 5), recent('Quest log.spen', 27), recent('Inventory.pen', 80, { dir: 'D:\\Games\\Deep Water\\Screens' }),
  recent('Title screen.spen', 200, { exists: false }), recent('Trading.spen', 420), recent('Settings menu.spen', 700), recent('Daily rewards.spen', 1200), recent('Crew.spen', 9000),
];
const p = await openPage({ app: appState({ settings: { theme: 'dark' }, recents: designs, chats: { node: true, claudeCode: 'connected', claudeDesktop: 'available', codex: 'missing' } }), ctx2d: blank, size: [W, H] });
const { $, $$, m, w } = p;
// The little canvas of the first step fits itself into its box, which has no size here: what app.css gives it.
const measured = w.Element.prototype.getBoundingClientRect;
w.Element.prototype.getBoundingClientRect = function () {
  return this.matches('.play') ? { x: 456, y: 60, left: 456, top: 60, width: 678, height: 608, right: 1134, bottom: 668 } : measured.call(this);
};
p.answers.recentPicture = a => (/shop|map|Trading/.test(a.path) ? shop : null);

// ---------- the title sequence and the stage, drawn by Skia ----------
const { load, fakePage } = await import('./bundle.mjs');
const page = Object.fromEntries(['window', 'document', 'localStorage', 'location', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'innerWidth', 'innerHeight', 'CSS'].map(k => [k, globalThis[k]]));
fakePage();
globalThis.fetch = async f => new Response(fs.readFileSync(f));
const f = await load('skia/kit.ts', 'app/film.ts'), ck = await f.loadKit();
for (const [k, value] of Object.entries(page)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
installPath2D(ck);
const title = fs.readFileSync(path.join(root, 'node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2'));
const picture = draw => {
  const k = makeCanvas(ck, W, H, title);
  draw(k.ctx);
  return Buffer.from(k.png());
};
const MOMENTS = [0.7, 1.4, 2.15, 2.34, 2.62, 3.2, 3.82, 4.05];
MOMENTS.forEach((t, i) => fs.writeFileSync(path.join(out, `film-${i + 1}.png`), picture(c => f.drawFilm(c, W, H, t, 'dark'))));
fs.writeFileSync(path.join(out, 'film-light.png'), picture(c => f.drawFilm(c, W, H, 3.2, 'light')));
const base = { t: 5, theme: 'dark', at: 0, speed: 0, px: 0, py: 0, effects: [], links: [], view: { x: 0, y: 0, k: 1 } };
const stage = s => `data:image/png;base64,${picture(c => f.drawStage(c, W, H, { ...base, ...s })).toString('base64')}`;
/** Between the steps, and the end: only the stage, which is all there is then. */
fs.writeFileSync(path.join(out, 'stage-travel.png'), picture(c => f.drawStage(c, W, H, { ...base, at: 0.45, speed: 3 })));
fs.writeFileSync(path.join(out, 'stage-flood.png'), picture(c => f.drawStage(c, W, H, { ...base, t: 0.36, theme: 'light', at: 1, effects: [{ kind: 'flood', born: 0, x: 990, y: 290, from: 'dark' }] })));
fs.writeFileSync(path.join(out, 'stage-end.png'), picture(c => f.drawStage(c, W, H, { ...base, t: 0.42, at: 3, effects: [{ kind: 'release', born: 0, x: W / 2, y: H / 2 }] })));

// ---------- the pages ----------
const css = `${read('src/styles.css')}\n${read('src/app/app.css')}`.replace(/@charset[^;]*;/g, '');
const shellCss = read('app.html').match(/<style>([\s\S]*?)<\/style>/)[1];
function save(name, theme, picture) {
  // What React knows but HTML does not say.
  for (const i of $$('input')) i.setAttribute('value', i.value), i.checked && i.setAttribute('checked', '');
  const body = w.document.body.cloneNode(true);
  body.querySelector('#loading')?.remove();
  body.querySelector('canvas.app-stage')?.replaceWith(Object.assign(w.document.createElement('img'), { className: 'app-stage', src: picture ?? '', alt: '' }));
  body.querySelectorAll('.scene.gone').forEach(x => x.remove());
  fs.writeFileSync(path.join(out, `${name}.html`), `<!doctype html>\n<html lang="en" class="${theme}"><head><meta charset="UTF-8"><title>${name}</title><style>${shellCss}</style><style>${css}</style></head><body>${body.innerHTML}</body></html>\n`);
}
const theme = async t => p.act(async () => { await m.setSetting('theme', t); await new Promise(r => setTimeout(r, 20)); });
const recents = async (list, chats = {}) => p.act(async () => { p.app = { ...p.app, recents: list, chats: { ...p.app.chats, ...chats } }; await m.refreshAppState(); await new Promise(r => setTimeout(r, 80)); });

fs.writeFileSync(path.join(out, 'loading.html'), read('app.html').replace(/<script[\s\S]*?<\/script>/g, '').replace('id="loading-note"></p>', 'id="loading-note">Opening <b>Tackle shop.spen</b></p>'));

p.app.settings.onboarded = true;
await p.mount();
p.say({ type: 'start', state: p.app });
await p.until(() => $('.start'));
await p.settle(200);
save('start-dark', 'dark');
await theme('light');
save('start-light', 'light');
await theme('dark');
await recents([], { claudeCode: 'available' });
save('start-empty', 'dark');
await recents(designs, { claudeCode: 'connected' });
await p.act(async () => { m.openSettings(); });
await p.settle(60);
save('settings', 'dark');
await p.key('Escape');

await p.act(async () => { m.useStage.setState({ replay: true }); });
await p.settle(30);
await p.key('a');
await p.until(() => $('.intro'));
const next = async () => { await p.click($('.intro-go .primary')); await p.settle(320); };
save('onboarding-1', 'dark', stage({}));
$('.lure').dispatchEvent(new w.MouseEvent('click', { bubbles: true, detail: 0 }));
await p.settle(260);
save('onboarding-1-hung', 'dark', stage({}));
await next();
save('onboarding-2', 'dark', stage({ at: 1 }));
await theme('light');
save('onboarding-2-light', 'light', stage({ at: 1, theme: 'light' }));
await theme('dark');
await next();
await p.until(() => $('.chat-node.lit'), 4000);
// Where the line goes in a window of this size (there is no layout here to measure).
save('onboarding-3', 'dark', stage({ at: 2, links: [{ x1: 548, y1: 364, x2: 794, y2: 272, born: null }] }));
await recents(designs, { node: false });
save('onboarding-3-no-node', 'dark', stage({ at: 2 }));
await recents(designs, { node: true });
await next();
save('onboarding-4', 'dark', stage({ at: 3 }));
console.log(fs.readdirSync(out).map(x => `${x} ${(fs.statSync(path.join(out, x)).size / 1024).toFixed(0)} KB`).join('\n'));
console.log(p.errors.length ? p.errors : `written to ${out}`);
process.exit(p.errors.length ? 1 : 0);
