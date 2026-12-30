// Version history: the app (Rust, app/core/src/history.rs) and the extension (extension/history.ts) use the very same
// folders at the same time. Each writes here and the other reads, then both write at once. All in a temporary folder.
// Usage: node history-rust.mjs   (needs cargo; says so and stops when there is none)
import { build } from 'esbuild';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let cli;
try {
  const out = execFileSync('cargo', ['build', '-p', 'superpencil-core', '--example', 'history_cli', '--message-format=json'], { cwd: path.join(here, '..', 'app'), encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });
  cli = out.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l)).find(m => m.executable && m.target.name === 'history_cli').executable;
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
  console.log('SKIP there is no cargo here');
  process.exit(0);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'superpen-history-rust-'));
const bundled = path.join(tmp, 'history.mjs');
await build({ stdin: { contents: "export * from './extension/history';", resolveDir: path.join(here, '..'), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile: bundled, logLevel: 'error' });
const { DiskStore, historyDirOf } = await import(pathToFileURL(bundled).href);

let failed = 0;
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info !== '' ? `: ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`);
  if (!cond) failed++;
};
const rust = (args, input) => execFileSync(cli, args.map(String), { encoding: 'utf8', input, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] });
const says = args => { try { return rust(args), ''; } catch (e) { return e.stderr; } };
const run = (exe, args) => new Promise(r => spawn(exe, args, { stdio: 'inherit' }).on('exit', r));
const root = path.join(tmp, 'history');
const file = (name, text) => (fs.writeFileSync(path.join(tmp, name), text), path.join(tmp, name));
const PIC = 'data:image/jpeg;base64,' + Buffer.from('a picture').toString('base64');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  // ---------- the folder of a design ----------
  const win = process.platform === 'win32';
  const paths = [
    path.join(tmp, 'a.spen'), 'relative.spen', './x/../y.spen', '../up.spen', '/rooted/a.spen', '/a//b/./c/', '',
    ...['Été.SPEN', 'ΟΔΥΣΣΕΥΣ.spen', 'ΑΣ', 'ΑΣ.Σ', "ΑΣ'Σ", 'İstanbul I ı.pen', 'STRASSE ẞ.spen', '日本 🙂 𐐀.spen', 'dots . .', 'space ', ' lead', 'ǅ ǈ Ω K Å.pen'].map(n => path.join(tmp, n)),
    ...(win ? ['c:/Users\\Me/a.spen', 'C:\\USERS\\me\\A.spen', 'C:\\..\\..\\a.spen', 'C:rel.spen', 'q:rel.spen', 'Q:\\', '\\\\Server\\Share\\Dir\\..\\a.spen', '//server/share/a.spen', '\\\\server\\share', 'C:\\ends with dot.\\con.spen.'] : []),
  ];
  // Every character that has a lower case, thirty to a name.
  const cased = [];
  for (let c = 0x80; c < 0x1ffff; c++) if ((c < 0xd800 || c > 0xdfff) && String.fromCodePoint(c).toLowerCase() !== String.fromCodePoint(c)) cased.push(String.fromCodePoint(c));
  for (let i = 0; i < cased.length; i += 30) paths.push(path.join(tmp, cased.slice(i, i + 30).join('')));
  const theirs = JSON.parse(rust(['dir', root], JSON.stringify(paths)));
  const wrong = paths.filter((p, i) => path.basename(historyDirOf(p, root)) !== theirs[i]);
  ok(`the same folder for ${paths.length} paths, ${cased.length} capitals among them`, wrong.length === 0, wrong.slice(0, 3));

  // ---------- one writes, the other reads ----------
  const design = path.join(tmp, 'My désign.spen');
  const st = new DiskStore(design, root);
  const now = Date.now();
  const texts = ['{\r\n "a": "é 日本 🙂 \u2028 \\u0000"\n}\n', '', 'x'.repeat(300_000), JSON.stringify({ children: Array.from({ length: 5000 }, (_, i) => ({ id: 'r' + i })) }, null, 2)];
  const a = await st.add(texts[0], 'opened', { t: now - 5000, name: 'By "TypeScript" \u0001\t/ é', picture: { dataUrl: PIC, of: 'Home' } });
  const b = rust(['add', root, design, 'saved', file('b.txt', texts[1]), now - 4000]);
  const c = await st.add(texts[2], 'auto', { t: now - 3000 });
  const d = rust(['add', root, design, 'ai', file('d.txt', texts[3]), now - 2000, 'By Rust é', file('pic.txt', PIC)]);
  const ids = [a.id, b, c.id, d];
  const mine = await st.list(), other = JSON.parse(rust(['list', root, design]));
  ok('both see the same list, to the letter', same(mine, other) && same(mine.map(v => v.id), ids), mine.map(v => v.name ?? v.reason));
  ok('both read all of them', (await Promise.all(ids.map(id => st.read(id)))).every((t, i) => t === texts[i]) && ids.every((id, i) => rust(['read', root, design, id]) === texts[i]));
  ok('a picture kept by Rust', (await st.picture(d)) === PIC && mine[3].pic === 'Home');
  const index = path.join(st.dir, 'index.json');
  const before = fs.readFileSync(index, 'utf8');
  ok('the list Rust writes is the one JavaScript would', before === JSON.stringify({ file: design, versions: mine }, null, 1) && JSON.parse(before).file === design);
  ok('the same text again is no new version for either', rust(['add', root, design, 'saved', file('d.txt', texts[3])]) === d && (await st.add(texts[3], 'saved')).id === d && (await st.list()).length === 4);
  const e = await st.add('e', 'saved', { t: now - 1000 });
  ok('nor when the other one kept it: only its reason changes', rust(['add', root, design, 'ai', file('e.txt', 'e'), now]) === e.id && (await st.list()).at(-1).reason === 'ai' && (await st.list()).at(-1).t === now);

  // ---------- damage ----------
  // The 80th character is half an emoji: JavaScript cuts there.
  await st.rename(a.id, 'n'.repeat(79) + '🙂');
  const cut = JSON.parse(rust(['list', root, design]));
  ok('a name JavaScript cut in the middle of an emoji does not cost Rust the list', cut.length === 5 && cut[0].name === 'n'.repeat(79) + '\ufffd' && cut[0].reason === 'opened');
  fs.writeFileSync(index, '{"versions": [{"id"');
  ok('a damaged list: both take the spare copy', same(await st.list(), JSON.parse(rust(['list', root, design]))) && (await st.list()).length === 5);
  fs.rmSync(index);
  fs.rmSync(path.join(st.dir, 'index.bak.json'));
  const found = await st.list();
  ok('no list at all: both find the same versions', same(found, JSON.parse(rust(['list', root, design]))) && found.length === 5 && found.every(v => v.reason === 'found'));
  const gz = path.join(st.dir, `${e.id}.json.gz`);
  fs.truncateSync(gz, 12);
  const words = async (id) => [await st.read(id).then(() => '', x => x.message), says(['read', root, design, id])];
  for (const id of [e.id, 'abc-ff', '../x']) {
    const [ts, rs] = await words(id);
    ok('the same words', ts === rs && ts !== '', ts);
  }

  // ---------- both at once ----------
  const shared = path.join(tmp, 'shared.spen');
  const child = file('other.mjs', `import { DiskStore } from ${JSON.stringify(pathToFileURL(bundled).href)};
const s = new DiskStore(process.argv[2], process.argv[3]);
for (let i = 0; i < 20; i++) await s.add(process.argv[4] + i, 'auto');`);
  const codes = await Promise.all([
    run(process.execPath, [child, shared, root, 'ts-a']), run(process.execPath, [child, shared, root, 'ts-b']),
    run(cli, ['many', root, shared, 'rs-a', '20']), run(cli, ['many', root, shared, 'rs-b', '20']),
  ]);
  const sh = new DiskStore(shared, root);
  const l = await sh.list();
  const got = new Set(await Promise.all(l.map(v => sh.read(v.id))));
  ok('four programs writing one design at once lose nothing', codes.every(x => x === 0) && l.length === 80 && got.size === 80 && l.every(v => v.reason === 'auto') && same(l, JSON.parse(rust(['list', root, shared]))), `${l.length} versions, codes ${codes}`);
  ok('and leave nothing behind', !fs.readdirSync(sh.dir).some(n => /tmp|lock/.test(n)));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
