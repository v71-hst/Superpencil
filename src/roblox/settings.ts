// What the user decides about the Roblox export. On a layer: `roblox: { as, name, anchor, size, image }`; on the frame
// that is exported also `roblox.export` (how the screen resizes, where it goes). Ids of uploaded pictures are kept on the
// document: `robloxImages: { "<picture id>": "rbxassetid://..." }`. Everything is optional, everything is checked here:
// the file may have been written by hand or by another program.

export const KINDS = {
  auto: 'Automatic',
  frame: 'Frame',
  button: 'Button',
  scroll: 'Scrolling area',
  textbox: 'Text box to type in',
  group: 'Canvas group',
  picture: 'One picture',
  skip: 'Leave it out',
} as const;
export type Kind = Exclude<keyof typeof KINDS, 'auto'>;

export const ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type Anchor = (typeof ANCHORS)[number];

export type LayerSettings = { as?: Kind; name?: string; anchor?: Anchor; /** An uploaded picture to use for this layer. */ image?: string };

export const RESIZE = {
  fit: 'Grow and shrink with the screen',
  pixels: 'Keep the same size',
  scale: 'Fractions of the screen',
} as const;
export type Resize = keyof typeof RESIZE;
export const LISTS = { live: 'Work as lists in Studio', placed: 'Fixed places' } as const;
export type Lists = keyof typeof LISTS;
export type ExportSettings = { resize: Resize; lists: Lists; /** Where it goes, e.g. "StarterGui.Shop"; empty: StarterGui.<frame name>. */ into: string; /** Pixels per design unit for pictures. */ pictures: number };
export const EXPORT_DEFAULTS: ExportSettings = { resize: 'fit', lists: 'live', into: '', pictures: 2 };

const one = <T extends string>(v: unknown, of: readonly T[]): T | undefined => (of.includes(v as T) ? (v as T) : undefined);

/** "123", "rbxassetid://123" or a create.roblox.com link -> "rbxassetid://123"; null for anything else. */
export function assetId(v: unknown): string | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  const m = s.match(/^(?:rbxassetid:\/\/)?(\d{3,20})$/) ?? s.match(/^https:\/\/(?:create|www)\.roblox\.com\/\S*?(?:\/|id=)(\d{3,20})(?:[/?#]\S*)?$/);
  return m && !/^0+$/.test(m[1]) ? `rbxassetid://${m[1]}` : null;
}

export function layerSettings(p: any): LayerSettings {
  const r = p?.roblox;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return {};
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 100) : '';
  return { as: one(r.as, Object.keys(KINDS).filter(k => k !== 'auto') as Kind[]), anchor: one(r.anchor, ANCHORS), name: name || undefined, image: assetId(r.image) ?? undefined };
}

/** "StarterGui.Main menu": names between dots, no empty ones. */
export function cleanPath(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v.trim().replace(/^game\./i, '').split('.').map(s => s.trim()).filter(Boolean).slice(0, 12).join('.').slice(0, 300);
}

export function exportSettings(p: any, over: Partial<Record<keyof ExportSettings, unknown>> = {}): ExportSettings {
  const saved = p?.roblox && typeof p.roblox === 'object' && p.roblox.export && typeof p.roblox.export === 'object' ? p.roblox.export : {};
  const v = (k: keyof ExportSettings) => over[k] ?? saved[k];
  const px = Number(v('pictures'));
  return {
    resize: one(v('resize'), Object.keys(RESIZE) as Resize[]) ?? EXPORT_DEFAULTS.resize,
    lists: one(v('lists'), Object.keys(LISTS) as Lists[]) ?? EXPORT_DEFAULTS.lists,
    into: cleanPath(v('into')),
    pictures: px >= 1 && px <= 4 ? px : EXPORT_DEFAULTS.pictures,
  };
}
