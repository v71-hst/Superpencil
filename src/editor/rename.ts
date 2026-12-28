// Rename many layers at once (the names themselves come from src/model/rename.ts).
import { displayName, locate } from '../model/doc';
import { readingOrder, type NameBox } from '../model/rename';
import { worldRectOf } from './ops';
import { keySource, useStore } from './store';
import { currentTree } from './tree';

export type RenameOrder = 'reading' | 'layers';

/** The selected layers that can be renamed, in reading order or in the order of the layer list. */
export function renameTargets(order: RenameOrder): { key: string; name: string }[] {
  const tree = currentTree();
  if (!tree) return [];
  const keys = useStore.getState().selection.filter(k => tree.byKey.has(k) && keySource(k).kind === 'real');
  const name = (k: string) => displayName(tree.byKey.get(k)!.props);
  if (order === 'reading') {
    const boxes: NameBox[] = [];
    const rest: string[] = [];
    for (const key of keys) {
      const r = worldRectOf(key);
      if (r) boxes.push({ key, name: name(key), ...r });
      else rest.push(key); // hidden: it has no place on the canvas
    }
    return [...readingOrder(boxes), ...rest.map(key => ({ key, name: name(key) }))].map(({ key, name }) => ({ key, name }));
  }
  const wanted = new Set(keys);
  const out: string[] = [];
  const walk = (nodes: { key: string; children: any[] }[]) => {
    for (const n of nodes) {
      if (wanted.has(n.key)) out.push(n.key);
      if (out.length < wanted.size) walk(n.children);
    }
  };
  walk(tree.roots);
  return out.map(key => ({ key, name: name(key) }));
}

export function applyNames(list: { key: string; name: string }[]) {
  if (!list.length) return;
  useStore.getState().edit(d => {
    // Straight onto the layer: while a component's state is shown, applyProps would write the name into that state.
    for (const { key, name } of list) {
      const node = name ? locate(d, key)?.node : null;
      if (node) node.name = name;
    }
  });
  useStore.getState().notify(`Renamed ${list.length} layer${list.length === 1 ? '' : 's'}`);
}

/** Ctrl+R and the menu: one layer is renamed in the layer list, several in the dialog. */
export function openRenameMany(): boolean {
  if (useStore.getState().selection.filter(k => keySource(k).kind === 'real').length < 2) return false;
  useStore.setState({ modal: 'rename' });
  return true;
}
