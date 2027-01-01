// Bundles a module of src/ for the tests that run in node.
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src');
// Files the editor asks Vite for by address: their path on this disk, which is what Skia's own loader wants in node.
const urls = {
  name: 'urls',
  setup(b) {
    b.onResolve({ filter: /\?url$/ }, a => ({ path: a.path, namespace: 'url' }));
    b.onLoad({ filter: /.*/, namespace: 'url' }, a => ({ contents: `export default ${JSON.stringify(path.join(here, '..', 'node_modules', a.path.replace(/\?url$/, '')))}`, loader: 'js' }));
    // The texture library's pictures: where they are in src/.
    b.onLoad({ filter: /[\\/]src[\\/]textures[\\/]files\.ts$/ }, a => ({ contents: `export const HAS_FILES = true; const at = ${JSON.stringify(path.dirname(a.path).replace(/\\/g, '/'))}; export const textureFile = k => at + '/files/' + k + '.webp'; export const sheetFile = n => at + '/sheets/' + n + '.webp';`, loader: 'js' }));
    b.onResolve({ filter: /\?worker/ }, a => ({ path: a.path, namespace: 'worker' }));
    b.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: 'export default class {}', loader: 'js' }));
    b.onResolve({ filter: /^canvaskit-wasm$/ }, () => ({ path: pathToFileURL(path.join(here, '..', 'node_modules', 'canvaskit-wasm', 'bin', 'canvaskit.js')).href, external: true }));
  },
};
/** What the editor's modules expect of a page, for the ones that only look at it. */
export function fakePage() {
  const none = () => null;
  const target = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  const store = new Map();
  const set = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  set('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: k => void store.delete(k) });
  set('window', Object.assign(globalThis, target));
  set('document', { ...target, querySelector: none, querySelectorAll: () => [], getElementById: none, createElement: () => ({ style: {}, getContext: none, setAttribute() {}, ...target }), documentElement: { classList: { add() {}, remove() {} } }, fonts: { ready: Promise.resolve(), add() {} }, body: {}, head: { appendChild() {} } });
  set('location', { href: 'http://localhost/', search: '', origin: 'http://localhost' });
  set('CSS', { escape: String });
  set('innerWidth', 1400), set('innerHeight', 900), set('devicePixelRatio', 1);
  set('requestAnimationFrame', f => setTimeout(() => f(performance.now()), 5));
  set('cancelAnimationFrame', clearTimeout);
  set('matchMedia', () => ({ matches: false, ...target }));
  return store;
}

/** The exports of several modules of src/, bundled together so they share what they import. Also takes whole export lines. */
export async function load(...files) {
  const out = path.join(os.tmpdir(), `superpen-${process.pid}-${Date.now()}.mjs`);
  await build({ stdin: { contents: files.map(f => (f.startsWith('export ') ? f : `export * from ${JSON.stringify('./' + f)};`)).join('\n'), resolveDir: src, loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error', plugins: [urls], loader: { '.css': 'empty' } });
  try {
    return await import(pathToFileURL(out).href);
  } finally {
    fs.rmSync(out, { force: true });
  }
}
export function checker() {
  let failed = 0;
  const ok = (name, cond, info = '') => {
    console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && info !== '' ? ': ' + JSON.stringify(info) : ''}`);
    if (!cond) failed++;
  };
  return { ok, same: (a, b) => JSON.stringify(a) === JSON.stringify(b), done: () => process.exit(failed ? 1 : 0) };
}
