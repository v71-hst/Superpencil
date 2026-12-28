// Swap component: turns the selected instances into another component (the matching is in src/model/swap.ts).
import { displayName, docIndex, type NodeIndex } from '../model/doc';
import { libraries } from '../model/libraries';
import { applySwap, swappable } from '../model/swap';
import type { PenNode } from '../model/types';
import { keySource, useStore } from './store';
import { currentTree } from './tree';

/** The selected layers that are instances placed by hand (not ones inside another instance). */
export function selectedInstances(): string[] {
  const tree = currentTree();
  return useStore.getState().selection.filter(k => keySource(k).kind === 'real' && !!tree?.byKey.get(k)?.instanceOf);
}

export type Choice = { id: string; name: string; from?: string; node: PenNode };

/** Every component all the selected instances can become, the design's own first. */
export function swapChoices(keys: string[]): Choice[] {
  const doc = useStore.getState().doc;
  if (!doc || !keys.length) return [];
  const idx = docIndex(doc);
  const own: Choice[] = idx.components.map(c => ({ id: c.id, name: displayName(c), node: c }));
  const libs: Choice[] = libraries().flatMap(l => l.components.map(c => ({ id: c.id, name: c.name ?? c.id.slice(l.alias.length + 1), from: l.alias, node: c })));
  const all = [...own, ...libs];
  const ids = all.map(c => c.id);
  // An instance that is already this component does not rule it out for the others.
  const fits = keys.map(k => new Set([...swappable(k, idx, ids), idx.byId.get(k)?.ref]));
  return all.filter(c => keys.some(k => idx.byId.get(k)?.ref !== c.id) && fits.every(f => f.has(c.id)));
}

export function swapTo(keys: string[], component: string) {
  const s = useStore.getState();
  const doc = s.doc;
  if (!doc) return;
  let idx: NodeIndex | undefined = docIndex(doc);
  const todo = keys.filter(k => {
    const n = idx!.byId.get(k);
    return n?.type === 'ref' && n.ref !== component;
  });
  if (!todo.length) return;
  let lost = 0;
  s.edit(d => {
    for (const k of todo) {
      // One index does for all of them, until a swap inside a component changes other layers too.
      const r = applySwap(d, k, component, idx);
      lost += r.lost;
      if (r.inComponent) idx = undefined;
    }
  });
  const what = todo.length === 1 ? 'Swapped' : `Swapped ${todo.length} instances`;
  s.notify(lost ? `${what}. ${lost} change${lost === 1 ? '' : 's'} had no matching layer and ${lost === 1 ? 'was' : 'were'} left out (Ctrl+Z goes back)` : what);
}
