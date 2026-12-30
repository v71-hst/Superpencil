// VS Code extension: opens *.spen / *.pen files in the visual editor (a custom text editor backed by the JSON document).
// .spen is Superpencil's own extension (the default for new files); .pen is pen.dev's. Both hold the same JSON.
import * as vscode from 'vscode';
import { fetchPage } from './fetchPage';
import { clipboardPictures } from './clipboardPictures';
import { copyAssets } from './copyAssets';
import { existingIn, isFolder, recentExport, rememberFolder, writeExport } from './exportFolder';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { exec } from 'node:child_process';
import { Bridge, PEN_HOME, DESIGN_GLOB } from './bridge';
import { claudeConfigFile, registerInClaudeConfig } from './claudeConfig';
import { registerSidebar } from './sidebar';
import { closeHistories, historyOf, moveHistory, samePath, settled, sweepHistory, writeInOrder } from './history';

const VIEW_TYPE = 'penEditorRemake.editor';
const MCP_NAME = 'pen-editor';
const MCP_SCRIPT = path.join(PEN_HOME, 'mcp.cjs');
const DESIGN_FILTERS = { 'Superpencil design': ['spen'], 'pen.dev design': ['pen'] };
const isDesign = (p: string) => /\.s?pen$/i.test(p);

let bridge: Bridge;

export function activate(context: vscode.ExtensionContext) {
  bridge = new Bridge(VIEW_TYPE);
  bridge.start(context).catch(e => console.error('[pen-editor] bridge failed to start', e));
  installMcpScript(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('penEditorRemake.registerMcp', () => registerMcp(context, true)),
    vscode.commands.registerCommand('penEditorRemake.registerMcpCodex', () => registerMcpCodex(context)),
  );
  maybePromptMcp(context);
  registerSidebar(context, VIEW_TYPE);
  const sweep = setTimeout(() => void sweepHistory().catch(() => undefined), 60_000);
  context.subscriptions.push(
    { dispose: () => clearTimeout(sweep) },
    // Version history follows a design, or a folder with designs in it, that is renamed or moved in VS Code's file list.
    vscode.workspace.onDidRenameFiles(async e => {
      for (const f of e.files) await moveHistory(f.oldUri.fsPath, f.newUri.fsPath).catch(() => undefined);
    }),
  );
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new PenEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.commands.registerCommand('penEditorRemake.open', openPenEditor),
    vscode.commands.registerCommand('penEditorRemake.newFile', newPenFile),
    vscode.commands.registerCommand('penEditorRemake.openAsJson', (uri?: vscode.Uri) => {
      const target = uri ?? activePenUri();
      if (target) vscode.commands.executeCommand('vscode.openWith', target, 'default');
    }),
    vscode.commands.registerCommand('penEditorRemake.saveCopyAs', (uri?: vscode.Uri) => {
      const target = uri ?? activePenUri();
      if (target && isDesign(target.fsPath)) return saveCopyAs(target);
      vscode.window.showWarningMessage('Open a .spen or .pen design first.');
    }),
    vscode.commands.registerCommand('penEditorRemake.openInEditor', (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
    }),
  );
}

export function deactivate() {
  bridge?.stop();
  // VS Code waits (a few seconds) for the last work to get into the version history.
  return closeHistories();
}

/** Copies the bundled MCP server to a stable location so the registration survives extension updates. */
function installMcpScript(context: vscode.ExtensionContext) {
  try {
    fs.mkdirSync(PEN_HOME, { recursive: true });
    fs.copyFileSync(path.join(context.extensionPath, 'dist', 'mcp.cjs'), MCP_SCRIPT);
  } catch (e) {
    console.error('[pen-editor] could not install MCP script', e);
  }
}

function run(cmd: string): Promise<{ ok: boolean; out: string }> {
  return new Promise(resolve => exec(cmd, { timeout: 30_000, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: (stdout + stderr).trim() })));
}

/** How to start the MCP server: system Node.js if present, else VS Code's own runtime. */
async function mcpLaunch(): Promise<{ command: string; env: Record<string, string> }> {
  const nodeOk = (await run('node --version')).ok;
  return nodeOk ? { command: 'node', env: {} } : { command: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

async function registerMcp(context: vscode.ExtensionContext, interactive: boolean) {
  installMcpScript(context);
  const { command, env: envVars } = await mcpLaunch();
  const launch = `"${command}" "${MCP_SCRIPT}"`;
  const env = Object.entries(envVars).map(([k, v]) => ` -e ${k}=${v}`).join('');
  const cmd = `claude mcp add --scope user${env} ${MCP_NAME} -- ${launch}`;
  // Claude Code's own command when it is there. The Claude Code extension for VS Code does not put it on the PATH, so
  // without it (or when it fails) the same entry is written straight into Claude Code's settings file.
  let failure = '';
  let ok = false;
  if ((await run('claude --version')).ok) {
    await run(`claude mcp remove --scope user ${MCP_NAME}`);
    const r = await run(cmd);
    ok = r.ok;
    failure = r.out.slice(0, 300);
  }
  if (!ok) {
    const file = claudeConfigFile();
    try {
      await registerInClaudeConfig(file, MCP_NAME, { type: 'stdio', command, args: [MCP_SCRIPT], env: envVars });
      ok = true;
    } catch (e) {
      failure = `${failure ? failure + '. ' : ''}Could not update ${file}: ${e instanceof Error ? e.message : e}`;
    }
  }
  if (ok) {
    await context.globalState.update('mcpRegistered', true);
    const hook = command === 'node' ? installAiPenHook() : 'Install Node.js to also get AI Pen requests delivered to Claude automatically.';
    vscode.window.showInformationMessage(`Superpencil MCP server registered with Claude Code as "${MCP_NAME}". Start a new Claude chat (or run /mcp) to use it. ${hook}`);
    const note = toolSearchNote();
    if (note) vscode.window.showWarningMessage(note);
  } else {
    await vscode.env.clipboard.writeText(cmd);
    vscode.window.showErrorMessage(`Registering the MCP server failed: ${failure} — the command that does it was copied to your clipboard, for a terminal where Claude Code is installed.`);
  }
}

/**
 * Claude Code loads an MCP server's tool definitions only when a chat needs them (tool search), unless a setting turns
 * that off: then all of Superpencil's tools take up context in every chat. Says so (never changes the settings).
 */
function toolSearchNote(): string | null {
  const read = (file: string) => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))?.env ?? {};
    } catch {
      return {};
    }
  };
  const env: Record<string, string | undefined> = { ...read(path.join(os.homedir(), '.claude', 'settings.json')), ...process.env };
  const ts = String(env.ENABLE_TOOL_SEARCH ?? '').trim().toLowerCase();
  const why =
    ts === 'false' || ts === '0'
      ? 'ENABLE_TOOL_SEARCH is "false"'
      : ts.startsWith('auto')
        ? `ENABLE_TOOL_SEARCH is "${ts}" (Superpencil's tools are under that threshold, so they load in full)`
        : env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS
          ? 'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS is set'
          : null;
  if (!why) return null;
  return `Superpencil: ${why} in your Claude Code settings or environment, so Claude loads all of Superpencil's tool definitions (about 5,600 tokens) into every chat instead of only when a chat uses them. Remove that setting (in ~/.claude/settings.json under "env") to load them on demand.`;
}

/**
 * Adds a UserPromptSubmit hook to ~/.claude/settings.json that runs the MCP script in hook mode: whenever the user
 * sends Claude a message, waiting AI Pen requests are added to it, so a chat never misses one. Existing settings are
 * kept (a .bak copy is written) and the entry is never duplicated.
 */
function installAiPenHook(): string {
  const file = path.join(os.homedir(), '.claude', 'settings.json');
  const command = `node "${MCP_SCRIPT.replace(/\\/g, '/')}" --ai-pen-hook`;
  try {
    let settings: any = {};
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      settings = raw.trim() ? JSON.parse(raw) : {};
      fs.writeFileSync(file + '.bak', raw);
    }
    const list: any[] = ((settings.hooks ??= {}).UserPromptSubmit ??= []);
    const has = list.some(m => (m?.hooks ?? []).some((h: any) => typeof h?.command === 'string' && h.command.includes('--ai-pen-hook')));
    if (has) {
      for (const m of list) for (const h of m?.hooks ?? []) if (typeof h?.command === 'string' && h.command.includes('--ai-pen-hook')) h.command = command;
    } else list.push({ hooks: [{ type: 'command', command, timeout: 15 }] });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
    return 'AI Pen requests and comments you send to Claude are now passed along with each message you write.';
  } catch (e) {
    return `Could not add the AI Pen hook to ${file} (${e instanceof Error ? e.message : e}).`;
  }
}

/**
 * Codex (CLI and VS Code extension) reads MCP servers from $CODEX_HOME/config.toml (default ~/.codex). The
 * [mcp_servers.pen-editor] table is written directly, so this works without the codex CLI on PATH.
 */
async function registerMcpCodex(context: vscode.ExtensionContext) {
  installMcpScript(context);
  const { command, env } = await mcpLaunch();
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const file = path.join(home, 'config.toml');
  // JSON strings are valid TOML basic strings (same escapes), which keeps Windows paths safe.
  const q = (v: string) => JSON.stringify(v);
  const block = [
    `[mcp_servers.${MCP_NAME}]`,
    `command = ${q(command)}`,
    `args = [${q(MCP_SCRIPT)}]`,
    ...(Object.keys(env).length ? [`env = { ${Object.entries(env).map(([k, v]) => `${k} = ${q(v)}`).join(', ')} }`] : []),
  ].join('\n');
  try {
    fs.mkdirSync(home, { recursive: true });
    const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (old) fs.copyFileSync(file, file + '.bak');
    const next = (removeTomlTable(old, `mcp_servers.${MCP_NAME}`).trimEnd() + '\n\n' + block + '\n').trimStart();
    fs.writeFileSync(file, next);
    await context.globalState.update('mcpRegisteredCodex', true);
    vscode.window.showInformationMessage(`Superpencil MCP server registered with Codex as "${MCP_NAME}" in ${file}. Start a new Codex chat to use it.`);
  } catch (e: any) {
    await vscode.env.clipboard.writeText(block + '\n');
    vscode.window.showErrorMessage(`Could not update ${file}: ${e?.message ?? e} — the config block was copied to your clipboard; paste it into that file.`);
  }
}

/** Removes a TOML table and its sub-tables ([name], [name.env], ...) from the text. */
function removeTomlTable(text: string, name: string): string {
  const out: string[] = [];
  let skipping = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (m) {
      const t = m[1].replace(/\s*\.\s*/g, '.').replace(/"([^"]*)"/g, '$1');
      skipping = t === name || t.startsWith(name + '.');
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n');
}

async function maybePromptMcp(context: vscode.ExtensionContext) {
  if (context.globalState.get('mcpRegistered') || context.globalState.get('mcpRegisteredCodex') || context.globalState.get('mcpPromptDismissed')) return;
  const pick = await vscode.window.showInformationMessage('Register the Superpencil MCP server so Claude Code or Codex can read and edit your designs?', 'Claude Code', 'Codex', 'Not now', "Don't ask again");
  if (pick === 'Claude Code') await registerMcp(context, true);
  else if (pick === 'Codex') await registerMcpCodex(context);
  else if (pick === "Don't ask again") await context.globalState.update('mcpPromptDismissed', true);
}

function activePenUri(): vscode.Uri | undefined {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
  const input = tab?.input as { uri?: vscode.Uri } | undefined;
  return input?.uri;
}

/** Writes the design under the other extension (.spen <-> .pen); the formats are identical, so this is lossless. */
async function saveCopyAs(uri: vscode.Uri, ext?: '.pen' | '.spen') {
  const doc = await vscode.workspace.openTextDocument(uri);
  const to = ext ?? (uri.fsPath.toLowerCase().endsWith('.spen') ? '.pen' : '.spen');
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(uri.fsPath.replace(/\.s?pen$/i, '') + to),
    filters: to === '.pen' ? { 'pen.dev design': ['pen'], 'Superpencil design': ['spen'] } : DESIGN_FILTERS,
    title: `Save a copy as ${to}`,
  });
  if (!target) return;
  await vscode.workspace.fs.writeFile(target, Buffer.from(doc.getText()));
  const pick = await vscode.window.showInformationMessage(`Saved a copy as ${path.basename(target.fsPath)}`, 'Open');
  if (pick === 'Open') await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
}

/** Version history's "Open a copy": the earlier version as a file of its own, where the user wants it, then opened. */
async function openVersionCopy(uri: vscode.Uri, text: string, t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  const ext = path.extname(uri.fsPath);
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(`${uri.fsPath.slice(0, -ext.length)} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}${ext}`),
    filters: DESIGN_FILTERS,
    title: 'Save the earlier version as',
  });
  if (!target) return false;
  if (samePath(target.fsPath, uri.fsPath)) throw new Error('choose another name: this one is the design you have open');
  await vscode.workspace.fs.writeFile(target, Buffer.from(text));
  await vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE);
  return true;
}

/** Title-bar button: open the active design visually, or pick a .spen/.pen file from the workspace. */
async function openPenEditor() {
  const active = activePenUri();
  if (active && isDesign(active.fsPath)) {
    await vscode.commands.executeCommand('vscode.openWith', active, VIEW_TYPE);
    return;
  }
  const files = await vscode.workspace.findFiles(DESIGN_GLOB, '**/node_modules/**', 500);
  type Item = vscode.QuickPickItem & { uri?: vscode.Uri; action?: 'new' | 'browse' };
  const items: Item[] = [
    { label: '$(new-file) New design…', action: 'new' },
    { label: '$(folder-opened) Open .spen / .pen file from disk…', action: 'browse' },
  ];
  if (files.length) items.push({ label: 'Workspace', kind: vscode.QuickPickItemKind.Separator });
  for (const uri of files.sort((a, b) => a.fsPath.localeCompare(b.fsPath))) {
    items.push({ label: path.basename(uri.fsPath), description: vscode.workspace.asRelativePath(path.dirname(uri.fsPath)), uri });
  }
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Open a design in Superpencil' });
  if (!pick) return;
  if (pick.action === 'new') return newPenFile();
  let uri = pick.uri;
  if (pick.action === 'browse') {
    const chosen = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Superpencil / pen.dev design': ['spen', 'pen'] } });
    uri = chosen?.[0];
  }
  if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
}

async function newPenFile() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const uri = await vscode.window.showSaveDialog({
    defaultUri: folder ? vscode.Uri.joinPath(folder, 'untitled.spen') : undefined,
    filters: DESIGN_FILTERS,
  });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(JSON.stringify({ version: '2.21', children: [] }, null, 2)));
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE);
}

// ---------- logging: Output panel ("Superpencil") + ~/.pen-editor/logs/webview.log ----------

let output: vscode.OutputChannel | undefined;
const LOG_FILE = path.join(PEN_HOME, 'logs', 'webview.log');

function writeLog(file: string, level: string, message: string) {
  output ??= vscode.window.createOutputChannel('Superpencil');
  const line = `${new Date().toISOString()} [${level}] ${file}: ${message}`;
  output.appendLine(line);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    // Keep the log small: start over past 2 MB.
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2_000_000) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {
    /* logging must never break the editor */
  }
}

function themeKind(): 'dark' | 'light' {
  const k = vscode.window.activeColorTheme.kind;
  return k === vscode.ColorThemeKind.Light || k === vscode.ColorThemeKind.HighContrastLight ? 'light' : 'dark';
}

/** Copy / paste style, shared by every design open in this window. */
let styleClip: any = null;

/** A PNG onto the system clipboard as a picture (Windows, macOS, Linux with xclip or wl-copy). */
async function copyImageToClipboard(png: Buffer) {
  const file = path.join(os.tmpdir(), `superpencil-copy-${process.pid}.png`);
  fs.writeFileSync(file, png);
  const q = (s: string) => s.replace(/'/g, "''");
  const cmd =
    process.platform === 'win32'
      ? `powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Image]::FromFile('${q(file)}'); [System.Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()"`
      : process.platform === 'darwin'
        ? `osascript -e 'set the clipboard to (read (POSIX file "${file}") as «class PNGf»)'`
        : `(command -v wl-copy >/dev/null && wl-copy --type image/png < "${file}") || xclip -selection clipboard -t image/png -i "${file}"`;
  const r = await run(cmd);
  if (!r.ok) throw new Error(process.platform === 'linux' ? 'install xclip or wl-clipboard to copy pictures' : 'the system clipboard refused the picture');
}

function dataUrlToBuffer(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',');
  const meta = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  return meta.includes(';base64') ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body), 'utf8');
}

class PenEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const webviewRoot = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    const docDir = vscode.Uri.file(path.dirname(document.uri.fsPath));
    const roots = [webviewRoot, docDir, ...(vscode.workspace.workspaceFolders?.map(f => f.uri) ?? [])];
    panel.webview.options = { enableScripts: true, localResourceRoots: roots };
    panel.webview.html = await this.html(panel.webview, webviewRoot);

    // Text the webview is known to have; used to avoid echoing its own edits back.
    let webviewText = document.getText();
    const post = (m: any) => panel.webview.postMessage(m);

    const sendLoad = () =>
      post({
        type: 'load',
        text: document.getText(),
        fileName: path.basename(document.uri.fsPath),
        baseUri: panel.webview.asWebviewUri(docDir).toString() + '/',
        theme: themeKind(),
        // The editor starts in performance mode on machines with little memory (until the user chooses).
        memoryGb: os.totalmem() / 2 ** 30,
      });

    bridge.register(document, panel);
    const history = historyOf(document);
    history?.session.start(webviewText);
    /** VS Code did not take the last edit (see write). */
    let refused = false;
    /**
     * Makes `text` the document's text, after the edits before it. VS Code refuses an edit when the document changed
     * while it was on its way: then it is made again. `own`: the editor has this text already, no need to send it back.
     */
    const write = (text: string, own = true) =>
      writeInOrder(document, async () => {
        for (let i = 0; i < 6; i++) {
          if (text === document.getText()) break;
          // Refused once: the editor may have been sent the other change meanwhile, so it hears about this one too.
          if (own && !i) webviewText = text;
          const edit = new vscode.WorkspaceEdit();
          edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
          if (await vscode.workspace.applyEdit(edit)) break;
          if (i === 5) {
            refused = true;
            post({ type: 'editRefused' });
            throw new Error('VS Code did not accept the change to the file, try again');
          }
          await new Promise(r => setTimeout(r, 30 * (i + 1)));
        }
        refused = false;
      });
    let savedByUser = false;
    const subs: vscode.Disposable[] = [];
    subs.push(
      panel.webview.onDidReceiveMessage(async m => {
        if (bridge.onWebviewMessage(document, m)) return;
        switch (m?.type) {
          case 'ready':
            webviewText = document.getText();
            sendLoad();
            bridge.markLoaded(document);
            break;
          case 'edit':
            if (typeof m.text === 'string') await write(m.text).catch(e => writeLog(path.basename(document.uri.fsPath), 'error', String(e)));
            break;
          case 'history': {
            // Version history (extension/history.ts); 'openCopy' is here because it asks where to put the file.
            let result: any;
            try {
              if (!history) throw new Error('this design is not a file on disk, so it has no version history');
              await settled(document);
              if (m.op === 'openCopy') result = await openVersionCopy(document.uri, await history.store.read(String(m.version)), Number(m.t));
              else if (m.op === 'settled') {
                if (refused) throw new Error('VS Code did not accept the change to the file, try again');
              } else if (m.op === 'putBack') {
                // For a design the editor could not open: straight into the file; the editor opens what arrives.
                const text = await history.store.read(String(m.version));
                await history.handle({ op: 'beforeRestore' });
                await write(text, false);
              } else result = await history.handle(m);
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            if (m.id !== undefined) post({ type: 'response', id: m.id, result: result ?? null });
            break;
          }
          case 'save':
            // Give a just-sent edit a moment to land before saving.
            setTimeout(async () => {
              await settled(document);
              if (await document.save()) post({ type: 'saved' });
            }, 50);
            break;
          case 'saveAs':
            await vscode.commands.executeCommand('workbench.action.files.saveAs');
            break;
          case 'saveCopy':
            // Let a just-sent edit land first, as for 'save'.
            setTimeout(() => saveCopyAs(document.uri, m.ext === '.pen' || m.ext === '.spen' ? m.ext : undefined), 50);
            break;
          case 'download': {
            const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(docDir, String(m.name ?? 'export')) });
            if (!target) return;
            await vscode.workspace.fs.writeFile(target, dataUrlToBuffer(m.dataUrl));
            vscode.window.showInformationMessage(`Exported ${path.basename(target.fsPath)}`);
            break;
          }
          case 'saveFiles': {
            const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, defaultUri: docDir, openLabel: 'Export here' });
            if (!picked?.[0]) return;
            for (const f of m.files ?? []) await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(picked[0], f.name), dataUrlToBuffer(f.dataUrl));
            vscode.window.showInformationMessage(`Exported ${(m.files ?? []).length} file(s)`);
            break;
          }
          case 'writeFile': {
            let ok = false;
            try {
              const rel = String(m.relPath).replace(/\\/g, '/');
              if (!rel.includes('..')) {
                const target = vscode.Uri.joinPath(docDir, rel);
                await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
                await vscode.workspace.fs.writeFile(target, dataUrlToBuffer(m.dataUrl));
                ok = true;
              }
            } catch {
              ok = false;
            }
            post({ type: 'response', id: m.id, result: ok });
            break;
          }
          case 'exportFolder': {
            // Export everything: one folder per design, then one message per picture (see exportFolder below).
            let result: any;
            try {
              result = await this.exportFolder(document, m);
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'fetchPage': {
            // HTML import from a web address: the webview cannot read other sites, the extension host can.
            let result: any;
            try {
              result = await fetchPage(String(m.url));
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'styleClipboard': {
            // Copy / paste style (Ctrl+Alt+C / V): kept here so every open design shares it.
            if (m.style) styleClip = m.style;
            post({ type: 'response', id: m.id, result: m.style ? true : styleClip });
            break;
          }
          case 'clipboardImage': {
            // Copy as PNG: a VS Code page may not put pictures on the clipboard, so the extension does.
            let result: any = true;
            try {
              await copyImageToClipboard(dataUrlToBuffer(String(m.dataUrl)));
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'clipboardWrite': {
            // Copied layers: note which design they came from, so another design can tell and fetch their files.
            let text = String(m.text ?? '');
            try {
              const p = JSON.parse(text);
              if (p && Array.isArray(p.penNodes)) text = JSON.stringify({ ...p, source: document.uri.fsPath });
            } catch {
              /* plain text */
            }
            await vscode.env.clipboard.writeText(text);
            post({ type: 'response', id: m.id, result: true });
            break;
          }
          case 'clipboardRead': {
            const text = await vscode.env.clipboard.readText();
            let sameFile = true;
            let sourceDir: string | undefined;
            try {
              const p = JSON.parse(text);
              if (p && Array.isArray(p.penNodes) && typeof p.source === 'string') {
                sameFile = path.resolve(p.source).toLowerCase() === document.uri.fsPath.toLowerCase();
                sourceDir = path.dirname(p.source);
              }
            } catch {
              /* plain text */
            }
            post({ type: 'response', id: m.id, result: { text, sameFile, sourceDir } });
            break;
          }
          case 'clipboardPictures': {
            // Pasting a picture: files copied in Explorer or Finder, which the page is not given.
            let result: any;
            try {
              result = { files: await clipboardPictures() };
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'copyAssets': {
            // Pasting layers from another design: bring the files they point at (see copyAssets.ts).
            let result: any = { map: {}, copied: 0 };
            try {
              result = copyAssets(String(m.sourceDir ?? ''), path.dirname(document.uri.fsPath), (m.paths ?? []) as string[]);
            } catch {
              /* nothing copied */
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'mediaChunk': {
            let result: any;
            try {
              result = bridge.mediaChunk(m.token, m.offset, m.length);
            } catch (e) {
              result = { error: e instanceof Error ? e.message : String(e) };
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'listDesigns': {
            // Other designs in the workspace, as paths relative to this one (for importing them as libraries).
            let result: string[] = [];
            try {
              const found = await vscode.workspace.findFiles('**/*.{spen,pen}', '**/node_modules/**', 300);
              const from = docDir.path.endsWith('/') ? docDir.path : docDir.path + '/';
              result = found
                .filter(u => u.toString() !== document.uri.toString())
                .map(u => {
                  const a = from.split('/').filter(Boolean), b = u.path.split('/').filter(Boolean);
                  let i = 0;
                  while (i < a.length && i < b.length - 1 && a[i].toLowerCase() === b[i].toLowerCase()) i++;
                  return (i === a.length ? './' : '../'.repeat(a.length - i)) + b.slice(i).join('/');
                })
                .sort();
            } catch {
              result = [];
            }
            post({ type: 'response', id: m.id, result });
            break;
          }
          case 'notify':
            vscode.window.showInformationMessage(String(m.text));
            break;
          case 'log':
            writeLog(path.basename(document.uri.fsPath), String(m.level), String(m.message));
            break;
          case 'registerMcp':
            // The guide's "Connect Claude Code" button.
            void vscode.commands.executeCommand('penEditorRemake.registerMcp');
            break;
          case 'reload':
            writeLog(path.basename(document.uri.fsPath), 'info', 'editor reloaded by user');
            panel.webview.html = await this.html(panel.webview, webviewRoot);
            break;
        }
      }),
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document.uri.toString() !== document.uri.toString() || !e.contentChanges.length) return;
        history?.session.changed();
        const text = document.getText();
        if (text === webviewText) return;
        webviewText = text;
        post({ type: 'update', text });
      }),
      vscode.workspace.onDidSaveTextDocument(d => {
        if (d.uri.toString() !== document.uri.toString()) return;
        post({ type: 'saved' });
        // Auto save writes at every pause: those are left to the version kept every ten minutes.
        if (savedByUser) history?.session.saved();
        savedByUser = false;
      }),
      vscode.workspace.onWillSaveTextDocument(e => {
        if (e.document.uri.toString() === document.uri.toString()) savedByUser = e.reason === vscode.TextDocumentSaveReason.Manual;
      }),
      vscode.window.onDidChangeActiveColorTheme(() => post({ type: 'theme', theme: themeKind() })),
    );
    // Scripts, shaders and images next to the .pen file re-render when they change on disk.
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(docDir, '**/*.{js,glsl,frag,png,jpg,jpeg,webp,gif,svg}'));
    let assetTimer: NodeJS.Timeout | undefined;
    const assetsChanged = (uri: vscode.Uri) => {
      // A picture that was just exported is new: no layer can be showing it.
      const exported = recentExport(uri.fsPath);
      if (exported === 'new') return;
      // Everything is loaded again after this, scripts and shaders too: while an export replaces one file after the
      // other, wait for the last one.
      clearTimeout(assetTimer);
      assetTimer = setTimeout(() => post({ type: 'assetsChanged' }), exported ? 4000 : 120);
    };
    subs.push(watcher, watcher.onDidChange(assetsChanged), watcher.onDidCreate(assetsChanged), watcher.onDidDelete(assetsChanged));
    panel.onDidDispose(() => subs.forEach(s => s.dispose()));
  }

  /** The file each design exported last, for "Open the folder". */
  private readonly lastExport = new Map<string, string>();

  /**
   * Export everything (ui/ExportAll.tsx). The page never names a folder: it asks for the system's folder dialog, and
   * what was picked there is kept here, per design. It then sends one file at a time by its name inside that folder,
   * which exportFolder.ts checks again.
   */
  private async exportFolder(document: vscode.TextDocument, m: any): Promise<any> {
    const design = document.uri.toString();
    const all = this.context.globalState.get<Record<string, string>>('exportFolders') ?? {};
    const folder = isFolder(all[design]) ? all[design] : undefined;
    const about = (p: string) => ({ name: path.basename(p) || p, path: p });
    switch (m.action) {
      case 'get':
        return folder ? about(folder) : null;
      case 'pick': {
        const picked = await vscode.window.showOpenDialog({
          canSelectFolders: true,
          canSelectFiles: false,
          defaultUri: vscode.Uri.file(folder ?? path.dirname(document.uri.fsPath)),
          openLabel: 'Export here',
          title: 'Where should the pictures go?',
        });
        if (!picked?.[0]) return null;
        await this.context.globalState.update('exportFolders', rememberFolder(all, design, picked[0].fsPath));
        return about(picked[0].fsPath);
      }
      case 'check':
        return { existing: folder ? existingIn(folder, m.files) : [] };
      case 'write': {
        if (!folder) return { error: 'The folder is not there any more. Pick it again.', stop: true };
        const r = writeExport(folder, m.file, dataUrlToBuffer(String(m.dataUrl)), m.overwrite === true);
        if ('ok' in r) this.lastExport.set(design, r.path);
        return 'ok' in r ? { ok: true } : r;
      }
      case 'reveal': {
        // Shows the folder with the last picture selected in it, or just the folder.
        const file = this.lastExport.get(design);
        if (file && fs.existsSync(file)) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
        else if (folder) await vscode.env.openExternal(vscode.Uri.file(folder));
        return true;
      }
      default:
        return null;
    }
  }

  private async html(webview: vscode.Webview, root: vscode.Uri): Promise<string> {
    const indexUri = vscode.Uri.joinPath(root, 'index.html');
    let html = Buffer.from(await vscode.workspace.fs.readFile(indexUri)).toString('utf8');
    const base = webview.asWebviewUri(root).toString();
    html = html.replace(/(src|href)="\.\/assets\//g, `$1="${base}/assets/`).replace(/ crossorigin/g, '');
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} https: data: blob:`,
      `media-src ${webview.cspSource} https: data: blob:`,
      `font-src ${webview.cspSource} https://fonts.gstatic.com https://unpkg.com data:`,
      `style-src ${webview.cspSource} 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com`,
      `script-src ${webview.cspSource} 'unsafe-eval'`,
      `connect-src ${webview.cspSource} https: data: blob:`,
      `frame-src https: http:`,
      // Script nodes run in a sandboxed Web Worker created from a blob URL.
      `worker-src blob:`,
    ].join('; ');
    return html.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${csp}">`);
  }
}
