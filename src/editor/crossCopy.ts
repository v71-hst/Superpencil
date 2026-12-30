// Copy and paste between designs. Each design open in VS Code or the app is its own page, and that page may not read
// the system clipboard, so copied layers used to stay inside the tab they came from. Copies now go through the host's
// clipboard (requests 'clipboardWrite' / 'clipboardRead'), which every design shares.
//
// Layers depend on things outside themselves, which another design may not have. So a copy carries:
// - the variables its layers use (added to the other design if it lacks them; its own values win),
// - a detached version of every layer that contains component instances (used when the other design does not have
//   that component: the instance arrives as plain layers instead of a broken reference),
// - the source design's path (filled in by the host), so pictures, shaders and scripts referenced by relative
//   paths can be copied next to the other design ('copyAssets').
import type { PenDoc, PenNode } from '../model/types';
import { materializeRef } from '../model/resolve';
import { builderIndex } from './tree';
import { hosted, request } from './host';
import { useStore } from './store';

export type CopyPayload = {
  penNodes: PenNode[];
  /** The same nodes with every component instance turned into plain layers (only when there are instances). */
  detached?: PenNode[];
  variables?: PenDoc['variables'];
  themes?: PenDoc['themes'];
  /** Absolute path of the design copied from (added by the host, see host.ts). */
  source?: string;
};

/** Writes text to the clipboard every design can read. */
export async function writeClipboard(text: string) {
  if (hosted) {
    await request('clipboardWrite', { text });
    return;
  }
  // Browser build: mark copied layers with this design's path (the host does it otherwise).
  try {
    const p = JSON.parse(text);
    const file = useStore.getState().file?.path;
    if (p && Array.isArray(p.penNodes) && file) text = JSON.stringify({ ...p, source: file });
  } catch {
    /* plain text */
  }
  await navigator.clipboard.writeText(text);
}

/** Reads the shared clipboard; with a host also says whether the text was copied from this same design. */
export async function readClipboard(): Promise<{ text: string; sameFile: boolean; sourceDir?: string }> {
  if (hosted) {
    const r: any = await request('clipboardRead', {});
    return { text: String(r?.text ?? ''), sameFile: r?.sameFile !== false, sourceDir: r?.sourceDir };
  }
  const text = await navigator.clipboard.readText();
  let sameFile = true;
  try {
    const p = JSON.parse(text);
    const file = useStore.getState().file?.path;
    if (p && typeof p.source === 'string' && file) sameFile = p.source === file;
  } catch {
    /* plain text */
  }
  // The dev server serves one folder, so files referenced by relative paths are already reachable: no copying.
  return { text, sameFile };
}

function walk(n: PenNode, fn: (n: PenNode) => void) {
  fn(n);
  for (const c of n.children ?? []) walk(c, fn);
}

/** Every "$name" variable reference in the nodes (values anywhere: fills, strokes, gaps, text...). */
function variablesUsed(nodes: PenNode[]): Set<string> {
  const out = new Set<string>();
  const scan = (v: any) => {
    if (typeof v === 'string') {
      if (v.startsWith('$')) out.add(v.slice(1));
    } else if (Array.isArray(v)) v.forEach(scan);
    else if (v && typeof v === 'object') Object.values(v).forEach(scan);
  };
  nodes.forEach(scan);
  return out;
}

function hasRef(nodes: PenNode[]) {
  let found = false;
  for (const n of nodes) walk(n, x => (found ||= x.type === 'ref'));
  return found;
}

/** Turns every instance in the tree into plain layers (nested ones too). */
function detach(n: PenNode): PenNode {
  if (n.type === 'ref') {
    const m = materializeRef(n, builderIndex());
    if (m) return detach({ ...m, id: n.id });
  }
  return n.children ? { ...n, children: n.children.map(detach) } : n;
}

export function buildPayload(nodes: PenNode[], doc: PenDoc): CopyPayload {
  const payload: CopyPayload = { penNodes: nodes };
  if (hasRef(nodes)) payload.detached = nodes.map(detach);
  const used = variablesUsed(payload.detached ?? nodes);
  // Variables can refer to other variables.
  const vars: NonNullable<PenDoc['variables']> = {};
  const queue = [...used];
  while (queue.length) {
    const name = queue.pop()!;
    const def = doc.variables?.[name];
    if (!def || vars[name]) continue;
    vars[name] = def;
    for (const inner of variablesUsed([{ value: def } as any])) queue.push(inner);
  }
  if (Object.keys(vars).length) {
    payload.variables = vars;
    if (doc.themes) payload.themes = doc.themes;
  }
  return payload;
}

/** Relative file references in the nodes (pictures, shaders, scripts): what has to travel with them. */
export function assetPaths(nodes: PenNode[]): string[] {
  const out = new Set<string>();
  const scan = (v: any, key = '') => {
    if (typeof v === 'string') {
      const rel = /^(\.\.?\/)/.test(v) || ((key === 'url' || key === 'scriptUri') && !/^[a-z][a-z0-9+.-]*:/i.test(v) && !v.startsWith('/') && !v.startsWith('$'));
      if (rel && /\.[a-z0-9]{2,5}$/i.test(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach(x => scan(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, k);
  };
  nodes.forEach(n => scan(n));
  return [...out];
}

/**
 * The open design was saved into another folder: copies what it points at from the old one, so its pictures, shaders,
 * scripts and libraries are found there too. Something else of that name there: the copy gets another one, and so do
 * the layers.
 */
export async function bringAssets(sourceDir: string): Promise<void> {
  const doc = useStore.getState().doc;
  if (!doc) return;
  const paths = assetPaths([...doc.children, (doc.imports ?? {}) as any]);
  if (!paths.length) return;
  const r: any = await request('copyAssets', { sourceDir, paths });
  const map: Record<string, string> = r?.map ?? {};
  if (!Object.keys(map).length) return;
  useStore.getState().edit(d => {
    d.children = d.children.map(n => rewrite(n, map));
    if (d.imports) d.imports = rewrite(d.imports, map);
  });
}

function rewrite(v: any, map: Record<string, string>): any {
  if (typeof v === 'string') return map[v] ?? v;
  if (Array.isArray(v)) return v.map(x => rewrite(x, map));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x, map)]));
  return v;
}

/**
 * Nodes from a copy made in ANOTHER design, ready to paste into this one: instances of components this design lacks
 * arrive detached, missing variables (and their theme axes) are added, and files the layers point at are copied next
 * to this design. Returns a short note for the user.
 */
export async function prepareForeignPaste(p: CopyPayload, sourceDir: string | undefined): Promise<{ nodes: PenNode[]; note: string }> {
  const doc = useStore.getState().doc!;
  const idx = builderIndex();
  // Keep an instance only if this design has a component with that id (and the same name, so an unrelated layer
  // that happens to share a short id is never used).
  let keptRefs = 0, detachedRefs = 0;
  const nodes = p.penNodes.map((n, i) => {
    const refs: PenNode[] = [];
    walk(n, x => x.type === 'ref' && refs.push(x));
    if (!refs.length) return n;
    const srcComps = new Map<string, string | undefined>();
    for (const r of refs) {
      const there = idx.byId.get(r.ref);
      srcComps.set(r.ref, there?.reusable ? there.name : undefined);
    }
    const allHere = refs.every(r => srcComps.get(r.ref) !== undefined);
    if (allHere) {
      keptRefs += refs.length;
      return n;
    }
    detachedRefs += refs.length;
    return p.detached?.[i] ?? n;
  });

  // Variables this design lacks.
  let addedVars = 0;
  const missing = Object.entries(p.variables ?? {}).filter(([k]) => !doc.variables?.[k]);
  if (missing.length) {
    useStore.getState().edit(d => {
      d.variables ??= {};
      for (const [k, def] of missing) {
        d.variables[k] = JSON.parse(JSON.stringify(def));
        addedVars++;
      }
      // Theme axes the new variables use.
      for (const [axis, values] of Object.entries(p.themes ?? {})) {
        d.themes ??= {};
        const have = new Set(d.themes[axis] ?? []);
        const add = values.filter(v => !have.has(v));
        if (!d.themes[axis]) d.themes[axis] = [...values];
        else if (add.length) d.themes[axis] = [...d.themes[axis], ...add];
      }
    });
  }

  // Files the layers point at.
  let out = nodes;
  let copied = 0;
  const wanted = assetPaths(nodes);
  if (hosted && sourceDir && wanted.length) {
    const r: any = await request('copyAssets', { sourceDir, paths: wanted }).catch(() => null);
    const map: Record<string, string> = r?.map ?? {};
    copied = r?.copied ?? 0;
    if (Object.keys(map).length) out = out.map(n => rewrite(n, map));
  }

  const bits = [
    detachedRefs ? `${detachedRefs} instance${detachedRefs > 1 ? 's' : ''} detached (the component is not in this file)` : '',
    keptRefs ? `${keptRefs} instance${keptRefs > 1 ? 's' : ''} linked to this file's components` : '',
    addedVars ? `${addedVars} variable${addedVars > 1 ? 's' : ''} added` : '',
    copied ? `${copied} file${copied > 1 ? 's' : ''} copied next to this design` : '',
  ].filter(Boolean);
  return { nodes: out, note: bits.length ? `Pasted from another design: ${bits.join(', ')}` : '' };
}
