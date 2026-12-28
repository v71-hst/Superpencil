// Version history on disk: ~/.pen-editor/history/<hash of the design's path>/, outside the user's project, so it never
// ends up in git. Each version is the file's own text, gzipped (<id>.json.gz), with a small picture (<id>.jpg) and one
// list for all of them (index.json). When a version is kept is decided in src/editor/historyCore.ts.
// Nothing here writes to the design itself. No VS Code import: tests/history-unit.mjs runs this in plain Node.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as crypto from 'node:crypto';
import { promisify } from 'node:util';
import { CAPS, HistorySession, isPinned, sameAgain, thin, type Caps, type Picture, type Reason, type Version, type VersionStore } from '../src/editor/historyCore';

export const HISTORY_DIR = path.join(os.homedir(), '.pen-editor', 'history');
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const ID = /^[0-9a-z]+-[0-9a-f]+$/;
const DATA = '.json.gz';
const LOCK_STALE_MS = 15_000;
const DAMAGED = 'the file of that version is damaged, so it cannot be opened';

/** Versions removed for their age in one go, and the pause after which none are (the clock may simply be wrong). */
const MOST_BY_AGE = 5;
const JUMP_MS = 7 * 86_400_000;

const pathKey = (file: string) => (process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file));
export const samePath = (a: string, b: string) => pathKey(a) === pathKey(b);

export function historyDirOf(file: string, root = HISTORY_DIR) {
  return path.join(root, crypto.createHash('sha1').update(pathKey(file)).digest('hex').slice(0, 20));
}

const isMissing = (e: any) => e?.code === 'ENOENT' || e?.code === 'ENOTDIR';

/** Virus scanners and backup programs hold a file for a moment: try again shortly. "Not there" is an answer. */
async function patiently<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (isMissing(e) || i >= 8) throw e;
      await sleep(20 * (i + 1));
    }
  }
}

/** Writes beside the target and renames, so another window never reads half a file. */
async function writeWhole(target: string, data: string | Buffer) {
  const tmp = `${target}.${process.pid}-${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmp, data);
  await renameOver(tmp, target);
}

async function renameOver(from: string, to: string) {
  try {
    await patiently(() => fs.promises.rename(from, to));
  } catch (e) {
    await fs.promises.rm(from, { force: true }).catch(() => undefined);
    throw e;
  }
}

/** Whether the file is gone now. */
const erased = (file: string) => patiently(() => fs.promises.rm(file, { force: true })).then(() => true, () => false);

/** The list of versions in a folder; null when there is none or it is damaged. A list that cannot be read now throws. */
async function readIndex(file: string): Promise<{ file: string; versions: Version[] } | null> {
  let text: string;
  try {
    text = await patiently(() => fs.promises.readFile(file, 'utf8'));
  } catch (e) {
    if (isMissing(e)) return null;
    throw new Error('the version history is in use by another program, try again in a moment');
  }
  try {
    const o = JSON.parse(text);
    if (!Array.isArray(o.versions)) return null;
    const versions = o.versions.filter((v: any) => v && ID.test(v.id) && Number.isFinite(v.t)).map((v: any) => ({ ...v, bytes: Number(v.bytes) || 0, hash: String(v.hash ?? '') }));
    return { file: typeof o.file === 'string' ? o.file : '', versions };
  } catch {
    return null;
  }
}

/** The version to compare a new one with: the newest, leaving out any from the future (a clock that was wrong once). */
const latest = (list: Version[], t: number) => list.filter(v => v.t <= t + 300_000).at(-1);

export class DiskStore implements VersionStore<string> {
  dir: string;

  constructor(
    public file: string,
    private readonly root = HISTORY_DIR,
    private readonly caps: Caps = CAPS,
  ) {
    this.dir = historyDirOf(file, root);
  }

  /** The design has another path now. Only while nothing is being stored (HistorySession.inTurn). */
  relocate(file: string) {
    this.file = file;
    this.dir = historyDirOf(file, this.root);
  }

  private at(id: string, ext: string) {
    if (!ID.test(id)) throw new Error('no such version');
    return path.join(this.dir, id + ext);
  }

  async list(): Promise<Version[]> {
    let names: string[];
    try {
      names = await patiently(() => fs.promises.readdir(this.dir));
    } catch (e) {
      if (isMissing(e)) return [];
      throw new Error('the version history is in use by another program, try again in a moment');
    }
    const stored = new Set(names.filter(n => n.endsWith(DATA)).map(n => n.slice(0, -DATA.length)).filter(id => ID.test(id)));
    const index = (await readIndex(path.join(this.dir, 'index.json'))) ?? (await readIndex(path.join(this.dir, 'index.bak.json')));
    const list = (index?.versions ?? []).filter(v => stored.has(v.id));
    // Versions the list does not know (it was damaged, or a crash came before it was written): their ids start with the time.
    const known = new Set(list.map(v => v.id));
    for (const id of stored) {
      if (known.has(id)) continue;
      const size = (await fs.promises.stat(this.at(id, DATA)).catch(() => null))?.size ?? 0;
      list.push({ id, t: parseInt(id.split('-')[0], 36), reason: 'found', hash: '', bytes: size, ...(names.includes(`${id}.jpg`) ? { pic: 'the design' } : {}) });
    }
    return list.sort((a, b) => a.t - b.t);
  }

  async add(text: string, reason: Reason, opts: { name?: string; picture?: Picture; t?: number } = {}): Promise<Version> {
    const hash = crypto.createHash('sha1').update(text).digest('hex');
    const t = opts.t ?? Date.now();
    const again = async (list: Version[]) => {
      const last = latest(list, t);
      if (last?.hash !== hash || !(await this.intact(last.id))) return null;
      const next = sameAgain(last, reason, opts.name, t);
      if (next) await this.write(list.map(v => (v === last ? next : v)));
      return next ?? last;
    };
    // Usually nothing changed since the last one: found out before compressing anything.
    if (latest(await this.list(), t)?.hash === hash) {
      const v = await this.locked(async () => again(await this.list()));
      if (v) return v;
    }
    await fs.promises.mkdir(this.dir, { recursive: true });
    const id = `${t.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const data = await gzip(text);
    const tmp = path.join(this.dir, `${id}.new.tmp`);
    await fs.promises.writeFile(tmp, data);
    return this.locked(async () => {
      let list: Version[];
      try {
        list = await this.list();
        const twin = await again(list); // another window of this design kept the same thing meanwhile
        if (twin) {
          await erased(tmp);
          return twin;
        }
      } catch (e) {
        await erased(tmp);
        throw e;
      }
      await renameOver(tmp, this.at(id, DATA));
      const v: Version = { id, t, reason, hash, bytes: data.length, ...(opts.name ? { name: opts.name } : {}) };
      if (opts.picture) await this.writePicture(v, opts.picture).catch(() => undefined);
      const jumped = Date.now() - (latest(list, t)?.t ?? 0) > JUMP_MS;
      list = [...list, v].sort((a, b) => a.t - b.t);
      try {
        await this.write(list);
      } catch (e) {
        // Not in the list: it would come back later as a version nobody asked for.
        await this.erase(id);
        throw e;
      }
      const gone = new Set(thin(list, Math.max(t, Date.now()), this.caps, jumped ? 0 : MOST_BY_AGE).filter(x => x !== id));
      if (gone.size) {
        // One that cannot be deleted right now stays in the list, for the next time.
        for (const x of gone) if (!(await this.erase(x))) gone.delete(x);
        await this.write(list.filter(x => !gone.has(x.id))).catch(() => undefined);
      }
      await this.tidy();
      return v;
    });
  }

  async read(id: string): Promise<string> {
    const file = this.at(id, DATA);
    let data: Buffer;
    try {
      data = await patiently(() => fs.promises.readFile(file));
    } catch (e) {
      throw new Error(isMissing(e) ? 'that version is no longer there' : 'that version is in use by another program, try again in a moment');
    }
    try {
      return (await gunzip(data)).toString('utf8');
    } catch {
      throw new Error(DAMAGED);
    }
  }

  /** Whether a version can still be read back; only a file that is damaged or gone says no. */
  private async intact(id: string) {
    return this.read(id).then(
      () => true,
      e => e.message !== DAMAGED && !/no longer there/.test(e.message),
    );
  }

  async picture(id: string): Promise<string | null> {
    const b = await fs.promises.readFile(this.at(id, '.jpg')).catch(() => null);
    return b && `data:image/jpeg;base64,${b.toString('base64')}`;
  }

  async setPicture(id: string, picture: Picture) {
    await this.change(id, v => this.writePicture(v, picture));
  }

  async rename(id: string, name: string) {
    await this.change(id, v => {
      const n = name.trim().slice(0, 80);
      if (n) v.name = n;
      else delete v.name;
    });
  }

  async remove(id: string) {
    this.at(id, DATA);
    await this.locked(async () => {
      if (!(await this.erase(id))) throw new Error('that version is in use by another program, try again in a moment');
      await this.write((await this.list()).filter(v => v.id !== id));
    });
  }

  private async writePicture(v: Version, picture: Picture) {
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(picture.dataUrl);
    if (!m) return;
    const b = Buffer.from(m[1], 'base64');
    await writeWhole(this.at(v.id, '.jpg'), b);
    v.pic = picture.of.slice(0, 60) || 'the design';
    v.bytes += b.length;
  }

  private async change(id: string, fn: (v: Version) => unknown) {
    await this.locked(async () => {
      const list = await this.list();
      const v = list.find(x => x.id === id);
      if (!v) return;
      await fn(v);
      await this.write(list);
    });
  }

  private async write(list: Version[]) {
    const index = path.join(this.dir, 'index.json');
    // Only a list that can be read replaces the spare copy.
    if (await readIndex(index)) await fs.promises.copyFile(index, path.join(this.dir, 'index.bak.json')).catch(() => undefined);
    await writeWhole(index, JSON.stringify({ file: this.file, versions: list }, null, 1));
  }

  /** Deletes a version's files; false when it is still there. */
  private async erase(id: string) {
    if (!(await erased(this.at(id, DATA)))) return false;
    await erased(this.at(id, '.jpg'));
    return true;
  }

  /** What a crash left half written, and pictures without their version. Never a version: `list` finds those again. */
  private async tidy() {
    const names = await fs.promises.readdir(this.dir).catch(() => [] as string[]);
    const stored = new Set(names);
    for (const n of names) {
      if (!n.endsWith('.tmp') && !(n.endsWith('.jpg') && !stored.has(n.slice(0, -4) + DATA))) continue;
      const f = path.join(this.dir, n);
      const st = await fs.promises.stat(f).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 3_600_000) await erased(f);
    }
  }

  /** Takes over the versions kept for another path; both lists become one. */
  async absorb(from: DiskStore) {
    if (from.dir === this.dir || !fs.existsSync(from.dir)) return;
    await this.locked(() =>
      from.locked(async () => {
        const theirs = await from.list();
        const mine = await this.list();
        for (const v of theirs) {
          await fs.promises.rename(from.at(v.id, '.jpg'), this.at(v.id, '.jpg')).catch(() => undefined);
          await patiently(() => fs.promises.rename(from.at(v.id, DATA), this.at(v.id, DATA)));
        }
        await this.write([...mine, ...theirs].sort((a, b) => a.t - b.t));
        // Only its lists and leftovers are in there now.
        for (const n of await fs.promises.readdir(from.dir).catch(() => [] as string[])) if (n !== 'lock') await erased(path.join(from.dir, n));
      }),
    );
    await fs.promises.rmdir(from.dir).catch(() => undefined);
  }

  /** One change at a time, across every VS Code window that has the design open. */
  private async locked<T>(fn: () => Promise<T>): Promise<T> {
    const lock = path.join(this.dir, 'lock');
    await fs.promises.mkdir(this.dir, { recursive: true });
    for (let i = 0; ; i++) {
      try {
        await (await fs.promises.open(lock, 'wx')).close();
        break;
      } catch (e: any) {
        if (e?.code !== 'EEXIST' && e?.code !== 'EPERM' && e?.code !== 'EBUSY') throw e;
        const st = await fs.promises.stat(lock).catch(() => null);
        // Left behind by a window that crashed (from the future: the clock was wrong then, or is now).
        if (st && Math.abs(Date.now() - st.mtimeMs) > LOCK_STALE_MS) await fs.promises.rm(lock, { force: true }).catch(() => undefined);
        else if (i > 400) throw new Error('the version history is busy in another window');
        await sleep(20 + Math.random() * 40);
      }
    }
    try {
      return await fn();
    } finally {
      await fs.promises.rm(lock, { force: true }).catch(() => undefined);
    }
  }
}

/**
 * A design, or a folder with designs in it, was renamed or moved inside VS Code: the versions go along. A name that
 * was used before may have versions of its own: then both are kept, in one list.
 */
export function moveHistory(from: string, to: string, root = HISTORY_DIR): Promise<void> {
  // One after another: a second rename may be about the name the first one gave.
  moving = moving.then(() => move(from, to, root)).catch(e => console.error('[pen-editor] version history could not follow a renamed design:', e));
  return moving;
}
let moving: Promise<void> = Promise.resolve();

async function move(from: string, to: string, root: string) {
  const inside = pathKey(from) + path.sep;
  const moves = new Map<string, string>([[pathKey(from), path.resolve(from)]]);
  for (const n of await fs.promises.readdir(root).catch(() => [] as string[])) {
    const file = (await readIndex(path.join(root, n, 'index.json')).catch(() => null))?.file;
    if (file && pathKey(file).startsWith(inside)) moves.set(pathKey(file), path.resolve(file));
  }
  // Designs that are open and have nothing stored yet.
  for (const h of live) if (h.root === root && pathKey(h.store.file).startsWith(inside)) moves.set(pathKey(h.store.file), path.resolve(h.store.file));
  for (const [key, old] of moves) {
    const next = path.join(path.resolve(to), path.relative(path.resolve(from), old));
    const work = async () => {
      const store = new DiskStore(next, root);
      await store.absorb(new DiskStore(old, root));
    };
    // The tab may still be open under the old name with a version on its way: in turn, and to the new place after.
    const h = [...live].find(x => x.root === root && pathKey(x.store.file) === key);
    await (h
      ? h.session.inTurn(async () => {
          h.store.relocate(next);
          await work();
        })
      : work()
    ).catch(e => console.error('[pen-editor] version history could not follow a renamed design:', e));
  }
}

const GONE_MS = 365 * 86_400_000;

/**
 * Versions of designs deleted a year ago are deleted, unless one of them was named or saved by hand. A design counts as
 * deleted only when its folder is there and it is not: a drive that is not plugged in or a server that is off is not.
 */
export async function sweepHistory(root = HISTORY_DIR, now = Date.now()) {
  for (const n of await fs.promises.readdir(root).catch(() => [] as string[])) {
    const index = await readIndex(path.join(root, n, 'index.json')).catch(() => null);
    if (!index?.file || index.versions.some(isPinned) || now - Math.max(0, ...index.versions.map(v => v.t)) <= GONE_MS) continue;
    const gone = await fs.promises.stat(index.file).then(
      () => false,
      e => e?.code === 'ENOENT',
    );
    if (!gone || !(await fs.promises.stat(path.dirname(index.file)).then(s => s.isDirectory(), () => false))) continue;
    await fs.promises.rm(path.join(root, n), { recursive: true, force: true }).catch(() => undefined);
  }
}

// ---------- the open designs ----------

type Doc = { uri: { scheme: string; fsPath: string }; version: number; getText(): string };

const writes = new WeakMap<object, Promise<unknown>>();

/** Resolves when the edits the editor sent so far are in the document. */
export const settled = (doc: object): Promise<unknown> => writes.get(doc) ?? Promise.resolve();

/** Puts the editor's edits into the document one after another. */
export function writeInOrder(doc: object, fn: () => Promise<unknown>) {
  const run = settled(doc).then(fn);
  writes.set(doc, run.catch(() => undefined));
  return run;
}

export class DesignHistory {
  readonly store: DiskStore;
  readonly session: HistorySession<string>;

  constructor(
    doc: Doc,
    readonly root = HISTORY_DIR,
  ) {
    this.store = new DiskStore(doc.uri.fsPath, root);
    this.session = new HistorySession<string>({ rev: () => doc.version, content: () => doc.getText() }, this.store, { onError: e => console.error('[pen-editor] version history:', e) });
  }

  /** Requests from the editor's Version history window (src/editor/history.ts). */
  async handle(m: any): Promise<any> {
    if (m.op === 'setPicture') return this.session.picture({ dataUrl: String(m.dataUrl), of: String(m.of ?? '') });
    // Before an AI's edit: the text is taken now and stored later, so the edit does not wait.
    if (m.op === 'beforeAi') return this.session.beforeAi();
    if (m.op === 'keep' || m.op === 'beforeRestore') {
      const v = await (m.op === 'keep' ? this.session.keepNow(String(m.name ?? '').trim().slice(0, 80) || undefined) : this.session.beforeRestore());
      if (!v) throw new Error('the version could not be written to disk');
      return v;
    }
    await this.session.idle();
    const id = String(m.version ?? '');
    if (m.op === 'list') return this.store.list();
    if (m.op === 'text') return this.store.read(id);
    if (m.op === 'picture') return this.store.picture(id);
    if (m.op === 'rename') return this.store.rename(id, String(m.name ?? ''));
    if (m.op === 'remove') return this.store.remove(id);
    throw new Error(`unknown history request ${m.op}`);
  }

  async close() {
    await this.session.close();
    live.delete(this);
  }
}

const open = new WeakMap<object, DesignHistory>();
const live = new Set<DesignHistory>();

/** The history of an open design; null for one that is not a file on disk (an old revision in a git view). */
export function historyOf(doc: Doc): DesignHistory | null {
  if (doc.uri.scheme !== 'file') return null;
  let h = open.get(doc);
  if (!h) open.set(doc, (h = new DesignHistory(doc)));
  live.add(h);
  return h;
}

/** VS Code is closing: what is not kept yet is kept now. */
export async function closeHistories() {
  await moving;
  await Promise.all([...live].map(h => h.close().catch(() => undefined)));
}
