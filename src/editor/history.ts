// Version history in the editor: takes a small picture of the design now and then, and answers the Version history
// window (ui/VersionHistory.tsx). With a host (VS Code, the app) that side decides when to keep a version and stores it on
// disk (extension/history.ts, app/core history.rs): it already has the file's text, so nothing big is sent from here. In a browser the same
// rules run here and the versions live in memory until the page is closed.
import { useStore } from './store';
import { flushEdits, hosted, inApp, post, request } from './host';
import { parsePen, serialize, serverAvailable } from './fileio';
import { currentTree } from './tree';
import { HistorySession, same, sameAgain, thin, type Picture, type Reason, type Version, type VersionStore } from './historyCore';
import { renderNodeImage } from '../skia/offscreen';
import { displayName } from '../model/doc';
import type { PenDoc, PenNode, RNode } from '../model/types';

export type HistoryClient = {
  /** Newest first. */
  list(): Promise<Version[]>;
  doc(id: string): Promise<PenDoc>;
  picture(id: string): Promise<string | null>;
  keepNow(name?: string): Promise<Version>;
  beforeRestore(): Promise<unknown>;
  rename(id: string, name: string): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  openCopy(v: Version): Promise<unknown>;
  setPicture(p: Picture): void;
  /** Resolves when the design as it is here has reached the file's document; throws when it was refused. */
  settled(): Promise<unknown>;
  /** Puts a version back without the editor's help, for a design that cannot be opened. */
  putBack(id: string): Promise<unknown>;
};

// ---------- in VS Code and the app ----------

async function ask<T>(op: string, payload: Record<string, any> = {}): Promise<T> {
  const r = await request<any>('history', { op, ...payload });
  if (r && typeof r === 'object' && r.error) throw new Error(r.error);
  return r as T;
}

/** The version read last: comparing it again after each edit of a big design must not read it again. */
let lastRead: { id: string; doc: PenDoc } | null = null;
export const forgetVersion = () => void (lastRead = null);

async function versionDoc(version: string): Promise<PenDoc> {
  if (lastRead?.id === version) return lastRead.doc;
  const text = await ask<string>('text', { version });
  let doc: PenDoc;
  try {
    doc = parsePen(text);
  } catch {
    throw new Error('the file was not a complete design at that time, so this version cannot be shown');
  }
  lastRead = { id: version, doc };
  return doc;
}

const hostClient: HistoryClient = {
  list: async () => (await ask<Version[]>('list')).reverse(),
  doc: versionDoc,
  picture: version => ask('picture', { version }),
  keepNow: name => ask('keep', { name }),
  beforeRestore: () => ask('beforeRestore'),
  rename: (version, name) => ask('rename', { version, name }),
  remove: version => ask('remove', { version }),
  openCopy: v => ask('openCopy', { version: v.id, t: v.t }),
  setPicture: p => post({ type: 'history', op: 'setPicture', ...p }),
  settled: () => ask('settled'),
  putBack: version => ask('putBack', { version }),
};

// ---------- in a browser ----------

class MemoryStore implements VersionStore<PenDoc> {
  private all: { v: Version; doc: PenDoc; picture?: string }[] = [];
  private n = 0;
  private find(id: string) {
    const e = this.all.find(x => x.v.id === id);
    if (!e) throw new Error('that version is no longer there');
    return e;
  }
  async list() {
    return this.all.map(e => ({ ...e.v }));
  }
  async add(doc: PenDoc, reason: Reason, o: { name?: string; picture?: Picture; t?: number } = {}) {
    const t = o.t ?? Date.now();
    const last = this.all[this.all.length - 1];
    if (last && same(last.doc, doc)) return (last.v = sameAgain(last.v, reason, o.name, t) ?? last.v);
    const v: Version = { id: `${t.toString(36)}-${(++this.n).toString(16)}`, t, reason, hash: '', bytes: 0, ...(o.name ? { name: o.name } : {}), ...(o.picture ? { pic: o.picture.of } : {}) };
    this.all.push({ v, doc, picture: o.picture?.dataUrl });
    const gone = new Set(thin(this.all.map(e => e.v), Date.now()));
    this.all = this.all.filter(e => !gone.has(e.v.id));
    return v;
  }
  read = async (id: string) => this.find(id).doc;
  picture = async (id: string) => this.find(id).picture ?? null;
  async setPicture(id: string, p: Picture) {
    const e = this.find(id);
    e.picture = p.dataUrl;
    e.v = { ...e.v, pic: p.of };
  }
  async rename(id: string, name: string) {
    const e = this.find(id);
    e.v = { ...e.v, name: name.trim() || undefined };
  }
  async remove(id: string) {
    this.all = this.all.filter(e => e.v.id !== id);
  }
}

const sessions = new Map<string, HistorySession<PenDoc>>();
const fileKey = (s = useStore.getState()) => (s.doc && s.file ? (s.file.path ?? s.file.name) : null);

function localSession(): HistorySession<PenDoc> | null {
  const key = fileKey();
  if (!key) return null;
  let h = sessions.get(key);
  if (!h) {
    const doc = () => useStore.getState().doc as PenDoc;
    sessions.set(key, (h = new HistorySession<PenDoc>({ rev: doc, content: doc }, new MemoryStore())));
  }
  return h;
}

function needLocal() {
  const h = localSession();
  if (!h) throw new Error('no design is open');
  return h;
}

const browserClient: HistoryClient = {
  list: async () => {
    const h = needLocal();
    await h.idle();
    return (await h.store.list()).reverse();
  },
  doc: id => needLocal().store.read(id),
  picture: id => needLocal().store.picture(id),
  keepNow: async name => (await needLocal().keepNow(name?.trim() || undefined))!,
  beforeRestore: () => needLocal().beforeRestore(),
  rename: (id, name) => needLocal().store.rename(id, name),
  remove: id => needLocal().store.remove(id),
  openCopy: async v => {
    const text = serialize(await needLocal().store.read(v.id));
    const from = fileKey()!;
    const d = new Date(v.t);
    const p = (n: number) => String(n).padStart(2, '0');
    const name = `${from.replace(/\.s?pen$/i, '')} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}${/\.pen$/i.test(from) ? '.pen' : '.spen'}`;
    if (!(await serverAvailable)) throw new Error('copies need the local file server');
    const r = await fetch(`/api/file?path=${encodeURIComponent(name)}`, { method: 'PUT', body: text });
    if (!r.ok) throw new Error('the copy could not be saved');
    window.open(`?file=${encodeURIComponent(name)}`, '_blank');
  },
  setPicture: p => localSession()?.picture(p),
  settled: async () => undefined,
  putBack: async () => {
    throw new Error('no design is open');
  },
};

/** Browser only: an agent request has finished; `before` is the design it started from. */
export function agentRequestDone(before: PenDoc | null) {
  if (hosted || !before || before === useStore.getState().doc) return;
  const h = localSession();
  h?.beforeAi({ rev: before, content: before });
  h?.aiDone();
}

export function historyClient(): HistoryClient {
  return hosted ? hostClient : browserClient;
}

// ---------- going back ----------

/** Puts an earlier version in the place of the design, as one edit that Ctrl+Z takes back. */
export function putBack(version: PenDoc) {
  // Nothing may keep pointing at a layer the other version does not have.
  useStore.setState({ selection: [], hover: null, editingKey: null, stateView: null, crop: null, gradientEdit: null, pathEdit: null, openComment: null });
  useStore.getState().edit(d => {
    for (const k of Object.keys(d)) if (!(k in version)) delete d[k];
    for (const [k, v] of Object.entries(version)) d[k] = v;
  });
}

/** `change` makes the edit (an AI's goes through review, see agent.ts). What the design is now is kept first. */
export async function restoreVersion(id: string, change?: (put: () => void) => void) {
  const c = historyClient();
  if (!useStore.getState().doc) {
    await c.doc(id); // says so when that version is no design either
    await c.putBack(id);
    return;
  }
  const version = await c.doc(id);
  // Someone may go on editing while the version of now is being written: then that is not the last state yet.
  for (let i = 0; i < 4; i++) {
    flushEdits();
    const now = useStore.getState().doc;
    await c.beforeRestore();
    if (useStore.getState().doc === now) break;
  }
  if (change) change(() => putBack(version));
  else {
    // Whatever an AI's changes were waiting for approval against is gone now.
    useStore.setState({ pending: null });
    putBack(version);
  }
  flushEdits();
  forgetVersion(); // it is the design now
  await c.settled();
}

// ---------- pictures ----------

/** The longest side of a picture, in pixels. The app's start page shows them large. */
const SIDE = 480, SIDE_IN_APP = 1200;
/** The design has not changed for this long: a good moment. */
const REST_MS = 2500;
/** Behind see-through frames: neither white nor black text disappears on it. */
const BEHIND = '#77777f';

let taken: { doc: PenDoc; key: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastAt = -Infinity;
let busy = false;
let pressed = false;

function plan(ms = REST_MS) {
  clearTimeout(timer);
  // Drawing takes a moment, so not after every pause while someone works (less often still in performance mode).
  const gap = useStore.getState().perfMode ? 30_000 : 8000;
  timer = setTimeout(() => void takePicture(), Math.max(ms, lastAt + gap - performance.now()));
}

/** The screen to show: the one that was changed, else the one shown last time, the selected one, or the first. */
function screenToShow(doc: PenDoc, selection: string[]): PenNode | null {
  const shown = doc.children.filter(n => n && n.enabled !== false && n.type !== 'note');
  const before = new Set<PenNode>(taken?.doc.children ?? []);
  const changed = taken ? shown.filter(n => !before.has(n)) : [];
  const selected = new Set(selection.map(k => k.split('/')[0]));
  const holds = (n: PenNode): boolean => selected.size > 0 && (selected.has(n.id) || !!n.children?.some(holds));
  // Everything at once means the file was read again, not that every screen was edited.
  if (changed.length && changed.length < shown.length) return changed.find(holds) ?? changed.find(n => n.type === 'frame') ?? changed[0];
  return shown.find(n => n.id === taken?.key) ?? shown.find(holds) ?? shown.find(n => n.type === 'frame') ?? shown[0] ?? null;
}

function fewerThan(n: RNode, limit: number): boolean {
  let left = limit;
  const walk = (x: RNode): boolean => --left > 0 && x.children.every(walk);
  return walk(n);
}

async function takePicture() {
  const s = useStore.getState();
  const doc = s.doc;
  // A design whose tab has gone to sleep holds no pictures or frames: do not load them again for this.
  if (!doc || busy || s.asleep || taken?.doc === doc) return;
  if (pressed || s.presenting !== null || (window as any).__penCamera?.moving()) return plan(1000);
  // Background tabs get no idle time (nor animation frames); nothing is being looked at there, so just go.
  if (!document.hidden) await new Promise<void>(r => requestIdleCallback(() => r(), { timeout: 4000 }));
  if (busy || pressed || useStore.getState().doc !== doc) return plan();
  const screen = screenToShow(doc, s.selection);
  const node = screen && currentTree()?.byKey.get(screen.id);
  lastAt = performance.now();
  if (!node || !fewerThan(node, s.perfMode ? 1500 : 6000)) {
    taken = { doc, key: screen?.id ?? '' };
    return;
  }
  busy = true;
  try {
    const r = await renderNodeImage(node.key, { scale: 2, maxSize: inApp ? SIDE_IN_APP : SIDE, format: 'jpg', background: BEHIND, waitMs: 1200 });
    if (useStore.getState().doc !== doc) return; // changed meanwhile: the picture shows neither version
    flushEdits();
    historyClient().setPicture({ dataUrl: r.dataUrl, of: displayName(node.props) });
    taken = { doc, key: node.key };
  } catch {
    taken = { doc, key: '' }; // nothing to draw (an empty or hidden frame): that version has no picture
  } finally {
    busy = false;
    if (useStore.getState().doc !== doc) plan();
  }
}

let installed = false;
export function installHistory() {
  if (installed) return;
  installed = true;
  window.addEventListener('pointerdown', () => (pressed = true), true);
  for (const e of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(e, () => (pressed = false), true);
  useStore.subscribe((s, prev) => {
    if (s.doc === prev.doc && s.savedDoc === prev.savedDoc) return;
    if (!s.doc) return;
    const other = fileKey(s) !== fileKey(prev);
    if (other) taken = null;
    if (s.doc !== prev.doc) plan();
    if (hosted) return;
    const h = localSession();
    if (other) h?.start();
    else {
      if (s.doc !== prev.doc) h?.changed();
      if (s.savedDoc !== prev.savedDoc && s.savedDoc === s.doc) h?.saved();
    }
  });
}
