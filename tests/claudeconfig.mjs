// Registering with Claude Code without the `claude` command (extension/claudeConfig.ts): the entry goes into Claude
// Code's settings file and nothing else in it changes, files that are not what they should be are left alone, and an
// entry that an open chat overwrites is put back. Works on files in a temporary folder only; no browser or server.
// Usage: node claudeconfig.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeConfigFile, isRegistered, registerInClaudeConfig, writeRegistration } from '../extension/claudeConfig.ts';
const ok = (name, cond, info = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
  if (!cond) process.exitCode = 1;
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'superpen-claudeconfig-'));
const entry = { type: 'stdio', command: 'node', args: ['C:\\Users\\Some One\\.pen-editor\\mcp.cjs'], env: {} };
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const clean = () => fs.readdirSync(dir).every(f => !f.endsWith('.tmp'));
try {
  ok('the file is ~/.claude.json, or in CLAUDE_CONFIG_DIR', claudeConfigFile({}, dir) === path.join(dir, '.claude.json') && claudeConfigFile({ CLAUDE_CONFIG_DIR: path.join(dir, 'x') }, dir) === path.join(dir, 'x', '.claude.json'));

  const fresh = path.join(dir, 'fresh', '.claude.json');
  writeRegistration(fresh, 'pen-editor', entry);
  ok('no file yet: one is made with the server in it', JSON.stringify(read(fresh)) === JSON.stringify({ mcpServers: { 'pen-editor': entry } }));

  const f = path.join(dir, '.claude.json');
  const before = { numStartups: 7, oauthAccount: { note: 'kept: é 日本' }, mcpServers: { blender: { command: 'py', args: ['s.py'] }, 'pen-editor': { command: 'old', args: ['old.cjs'] } }, projects: { 'c:/x': { history: [1, 2] } } };
  const beforeText = JSON.stringify(before);
  fs.writeFileSync(f, beforeText);
  writeRegistration(f, 'pen-editor', entry);
  const after = read(f);
  ok('the old entry is replaced and everything else kept', JSON.stringify(after) === JSON.stringify({ ...before, mcpServers: { ...before.mcpServers, 'pen-editor': entry } }));
  ok('the previous file is kept as a backup, and no temporary file is left', fs.readFileSync(f + '.superpencil.bak', 'utf8') === beforeText && clean());
  ok('isRegistered tells', isRegistered(f, 'pen-editor', entry) && !isRegistered(f, 'pen-editor', { ...entry, command: 'other' }) && !isRegistered(path.join(dir, 'none.json'), 'pen-editor', entry));

  const bom = path.join(dir, 'bom.json');
  fs.writeFileSync(bom, '\uFEFF{"a":1}');
  writeRegistration(bom, 'pen-editor', entry);
  ok('a file with a byte-order mark is read', read(bom).a === 1 && isRegistered(bom, 'pen-editor', entry));

  let left = true;
  for (const text of ['{"a": 1,', '[1,2]', '{"mcpServers": []}', '"text"']) {
    const b = path.join(dir, 'bad.json');
    fs.writeFileSync(b, text);
    let threw = false;
    try {
      writeRegistration(b, 'pen-editor', entry);
    } catch {
      threw = true;
    }
    if (!threw || fs.readFileSync(b, 'utf8') !== text) left = false;
  }
  ok('a broken or unexpected file is refused and left exactly as it was', left && clean());

  // A Claude chat saving the version it read before, 100 ms after ours.
  fs.writeFileSync(f, beforeText);
  setTimeout(() => fs.writeFileSync(f, JSON.stringify({ ...before, numStartups: 8 })), 100);
  await registerInClaudeConfig(f, 'pen-editor', entry, [300, 100]);
  ok('an entry an open chat overwrote is put back, with what the chat saved', isRegistered(f, 'pen-editor', entry) && read(f).numStartups === 8);

  const iv = setInterval(() => fs.writeFileSync(f, beforeText), 15);
  const msg = await registerInClaudeConfig(f, 'pen-editor', entry, [100, 100]).then(() => '', e => String(e.message));
  clearInterval(iv);
  ok('when it never stays, it says so instead of claiming success', /keeps overwriting/.test(msg), msg);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
