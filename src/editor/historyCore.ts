// Version history, the parts that need neither the editor nor VS Code: which versions exist and when one is kept
// (HistorySession), which old ones are let go (thin), and what differs between two versions in plain words (diffDocs).
// Used by the editor (history.ts) and by the extension, which keeps the versions on disk (extension/history.ts).
import type { PenDoc, PenNode } from '../model/types';

/** Why a version was kept. 'found': its entry was lost (a damaged list) and only the file was left. */
export type Reason = 'opened' | 'ai' | 'saved' | 'auto' | 'restore' | 'manual' | 'found';
export type Version = {
  id: string;
  t: number;
  reason: Reason;
  /** A name from the user. A version with a name is never cleared out. */
  name?: string;
  hash: string;
  /** Room it takes on disk (its picture included). */
  bytes: number;
  /** It has a picture: the name of the screen in it. */
  pic?: string;
};
export type Picture = { dataUrl: string; of: string };

export const REASONS: Record<Reason, string> = {
  opened: 'When you opened it',
  ai: 'Before AI edit',
  saved: 'Saved',
  auto: 'While you worked',
  restore: 'Before restoring',
  manual: 'You kept this',
  found: 'Earlier version',
};
export const titleOf = (v: Pick<Version, 'name' | 'reason'>) => v.name || REASONS[v.reason] || REASONS.found;

/** Kept until the user deletes it: named, or kept by hand. */
export const isPinned = (v: Version) => !!v.name || v.reason === 'manual';

// ---------- clearing out ----------

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export type Caps = { count: number; bytes: number };
export const CAPS: Caps = { count: 200, bytes: 200 * 1024 * 1024 };
/** The newest versions the size limits never touch, however large they are. */
const ALWAYS = 5;

/**
 * The ids to let go of: everything is kept for a day, then one an hour for a week, then one a day. Of an hour (or a
 * day) the version from before the first AI edit stays, since that is the one people come back for; without one, the
 * last. Over the limits, versions closest to their neighbours go first, so a long history gets coarser instead of
 * losing its oldest part. Pinned versions and the newest few always stay.
 */
export function thin(versions: Version[], now: number, caps: Caps = CAPS): string[] {
  const list = [...versions].sort((a, b) => a.t - b.t);
  const gone = new Set<string>();
  const newest = new Set(list.slice(-ALWAYS).map(v => v.id));
  const buckets = new Map<string, Version[]>();
  for (const v of list) {
    const age = now - v.t;
    if (age <= DAY || isPinned(v) || v === list[list.length - 1]) continue;
    const d = new Date(v.t);
    const day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const key = age <= 7 * DAY ? `${day} ${d.getHours()}` : day;
    const b = buckets.get(key);
    if (b) b.push(v);
    else buckets.set(key, [v]);
  }
  for (const b of buckets.values()) {
    const stays = b.find(v => v.reason === 'ai') ?? b[b.length - 1];
    for (const v of b) if (v !== stays) gone.add(v.id);
  }
  const left = list.filter(v => !gone.has(v.id));
  let bytes = left.reduce((a, v) => a + v.bytes, 0);
  while (left.length > caps.count || bytes > caps.bytes) {
    let pick = -1;
    let least = Infinity;
    for (let i = 0; i < left.length; i++) {
      const v = left[i];
      if (isPinned(v) || newest.has(v.id)) continue;
      // How much of the past it alone stands for, against how long ago that was.
      // The oldest goes last of all.
      const score = i ? ((left[i + 1]?.t ?? now) - left[i - 1].t) / (now - v.t + 60_000) : Number.MAX_VALUE;
      if (score < least) {
        least = score;
        pick = i;
      }
    }
    if (pick < 0) break;
    bytes -= left[pick].bytes;
    gone.add(left[pick].id);
    left.splice(pick, 1);
  }
  return [...gone];
}

// ---------- when a version is kept ----------

export interface VersionStore<C> {
  /** Oldest first. */
  list(): Promise<Version[]>;
  /** Keeps a version. The same content as the newest one makes no new entry: that one is returned (see `sameAgain`). */
  add(content: C, reason: Reason, opts?: { name?: string; picture?: Picture; t?: number }): Promise<Version>;
  read(id: string): Promise<C>;
  picture(id: string): Promise<string | null>;
  setPicture(id: string, picture: Picture): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

/**
 * The design has not changed since the newest version, and there is a new reason to keep it. The entry stays one entry,
 * but tells the reason that matters most: "Before AI edit" rather than "Saved". Returns null when nothing changes.
 */
export function sameAgain(last: Version, reason: Reason, name: string | undefined, t: number): Version | null {
  if (reason === 'manual') return { ...last, reason, t, ...(name ? { name } : {}) };
  const weak = last.reason === 'saved' || last.reason === 'auto' || last.reason === 'opened' || last.reason === 'found';
  return weak && !last.name && (reason === 'ai' || reason === 'restore') ? { ...last, reason, t } : null;
}

export const AUTO_MS = 10 * 60_000;
export const BURST_MS = 2 * 60_000;

type Snapshot<C> = { rev: unknown; content: C };

/** One open design: is told what happens to it and decides when to keep a version. Never throws at its callers. */
export class HistorySession<C> {
  private first: Snapshot<C> | null = null;
  private started = false;
  private kept: { rev: unknown; id?: string; pic?: boolean } | null = null;
  private pic: { rev: unknown; picture: Picture } | null = null;
  private lastAi = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  /** `rev`: something that is different whenever the content is, and free to ask for. `content` may be costly. */
  constructor(
    private readonly source: { rev(): unknown; content(): C },
    readonly store: VersionStore<C>,
    private readonly o: { clock?: () => number; autoMs?: number; burstMs?: number; onError?: (e: unknown) => void } = {},
  ) {}

  private now() {
    return this.o.clock?.() ?? Date.now();
  }

  /** The design was opened: remembered, and kept only if it is then changed. */
  start(content?: C) {
    if (this.started) return;
    this.started = true;
    this.first = { rev: this.source.rev(), content: content ?? this.source.content() };
  }

  /** The content changed (called after it did). */
  changed() {
    const f = this.first;
    this.first = null;
    if (f) void this.put(f, 'opened');
    this.timer ??= setTimeout(() => this.keep('auto'), this.o.autoMs ?? AUTO_MS);
  }

  saved() {
    this.keep('saved');
  }

  /** An AI is about to change the design (`at`: the design before it, when it already has). One version per burst. */
  beforeAi(at?: Snapshot<C>) {
    const t = this.now();
    const fresh = t - this.lastAi > (this.o.burstMs ?? BURST_MS);
    this.lastAi = t;
    if (fresh) void this.put(at ?? this.snapshot(), 'ai');
  }

  beforeRestore() {
    return this.put(this.snapshot(), 'restore');
  }

  keepNow(name?: string) {
    return this.put(this.snapshot(), 'manual', name);
  }

  /** A picture of the design as it is now, for the version kept next or just now. */
  picture(picture: Picture) {
    this.pic = { rev: this.source.rev(), picture };
    void this.attach(this.kept);
  }

  /** The design is being closed: keep what is not kept yet. */
  close() {
    if (this.timer) this.keep('auto');
    this.first = null;
    this.started = false;
    return this.idle();
  }

  /** Resolves when everything asked for so far has been stored. */
  async idle() {
    let q: Promise<unknown>;
    do {
      q = this.queue;
      await q;
    } while (q !== this.queue);
  }

  private snapshot(): Snapshot<C> {
    return { rev: this.source.rev(), content: this.source.content() };
  }

  private keep(reason: Reason) {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.kept?.rev === this.source.rev()) return;
    void this.put(this.snapshot(), reason);
  }

  private put(at: Snapshot<C>, reason: Reason, name?: string): Promise<Version | null> {
    if (at.rev === this.source.rev()) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.first?.rev === at.rev) this.first = null;
    const k: NonNullable<typeof this.kept> = { rev: at.rev };
    this.kept = k;
    const picture = this.pic && this.pic.rev === at.rev ? this.pic.picture : undefined;
    const t = this.now();
    const run = this.queue.then(async () => {
      const v = await this.store.add(at.content, reason, { name, picture, t });
      k.id = v.id;
      k.pic = !!v.pic;
      await this.attach(k);
      return v;
    });
    this.queue = run.catch(() => undefined);
    return run.catch(e => {
      if (this.kept === k) this.kept = null;
      this.o.onError?.(e);
      return null;
    });
  }

  private async attach(k: typeof this.kept) {
    if (!k?.id || k.pic || !this.pic || this.pic.rev !== k.rev) return;
    k.pic = true;
    await this.store.setPicture(k.id, this.pic.picture).catch(e => this.o.onError?.(e));
  }
}

// ---------- what differs ----------

export type DocDiff = {
  added: number;
  removed: number;
  changed: number;
  variables: number;
  /** Other parts of the file that differ, in words ("comments", "sections"). */
  other: string[];
  /** The screens (top-level layers) with differences, by name, those in the newer version first. */
  places: string[];
};

const OTHER: Record<string, string> = { comments: 'comments', sections: 'sections', savedViews: 'saved views', themes: 'themes', imports: 'libraries' };

/** Equal as JSON: the order of keys does not matter, and a key set to undefined is a missing one. */
export function same(a: any, b: any, skip?: string): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k in a) if (k !== skip && a[k] !== undefined && !same(a[k], b[k])) return false;
  for (const k in b) if (k !== skip && b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

type Place = { node: PenNode; parent: string; top: string };

function indexOf(doc: PenDoc) {
  const at = new Map<string, Place>();
  const walk = (nodes: PenNode[] | undefined, parent: string, top: string) => {
    if (!Array.isArray(nodes)) return;
    nodes.forEach((n, i) => {
      if (!n || typeof n !== 'object') return;
      const id = n.id ?? `${parent}/${i}`;
      const t = top || String(n.name || (n.type === 'text' && n.content) || 'Unnamed').slice(0, 40);
      if (!at.has(id)) at.set(id, { node: n, parent, top: t });
      walk(n.children, id, t);
    });
  };
  walk(doc.children, '', '');
  return at;
}

/** What happened between two versions of a design. Layers are matched by id, so a moved layer counts as changed. */
export function diffDocs(from: PenDoc, to: PenDoc): DocDiff {
  const a = indexOf(from);
  const b = indexOf(to);
  const places = new Set<string>();
  const changed = new Set<string>();
  let added = 0;
  let removed = 0;
  for (const [id, n] of b) {
    const o = a.get(id);
    if (!o) added++;
    else if (o.parent !== n.parent || !same(o.node, n.node, 'children')) changed.add(id);
    else continue;
    places.add(n.top);
  }
  // Reordered: the layers both versions have in the same place, listed in a different order. Counts once.
  const order = (at: Map<string, Place>, other: Map<string, Place>, nodes: PenNode[] | undefined, parent: string) =>
    (nodes ?? []).map(n => n?.id).filter(id => id && at.get(id)?.parent === parent && other.get(id)?.parent === parent);
  const reordered = (o: PenNode[] | undefined, n: PenNode[] | undefined, id: string) => o !== n && order(a, b, o, id).join() !== order(b, a, n, id).join();
  for (const [id, n] of b) {
    const o = a.get(id);
    if (!o || changed.has(id) || !reordered(o.node.children, n.node.children, id)) continue;
    changed.add(id);
    places.add(n.top);
  }
  for (const [id, o] of a)
    if (!b.has(id)) {
      removed++;
      places.add(o.top);
    }
  const va = from.variables ?? {};
  const vb = to.variables ?? {};
  const variables = [...new Set([...Object.keys(va), ...Object.keys(vb)])].filter(k => !same(va[k], vb[k])).length;
  const other = new Set<string>();
  for (const k of new Set([...Object.keys(from), ...Object.keys(to)]))
    if (k !== 'children' && k !== 'variables' && !same(from[k], to[k])) other.add(OTHER[k] ?? 'file settings');
  if (reordered(from.children, to.children, '')) other.add('the order of the screens');
  return { added, removed, changed: changed.size, variables, other: [...other], places: [...places] };
}

/** "3 layers added, 1 removed, 5 changed. Also 2 variables and comments." Empty when nothing differs. */
export function describeDiff(d: DocDiff): string {
  const n = (k: number) => k.toLocaleString('en');
  const parts = ([['added', d.added], ['removed', d.removed], ['changed', d.changed]] as const).filter(p => p[1]).map(([w, k], i) => `${n(k)} ${i ? '' : k === 1 ? 'layer ' : 'layers '}${w}`);
  const also = [...(d.variables ? [`${n(d.variables)} variable${d.variables === 1 ? '' : 's'}`] : []), ...d.other];
  const and = also.length > 1 ? `${also.slice(0, -1).join(', ')} and ${also[also.length - 1]}` : (also[0] ?? '');
  if (!parts.length) return and ? `Changed: ${and}` : '';
  return parts.join(', ') + (and ? `. Also changed: ${and}` : '');
}
