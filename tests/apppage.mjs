// The app's own screens (src/app) in a simulated page: jsdom, no browser, and Rust played by this script.
// openPage({ app, theme, first, ... }) builds the modules once per process and gives what a test needs to look and press.
// Used by start-dom.mjs (checks) and app-preview.mjs (pictures and pages to look at).
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
export const HOUR = 3_600_000;
export const wait = (ms = 5) => new Promise(r => setTimeout(r, ms));

/** What Vite does for the app: files by address (the pictures as data: addresses), or left out. */
const files = {
  name: 'files',
  setup(b) {
    const kind = f => (f.endsWith('.webp') ? 'webp' : 'jpeg');
    b.onLoad({ filter: /app[\\/]pictures\.ts$/ }, a => ({ contents: fs.readFileSync(a.path, 'utf8').replace(/new URL\('(.+?)', import\.meta\.url\)\.href/g, (_, f) => `'data:image/${kind(f)};base64,${fs.readFileSync(path.join(path.dirname(a.path), f)).toString('base64')}'`), loader: 'ts' }));
    b.onResolve({ filter: /\?(url|worker.*)$/ }, a => ({ path: a.path, namespace: 'none' }));
    b.onLoad({ filter: /.*/, namespace: 'none' }, a => ({ contents: a.path.endsWith('?url') ? `export default ${JSON.stringify(path.join(root, 'node_modules', a.path.slice(0, -4)))}` : 'export default class {}', loader: 'js' }));
    b.onResolve({ filter: /^canvaskit-wasm$/ }, () => ({ path: pathToFileURL(path.join(root, 'node_modules/canvaskit-wasm/bin/canvaskit.js')).href, external: true }));
  },
};

export const recent = (name, hours, o = {}) => ({ path: `C:\\Designs\\Harbour\\${name}`, name, dir: 'C:\\Designs\\Harbour', t: Date.now() - hours * HOUR, exists: true, ...o });
export const appState = (o = {}) => ({
  version: '3.0.0',
  platform: 'windows',
  memoryGb: 16,
  recents: [],
  projects: [],
  projectsFolder: 'C:\\Users\\Kim\\Documents\\Superpencil',
  settings: {},
  chats: { node: true, claudeCode: 'available', claudeDesktop: 'available', codex: 'missing' },
  ...o,
});

/** A WebGL that takes everything and remembers what was drawn: `drawn`, one list of uniforms for each program run. */
export function fakeGl() {
  const gl = { drawn: [], sources: [], drawingBufferWidth: 300, drawingBufferHeight: 200 };
  let now = {};
  const own = {
    getExtension: () => null, getProgramParameter: () => true, isContextLost: () => false, createShader: () => ({}), createProgram: () => ({}), createBuffer: () => ({}),
    shaderSource: (_, text) => void gl.sources.push(text), getUniformLocation: (p, u) => u.slice(2), useProgram: () => void (now = {}),
    drawArrays: () => void gl.drawn.push(now),
  };
  return new Proxy(gl, { get: (o, k) => k in o ? o[k] : k in own ? own[k] : /^uniform/.test(String(k)) ? (u, ...v) => void (now[u] = v.length === 1 ? v[0] : v) : /^[A-Z_0-9]+$/.test(String(k)) ? k : () => undefined });
}

/** A sound card: `played`, one entry for each sound that starts. A sound's data is the text of its file. */
export function fakeAudio({ state = 'running', slow = 0 } = {}) {
  const card = { played: [], made: 0, closed: 0, state };
  card.Context = class {
    constructor() { card.made++; this.state = card.state; this.currentTime = 0; }
    createGain() { return { gain: { value: 1, setTargetAtTime(v) { card.volume = v; } }, connect() {} }; }
    async decodeAudioData(data) { await wait(slow); return { text: Buffer.from(data).toString() }; }
    createBufferSource() { const s = { playbackRate: { value: 1 }, connect() {}, start: (_, from) => void card.played.push({ text: s.buffer.text, pitch: s.playbackRate.value, from }) }; return s; }
    resume() { return new Promise(yes => { if (card.state === 'running') yes((this.state = 'running')); }); }
    async close() { card.closed++; }
  };
  return card;
}

/** `gl`: what canvases answer to getContext('webgl') (null: there is none). `calm`: the system asks for less movement. */
export async function openPage({ app = appState(), theme = 'dark', calm = false, gl = null, audio = null, agent = 'node', size = [1200, 760] } = {}) {
  const html = fs.readFileSync(path.join(root, 'app.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace('class="dark"', `class="${theme}"`);
  const w = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true }).window;
  const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  for (const k of ['document', 'localStorage', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'MessageEvent', 'CustomEvent', 'DOMRect', 'getComputedStyle', 'location', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser', 'HTMLIFrameElement', 'SVGElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLCanvasElement', 'AbortController']) if (w[k]) set(k, w[k]);
  set('window', w);
  for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) set(k, w[k].bind(w));
  const media = q => ({ matches: q.includes('reduced-motion') ? page.calm : false, addEventListener() {}, removeEventListener() {} });
  set('matchMedia', media), (w.matchMedia = media);
  set('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }), (w.ResizeObserver = globalThis.ResizeObserver);
  set('innerWidth', size[0]), set('innerHeight', size[1]), set('devicePixelRatio', 1);
  set('CSS', { escape: String });
  set('Path2D', globalThis.Path2D ?? class {});
  set('WebGLRenderingContext', class {});
  if (audio) set('AudioContext', audio.Context);
  set('IS_REACT_ACT_ENVIRONMENT', true);
  set('navigator', { userAgent: agent, clipboard: {}, hardwareConcurrency: 4 });
  set('fetch', async url => {
    if (String(url).endsWith('canvaskit.wasm')) return new Response(fs.readFileSync(url));
    if (page.audio && /sounds\/\w+\.mp3$/.test(url)) return new Response(String(url).match(/(\w+)\.mp3$/)[1]);
    if (page.releases && String(url).startsWith('https://api.github.com/')) return page.asks.push(String(url)), page.releases();
    page.fetched.push(String(url));
    throw new Error('no server');
  });
  w.HTMLCanvasElement.prototype.getContext = kind => (kind === 'webgl' ? page.gl : null);
  w.localStorage.setItem('pen.uiTheme', theme);

  const callbacks = new Map();
  let nextId = 1, index = 0, channel = null;
  const page = {
    w, app, calm, gl, audio, asks: [], releases: null, windowCalls: [], maximized: false, got: [], fetched: [], errors: [],
    answers: {
      appState: () => page.app,
      setSetting: m => ((page.app.settings = { ...page.app.settings, [m.key]: m.value }), true),
      openDesign: m => (m.path ? { ok: true } : { cancelled: true }),
      newDesign: () => ({ cancelled: true }),
      forgetRecent: m => ((page.app.recents = page.app.recents.filter(r => r.path !== m.path)), true),
      recentPicture: () => null,
      connect: m => {
        page.app = { ...page.app, chats: { ...page.app.chats, [{ 'claude-code': 'claudeCode', 'claude-desktop': 'claudeDesktop', codex: 'codex' }[m.to]]: 'connected' } };
        return { ok: true, message: 'Connected. Start a new chat to use it.' };
      },
    },
    /** Something Rust says by itself. */
    say: m => callbacks.get(channel)({ index: index++, message: structuredClone(m) }),
    asked: type => page.got.filter(m => m.type === type),
    $: q => w.document.querySelector(q),
    $$: q => [...w.document.querySelectorAll(q)],
    byText: (t, q = 'button') => page.$$(q).find(x => x.textContent.trim().startsWith(t) && !x.closest('[inert]')),
  };
  w.__TAURI_INTERNALS__ = {
    transformCallback: cb => (callbacks.set(nextId, cb), nextId++),
    unregisterCallback: id => void callbacks.delete(id),
    async invoke(cmd, args) {
      if (cmd.startsWith('plugin:window|')) return page.windowCalls.push(cmd.slice(14)), page.maximized;
      if (cmd === 'host_connect') return void (channel = args.channel.id);
      const m = JSON.parse(JSON.stringify(args.m));
      page.got.push(m);
      if (m.id !== undefined && m.type in page.answers) {
        const result = await page.answers[m.type](m);
        setTimeout(() => page.say({ type: 'response', id: m.id, result }), 1);
      }
    },
  };
  console.error = (...a) => void (/act\(|React\.act/.test(a[0]) || page.errors.push(a.map(String).join(' ').slice(0, 300)));

  const out = path.join(os.tmpdir(), `superpen-app-${process.pid}.mjs`);
  await build({
    stdin: {
      contents: ['app/Start.tsx', 'app/Projects.tsx', 'app/Updates.tsx', 'app/Settings.tsx', 'app/Onboarding.tsx', 'app/Loading.tsx', 'app/stage.ts', 'app/state.ts', 'app/looks.ts', 'app/motion.ts', 'app/sound.ts', 'app/frame.ts', 'editor/store.ts', 'editor/host.ts', 'editor/smoothZoom.ts'].map(f => `export * from './${f}';`).join('\n') +
        "\nexport { App } from './App.tsx'; export { createRoot } from 'react-dom/client'; export { act } from 'react-dom/test-utils'; export { createElement, Fragment } from 'react';",
      resolveDir: path.join(root, 'src'),
      loader: 'ts',
    },
    bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error', plugins: [files], loader: { '.css': 'empty' },
  });
  try {
    page.m = await import(pathToFileURL(out).href);
  } finally {
    fs.rmSync(out, { force: true });
  }
  const { act, createElement: h, Fragment } = page.m;
  Object.assign(page, { act });
  const doing = async (f, ms = 8) => act(async () => { await f(); await wait(ms); });
  page.settle = (ms = 20) => doing(() => undefined, ms);
  page.click = (el, o = {}) => doing(() => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...o })));
  page.key = async (key, o = {}, el = w.document.activeElement ?? w.document.body) => {
    const e = new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...o });
    await doing(() => el.dispatchEvent(e));
    return e;
  };
  page.pointer = (el, type, x, y, o = {}) => doing(() => el.dispatchEvent(Object.assign(new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...o }), { pointerId: 1 })), 1);
  page.type = (el, text) =>
    doing(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text);
      el.dispatchEvent(new w.Event('input', { bubbles: true }));
    });
  /** What boot.tsx puts on the page, without the canvas engine. */
  page.mount = async () => {
    page.root = page.m.createRoot(w.document.getElementById('root'));
    await doing(() => page.root.render(h(Fragment, null, h(page.m.App), h(page.m.Settings), h(page.m.ProjectDialog), h(page.m.UpdateCard), h(page.m.Onboarding))), 20);
  };
  page.until = async (f, ms = 3000) => {
    for (const end = Date.now() + ms; !f() && Date.now() < end; ) await page.settle(15);
    return f();
  };
  return page;
}
