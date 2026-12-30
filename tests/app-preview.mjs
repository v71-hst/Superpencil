// Pages of the app's own screens, to look at without starting the app: writes dist/app-preview/*.html, made for a window
// of 1440 x 900: loading, film, start-*, projects-*, project-*, intro-1..3, settings, editor-*
// (its bars and panels, without the canvas), each with the window's own buttons. The paint is WebGL, so it is not in them: the places that it
// covers are drawn plainly instead (as on a computer without WebGL). `--paint` leaves those places empty. To see the paint,
// open the shaders of docs/shaders in a design. No browser is used.
// Usage: node app-preview.mjs [--paint]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appState, fakeGl, openPage, recent } from './apppage.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'dist/app-preview');
const [W, H] = [1440, 900], paint = process.argv.includes('--paint');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
fs.mkdirSync(out, { recursive: true });
for (const old of fs.readdirSync(out)) fs.rmSync(path.join(out, old), { recursive: true, force: true });

const data = f => `data:image/${f.endsWith('webp') ? 'webp' : 'jpeg'};base64,${fs.readFileSync(path.join(root, f)).toString('base64')}`;
const seen = { shop: ['src/app/art/example-shop.jpg', 1.78], page: ['docs/opening/showcase-page.jpg', 0.78], ui: ['docs/opening/ui-redesign.jpg', 1.72], icon: ['docs/opening/icon.jpg', 1], banner: ['docs/opening/banner.jpg', 3.2] };
const design = (name, hours, look, o) => ({ ...recent(name, hours, o), look });
const designs = [
  design('Tackle shop.spen', 0.004, 'shop'), design('Showcase.spen', 26, 'page'), design('UI redesign.spen', 50, 'ui'), design('Icon.pen', 420, 'icon', { dir: 'D:\\Games\\Deep Water\\Art' }), design('Banner.spen', 700, 'banner'),
  design('Title screen.spen', 900, '', { exists: false }), design('Trading.spen', 1200, 'shop'), design('Settings menu.spen', 1400, ''), design('Crew.spen', 9000, 'icon'),
];
const p = await openPage({ app: appState({ updatesItself: true, settings: { theme: 'dark', onboarded: true }, recents: designs, chats: { node: true, claudeCode: 'connected', claudeDesktop: 'available', codex: 'missing' } }), gl: paint ? fakeGl() : null, agent: 'Windows NT', size: [W, H] });
const { $, $$, m, w } = p;
m.installFrame();
w.localStorage.setItem('pen.shapes', JSON.stringify(Object.fromEntries(designs.filter(d => d.look).map(d => [d.path, seen[d.look][1]]))));
p.answers.recentPicture = a => { const look = designs.find(d => d.path === a.path)?.look; return look ? data(seen[look][0]) : null; };

const css = `${read('src/styles.css')}\n${read('src/app/app.css')}\n${read('src/app/looks.css')}`.replace(/@charset[^;]*;/g, '')
  // The importer does not know ::after: the pill under the window's buttons as an element.
  .replace(/(\.topbar|\.start-find)::after/g, '$1 > .win-seat');
const shell = read('app.html').replace(/<script[\s\S]*?<\/script>/g, '').replace(/src="\.\/(src\/app\/art\/[^"]+)"/g, (_, f) => `src="${data(f)}"`);
const shellCss = shell.match(/<style>([\s\S]*?)<\/style>/)[1];
/** Inter, as the app has it. */
const fonts = [400, 500, 600, 700, 800].map(n => `@font-face { font-family: Inter; font-weight: ${n}; src: url(data:font/woff2;base64,${fs.readFileSync(path.join(root, `node_modules/@fontsource/inter/files/inter-latin-${n}-normal.woff2`)).toString('base64')}) format('woff2'); }`).join('\n');
/** Still, and at its end: nothing is on its way in. */
const still = '*, *::before, *::after { animation: none !important; transition: none !important; }';
function save(name, theme) {
  // What React knows but HTML does not say.
  for (const i of $$('input')) i.setAttribute('value', i.value), i.checked && i.setAttribute('checked', '');
  const body = w.document.body.cloneNode(true);
  body.querySelectorAll('.topbar, .start-find').forEach(x => x.insertAdjacentHTML('beforeend', '<i class="win-seat"></i>'));
  body.querySelectorAll('#loading, canvas, .step.gone, .room.gone, .play-view.gone').forEach(x => x.remove());
  fs.writeFileSync(path.join(out, `${name}.html`), `<!doctype html>\n<html lang="en" class="${theme}"${[...w.document.documentElement.attributes].filter(a => a.name.startsWith('data-')).map(a => ` ${a.name}="${a.value}"`).join('')}><head><meta charset="UTF-8"><title>${name}</title><style>${shellCss}</style><style>${fonts}\n${css}</style><style>${still}</style></head><body>${body.innerHTML}</body></html>\n`);
}
const theme = async t => p.act(async () => { await m.setSetting('theme', t); await new Promise(r => setTimeout(r, 20)); });
const recents = async (list, chats = {}) => p.act(async () => { p.app = { ...p.app, recents: list, chats: { ...p.app.chats, ...chats } }; await m.refreshAppState(); await new Promise(r => setTimeout(r, 80)); });

for (const t of ['dark', 'light']) fs.writeFileSync(path.join(out, `loading-${t}.html`), shell.replace('class="dark"', `class="${t}"`).replace('id="loading-note"></p>', 'id="loading-note">Opening <b>Tackle shop.spen</b></p>'));

await p.mount();
p.say({ type: 'start', state: p.app });
await p.until(() => $('.start'));
await p.settle(300);
save('start-dark', 'dark');
await theme('light');
save('start-light', 'light');
await theme('dark');
await recents([], { claudeCode: 'available' });
save('start-first', 'dark');
const project = (name, game, look, count, hours, description = '') => ({ path: `C:\\Games\\${name}`, name, game, description, t: Date.now() - hours * 3.6e6, exists: true, count, newest: look && designs.find(d => d.look === look) });
const deep = project('Deep Water', 'Deep Water', 'shop', 5, 0.2, 'Fishing off a wooden pier. Rope, brass and dark blue; chunky buttons for phones.');
p.answers.openProject = p.answers.project = () => ({ ...deep, designs: designs.slice(0, 5) });
await p.act(async () => { p.app = { ...p.app, projects: [deep, project('Trading remake', 'Quest Lands', 'page', 12, 30), project('Superpencil', '', 'ui', 3, 90)] }; });
await recents(designs, { claudeCode: 'connected' });
save('projects-dark', 'dark');
await theme('light');
save('projects-light', 'light');
await p.click($('.project-open'));
await p.settle(80);
save('project-light', 'light');
await theme('dark');
save('project-dark', 'dark');
await p.act(async () => { m.askProject({}); });
await p.settle(40);
save('project-new', 'dark');
await p.key('Escape');
await p.click(p.byText('All projects'));
await p.act(async () => { p.app = { ...p.app, projects: [] }; m.useUpdate.setState({ t: Date.now(), update: { version: '3.1.0', page: '', file: '' } }); await new Promise(r => setTimeout(r, 30)); });
save('update-dark', 'dark');
await theme('light');
save('update-light', 'light');
await p.act(async () => { p.say({ type: 'updating', step: { done: 0.42 } }); await new Promise(r => setTimeout(r, 30)); });
save('updating-light', 'light');
await p.act(async () => { p.say({ type: 'updating', step: null }); await new Promise(r => setTimeout(r, 30)); });
await theme('dark');
m.useUpdate.setState({ update: null });
await recents(designs, { claudeCode: 'connected' });
await p.act(async () => { m.openSettings(); });
await p.settle(60);
save('settings', 'dark');
await theme('light');
save('settings-light', 'light');
await theme('dark');
await p.key('Escape');

await p.act(async () => { m.useStage.setState({ replay: true }); });
await p.settle(60);
m.skipFilm();
await p.settle(60);
save('film', 'dark');
await p.click($('.film-start'));
await p.until(() => $('.intro') && m.stageInfo().split >= 0.499, 6000);
await p.until(() => !$('.film'), 6000);
save('intro-1', 'dark');
await p.click(p.byText('Next'));
await p.until(() => $$('.chat-row.painted').length === 2, 6000);
await p.until(() => !$('.step.gone'));
save('intro-2', 'dark');
await theme('light');
save('intro-2-light', 'light');
await theme('dark');
await recents(designs, { node: false });
save('intro-2-no-node', 'dark');
await recents(designs, { node: true });
await p.click(p.byText('Next'));
await p.until(() => !$('.step.gone'));
save('intro-3', 'dark');
await p.click(p.byText('Skip'));
await p.until(() => !$('.app-stage'), 3000);

// Enough of a 2D canvas for the editor to measure text with.
const flat = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? t => ({ width: t.length * 7, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3, fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 }) : () => undefined), set: (o, k, v) => ((o[k] = v), true) });
globalThis.ImageData ??= class {};
const gl = w.HTMLCanvasElement.prototype.getContext;
w.HTMLCanvasElement.prototype.getContext = kind => (kind === '2d' ? flat : gl(kind));
p.say({ type: 'load', text: JSON.stringify({ version: '2.25', children: ['Title screen', 'Shop', 'Trading', 'Settings'].map((name, i) => ({ type: 'frame', id: 'f' + i, name, x: i * 1400, y: 0, width: 1280, height: 720, fill: '#1c2733' })) }), path: 'C:\\Designs\\Showcase.spen', fileName: 'Showcase.spen', baseUri: 'http://design.localhost/' });
await p.until(() => $('.topbar'), 5000);
await p.settle(200);
w.document.documentElement.dataset.window = 'design'; // boot.tsx
for (const t of ['dark', 'light']) await theme(t), save(`editor-${t}`, t);
for (const t of ['dark', 'light'])
  for (const { id } of m.LOOKS[t].slice(1)) await p.act(async () => { await m.setSetting('looks', { [t]: id }); }), await theme(t), save(`look-${id}`, t);
console.log(fs.readdirSync(out).map(x => `${x} ${(fs.statSync(path.join(out, x)).size / 1024).toFixed(0)} KB`).join('\n'));
console.log(p.errors.length ? p.errors : `written to ${out}`);
process.exit(p.errors.length ? 1 : 0);
