// Export everything, the part that works: makes the planned pictures one at a time (Skia, off screen), hands each to
// the host as soon as it is ready and lets go of it, so hundreds of large ones never sit in memory together.
// The job lives here rather than in the dialog: closing the dialog does not stop it, and the right panel starts the
// same job for a selection. Planning and names: exportAll.ts. Nothing here runs at load time (import cycle through
// host.ts, see CLAUDE.md).
import { useSyncExternalStore } from 'react';
import { useStore } from './store';
import { currentTree } from './tree';
import { blobToDataUrl, hosted, request, vscodeBaseUri } from './host';
import { worldBounds, type LayoutNode } from '../layout/layout';
import { rootLayout, rootOf } from '../skia/layoutIndex';
import { renderNodeImage } from '../skia/offscreen';
import { nodeToSvg } from '../export/svg';
import { count, DEFAULTS, INDEX_FILE, indexText, layerName, MAX_SIDE, plainReason, planFiles, type Box, type Format, type Item, type PlannedFile, type Settings } from './exportAll';

/**
 * Sizes of layers as the pictures are made (offscreen.ts): a layer's own box, or for a group what is in it. Asking the
 * layout for one layer copies the index of its whole frame, so a list of layers uses one of these and asks per frame.
 */
export function sizer(): (key: string) => Box | null {
  const frames = new Map<string, Map<string, LayoutNode> | null>();
  return key => {
    const root = rootOf(key);
    if (!root) return null;
    let frame = frames.get(root);
    if (frame === undefined) frames.set(root, (frame = rootLayout(root)));
    const own = frame?.get(key);
    if (!own) return null;
    if (own.w > 0 && own.h > 0) return { w: own.w, h: own.h };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const visit = (c: LayoutNode) => {
      const b = worldBounds(c);
      if (b.w || b.h) {
        x0 = Math.min(x0, b.x);
        y0 = Math.min(y0, b.y);
        x1 = Math.max(x1, b.x + b.w);
        y1 = Math.max(y1, b.y + b.h);
      }
      c.children.forEach(visit);
    };
    own.children.forEach(visit);
    return x1 > x0 && y1 > y0 ? { w: x1 - x0, h: y1 - y0 } : null;
  };
}

/** What settings, ticks and folders are remembered under: this design, wherever it is. */
export function designKey(): string {
  const f = useStore.getState().file;
  return `${vscodeBaseUri()}${f?.path ?? f?.name ?? ''}`;
}

// ---------- one picture ----------

type Picture = { dataUrl: string; width: number; height: number };

export async function makePicture(f: Pick<PlannedFile, 'key' | 'size' | 'square'>, format: Format): Promise<Picture> {
  if (format === 'svg') return nodeToSvg(f.key);
  const side = f.size && 'side' in f.size ? f.size.side : MAX_SIDE;
  // A longest side: any scale, cut down to it.
  const scale = f.size && 'scale' in f.size ? f.size.scale : 1e6;
  const r = await renderNodeImage(f.key, { scale, maxSize: side, format: f.square ? 'png' : format, waitMs: 15000 });
  if (!r.complete) throw new Error('A picture or font in it did not load in time. Try again.');
  const long = Math.max(r.width, r.height);
  if (long <= side && (!f.square || r.width === r.height) && (!f.square || format === 'png')) return { dataUrl: r.dataUrl, width: r.width, height: r.height };
  // Centred on a square, or a very large layer that still came out over the size asked for.
  const k = Math.min(1, side / long);
  const w = Math.max(1, Math.round(r.width * k)), h = Math.max(1, Math.round(r.height * k));
  const W = f.square ? Math.max(w, h) : w, H = f.square ? Math.max(w, h) : h;
  const bmp = await createImageBitmap(new Blob([r.bytes as BlobPart]));
  try {
    const canvas = new OffscreenCanvas(W, H);
    const c = canvas.getContext('2d')!;
    if (format === 'jpg') {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, W, H);
    }
    c.imageSmoothingQuality = 'high';
    c.drawImage(bmp, Math.floor((W - w) / 2), Math.floor((H - h) / 2), w, h);
    const blob = await canvas.convertToBlob({ type: format === 'jpg' ? 'image/jpeg' : 'image/png', quality: 0.92 });
    return { dataUrl: await blobToDataUrl(blob), width: W, height: H };
  } finally {
    bmp.close();
  }
}

// ---------- the folder ----------
// With a host (VS Code, the app) that side keeps the folder (picked in the system dialog) and this one only knows its
// name. In a plain browser it is a folder handle, kept while the page is open, or the downloads folder.

export type Place = { name: string; path?: string };

const handles = new Map<string, any>();
const canPickFolder = () => typeof (window as any).showDirectoryPicker === 'function';
const DOWNLOADS: Place = { name: 'your downloads' };

export async function savedPlace(): Promise<Place | null> {
  if (hosted) return request<Place | null>('exportFolder', { action: 'get' });
  if (!canPickFolder()) return DOWNLOADS;
  const h = handles.get(designKey());
  return h ? { name: h.name } : null;
}

/** Asks for a folder; null when the user closes the dialog. */
export async function pickPlace(): Promise<Place | null> {
  if (hosted) return request<Place | null>('exportFolder', { action: 'pick' });
  if (!canPickFolder()) return DOWNLOADS;
  try {
    const h = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
    handles.set(designKey(), h);
    return { name: h.name };
  } catch (e: any) {
    if (e?.name === 'AbortError') return null;
    throw e;
  }
}

async function handleFor(path: string, create: boolean): Promise<any> {
  let dir = handles.get(designKey());
  if (!dir) throw new Error('Pick the folder again');
  const parts = path.split('/');
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create });
  return dir.getFileHandle(parts[parts.length - 1], { create });
}

async function alreadyThere(paths: string[]): Promise<string[]> {
  if (hosted) return (await request<{ existing?: string[] }>('exportFolder', { action: 'check', files: paths })).existing ?? [];
  if (!canPickFolder()) return [];
  const out: string[] = [];
  for (const p of paths) if (await handleFor(p, false).then(() => true, () => false)) out.push(p);
  return out;
}

class StopAll extends Error {}

async function writeFile(path: string, dataUrl: string, overwrite: boolean): Promise<void> {
  if (hosted) {
    const r = await request<any>('exportFolder', { action: 'write', file: path, dataUrl, overwrite });
    if (r?.ok) return;
    if (r?.exists) throw new Error('A file with this name is already there');
    throw r?.stop ? new StopAll(r.error) : new Error(r?.error ?? 'The file could not be written');
  }
  const blob = await (await fetch(dataUrl)).blob();
  if (canPickFolder()) {
    const w = await (await handleFor(path, true)).createWritable();
    await w.write(blob);
    await w.close();
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = path.split('/').join(' - ');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20_000);
  // Browsers drop downloads that come too fast.
  await new Promise(r => setTimeout(r, 200));
}

export function openPlace() {
  if (hosted) void request('exportFolder', { action: 'reveal' });
}
export const canOpenPlace = () => hosted;

// ---------- the job ----------

export type Job = {
  phase: 'idle' | 'starting' | 'ask' | 'running' | 'done';
  total: number;
  done: number;
  /** The file being made. */
  now: string;
  place: string;
  /** Files that are already in the folder (phase "ask"). */
  existing: string[];
  written: number;
  skipped: number;
  failures: { name: string; path: string; why: string }[];
  stopped: boolean;
};
const IDLE: Job = { phase: 'idle', total: 0, done: 0, now: '', place: '', existing: [], written: 0, skipped: 0, failures: [], stopped: false };

let job: Job = IDLE;
let waiting: { files: PlannedFile[]; settings: Settings } | null = null;
let stop: { stopped: boolean; at: Promise<'stopped'>; now: () => void } | null = null;
const listeners = new Set<() => void>();
const update = (part: Partial<Job>) => {
  job = { ...job, ...part };
  for (const l of listeners) l();
};
export const exportJob = () => job;
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function useExportJob(): Job {
  return useSyncExternalStore(listen, exportJob, exportJob);
}
/** Back to nothing going on (after the result was read, or "Back" when asked about existing files). */
export function clearJob() {
  if (job.phase === 'running' || job.phase === 'starting') return;
  waiting = null;
  update(IDLE);
}
export const cancelExport = () => stop?.now();

const dialogOpen = () => useStore.getState().modal === 'exportAll';

/**
 * Starts exporting: asks for the folder when this design has none yet, and stops at the question when files are
 * already there (shown by the dialog, which is opened for it).
 */
export async function beginExport(files: PlannedFile[], settings: Settings): Promise<void> {
  const { notify } = useStore.getState();
  if (job.phase === 'running' || job.phase === 'starting') return void useStore.setState({ modal: 'exportAll' });
  if (!files.length) return;
  update({ ...IDLE, phase: 'starting', total: files.length });
  try {
    const place = (await savedPlace()) ?? (await pickPlace());
    if (!place) return update(IDLE);
    update({ place: place.name });
    const existing = await alreadyThere([...files.map(f => f.path), ...(settings.index ? [INDEX_FILE] : [])]);
    waiting = { files, settings };
    // Not "replace": a file that turns up in the meantime is left alone.
    if (!existing.length) return void run(false);
    update({ phase: 'ask', existing });
    if (!dialogOpen()) useStore.setState({ modal: 'exportAll' });
  } catch (e) {
    update(IDLE);
    notify(`Could not export: ${e instanceof Error ? e.message : e}`);
  }
}

/** The answer to "these are already there": replace them, or leave them and make the rest. */
export function answerExisting(answer: 'replace' | 'skip') {
  if (job.phase === 'ask' && waiting) void run(answer === 'replace');
}

async function run(overwrite: boolean) {
  const { files, settings } = waiting!;
  waiting = null;
  const there = new Set(job.existing);
  const design = designKey();
  let release!: (v: 'stopped') => void;
  const mine = { stopped: false, at: new Promise<'stopped'>(r => (release = r)), now: () => ((mine.stopped = true), release('stopped')) };
  stop = mine;
  update({ phase: 'running', done: 0, total: files.length, now: '', existing: [] });
  const made: { path: string; name: string; group: PlannedFile['group']; key: string; width: number; height: number }[] = [];
  const failures: Job['failures'] = [];
  let written = 0, skipped = 0;
  for (const [i, f] of files.entries()) {
    if (mine.stopped || designKey() !== design) break;
    if (!overwrite && there.has(f.path)) {
      skipped++;
      made.push(f);
      update({ done: i + 1, skipped });
      continue;
    }
    update({ now: f.path });
    try {
      const work = makePicture(f, settings.format);
      // A picture that is waiting for something can take seconds: Cancel does not wait for it, its result is dropped.
      work.catch(() => undefined);
      const pic = await Promise.race([work, mine.at]);
      if (pic === 'stopped') break;
      await writeFile(f.path, pic.dataUrl, overwrite);
      written++;
      made.push({ ...f, width: pic.width, height: pic.height });
    } catch (e) {
      const why = plainReason(e instanceof Error ? e.message : String(e));
      failures.push({ name: f.name, path: f.path, why });
      if (e instanceof StopAll) {
        mine.stopped = true;
        update({ done: i + 1, written, failures: [...failures] });
        break;
      }
    }
    update({ done: i + 1, written, failures: failures.length === job.failures.length ? job.failures : [...failures] });
    // Let the editor draw and answer clicks between pictures (a hidden tab's timers are slow: no wait there).
    if (document.visibilityState === 'visible') await new Promise(r => setTimeout(r, 0));
  }
  const stopped = mine.stopped || designKey() !== design;
  if (settings.index && !stopped && made.length && !(!overwrite && there.has(INDEX_FILE))) {
    try {
      const text = indexText(useStore.getState().file?.name ?? '', made);
      await writeFile(INDEX_FILE, 'data:application/json;charset=utf-8,' + encodeURIComponent(text), overwrite);
    } catch (e) {
      failures.push({ name: 'The list of files', path: INDEX_FILE, why: plainReason(e instanceof Error ? e.message : String(e)) });
    }
  }
  stop = null;
  update({ phase: 'done', written, skipped, failures: [...failures], stopped, now: '' });
  if (dialogOpen()) return;
  // Nobody is looking at the dialog: say it in a line, and keep the details for when it is opened if something failed.
  useStore.getState().notify(`${summary(job)}${failures.length ? ` ${count(failures.length, 'picture')} could not be made: open Export everything to see why.` : ''}`);
  if (!failures.length) clearJob();
}

export function summary(j: Job): string {
  const to = j.place === DOWNLOADS.name ? DOWNLOADS.name : `“${j.place}”`;
  if (j.stopped) return `Stopped. ${j.written} of ${count(j.total, 'picture')} ${j.written === 1 ? 'is' : 'are'} in ${to}.`;
  return j.written ? `${count(j.written, 'picture')} saved in ${to}.` : 'No pictures were saved.';
}

/** The right panel's button with several layers selected: all of them, at one size. */
export function exportLayers(keys: string[], scale: number, format: Format) {
  const tree = currentTree();
  const items = keys.flatMap((key): Item[] => {
    const n = tree?.byKey.get(key);
    return n ? [{ key, name: layerName(n), group: 'selected' }] : [];
  });
  const settings: Settings = { ...DEFAULTS, format, scales: [scale] };
  void beginExport(planFiles(items, settings, sizer()), settings);
}

// ---------- remembered per design (in this browser, VS Code or the app, never in the design file) ----------

const STORE = 'pen.exportAll';
type Remembered = { settings?: Settings; ticks?: Record<string, boolean> };

const readAll = (): Record<string, Remembered> => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};
export const remembered = (): Remembered => readAll()[designKey()] ?? {};
export function remember(part: Remembered) {
  const all = readAll();
  const key = designKey();
  const { [key]: old, ...rest } = all;
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries([...Object.entries(rest).slice(-39), [key, { ...old, ...part }]])));
  } catch {
    /* storage unavailable: only this session */
  }
}
