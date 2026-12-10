// Registering the MCP server with Claude Code without its `claude` command, which the Claude Code extension for VS Code
// does not put on the PATH. Servers for all of a user's projects ("user scope") live in Claude Code's own file,
// ~/.claude.json, under "mcpServers"; `claude mcp add --scope user` writes the same entry there. That file also holds
// the user's sign-in and project history, so anything unexpected in it means leaving it exactly as it is.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type McpEntry = { type: 'stdio'; command: string; args: string[]; env: Record<string, string> };

/** Claude Code's settings file: ~/.claude.json, or inside CLAUDE_CONFIG_DIR when that is set. */
export function claudeConfigFile(env: Record<string, string | undefined> = process.env, home = os.homedir()): string {
  return path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');
}

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

function readConfig(file: string): { raw: string | null; config: Record<string, any> } {
  if (!fs.existsSync(file)) return { raw: null, config: {} };
  const raw = fs.readFileSync(file, 'utf8');
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim()) return { raw, config: {} };
  let config: unknown;
  try {
    config = JSON.parse(text);
  } catch {
    throw new Error('it is not valid JSON, so it was left alone');
  }
  if (!isObject(config)) throw new Error('it does not hold a settings object, so it was left alone');
  if (config.mcpServers !== undefined && !isObject(config.mcpServers)) throw new Error('its "mcpServers" is not a list of servers, so it was left alone');
  return { raw, config };
}

/** Whether the file holds exactly this entry under this name. */
export function isRegistered(file: string, name: string, entry: McpEntry): boolean {
  try {
    const e = readConfig(file).config.mcpServers?.[name];
    return e?.command === entry.command && JSON.stringify(e.args) === JSON.stringify(entry.args) && JSON.stringify(e.env ?? {}) === JSON.stringify(entry.env);
  } catch {
    return false;
  }
}

/**
 * Adds (or replaces) one server in the file and keeps everything else. The previous file is copied to
 * <file>.superpencil.bak, and the new one is written beside it and moved into place, so a crash or a Claude chat
 * reading at that moment never sees half a file. Throws, changing nothing, when the file is not what it should be.
 */
export function writeRegistration(file: string, name: string, entry: McpEntry): void {
  // Through a link (dotfiles kept elsewhere), so the link itself is not replaced by a plain file.
  const real = fs.existsSync(file) ? fs.realpathSync(file) : file;
  const { raw, config } = readConfig(real);
  // It can hold sign-in details: readable by this user only, or as it was.
  const mode = raw === null ? 0o600 : fs.statSync(real).mode & 0o777;
  fs.mkdirSync(path.dirname(real), { recursive: true });
  if (raw !== null) fs.writeFileSync(real + '.superpencil.bak', raw, { mode });
  config.mcpServers = { ...(config.mcpServers ?? {}), [name]: entry };
  const tmp = `${real}.superpencil-${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', { mode });
    fs.renameSync(tmp, real);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * writeRegistration, then makes sure it stayed: a Claude chat that is open saves this file too, and can put back the
 * version it read before. Looks again a few times and writes it again if it went.
 */
export async function registerInClaudeConfig(file: string, name: string, entry: McpEntry, checks = [600, 1200, 1800]): Promise<void> {
  writeRegistration(file, name, entry);
  for (const ms of checks) {
    await new Promise(r => setTimeout(r, ms));
    if (!isRegistered(file, name, entry)) writeRegistration(file, name, entry);
  }
  // Not straight after a write of our own, which would always look fine.
  await new Promise(r => setTimeout(r, checks[checks.length - 1] ?? 0));
  if (!isRegistered(file, name, entry)) throw new Error('another program keeps overwriting it; close your Claude chats and try again');
}
