// app/page.mjs, which puts the app's page into a folder for the owner's copy: into a temporary folder, with a small page
// instead of a build. That the app reads it right is tested in app/core/tests/live_page.rs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checker } from './bundle.mjs';

const { ok, same, done } = checker();
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'superpen-page-')), to = path.join(tmp, 'app-page');
// The script takes dist/app of its own repository: a small one.
for (const f of ['app/page.mjs', 'app/core/src/live_page.rs']) fs.mkdirSync(path.join(tmp, path.dirname(f)), { recursive: true }), fs.copyFileSync(path.join(root, f), path.join(tmp, f));
const page = text => (fs.mkdirSync(path.join(tmp, 'dist/app/assets'), { recursive: true }), fs.writeFileSync(path.join(tmp, 'dist/app/app.html'), text));
const run = (...a) => spawnSync(process.execPath, [path.join(tmp, 'app/page.mjs'), '--to', to, ...a], { encoding: 'utf8' });
const info = () => JSON.parse(fs.readFileSync(path.join(to, 'page.json'), 'utf8')), shown = () => fs.readFileSync(path.join(to, info().dir, 'app.html'), 'utf8');

page('one');
const r = run('--as-built');
ok('the page is put there', r.status === 0 && shown() === 'one' && info().host >= 1 && Math.abs(info().made - Date.now()) < 20_000, r.stderr);
for (const t of ['two', 'three', 'four']) page(t), run('--as-built');
ok('the newest is shown, three are kept', shown() === 'four' && info().keep.length === 3 && fs.readdirSync(to).length === 4 && info().keep[0] === info().dir, fs.readdirSync(to));
const made = info().made;
run('--back');
ok('one back, and that counts as new', shown() === 'three' && info().made > made && info().keep.length === 3);
run('--off');
ok('off: the page inside the app', !fs.existsSync(path.join(to, 'page.json')));
ok('nothing to go back to is said', run('--back').status === 1);
ok('nothing half written is left', same(fs.readdirSync(to).filter(f => f.endsWith('.new')), []));

// app/mine.mjs: an installer for the owner's copy (app/core/src/update.rs reads it)
fs.copyFileSync(path.join(root, 'app/mine.mjs'), path.join(tmp, 'app/mine.mjs'));
const setup = path.join(tmp, 'app-setup'), exe = path.join(tmp, 'made.exe');
fs.writeFileSync(exe, 'abc');
const mine = version => (fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ version })), spawnSync(process.execPath, [path.join(tmp, 'app/mine.mjs'), '--file', exe, '--to', setup], { encoding: 'utf8' }));
mine('3.1.0');
const m = mine('3.2.0');
ok('an installer: put there with its sum, the one before it is gone', m.status === 0 && same(fs.readdirSync(setup).sort(), ['Superpencil_3.2.0_mine_setup.exe', 'setup.json']) && same(JSON.parse(fs.readFileSync(path.join(setup, 'setup.json'), 'utf8')), { version: '3.2.0', file: 'Superpencil_3.2.0_mine_setup.exe', sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }), m.stderr);
fs.rmSync(tmp, { recursive: true, force: true });
done();
