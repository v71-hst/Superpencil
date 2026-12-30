// The pictures on the system clipboard, for pasting into a design. The editor's page asks its own clipboard first
// (src/editor/pictures.ts); this is for what the page is not given: picture files copied in Explorer or Finder, and a
// clipboard the page may not read. Reads only: nothing here changes the clipboard.
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type ClipPicture = { name: string; dataUrl: string };

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif', '.svg': 'image/svg+xml' };
const MAX_FILES = 20;
const MAX_BYTES = 40 * 1024 * 1024;

const exec = (file: string, args: string[], binary = false) =>
  new Promise<{ ok: boolean; out: Buffer }>(resolve =>
    execFile(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: MAX_BYTES * 2, encoding: 'buffer' }, (err, stdout) => resolve({ ok: !err, out: binary || !err ? Buffer.from(stdout) : Buffer.alloc(0) })),
  );

/**
 * Prints "files" and the copied files' paths, or "image" after writing the copied picture to `target`, or "none".
 * `data` is where the clipboard comes from (a test hands in its own).
 */
export function windowsScript(target: string, data = '[System.Windows.Forms.Clipboard]::GetDataObject()'): string {
  return [
    `$ErrorActionPreference='Stop'`,
    `[Console]::OutputEncoding=[Text.Encoding]::UTF8`,
    `Add-Type -AssemblyName System.Windows.Forms`,
    `Add-Type -AssemblyName System.Drawing`,
    `$to='${target.replace(/'/g, "''")}'`,
    `$d=${data}`,
    `if($null -eq $d){'none';exit}`,
    `if($d.GetDataPresent('FileDrop')){'files';$d.GetData('FileDrop')|ForEach-Object{[string]$_};exit}`,
    // The PNG some programs add keeps see-through parts; the plain bitmap does not.
    `if($d.GetDataPresent('PNG')){$s=$d.GetData('PNG');if($s -is [IO.MemoryStream]){[IO.File]::WriteAllBytes($to,$s.ToArray());'image';exit}}`,
    `$b=$d.GetData('Bitmap',$true)`,
    `if($b -is [System.Drawing.Image]){$b.Save($to,[System.Drawing.Imaging.ImageFormat]::Png);'image';exit}`,
    `'none'`,
  ].join(';');
}

const readPicture = (file: string, name = path.basename(file)): ClipPicture | null => {
  const type = TYPES[path.extname(file).toLowerCase()];
  try {
    const st = type ? fs.statSync(file) : null;
    if (!st?.isFile() || !st.size || st.size > MAX_BYTES) return null;
    return { name, dataUrl: `data:${type};base64,${fs.readFileSync(file).toString('base64')}` };
  } catch {
    return null;
  }
};

/** Copied files that are pictures, or the copied picture itself; empty when there is neither. */
export async function clipboardPictures(run = exec): Promise<ClipPicture[]> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superpencil-paste-'));
  const target = path.join(dir, 'picture.png');
  const files = (paths: string[]) => paths.slice(0, MAX_FILES).map(p => readPicture(p)).filter((p): p is ClipPicture => !!p);
  const picture = () => {
    const p = readPicture(target, '');
    return p ? [p] : [];
  };
  try {
    if (process.platform === 'win32') {
      const r = await run('powershell', ['-NoProfile', '-NonInteractive', '-STA', '-Command', windowsScript(target)]);
      if (!r.ok) throw new Error('Windows did not hand over the clipboard; try copying the picture again');
      const [kind, ...lines] = r.out.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
      return kind === 'files' ? files(lines) : kind === 'image' ? picture() : [];
    }
    if (process.platform === 'darwin') {
      const file = await run('osascript', ['-e', 'POSIX path of (the clipboard as «class furl»)']);
      const copied = file.ok ? files([file.out.toString('utf8').trim()]) : [];
      if (copied.length) return copied;
      await run('osascript', ['-e', `set f to open for access POSIX file "${target}" with write permission`, '-e', 'write (the clipboard as «class PNGf») to f', '-e', 'close access f']);
      return picture();
    }
    // Linux: whichever of the two clipboard tools is there.
    const read = async (type: string) => {
      const wl = process.env.WAYLAND_DISPLAY ? await run('wl-paste', ['--no-newline', '--type', type], true) : null;
      const r = wl?.ok && wl.out.length ? wl : await run('xclip', ['-selection', 'clipboard', '-t', type, '-o'], true);
      return r.ok ? r.out : Buffer.alloc(0);
    };
    const uris = (await read('text/uri-list')).toString('utf8').split(/\r?\n/).filter(l => l.startsWith('file://'));
    const copied = files(uris.map(u => decodeURIComponent(new URL(u).pathname)));
    if (copied.length) return copied;
    const png = await read('image/png');
    if (png.length) fs.writeFileSync(target, png);
    return picture();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
