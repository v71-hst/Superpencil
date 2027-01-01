// The pictures of the texture library (render/texturePack.ts), read when a design first shows one. Drawing never waits:
// until a picture is there its texture is left out, and whoever drew it is told when to draw again (onTexture). What
// has to be complete (exports, screenshots) asks for the pictures first: loadTextures.
import { loadKit } from '../skia/kit';
import { HAS_FILES, sheetFile, textureFile } from '../textures/files';
import { isTexture, setPackSource, type PackPixels } from './texture';
import { PACK, type Category, type PackTexture } from './texturePack';

export { HAS_FILES };
export const sheetUrl = (c: Category) => sheetFile(c.replace(/ /g, ''));

const held = new Map<string, PackPixels>();
const loading = new Map<string, Promise<void>>();
/** When a file could not be read, and when that may be tried again. */
const failed = new Map<string, number>();
const listeners = new Set<(kind: string) => void>();
const BUDGET = 96 * 1024 * 1024;
let bytes = 0;

/** Told when the picture of a library texture has arrived. */
export function onTexture(fn: (kind: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The red, green, blue and see-throughness of a picture file. */
async function pixelsOf(file: ArrayBuffer): Promise<{ n: number; data: Uint8Array | Uint8ClampedArray }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(new Blob([file], { type: 'image/webp' }), { colorSpaceConversion: 'none' });
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(bmp, 0, 0);
    bmp.close();
    return { n: c.width, data: g.getImageData(0, 0, c.width, c.height).data };
  }
  const ck = await loadKit();
  const img = ck.MakeImageFromEncoded(file);
  if (!img) throw new Error('not a picture');
  const n = img.width();
  const data = img.readPixels(0, 0, { width: n, height: n, alphaType: ck.AlphaType.Unpremul, colorType: ck.ColorType.RGBA_8888, colorSpace: ck.ColorSpace.SRGB }) as Uint8Array | null;
  img.delete();
  if (!data) throw new Error('no pixels');
  return { n, data };
}

async function read(t: PackTexture) {
  const r = await fetch(textureFile(t.key));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { n, data } = await pixelsOf(await r.arrayBuffer());
  let out: Uint8Array;
  if (t.colored) out = new Uint8Array(data);
  else {
    out = new Uint8Array(n * n);
    // What was squeezed for the file is stretched again: empty is empty, full is full.
    for (let i = 0; i < out.length; i++) out[i] = t.lossy ? Math.min(255, Math.max(0, Math.round(((data[i * 4 + 1] - 3) * 255) / 249))) : data[i * 4 + 1];
  }
  held.set(t.key, { n, data: out });
  bytes += out.length;
  for (const [k, p] of held) {
    if (bytes <= BUDGET || k === t.key) break;
    held.delete(k);
    bytes -= p.data.length;
  }
}

function start(t: PackTexture): Promise<void> {
  let p = loading.get(t.key);
  if (p) return p;
  p = read(t)
    .then(() => void failed.delete(t.key), () => void failed.set(t.key, Date.now() + 10_000))
    .finally(() => {
      loading.delete(t.key);
      if (held.has(t.key)) listeners.forEach(l => l(t.key));
    });
  loading.set(t.key, p);
  return p;
}

setPackSource(key => {
  const have = held.get(key);
  if (have) {
    held.delete(key);
    held.set(key, have);
    return have;
  }
  const t = PACK.get(key);
  if (t && HAS_FILES && !((failed.get(key) ?? 0) > Date.now())) void start(t);
  return null;
});

/** Whether a library texture is on its way: what was drawn without it will be drawn again. */
export const textureLoading = (kind: string): boolean => loading.has(kind);

function kindsIn(v: any, out: Set<string>, deep = 0) {
  if (!v || typeof v !== 'object' || deep > 6) return;
  if (isTexture(v) && PACK.has(v.kind)) out.add(v.kind);
  else for (const x of Object.values(v)) kindsIn(x, out, deep + 1);
}

/** Reads the library pictures these paints use. */
export async function loadTextures(paints: any): Promise<void> {
  const kinds = new Set<string>();
  kindsIn(paints, kinds);
  await Promise.all([...kinds].filter(k => HAS_FILES && !held.has(k)).map(k => start(PACK.get(k)!)));
}

type Tree = { props: any; children: Tree[] };
/** Reads the library pictures a layer and everything in it uses, before it is exported. */
export async function texturesOf(root: Tree | null | undefined): Promise<void> {
  const paints: any[] = [];
  const visit = (n: Tree) => {
    for (const [k, v] of Object.entries(n.props ?? {})) if (/^(fill|stroke)/.test(k) && v && typeof v === 'object') paints.push(v);
    n.children.forEach(visit);
  };
  if (root) visit(root);
  await loadTextures(paints);
}
