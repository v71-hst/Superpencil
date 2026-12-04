// Pasting layers copied in another design: the files they point at by relative path (pictures, shaders, scripts)
// are copied next to the design they are pasted into, at the same relative path; when a DIFFERENT file is already
// there, under a new name (name-2.png...). Paths that climb out of the source folder land in images/ by name.
// Returns old path -> new path for every reference that changed, and how many files were written.
import * as fs from 'node:fs';
import * as path from 'node:path';

const same = (a: string, b: string) => fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b));

export function copyAssets(sourceDir: string, targetDir: string, paths: string[]): { map: Record<string, string>; copied: number } {
  const map: Record<string, string> = {};
  let copied = 0;
  const from = path.resolve(sourceDir);
  const to = path.resolve(targetDir);
  for (const rel of paths) {
    try {
      const src = path.resolve(from, rel);
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
      const inside = !path.relative(from, src).startsWith('..');
      let relOut = inside ? path.relative(from, src) : path.join('images', path.basename(src));
      let dest = path.join(to, relOut);
      if (path.resolve(src) === path.resolve(dest)) continue;
      if (fs.existsSync(dest) && !same(src, dest)) {
        const ext = path.extname(relOut);
        const base = relOut.slice(0, relOut.length - ext.length);
        let i = 2;
        while (fs.existsSync(path.join(to, `${base}-${i}${ext}`)) && !same(src, path.join(to, `${base}-${i}${ext}`))) i++;
        relOut = `${base}-${i}${ext}`;
        dest = path.join(to, relOut);
      }
      if (!fs.existsSync(dest)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
        copied++;
      }
      const url = './' + relOut.split(path.sep).join('/');
      if (url !== rel) map[rel] = url;
    } catch {
      /* that one keeps its old path */
    }
  }
  return { map, copied };
}
