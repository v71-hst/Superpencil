// The plugin (plugin/): its files agree with each other, and launch.cjs starts the installed server, says what is missing
// when it is not there, and keeps quiet when Claude Code starts Superpencil from the user's own settings already.
// Uses a temporary home folder only; no browser. Usage: npm run build:mcp, then: node tests/plugin.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const plugin = path.join(root, 'plugin');
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const json = (...p) => JSON.parse(fs.readFileSync(path.join(root, ...p), 'utf8'));

const claude = json('plugin', '.claude-plugin', 'plugin.json');
const codex = json('plugin', 'plugin.json');
const market = json('.claude-plugin', 'marketplace.json');
ok('the two manifests say the same', ['name', 'version', 'description', 'repository'].every(k => claude[k] === codex[k]));
ok('the marketplace lists it', market.plugins.length === 1 && market.plugins[0].name === claude.name && path.resolve(root, market.plugins[0].source) === plugin);
const servers = [json('plugin', '.mcp.json'), json('plugin', 'mcp.json')].map(m => m.mcpServers['pen-editor']);
ok('both start launch.cjs, under the name the app uses', servers.every(s => s.command === 'node' && s.args[0].endsWith('/launch.cjs')));
const hook = json('plugin', 'hooks', 'hooks.json').hooks.UserPromptSubmit[0].hooks[0].command;
ok('the hook runs it in hook mode', hook.includes('launch.cjs" --ai-pen-hook'));
const skills = fs.readdirSync(path.join(plugin, 'skills'));
ok('every skill has its folder name and a description', skills.every(s => new RegExp(`^---\\r?\\nname: ${s}\\r?\\ndescription: .{40,1024}\\r?\\n---\\r?\\n`).test(fs.readFileSync(path.join(plugin, 'skills', s, 'SKILL.md'), 'utf8'))), skills.join(', '));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superpen-plugin-'));
const home = path.join(dir, 'Some One');
fs.mkdirSync(path.join(home, '.pen-editor'), { recursive: true });
fs.mkdirSync(path.join(home, '.claude'));
const server = path.join(home, '.pen-editor', 'mcp.cjs');

/** Starts the launcher, sends the requests and collects the answers by id. */
function talk(requests, { args = [], env = {} } = {}) {
  return new Promise(resolve => {
    const e = { ...process.env, HOME: home, USERPROFILE: home, ...env };
    for (const k of ['CLAUDE_CONFIG_DIR', 'PLUGIN_ROOT']) if (!(k in env)) delete e[k];
    const p = spawn(process.execPath, [path.join(plugin, 'launch.cjs'), ...args], { env: e, windowsHide: true });
    let out = '';
    const timer = setTimeout(() => p.kill(), 20_000);
    p.stdout.on('data', d => {
      out += d;
      if (requests.length && out.split('\n').length > requests.length) p.stdin.end();
    });
    p.on('close', code => {
      clearTimeout(timer);
      const answers = {};
      if (requests.length) for (const l of out.split('\n').filter(Boolean)) answers[JSON.parse(l).id] = JSON.parse(l);
      resolve({ out, code, answers });
    });
    for (const [i, [method, params]] of requests.entries()) {
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method, params }) + '\n');
      if (!i) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    }
    if (!requests.length) p.stdin.end();
  });
}
const hello = ['initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }];
const ask = opts => talk([hello, ['tools/list', {}]], opts);
const names = r => (r.answers[2]?.result?.tools ?? []).map(t => t.name);

try {
  let r = await talk([hello, ['tools/list', {}], ['tools/call', { name: 'superpencil_setup', arguments: {} }], ['nothing/like/this', {}]]);
  ok('not installed: it says what to install, as instructions and as a tool', /not installed/.test(r.answers[1].result.instructions) && names(r).join() === 'superpencil_setup' && /releases/.test(r.answers[3].result.content[0].text));
  ok('a request it does not know gets an error, not silence', r.answers[4].error.code === -32601);
  r = await talk([], { args: ['--ai-pen-hook'] });
  ok('not installed: the hook says nothing', r.out === '' && r.code === 0);

  fs.writeFileSync(server, 'this is not javascript');
  r = await ask();
  ok('a damaged server is explained too', /could not start/.test(r.answers[1].result.instructions) && names(r).length === 1);

  fs.copyFileSync(path.join(root, 'dist', 'mcp.cjs'), server);
  r = await ask();
  ok('installed: the real server answers', r.answers[1].result.serverInfo.name === 'pen-editor' && names(r).includes('apply_operations'), `${names(r).length} tools`);
  r = await talk([], { args: ['--ai-pen-hook'] });
  ok('the hook runs the real server and ends', r.out === '' && r.code === 0);

  fs.writeFileSync(server, 'process.stdout.write("asked"); process.exit(0)');
  const says = async env => (await talk([], { args: ['--ai-pen-hook'], env })).out;
  ok('the hook passes on what the server says', (await says()) === 'asked');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: `node "${server}" --ai-pen-hook` }] }] } }));
  ok('Claude Code runs the hook from its settings already: the plugin keeps quiet', (await says()) === '');
  ok('in Codex those settings do not count', (await says({ PLUGIN_ROOT: plugin })) === 'asked');

  fs.copyFileSync(path.join(root, 'dist', 'mcp.cjs'), server);
  const entry = { mcpServers: { 'pen-editor': { type: 'stdio', command: 'node', args: [server], env: {} } } };
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(entry));
  r = await ask();
  ok('Claude Code has the server already: no tools twice', names(r).length === 0 && /own settings/.test(r.answers[1].result.instructions));
  ok('in Codex that does not count either', names(await ask({ env: { PLUGIN_ROOT: plugin } })).includes('apply_operations'));
  ok('another Claude folder has its own settings', names(await ask({ env: { CLAUDE_CONFIG_DIR: path.join(home, 'other') } })).includes('apply_operations'));
  entry.mcpServers['pen-editor'].args = [path.join(home, 'gone', 'mcp.cjs')];
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(entry));
  ok('settings that point to a server that is gone do not count', names(await ask()).includes('apply_operations'));
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
