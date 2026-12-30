// Pictures into a design: pasted (a screenshot, a picture copied in a browser or a chat, picture files copied in
// Explorer), dropped on the canvas, or chosen from a file. The file is saved in images/ next to the design and a
// rectangle with a picture fill shows it.
import type { PenNode } from '../model/types';
import { allIds, locate, newId } from '../model/doc';
import { canvasRect, clientToWorld, nodeRect } from './measure';
import { saveAsset } from './fileio';
import { inVsCode, request } from './host';
import { insertSvg } from './ops';
import { keySource, useStore } from './store';
import { currentTree } from './tree';

/** A picture and the name of the file it came from ('' for one copied as a picture). */
export type Picture = { blob: Blob; name: string };
type Point = { x: number; y: number };

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/avif': 'avif', 'image/svg+xml': 'svg' };
const isSvg = (p: Picture) => p.blob.type === 'image/svg+xml' || /\.svg$/i.test(p.name);
export const isPictureFile = (f: { name: string; type: string }) => f.type in EXT || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name);
const plural = (n: number) => `${n} picture${n === 1 ? '' : 's'}`;

// ---------- the clipboard ----------

/** What the page's last paste event carried. Files copied in Explorer or Finder only arrive this way. */
let seen: { at: number; files: Picture[] } | null = null;
let arrived: (() => void) | null = null;

const inField = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};

/** Notes the pictures of paste events; paste() in ops.ts, which every way of pasting goes through, picks them up. */
export function watchPasteEvents() {
  // Without this the browser sends no paste event when nothing that takes text has the focus.
  window.addEventListener('beforepaste', e => !inField(e.target) && e.preventDefault());
  window.addEventListener('paste', e => {
    if (inField(e.target)) return;
    seen = { at: performance.now(), files: [...((e as ClipboardEvent).clipboardData?.files ?? [])].filter(isPictureFile).map(f => ({ blob: f, name: f.name })) };
    arrived?.();
  });
}

async function fromPasteEvent(wait: number): Promise<Picture[]> {
  const fresh = () => (seen && performance.now() - seen.at < 1000 ? seen : null);
  if (!fresh() && wait) await new Promise<void>(done => ((arrived = done), setTimeout(done, wait)));
  arrived = null;
  const files = fresh()?.files ?? [];
  seen = null;
  return files;
}

/**
 * The pictures on the clipboard. `direct`: the picture the page was given when it read the clipboard itself; the
 * names of a paste event's files are better, and the extension can see what the page cannot.
 */
export async function clipboardPictures(direct: Blob | null): Promise<Picture[]> {
  const event = await fromPasteEvent(direct || !inVsCode ? 0 : 150);
  // One picture without a file of its own is called image.png by the browser: that is not a name.
  const named = event.filter(p => !/^image\.(png|jpe?g)$/i.test(p.name));
  if (named.length) return named;
  if (direct) return [{ blob: direct, name: '' }];
  if (event.length) return event.map(p => ({ ...p, name: '' }));
  if (!inVsCode) return [];
  const r: any = await request('clipboardPictures');
  if (r?.error) throw new Error(r.error);
  return Promise.all((r?.files ?? []).map(async (f: { name: string; dataUrl: string }) => ({ name: f.name, blob: await (await fetch(f.dataUrl)).blob() })));
}

// ---------- into the design ----------

async function sizeOf(blob: Blob): Promise<{ w: number; h: number }> {
  if (blob.type !== 'image/svg+xml') {
    const bmp = await createImageBitmap(blob);
    const size = { w: bmp.width, h: bmp.height };
    bmp.close();
    return size;
  }
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode().catch(() => undefined);
  URL.revokeObjectURL(img.src);
  return { w: img.naturalWidth || 200, h: img.naturalHeight || 200 };
}

/** Eight characters that belong to these bytes: the same picture twice is one file, two called image.png are two. */
async function stamp(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let a = 0x811c9dc5, b = bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193) >>> 0;
    b = (Math.imul(b, 31) + bytes[i]) >>> 0;
  }
  return (a.toString(36) + b.toString(36)).slice(0, 8);
}

async function save(p: Picture): Promise<string> {
  const dot = p.name.lastIndexOf('.');
  const ext = EXT[p.blob.type] ?? (dot > 0 ? p.name.slice(dot + 1).toLowerCase() : 'png');
  const base = (dot > 0 ? p.name.slice(0, dot) : p.name).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'pasted';
  return saveAsset(`images/${base}-${await stamp(p.blob)}.${ext}`, p.blob);
}

export type PlaceOptions = {
  /** Where on the canvas (design units): the top-left corner, or the middle with `centred`. */
  at?: Point;
  centred?: boolean;
  /** The frame to put them in; null for the canvas itself. Without it: the selected frame, or the frame of what is selected. */
  parent?: string | null;
  /** Swap the selected layers for the (first) picture, at their size. */
  replace?: boolean;
};

/** The frame a paste goes into: the selected one, or the one the selected layer is in. */
function selectedFrame(): string | null {
  const sel = useStore.getState().selection[0];
  const tree = currentTree();
  if (!sel || !tree || keySource(sel).kind !== 'real') return null;
  for (let n = tree.byKey.get(sel); n; n = tree.parent.get(n.key) ?? undefined) if (n.type === 'frame' && !n.instanceOf && !n.inInstance) return n.key;
  return null;
}

/** Saves the pictures and adds a layer for each, selected, as one step. Returns what was added. */
export async function addPictures(list: Picture[], where: PlaceOptions = {}): Promise<string[]> {
  const s = useStore.getState();
  const made: { url: string; name: string; w: number; h: number }[] = [];
  const bad: string[] = [];
  for (const p of list) {
    try {
      const { w, h } = await sizeOf(p.blob);
      made.push({ w, h, url: await save(p), name: p.name.replace(/\.[a-z0-9]+$/i, '') || 'Picture' });
    } catch {
      bad.push(p.name || 'the picture');
    }
  }
  if (!made.length) throw new Error(`${bad.join(', ')} could not be read as a picture`);
  const node = (m: (typeof made)[number], w: number, h: number, id: string): PenNode => ({ type: 'rectangle', id, name: m.name, width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)), fill: { type: 'image', url: m.url, mode: 'cover' } }) as PenNode;
  const added: string[] = [];

  if (where.replace) {
    const targets = s.selection.filter(k => keySource(k).kind === 'real');
    if (!targets.length) throw new Error('select the layers to replace first');
    const boxes = new Map(targets.map(k => [k, nodeRect(k)]));
    s.edit(d => {
      const ids = allIds(d);
      for (const key of targets) {
        const loc = locate(d, key), box = boxes.get(key);
        if (!loc || !box) continue;
        const copy = node(made[0], box.w, box.h, newId(ids));
        ids.add(copy.id);
        for (const k of ['x', 'y', 'layoutPosition', 'rotation', 'cornerRadius'] as const) if ((loc.node as any)[k] !== undefined) (copy as any)[k] = (loc.node as any)[k];
        loc.siblings.splice(loc.index, 1, copy);
        added.push(copy.id);
      }
    });
  } else {
    let parent = where.parent !== undefined ? where.parent : where.at ? null : selectedFrame();
    const box = parent ? nodeRect(parent) : null;
    if (!box) parent = null;
    const view = canvasRect();
    const middle = box ? { x: box.w / 2, y: box.h / 2 } : clientToWorld(view.left + view.width / 2, view.top + view.height / 2);
    // Inside a frame a picture larger than it is made to fit; on the canvas it keeps its own size.
    const sized = made.map(m => {
      const k = box ? Math.min(1, box.w / m.w, box.h / m.h) : 1;
      return { m, w: m.w * k, h: m.h * k };
    });
    const flows = parent ? layoutOf(parent) !== 'none' : false;
    const row = sized.reduce((sum, x) => sum + x.w + 24, -24);
    s.edit(d => {
      const ids = allIds(d);
      const into = parent ? locate(d, parent)?.node : null;
      const siblings = into ? (into.children ??= []) : d.children;
      let run = 0;
      sized.forEach((x, i) => {
        const copy = node(x.m, x.w, x.h, newId(ids));
        ids.add(copy.id);
        if (!flows) {
          // Several: next to each other on the canvas, a step apart in a frame.
          const step = into ? i * 24 : run;
          const at = where.at && { x: where.at.x - (box?.x ?? 0), y: where.at.y - (box?.y ?? 0) };
          const left = at ? (where.centred ? at.x - x.w / 2 : at.x) : into ? middle.x - x.w / 2 : middle.x - row / 2;
          const top = at ? (where.centred ? at.y - x.h / 2 : at.y) : middle.y - x.h / 2;
          copy.x = Math.round(left + step);
          copy.y = Math.round(top + (into ? step : 0));
        }
        run += x.w + 24;
        siblings.push(copy);
        added.push(copy.id);
      });
    });
  }
  s.select(added);
  const one = made[0];
  const kept = one.url.startsWith('data:') ? 'kept inside the design' : `saved as ${one.url.replace(/^\.\//, '')}`;
  s.notify(`Added ${made.length === 1 ? `a ${one.w}×${one.h} picture, ${kept}` : `${plural(made.length)}, saved in images/`}${bad.length ? `. Could not read ${bad.join(', ')}` : ''}`);
  return added;
}

function layoutOf(frame: string): string {
  const l = currentTree()?.byKey.get(frame)?.props.layout;
  return l === 'none' || l === 'vertical' ? l : 'horizontal';
}

/** Files dropped or chosen: SVG files become editable shapes, the others pictures. */
export async function addPictureFiles(files: File[], where: PlaceOptions = {}) {
  const s = useStore.getState();
  const rest: Picture[] = [];
  for (const f of files) {
    const p = { blob: f, name: f.name };
    if (!isSvg(p)) {
      rest.push(p);
      continue;
    }
    try {
      const box = where.parent ? nodeRect(where.parent) : null;
      const r = insertSvg(await f.text(), { name: f.name.replace(/\.svg$/i, ''), parent: where.parent ?? null, ...(where.at ? { x: Math.round(where.at.x - (box?.x ?? 0)), y: Math.round(where.at.y - (box?.y ?? 0)) } : {}) });
      s.notify(`Imported ${r.paths} vector path${r.paths === 1 ? '' : 's'}${r.skipped.length ? ` (skipped ${r.skipped.join(', ')})` : ''}`);
    } catch {
      rest.push(p); // nothing in it that can be edited: as a picture
    }
  }
  if (!rest.length) return;
  try {
    await addPictures(rest, where);
  } catch (e) {
    s.notify(`Could not add ${plural(rest.length)}: ${e instanceof Error ? e.message : e}`);
  }
}
