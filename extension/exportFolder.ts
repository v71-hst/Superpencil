// Writing exported pictures into a folder, one file at a time (Export everything, and export_node with several layers).
// The page only ever sends names relative to the folder: the folder itself comes from the system dialog and is
// remembered by the extension. Names are checked here again, whatever the page did with them, and nothing is written
// through a link that leads out of the folder. No vscode import: tests/export-unit.mjs runs this file in node.
import * as fs from 'node:fs';
import * as path from 'node:path';

const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i;
const TYPES = /\.(png|jpg|svg|html|json)$/i;

/** The parts of a relative path ("Icons/Shop@2x.png"), or null when any of it is not a plain, safe name. */
export function safeParts(rel: unknown): string[] | null {
  if (typeof rel !== 'string' || !rel || rel.length > 400) return null;
  const parts = rel.split('/');
  if (parts.length > 8) return null;
  for (const p of parts) {
    if (!p || p.length > 200 || p === '.' || p === '..') return null;
    // Separators and drive letters, what Windows does not allow, and names it would quietly change or give to a device.
    if (/[\\:*?"<>|\u0000-\u001f\u007f]/.test(p) || /[. ]$/.test(p) || RESERVED.test(p)) return null;
  }
  return parts;
}

/** Where `rel` goes inside `folder`, or null: a bad name, or a link on the way that could lead somewhere else. */
export function placeIn(folder: string, rel: unknown): string | null {
  const parts = safeParts(rel);
  if (!parts || !path.isAbsolute(folder)) return null;
  const root = path.resolve(folder);
  let at = root;
  for (const p of parts) {
    at = path.join(at, p);
    if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
  }
  const inside = path.relative(root, at);
  return inside && !inside.startsWith('..') && !path.isAbsolute(inside) ? at : null;
}

export function isFolder(p: string | undefined): p is string {
  try {
    return !!p && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Which of these files are already in the folder. */
export function existingIn(folder: string, rels: unknown): string[] {
  return (Array.isArray(rels) ? rels.slice(0, 20000) : []).filter(r => {
    const at = placeIn(folder, r);
    return !!at && fs.existsSync(at);
  });
}

export type WriteResult = { ok: true; path: string } | { exists: true } | { error: string; /** Every other file would fail too. */ stop?: boolean };

/** Files written here lately, and whether they were there before (the editor's file watcher asks). */
const made = new Map<string, { at: number; replaced: boolean }>();
const keyOf = (p: string) => path.resolve(p).toLowerCase();

/** 'new': no design can be showing it yet. 'replaced': one may, but the rest of the export may still be coming. */
export function recentExport(file: string): 'new' | 'replaced' | null {
  const m = made.get(keyOf(file));
  return m && Date.now() - m.at < 10_000 ? (m.replaced ? 'replaced' : 'new') : null;
}

export function writeExport(folder: string, rel: unknown, data: Buffer, overwrite: boolean): WriteResult {
  if (!isFolder(folder)) return { error: 'The folder is not there any more. Pick it again.', stop: true };
  const at = placeIn(folder, rel);
  if (!at || !TYPES.test(at)) return { error: 'This file name is not allowed.' };
  try {
    const is = fs.statSync(at, { throwIfNoEntry: false });
    if (is?.isDirectory()) return { error: 'A folder with this name is in the way.' };
    if (is && !overwrite) return { exists: true };
    const now = Date.now();
    for (const [k, m] of made) if (now - m.at > 10_000) made.delete(k);
    made.set(keyOf(at), { at: now, replaced: !!is });
    fs.mkdirSync(path.dirname(at), { recursive: true });
    // 'wx': should the file have appeared since the check, it is not replaced without being asked.
    fs.writeFileSync(at, data, { flag: is ? 'w' : 'wx' });
    return { ok: true, path: at };
  } catch (e: any) {
    if (e?.code === 'EEXIST') return { exists: true };
    if (e?.code === 'ENOSPC') return { error: 'The disk is full.', stop: true };
    if (e?.code === 'EACCES' || e?.code === 'EPERM' || e?.code === 'EBUSY') return { error: 'The file could not be written: it is open in another program, or the folder is protected.' };
    return { error: `The file could not be written (${e?.code ?? e?.message ?? e}).` };
  }
}

/** The folder of each design, the ones picked last (a design's own entry moves to the end). */
export function rememberFolder(all: Record<string, string>, design: string, folder: string): Record<string, string> {
  const rest = Object.entries(all).filter(([k]) => k !== design);
  return Object.fromEntries([...rest.slice(-99), [design, folder]]);
}
