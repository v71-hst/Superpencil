// Superpencil MCP server (stdio). One process per AI chat (Claude Code, Codex, ...): it talks to the bridge of the
// Superpencil app and of every open VS Code window, lets the chat pick which .pen file to work on, and holds
// an edit lock on it so other chats can't clobber it.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { GUIDE, GUIDE_TOPICS, findTextures } from './guide';
import { SKILLS, SKILL_INDEX, findSkill } from './skills';
import { importFigFile, isFigFile } from '../src/import/figma';
import { REASONS, type Version } from '../src/editor/historyCore';

const BRIDGE_DIR = path.join(os.homedir(), '.pen-editor', 'bridges');

type BridgeInfo = { port: number; token: string; pid: number; window: string; folders: string[]; lastFocused: number; file: string };
type FileInfo = { path: string; name: string; open: boolean; dirty: boolean; window: string; lock: null | { session: string; label: string; you: boolean; idleSeconds: number } };

const tag = crypto.randomBytes(2).toString('hex');
const session = { id: crypto.randomUUID(), label: `AI chat ${tag}` };
let labelSet = false;

/** Names the session after the connecting client ("Claude chat 3f2a", "Codex chat 91c0"). */
function clientLabel(name: string | undefined) {
  const n = (name ?? '').toLowerCase();
  if (n.includes('claude')) return `Claude chat ${tag}`;
  if (n.includes('codex')) return `Codex chat ${tag}`;
  return name ? `${name.slice(0, 30)} chat ${tag}` : `AI chat ${tag}`;
}
let selected: { path: string; bridge: BridgeInfo; readOnly: boolean } | null = null;

function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === 'EPERM';
  }
}

async function rpc(b: BridgeInfo, method: string, params: any = {}, timeoutMs = 90_000): Promise<any> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${b.port}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-pen-token': b.token },
      body: JSON.stringify({ method, params, session }),
      signal: ctl.signal,
    });
    const body: any = await res.json();
    if (body.error) throw new Error(body.error);
    return body.result;
  } finally {
    clearTimeout(t);
  }
}

/** The Superpencil app and the VS Code windows running the extension (stale registry entries are removed). */
async function bridges(): Promise<BridgeInfo[]> {
  let files: string[] = [];
  try {
    files = fs.readdirSync(BRIDGE_DIR).filter(f => f.endsWith('.json'));
  } catch {
    return [];
  }
  const out: BridgeInfo[] = [];
  await Promise.all(
    files.map(async f => {
      const full = path.join(BRIDGE_DIR, f);
      let info: BridgeInfo;
      try {
        info = { ...JSON.parse(fs.readFileSync(full, 'utf8')), file: full };
      } catch {
        return;
      }
      try {
        await rpc(info, 'ping', {}, 2000);
        out.push(info);
      } catch {
        if (!pidAlive(info.pid)) fs.rmSync(full, { force: true });
      }
    }),
  );
  return out.sort((a, b) => b.lastFocused - a.lastFocused);
}

async function allFiles(includeClosed: boolean): Promise<(FileInfo & { bridge: BridgeInfo })[]> {
  const bs = await bridges();
  const lists = await Promise.all(bs.map(async b => ((await rpc(b, 'listFiles', { includeClosed }).catch(() => [])) as FileInfo[]).map(f => ({ ...f, bridge: b }))));
  // A closed file may show up in several windows; prefer the window that has it open, then the most recent window.
  const seen = new Map<string, FileInfo & { bridge: BridgeInfo }>();
  for (const f of lists.flat()) {
    const k = f.path.toLowerCase();
    const cur = seen.get(k);
    if (!cur || (f.open && !cur.open)) seen.set(k, f);
  }
  return [...seen.values()];
}

function norm(p: string) {
  return p.replace(/\\/g, '/').toLowerCase();
}

async function resolveFile(file: string) {
  const files = await allFiles(true);
  if (!files.length) throw new Error('No design editor is running (or it knows no .spen/.pen files): open the Superpencil app, or VS Code with the Superpencil extension.');
  const want = norm(file.trim());
  let hits = files.filter(f => norm(f.path) === want);
  if (!hits.length && path.isAbsolute(file)) {
    // Not known anywhere: open it in the most recently used app or window.
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
    const b = (await bridges())[0];
    return { path: path.resolve(file), name: path.basename(file), open: false, dirty: false, window: b.window, lock: null, bridge: b };
  }
  if (!hits.length) hits = files.filter(f => norm(f.path).endsWith('/' + want.replace(/^\.?\//, '')));
  if (!hits.length) hits = files.filter(f => norm(f.name) === want || norm(f.name) === want + '.spen' || norm(f.name) === want + '.pen');
  if (!hits.length) hits = files.filter(f => norm(f.name).includes(want));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`No .spen/.pen file matches "${file}". Use list_open_files (include_closed: true) to see available files.`);
  throw new Error(`"${file}" is ambiguous; use the full path. Matches:\n${hits.map(h => '- ' + h.path).join('\n')}`);
}

function requireSelected() {
  if (!selected) throw new Error('No file selected for this chat. Call list_open_files, then select_file.');
  return selected;
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml' };

/** Reads an image file (absolute, or relative to the selected design) as a data URL for the editor to measure. */
function readImage(file: string) {
  const full = path.isAbsolute(file) ? file : path.resolve(path.dirname(requireSelected().path), file);
  const type = IMAGE_TYPES[path.extname(full).toLowerCase()];
  if (!type) throw new Error(`not an image file: ${file} (png, jpg, webp, gif, bmp or svg)`);
  if (!fs.existsSync(full)) throw new Error(`file not found: ${full}`);
  const buf = fs.readFileSync(full);
  if (buf.length > 40 * 1024 * 1024) throw new Error('image is larger than 40 MB');
  return `data:${type};base64,${buf.toString('base64')}`;
}

const dataOf = (dataUrl: string) => String(dataUrl).slice(String(dataUrl).indexOf(',') + 1);

/** Waiting AI Pen requests in every open design, across the app and all VS Code windows. */
async function pendingAll(): Promise<{ path: string; name: string; requests: any[] }[]> {
  const bs = await bridges();
  const lists = await Promise.all(bs.map(b => rpc(b, 'aiPenPending', {}, 10_000).catch(() => [])));
  return lists.flat();
}

async function commentsAll(): Promise<{ path: string; name: string; comments: any[] }[]> {
  const lists = await Promise.all((await bridges()).map(b => rpc(b, 'commentsPending', {}, 10_000).catch(() => [])));
  return lists.flat();
}

async function callEditor(method: string, params: any = {}, write = false) {
  const s = requireSelected();
  if (write && s.readOnly) throw new Error(`${path.basename(s.path)} is selected read-only because another chat holds the lock. Call select_file with force: true to take over (ask the user first).`);
  try {
    return await rpc(s.bridge, 'call', { path: s.path, method, params, write });
  } catch (e: any) {
    if (/fetch failed|ECONNREFUSED|aborted/i.test(String(e?.message))) throw new Error('Lost connection to the Superpencil window that had this file open. Call select_file again.');
    throw e;
  }
}

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const json = (v: any) => text(typeof v === 'string' ? v : JSON.stringify(v, null, 2));

function tool<T extends z.ZodRawShape>(name: string, description: string, shape: T, fn: (args: z.objectOutputType<T, z.ZodTypeAny>) => Promise<any>) {
  server.registerTool(name, { description, inputSchema: shape }, (async (args: any) => {
    try {
      return await fn(args);
    } catch (e: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${e?.message ?? e}` }], isError: true };
    }
  }) as any);
}

const server = new McpServer(
  { name: 'pen-editor', version: '3.0.1' },
  {
    instructions:
      'Superpencil: edit .spen/.pen UI designs open in the Superpencil app or VS Code (layers, layout, components, variables, vector art, screenshots, imports from HTML/Figma, reading images and videos). Start with list_open_files and select_file (takes an edit lock for this chat), read get_guide once, and before designing or reviewing load the fitting skills with design_skills (they keep designs from looking generic). Edit with apply_operations, then check with screenshot.',
  },
);

/**
 * Studio's own tools read pictures from an address, not from a file: this chat's server hands out the files it was
 * asked to export, and nothing else, on this computer only, under a path nobody can guess.
 */
const served = { base: '', files: new Map<string, string>() };
async function servePictures(files: Map<string, string>): Promise<string[]> {
  if (!files.size) return [];
  if (!served.base) {
    const secret = crypto.randomBytes(12).toString('hex');
    const web = http.createServer((req, res) => {
      const full = served.files.get(req.url ?? '');
      if (req.method !== 'GET' || !full || !fs.existsSync(full)) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
    });
    await new Promise<void>((done, fail) => web.once('error', fail).listen(0, '127.0.0.1', done));
    web.unref();
    served.base = `http://127.0.0.1:${(web.address() as { port: number }).port}/${secret}`;
  }
  const at = new URL(served.base);
  return [...files].map(([name, full]) => {
    // Two frames can both have a "Background.png".
    const url = `${served.base}/${crypto.createHash('sha1').update(full).digest('hex').slice(0, 8)}/${encodeURIComponent(name)}`;
    served.files.set(url.slice(at.origin.length), full);
    return url;
  });
}

// Descriptions start with what the tool does in plain words (tool search matches the start of a description) and
// stay short; the how-to detail lives in get_guide topics, which cost nothing until they are read.

tool('list_open_files', 'List the .spen/.pen designs open in Superpencil (the app and VS Code windows), with unsaved state and which chat holds each edit lock. include_closed: also recent and workspace files that are not open.', { include_closed: z.boolean().optional() }, async ({ include_closed }) => {
  const files = await allFiles(!!include_closed);
  if (!files.length) return text('No .spen/.pen files are open. Use include_closed: true to list others, or ask the user to open one.');
  const lines = files.map(f => {
    const lock = f.lock ? (f.lock.you ? 'locked by you' : `LOCKED by "${f.lock.label}" (idle ${f.lock.idleSeconds}s)`) : 'unlocked';
    const sel = selected && norm(selected.path) === norm(f.path) ? ' ← selected' : '';
    return `- ${f.name}${f.open ? '' : ' (not open)'}${f.dirty ? ' (unsaved changes)' : ''} — ${lock} — window "${f.window}"\n  ${f.path}${sel}`;
  });
  return text(lines.join('\n'));
});

tool(
  'select_file',
  'Choose the design this chat works on and take its edit lock (opens it if needed). Refused while another chat is actively editing it unless force: true; a holder idle over 2 minutes is taken over. label names this chat for the user.',
  { file: z.string().describe('Path, workspace-relative path or file name'), label: z.string().optional(), force: z.boolean().optional() },
  async ({ file, label, force }) => {
    if (label) {
      session.label = label.slice(0, 60);
      labelSet = true;
    }
    const f = await resolveFile(file);
    if (selected && norm(selected.path) !== norm(f.path) && !selected.readOnly) await rpc(selected.bridge, 'release', { path: selected.path }).catch(() => undefined);
    try {
      const r = await rpc(f.bridge, 'claim', { path: f.path, force: !!force });
      selected = { path: r.path, bridge: f.bridge, readOnly: false };
      const summary = await callEditor('summary').catch(() => null);
      return text(
        `Selected ${r.name} (edit lock held by this chat as "${session.label}").${r.warning ? `\nWARNING: ${r.warning}` : ''}\n` +
          (summary ? `\n${JSON.stringify(summary, null, 2)}` : ''),
      );
    } catch (e: any) {
      if (/locked by another \w+ session/.test(e.message)) {
        selected = { path: f.path, bridge: f.bridge, readOnly: true };
        return text(`Selected ${f.name} READ-ONLY. ${e.message}`);
      }
      throw e;
    }
  },
);

tool('file', 'Save the selected design to disk (action "save", needs the edit lock), release this chat\'s edit lock so another chat can edit it ("release"), list its earlier versions ("versions"), or go back to one ("restore" with its id in version; needs the edit lock, one undoable edit).', { action: z.enum(['save', 'release', 'versions', 'restore']), version: z.string().optional() }, async ({ action, version }) => {
  const s = requireSelected();
  if (action === 'versions') {
    const list: Version[] = await rpc(s.bridge, 'versions', { path: s.path });
    if (!list.length) return text('No earlier versions yet. One is kept before an AI edits, on save and while the user works.');
    return text(`Newest first:\n${list.reverse().slice(0, 60).map(v => `- ${v.id}  ${new Date(v.t).toLocaleString()}  ${v.name ? `"${v.name}" (${REASONS[v.reason]})` : REASONS[v.reason]}`).join('\n')}${list.length > 60 ? `\n(${list.length - 60} older ones are in the editor's Version history.)` : ''}`);
  }
  if (action === 'restore') {
    if (!version) throw new Error('restore needs version: an id from action "versions"');
    const r = await rpc(s.bridge, 'restoreVersion', { path: s.path, version });
    return text(`Restored ${path.basename(s.path)} to that version (not saved to disk yet). What was there before is kept as a version too.${r.notes?.length ? `\n${r.notes.join('\n')}` : ''}`);
  }
  if (action === 'release') {
    await rpc(s.bridge, 'release', { path: s.path });
    selected = { ...s, readOnly: true };
    return text(`Released the lock on ${path.basename(s.path)} (still selected read-only).`);
  }
  const r = await rpc(s.bridge, 'save', { path: s.path });
  return text(r.saved ? `Saved ${path.basename(s.path)}.` : 'Save was not completed.');
});

tool('get_editor_state', 'Summary of the selected design: top-level frames, node, component and variable counts, themes, and the user\'s selection.', {}, async () => json(await callEditor('summary')));

const TOPICS = Object.keys(GUIDE_TOPICS);
tool(
  'get_guide',
  `Reference for the .pen format and apply_operations syntax (read once before editing). topic for more: ${TOPICS.join(', ')}.`,
  { topic: z.enum(TOPICS as [string, ...string[]]).optional(), find: z.string().max(80).optional().describe('With topic "textures": words to look for in the texture library and the gradient presets, e.g. "stripes", "lightning", "gold"') },
  async ({ topic, find }) => text(find && (!topic || topic === 'textures') ? findTextures(find) : topic ? GUIDE_TOPICS[topic] : GUIDE),
);

tool(
  'design_skills',
  `Design skills: rules, numbers and a finishing checklist for layout, typography, colors, UI, writing, accessibility, review and more. Without names: the index of skills and when to use each. names: load those skills (several in one call; e.g. ${SKILLS.slice(0, 4).map(s => s.name).join(', ')}). Load the fitting ones before designing, restyling or reviewing.`,
  { names: z.array(z.string()).max(SKILLS.length).optional().describe('Skill names, e.g. ["un-ai", "layout"]') },
  async ({ names }) => {
    if (!names?.length) return text(SKILL_INDEX);
    const found = new Map<string, string>();
    const unknown: string[] = [];
    for (const n of names) {
      const s = findSkill(n);
      if (s) found.set(s.name, s.text);
      else unknown.push(n);
    }
    if (!found.size) throw new Error(`no design skill is called ${unknown.map(n => `"${n}"`).join(', ')}. The skills are: ${SKILLS.map(s => s.name).join(', ')}`);
    return text([...found.values()].join('\n\n---\n\n') + (unknown.length ? `\n\n(Not found: ${unknown.join(', ')}. The skills are: ${SKILLS.map(s => s.name).join(', ')}.)` : ''));
  },
);

// The same skills as prompts, so the user can start one from the chat's slash menu.
for (const s of SKILLS) {
  server.registerPrompt(
    s.name,
    { title: s.title, description: s.when, argsSchema: { target: z.string().optional().describe('What to apply it to (a frame, a screen, "the selection"). Default: the selection, or the whole file.') } },
    ({ target }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Apply the design skill below to ${target?.trim() || 'what I have selected in Superpencil (or the whole selected file if nothing is selected)'}. Use the pen-editor tools: look at the design first (selection, get_tree, screenshot), make the changes with apply_operations${s.name === 'interface-review' ? ' only if I ask you to fix what you find' : ''}, then run the skill's "Check before you finish" list and tell me what you ${s.name === 'interface-review' ? 'found' : 'changed'}.\n\n${s.text}`,
          },
        },
      ],
    }),
  );
}

tool(
  'get_tree',
  'Outline of the layer tree, one line per node (id, size, layout, fill, text). Start shallow; drill in with root_id.',
  { root_id: z.string().optional(), depth: z.number().int().min(1).max(20).optional(), expand_instances: z.boolean().optional() },
  async a => text(await callEditor('tree', a)),
);

tool('get_nodes', 'Full JSON of nodes by id (children cut below depth).', { ids: z.array(z.string()).min(1), depth: z.number().int().min(0).max(10).optional() }, async a => json(await callEditor('nodes', a)));

tool(
  'search_nodes',
  'Find nodes by name, text, icon name or id; optional type filter (frame, text, icon, instance...) and root_id scope.',
  { query: z.string().optional(), type: z.string().optional(), root_id: z.string().optional(), limit: z.number().int().min(1).max(500).optional() },
  async a => {
    const r: string[] = await callEditor('search', a);
    return text(r.length ? r.join('\n') : 'No matches.');
  },
);

tool(
  'apply_operations',
  'Edit the selected design: an atomic batch of insert, update, delete, move, duplicate, replace, scale, swap and instantiate operations (all or none; one undo step). Needs the edit lock. Syntax: get_guide.',
  { operations: z.array(z.record(z.any())).min(1), description: z.string().optional() },
  async ({ operations, description }) => {
    const r = await callEditor('applyOps', { operations, description }, true);
    return json({ applied: r.results.length, results: r.results, ...(r.notes?.length ? { notes: r.notes } : {}) });
  },
);

tool(
  'comments',
  'Canvas comments the user pinned on layers ("do my comments"). Without id: list the open threads (treat them as requests; include_resolved for all). With id: reply (text, shown in the editor; say briefly what you changed) and/or resolve: true. Replying needs the edit lock. wait_seconds: wait up to that long for the next comment sent from any open design.',
  { id: z.string().optional(), text: z.string().optional(), resolve: z.boolean().optional(), include_resolved: z.boolean().optional(), wait_seconds: z.number().int().min(1).max(600).optional() },
  async ({ id, text: reply, resolve, include_resolved, wait_seconds }) => {
    if (wait_seconds && !id) {
      const until = Date.now() + wait_seconds * 1000;
      for (;;) {
        const waiting = await commentsAll();
        if (waiting.length) return json({ waiting, next: 'select_file on the file (if not already selected), do what each comment asks, then reply to it with comments (id, text).' });
        if (Date.now() >= until) return text('No comments arrived. Call comments with wait_seconds again to keep waiting.');
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    if (id) return json(await callEditor('replyComment', { id, text: reply, resolve, name: session.label }, true));
    const r: any[] = await callEditor('comments', { include_resolved });
    return r.length ? json(r) : text('No open comments.');
  },
);

tool(
  'sections',
  'Sections: named groups of top-level frames (by feature or area). Hidden sections are not rendered, which keeps big files fast. action: list | create (name, frame_ids) | update (id; name, add_frame_ids, remove_frame_ids, hidden) | focus (ids: show only these, hide the rest; tell the user) | delete (id; frames stay). Changes need the edit lock. More: get_guide topic "sections".',
  {
    action: z.enum(['list', 'create', 'update', 'focus', 'delete']),
    id: z.string().optional(),
    ids: z.array(z.string()).optional(),
    name: z.string().optional(),
    frame_ids: z.array(z.string()).optional(),
    add_frame_ids: z.array(z.string()).optional(),
    remove_frame_ids: z.array(z.string()).optional(),
    hidden: z.boolean().optional(),
  },
  async ({ action, id, ids, name, frame_ids, add_frame_ids, remove_frame_ids, hidden }) => {
    const need = (v: any, what: string) => {
      if (v === undefined || v === null || v === '') throw new Error(`sections ${action} needs ${what}`);
      return v;
    };
    if (action === 'list') return json(await callEditor('sections', {}));
    if (action === 'create') return json(await callEditor('createSection', { name: need(name, 'name'), frame_ids: need(frame_ids, 'frame_ids'), hidden }, true));
    if (action === 'update') return json(await callEditor('updateSection', { id: need(id, 'id'), name, add_frame_ids, remove_frame_ids, hidden }, true));
    if (action === 'focus') return json(await callEditor('focusSections', { ids: need(ids, 'ids') }, true));
    return json(await callEditor('deleteSection', { id: need(id, 'id') }, true));
  },
);

tool(
  'lint_design',
  'Check a node or the whole design for problems: overflowing, overlapping or clipped text, missing icons, components, fonts or variables, zero-size nodes, and design lint (colours that duplicate a variable, tiny or low-contrast text, fractional positions, empty or hidden layers, too many fonts), and flaws in the pictures it uses (bands, cut-off glows, light rims, too few pixels). layout_only: just the rendering problems. Run after larger edits.',
  { id: z.string().optional(), layout_only: z.boolean().optional() },
  async ({ id, layout_only }) => {
    if (layout_only) {
      const r: string[] = await callEditor('checkLayout', { id });
      return text(r.length ? r.join('\n') : 'No problems found.');
    }
    const r: any[] = await callEditor('lint', { id });
    if (!r.length) return text('No problems found.');
    return text(r.map(i => `${i.severity}: ${i.message}${i.key ? ` [#${i.key}]` : ''}${i.fix ? ` (fix: ${JSON.stringify(i.fix.changes)})` : ''}`).join('\n'));
  },
);

tool(
  'export_roblox',
  'A design\'s exact Roblox values, so nothing is measured by eye. EXPERIMENTAL. action "plan" (default): what a frame becomes, the pictures it needs, what cannot be carried over. "sheet": every object with its property values, for building by hand. "pictures": saves the pictures to upload. "check": Luau that lists how a UI in Studio (hand-built too) differs from the design. ONLY when the user asks for the export itself: "build": Luau that builds or updates it and keeps what they changed in Studio; "file": a .rbxmx. How to: get_guide topic "roblox".',
  {
    id: z.string().describe('A frame, or any layer'),
    action: z.enum(['plan', 'sheet', 'pictures', 'build', 'check', 'file']).optional(),
    resize: z.enum(['fit', 'pixels', 'scale']).optional().describe('fit (default): shrinks and grows with the screen; pixels: one size; scale: fractions of the screen'),
    lists: z.enum(['live', 'placed']).optional().describe('live (default): auto layout becomes UIListLayout; placed: fixed positions'),
    into: z.string().optional().describe('Path in Studio, e.g. StarterGui.Shop (default: named after the frame)'),
    picture_scale: z.number().min(1).max(4).optional().describe('Pixels per design pixel, default 2'),
    uploaded: z.record(z.string()).optional().describe('Picture id or file name (or the URL it was uploaded from) -> rbxassetid://…; saved in the design'),
    update: z.enum(['all', 'layout', 'look', 'text']).optional().describe('build: change only this part of what is there'),
    dry_run: z.boolean().optional(),
    force: z.boolean().optional().describe('build: also overwrite what the user changed in Studio (ask first)'),
    save_path: z.string().optional().describe('build/check: write a ModuleScript (.luau) instead of returning the code. file: where the .rbxmx goes. pictures: the folder'),
  },
  async a => {
    const s = requireSelected();
    const settings = Object.fromEntries(Object.entries({ resize: a.resize, lists: a.lists, into: a.into, pictures: a.picture_scale }).filter(([, v]) => v !== undefined));
    const action = a.action ?? 'plan';
    const ask = (what: string, more: any = {}, write = false) => callEditor('roblox', { id: a.id, action: what, settings, ...more }, write);
    /** Writes a file, but never over one that is not Superpencil's own. `ours` is in the first lines of those. */
    const write = (target: string, content: string, ends: RegExp, ours: string) => {
      const full = path.resolve(path.dirname(s.path), target);
      if (!ends.test(full)) throw new Error(`save_path has to be a file that ends in ${ends.source.replace(/[\\$()?]/g, '').replace('|', ' or .')}: ${full}`);
      if (fs.existsSync(full) && !fs.readFileSync(full, 'utf8').slice(0, 600).includes(ours)) throw new Error(`${full} exists already and was not made by Superpencil, so it was left alone. Give another name in save_path.`);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
      return full;
    };
    const writeScript = (target: string, code: string) => write(target, code, /\.luau$/, 'from Superpencil');
    const safe = (name: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'design';
    let noted = '';
    if (a.uploaded) {
      await ask('plan', { uploaded: a.uploaded }, true);
      noted = 'The uploaded images are saved in the design.\n\n';
    }
    if (action === 'plan') return text(noted + (await ask('plan')).summary);
    if (action === 'sheet') {
      const r = await ask('sheet');
      return text(`${noted}${r.summary}\n\n${r.text}`);
    }
    if (action === 'pictures') {
      const r = await ask('pictures');
      const todo = r.pictures.filter((p: any) => !p.asset);
      if (!r.pictures.length) return text(`${noted}${r.name} needs no pictures.`);
      if (!todo.length) return text(`${noted}All ${r.pictures.length} pictures of ${r.name} have an uploaded image already:\n${r.pictures.map((p: any) => `- ${p.file} ${p.asset}`).join('\n')}`);
      const folder = path.resolve(path.dirname(s.path), a.save_path ?? path.join('roblox', safe(r.name)));
      fs.mkdirSync(folder, { recursive: true });
      const lines: string[] = [], failed: string[] = [];
      const made = new Map<string, string>();
      for (const p of todo) {
        try {
          const pic = await ask('picture', { picture: p.id });
          const full = path.join(folder, p.file);
          const png = Buffer.from(String(pic.dataUrl).split(',')[1], 'base64');
          if (a.save_path && fs.existsSync(full) && !fs.readFileSync(full).equals(png)) throw new Error('that folder has another picture of this name already, which was left alone. Give another folder in save_path');
          fs.writeFileSync(full, png);
          made.set(p.file, full);
          lines.push(`- ${p.id} ${p.file} ${pic.width}x${pic.height} (${p.why})`);
        } catch (e: any) {
          failed.push(`- ${p.file}: ${e?.message ?? e}`);
        }
      }
      const urls = await servePictures(made);
      return text(
        `${noted}${lines.length} picture(s) saved in ${folder}:\n${lines.join('\n')}${failed.length ? `\nNot made:\n${failed.join('\n')}` : ''}\n\nUploading puts them on the user's Roblox account: ask them first. Then either they upload the files and give you the ids, or Studio's upload_image takes these addresses (they work while this chat is open):\n${urls.join('\n')}\nThen call this again with uploaded: { "<file name or address>": "rbxassetid://..." }.`,
      );
    }
    if (action === 'file') {
      const r = await ask('model');
      const full = write(a.save_path ?? path.join('roblox', `${safe(r.name)}.rbxmx`), r.xml, /\.rbxmx$/, 'referent="Superpencil');
      return text(`${noted}Saved ${full}. In Studio: right-click StarterGui > Insert from File. (To update it later use action "build".)\n\n${r.summary}`);
    }
    const options = action === 'check' ? { mode: 'check' } : { mode: a.dry_run ? 'dry' : 'build', update: a.update, force: a.force };
    const r = await ask('script', { script: { ...options, into: a.into, module: !!a.save_path } });
    if (!a.save_path && r.code.length > 40_000) {
      // Too long to pass on by hand without wasting the chat.
      const full = writeScript(path.join('roblox', `${safe(r.name)}.luau`), r.code);
      return text(
        `${noted}The script is ${Math.round(r.code.length / 1024)} KB, too long to copy through this chat, so it is in ${full}. Ways to run it:\n- Call this again with save_path "<a folder that Studio's Script Sync mirrors>/${safe(r.name)}.luau": it becomes a ModuleScript in Studio, and you run one line.\n- The user pastes the file into Studio's command bar.\n- action "file" makes a .rbxmx for them to insert.\n- Export a part of it (a smaller id).\n\n${r.summary}`,
      );
    }
    if (!a.save_path) return text(`${noted}Run this in Studio (execute_luau, Edit) exactly as it is; it returns a report. To not copy code at all, pass save_path: a .luau file in a folder that Studio's Script Sync mirrors becomes a ModuleScript there.\n\n${r.code}`);
    const full = writeScript(a.save_path, r.code);
    const call = [action === 'check' ? 'check = true' : '', a.dry_run ? 'dry = true' : '', a.update && a.update !== 'all' ? `update = "${a.update}"` : '', a.force ? 'force = true' : '', a.into ? `into = ${JSON.stringify(a.into.replace(/^game\./, ''))}` : ''].filter(Boolean).join(', ');
    return text(`${noted}Saved ${full} (a ModuleScript). If that folder is mirrored by Studio's Script Sync, run there: return require(<path to the module>:Clone())({ ${call} }). Other options: dry = true, check = true, update = "layout" | "look" | "text", force = true, into = "StarterGui.Name". Delete the file when you are done: it is a tool, not part of the game.\n\n${r.summary}`);
  },
);

tool(
  'variables',
  'Design tokens (variables) and themes. Without arguments: read them, plus the most used colours that are not variables. variables: create or update by name (null deletes one); replace: true replaces them all; themes sets theme axes, e.g. {"Mode":["Light","Dark"]}. Changes need the edit lock.',
  { variables: z.record(z.any()).optional(), replace: z.boolean().optional(), themes: z.record(z.array(z.string())).optional() },
  async a => {
    if (!a.variables && !a.themes) return json(await callEditor('getVariables'));
    return json(await callEditor('setVariables', { variables: a.variables ?? {}, replace: a.replace, themes: a.themes }, true));
  },
);

tool('list_components', 'Reusable components in the selected design, with instance counts.', {}, async () => {
  const r: string[] = await callEditor('components');
  return text(r.length ? r.join('\n') : 'No components (mark a node reusable: true to create one).');
});

tool(
  'selection',
  'The user\'s selection in the editor. Without ids: what is selected (ids, summaries, JSON). ids: select those nodes to point the user at something; zoom: true also moves their view (only when they asked to be shown).',
  { ids: z.array(z.string()).optional(), zoom: z.boolean().optional() },
  async ({ ids, zoom }) => {
    if (ids) return json(await callEditor('setSelection', { ids, zoom }));
    const r = await callEditor('selection');
    return r.length ? json(r) : text('Nothing is selected in the editor.');
  },
);

server.registerTool(
  'screenshot',
  {
    description:
      'Screenshot a node (default: the selection) as a PNG to check the result. max_size: longest side (default 1280). background: "dark" | "light" | "checker" | #hex behind transparent art. sizes: an icon at several pixel sizes side by side, e.g. [256, 64, 32, 16]. devices: the whole screen laid out on Roblox devices, one labelled sheet plus what breaks on each: ["all"] or ids such as iphone-7, ipad-10:portrait, pc-1080, console; fit: true scales the design down instead (UIScale).',
    inputSchema: {
      id: z.string().optional(),
      scale: z.number().min(0.1).max(4).optional(),
      max_size: z.number().int().min(64).max(4096).optional(),
      background: z.string().optional(),
      sizes: z.array(z.number().int().min(8).max(1024)).max(8).optional(),
      devices: z.array(z.string()).max(16).optional(),
      fit: z.boolean().optional(),
    },
  },
  (async (a: any) => {
    try {
      const r = await callEditor('screenshot', a);
      const data = String(r.dataUrl).slice(String(r.dataUrl).indexOf(',') + 1);
      return { content: [{ type: 'image' as const, data, mimeType: 'image/png' }, { type: 'text' as const, text: `${r.width}×${r.height}px${r.text ? `\n${r.text}` : ''}` }] };
    } catch (e: any) {
      return { content: [{ type: 'text' as const, text: `Error: ${e?.message ?? e}` }], isError: true };
    }
  }) as any,
);

tool(
  'export_node',
  'Export a node to a png, jpg, svg or html file next to the design (default exports/<name>.<format>). Several at once: ids and/or scales / longest_side; path is then a folder, files are named after the layers (name@2x.png).',
  {
    id: z.string().optional(),
    ids: z.array(z.string()).min(1).max(200).optional(),
    format: z.enum(['png', 'jpg', 'svg', 'html']).optional(),
    scale: z.number().min(0.1).max(8).optional(),
    scales: z.array(z.number().min(0.1).max(8)).max(6).optional(),
    longest_side: z.number().int().min(8).max(8192).optional().describe('Pixels; Roblox takes at most 1024'),
    path: z.string().optional().describe('Relative to the design'),
  },
  async ({ id, ids, format, scale, scales, longest_side, path: target }) => {
    const s = requireSelected();
    if (!id && !ids) throw new Error('pass id or ids');
    if (ids || scales || longest_side) {
      const r = await rpc(s.bridge, 'export', { path: s.path, target, params: { ids: ids ?? [id], format, scale, scales, longest_side } }, 280_000);
      const list = `${r.written.length} file(s) in ${r.folder}${r.written.length ? `:\n${r.written.join('\n')}` : ''}`;
      return text(r.failed.length ? `${list}\n\nNot exported:\n${r.failed.join('\n')}` : list);
    }
    const r = await rpc(s.bridge, 'export', { path: s.path, target, params: { id, format, scale } });
    return text(`Exported to ${r.path}`);
  },
);

tool(
  'ai_pen_requests',
  'AI Pen drawing requests the user made on the canvas (a box plus a description, or a change to an AI Pen drawing). Draw each with ai_pen_draw. wait_seconds: wait up to that long for the next request in any open design (to keep drawing as they ask).',
  { wait_seconds: z.number().int().min(1).max(600).optional() },
  async ({ wait_seconds }) => {
    if (!wait_seconds) return json(await callEditor('aiPenRequests', {}));
    const until = Date.now() + wait_seconds * 1000;
    for (;;) {
      const pending = await pendingAll();
      if (pending.length) return json({ waiting: pending, next: 'select_file on the file (if not already selected), then draw each request with ai_pen_draw (request_id).' });
      if (Date.now() >= until) return text('No AI Pen requests arrived. Call ai_pen_requests with wait_seconds again to keep waiting.');
      await new Promise(r => setTimeout(r, 1500));
    }
  },
);

tool(
  'ai_pen_draw',
  'Draw with AI Pen: the user watches each call trace onto the canvas. One call per pass (big shapes, then details), screenshot between passes, check_drawing before done: true. svg: elements in the frame\'s own coordinates (no text or images). Target: request_id, frame_id (keep drawing) or x/y/width/height. Needs the edit lock. How to draw well: get_guide topic "drawing".',
  {
    request_id: z.string().optional(),
    frame_id: z.string().optional(),
    svg: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    parent: z.string().optional(),
    name: z.string().optional(),
    prompt: z.string().optional().describe('What it is, when there is no request'),
    clear: z.boolean().optional().describe('Empty the frame first'),
    done: z.boolean().optional().describe('Last pass'),
    match_aspect: z.boolean().optional().describe('First pass: height from the svg viewBox'),
  },
  async a => json(await callEditor('aiPenDraw', a, true)),
);

tool(
  'analyze_image',
  'Measure a reference image exactly: size, palette and every shape (box, area, colour, centre, kind), plus probes along rows, columns and rings, and zoom for a pixel-exact enlarged crop with a ruler. Source: path (image file) or id (a layer). For 1:1 remakes; details: get_guide topic "reference".',
  {
    path: z.string().optional(),
    id: z.string().optional(),
    scale: z.number().min(0.1).max(8).optional(),
    region: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
    threshold: z.number().min(1).max(441).optional(),
    max_shapes: z.number().int().min(1).max(1000).optional(),
    min_area: z.number().int().min(1).optional(),
    probes: z
      .object({
        rows: z.array(z.number()).max(40).optional(),
        cols: z.array(z.number()).max(40).optional(),
        rings: z.array(z.object({ cx: z.number(), cy: z.number(), r: z.number() })).max(20).optional(),
        threshold: z.number().min(1).max(441).optional(),
      })
      .optional(),
    zoom: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), scale: z.number().min(1).max(32).optional() }).optional(),
  },
  async a => {
    const { path: file, ...rest } = a;
    const r = await callEditor('analyzeImage', { ...rest, image: file ? readImage(file) : undefined });
    const content: any[] = [{ type: 'text', text: r.text }];
    if (r.zoom) content.push({ type: 'image', data: String(r.zoom).slice(String(r.zoom).indexOf(',') + 1), mimeType: 'image/png' });
    return { content };
  },
);

tool(
  'read_video',
  'Watch a video file (MP4, WebM) as numbered, timed frames: by default 12 frames of the whole clip on one sheet. Then narrow in with start/end, count (up to 60), every (seconds, for motion) or times with layout "frames" for large stills. No sound. Details: get_guide topic "video".',
  {
    path: z.string().describe('Absolute, or relative to the selected design'),
    start: z.number().min(0).optional(),
    end: z.number().min(0).optional(),
    count: z.number().int().min(1).max(60).optional(),
    every: z.number().positive().optional(),
    times: z.array(z.number().min(0)).max(60).optional(),
    layout: z.enum(['sheet', 'frames']).optional(),
    columns: z.number().int().min(1).max(8).optional(),
    max_size: z.number().int().min(64).max(2048).optional(),
  },
  async a => {
    const { path: given, ...rest } = a;
    const file = given.trim().replace(/^["']|["']$/g, '');
    const full = path.isAbsolute(file) ? file : path.resolve(selected ? path.dirname(selected.path) : process.cwd(), file);
    if (!/\.(mp4|m4v|mov|webm|mkv|ogv|avi)$/i.test(full)) throw new Error(`not a video file: ${file} (mp4, m4v, mov, webm, mkv, ogv, avi)`);
    if (!fs.existsSync(full)) throw new Error(`file not found: ${full}`);
    // Any open design will do: its editor decodes the video. Nothing in the design is read or changed.
    const host = selected ? { bridge: selected.bridge, path: selected.path } : (await allFiles(false)).find(f => f.open);
    if (!host) throw new Error('Open any design in Superpencil first: its editor is what decodes the video.');
    const r = await rpc(host.bridge, 'readVideo', { path: host.path, file: full, params: rest }, 300_000);
    return { content: [{ type: 'text', text: r.text }, ...(r.images as string[]).map(d => ({ type: 'image', data: dataOf(d), mimeType: 'image/jpeg' }))] };
  },
);

tool(
  'compare_to_reference',
  'Compare a drawing with the reference it copies: match score, the worst areas, and an image of reference | render | difference. Reference: path (image file) or reference_id (an image layer). Use after each pass of a 1:1 remake.',
  { id: z.string(), path: z.string().optional(), reference_id: z.string().optional(), tolerance: z.number().min(0).max(255).optional() },
  async ({ id, path: file, reference_id, tolerance }) => {
    if (!file && !reference_id) throw new Error('pass path or reference_id');
    const r = await callEditor('compareReference', { id, reference_id, tolerance, image: file ? readImage(file) : undefined });
    const content: any[] = [{ type: 'image', data: dataOf(r.dataUrl), mimeType: 'image/png' }];
    if (r.closeups) content.push({ type: 'image', data: dataOf(r.closeups), mimeType: 'image/png' });
    content.push({ type: 'text', text: r.text + (r.closeups ? '\nSecond image: magnified close-ups of the worst areas, reference beside render.' : '') });
    return { content };
  },
);

tool(
  'check_drawing',
  'Close-up check of vector artwork: finds stroke ends that stop just short of or past the line they meet (a bump or gap when zoomed in), with where to move each, and magnified close-ups. regions: extra close-ups. Run after the last pass of every drawing.',
  { id: z.string(), regions: z.array(z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })).max(12).optional() },
  async a => {
    const r = await callEditor('checkDrawing', a);
    const content: any[] = [{ type: 'text', text: r.text }];
    if (r.closeups) content.push({ type: 'image', data: dataOf(r.closeups), mimeType: 'image/png' });
    return { content };
  },
);

tool(
  'insert_svg',
  'Insert SVG markup as editable vector layers (paths, groups) in a new frame scaled to width×height: shapes, transforms, <use>, fills, strokes, gradients and <style> classes (no text, images or filters). For logos, icons, illustrations; for panels, bars and bubbles use a frame with shape (get_guide topic "shapes"). Needs the edit lock.',
  {
    svg: z.string().describe('<svg> markup with a viewBox'),
    parent: z.string().optional(),
    index: z.number().int().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    name: z.string().optional(),
  },
  async a => {
    const r = await callEditor('insertSvg', a, true);
    return text(`Inserted vector frame #${r.id} with ${r.paths} path(s)${r.skipped?.length ? `; skipped unsupported elements: ${r.skipped.join(', ')}` : ''}. Screenshot it to check the result.`);
  },
);

tool(
  'import_html',
  'Import a web page (url) or HTML markup (html) as editable layers: one new frame laid out at width (default 1280; 390 for a phone), with boxes, text, images and inline SVG. Scripts never run. Details: get_guide topic "import".',
  { html: z.string().optional(), url: z.string().optional(), width: z.number().int().min(240).max(3840).optional(), name: z.string().optional() },
  async a => {
    if (!a.html && !a.url) throw new Error('import_html needs html or url');
    const r = await callEditor('importHtml', a, true);
    return text(`Imported ${r.layers} layers into frame #${r.id}.${r.warnings.length ? ' Not imported: ' + r.warnings.join('; ') + '.' : ''} Screenshot it to check, then restructure what you keep.`);
  },
);

tool(
  'import_figma',
  'Import one page of a Figma .fig file (File > Save local copy) as editable layers: auto layout, text, vectors, pictures. page: name or index (default the first with layers); list_pages: true only lists them. Details: get_guide topic "import".',
  { path: z.string(), page: z.union([z.string(), z.number().int().min(0)]).optional(), list_pages: z.boolean().optional() },
  async ({ path: file, page, list_pages }) => {
    const s = requireSelected();
    const abs = path.resolve(file);
    if (!fs.existsSync(abs)) throw new Error(`there is no file at ${abs}`);
    const bytes = new Uint8Array(fs.readFileSync(abs));
    if (!isFigFile(bytes)) throw new Error(`${path.basename(abs)} is not a Figma file (.fig)`);
    const r = await importFigFile(bytes, list_pages ? {} : { page });
    const pages = r.pages.map((p, i) => `${i}: ${p.name || 'Untitled'} (${p.frames} layer${p.frames === 1 ? '' : 's'})`).join('\n');
    if (list_pages) return text(`Pages of ${path.basename(abs)}:\n${pages}`);
    if (!r.nodes.length) throw new Error(`the page "${r.page ?? page}" has nothing that can be imported. Pages:\n${pages}`);
    if (s.readOnly) throw new Error(`${path.basename(s.path)} is selected read-only because another chat holds the lock. Call select_file with force: true to take over (ask the user first).`);
    // Pictures go next to the design before the layers that use them are added.
    const dir = path.dirname(s.path);
    for (const img of r.images) {
      const target = path.join(dir, img.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) fs.writeFileSync(target, img.bytes);
    }
    let layers = 0;
    const count = (n: any) => {
      layers++;
      n.children?.forEach(count);
    };
    r.nodes.forEach(count);
    const done = await callEditor('insertImported', { nodes: r.nodes, source: 'import_figma' }, true);
    return text(
      `Imported page "${r.page}" of ${path.basename(abs)}: ${layers} layers in ${done.ids.length} top-level layer${done.ids.length === 1 ? '' : 's'}${r.images.length ? `, ${r.images.length} picture${r.images.length === 1 ? '' : 's'} in images/` : ''}.\n` +
        `Top-level ids: ${done.ids.slice(0, 40).join(', ')}${done.ids.length > 40 ? `, and ${done.ids.length - 40} more` : ''}\n` +
        (r.warnings.length ? `Not exact:\n- ${r.warnings.join('\n- ')}\n` : '') +
        `Pages:\n${pages}` +
        '\nScreenshot the result, check fonts with lint_design, and turn repeated parts into components.',
    );
  },
);

tool(
  'remove_background',
  'Remove the background of a layer\'s image fill (built in, no download): plain or gently graded backgrounds, not busy photos. Saves a new PNG next to the design. tolerance 0-100; keep_enclosed: true keeps enclosed background areas. Screenshot on a contrasting background afterwards.',
  { id: z.string(), tolerance: z.number().min(0).max(100).optional(), keep_enclosed: z.boolean().optional() },
  async a => {
    const r = await callEditor('removeBackground', a, true);
    return text(`Background removed: ${Math.round(r.removed * 100)}% of the picture is now transparent (background colour rgb(${r.background.join(', ')}), tolerance ${r.tolerance}). Saved as ${r.url}.${r.note ? ' Note: ' + r.note : ''}`);
  },
);

tool(
  'vectorize_image',
  'Trace a layer\'s image fill into editable vector paths in a new frame beside it; best on flat logos and icons, poor on photos. colors: 2 (monochrome) to 64; detail: 0 smooth to 1 detailed. Needs the edit lock.',
  { id: z.string(), colors: z.number().int().min(2).max(64).optional(), detail: z.number().min(0).max(1).optional() },
  async a => {
    const r = await callEditor('vectorize', a, true);
    return text(`Vectorized into frame #${r.id} with ${r.paths} path(s).`);
  },
);

tool(
  'asset',
  'Read or write a text file next to the design: scripts (.js), shaders (.glsl), .svg, .json, .txt, .css, .md. With content: create or overwrite it (nodes using it re-render; needs the edit lock); without: read it. Formats: get_guide.',
  { path: z.string().describe('Relative to the design, e.g. "shaders/glow.glsl"'), content: z.string().optional() },
  async ({ path: rel, content }) => {
    const s = requireSelected();
    if (content === undefined) return text((await rpc(s.bridge, 'readAsset', { path: s.path, rel })).content);
    const r = await rpc(s.bridge, 'writeAsset', { path: s.path, rel, content });
    return text(`Wrote ${r.path}. Reference it as "${r.url}" (scriptUri for script nodes, url for shader fills/effects).`);
  },
);

tool(
  'editor_debug',
  'Debugging aid when the user reports the editor misbehaving. action "diagnose" (default): UI state, how the canvas is drawn, performance mode, recent internal log. action "benchmark": ONLY when the user asks; plays a fixed zoom and pan over the design (10-20 s, tab visible) and times every frame; edits nothing.',
  { action: z.enum(['diagnose', 'benchmark']).optional() },
  async ({ action }) => json(await callEditor(action === 'benchmark' ? 'benchmark' : 'diagnose')),
);

/**
 * `node mcp.cjs --ai-pen-hook`: run by a Claude Code UserPromptSubmit hook. Prints waiting AI Pen requests and comments (which
 * Claude Code adds to the prompt as context) so a chat never misses one; prints nothing when there are none.
 */
const HOOK = process.argv.includes('--ai-pen-hook');
if (HOOK) {
  Promise.all([pendingAll(), commentsAll()])
    .then(([list, comments]) => {
      const asked = comments.flatMap(f => f.comments.map((c: any) => `- ${JSON.stringify(f.name)}, comment ${c.id}${c.node_ids.length ? ` on layer ${c.node_ids.slice(0, 20).join(', ')}` : ''}: ${JSON.stringify(c.text)}`));
      if (asked.length)
        process.stdout.write(
          `Superpencil comments: the user sent you ${asked.length} comment${asked.length > 1 ? 's' : ''} from the canvas:\n${asked.join('\n')}\nUnless the user's message is about something else, select_file that design, do what each asks, then reply with the comments tool (id, text).\n`,
        );
      const n = list.reduce((a, f) => a + f.requests.length, 0);
      if (!n) return;
      const lines = list.flatMap(f =>
        f.requests.map((r: any) => `- ${f.name}: "${r.prompt}" (request ${r.request_id}, box ${Math.round(r.box.width)}×${Math.round(r.box.height)}${r.reference_ids ? `, reference image layers ${r.reference_ids.join(', ')}` : ''})`),
      );
      process.stdout.write(
        `Superpencil AI Pen: the user is waiting for ${n} drawing request${n > 1 ? 's' : ''} on the canvas:\n${lines.join('\n')}\nUnless the user's message is about something else, select_file that design, then draw each with ai_pen_draw (see ai_pen_requests).\n`,
      );
    })
    .catch(() => undefined)
    .finally(() => process.exit(0));
}

// Keep locks alive while this chat is running; release them when it ends.
const heartbeat = setInterval(async () => {
  if (HOOK) return;
  for (const b of await bridges().catch(() => [])) rpc(b, 'heartbeat', {}, 5000).catch(() => undefined);
}, 15_000);

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(heartbeat);
  await Promise.all((await bridges().catch(() => [])).map(b => rpc(b, 'release', {}, 2000).catch(() => undefined)));
  process.exit(0);
}
if (!HOOK) process.stdin.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.server.oninitialized = () => {
  if (!labelSet) session.label = clientLabel(server.server.getClientVersion()?.name);
};
if (!HOOK)
  server.connect(new StdioServerTransport()).catch(e => {
    console.error('[pen-editor mcp] failed to start', e);
    process.exit(1);
  });
