// Builds the owner's copy (its page can come from a folder, app/core/src/live_page.rs) and puts its installer where that
// copy looks for a newer version of itself: ~/.pen-editor/app-setup. The app then offers it, and "Update now" installs it.
// Needed for changes to app/ (Rust) and to the MCP server; for everything else `npm run app:page` is enough. Raise the
// version in package.json and app/Cargo.toml first: the same version is not offered.
//
//   npm run app:mine                  build it and put it there
//   npm run app:mine -- --file <exe>  put this installer there (made with --features live-page)
//
// --to <folder> uses another folder (tests).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/^[a-z]:/, d => d.toUpperCase()); // Vite fails on c:\
const args = process.argv.slice(2), after = a => (args.includes(a) ? path.resolve(args[args.indexOf(a) + 1]) : null);
const to = after('--to') ?? path.join(os.homedir(), '.pen-editor', 'app-setup');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

let from = after('--file');
if (!from) {
  const r = spawnSync('npm run app:build -- --features live-page', { cwd: root, stdio: 'inherit', shell: true });
  if (r.status) process.exit(r.status);
  from = path.join(root, `app/target/release/bundle/nsis/Superpencil_${version}_x64-setup.exe`);
}
const data = fs.readFileSync(from), file = `Superpencil_${version}_mine_setup.exe`;
fs.mkdirSync(to, { recursive: true });
// The app may look at any moment: the installer first, then what says that it is there.
fs.writeFileSync(path.join(to, file), data);
fs.writeFileSync(path.join(to, 'setup.json.new'), JSON.stringify({ version, file, sha256: createHash('sha256').update(data).digest('hex') }, null, 1));
fs.renameSync(path.join(to, 'setup.json.new'), path.join(to, 'setup.json'));
for (const f of fs.readdirSync(to)) if (/^Superpencil_[\d.]+_mine_setup\.exe$/.test(f) && f !== file) fs.rmSync(path.join(to, f), { force: true });
console.log(`Superpencil ${version} is in ${to}. The owner's copy offers it.`);
