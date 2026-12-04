// Roblox screens: frames sized like the screens Roblox runs on, and an overlay that shades what Roblox's own UI and
// the device cover, so a design's important parts stay clear of them.
//
// Sizes are the landscape sizes (in points, what UI is laid out in) of Roblox Studio's Device Simulator presets, read
// from Studio (StudioDeviceSimulatorService:GetDeviceListAsync) in December 2026. Side and bottom insets are what
// Studio's simulator reports for each device's cutouts (GuiService:GetInsetArea, DeviceSafeInsets vs None); 0 where it
// reports none. The top bar is 58 px since Roblox's 2024 top bar ("experience controls": 36 -> 58 px, staff post
// https://devforum.roblox.com/t/studio-beta-for-experience-controls-available-now/2567355); it can vary by device,
// so its height is a setting. Roblox's default for a ScreenGui (ScreenInsets = CoreUISafeInsets) keeps UI out of all
// of these areas; ScreenInsets = None / IgnoreGuiInset = true lets UI go under them.
import { useSyncExternalStore } from 'react';
import type { PenNode } from '../model/types';
import { useStore } from './store';
import { allIds, newId } from '../model/doc';
import { canvasRect, clientToWorld } from './measure';
import { zoomToKeys } from './ops';

export type RobloxDevice = {
  id: string;
  name: string;
  group: 'Phone' | 'Tablet' | 'Computer' | 'Console';
  w: number;
  h: number;
  /** Device cutouts in landscape (notch, rounded corners, home indicator), in points. */
  left?: number;
  right?: number;
  bottom?: number;
};

export const ROBLOX_DEVICES: RobloxDevice[] = [
  { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', group: 'Phone', w: 956, h: 440, left: 62, right: 62 },
  { id: 'iphone-16-pro', name: 'iPhone 16 Pro', group: 'Phone', w: 874, h: 402, left: 62, right: 62 },
  { id: 'iphone-xr', name: 'iPhone XR / 11', group: 'Phone', w: 896, h: 414, left: 47, right: 47 },
  { id: 'iphone-7', name: 'iPhone 7 (no notch)', group: 'Phone', w: 667, h: 375 },
  { id: 'galaxy-s25-ultra', name: 'Galaxy S25 Ultra', group: 'Phone', w: 780, h: 360, left: 47, right: 47, bottom: 21 },
  { id: 'galaxy-a06', name: 'Galaxy A06', group: 'Phone', w: 800, h: 360, left: 47, right: 47, bottom: 21 },
  { id: 'ipad-10', name: 'iPad (10th gen)', group: 'Tablet', w: 1180, h: 820 },
  { id: 'ipad-pro-13', name: 'iPad Pro 13"', group: 'Tablet', w: 1376, h: 1032 },
  { id: 'galaxy-tab-a9-plus', name: 'Galaxy Tab A9+', group: 'Tablet', w: 960, h: 600 },
  { id: 'pc-1080', name: 'PC 1080p', group: 'Computer', w: 1920, h: 1080 },
  { id: 'pc-1366', name: 'Average Windows laptop', group: 'Computer', w: 1366, h: 768 },
  { id: 'macbook', name: 'Average MacBook', group: 'Computer', w: 1440, h: 900 },
  { id: 'pc-720', name: 'PC 720p', group: 'Computer', w: 1280, h: 720 },
  { id: 'console', name: 'Xbox / PlayStation', group: 'Console', w: 1920, h: 1080 },
];

export const deviceById = (id: unknown) => ROBLOX_DEVICES.find(d => d.id === id) ?? null;

// ---------- settings ----------

type Settings = { overlay: boolean; topBar: number };
const KEY = 'pen.robloxScreens';
let settings: Settings = (() => {
  try {
    return { overlay: true, topBar: 58, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { overlay: true, topBar: 58 };
  }
})();
const listeners = new Set<() => void>();

export function robloxSettings() {
  return settings;
}
export function setRobloxSettings(p: Partial<Settings>) {
  settings = { ...settings, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* not kept */
  }
  listeners.forEach(l => l());
}
export function useRobloxSettings() {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => settings,
  );
}

// ---------- making and sizing frames ----------

/** A new top-level frame the size of a Roblox screen, to the right of everything (or in view), selected and in view. */
export function createRobloxScreen(deviceId: string, portrait = false) {
  const dev = deviceById(deviceId);
  if (!dev) return;
  const s = useStore.getState();
  const w = portrait ? dev.h : dev.w, h = portrait ? dev.w : dev.h;
  const c = canvasRect();
  const mid = clientToWorld(c.left + c.width / 2, c.top + c.height / 2);
  let id = '';
  s.edit(d => {
    id = newId(allIds(d));
    const node: PenNode = {
      type: 'frame',
      id,
      name: `${dev.name}${portrait ? ' (portrait)' : ''}`,
      x: Math.round(mid.x - w / 2),
      y: Math.round(mid.y - h / 2),
      width: w,
      height: h,
      fill: '#1E1F24',
      clip: true,
      layout: 'none',
      robloxDevice: dev.id,
      ...(portrait ? { robloxPortrait: true } : {}),
      children: [],
    } as PenNode;
    d.children.push(node);
  });
  s.select([id]);
  zoomToKeys([id], 1);
}

/** Sizes an existing frame like a device (or forgets the device, with null). */
export function setFrameDevice(key: string, deviceId: string | null, portrait = false) {
  const s = useStore.getState();
  const dev = deviceId ? deviceById(deviceId) : null;
  s.edit(d => {
    const n = (function find(list: PenNode[]): PenNode | null {
      for (const x of list) {
        if (x.id === key) return x;
        const f = x.children ? find(x.children) : null;
        if (f) return f;
      }
      return null;
    })(d.children);
    if (!n) return;
    if (!dev) {
      delete (n as any).robloxDevice;
      delete (n as any).robloxPortrait;
      return;
    }
    n.width = portrait ? dev.h : dev.w;
    n.height = portrait ? dev.w : dev.h;
    (n as any).robloxDevice = dev.id;
    if (portrait) (n as any).robloxPortrait = true;
    else delete (n as any).robloxPortrait;
  });
}

/**
 * The areas of a device frame that Roblox's UI or the device covers, in the frame's own units (top-left 0,0). In
 * portrait the side cutouts move to the top and bottom.
 */
export function coveredAreas(dev: RobloxDevice, w: number, h: number, portrait: boolean): { x: number; y: number; w: number; h: number; label: string }[] {
  const out: { x: number; y: number; w: number; h: number; label: string }[] = [];
  const bar = settings.topBar;
  if (!portrait) {
    const l = dev.left ?? 0, r = dev.right ?? 0, b = dev.bottom ?? 0;
    if (l) out.push({ x: 0, y: 0, w: l, h, label: 'Notch' });
    if (r) out.push({ x: w - r, y: 0, w: r, h, label: 'Notch' });
    if (b) out.push({ x: l, y: h - b, w: w - l - r, h: b, label: 'Home bar' });
    out.push({ x: l, y: 0, w: w - l - r, h: bar, label: `Roblox top bar · ${bar}` });
  } else {
    const t = dev.left ?? 0, b = dev.right ?? 0;
    if (t) out.push({ x: 0, y: 0, w, h: t, label: 'Notch' });
    if (b) out.push({ x: 0, y: h - b, w, h: b, label: 'Home bar' });
    out.push({ x: 0, y: t, w, h: bar, label: `Roblox top bar · ${bar}` });
  }
  return out;
}
