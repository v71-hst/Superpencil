// Design status on top-level layers: "Out of date" (an older version of a screen that has to follow a new design) or
// "Up to date". Stored in the design as `status: "outdated" | "current"` on the layer, so it travels with the file and
// an AI chat can read and set it like any other property. It is a marker for people: the canvas draws a red or green
// outline with a corner tag, the layers panel a dot. Exports, Present, screenshots and pen.dev never draw it.
import { applyProps, keySource, useStore } from './store';
import { currentTree } from './tree';

export type FrameStatus = 'outdated' | 'current';

export const STATUS_LABEL: Record<FrameStatus, string> = { outdated: 'Out of date', current: 'Up to date' };

/** The status a layer's properties carry, or null (anything else in `status` is ignored). */
export function statusOf(props: object | undefined | null): FrameStatus | null {
  const s = (props as { status?: unknown } | null | undefined)?.status;
  return s === 'outdated' || s === 'current' ? s : null;
}

/**
 * The top-level layers these keys mark: each key's own top-level layer (a layer inside a screen marks that screen, so
 * right-click or Alt+G work wherever you clicked in it). With `ownOnly`, only keys that are top-level themselves.
 */
export function statusTargets(keys: string[], ownOnly = false): string[] {
  const tree = currentTree();
  if (!tree) return [];
  const out = new Set<string>();
  for (const k of keys) {
    if (!tree.byKey.has(k)) continue;
    let root = k;
    for (let p = tree.parent.get(root); p; p = tree.parent.get(root)) root = p.key;
    if (ownOnly && root !== k) continue;
    if (keySource(root).kind === 'real') out.add(root);
  }
  return [...out];
}

/** Sets (or with null clears) the status of the top-level layers among `keys`, as one undo step. */
export function setFrameStatus(keys: string[], status: FrameStatus | null) {
  const targets = statusTargets(keys);
  if (!targets.length) return false;
  useStore.getState().edit(d => {
    for (const k of targets) applyProps(d, k, { status: status ?? undefined });
  });
  return true;
}

/** Alt+G / Alt+R: marks the selection's screens; if every one already has that status, clears it instead. */
export function toggleFrameStatus(keys: string[], status: FrameStatus) {
  const targets = statusTargets(keys);
  if (!targets.length) return;
  const tree = currentTree();
  const all = targets.every(k => statusOf(tree?.byKey.get(k)?.props) === status);
  setFrameStatus(targets, all ? null : status);
}

/** The status shared by all of them, 'mixed' when they differ, null when none has one. */
export function sharedStatus(keys: string[]): FrameStatus | 'mixed' | null {
  const tree = currentTree();
  const set = new Set(statusTargets(keys).map(k => statusOf(tree?.byKey.get(k)?.props)));
  if (set.size > 1) return 'mixed';
  return set.values().next().value ?? null;
}
