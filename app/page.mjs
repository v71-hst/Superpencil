// Puts the app's page into ~/.pen-editor/app-page, where the owner's copy of the app finds it (app/core/src/live_page.rs):
// a change to anything in src/ or app.html is there the next time the app comes to the front, without an installer.
// Changes to app/ (Rust) and to the MCP server still need one.
//
//   npm run app:page                 build it and put it there
//   npm run app:page -- --as-built   put dist/app there as it is
//   npm run app:page -- --back       the build before this one again
//   npm run app:page -- --off        the page inside the app again
//
// --to <folder> uses another folder (tests).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KEEP = 3;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/^[a-z]:/, d => d.toUpperCase()); // Vite fails on c:\
const args = process.argv.slice(2), has = a => args.includes(a);
const to = has('--to') ? path.resolve(args[args.indexOf('--to') + 1]) : path.join(os.homedir(), '.pen-editor', 'app-page');
const info = path.join(to, 'page.json');
const now = (() => {
  try {
    return JSON.parse(fs.readFileSync(info, 'utf8'));
  } catch {
    return null;
  }
})();
/** The app may be reading it: replaced in one go. */
const write = v => {
  fs.writeFileSync(info + '.new', JSON.stringify(v, null, 1));
  fs.renameSync(info + '.new', info);
};
const host = Number(/pub const HOST: u64 = (\d+)/.exec(fs.readFileSync(path.join(root, 'app/core/src/live_page.rs'), 'utf8'))[1]);

if (has('--off')) {
  fs.rmSync(info, { force: true });
  console.log('The app shows the page it was installed with.');
} else if (has('--back')) {
  const dir = now?.keep.find(d => d !== now.dir && fs.existsSync(path.join(to, d, 'app.html')));
  if (!dir) {
    console.error('There is no build before this one.');
    process.exit(1);
  }
  write({ ...now, dir, made: Date.now() });
  console.log('Back to the build', dir);
} else {
  if (!has('--as-built')) {
    const r = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '-c', 'vite.app.config.ts', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
    if (r.status) process.exit(r.status);
  }
  const made = Date.now(), dir = new Date(made).toISOString().slice(0, 23).replace(/\D/g, '');
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(path.join(root, 'dist/app'), path.join(to, dir), { recursive: true });
  const keep = [dir, ...(now ? [now.dir, ...now.keep] : [])].filter((d, i, all) => all.indexOf(d) === i && /^\d{17}$/.test(d)).slice(0, KEEP);
  write({ dir, host, made, keep });
  for (const d of fs.readdirSync(to)) if (/^\d{17}$/.test(d) && !keep.includes(d)) fs.rmSync(path.join(to, d), { recursive: true, force: true });
  console.log(`The page is in ${path.join(to, dir)}. The app shows it when it comes to the front.`);
}
