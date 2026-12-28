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

export function historyDirOf(file: string, root = HISTORY_DIR) {
  const p = path.resolve(file);
  return path.join(root, crypto.createHash('sha1').update(process.platform === 'win32' ? p.toLowerCase() : p).digest('hex').slice(0, 20));
}

/** Writes beside the target and renames, so another window never reads half a file. */
async function writeWhole(target: string, data: string | Buffer) {
  const tmp = `${target}.${process.pid}-${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmp, data);
  await renameOver(tmp, target);
}

/** Windows refuses to replace a file while someone is reading it: try again shortly. */
async function renameOver(from: string, to: string) {
  for (let i = 0; ; i++) {
    try {
      return await fs.promises.rename(from, to);
    } catch (e) {
      if (i >= 8) {
        await fs.promises.rm(from, { force: true });
        throw e;
      }
      await sleep(20 * (i + 1));
    }
  }
}

function parseIndex(file: string): Version[] | null {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8')).versions;
    if (!Array.isArray(list)) return null;
    return list.filter(v => v && ID.test(v.id) && Number.isFinite(v.t)).map(v => ({ ...v, bytes: Number(v.bytes) || 0, hash: String(v.hash ?? '') }));
  } catch {
    return null;
  }
}

export class DiskStore implements VersionStore<string> {
  readonly dir: string;

  constructor(
    readonly file: string,
    private readonly root = HISTORY_DIR,
    private readonly caps: Caps = CAPS,
  ) {
    this.dir = historyDirOf(file, root);
  }

  private at(id: string, ext: string) {
    if (!ID.test(id)) throw new Error('no such version');
    return path.join(this.dir, id + ext);
  }

  async list(): Promise<Version[]> {
    let names: string[];
    try {
      names = await fs.promises.readdir(this.dir);
    } catch {
      return [];
    }
    const stored = new Set(names.filter(n => n.endsWith(DATA)).map(n => n.slice(0, -DATA.length)).filter(id => ID.test(id)));
    const index = parseIndex(path.join(this.dir, 'index.json'));
    const list = (index ?? parseIndex(path.join(this.dir, 'index.bak.json')) ?? []).filter(v => stored.has(v.id));
    if (!index) {
      // The list is damaged or gone: the copy from before the last change, plus whatever files it does not know. Ids start with the time.
      const known = new Set(list.map(v => v.id));
      for (const id of stored) {
        if (known.has(id)) continue;
        const size = (await fs.promises.stat(this.at(id, DATA)).catch(() => null))?.size ?? 0;
        list.push({ id, t: parseInt(id.split('-')[0], 36), reason: 'found', hash: '', bytes: size, ...(names.includes(`${id}.jpg`) ? { pic: 'the design' } : {}) });
      }
    }
    return list.sort((a, b) => a.t - b.t);
  }

  async add(text: string, reason: Reason, opts: { name?: string; picture?: Picture; t?: number } = {}): Promise<Version> {
    const hash = crypto.createHash('sha1').update(text).digest('hex');
    const t = opts.t ?? Date.now();
    const again = async (list: Version[]) => {
      const last = list[list.length - 1];
      if (last?.hash !== hash) return null;
      const next = sameAgain(last, reason, opts.name, t);
      if (next) await this.write(list.map(v => (v === last ? next : v)));
      return next ?? last;
    };
    // Usually nothing changed since the last one: found out before compressing anything.
    if ((await this.list()).at(-1)?.hash === hash) {
      const v = await this.locked(async () => again(await this.list()));
      if (v) return v;
    }
    await fs.promises.mkdir(this.dir, { recursive: true });
    const id = `${t.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const data = await gzip(text);
    const tmp = path.join(this.dir, `${id}.new.tmp`);
    await fs.promises.writeFile(tmp, data);
    return this.locked(async () => {
      const list = await this.list();
      const twin = await again(list); // another window of this design kept the same thing meanwhile
      if (twin) {
        await fs.promises.rm(tmp, { force: true });
        return twin;
      }
      await renameOver(tmp, this.at(id, DATA));
      const v: Version = { id, t, reason, hash, bytes: data.length, ...(opts.name ? { name: opts.name } : {}) };
      if (opts.picture) await this.writePicture(v, opts.picture).catch(() => undefined);
      list.push(v);
      const gone = new Set(thin(list, Math.max(t, Date.now()), this.caps));
      const stay = list.filter(x => !gone.has(x.id));
      await this.write(stay);
      for (const x of gone) await this.erase(x);
      await this.tidy(new Set(stay.map(x => x.id)));
      return v;
    });
  }

  async read(id: string): Promise<string> {
    let data: Buffer;
    try {
      data = await fs.promises.readFile(this.at(id, DATA));
    } catch {
      throw new Error('that version is no longer there');
    }
    return (await gunzip(data)).toString('utf8');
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
      await this.write((await this.list()).filter(v => v.id !== id));
      await this.erase(id);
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
    if (parseIndex(index)) await fs.promises.copyFile(index, path.join(this.dir, 'index.bak.json')).catch(() => undefined);
    await writeWhole(index, JSON.stringify({ file: this.file, versions: list }, null, 1));
  }

  private async erase(id: string) {
    for (const ext of [DATA, '.jpg']) await fs.promises.rm(this.at(id, ext), { force: true }).catch(() => undefined);
  }

  /** Files a crash left half written, or written but not listed. */
  private async tidy(known: Set<string>) {
    for (const n of await fs.promises.readdir(this.dir).catch(() => [])) {
      if (!n.endsWith('.tmp') && (!/\.(json\.gz|jpg)$/.test(n) || known.has(n.split('.')[0]))) continue;
      const f = path.join(this.dir, n);
      const st = await fs.promises.stat(f).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 3_600_000) await fs.promises.rm(f, { force: true }).catch(() => undefined);
    }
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
        // Left behind by a window that crashed.
        if (st && Date.now() - st.mtimeMs > LOCK_STALE_MS) await fs.promises.rm(lock, { force: true }).catch(() => undefined);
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

/** A design was renamed or moved inside VS Code: its versions go with it, unless the new place has its own already. */
export async function moveHistory(from: string, to: string, root = HISTORY_DIR) {
  const a = historyDirOf(from, root);
  const b = historyDirOf(to, root);
  if (a === b || !fs.existsSync(a) || fs.existsSync(b)) return;
  await renameOver(a, b);
  const index = path.join(b, 'index.json');
  const list = parseIndex(index);
  if (list) await writeWhole(index, JSON.stringify({ file: to, versions: list }, null, 1));
}

/** Versions of designs that have been gone for three months are deleted, unless one of them was given a name. */
export async function sweepHistory(root = HISTORY_DIR, now = Date.now()) {
  for (const n of await fs.promises.readdir(root).catch(() => [])) {
    const index = path.join(root, n, 'index.json');
    const list = parseIndex(index);
    if (!list) continue;
    let file = '';
    try {
      file = JSON.parse(fs.readFileSync(index, 'utf8')).file;
    } catch {
      /* being written */
    }
    if (typeof file !== 'string' || !file || fs.existsSync(file) || list.some(isPinned)) continue;
    if (now - Math.max(0, ...list.map(v => v.t)) > 90 * 86_400_000) await fs.promises.rm(path.join(root, n), { recursive: true, force: true }).catch(() => undefined);
  }
}

// ---------- the open designs ----------

type Doc = { uri: { scheme: string; fsPath: string }; version: number; getText(): string };

export class DesignHistory {
  readonly store: DiskStore;
  readonly session: HistorySession<string>;

  constructor(doc: Doc, root = HISTORY_DIR) {
    this.store = new DiskStore(doc.uri.fsPath, root);
    this.session = new HistorySession<string>({ rev: () => doc.version, content: () => doc.getText() }, this.store, { onError: e => console.error('[pen-editor] version history:', e) });
  }

  /** Requests from the editor's Version history window (src/editor/history.ts). */
  async handle(m: any): Promise<any> {
    if (m.op === 'setPicture') return this.session.picture({ dataUrl: String(m.dataUrl), of: String(m.of ?? '') });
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
}

const open = new WeakMap<object, DesignHistory>();

/** The history of an open design; null for one that is not a file on disk (an old revision in a git view). */
export function historyOf(doc: Doc): DesignHistory | null {
  if (doc.uri.scheme !== 'file') return null;
  let h = open.get(doc);
  if (!h) open.set(doc, (h = new DesignHistory(doc)));
  return h;
}
