// Tidy up on the selection: neat rows, columns and grids, even spacing, and turning them into an auto layout.
// The arranging itself is in src/model/tidy.ts.
import type { PenNode } from '../model/types';
import { idsAtStart, locate, newId } from '../model/doc';
import { regularGrid, spaceEvenly, spacingOf, tidyPlan, type Box } from '../model/tidy';
import { applyProps, keySource, useStore } from './store';
import { currentTree } from './tree';
import { isAbsolutelyPositioned, worldRectOf } from './ops';

const say = (t: string) => useStore.getState().notify(t);
const KIND = { row: 'row', column: 'column', grid: 'grid' };

/** The selected layers that can be moved, with where they are. A layer inside another selected one goes along with it. */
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
  say(selection.length >= n ? 'These layers are placed by an auto layout. Change its gap instead.' : `Select ${n === 2 ? 'two' : 'three'} or more layers first`);
  return true;
}

/** Neat row, column or grid, whichever the layers are closest to. `gap` sets the space between them. */
export function tidyUp(gap?: number, merge?: string) {
  const boxes = tidyBoxes();
  if (tooFew(boxes, 2)) return;
  const plan = tidyPlan(boxes, gap)!;
  const moved = moveTo(boxes, k => plan.to.get(k), merge);
  if (gap === undefined) say(moved ? `Tidied into a ${KIND[plan.kind]}` : 'Already tidy');
}

export function spaceOut(axis: 'x' | 'y') {
  const boxes = tidyBoxes();
  if (tooFew(boxes, 3)) return;
  const to = spaceEvenly(boxes, axis);
  if (!moveTo(boxes, k => ({ [axis]: to.get(k) }))) say('Already evenly spaced');
}

/** The space between the selected layers, or null when it is not the same everywhere. */
export function selectionSpacing(): { count: number; gap: number | null } {
  const boxes = tidyBoxes();
  return { count: boxes.length, gap: boxes.length > 1 && boxes.length <= 300 ? spacingOf(boxes) : null };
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
  const plan = tidyPlan(boxes)!;
  if (plan.kind === 'grid' && !regularGrid(boxes, plan)) return say('This grid has gaps or uneven columns. Turn each row into an auto layout first.');
  const at = parentKey ? worldRectOf(parentKey) : { x: 0, y: 0 };
  if (!at) return;
  const by = new Map(boxes.map(b => [b.key, b]));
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
      // The new frame is as big as what is in it, so nothing in it can ask to fill the frame.
      if (typeof n.width === 'string' && n.width.startsWith('fill_container')) n.width = Math.round(b.w);
      if (typeof n.height === 'string' && n.height.startsWith('fill_container')) n.height = Math.round(b.h);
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
          : frame('Grid', true, plan.gapY, 'start', plan.rows.map(r => frame('Row', false, plan.gapX, plan.alignY, line(r))));
    g.x = Math.round(Math.min(...boxes.map(b => b.x)) - at.x);
    g.y = Math.round(Math.min(...boxes.map(b => b.y)) - at.y);
    // Taken out of the flow of an auto layout before: the frame stays out of it too.
    if (tree?.parent.get(boxes[0].key)?.type === 'frame' && tree.parent.get(boxes[0].key)!.props.layout !== 'none') g.layoutPosition = 'absolute';
    siblings.splice(top - (locs.length - 1), 0, g);
    gid = g.id;
  });
  if (!gid) return;
  useStore.getState().select([gid]);
  say(`Made a ${KIND[plan.kind]} with auto layout`);
}
