// MCP tools reach the right editor call: the built server (dist/mcp.cjs) runs against a fake VS Code bridge (in a
// temporary home folder) that records every request. Checks that each tool, the merged ones in particular
// (sections, comments, selection, variables, asset, file, lint_design, editor_debug, ai_pen_requests, design_skills),
// calls the editor method it should, with the right parameters, and asks for the edit lock exactly when it writes.
// No browser, VS Code or dev server needed.
// Usage: npm run build:mcp, then: node tests/mcpcalls.mjs [path to mcp.cjs]
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = process.argv[2] ?? path.join(here, '..', 'dist', 'mcp.cjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pen-mcp-'));
const DESIGN = path.join(home, 'app.spen');
fs.writeFileSync(DESIGN, '{"version":"2.21","children":[]}');

// ---- the fake bridge ----
const seen = [];
const editorReply = {
  summary: { frames: 0 },
  sections: [],
  comments: [],
  selection: [],
  getVariables: { variables: {} },
  checkLayout: [],
  lint: [],
  aiPenRequests: { requests: [] },
  roblox: q => ({ name: 'Shop', summary: 'SUMMARY', text: 'SHEET', code: 'return 1', xml: '<roblox/>', dataUrl: 'data:image/png;base64,UE5H', width: 8, height: 8, pictures: [{ id: 'p1', name: 'Coin', file: 'Coin.png', why: 'an icon' }, { id: 'p2', name: 'Gem', file: 'Gem.png', asset: 'rbxassetid://5' }] }),
};
const bridge = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => (body += d));
  req.on('end', () => {
    const { method, params } = JSON.parse(body);
    let result = { ok: true };
    if (method === 'listFiles') result = [{ path: DESIGN, name: 'app.spen', open: true, dirty: false, window: 'Test', lock: null }];
    else if (method === 'claim') result = { path: DESIGN, name: 'app.spen' };
    else if (method === 'aiPenPending') result = [];
    else if (method === 'commentsPending') result = [{ path: DESIGN, name: 'app.spen', comments: [{ id: 'cX', node_ids: ['b1', 'b2'], text: 'make it bigger' }] }];
    else if (method === 'save') result = { saved: true };
    else if (method === 'versions') result = [{ id: 'aa-1', t: 1e12, reason: 'saved', name: 'First' }, { id: 'bb-2', t: 1.1e12, reason: 'ai' }];
    else if (method === 'readAsset') result = { path: params.rel, content: 'asset text' };
    else if (method === 'writeAsset') result = { path: params.rel, url: './' + params.rel };
    else if (method === 'export') result = params.params.ids ? { folder: params.target ?? 'exports', written: ['Coin@2x.png'], failed: ['Gem@2x.png: It is hidden.'] } : { path: 'exports/Coin.png' };
    else if (method === 'call') result = typeof editorReply[params.method] === 'function' ? editorReply[params.method](params.params) : (editorReply[params.method] ?? { ok: true });
    if (!['ping', 'heartbeat', 'listFiles', 'claim', 'aiPenPending', 'commentsPending'].includes(method)) seen.push({ method, params });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ result }));
  });
});
await new Promise(r => bridge.listen(0, '127.0.0.1', r));
const port = bridge.address().port;
fs.mkdirSync(path.join(home, '.pen-editor', 'bridges'), { recursive: true });
fs.writeFileSync(path.join(home, '.pen-editor', 'bridges', 'test.json'), JSON.stringify({ port, token: 't', pid: process.pid, window: 'Test', folders: [home], lastFocused: Date.now() }));

// ---- the server, with the temporary folder as its home ----
const p = spawn(process.execPath, [server], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home } });
let buf = '';
const waiters = new Map();
p.stdout.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const m = JSON.parse(line);
    if (m.id && waiters.has(m.id)) {
      waiters.get(m.id)(m);
      waiters.delete(m.id);
    }
  }
});
let id = 0;
const rpc = (method, params) =>
  new Promise(res => {
    const n = ++id;
    waiters.set(n, res);
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
const tool = async (name, args = {}) => (await rpc('tools/call', { name, arguments: args })).result;

let pass = 0;
let fail = 0;
const ok = (name, cond, info = '') => {
  cond ? pass++ : fail++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
};

await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
const tools = (await rpc('tools/list', {})).result.tools.map(t => t.name);
const gone = ['create_section', 'update_section', 'delete_section', 'list_sections', 'focus_sections', 'get_comments', 'reply_comment', 'get_selection', 'set_selection', 'read_asset', 'write_asset', 'ai_pen_wait', 'diagnose_editor', 'benchmark', 'get_variables', 'set_variables', 'list_design_skills', 'get_design_skill', 'check_layout', 'save_file', 'release_file'];
ok('the merged tools replace the old ones', gone.every(n => !tools.includes(n)) && ['sections', 'comments', 'selection', 'variables', 'asset', 'file', 'editor_debug', 'design_skills'].every(n => tools.includes(n)), `${tools.length} tools`);

const sel = await tool('select_file', { file: 'app.spen' });
ok('select_file selects the design', /Selected app\.spen/.test(sel.content[0].text), sel.content[0].text.slice(0, 80));

// Each case: a tool call, and the editor call it must make (method, write flag, parameters that must match).
const cases = [
  ['sections list', 'sections', { action: 'list' }, 'sections', false, {}],
  ['sections create', 'sections', { action: 'create', name: 'HUD', frame_ids: ['a', 'b'] }, 'createSection', true, { name: 'HUD', frame_ids: ['a', 'b'] }],
  ['sections update', 'sections', { action: 'update', id: 's1', add_frame_ids: ['c'], hidden: true }, 'updateSection', true, { id: 's1', add_frame_ids: ['c'], hidden: true }],
  ['sections focus', 'sections', { action: 'focus', ids: ['s1'] }, 'focusSections', true, { ids: ['s1'] }],
  ['sections delete', 'sections', { action: 'delete', id: 's1' }, 'deleteSection', true, { id: 's1' }],
  ['comments list', 'comments', { include_resolved: true }, 'comments', false, { include_resolved: true }],
  ['comments reply', 'comments', { id: 'c1', text: 'Done', resolve: true }, 'replyComment', true, { id: 'c1', text: 'Done', resolve: true }],
  ['selection get', 'selection', {}, 'selection', false, {}],
  ['selection set', 'selection', { ids: ['n1'], zoom: true }, 'setSelection', false, { ids: ['n1'], zoom: true }],
  ['variables get', 'variables', {}, 'getVariables', false, {}],
  ['variables set', 'variables', { variables: { brand: { type: 'color', value: '#000' } }, replace: true }, 'setVariables', true, { replace: true }],
  ['variables themes only', 'variables', { themes: { Mode: ['Light', 'Dark'] } }, 'setVariables', true, { themes: { Mode: ['Light', 'Dark'] } }],
  ['lint_design', 'lint_design', { id: 'n1' }, 'lint', false, { id: 'n1' }],
  ['lint_design layout_only', 'lint_design', { id: 'n1', layout_only: true }, 'checkLayout', false, { id: 'n1' }],
  ['editor_debug', 'editor_debug', {}, 'diagnose', false, {}],
  ['editor_debug benchmark', 'editor_debug', { action: 'benchmark' }, 'benchmark', false, {}],
  ['ai_pen_requests', 'ai_pen_requests', {}, 'aiPenRequests', false, {}],
  ['get_editor_state', 'get_editor_state', {}, 'summary', false, {}],
  ['export_roblox plan', 'export_roblox', { id: 'n1', resize: 'scale', into: 'StarterGui.X' }, 'roblox', false, { id: 'n1', action: 'plan', settings: { resize: 'scale', into: 'StarterGui.X' } }],
  ['export_roblox build', 'export_roblox', { id: 'n1', action: 'build', dry_run: true, update: 'look' }, 'roblox', false, { action: 'script', script: { mode: 'dry', update: 'look', module: false } }],
  ['export_roblox check', 'export_roblox', { id: 'n1', action: 'check' }, 'roblox', false, { action: 'script', script: { mode: 'check', module: false } }],
  ['export_roblox uploaded', 'export_roblox', { id: 'n1', uploaded: { 'Coin.png': 'rbxassetid://9' } }, 'roblox', true, { uploaded: { 'Coin.png': 'rbxassetid://9' } }],
];
const sub = (have, want) => Object.entries(want).every(([k, v]) => JSON.stringify(have?.[k]) === JSON.stringify(v));
for (const [label, name, args, method, write, params] of cases) {
  seen.length = 0;
  const r = await tool(name, args);
  const c = seen.find(s => s.method === 'call');
  const good = !r.isError && c && c.params.method === method && c.params.write === write && sub(c.params.params, params);
  ok(`${label} -> ${method}${write ? ' (edit lock)' : ''}`, good, good ? '' : JSON.stringify({ error: r.isError ? r.content[0].text : undefined, got: c?.params }).slice(0, 300));
}

// Missing arguments are explained, not sent on.
seen.length = 0;
const bad = await tool('sections', { action: 'create', name: 'X' });
ok('sections create without frame_ids is refused with a reason', bad.isError && /frame_ids/.test(bad.content[0].text) && !seen.length, bad.content[0].text);

// Bridge-level tools.
seen.length = 0;
const read = await tool('asset', { path: 'shaders/a.glsl' });
ok('asset without content reads', read.content[0].text === 'asset text' && seen[0]?.method === 'readAsset');
seen.length = 0;
const wrote = await tool('asset', { path: 'shaders/a.glsl', content: 'void main(){}' });
ok('asset with content writes', /Wrote shaders\/a\.glsl/.test(wrote.content[0].text) && seen[0]?.method === 'writeAsset' && seen[0]?.params.content === 'void main(){}');
seen.length = 0;
const saved = await tool('file', { action: 'save' });
ok('file save saves', /Saved app\.spen/.test(saved.content[0].text) && seen[0]?.method === 'save');
seen.length = 0;
const versions = await tool('file', { action: 'versions' });
ok('file versions lists them, newest first', /bb-2 .*Before AI edit\n- aa-1 .*"First" \(Saved\)/.test(versions.content[0].text) && seen[0]?.method === 'versions', versions.content[0].text.slice(0, 160));
seen.length = 0;
const back = await tool('file', { action: 'restore', version: 'bb-2' });
ok('file restore goes back to one', /Restored app\.spen/.test(back.content[0].text) && seen[0]?.method === 'restoreVersion' && seen[0]?.params.version === 'bb-2', back.content[0].text.slice(0, 120));
const noVersion = await tool('file', { action: 'restore' });
ok('file restore without a version says so', noVersion.isError && /version/.test(noVersion.content[0].text), noVersion.content[0].text);
seen.length = 0;
const released = await tool('file', { action: 'release' });
ok('file release releases the lock', /Released the lock/.test(released.content[0].text) && seen[0]?.method === 'release');
seen.length = 0;
const exported = await tool('export_node', { id: 'n1', format: 'jpg', scale: 2 });
ok('export_node with one id exports one file', /Exported to exports\/Coin\.png/.test(exported.content[0].text) && seen[0]?.method === 'export' && sub(seen[0].params.params, { id: 'n1', format: 'jpg', scale: 2 }) && !seen[0].params.params.ids);
seen.length = 0;
const exportedMany = await tool('export_node', { ids: ['n1', 'n2'], longest_side: 1024, path: 'exports/icons' });
ok('export_node with ids exports into a folder and tells what failed', /1 file\(s\) in exports\/icons[\s\S]*Coin@2x[\s\S]*Not exported:[\s\S]*hidden/.test(exportedMany.content[0].text) && sub(seen[0]?.params.params, { ids: ['n1', 'n2'], longest_side: 1024 }), exportedMany.content[0].text.slice(0, 120));
const noId = await tool('export_node', { format: 'png' });
ok('export_node without an id says so', noId.isError && /id/.test(noId.content[0].text), noId.content[0].text);
const waited = await tool('ai_pen_requests', { wait_seconds: 1 });
ok('ai_pen_requests with wait_seconds waits and says none arrived', /No AI Pen requests arrived/.test(waited.content[0].text), waited.content[0].text);
const sent = await tool('comments', { wait_seconds: 5 });
ok('comments with wait_seconds hands over what was sent from the canvas', /make it bigger/.test(sent.content[0].text) && /cX/.test(sent.content[0].text), sent.content[0].text.slice(0, 80));
await tool('select_file', { file: 'app.spen' }); // released above
seen.length = 0;
await tool('comments', { id: 'c1', text: 'Done', wait_seconds: 5 });
ok('a reply is never held up by wait_seconds', seen.find(s => s.method === 'call')?.params.method === 'replyComment');
const hook = await new Promise(res => {
  const h = spawn(process.execPath, [server, '--ai-pen-hook'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home } });
  let out = '';
  h.stdout.on('data', d => (out += d));
  h.on('close', () => res(out));
});
ok('the message hook passes on comments, with their layers', /1 comment from the canvas/.test(hook) && /"app\.spen", comment cX on layer b1, b2: "make it bigger"/.test(hook), hook.slice(0, 160).replace(/\n/g, ' / '));

// The Roblox export writes its files next to the design, and hands the pictures out at addresses Studio can read.
const pics = (await tool('export_roblox', { id: 'n1', action: 'pictures' })).content[0].text;
const coin = path.join(home, 'roblox', 'Shop', 'Coin.png');
ok('export_roblox saves the pictures that are not uploaded', fs.existsSync(coin) && fs.readFileSync(coin, 'utf8') === 'PNG' && !fs.existsSync(path.join(home, 'roblox', 'Shop', 'Gem.png')), pics.slice(0, 200));
const url = pics.match(/http:\/\/127\.0\.0\.1:\d+\/\w+\/\w+\/Coin\.png/)?.[0];
const got = url && (await fetch(url));
ok('and hands out those, and nothing else', got?.ok && (await got.text()) === 'PNG' && (await fetch(url.replace('Coin', 'Gem'))).status === 404 && (await fetch(url.replace(/\d\/\w+\//, m => m[0] + '/x/'))).status === 404, url);
const mod = (await tool('export_roblox', { id: 'n1', action: 'build', save_path: 'studio/Shop.luau', force: true })).content[0].text;
ok('export_roblox save_path writes a module and tells how to run it', fs.readFileSync(path.join(home, 'studio', 'Shop.luau'), 'utf8') === 'return 1' && /\{ force = true \}/.test(mod) && !/return 1/.test(mod), mod.slice(0, 200));
fs.writeFileSync(path.join(home, 'studio', 'Mine.luau'), 'return "the user wrote this"');
const refused = await tool('export_roblox', { id: 'n1', action: 'build', save_path: 'studio/Mine.luau' });
ok('export_roblox never writes over a file that is not its own', /was not made by Superpencil/.test(refused.content[0].text) && /the user wrote this/.test(fs.readFileSync(path.join(home, 'studio', 'Mine.luau'), 'utf8')), refused.content[0].text.slice(0, 200));
const odd = await tool('export_roblox', { id: 'n1', action: 'build', save_path: 'studio/Shop.spen' });
ok('nor anything but a .luau file', /ends in \.luau/.test(odd.content[0].text) && !fs.existsSync(path.join(home, 'studio', 'Shop.spen')), odd.content[0].text.slice(0, 200));
const rbx = (await tool('export_roblox', { id: 'n1', action: 'file' })).content[0].text;
ok('export_roblox file writes the Studio file', fs.existsSync(path.join(home, 'roblox', 'Shop.rbxmx')), rbx.slice(0, 200));

// Guide topics and skills need no file.
const topics = ['shapes', 'drawing', 'reference', 'video', 'import', 'sections', 'roblox'];
const texts = await Promise.all(topics.map(t => tool('get_guide', { topic: t })));
ok('get_guide serves every topic', texts.every((r, i) => !r.isError && r.content[0].text.length > 300 && r.content[0].text.startsWith('#')), topics.join(', '));
const index = await tool('design_skills', {});
ok('design_skills without names lists the skills', /un-ai/.test(index.content[0].text));

p.kill();
bridge.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${pass}/${pass + fail} passed`);
process.exitCode = fail ? 1 : 0;
