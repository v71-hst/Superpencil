// Export everything, the part that decides: which layers of a design look like something to export, what the files are
// called and how large they come out. Pure functions with no imports that run, so tests/export-unit.mjs checks them in
// node; making the pictures and writing them is exportRun.ts, the dialog ui/ExportAll.tsx.

/** The bits of a resolved layer (RNode) this file looks at. */
export type ExNode = { key: string; type: string; props: Record<string, any>; children: ExNode[]; isComponent?: boolean; instanceOf?: string; inInstance?: boolean; generated?: boolean };
export type Box = { w: number; h: number };
export type SizeOf = (key: string) => Box | null;

export type GroupId = 'selected' | 'components' | 'icons' | 'screens';
export const GROUPS: { id: GroupId; title: string }[] = [
  { id: 'selected', title: 'Selected' },
  { id: 'components', title: 'Components' },
  { id: 'icons', title: 'Icons and pictures' },
  { id: 'screens', title: 'Screens' },
];
export const groupTitle = (id: GroupId) => GROUPS.find(g => g.id === id)!.title;

export type Item = { key: string; name: string; group: GroupId };

// ---------- what is worth exporting ----------

const DRAWN = new Set(['path', 'polygon', 'icon', 'icon_font']);
const SHAPES = new Set([...DRAWN, 'ellipse', 'rectangle', 'line']);
const SMALL_SIDE = 256;
const isIcon = (n: ExNode) => n.type === 'icon' || n.type === 'icon_font';
const isBox = (n: ExNode) => n.type === 'frame' || n.type === 'group';
const fillsOf = (n: ExNode): any[] => (Array.isArray(n.props.fill) ? n.props.fill : n.props.fill ? [n.props.fill] : []);
const isOff = (n: ExNode) => n.props.enabled === false || n.props.mask === true;

/** A layer that is a picture: an image fill and nothing inside it. */
const isPicture = (n: ExNode) => !n.children.length && fillsOf(n).some(f => f && typeof f === 'object' && f.type === 'image' && f.url && f.enabled !== false);

/** What to call a layer: its name, an icon's own name, the first words of a text, or its kind. */
export function layerName(n: ExNode): string {
  const p = n.props;
  if (typeof p.name === 'string' && p.name.trim()) return p.name;
  if (isIcon(n)) return String(p.icon ?? p.iconFontName ?? 'Icon');
  if (n.type === 'text' && typeof p.content === 'string' && p.content.trim()) return p.content.trim().slice(0, 40);
  if (n.type === 'path') return 'Vector';
  return n.type.charAt(0).toUpperCase() + n.type.slice(1).replace(/_/g, ' ');
}

/** Made of shapes only, with something actually drawn in it, and at most one ready-made icon. */
export function isDrawing(n: ExNode): boolean {
  if (!isBox(n) || !n.children.length || n.instanceOf) return false;
  let drawn = 0, icons = 0;
  const only = (m: ExNode): boolean =>
    m.children.every(c => {
      if (c.props.enabled === false) return true;
      if (c.instanceOf || c.isComponent || c.generated || isPicture(c)) return false;
      if (DRAWN.has(c.type)) drawn++;
      if (isIcon(c)) icons++;
      return isBox(c) ? only(c) : SHAPES.has(c.type);
    });
  return only(n) && drawn > 0 && icons <= 1;
}

/** A frame that holds several drawings side by side (an icon sheet) rather than being one drawing. */
function isSheet(n: ExNode, sizeOf: SizeOf): boolean {
  if (n.children.some(c => isBox(c) && !isOff(c) && isSheet(c, sizeOf))) return true;
  const parts = n.children.filter(c => !isOff(c) && c.props.name && isDrawing(c));
  if (parts.length < 2) return false;
  if (n.type === 'frame' && n.props.layout !== 'none') return true; // in a row or a column
  const boxes = parts.map(c => {
    const s = boxOf(c, sizeOf);
    return s && typeof c.props.x === 'number' && typeof c.props.y === 'number' ? { x: c.props.x, y: c.props.y, ...s } : null;
  });
  // A drawing's parts overlap (eyes on a face); icons on a sheet do not.
  return boxes.every((a, i) => a && boxes.slice(i + 1).every(b => b && (a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));
}

function boxOf(n: ExNode, sizeOf: SizeOf): Box | null {
  const { width: w, height: h } = n.props;
  return typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0 ? { w, h } : sizeOf(n.key);
}

/**
 * Everything worth offering, group by group in the order of the design. With several layers selected those come first, as a group of
 * their own; a layer is only ever in one group. The same icon or picture used in many places is listed once.
 */
export function collect(roots: ExNode[], selection: string[], sizeOf: SizeOf): Item[] {
  const out: Item[] = [];
  const taken = new Set<string>();
  const seen = new Set<string>();
  const add = (n: ExNode, group: GroupId) => {
    if (taken.has(n.key)) return;
    taken.add(n.key);
    out.push({ key: n.key, name: layerName(n), group });
  };
  if (selection.length > 1) {
    const want = new Set(selection);
    const find = (n: ExNode) => {
      if (want.has(n.key) && n.props.enabled !== false) add(n, 'selected');
      n.children.forEach(find);
    };
    roots.forEach(find);
  }
  const leaf = (n: ExNode) => {
    const { id, name, x, y, ...look } = n.props;
    const sign = JSON.stringify([n.type, isIcon(n) ? '' : name, look]);
    if (seen.has(sign)) return;
    seen.add(sign);
    add(n, 'icons');
  };
  // A small top-level frame is a badge or a button, not a screen.
  const small = (n: ExNode) => {
    const b = boxOf(n, sizeOf);
    return !!b && Math.max(b.w, b.h) <= SMALL_SIDE;
  };
  const walk = (n: ExNode, root: boolean) => {
    if (isOff(n) || n.generated) return;
    if (isIcon(n) || isPicture(n)) return n.isComponent ? add(n, 'components') : leaf(n);
    const drawing = isDrawing(n) && !isSheet(n, sizeOf);
    if (n.isComponent) {
      add(n, 'components');
      if (!drawing) n.children.forEach(c => walk(c, false));
      return;
    }
    // A copy of a component: the component itself is in the list (or in its library).
    if (n.instanceOf) return root && n.type === 'frame' && !small(n) && !isDrawing({ ...n, instanceOf: undefined }) ? add(n, 'screens') : undefined;
    if (drawing && (root || n.props.name)) return add(n, 'icons');
    if ((n.type === 'path' || n.type === 'polygon') && n.props.name) return add(n, 'icons');
    if (root && n.type === 'frame' && n.children.length) {
      if (small(n)) return add(n, 'icons');
      add(n, 'screens');
    }
    n.children.forEach(c => walk(c, false));
  };
  roots.forEach(r => walk(r, true));
  return GROUPS.flatMap(g => out.filter(i => i.group === g.id));
}

/** Ticked when nothing was chosen before: the selected layers, or everything that looks like an asset, or the screens. */
export function tickedAtFirst(items: Item[]): (item: Item) => boolean {
  if (items.some(i => i.group === 'selected')) return i => i.group === 'selected';
  if (items.some(i => i.group !== 'screens')) return i => i.group !== 'screens';
  return () => true;
}

// ---------- settings ----------

export type Format = 'png' | 'jpg' | 'svg';
export type Settings = {
  format: Format;
  scales: number[];
  /** Also a copy whose longest side is ROBLOX_SIDE. */
  roblox: boolean;
  /** Also a copy whose longest side is `side`. */
  custom: boolean;
  side: number;
  square: boolean;
  prefix: string;
  folders: boolean;
  index: boolean;
};
export const ROBLOX_SIDE = 1024;
/** No picture is made larger than this: beyond it one picture alone takes a quarter of a gigabyte. */
export const MAX_SIDE = 8192;
export const SCALES = [1, 2, 3, 4];
export const DEFAULTS: Settings = { format: 'png', scales: [1], roblox: false, custom: false, side: 512, square: false, prefix: '', folders: false, index: false };

/** Settings read back from storage: anything missing or odd becomes the default. */
export function cleanSettings(raw: any): Settings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const yes = (v: any, d: boolean) => (typeof v === 'boolean' ? v : d);
  const side = Math.round(Number(r.side));
  return {
    format: ['png', 'jpg', 'svg'].includes(r.format) ? r.format : DEFAULTS.format,
    scales: Array.isArray(r.scales) ? SCALES.filter(s => r.scales.includes(s)) : DEFAULTS.scales,
    roblox: yes(r.roblox, DEFAULTS.roblox),
    custom: yes(r.custom, DEFAULTS.custom),
    side: side >= 8 && side <= MAX_SIDE ? side : DEFAULTS.side,
    square: yes(r.square, DEFAULTS.square),
    prefix: typeof r.prefix === 'string' ? r.prefix.slice(0, 40) : '',
    folders: yes(r.folders, DEFAULTS.folders),
    index: yes(r.index, DEFAULTS.index),
  };
}

export type Size = { scale: number } | { side: number };

export function sizesOf(s: Pick<Settings, 'scales' | 'roblox' | 'custom' | 'side'>): Size[] {
  const sides = [...new Set([...(s.roblox ? [ROBLOX_SIDE] : []), ...(s.custom ? [s.side] : [])])];
  return [...s.scales.map(scale => ({ scale })), ...sides.map(side => ({ side }))];
}

/** "@2x"; "@512px" only when there are other sizes to tell it from. */
export function suffixOf(size: Size, count: number): string {
  if ('scale' in size) return size.scale === 1 ? '' : `@${size.scale}x`;
  return count > 1 ? `@${size.side}px` : '';
}

// ---------- names ----------

const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i;

/** A layer's name as a file name that Windows, macOS and a zip accept (no extension yet). */
export function safeName(name: string, fallback = 'Layer'): string {
  let s = String(name ?? '')
    .normalize('NFC')
    // Characters that show as nothing or turn the text around, then what Windows does not allow.
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/\s+/g, ' ');
  s = [...s].slice(0, 80).join('');
  s = s.replace(/^[-. ]+|[-. ]+$/g, '');
  if (!s) return fallback;
  return RESERVED.test(s) ? `_${s}` : s;
}

/** The prefix the way it was typed ("ui_", "icon-"), without what a file name may not have. */
export const safePrefix = (p: string) => p.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '').replace(/^[. ]+/, '').slice(0, 40);

// ---------- the plan ----------

export type PlannedFile = {
  key: string;
  name: string;
  group: GroupId;
  /** Relative to the chosen folder, with forward slashes. */
  path: string;
  size: Size | null;
  /** Add empty space so the picture is as wide as it is high. */
  square: boolean;
  /** In pixels, 0 when the layer's size is not known. */
  width: number;
  height: number;
  /** It would have been larger than MAX_SIDE. */
  reduced: boolean;
};

export const INDEX_FILE = 'index.json';

export function pixelsOf(box: Box | null, size: Size | null, square: boolean): { width: number; height: number; reduced: boolean } {
  if (!box || !(box.w > 0 && box.h > 0)) return { width: 0, height: 0, reduced: false };
  const long = Math.max(box.w, box.h);
  const asked = !size ? 1 : 'scale' in size ? size.scale : size.side / long;
  const k = Math.min(asked, MAX_SIDE / long);
  let width = Math.max(1, Math.round(box.w * k)), height = Math.max(1, Math.round(box.h * k));
  if (square) width = height = Math.max(width, height);
  return { width, height, reduced: k < asked };
}

/**
 * One entry per file. Two layers with the same name get "Name", "Name-2", ... (counted without regard to upper and
 * lower case, as Windows does), and a layer has the same number at every size.
 */
export function planFiles(items: Item[], s: Pick<Settings, 'scales' | 'roblox' | 'custom' | 'side' | 'square' | 'prefix' | 'folders' | 'index'> & { format: string }, sizeOf: SizeOf): PlannedFile[] {
  // SVG and HTML have no pixels: one file each.
  const flat = s.format !== 'png' && s.format !== 'jpg';
  const sizes: (Size | null)[] = flat ? [null] : sizesOf(s);
  const prefix = safePrefix(s.prefix);
  const used = new Set<string>(s.index ? [INDEX_FILE] : []);
  const next = new Map<string, number>();
  const out: PlannedFile[] = [];
  for (const it of items) {
    if (!sizes.length) break;
    const dir = s.folders ? `${groupTitle(it.group)}/` : '';
    const base = safeName(prefix + safeName(it.name));
    const pathsFor = (n: number) => sizes.map(z => `${dir}${base}${n > 1 ? `-${n}` : ''}${z ? suffixOf(z, sizes.length) : ''}.${s.format}`);
    const counter = (dir + base).toLowerCase();
    let n = next.get(counter) ?? 1;
    let paths = pathsFor(n);
    while (paths.some(p => used.has(p.toLowerCase()))) paths = pathsFor(++n);
    next.set(counter, n + 1);
    const square = !flat && s.square && it.group !== 'screens';
    const box = sizeOf(it.key);
    paths.forEach((path, i) => {
      used.add(path.toLowerCase());
      out.push({ key: it.key, name: it.name, group: it.group, path, size: sizes[i], square, ...pixelsOf(box, sizes[i], square) });
    });
  }
  return out;
}

export const overRoblox = (f: PlannedFile) => Math.max(f.width, f.height) > ROBLOX_SIDE;

/** The index file's text: every picture with its layer and size. */
export function indexText(design: string, files: { path: string; name: string; group: GroupId; key: string; width: number; height: number }[]): string {
  return JSON.stringify({ design, pictures: files.map(f => ({ file: f.path, layer: f.name, id: f.key, group: groupTitle(f.group), width: f.width, height: f.height })) }, null, 2) + '\n';
}

/** "1 picture", "12 pictures". */
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Why a picture could not be made, in words for the list at the end. */
export function plainReason(message: string): string {
  if (/not laid out|hidden/i.test(message)) return 'It is hidden.';
  if (/has no size|exported nothing/i.test(message)) return 'There is nothing in it to draw.';
  if (/no layer|not found/i.test(message)) return 'It is not in the design any more.';
  if (/drawing surface|encode|allocation|memory/i.test(message)) return 'It is too large to make at this size.';
  return message.charAt(0).toUpperCase() + message.slice(1) + (/[.!?]$/.test(message) ? '' : '.');
}
