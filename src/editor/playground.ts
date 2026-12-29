// SVG Playground: what it is working on, the shapes kept for later, and the ways in and out of the design. The screen is
// ui/Playground.tsx; the recipes themselves are model/shape.ts.
import { useStore, applyProps, keySource } from './store';
import { currentTree } from './tree';
import { insertImported, isAbsolutelyPositioned } from './ops';
import { nodeSize } from './measure';
import { displayName, locate, newId } from '../model/doc';
import { layerOutline, recipeOf } from '../model/shape';
import { presetById } from '../model/shapePresets';
import type { PenNode } from '../model/types';

/** The shape on the table. `target`: the layer it came from, which "Update" changes; null for a new one. */
export type Draft = { name: string; w: number; h: number; shape: string; radius?: unknown; target: string | null };

const first = presetById('notched-bar')!;
let draft: Draft = { name: first.name, w: first.w, h: first.h, shape: first.shape, target: null };
/** What was being made before a layer was opened, so opening the Playground by itself goes on with that. */
let own = draft;
export const currentDraft = () => draft;
export function keepDraft(d: Draft) {
  draft = d;
  if (!d.target) own = d;
}

/** Whether a layer can have a shape: a frame or a rectangle. */
export const canHaveShape = (n: { type: string } | null | undefined) => !!n && (n.type === 'frame' || n.type === 'rectangle');

/** Opens the Playground, on a layer's shape when one is given. */
export function openPlayground(key?: string) {
  const n = key ? currentTree()?.byKey.get(key) : null;
  if (n && canHaveShape(n)) {
    const size = nodeSize(n.key);
    const p = n.props;
    const w = size?.w || (typeof p.width === 'number' ? p.width : 240), h = size?.h || (typeof p.height === 'number' ? p.height : 120);
    draft = { name: displayName(p), w: Math.round(w), h: Math.round(h), shape: recipeOf(n.type, p) ?? '', radius: p.cornerRadius, target: n.key };
  } else draft = own;
  // Half-finished tools behind it would still hear Escape and Enter.
  useStore.setState({ modal: 'playground', tool: 'select', pathEdit: null, crop: null });
}

/** Writes the shape into the layer it came from, or adds it to the design as a new frame. Closes the Playground. */
export function applyDraft(d: Draft) {
  const s = useStore.getState();
  const n = d.target ? currentTree()?.byKey.get(d.target) : null;
  if (n) {
    const changes: Record<string, unknown> = { shape: d.shape.trim() || undefined };
    // The size only where the layer has one of its own and it was changed here: a bar that fills its parent goes on filling it.
    const size = nodeSize(n.key);
    if (typeof n.props.width === 'number' && Math.round(size?.w ?? n.props.width) !== d.w) changes.width = d.w;
    if (typeof n.props.height === 'number' && Math.round(size?.h ?? n.props.height) !== d.h) changes.height = d.h;
    s.edit(doc => applyProps(doc, n.key, changes));
    s.select([n.key]);
    s.notify(`Updated ${d.name}`);
  } else {
    const node: PenNode = { type: 'frame', id: newId(), name: d.name || 'Shape', x: 0, y: 0, width: d.w, height: d.h, fill: '#D9D9D9', layout: 'none', shape: d.shape, children: [] };
    // Into the frame that is selected, in its middle; otherwise into the middle of what is on screen.
    const at = s.selection.length === 1 ? currentTree()?.byKey.get(s.selection[0]) : null;
    const into = at && at.type === 'frame' && !at.instanceOf && keySource(at.key).kind === 'real' ? at : null;
    const ids = insertImported([node], into ? { parent: into.key } : 'view');
    const box = into && nodeSize(into.key);
    if (into && box && into.props.layout === 'none') s.edit(doc => applyProps(doc, ids[0], { x: Math.round((box.w - d.w) / 2), y: Math.round((box.h - d.h) / 2) }));
    s.select(ids);
    s.notify(into ? `Added to ${displayName(into.props)}` : 'Added to the design');
  }
  // Used: next time it opens on it as a new shape.
  own = { ...d, target: null };
  useStore.setState({ modal: null, tool: 'select' });
}

// ---------- shapes kept for later ----------

export type SavedShape = { id: string; name: string; w: number; h: number; shape: string };
const KEY = 'pen.savedShapes';
export function savedShapes(): SavedShape[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter(x => x && typeof x.shape === 'string' && typeof x.id === 'string' && x.w > 0 && x.h > 0).map(x => ({ ...x, name: String(x.name ?? 'Shape') })) : [];
  } catch {
    return [];
  }
}
function store(list: SavedShape[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    useStore.getState().notify('Could not save the shape: there is no room left for it');
    return false;
  }
}
/** Keeps a shape; one with the same name is replaced. */
export function saveShape(d: { name: string; w: number; h: number; shape: string }): SavedShape[] {
  const old = savedShapes(), name = d.name.trim() || 'Shape';
  const same = old.find(x => x.name === name);
  const item = { id: same?.id ?? newId(), name, w: d.w, h: d.h, shape: d.shape };
  if (store(same ? old.map(x => (x === same ? item : x)) : [item, ...old])) useStore.getState().notify(same ? `Saved ${name} again` : `Saved ${name}`);
  return savedShapes();
}
export function forgetShape(id: string): SavedShape[] {
  store(savedShapes().filter(x => x.id !== id));
  return savedShapes();
}

/** The shapes used in this design, each recipe once. */
export function shapesInDesign(most = 60): SavedShape[] {
  const out = new Map<string, SavedShape>();
  for (const n of currentTree()?.byKey.values() ?? []) {
    const shape = recipeOf(n.type, n.props);
    if (!shape || out.has(shape)) continue;
    const { width, height } = n.props;
    out.set(shape, { id: n.key, name: displayName(n.props), w: typeof width === 'number' ? width : 240, h: typeof height === 'number' ? height : 80, shape });
    if (out.size >= most) break;
  }
  return [...out.values()];
}

// ---------- out of recipes ----------

/** Whether "Turn into points" works on a layer: it has a shape and nothing inside it. */
export function canBecomePath(key: string): boolean {
  const n = currentTree()?.byKey.get(key);
  return !!n && keySource(key).kind === 'real' && !n.instanceOf && !n.isComponent && !!recipeOf(n.type, n.props) && !n.children?.length;
}

/** Turns a shaped layer into a path that looks the same, and opens its points. The recipe is gone after that. */
export function shapeToPath(key: string) {
  const n = currentTree()?.byKey.get(key), size = nodeSize(key);
  if (!n || !size || !canBecomePath(key)) return;
  const o = layerOutline(n.type, n.props, size.w, size.h);
  if (!o?.d) return;
  const moves = isAbsolutelyPositioned(key);
  useStore.getState().edit(d => {
    const node = locate(d, key)?.node as Record<string, any> | undefined;
    if (!node) return;
    toPath(node, o, size, moves);
  });
  useStore.getState().select([key]);
  useStore.setState({ tool: 'select', pathEdit: { key } });
}

/** The change shapeToPath makes to a node: the box grows by what stuck out of it, so nothing moves. */
export function toPath(node: Record<string, any>, o: { d: string; over: { top: number; right: number; bottom: number; left: number } }, size: { w: number; h: number }, moves: boolean) {
  const r = (v: number) => Math.round(v * 100) / 100;
  const w = r(size.w + o.over.left + o.over.right), h = r(size.h + o.over.top + o.over.bottom);
  for (const k of ['shape', 'cornerRadius', 'layout', 'gap', 'padding', 'justifyContent', 'alignItems', 'clip', 'children', 'slot']) delete node[k];
  node.type = 'path';
  node.geometry = o.d;
  node.viewBox = [r(-o.over.left), r(-o.over.top), w, h];
  node.width = w;
  node.height = h;
  if (moves) {
    node.x = r((typeof node.x === 'number' ? node.x : 0) - o.over.left);
    node.y = r((typeof node.y === 'number' ? node.y : 0) - o.over.top);
  }
}
