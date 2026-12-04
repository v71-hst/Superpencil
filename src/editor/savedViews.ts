// Saved views: Ctrl+Alt+1..9 remembers where you are (the middle of the screen and the zoom), Alt+1..9 travels back.
// They are kept in the design (top-level `savedViews`, an unknown key pen.dev keeps), so they survive closing the file
// and anyone you share it with gets them too. Stored as the design point in the middle of the canvas plus the zoom,
// so they land the same in any window size.
import { useStore } from './store';
import { canvasRect } from './measure';
import { flyTo } from './smoothZoom';

export type SavedView = { cx: number; cy: number; zoom: number; name?: string };

export function savedViews(): Record<string, SavedView> {
  return ((useStore.getState().doc as any)?.savedViews ?? {}) as Record<string, SavedView>;
}

export function saveView(slot: number, name?: string) {
  const s = useStore.getState();
  const c = canvasRect();
  const { x, y, zoom } = s.view;
  const v: SavedView = { cx: Math.round((c.width / 2 - x) / zoom), cy: Math.round((c.height / 2 - y) / zoom), zoom: Math.round(zoom * 10000) / 10000 };
  const old = savedViews()[slot];
  if (name ?? old?.name) v.name = name ?? old?.name;
  s.edit(d => {
    const all = (((d as any).savedViews ??= {}) as Record<string, SavedView>);
    all[slot] = v;
  });
  s.notify(`Saved view ${slot}${v.name ? ` (${v.name})` : ''}. Alt+${slot} comes back here.`);
}

export function goToView(slot: number) {
  const s = useStore.getState();
  const v = savedViews()[slot];
  if (!v) return s.notify(`No view saved in ${slot}. Ctrl+Alt+${slot} saves the current one.`);
  const c = canvasRect();
  flyTo({ zoom: v.zoom, x: c.width / 2 - v.cx * v.zoom, y: c.height / 2 - v.cy * v.zoom });
}

export function renameView(slot: number, name: string) {
  const s = useStore.getState();
  if (!savedViews()[slot]) return;
  s.edit(d => {
    const v = ((d as any).savedViews ?? {})[slot];
    if (!v) return;
    if (name.trim()) v.name = name.trim();
    else delete v.name;
  });
}

export function deleteView(slot: number) {
  const s = useStore.getState();
  if (!savedViews()[slot]) return;
  s.edit(d => {
    const all = (d as any).savedViews;
    if (!all) return;
    delete all[slot];
    if (!Object.keys(all).length) delete (d as any).savedViews;
  });
}
