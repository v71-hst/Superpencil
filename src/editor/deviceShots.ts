// A screen of the open design on Roblox's devices: laid out (or scaled) for each, its problems, its picture, and a copy
// of it as a screen of its own. Used by the panel (ui/DevicePreview.tsx) and by the screenshot tool's `devices`; the
// logic is in devicePreview.ts. Everything here is about one screen: other frames are not laid out or drawn.
import type { RNode } from '../model/types';
import { allIds, displayName, locate } from '../model/doc';
import { detachedLayout, layoutWorldRect, skiaTextMeasurer } from '../skia/layoutIndex';
import { renderNodeImage } from '../skia/offscreen';
import { ROBLOX_DEVICES, coveredAreas, deviceById, robloxSettings, type RobloxDevice } from './robloxScreens';
import { canTurn, deviceCopy, findProblems, fitInto, freeSpot, inOrder, screenAt, sizeOn, type Area, type Problem, type Size } from './devicePreview';
import { useStore } from './store';
import { currentTree } from './tree';
import { propsRect, zoomToKeys } from './ops';

export type Look = {
  device: RobloxDevice;
  portrait: boolean;
  size: Size;
  /** What to draw, its size, and (scaled to fit) where it goes on the device. */
  root: RNode;
  drawn: Size;
  fit?: { k: number; x: number; y: number };
  covers: Area[];
  problems: Problem[];
};

/** The derived roots of a screen, for as long as that version of it lives: each has its layout cached with it. */
const derived = new WeakMap<RNode, Map<string, RNode>>();
function sized(root: RNode, size: Size | null): RNode {
  let m = derived.get(root);
  if (!m) derived.set(root, (m = new Map()));
  const tag = size ? `${size.w}x${size.h}` : 'own';
  let r = m.get(tag);
  if (!r) m.set(tag, (r = screenAt(root, size, tag)));
  return r;
}

/** Screen `root` (a top-level frame) on a device: laid out at its size, or with `fit` the whole design made smaller. */
export function lookOn(root: RNode, device: RobloxDevice, turned: boolean, fit: boolean): Look {
  const portrait = turned && canTurn(device);
  const size = sizeOn(device, portrait);
  const ownRoot = sized(root, null);
  const design = detachedLayout(ownRoot);
  const drawRoot = fit ? ownRoot : sized(root, size);
  const screen = fit ? design : detachedLayout(drawRoot);
  if (!design || !screen) throw new Error('this screen is hidden, so there is nothing to show');
  const covers = robloxSettings().overlay ? coveredAreas(device, size.w, size.h, portrait) : [];
  const f = fit ? fitInto(design, size) : undefined;
  const problems = findProblems({ screen, design, size, fit: f, covers, touch: device.group === 'Phone', measure: skiaTextMeasurer(), doc: useStore.getState().doc ?? undefined });
  return { device, portrait, size, root: drawRoot, drawn: { w: screen.w, h: screen.h }, fit: f, covers, problems };
}

/** The picture of a look, its longer side at most `px` pixels. */
export function drawLook(look: Look, px: number, cancelled?: () => boolean) {
  return renderNodeImage(look.root.key, { root: look.root, scale: 4, maxSize: Math.max(16, Math.ceil(px)), cancelled });
}

/** A copy of the screen for this device, right of the original: one undo step, selected and in view. Returns its id. */
export function copyToDevice(rootKey: string, device: RobloxDevice, turned: boolean, fit: boolean): string | null {
  const s = useStore.getState();
  const tree = currentTree();
  const root = tree?.byKey.get(rootKey);
  const from = layoutWorldRect(rootKey);
  const source = s.doc ? locate(s.doc, rootKey)?.node : null;
  if (!tree || !root || !from || !source || !s.doc) return null;
  const portrait = turned && canTurn(device);
  const size = sizeOn(device, portrait);
  const others = tree.roots.filter(r => r.props.enabled !== false).map(r => propsRect(r.key) ?? layoutWorldRect(r.key)).filter((r): r is NonNullable<typeof r> => !!r);
  const spot = freeSpot(from, size, others);
  const design = detachedLayout(sized(root, null));
  const node = deviceCopy(source, { device, size, portrait, ...spot }, allIds(s.doc), fit && design ? { root, doc: s.doc, design: { w: design.w, h: design.h } } : undefined);
  s.edit(d => {
    const at = d.children.findIndex(n => n?.id === rootKey);
    d.children.splice(at < 0 ? d.children.length : at + 1, 0, node);
    // It stays with the original in the Sections viewer.
    if (Array.isArray(d.sections)) for (const x of d.sections) if (Array.isArray(x?.frames) && x.frames.includes(rootKey)) x.frames.push(node.id);
  });
  s.select([node.id]);
  zoomToKeys([node.id], 1);
  return node.id;
}

// ---------- for the AI (screenshot, devices) ----------

const known = () => ROBLOX_DEVICES.map(d => d.id).join(', ');

/** One labelled picture with the screen on each device, and the problems of each as text. */
export async function deviceSheet(root: RNode, ids: string[], fit: boolean, longest = 700): Promise<{ dataUrl: string; width: number; height: number; text: string }> {
  const px = Math.min(1600, longest);
  const wanted = ids.includes('all') ? inOrder(ROBLOX_DEVICES).flatMap(g => g.devices.map(d => d.id)) : ids;
  const looks = wanted.map(id => {
    const [name, turn] = id.split(':');
    const device = deviceById(name);
    if (!device) throw new Error(`unknown device "${id}". Devices: ${known()} (add ":portrait" to turn a phone or tablet), or "all"`);
    return lookOn(root, device, turn === 'portrait', fit);
  });
  const gap = 24, label = 26, maxRow = Math.max(1600, px + gap * 2);
  const tiles: { look: Look; img: ImageBitmap; x: number; y: number; w: number; h: number }[] = [];
  let x = gap, y = gap, rowH = 0, width = 0;
  for (const look of looks) {
    const k = Math.min(px / Math.max(look.size.w, look.size.h), 1);
    const w = Math.round(look.size.w * k), h = Math.round(look.size.h * k);
    const shot = await drawLook(look, Math.max(look.drawn.w, look.drawn.h) * (look.fit?.k ?? 1) * k);
    // Not <img>.decode(): in a background tab that can wait for a frame that never comes.
    const img = await createImageBitmap(new Blob([shot.bytes as BlobPart]));
    if (x > gap && x + w + gap > maxRow) {
      x = gap;
      y += rowH + gap;
      rowH = 0;
    }
    tiles.push({ look, img, x, y: y + label, w, h });
    x += w + gap;
    width = Math.max(width, x);
    rowH = Math.max(rowH, h + label);
  }
  const c = document.createElement('canvas');
  c.width = width;
  c.height = y + rowH + gap;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2a2e';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  for (const t of tiles) {
    const k = t.w / t.look.size.w, f = t.look.fit;
    g.fillStyle = '#fff';
    g.font = '600 14px sans-serif';
    g.fillText(`${t.look.device.name}${t.look.portrait ? ' (portrait)' : ''}  ${t.look.size.w}×${t.look.size.h}`, t.x, t.y - 9);
    g.fillStyle = '#000';
    g.fillRect(t.x, t.y, t.w, t.h);
    if (f) g.drawImage(t.img, t.x + f.x * k, t.y + f.y * k, t.look.drawn.w * f.k * k, t.look.drawn.h * f.k * k);
    else g.drawImage(t.img, t.x, t.y, t.w, t.h);
    for (const a of t.look.covers) {
      g.fillStyle = 'rgba(255, 92, 92, 0.22)';
      g.fillRect(t.x + a.x * k, t.y + a.y * k, a.w * k, a.h * k);
    }
  }
  for (const t of tiles) t.img.close();
  const tree = currentTree();
  const names = (keys: string[]) => keys.slice(0, 8).map(id => `#${id}${tree?.byKey.get(id) ? ` ${JSON.stringify(displayName(tree.byKey.get(id)!.props))}` : ''}`).join(', ') + (keys.length > 8 ? `, and ${keys.length - 8} more` : '');
  const lines = looks.map(l => `${l.device.name}${l.portrait ? ' (portrait)' : ''} ${l.size.w}×${l.size.h}: ${l.problems.length ? l.problems.map(p => `${p.text}: ${names(p.keys)}`).join('; ') : 'no problems found'}`);
  if (looks.some(l => l.covers.length)) lines.push('Shaded red: covered by the Roblox top bar or the device.');
  return { dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height, text: lines.join('\n') };
}
