// Tidy up on the selection: neat rows, columns and grids, even spacing, and turning them into an auto layout.
// The arranging itself is in src/model/tidy.ts.
import type { PenNode } from '../model/types';
import { idsAtStart, locate, newId } from '../model/doc';
import { regularGrid, spaceEvenly, spacingOf, tidyPlan, whyNot, type Box } from '../model/tidy';
import { applyProps, keySource, useStore } from './store';
import { currentTree } from './tree';
import { isAbsolutelyPositioned, worldRectOf } from './ops';

const say = (t: string) => useStore.getState().notify(t);
const KIND = { row: 'a row', column: 'a column', grid: 'a grid', stack: 'neat rows' };

/**
 * The selected layers that can be moved, with where they are. A layer inside another selected one goes along with it;
 * a mask stays where it is (it would uncover what it masks), and so does a layer whose position is a variable.
 */
export function tidyBoxes(): Box[] {
  const { selection } = useStore.getState();
  const tree = currentTree();
  if (!tree) return [];
  const chosen = new Set(selection);
  const out: Box[] = [];
  for (const key of selection) {
    let p = tree.parent.get(key);
    while (p && !chosen.has(p.key)) p = tree.parent.get(p.key);
    if (p || !isAbsolutelyPositioned(key)) continue;
    const props = tree.byKey.get(key)?.props;
    if (!props || props.mask || typeof (props.x ?? 0) !== 'number' || typeof (props.y ?? 0) !== 'number') continue;
    const r = worldRectOf(key);
    if (r) out.push({ key, ...r });
  }
  return out;
}

function moveTo(boxes: Box[], to: (key: string) => { x?: number; y?: number } | undefined, merge?: string) {
  const tree = currentTree();
  const changes: [string, Record<string, number>][] = [];
  for (const b of boxes) {
    const t = to(b.key);
    const props = tree?.byKey.get(b.key)?.props;
    if (!t || !props) continue;
    const ch: Record<string, number> = {};
    for (const a of ['x', 'y'] as const) {
      const now = props[a] ?? 0;
      if (t[a] !== undefined && typeof now === 'number' && Math.abs(t[a]! - b[a]) >= 0.01) ch[a] = Math.round(now + t[a]! - b[a]);
    }
    if (Object.keys(ch).length) changes.push([b.key, ch]);
  }
  if (!changes.length) return false;
  useStore.getState().edit(d => {
    for (const [k, ch] of changes) applyProps(d, k, ch);
  }, merge);
  return true;
}

function tooFew(boxes: Box[], n: number): boolean {
  if (boxes.length >= n) return false;
  const { selection } = useStore.getState();
  const inLayout = selection.length >= n && selection.every(k => !isAbsolutelyPositioned(k));
  say(inLayout ? 'These layers are placed by an auto layout. Change its gap instead.' : `Select ${n === 2 ? 'two' : 'three'} or more separate layers first`);
  return true;
}

/** Says so when the layers belong together as they are and lining them up would pull a design apart. */
function belongTogether(boxes: Box[]): boolean {
  const why = whyNot(boxes);
  if (!why) return false;
  say((why === 'on top' ? 'Some of these layers lie on top of others.' : 'One of these layers stands beside several others.') + ' Group what belongs together (Ctrl+G), then try again.');
  return true;
}

/** While the space between layers is dragged, every step starts from where they were, so nothing drifts or jumps. */
let scrub: { merge: string; keys: string; at: number; boxes: Box[] } | null = null;

/** Neat row, column or grid, whichever the layers are closest to. `gap` sets the space between them. */
export function tidyUp(gap?: number, merge?: string) {
  const boxes = tidyBoxes();
  if (tooFew(boxes, 2)) return;
  const keys = boxes.map(b => b.key).join(' ');
  const now = performance.now();
  const from = merge && scrub?.merge === merge && scrub.keys === keys && now - scrub.at < 1000 ? scrub.boxes : boxes;
  if (from === boxes && belongTogether(boxes)) return;
  scrub = merge ? { merge, keys, at: now, boxes: from } : null;
  const plan = tidyPlan(from, gap)!;
  const moved = moveTo(boxes, k => plan.to.get(k), merge);
  if (gap === undefined) say(moved ? `Tidied into ${KIND[plan.kind]}` : 'Already tidy');
}

export function spaceOut(axis: 'x' | 'y') {
  const boxes = tidyBoxes();
  if (tooFew(boxes, 3)) return;
  const to = spaceEvenly(boxes, axis);
  if (!moveTo(boxes, k => ({ [axis]: to.get(k) }))) say('Already evenly spaced');
}

/** The space between the selected layers, or null when it is not the same everywhere. */
export function selectionSpacing(): number | null {
  if (useStore.getState().selection.length > 200) return null;
  const boxes = tidyBoxes();
  return boxes.length > 1 && !whyNot(boxes) ? spacingOf(boxes) : null;
}

/** Where a parent's own 0,0 is on the canvas. A group's box is what is in it, which need not start at its 0,0. */
function originOf(key: string | null): { x: number; y: number } | null {
  if (!key) return { x: 0, y: 0 };
  const tree = currentTree();
  const n = tree?.byKey.get(key);
  if (!n) return null;
  if (n.type !== 'group') return worldRectOf(key);
  if (!isAbsolutelyPositioned(key)) return null;
  const p = originOf(tree!.parent.get(key)?.key ?? null);
  return p && { x: p.x + (Number(n.props.x) || 0), y: p.y + (Number(n.props.y) || 0) };
}

/** Whether something is set on these layers from outside, by the path to them: a component's states, or its copies. */
function changedFromOutside(ids: Set<string>): boolean {
  let hit = false;
  const paths = (d: any) => d && Object.keys(d).some(k => k.split('/').some(id => ids.has(id)));
  const walk = (nodes: PenNode[] | undefined) => {
    for (const n of nodes ?? []) {
      if (hit || !n || typeof n !== 'object') return;
      if (paths(n.descendants) || (n.states && Object.values(n.states).some((s: any) => paths(s?.descendants)))) return void (hit = true);
      for (const o of Object.values(n.descendants ?? {})) if (Array.isArray((o as any)?.children)) walk((o as any).children);
      walk(n.children);
    }
  };
  walk(useStore.getState().doc?.children);
  return hit;
}

/** Puts the selected layers into a frame with an auto layout: a row, a column, or rows inside a column for a grid. */
export function makeAutoLayout() {
  const boxes = tidyBoxes();
  if (tooFew(boxes, 2)) return;
  const tree = currentTree();
  if (boxes.some(b => keySource(b.key).kind !== 'real')) return say('Layers inside an instance belong to its component: do this in the component');
  const parents = new Set(boxes.map(b => tree?.parent.get(b.key)?.key ?? null));
  if (parents.size !== 1) return say('Select layers that are in the same frame');
  const parentKey = [...parents][0];
  for (let p = tree?.parent.get(boxes[0].key); p; p = tree!.parent.get(p.key)) if (p.props.rotation) return say('This does not work inside a rotated layer');
  if (useStore.getState().selection.some(k => tree?.byKey.get(k)?.props.mask)) return say('A mask only works outside an auto layout. Group it with what it masks first (Ctrl+G).');
  if (boxes.some(b => tree?.byKey.get(b.key)?.props.rotation)) return say('Group each rotated layer first (Ctrl+G), then try again');
  if (belongTogether(boxes)) return;
  if (changedFromOutside(new Set(boxes.map(b => b.key)))) return say('Copies or states of this component change these layers, and moving them into a new frame would undo that');
  const plan = tidyPlan(boxes)!;
  if (plan.kind === 'grid' && !regularGrid(boxes, plan)) return say('This grid has gaps or uneven columns. Turn each row into an auto layout first.');
  const at = originOf(parentKey);
  if (!at) return;
  const by = new Map(boxes.map(b => [b.key, b]));
  // A group is as wide as the fixed sizes in it, which is not what an auto layout needs: it becomes a plain frame.
  const inset = new Map(boxes.filter(b => tree?.byKey.get(b.key)?.type === 'group').map(b => [b.key, originOf(b.key)]));
  let gid = '';
  useStore.getState().edit(d => {
    const locs = boxes.map(b => locate(d, b.key)).filter((l): l is NonNullable<typeof l> => !!l);
    if (locs.length !== boxes.length) return;
    const ids = idsAtStart(d);
    const fresh = () => {
      const id = newId(ids);
      ids.add(id);
      return id;
    };
    const siblings = locs[0].siblings;
    // In place of the topmost of them, so it covers what they covered.
    const top = Math.max(...locs.map(l => l.index));
    const nodes = new Map(locs.map(l => [l.node.id, l.node]));
    for (const l of [...locs].sort((a, b) => b.index - a.index)) siblings.splice(l.index, 1);
    for (const n of nodes.values()) {
      const b = by.get(n.id)!;
      delete n.x;
      delete n.y;
      delete n.layoutPosition;
      const o = inset.get(n.id);
      if (n.type === 'group') {
        n.type = 'frame';
        n.layout = 'none';
        n.width = Math.round(b.w);
        n.height = Math.round(b.h);
        for (const c of n.children ?? []) {
          c.x = Math.round((Number(c.x) || 0) + (o?.x ?? b.x) - b.x);
          c.y = Math.round((Number(c.y) || 0) + (o?.y ?? b.y) - b.y);
        }
        continue;
      }
      // The new frame is as big as what is in it, so nothing in it can ask to fill the frame. An instance may have
      // that from its component, so the size comes from the layer as shown.
      const shown = tree!.byKey.get(n.id)!.props;
      if (typeof shown.width === 'string' && shown.width.startsWith('fill_container')) n.width = Math.round(b.w);
      if (typeof shown.height === 'string' && shown.height.startsWith('fill_container')) n.height = Math.round(b.h);
    }
    const frame = (name: string, vertical: boolean, gap: number, align: string, children: PenNode[]): PenNode => ({
      type: 'frame',
      id: fresh(),
      name,
      width: 'fit_content',
      height: 'fit_content',
      ...(vertical ? { layout: 'vertical' } : {}),
      ...(gap ? { gap } : {}),
      ...(align !== 'start' ? { alignItems: align } : {}),
      children,
    });
    const line = (r: (string | null)[]) => r.filter((k): k is string => !!k).map(k => nodes.get(k)!);
    const g =
      plan.kind === 'row'
        ? frame('Row', false, plan.gapX, plan.alignY, line(plan.rows[0]))
        : plan.kind === 'column'
          ? frame('Column', true, plan.gapY, plan.alignX, plan.rows.flatMap(line))
          : frame(plan.kind === 'grid' ? 'Grid' : 'Column', true, plan.gapY, plan.kind === 'grid' ? 'start' : plan.alignX, plan.rows.map(line).map(r => (r.length > 1 ? frame('Row', false, plan.gapX, plan.alignY, r) : r[0])));
    g.x = Math.round(Math.min(...boxes.map(b => b.x)) - at.x);
    g.y = Math.round(Math.min(...boxes.map(b => b.y)) - at.y);
    // Taken out of the flow of an auto layout before: the frame stays out of it too.
    if (tree?.parent.get(boxes[0].key)?.type === 'frame' && tree.parent.get(boxes[0].key)!.props.layout !== 'none') g.layoutPosition = 'absolute';
    siblings.splice(top - (locs.length - 1), 0, g);
    gid = g.id;
  });
  if (!gid) return;
  useStore.getState().select([gid]);
  say(`Made ${KIND[plan.kind]} with auto layout`);
}
