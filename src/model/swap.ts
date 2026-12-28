// Swapping an instance for another component: the instance stays where it is, with its id, size and own look, and what
// was changed inside it is carried over to the layers of the new component that match (same place and name, then same
// name, and texts by their order). Works on plain nodes, so it runs in node (tests/swap-unit.mjs).
import { current, isDraft } from 'immer';
import { displayName, indexDoc, locate, type NodeIndex } from './doc';
import { libraryNode } from './libraries';
import { materializeRef } from './resolve';
import type { PenDoc, PenNode } from './types';

type Part = { path: string; names: string; name: string; node: PenNode; type: string };

const compOf = (id: unknown, idx: NodeIndex): PenNode | undefined => idx.byId.get(id as string) ?? libraryNode(id as string);

/** Every layer inside a component, nested instances included, with the id path overrides use and its path of names. */
function partsOf(id: string, idx: NodeIndex): Part[] {
  const out: Part[] = [];
  const walk = (nodes: PenNode[] | undefined, path: string, names: string, depth: number) => {
    for (const n of nodes ?? []) {
      if (!n || typeof n !== 'object') continue;
      const p = path ? `${path}/${n.id}` : n.id;
      // The name given to it: a text without one is called by what it says, which is just what differs.
      const name = String(n.name ?? '').trim().toLowerCase();
      const full = `${names}/${name || n.type}`;
      out.push({ path: p, names: full, name, node: n, type: n.type });
      if (depth > 12) continue;
      walk(n.type === 'ref' ? materializeRef(n, idx)?.children : n.children, p, full, depth + 1);
    }
  };
  walk(materializeRef({ type: 'ref', id: '_', ref: id }, idx)?.children, '', '', 0);
  return out;
}

/** Whether component `id` is, or has somewhere inside it, one of `targets`. */
function uses(id: string, targets: Set<string>, idx: NodeIndex, seen = new Set<string>()): boolean {
  if (targets.has(id)) return true;
  if (seen.has(id)) return false;
  seen.add(id);
  const walk = (n: PenNode | undefined): boolean => {
    if (!n || typeof n !== 'object') return false;
    if (n.type === 'ref' && uses(n.ref, targets, idx, seen)) return true;
    for (const d of Object.values<any>(n.descendants ?? {})) if (d && (d.type ? walk(d) : (d.children ?? []).some(walk))) return true;
    return (n.children ?? []).some(walk);
  };
  return walk(compOf(id, idx));
}

/** The components (of `from`) this instance can become: not the one it is, and none that would end up inside itself. */
export function swappable(instance: string, idx: NodeIndex, from: string[]): string[] {
  const me = idx.byId.get(instance);
  if (!me || me.type !== 'ref') return [];
  const owners = new Set<string>();
  for (let p: PenNode | null | undefined = me; p; p = idx.parentOf.get(p.id)) if (p.reusable) owners.add(p.id);
  return from.filter(id => id !== me.ref && !!compOf(id, idx) && !(owners.size && uses(id, owners, idx)));
}

/**
 * Changes made inside an instance of `from` (by id path), for the layers of component `to` they belong to. `lost`: how
 * many found no counterpart.
 */
function carry(changes: [string, any][], from: string, to: string, idx: NodeIndex): { desc: Record<string, any>; lost: number } {
  const olds = partsOf(from, idx), news = partsOf(to, idx);
  const oldBy = new Map(olds.map(p => [p.path, p]));
  const taken = new Set<string>();
  const place = new Map<string, string>();
  const match = (find: (o: Part) => Part[]) => {
    for (const [path] of changes) {
      const o = oldBy.get(path);
      if (!o || place.has(path)) continue;
      const hits = find(o).filter(p => !taken.has(p.path) && p.type === o.type);
      if (hits.length !== 1) continue;
      place.set(path, hits[0].path);
      taken.add(hits[0].path);
    }
  };
  // The same path: two components that are copies of a library's parts, or nested instances of one component.
  match(o => news.filter(p => p.path === o.path));
  match(o => (o.name && olds.filter(p => p.names === o.names && p.type === o.type).length === 1 ? news.filter(p => p.names === o.names) : []));
  match(o => (o.name && olds.filter(p => p.name === o.name && p.type === o.type).length === 1 ? news.filter(p => p.name === o.name) : []));
  // Texts that are called something else: by their order, when there are as many of them.
  const words = new Set<string>();
  const oldTexts = olds.filter(p => p.type === 'text'), newTexts = news.filter(p => p.type === 'text');
  if (oldTexts.length === newTexts.length)
    for (const [path] of changes) {
      const i = place.has(path) ? -1 : oldTexts.findIndex(p => p.path === path);
      if (i < 0 || taken.has(newTexts[i].path)) continue;
      place.set(path, newTexts[i].path);
      taken.add(newTexts[i].path);
      words.add(path);
    }
  // Layers the instance itself put in (a filled slot, a replaced layer) go where that went.
  const brought = changes.filter(([path, c]) => place.has(path) && c && (c.type || Array.isArray(c.children))).map(([path]) => path);
  for (const [path] of changes) {
    const top = !place.has(path) && !oldBy.has(path) ? brought.filter(b => path.startsWith(b + '/')).sort((a, b) => b.length - a.length)[0] : undefined;
    if (top) place.set(path, place.get(top)! + path.slice(top.length));
  }

  const desc: Record<string, any> = {};
  let lost = 0;
  for (const [path, change] of changes) {
    const p = place.get(path);
    // Matched only by its place in the order: what it says comes along, not how it looked in the old component.
    const own = !p || !change || typeof change !== 'object' ? null : words.has(path) ? ('content' in change ? { content: change.content } : null) : change;
    if (own) desc[p!] = own;
    else lost++;
  }
  return { desc, lost };
}

/** The instance as one of component `to`. `lost`: changes inside it that have no layer to go to in the new component. */
export function swapped(ref: PenNode, to: string, idx: NodeIndex): { node: PenNode; lost: number } {
  const next = compOf(to, idx);
  if (ref.type !== 'ref' || !next) throw new Error('only a component instance can be swapped, for another component');
  const node: PenNode = { ...ref, ref: to };
  const before = compOf(ref.ref, idx);
  // An instance called after its component takes the new one's name.
  if (ref.name && before && ref.name === displayName(before)) node.name = displayName(next);
  if (typeof ref.state === 'string' && !next.states?.[ref.state]) delete node.state;
  const r = carry(Object.entries<any>(ref.descendants ?? {}), ref.ref, to, idx);
  delete node.descendants;
  if (Object.keys(r.desc).length) node.descendants = r.desc;
  // Contents of its own instead of the component's would hide the new component altogether.
  if (node.children) {
    delete node.children;
    r.lost++;
  }
  return { node, lost: r.lost };
}

/**
 * Where an override path, starting inside component `id`, enters the instance `target`: the part of the path up to and
 * including it ('' when the component is that instance), or null when it does not go through it.
 */
function enters(id: string, path: string, target: string, idx: NodeIndex): string | null {
  const inside = (comp: string, depth = 0): PenNode[] | 'target' => {
    if (comp === target) return 'target';
    const c = compOf(comp, idx);
    return c?.type === 'ref' && depth < 24 ? inside(c.ref, depth + 1) : (c?.children ?? []);
  };
  let list = inside(id);
  if (list === 'target') return '';
  let at = '';
  for (const seg of path.split('/')) {
    const n: PenNode | undefined = list.find(x => x?.id === seg);
    if (!n) return null;
    at = at ? `${at}/${seg}` : seg;
    if (n.id === target) return at;
    if (n.type !== 'ref') list = n.children ?? [];
    else {
      const next = inside(n.ref);
      if (next === 'target') return at;
      list = next;
    }
  }
  return null;
}

/**
 * Swaps the instance in the document (a draft or a plain one). When it is part of a component, what instances of that
 * component, and its states, changed inside it is carried over too. `inComponent`: other layers changed as well, so an
 * index made before is out of date. `idx`: an index of the document as it is now, when there is one.
 */
export function applySwap(d: PenDoc, id: string, to: string, idx: NodeIndex = indexDoc(isDraft(d) ? current(d) : d)): { lost: number; inComponent: boolean } {
  const ref = idx.byId.get(id);
  const loc = locate(d, id);
  if (!ref || !loc) throw new Error(`node "${id}" not found`);
  const plain = (v: any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const r = swapped(ref, to, idx);
  let lost = r.lost;
  loc.siblings[loc.index] = plain(r.node);
  let inComponent = false;
  for (let p: PenNode | null | undefined = ref; p && !inComponent; p = idx.parentOf.get(p.id)) inComponent = !!p.reusable;
  if (!inComponent) return { lost, inComponent };

  const remap = (desc: Record<string, any>, comp: string): Record<string, any> | null => {
    const keep: [string, any][] = [];
    const groups = new Map<string, [string, any][]>();
    for (const [path, change] of Object.entries<any>(desc)) {
      const at = enters(comp, path, id, idx);
      if (at === null || at === path) keep.push([path, change]);
      else {
        if (!groups.has(at)) groups.set(at, []);
        groups.get(at)!.push([at ? path.slice(at.length + 1) : path, change]);
      }
    }
    if (!groups.size) return null;
    for (const [at, changes] of groups) {
      const c = carry(changes, ref.ref, to, idx);
      lost += c.lost;
      for (const [path, change] of Object.entries(c.desc)) keep.push([at ? `${at}/${path}` : path, change]);
    }
    return Object.fromEntries(keep);
  };
  for (const n of idx.byId.values()) {
    if (n.type === 'ref' && n.id !== id && n.descendants) {
      const next = remap(n.descendants, n.ref);
      const to = next && locate(d, n.id)?.node;
      if (to) {
        if (Object.keys(next).length) to.descendants = plain(next);
        else delete to.descendants;
      }
    }
    if (n.reusable && n.states)
      for (const [name, st] of Object.entries<any>(n.states)) {
        const next = st?.descendants && remap(st.descendants, n.id);
        const own = next && locate(d, n.id)?.node.states?.[name];
        if (own) own.descendants = plain(next);
      }
  }
  return { lost, inComponent };
}
