// The app's bridge (app/core/src/bridge.rs) and the real MCP server work together: a pretend app with pretend editors
// (app/core/examples/bridge_fake.rs) runs over a temporary home folder, and MCP servers built from extension/mcp.ts
// find it there, as two AI chats would. No browser, window or dev server needed; nothing outside the temporary folder.
// Usage: node tests/bridge-rust.mjs (needs cargo)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const built = spawnSync('cargo', ['build', '-p', 'superpencil-core', '--example', 'bridge_fake', '--message-format=json-render-diagnostics'], {
  cwd: path.join(root, 'app'),
  encoding: 'utf8',
  maxBuffer: 1 << 28,
  stdio: ['ignore', 'pipe', 'inherit'],
});
const exe = (built.stdout ?? '')
  .split('\n')
  .filter(l => l.startsWith('{'))
  .map(l => JSON.parse(l))
  .find(m => m.target?.name === 'bridge_fake' && m.executable)?.executable;
if (built.status !== 0 || !exe) {
  console.error('bridge_fake was not built', built.error ?? '');
  process.exit(1);
}

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pen-bridge-')));
const env = { ...process.env, HOME: home, USERPROFILE: home };
const bridges = path.join(home, '.pen-editor', 'bridges');
const server = path.join(home, 'mcp.cjs');
buildSync({ entryPoints: [path.join(root, 'extension', 'mcp.ts')], bundle: true, platform: 'node', format: 'cjs', target: 'node18', loader: { '.md': 'text' }, outfile: server, logLevel: 'error' });
const designs = path.join(home, 'designs');
fs.mkdirSync(designs);
const file = n => path.join(designs, n);
for (const n of ['shop.spen', 'menu.spen']) fs.writeFileSync(file(n), '{"version":"2.21","children":[]}');
fs.writeFileSync(file('clip.mp4'), '0123456789');

const children = [];
const start = (cmd, args, stdio) => {
  const p = spawn(cmd, args, { stdio, env });
  p.gone = new Promise(r => p.once('close', r));
  children.push(p);
  return p;
};
process.on('exit', () => children.forEach(p => p.kill()));

/** An MCP server process, as one chat starts it. */
async function chat(name) {
  const p = start(process.execPath, [server], ['pipe', 'pipe', 'inherit']);
  const waiters = new Map();
  let buf = '';
  let id = 0;
  p.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const m = line && JSON.parse(line);
      waiters.get(m?.id)?.(m);
      waiters.delete(m?.id);
    }
  });
  const rpc = (method, params) =>
    new Promise((done, fail) => {
      const n = ++id;
      const late = setTimeout(() => fail(new Error(`${name}: no answer to ${method} ${JSON.stringify(params).slice(0, 200)}`)), 60_000);
      waiters.set(n, m => (clearTimeout(late), done(m)));
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
    });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1' } });
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  return {
    end: () => (p.stdin.end(), p.gone),
    async tool(tool, args = {}) {
      const r = (await rpc('tools/call', { name: tool, arguments: args })).result;
      return { bad: !!r.isError, text: r.content.filter(c => c.type === 'text').map(c => c.text).join('\n'), content: r.content };
    },
  };
}

let pass = 0;
let fail = 0;
const ok = (name, cond, info = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond || !info ? '' : ' — ' + String(info).slice(0, 400)}`);
};

let app;
try {
  const lonely = await chat('claude-code');
  const none = await lonely.tool('select_file', { file: 'shop.spen' });
  ok('without the app, the chat is told to open it', none.bad && /open the Superpencil app/.test(none.text), none.text);
  await lonely.end();

  app = start(exe, [bridges, file('shop.spen'), file('menu.spen')], ['pipe', 'pipe', 'inherit']);
  let said = '';
  const says = word =>
    new Promise((done, no) => {
      const look = () => said.includes(word) && (clearInterval(t), done());
      const t = setInterval(look, 20);
      app.gone.then(() => (clearInterval(t), no(new Error('the pretend app ended'))));
    });
  app.stdout.on('data', d => (said += d));
  await says('ready');

  const a = await chat('claude-code');
  const b = await chat('codex');
  let r = await a.tool('list_open_files');
  ok('list_open_files shows the open design', /^- shop\.spen — unlocked — window "Superpencil"/.test(r.text) && !/menu\.spen/.test(r.text) && r.text.includes(file('shop.spen')), r.text);
  r = await a.tool('list_open_files', { include_closed: true });
  ok('and the others when asked', /menu\.spen \(not open\)/.test(r.text), r.text);

  r = await a.tool('select_file', { file: 'shop.spen', label: 'Shop screen 🛒' });
  ok('select_file takes the lock and reads the summary', /^Selected shop\.spen \(edit lock held by this chat as "Shop screen 🛒"\)/.test(r.text) && /"frames": 2/.test(r.text), r.text);
  r = await b.tool('select_file', { file: 'shop.spen' });
  ok('a second chat gets it read-only', /READ-ONLY/.test(r.text) && /locked by another AI session "Shop screen 🛒"/.test(r.text), r.text);
  r = await b.tool('list_open_files');
  ok('and sees who holds it', /LOCKED by "Shop screen 🛒"/.test(r.text), r.text);

  r = await a.tool('get_nodes', { ids: ['n1'] });
  ok('a reading call gets the page\'s answer', JSON.parse(r.text)[0].id === 'n1', r.text);
  const text = 'é "quoted" 🛒 \\ line\nbreak ' + 'x'.repeat(200_000);
  r = await a.tool('apply_operations', { operations: [{ op: 'update', id: 'n1', text }] });
  ok('a large edit arrives whole, with the version before it kept', JSON.parse(r.text).results[0].text === text && JSON.parse(r.text).notes[0] === 'keep true', r.text.slice(-300));
  r = await a.tool('list_open_files');
  ok('the design has unsaved changes now', /unsaved changes/.test(r.text) && /locked by you/.test(r.text), r.text);
  r = await a.tool('get_tree');
  ok('an error of the page reaches the chat', r.bad && /does not know tree/.test(r.text), r.text);

  r = await a.tool('asset', { path: 'shaders/glow.glsl', content: 'void main(){}' });
  ok('asset writes beside the design', /shaders\/glow\.glsl"/.test(r.text) && fs.readFileSync(path.join(designs, 'shaders', 'glow.glsl'), 'utf8') === 'void main(){}', r.text);
  r = await b.tool('asset', { path: 'shaders/glow.glsl' });
  ok('and reads', r.text === 'void main(){}', r.text);
  r = await a.tool('asset', { path: '../secret.txt', content: 'x' });
  ok('but not outside the folder', r.bad && !fs.existsSync(path.join(home, 'secret.txt')), r.text);

  r = await a.tool('file', { action: 'save' });
  ok('file save saves', /Saved shop\.spen/.test(r.text) && fs.readFileSync(file('shop.spen'), 'utf8') === '{"saved":true}', r.text);
  r = await a.tool('file', { action: 'versions' });
  ok('file versions lists them, newest first', /bb-2 .*Before AI edit\n- aa-1 .*"First" \(Saved\)/.test(r.text), r.text);
  r = await a.tool('file', { action: 'restore', version: 'aa-1' });
  ok('file restore goes back to one', /Restored shop\.spen/.test(r.text), r.text);

  r = await a.tool('export_node', { id: 'n1' });
  ok('export_node writes a picture', fs.readFileSync(path.join(designs, 'exports', 'Coin.png'), 'utf8') === 'PNG', r.text);
  r = await a.tool('export_node', { ids: ['n1', 'n2'], path: 'exports/icons' });
  ok('and several into a folder', /^2 file\(s\) in /.test(r.text) && fs.existsSync(path.join(designs, 'exports', 'icons', 'Gem@2x.png')), r.text);
  r = await a.tool('read_video', { path: 'clip.mp4' });
  ok('read_video hands the page the file', /clip\.mp4 10 bytes/.test(r.text) && r.content[1]?.data === 'UE5H', r.text);
  r = await a.tool('ai_pen_requests', { wait_seconds: 3 });
  ok('waiting AI Pen requests are found', /"request_id": "r1"/.test(r.text), r.text);
  r = await a.tool('comments', { wait_seconds: 3 });
  ok('and sent comments', /"bigger"/.test(r.text), r.text);

  r = await b.tool('select_file', { file: 'shop.spen', force: true });
  ok('force takes the lock over', /WARNING: Took over the lock from session "Shop screen 🛒" \(forced\)/.test(r.text), r.text);
  r = await a.tool('apply_operations', { operations: [{ op: 'delete', id: 'n1' }] });
  ok('the first chat is told why it cannot edit', r.bad && /took over the lock/.test(r.text), r.text);
  app.stdin.write('revoke\n');
  await says('revoked');
  r = await b.tool('apply_operations', { operations: [{ op: 'delete', id: 'n1' }] });
  ok('the user can take the lock away', r.bad && /the user revoked your lock/.test(r.text), r.text);

  r = await a.tool('select_file', { file: 'menu.spen' });
  ok('select_file opens a closed design', /^Selected menu\.spen/.test(r.text) && /"file": "menu\.spen"/.test(r.text), r.text);
  await a.end();
  r = await b.tool('list_open_files');
  ok('a chat that ends gives its locks back', /- menu\.spen — unlocked/.test(r.text), r.text);

  await b.tool('select_file', { file: 'shop.spen' });
  app.stdin.end();
  await app.gone;
  ok('stopping removes the registry file', fs.readdirSync(bridges).length === 0);
  r = await b.tool('get_nodes', { ids: ['n1'] });
  ok('after that the chat knows it lost the app', r.bad && /Lost connection to the Superpencil window/.test(r.text), r.text);
  await b.end();
} catch (e) {
  ok('the test ran to its end', false, e.stack);
} finally {
  for (const p of children) {
    if (p.exitCode === null && p.signalCode === null) p.kill();
    await p.gone;
  }
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`\n${pass}/${pass + fail} passed`);
process.exitCode = fail ? 1 : 0;
