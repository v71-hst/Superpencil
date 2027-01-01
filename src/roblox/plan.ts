// The Roblox export, the part that decides: a laid-out frame of the design as a tree of Roblox objects with exact
// property values, what has to be a picture, and what could not be carried over. Pure (no DOM, no store):
// tests/roblox-unit.mjs runs it in node, and what it says about the engine was checked in Studio (December 2026).
//
//   plan.ts   what to build          luau.ts   the script that builds / updates / checks it in Studio
//   paint.ts  fills and gradients    model.ts  the same as a file to drag into Studio (.rbxmx)
//   fonts.ts  fonts and text size    sheet.ts  the same as text, for building by hand
import type { PenDoc, RNode } from '../model/types';
import { displayName } from '../model/doc';
import { matApply, parseSizing, resolvedProps, type LayoutNode, type MeasureText } from '../layout/layout';
import { effectList, fillList, isEnabled, normalizeStroke, parseColor, type RGBA } from '../render/paint';
import { layerOutline, onlyCorners, recipeOf, shapeOf } from '../model/shape';
import { sliceOf } from '../model/slice';
import { isTexture, textureFill, textureInfo, textureOf, textureUrl } from '../render/texture';
import { isDrawing, layerName } from '../editor/exportAll';
import { looksPressable, screenAt } from '../editor/devicePreview';
import { robloxFont, robloxWeight } from './fonts';
import { fitScript } from './runtime';
import { flatten, type Gradient, type Look } from './paint';
import { assetId, exportSettings, layerSettings, type Anchor, type ExportSettings, type Kind } from './settings';

/** A property value: plain, an enum's item name as a string, or a tagged list. */
export type Value =
  | string
  | number
  | boolean
  | ['color', string] // rrggbb
  | ['udim2', number, number, number, number]
  | ['udim', number, number]
  | ['vector2', number, number]
  | ['rect', number, number, number, number]
  | ['font', string, string, boolean] // family, weight, italic
  | ['colors', ...[number, string][]]
  | ['numbers', ...[number, number][]];

export type Rbx = {
  /** The layer's key, "#part" added for objects that are only part of a layer. */
  id: string;
  class: string;
  name: string;
  props: Record<string, Value>;
  children: Rbx[];
  /** Where it should come out, relative to the exported frame, unrotated: x, y, w, h. Not for modifiers. */
  box?: [number, number, number, number];
  /** Its size follows the text in it, which Roblox measures itself: a few pixels off is not a mistake. */
  loose?: boolean;
  /** Text: how many lines it has in the design. */
  lines?: number;
  /** The picture it shows. */
  picture?: string;
};

export type Picture = {
  /** Changes when the art changes, so an uploaded picture is known to be out of date. */
  id: string;
  name: string;
  /** Layers that show it. */
  keys: string[];
  /** Size in the design, with the space around it for shadows and outlines. */
  w: number;
  h: number;
  /** Size of the file. */
  px: { w: number; h: number };
  why: string;
  asset?: string;
  /** What to draw: a layer that stands on its own. */
  node: RNode;
  /** The finished file, for a texture: its pixels are known already, and drawing them would change them. */
  png?: string;
};
export type Note = { key: string; name: string; text: string };
export type Plan = {
  root: Rbx;
  name: string;
  size: { w: number; h: number };
  /** The frame is a whole screen (it fills the ScreenGui) rather than a panel (centred on it). */
  screen: boolean;
  settings: ExportSettings;
  pictures: Picture[];
  notes: Note[];
  counts: Record<string, number>;
  skipped: number;
};
export type PlanInput = {
  layout: LayoutNode;
  doc: PenDoc;
  measure: MeasureText;
  /** Pixels of a picture file the design uses. */
  imageSize?: (url: string) => { w: number; h: number } | null;
  settings?: Partial<Record<keyof ExportSettings, unknown>>;
};

export const MAX_PICTURE = 1024;
const MAX_TEXT = 100; // TextSize goes no higher
const num = (v: any, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5 || 0;
const int = (n: number) => Math.round(n) || 0;
const hex = (c: RGBA) => [c.r, c.g, c.b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const see = (alpha: number) => r2(1 - Math.max(0, Math.min(1, alpha)));
const NOTES = new Set(['note', 'prompt', 'context']);
const DRAWN = new Set(['path', 'polygon', 'icon', 'icon_font', 'script']);
const isIcon = (n: RNode) => n.type === 'icon' || n.type === 'icon_font';

/** 53 bits of a hash, for picture ids. */
function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

type Box = { x: number; y: number; w: number; h: number };
/** What a child needs to know about where it goes. */
type Place = {
  mode: 'placed' | 'row' | 'column';
  order: number;
  /** The parent's box on the exported frame, in whole pixels, and exactly. */
  px: Box;
  exact: Box;
  /** Where its children count from: the box's corner, but a group has no box and counts from a point of its own. */
  origin: { x: number; y: number };
  turned: boolean;
  /** In a list whose layers overlap (a negative gap). */
  overlap?: boolean;
};

export function buildPlan(input: PlanInput): Plan {
  const { doc, measure } = input;
  const top = input.layout;
  const p0 = resolvedProps(top.node, doc);
  const settings = exportSettings(p0, input.settings);
  const scaled = settings.resize === 'scale';
  const saved: Record<string, unknown> = doc.robloxImages && typeof doc.robloxImages === 'object' ? doc.robloxImages : {};
  const pictures = new Map<string, Picture>();
  const notes: Note[] = [];
  const counts: Record<string, number> = {};
  let skipped = 0;
  /** The exported frame. */
  let flat: LayoutNode | null = null;

  const props = (n: RNode) => resolvedProps(n, doc);
  /** Without halves of a character (a name cut in the middle of an emoji): Studio cannot read those. */
  const well = (s: string) => s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
  const nameOf = (n: RNode) => well(layerName(n as any));
  const note = (n: RNode, text: string) => {
    if (!notes.some(x => x.key === n.key && x.text === text)) notes.push({ key: n.key, name: nameOf(n), text });
  };
  const make = (id: string, cls: string, name: string, p: Record<string, Value>, children: Rbx[] = []): Rbx => ({ id, class: cls, name, props: p, children });
  /** A length that belongs to a box: pixels, or a fraction of its shorter side. */
  const udim = (px: number, b: { w: number; h: number }): Value => (scaled ? ['udim', r5(px / Math.max(1, Math.min(b.w, b.h))), 0] : ['udim', 0, int(px)]);

  // ---------- geometry ----------

  /** The box a layer draws in, in its own coordinates: a group has no box, so what is in it counts. */
  function extent(ln: LayoutNode): Box {
    if (ln.node.type !== 'group' || (ln.w > 0 && ln.h > 0)) return { x: 0, y: 0, w: ln.w, h: ln.h };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of ln.children) {
      const e = extent(c);
      for (const [x, y] of [[e.x, e.y], [e.x + e.w, e.y], [e.x, e.y + e.h], [e.x + e.w, e.y + e.h]]) {
        const q = matApply(c.local, x, y);
        x0 = Math.min(x0, q.x), y0 = Math.min(y0, q.y), x1 = Math.max(x1, q.x), y1 = Math.max(y1, q.y);
      }
    }
    return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
  }

  /** Position, Size and AnchorPoint of a freely placed box, stuck to the edge it is closest to (or was given). */
  function placed(b: Box, px: Box, at: Place, anchor: Anchor | undefined, grow = 1): Record<string, Value> {
    const axis = (pos: number, size: number, total: number, pos0: number, size0: number, total0: number, want: 0 | 0.5 | 1 | undefined) => {
      const before = pos, after = total - pos - size;
      // From edge to edge (or nearly, with the same space on both sides): it stretches with its parent.
      if (!scaled && grow === 1 && want === undefined && total > 0 && Math.abs(before - after) <= 1 && size >= total * 0.6) return { a: 0.5, ps: 0.5, po: 0, ss: 1, so: size - total };
      const a = want ?? (Math.abs(before - after) <= Math.max(1, total * 0.01) ? 0.5 : before <= after ? 0 : 1);
      if (scaled) return { a, ps: r5((pos0 + a * size0) / Math.max(1e-6, total0)), po: 0, ss: r5(size0 / grow / Math.max(1e-6, total0)), so: 0 };
      return { a, ps: a, po: int(a === 0 ? before : a === 1 ? -after : (before - after) / 2), ss: 0, so: int(size / grow) };
    };
    const [wx, wy]: (0 | 0.5 | 1 | undefined)[] = !anchor ? [undefined, undefined] : [/left/.test(anchor) ? 0 : /right/.test(anchor) ? 1 : 0.5, /top/.test(anchor) ? 0 : /bottom/.test(anchor) ? 1 : 0.5];
    const X = axis(px.x - at.px.x, px.w, at.px.w, b.x - at.exact.x, b.w, at.exact.w, wx);
    const Y = axis(px.y - at.px.y, px.h, at.px.h, b.y - at.exact.y, b.h, at.exact.h, wy);
    const out: Record<string, Value> = { Position: ['udim2', X.ps, X.po, Y.ps, Y.po], Size: ['udim2', X.ss, X.so, Y.ss, Y.so] };
    if (X.a || Y.a) out.AnchorPoint = ['vector2', X.a, Y.a];
    return out;
  }

  const whole = (b: Box): Box => {
    const x = Math.round(b.x), y = Math.round(b.y);
    return { x, y, w: Math.round(b.x + b.w) - x, h: Math.round(b.y + b.h) - y };
  };

  // ---------- looks ----------

  function gradient(id: string, g: Gradient): Rbx {
    const p: Record<string, Value> = { Color: ['colors', ...g.stops.map(s => [r5(s.t), hex(s.c)] as [number, string])] };
    if (g.stops.some(s => s.c.a < 0.995)) p.Transparency = ['numbers', ...g.stops.map(s => [r5(s.t), see(s.c.a)] as [number, number])];
    if (g.type !== 'Linear') p.Type = g.type;
    if (g.rotation) p.Rotation = g.rotation;
    if (g.offset[0] || g.offset[1]) p.Offset = ['vector2', r5(g.offset[0]), r5(g.offset[1])];
    if (g.scale !== 1) p.Scale = r5(g.scale);
    return make(id, 'UIGradient', 'UIGradient', p);
  }

  /** Corner, outline, shadows of a box layer; one-sided outlines come back as `lines` (they are frames of their own). */
  function modifiers(n: RNode, p: any, b: Box, opacity: number): { mods: Rbx[]; lines: Rbx[] } {
    const mods: Rbx[] = [], lines: Rbx[] = [];
    const side = Math.min(b.w, b.h);
    const list = Array.isArray(p.cornerRadius) ? [0, 1, 2, 3].map(i => num(p.cornerRadius[i])) : [0, 0, 0, 0].fill(num(p.cornerRadius));
    const radii = n.type === 'ellipse' ? [side / 2, side / 2, side / 2, side / 2] : list.map(v => Math.max(0, Math.min(v, side / 2)));
    // As round as it can be: say so, and it stays a pill (or a circle) at any size.
    const corner = (v: number): Value => (side > 0 && v >= side / 2 - 0.01 ? ['udim', 0.5, 0] : udim(v, b));
    if (radii.some(v => v > 0)) {
      if (radii.every(v => v === radii[0])) mods.push(make(`${n.key}#corner`, 'UICorner', 'UICorner', { CornerRadius: corner(radii[0]) }));
      else {
        mods.push(make(`${n.key}#corner`, 'UICorner', 'UICorner', { TopLeftRadius: corner(radii[0]), TopRightRadius: corner(radii[1]), BottomRightRadius: corner(radii[2]), BottomLeftRadius: corner(radii[3]) }));
        note(n, 'has a different radius per corner, which Roblox still calls a beta ("New UI Capabilities"): check it in the live game');
      }
    }
    const st = normalizeStroke(p, n.type === 'ellipse' || n.type === 'path' ? 'center' : 'inner');
    if (st) {
      const look = flatten(st.fills.filter(f => !isTexture(f)), b.w, b.h);
      if (look && st.fills.some(isTexture)) note(n, 'has a texture on its outline, which Roblox cannot draw: the outline is plain');
      if (!look) note(n, 'has an outline Roblox cannot draw (several gradients or a picture): it is left out');
      else if (typeof st.width === 'number') {
        const s: Record<string, Value> = {
          Color: ['color', look.gradient ? 'ffffff' : hex(look.color)],
          Thickness: scaled ? r5(st.width / Math.max(1, side)) : r2(st.width),
          Transparency: see((look.gradient ? 1 : look.color.a) * opacity),
          ApplyStrokeMode: 'Border',
          BorderStrokePosition: st.align === 'inner' ? 'Inner' : st.align === 'outer' ? 'Outer' : 'Center',
        };
        if (scaled) s.StrokeSizingMode = 'ScaledSize';
        if (!radii.some(v => v > 0)) s.LineJoinMode = 'Miter';
        mods.push(make(`${n.key}#stroke`, 'UIStroke', 'UIStroke', s, look.gradient ? [gradient(`${n.key}#stroke-gradient`, look.gradient)] : []));
        if (st.dash) note(n, 'has a dashed outline; Roblox only has solid ones, so as a Frame its outline is solid (set it to Automatic for a picture of it)');
      } else {
        const w = st.width;
        const line = (sideName: string, t: number, anchor: [number, number], horizontal: boolean) => {
          if (!(t > 0)) return;
          const size: Value = horizontal ? ['udim2', 1, 0, scaled ? r5(t / b.h) : 0, scaled ? 0 : Math.max(1, int(t))] : ['udim2', scaled ? r5(t / b.w) : 0, scaled ? 0 : Math.max(1, int(t)), 1, 0];
          const lp: Record<string, Value> = { Size: size, Position: ['udim2', anchor[0], 0, anchor[1], 0], BackgroundColor3: ['color', hex(look.color)], BackgroundTransparency: see(look.color.a * opacity), BorderSizePixel: 0 };
          if (anchor[0] || anchor[1]) lp.AnchorPoint = ['vector2', ...anchor];
          lines.push(make(`${n.key}#line-${sideName.toLowerCase()}`, 'Frame', `${sideName}Line`, lp));
        };
        line('Top', w.top, [0, 0], true);
        line('Bottom', w.bottom, [0, 1], true);
        line('Left', w.left, [0, 0], false);
        line('Right', w.right, [1, 0], false);
      }
    }
    mods.push(...shadows(n, p, b, opacity, false));
    return { mods, lines };
  }

  /** The outline of a text: Roblox draws it around the letters, never on them. */
  function textOutline(n: RNode, p: any, b: Box, opacity: number, size: number, grow: number): Rbx | null {
    const st = normalizeStroke(p, 'outer');
    if (!st) return null;
    if (st.align === 'inner') {
      note(n, 'has an outline inside its letters; Roblox only draws them around letters, so it is left out');
      return null;
    }
    const look = flatten(st.fills, b.w, b.h);
    if (!look) {
      note(n, 'has an outline Roblox cannot draw (several gradients or a picture): it is left out');
      return null;
    }
    if (st.align === 'center') note(n, "has an outline on the edge of its letters; Roblox draws the half around them, so the letters look a little heavier");
    if (st.dash) note(n, 'has a dashed outline; Roblox only has solid ones on text');
    const width = (typeof st.width === 'number' ? st.width : Math.max(st.width.top, st.width.right, st.width.bottom, st.width.left)) / (st.align === 'center' ? 2 : 1);
    const s: Record<string, Value> = {
      Color: ['color', look.gradient ? 'ffffff' : hex(look.color)],
      // As a fraction it is one of the text's size.
      Thickness: scaled ? r5(width / size) : r2(width / grow),
      Transparency: see((look.gradient ? 1 : look.color.a) * opacity),
      ApplyStrokeMode: 'Contextual',
    };
    if (scaled) s.StrokeSizingMode = 'ScaledSize';
    if (st.join === 'miter' || st.join === 'bevel') s.LineJoinMode = st.join === 'miter' ? 'Miter' : 'Bevel';
    return make(`${n.key}#stroke`, 'UIStroke', 'UIStroke', s, look.gradient ? [gradient(`${n.key}#stroke-gradient`, look.gradient)] : []);
  }

  function shadows(n: RNode, p: any, b: Box, opacity: number, text: boolean): Rbx[] {
    const all = effectList(p.effect).filter(e => e.type === 'shadow');
    const out: Rbx[] = [];
    all.forEach((e, i) => {
      const c = parseColor(e.color ?? '#00000040');
      const inner = e.shadowType === 'inner';
      if (!c || (text && inner)) return;
      const s: Record<string, Value> = { Color: ['color', hex(c)], Transparency: see(c.a * opacity), BlurRadius: udim(num(e.blur), b), Offset: ['udim2', 0, int(num(e.offset?.x)), 0, int(num(e.offset?.y))] };
      if (scaled) s.Offset = ['udim2', r5(num(e.offset?.x) / Math.max(1, b.w)), 0, r5(num(e.offset?.y) / Math.max(1, b.h)), 0];
      if (text) s.Mode = 'Text';
      else {
        if (num(e.spread)) s.Spread = scaled ? ['udim2', r5(num(e.spread) / Math.max(1, b.w)), 0, r5(num(e.spread) / Math.max(1, b.h)), 0] : ['udim2', 0, int(num(e.spread)), 0, int(num(e.spread))];
        if (inner) s.Inset = true;
        else s.ShowBehindParent = false;
      }
      // The first in the list is on top.
      if (all.length > 1) s.ZIndex = all.length - i;
      out.push(make(`${n.key}#shadow${i ? i + 1 : ''}`, 'UIShadow', 'UIShadow', s));
    });
    return out;
  }

  // ---------- pictures ----------

  /** How far a layer paints outside its box: shadows, blurs, outlines, and what sticks out of it. */
  function bleed(ln: LayoutNode): number {
    let most = 0;
    const visit = (c: LayoutNode, dx: number, dy: number) => {
      const p = props(c.node);
      const e = extent(c);
      let own = 0;
      const st = normalizeStroke(p, c.node.type === 'text' ? 'outer' : c.node.type === 'path' || c.node.type === 'line' || c.node.type === 'ellipse' ? 'center' : 'inner');
      if (st && st.align !== 'inner') own = (typeof st.width === 'number' ? st.width : Math.max(st.width.top, st.width.right, st.width.bottom, st.width.left)) * (st.align === 'outer' ? 1 : 0.5);
      for (const f of effectList(p.effect)) {
        if (f.type === 'shadow' && f.shadowType !== 'inner') own = Math.max(own, num(f.blur) + Math.max(0, num(f.spread)) + Math.max(Math.abs(num(f.offset?.x)), Math.abs(num(f.offset?.y))));
        if (f.type === 'blur') own = Math.max(own, num(f.radius) * 1.5);
      }
      // A shape recipe's tail or tab, and the shadow and outline around that.
      const over = layerOutline(c.node.type, p, c.w, c.h)?.over;
      if (over) own += Math.max(over.top, over.right, over.bottom, over.left);
      const box = extent(ln);
      const past = Math.max(box.x - (dx + e.x), box.y - (dy + e.y), dx + e.x + e.w - box.x - box.w, dy + e.y + e.h - box.y - box.h, 0);
      if (e.w > 0 || e.h > 0) most = Math.max(most, own + (c === ln ? 0 : past));
      if (p.clip !== true) for (const k of c.children) visit(k, dx + k.x, dy + k.y);
    };
    visit(ln, 0, 0);
    return Math.min(200, Math.ceil(most));
  }

  const IGNORED = new Set(['id', 'name', 'x', 'y', 'rotation', 'opacity', 'roblox', 'link', 'reusable', 'states', 'state', 'ref', 'children', 'descendants', 'layoutPosition', 'context', 'metadata', 'enabled', 'slot', 'aiPen']);
  const signature = (n: RNode, root = true): unknown => [n.type, Object.entries(props(n)).filter(([k]) => !IGNORED.has(k) || (!root && ['x', 'y', 'rotation', 'opacity', 'enabled'].includes(k))).sort(([a], [b]) => (a < b ? -1 : 1)), n.children.map(c => signature(c, false))];

  function addPicture(n: RNode, kind: 'layer' | 'icon' | 'fills' | 'file' | 'texture', sign: unknown, w: number, h: number, pad: number, why: string, node: RNode, scale = settings.pictures, title = nameOf(n)): Picture {
    // An icon is the same picture at every size, as long as its shape is the same.
    const id = hash(JSON.stringify([kind, sign, ...(kind === 'icon' ? [r2(w / Math.max(1, h))] : [r2(w), r2(h), pad])]));
    const W = w + pad * 2, H = h + pad * 2;
    // Small art gets at least 96 pixels: it is shown larger on big screens.
    const k = Math.min(MAX_PICTURE / Math.max(W, H, 1), Math.max(scale, kind === 'file' || kind === 'texture' ? 0 : 96 / Math.max(W, H, 1)));
    const made = { w: W, h: H, px: { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)) }, node };
    const known = pictures.get(id);
    if (known) {
      if (!known.keys.includes(n.key)) known.keys.push(n.key);
      if (W > known.w) Object.assign(known, made);
      return known;
    }
    const pic: Picture = { id, name: title, keys: [n.key], why, asset: assetId(saved[id]) ?? undefined, ...made };
    pictures.set(id, pic);
    return pic;
  }

  const imageProps = (pic: Picture | null, own: string | undefined, opacity: number): Record<string, Value> => {
    const p: Record<string, Value> = { BackgroundTransparency: 1, BorderSizePixel: 0, Image: own ?? pic?.asset ?? '' };
    if (opacity < 0.995) p.ImageTransparency = see(opacity);
    return p;
  };

  /**
   * A texture as a picture that is repeated (or, for shading, stretched): the colour under it stays a colour in Roblox,
   * one small upload does for layers of every size, and how strong it is can still be changed there. One with a single
   * colour is uploaded white and tinted, so every colour of it is the same upload.
   */
  function texture(n: RNode, f: any, b: Box, below: any[], opacity: number): { props: Record<string, Value>; pic: Picture } | null {
    const t = textureOf(f), info = t && textureInfo(t.kind);
    if (!t || !info) return null;
    const one = !info.uses.includes('shade') && !info.pack?.colored, ink = one ? parseColor(t.kind === 'vignette' ? t.shade : t.color) : null;
    const made = textureFill(f, b.w, b.h, below, ink ? '#ffffff' : undefined);
    if (!made) return null;
    const { picture: p } = made;
    // How Roblox places a library texture that does not repeat both ways; a place it has no word for is drawn as a picture.
    let mode = p.tile ? 'Tile' : 'Stretch', drawn: any = null;
    if (p.repeat) {
      const plain = t.scale === 1 && t.center.x === 0.5 && t.center.y === 0.5;
      if (p.repeat !== 'none') mode = 'Tile';
      else mode = ({ cover: 'Crop', contain: 'Fit' } as Record<string, string>)[t.fit] ?? 'Stretch';
      if (!plain) (mode = 'Stretch'), (drawn = { ...f, ...(ink ? { color: '#ffffff' } : {}), amount: 1, opacity: 1, blendMode: undefined, enabled: undefined });
    }
    const url = drawn ? '' : textureUrl(made.key, p);
    const node: RNode = drawn ? { key: `roblox:${n.key}`, type: 'rectangle', props: { id: 'roblox', type: 'rectangle', x: 0, y: 0, width: b.w, height: b.h, fill: drawn } as any, src: n.src, theme: n.theme, children: [], isComponent: false, inInstance: false } : { key: `roblox:${n.key}`, type: 'rectangle', props: { id: 'roblox', type: 'rectangle', x: 0, y: 0, width: p.w, height: p.h, fill: { type: 'image', url, mode: 'stretch' } } as any, src: n.src, theme: n.theme, children: [], isComponent: false, inInstance: false };
    const pic = drawn ? addPicture(n, 'texture', drawn, b.w, b.h, 0, 'a texture', node, settings.pictures, `${info.label} texture`) : addPicture(n, 'texture', made.key, p.w, p.h, 0, 'a texture', node, 1, `${info.label} texture`);
    if (!drawn) pic.png = url;
    const out: Record<string, Value> = { Image: pic.asset ?? '', ImageTransparency: see(made.alpha * opacity * (ink ? ink.a : 1)), ScaleType: mode };
    if (ink && hex(ink) !== 'ffffff') out.ImageColor3 = ['color', hex(ink)];
    if (mode === 'Tile') {
      // Repeated one way, it is exactly as large as the layer the other way.
      const across: [number, number] = p.repeat === 'y' ? [1, 0] : scaled ? [r5(p.size.w / Math.max(1, b.w)), 0] : [0, r2(p.size.w)];
      const down: [number, number] = p.repeat === 'x' ? [1, 0] : scaled ? [r5(p.size.h / Math.max(1, b.h)), 0] : [0, r2(p.size.h)];
      out.TileSize = ['udim2', ...across, ...down];
    }
    return { props: out, pic };
  }

  /** A layer (with everything in it) as one ImageLabel. */
  function asPicture(ln: LayoutNode, e: Box, set: ReturnType<typeof layerSettings>, why: string): { props: Record<string, Value>; pad: number; pic: Picture | null } {
    const n = ln.node, p = props(n);
    const opacity = num(p.opacity, 1);
    if (set.image) return { props: { ...imageProps(null, set.image, opacity), ScaleType: 'Fit' }, pad: 0, pic: null };
    const fills = fillList(p.fill).filter(isEnabled);
    // One white icon serves every colour it is used in.
    const tint = isIcon(n) && !effectList(p.effect).length ? parseColor(typeof fills[0] === 'string' ? fills[0] : fills[0]?.type === 'color' ? fills[0].color : fills.length ? null : '#000000') : null;
    const one = tint && fills.length <= 1;
    const pad = bleed(ln);
    const self = screenAt(n, null, 'roblox');
    const child: RNode = { ...self, props: { ...self.props, id: 'art', x: pad - e.x, y: pad - e.y, rotation: undefined, opacity: undefined, enabled: undefined, layoutPosition: undefined, ...(n.type === 'group' ? {} : { width: ln.w, height: ln.h }), ...(one ? { fill: '#ffffff' } : {}) } };
    const frame: RNode = { key: `roblox:${n.key}`, type: 'frame', props: { id: 'roblox', type: 'frame', x: 0, y: 0, width: e.w + pad * 2, height: e.h + pad * 2, layout: 'none' } as any, src: n.src, theme: n.theme, children: [child], isComponent: false, inInstance: false };
    const sign = one ? [n.type, p.library ?? p.iconFontFamily, p.icon ?? p.iconFontName, p.weight, p.flipX === true, p.flipY === true] : signature(n);
    const pic = addPicture(n, one ? 'icon' : 'layer', sign, e.w, e.h, pad, why, frame);
    const out = imageProps(pic, undefined, opacity * (one ? tint!.a : 1));
    if (one) out.ImageColor3 = ['color', hex(tint!)];
    return { props: out, pad, pic };
  }

  /** A path that is only a rectangle as large as its layer (imported drawings are full of them). */
  function isRect(ln: LayoutNode): boolean {
    const p = props(ln.node);
    const m = ln.node.type === 'path' && !p.viewBox && typeof p.geometry === 'string' && p.geometry.trim().match(/^M\s*0[\s,]+0\s*H\s*([\d.]+)\s*V\s*([\d.]+)\s*H\s*0\s*Z?$/);
    return !!m && Math.abs(+m[1] - ln.w) < 1 && Math.abs(+m[2] - ln.h) < 1;
  }
  /** Shapes in a layer that Roblox has no object for. */
  const shapesIn = (n: RNode): number => n.children.reduce((a, c) => a + (props(c).enabled === false ? 0 : (c.type === 'path' || c.type === 'polygon' || (c.type === 'ellipse' && props(c).width !== props(c).height) ? 1 : 0) + shapesIn(c)), 0);

  /** Why a layer has to be a picture, or null. */
  function pictureReason(ln: LayoutNode, kind: Kind | undefined): string | null {
    const n = ln.node, p = props(n);
    if (kind === 'picture') return 'you asked for it';
    if (kind && kind !== 'button') return null;
    if (isIcon(n)) return 'an icon';
    if (DRAWN.has(n.type) && !isRect(ln)) return 'a drawing';
    if (n.type === 'text' && !flatten(fillList(p.fill ?? '#000000').filter(isEnabled), ln.w, ln.h)) return 'text filled with a picture';
    if (n.type === 'line') return ln.w > 0.5 && ln.h > 0.5 ? 'a slanted line' : normalizeStroke(p, 'center')?.dash ? 'a dashed line' : null;
    if (n.type === 'ellipse' && normalizeStroke(p, 'center')?.dash) return 'a dashed outline';
    if (n.type === 'ellipse' && (Math.abs(ln.w - ln.h) > 0.5 || num(p.innerRadius) > 0 || (p.sweepAngle !== undefined && Math.abs(num(p.sweepAngle, 360)) < 360))) return 'not a plain circle';
    if (effectList(p.effect).some(e => e.type === 'blur' && num(e.radius) > 0)) return 'it is blurred';
    if (effectList(p.effect).some(e => e.type === 'shader')) return 'it has a shader';
    const flow = n.type === 'frame' && p.layout !== 'none';
    if (!flow && ln.children.some(c => props(c.node).mask === true)) return 'it has a mask';
    if ((p.flipX === true || p.flipY === true) && (ln.children.length || n.type === 'text' || Array.isArray(p.cornerRadius) || recipeOf(n.type, p) || fillList(p.fill).some(f => isEnabled(f) && typeof f === 'object' && f?.type !== 'color'))) return 'it is mirrored';
    // Several drawn shapes that make one picture (a logo, an illustration): one upload instead of many. With one shape in
    // it, the box stays a box. Never the exported frame itself.
    if (ln !== flat && (n.type === 'group' || (n.type === 'frame' && !flow)) && isDrawing(n as any) && shapesIn(n) > 1) return 'a drawing made of shapes';
    return null;
  }

  const LOOK = ['fill', 'stroke', 'strokes', 'strokeWidth', 'strokeAlignment', 'strokeDash', 'effect', 'shape', 'cornerRadius'];
  const ENDS = ['strokeLinecap', 'strokeLinejoin'];

  /** Whether a box's background and outline are one picture: it has a shape, or a dashed outline and is not set to be a Frame. */
  const drawnBox = (n: RNode, p: any, w: number, h: number): boolean =>
    !!layerOutline(n.type, p, w, h) || ((n.type === 'frame' || n.type === 'rectangle') && layerSettings(p).as !== 'frame' && !!normalizeStroke(p, 'inner')?.dash);

  /**
   * A box with a shape recipe (a notch, cut corners, a tail) or a dashed outline: Roblox only has round corners and solid
   * lines, so its fill, outline and shadows are one picture behind what is in it. With shaped corners and nothing on its edges that picture is a small
   * one, shown as a 9-slice: the corners stay as they are and one upload serves every size.
   */
  function shapedBackground(ln: LayoutNode, b: Box, opacity: number): { props: Record<string, Value>; mods: Rbx[]; image: boolean; pic: Picture | null } {
    const n = ln.node, p = props(n);
    const pad = bleed({ ...ln, children: [] });
    const s = shapeOf(p.shape as string);
    const fx = effectList(p.effect);
    const own: Record<string, any> = {};
    for (const k of [...LOOK, ...ENDS]) if (n.props[k] !== undefined) own[k] = n.props[k];
    let w = b.w, h = b.h, slice = 0;
    const st = normalizeStroke(p, 'inner');
    const plain = (fills: any[]) => {
      const look = flatten(fills, b.w, b.h);
      return !!look && !look.gradient;
    };
    // Stretched dashes would not be the same dashes.
    if (!scaled && !st?.dash && onlyCorners(s) && plain(fillList(p.fill).filter(isEnabled)) && (!st || plain(st.fills))) {
      const radius = Array.isArray(p.cornerRadius) ? Math.max(...p.cornerRadius.map((v: any) => num(v))) : num(p.cornerRadius);
      const corner = Math.max(0, ...(s.corners ?? []).map(c => Math.max(c.a ?? radius, c.b ?? radius) * (c.style === 'squircle' ? 1.3 : 1)), s.corners ? 0 : radius);
      const line = st ? (typeof st.width === 'number' ? st.width : Math.max(st.width.top, st.width.right, st.width.bottom, st.width.left)) : 0;
      const inside = Math.max(line, ...fx.filter(f => f.type === 'shadow').map(f => num(f.blur) + Math.abs(num(f.spread)) + Math.max(Math.abs(num(f.offset?.x)), Math.abs(num(f.offset?.y)))));
      const keep = Math.ceil(corner + inside + 1);
      if (keep * 2 + 4 <= Math.min(b.w, b.h)) {
        slice = pad + keep;
        w = Math.min(w, keep * 2 + 8);
        h = Math.min(h, keep * 2 + 8);
      }
    }
    const child: RNode = { ...n, key: `roblox:${n.key}:art`, type: 'rectangle', props: { ...own, id: 'art', type: 'rectangle', x: pad, y: pad, width: w, height: h } as any, children: [], isComponent: false, inInstance: false };
    const frame: RNode = { key: `roblox:${n.key}`, type: 'frame', props: { id: 'roblox', type: 'frame', x: 0, y: 0, width: w + pad * 2, height: h + pad * 2, layout: 'none' } as any, src: n.src, theme: n.theme, children: [child], isComponent: false, inInstance: false };
    const pic = addPicture(n, 'layer', ['shape', LOOK.map(k => p[k] ?? null), ...ENDS.filter(k => p[k]).map(k => p[k])], w, h, pad, slice ? 'shaped corners' : recipeOf(n.type, p) ? 'a shape' : 'a dashed outline', frame, settings.pictures, `${nameOf(n)} shape`);
    const look: Record<string, Value> = imageProps(pic, undefined, opacity);
    if (slice) {
      const k = pic.px.w / pic.w, W = w + pad * 2, H = h + pad * 2;
      Object.assign(look, { ScaleType: 'Slice', SliceCenter: ['rect', int(slice * k), int(slice * k), int((W - slice) * k), int((H - slice) * k)] });
      if (Math.abs(k - 1) > 0.001) look.SliceScale = r5(1 / k);
    } else look.ScaleType = 'Stretch';
    if (fx.some(f => f.type === 'shader') || fillList(p.fill).some(f => f?.type === 'shader')) note(n, 'has a shader; its picture stands still');
    const round = Array.isArray(p.cornerRadius) ? p.cornerRadius.some((v: any) => num(v) > 0) : num(p.cornerRadius) > 0;
    if (p.clip === true && ln.children.length && (recipeOf(n.type, p) || round)) note(n, recipeOf(n.type, p) ? 'cuts off what is in it along its shape; Roblox can only do that along the box' : 'has a dashed outline, so its background is a picture: what is in it is cut off along the box, not along round corners');
    if (!pad) return { props: look, mods: [], image: true, pic };
    const W = b.w + pad * 2, H = b.h + pad * 2;
    const art = make(`${n.key}#art`, 'ImageLabel', 'Shape', { ...look, AnchorPoint: ['vector2', 0.5, 0.5], Position: ['udim2', 0.5, 0, 0.5, 0], Size: scaled ? ['udim2', r5(W / b.w), 0, r5(H / b.h), 0] : ['udim2', 1, int(pad * 2), 1, int(pad * 2)], ZIndex: 0 });
    art.picture = pic.id;
    return { props: { BackgroundTransparency: 1, BorderSizePixel: 0 }, mods: [art], image: false, pic: null };
  }

  /** The background of a box: properties and a gradient, or the picture that stands in for them. */
  function background(ln: LayoutNode, b: Box, set: ReturnType<typeof layerSettings>, opacity: number): { props: Record<string, Value>; mods: Rbx[]; image: boolean; pic: Picture | null } {
    const n = ln.node, p = props(n);
    const fills = n.type === 'group' ? [] : fillList(p.fill).filter(isEnabled);
    const paint = (look: Look): { props: Record<string, Value>; mods: Rbx[] } => {
      const a = look.gradient ? 1 : look.color.a;
      if (a * opacity <= 0.004) return { props: { BackgroundTransparency: 1, BorderSizePixel: 0 }, mods: [] };
      return { props: { BackgroundColor3: ['color', look.gradient ? 'ffffff' : hex(look.color)], BackgroundTransparency: see(a * opacity), BorderSizePixel: 0 }, mods: look.gradient ? [gradient(`${n.key}#gradient`, look.gradient)] : [] };
    };
    if (!set.image && drawnBox(n, p, ln.w, ln.h)) return shapedBackground(ln, b, opacity);
    if (set.image) return { ...{ props: { ...imageProps(null, set.image, opacity), ScaleType: 'Stretch' } as Record<string, Value>, mods: [] }, image: true, pic: null };
    const look = flatten(fills, b.w, b.h);
    if (look) return { ...paint(look), image: false, pic: null };
    // Textures on top of a colour or a gradient: on the box itself when it is one texture over a colour, else a picture each.
    const first = fills.findIndex(isTexture);
    const textures = first >= 0 && fills.slice(first).every(f => isTexture(f) && !(f.blendMode && f.blendMode !== 'normal')) ? fills.slice(first) : [];
    const ground = textures.length ? flatten(fills.slice(0, first), b.w, b.h) : null;
    if (ground) {
      const bg = paint(ground);
      const made = textures.map((f, i) => texture(n, f, b, fills.slice(0, first + i), opacity)).filter(t => t !== null);
      if (made.length === 1 && !ground.gradient) return { props: { ...bg.props, ...made[0].props }, mods: [], image: true, pic: made[0].pic };
      const corner = modifiers(n, p, b, opacity).mods.find(m => m.class === 'UICorner');
      made.forEach((t, i) => {
        const id = `${n.key}#texture${i ? i + 1 : ''}`;
        const layer = make(id, 'ImageLabel', 'Texture', { BackgroundTransparency: 1, BorderSizePixel: 0, ...t.props, Size: ['udim2', 1, 0, 1, 0], ZIndex: 0 }, corner ? [{ ...corner, id: `${id}-corner` }] : []);
        layer.picture = t.pic.id;
        bg.mods.push(layer);
      });
      return { ...bg, image: false, pic: null };
    }
    const last = fills[fills.length - 1];
    const under = flatten(fills.slice(0, -1), b.w, b.h);
    // One picture file, shown as it is: the file itself is the upload, whatever size the layer has.
    if (last?.type === 'image' && last.url && under && !under.gradient && !(last.blendMode && last.blendMode !== 'normal')) {
      const cut = sliceOf(last);
      const size = input.imageSize?.(String(last.url)) ?? null;
      const mode = cut ? 'Slice' : ({ stretch: 'Stretch', contain: 'Fit', fit: 'Fit', cover: 'Crop', fill: 'Crop' } as Record<string, string>)[last.mode ?? 'cover'];
      if (size?.w && size.h && mode && (cut || !last.transform)) {
        const k = Math.min(1, MAX_PICTURE / Math.max(size.w, size.h));
        const node: RNode = { key: `roblox:${n.key}`, type: 'rectangle', props: { id: 'roblox', type: 'rectangle', x: 0, y: 0, width: size.w, height: size.h, fill: { type: 'image', url: last.url, mode: 'stretch' } } as any, src: n.src, theme: n.theme, children: [], isComponent: false, inInstance: false };
        const file = String(last.url).startsWith('data:') ? nameOf(n) : String(last.url).split(/[\\/]/).pop()!.replace(/\.\w+$/, '');
        const pic = addPicture(n, 'file', last.url, size.w, size.h, 0, 'a picture', node, k, file || nameOf(n));
        const bg = paint(under);
        const out: Record<string, Value> = { ...bg.props, ...imageProps(pic, undefined, opacity * num(last.opacity, 1)), ...(under.color.a > 0 ? bg.props : {}), ScaleType: mode };
        if (cut) {
          out.SliceCenter = ['rect', int(cut.left * k), int(cut.top * k), int((size.w - cut.right) * k), int((size.h - cut.bottom) * k)];
          const s = cut.scale / k;
          if (Math.abs(s - 1) > 0.001) out.SliceScale = r5(s);
          if (scaled) note(n, '9-slice corners keep their pixel size in Roblox, also when everything else is a fraction of the screen');
        }
        return { props: out, mods: [], image: true, pic };
      }
      if (!size && !last.transform) note(n, 'uses a picture that has not loaded, so it is drawn as it looks now');
    }
    const node: RNode = { key: `roblox:${n.key}`, type: 'rectangle', props: { id: 'roblox', type: 'rectangle', x: 0, y: 0, width: b.w, height: b.h, fill: n.props.fill } as any, src: n.src, theme: n.theme, children: [], isComponent: false, inInstance: false };
    const pic = addPicture(n, 'fills', p.fill, b.w, b.h, 0, fills.some(f => f?.type === 'image') ? 'a cropped or tinted picture' : 'a fill Roblox does not have', node, settings.pictures, `${nameOf(n)} background`);
    if (fills.some(f => f?.type === 'shader')) note(n, 'has a shader; its picture stands still');
    return { props: { ...imageProps(pic, undefined, opacity), ScaleType: 'Stretch' }, mods: [], image: true, pic };
  }

  // ---------- text ----------

  function text(ln: LayoutNode, kind: Kind | undefined, opacity: number, at: Place): { class: string; props: Record<string, Value>; children: Rbx[]; grow: number; auto: 'X' | 'Y' | null; line: number; lines: number } {
    const n = ln.node, p = props(n);
    const fontSize = num(p.fontSize, 14);
    const design = typeof p.fontFamily === 'string' && p.fontFamily ? p.fontFamily : 'Inter';
    const f = robloxFont(design);
    const line = f.line ?? (() => {
      const h = measure({ ...n, key: 'roblox:line', props: { type: 'text', id: 'line', content: 'Hg', fontFamily: p.fontFamily, fontWeight: p.fontWeight, fontSize: 1000, textGrowth: 'auto' } }, null).h / 1000;
      return h > 0.5 && h < 3 ? h : 1.2;
    })();
    if (f.substitute) note(n, `uses the font ${design}, which Roblox does not have: Builder Sans is used`);
    // TextSize is a whole number.
    const grow = fontSize * line > MAX_TEXT ? (fontSize * line) / MAX_TEXT : 1;
    const size = Math.max(1, Math.round((fontSize * line) / grow)) * grow;
    const css = typeof p.lineHeight === 'number' && p.lineHeight > 0 ? p.lineHeight * fontSize : fontSize * line;
    const lines = Math.max(1, Math.round(ln.h / css));
    const wraps = (p.textGrowth ?? 'auto') !== 'auto';
    const weight = robloxWeight(p.fontWeight);
    const content = String(p.content ?? '');
    const out: Record<string, Value> = {
      BackgroundTransparency: 1,
      BorderSizePixel: 0,
      Text: content,
      FontFace: ['font', f.family, weight.name, p.fontStyle === 'italic'],
      TextSize: Math.round(size / grow),
    };
    const kids: Rbx[] = [];
    const fills = fillList(p.fill ?? '#000000').filter(isEnabled);
    const look = flatten(fills, ln.w, ln.h) ?? { color: parseColor('#ffffff')! };
    out.TextColor3 = ['color', look.gradient ? 'ffffff' : hex(look.color)];
    if ((look.gradient ? 1 : look.color.a) * opacity < 0.995) out.TextTransparency = see((look.gradient ? 1 : look.color.a) * opacity);
    if (look.gradient) kids.push(gradient(`${n.key}#gradient`, look.gradient));
    const fixed = p.textGrowth === 'fixed-width-height';
    const across = p.textAlign === 'center' ? 'Center' : p.textAlign === 'right' || p.textAlign === 'end' ? 'Right' : 'Left';
    out.TextXAlignment = across;
    // A box as tall as its text: in the middle, so a line that is a little taller in Roblox does not push it down.
    out.TextYAlignment = fixed ? (p.textAlignVertical === 'middle' ? 'Center' : p.textAlignVertical === 'bottom' ? 'Bottom' : 'Top') : 'Center';
    if (wraps) out.TextWrapped = true;
    if (lines > 1 || /\n/.test(content)) {
      const lh = css / size;
      if (Math.abs(lh - 1) > 0.02) out.LineHeight = r2(Math.max(0.5, Math.min(3, lh)));
    }
    if (p.underline === true || p.strikethrough === true) {
      let rich = content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
      if (p.underline === true) rich = `<u>${rich}</u>`;
      if (p.strikethrough === true) rich = `<s>${rich}</s>`;
      Object.assign(out, { RichText: true, Text: rich });
    }
    if (Math.abs(num(p.letterSpacing)) > 0.05) note(n, 'has letter spacing, which Roblox text does not have');
    if (grow > 1) note(n, `is larger than Roblox text can be (${MAX_TEXT}): a UIScale of ${r2(grow)} makes up for it`);
    if (scaled) {
      out.TextScaled = true;
      kids.push(make(`${n.key}#textsize`, 'UITextSizeConstraint', 'UITextSizeConstraint', { MinTextSize: 6, MaxTextSize: MAX_TEXT }));
      if (lines > 1) note(n, 'is text over several lines: as a fraction of the screen Roblox picks its size, so compare it');
    } else if (grow > 1) kids.push(make(`${n.key}#scale`, 'UIScale', 'UIScale', { Scale: r5(grow) }));
    const outline = textOutline(n, p, { x: 0, y: 0, w: ln.w, h: ln.h }, opacity, size, grow);
    if (outline) kids.push(outline);
    kids.push(...shadows(n, p, { x: 0, y: 0, w: ln.w, h: ln.h }, opacity, true));
    let cls = kind === 'button' ? 'TextButton' : 'TextLabel';
    if (kind === 'textbox') {
      cls = 'TextBox';
      Object.assign(out, { PlaceholderText: content, PlaceholderColor3: out.TextColor3, Text: '', ClearTextOnFocus: false, RichText: false });
    }
    const auto = at.mode === 'placed' || scaled || fixed || kind === 'textbox' ? null : wraps ? 'Y' : 'X';
    return { class: cls, props: out, children: kids, grow: scaled ? 1 : grow, auto, line: size, lines };
  }

  // ---------- layers ----------

  const isFill = (c: LayoutNode, axis: 'width' | 'height') => {
    const p = props(c.node);
    if (c.node.type === 'text' && (p.textGrowth ?? 'auto') === 'auto') return false;
    if (c.node.type === 'text' && axis === 'height' && p.textGrowth !== 'fixed-width-height') return false;
    return c.node.type !== 'group' && parseSizing(p[axis]).mode === 'fill';
  };

  function emit(ln: LayoutNode, at: Place, stick?: Anchor): Rbx | null {
    const n = ln.node, p = props(n);
    const set = layerSettings(p);
    if (NOTES.has(n.type) || n.type === 'missing_ref') {
      if (n.type === 'missing_ref') note(n, 'stands for a component that no longer exists: it is left out');
      skipped++;
      return null;
    }
    if (set.as === 'skip') {
      skipped++;
      return null;
    }
    const e = extent(ln);
    if (n.type === 'browser') note(n, 'is a web page: Roblox cannot show one, so it is a picture');
    const kind: Kind | undefined = set.as ?? (looksPressable(n) ? 'button' : undefined);
    const why = n.type === 'browser' ? 'a web page' : pictureReason(ln, set.as);
    const opacity = num(p.opacity, 1);
    const rot = num(p.rotation);
    const name = well(set.name ?? displayName(p).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100)) || n.type;

    // Where it is on the exported frame. Roblox turns a box about its middle, a design about its corner.
    const mid = matApply(ln.local, e.x + e.w / 2, e.y + e.h / 2);
    let exact: Box = { x: at.origin.x + mid.x - e.w / 2, y: at.origin.y + mid.y - e.h / 2, w: e.w, h: e.h };
    const line = n.type === 'line' && !why;
    const st = line ? normalizeStroke(p, 'center') : null;
    if (line) {
      // A straight line is a thin box.
      const t = typeof st?.width === 'number' ? st.width : 1;
      exact = ln.w >= ln.h ? { ...exact, y: exact.y + e.h / 2 - t / 2, h: t } : { ...exact, x: exact.x + e.w / 2 - t / 2, w: t };
    }
    let px = whole(exact);
    if (line) px = { ...px, w: Math.max(1, px.w), h: Math.max(1, px.h) };
    const turned = at.turned || !!rot;

    // In a list the list does the placing; a turned layer needs a box of its own to turn in.
    if (at.mode !== 'placed' && rot) {
      const holder = make(`${n.key}#holder`, 'Frame', `${name} holder`, { BackgroundTransparency: 1, BorderSizePixel: 0, LayoutOrder: at.order, Size: ['udim2', 0, int(ln.w), 0, int(ln.h)] });
      const hold: Box = { x: at.origin.x + ln.x, y: at.origin.y + ln.y, w: ln.w, h: ln.h };
      if (!at.turned) holder.box = [hold.x, hold.y, hold.w, hold.h];
      const inside = emit(ln, { ...at, mode: 'placed', order: 1, px: whole(hold), exact: hold }, 'center');
      if (!inside) return null;
      holder.children.push(inside);
      return holder;
    }

    let grow = 1;
    const box: Record<string, Value> = {};
    const obj: Rbx = { id: n.key, class: 'Frame', name, props: {}, children: [] };
    if (!turned) obj.box = [exact.x, exact.y, exact.w, exact.h];
    const seat = (hugs: { x: boolean; y: boolean }, auto: 'X' | 'Y' | null) => {
      if (at.mode === 'placed') {
        Object.assign(box, placed(exact, px, at, stick ?? set.anchor, grow));
        if (hugs.x || hugs.y) {
          const s = box.Size as ['udim2', number, number, number, number];
          box.Size = ['udim2', hugs.x ? 0 : s[1], hugs.x ? 0 : s[2], hugs.y ? 0 : s[3], hugs.y ? 0 : s[4]];
          box.AutomaticSize = hugs.x && hugs.y ? 'XY' : hugs.x ? 'X' : 'Y';
        }
      } else {
        // (Not for text made larger with a UIScale: that would scale the share as well.)
        const fillX = grow === 1 && isFill(ln, 'width'), fillY = grow === 1 && isFill(ln, 'height');
        const row = at.mode === 'row';
        // A share of the free space along the list is a flex item; across it, the whole width or height.
        if (row ? fillX : fillY) obj.children.push(make(`${n.key}#flex`, 'UIFlexItem', 'UIFlexItem', { FlexMode: 'Fill' }));
        const sx = fillX ? (row ? [0, 0] : [1, 0]) : [0, hugs.x || auto === 'X' ? 0 : int(exact.w / grow)];
        const sy = fillY ? (row ? [1, 0] : [0, 0]) : [0, hugs.y ? 0 : int(exact.h / grow)];
        box.Size = ['udim2', sx[0], sx[1], sy[0], sy[1]];
        const ax = !fillX && (hugs.x || auto === 'X'), ay = !fillY && (hugs.y || auto === 'Y');
        if (ax || ay) box.AutomaticSize = ax && ay ? 'XY' : ax ? 'X' : 'Y';
        box.LayoutOrder = at.order;
      }
      if (rot) box.Rotation = r2(-rot);
      // Overlapping layers keep their order; in a list nothing overlaps, unless its gap is negative.
      if (at.order > 1 && (at.mode === 'placed' || at.overlap)) box.ZIndex = at.order;
    };
    const finish = (cls: string, own: Record<string, Value>, kids: Rbx[]) => {
      obj.class = cls;
      obj.props = { ...box, ...own };
      obj.children.push(...kids);
      return obj;
    };

    if (why) {
      const pic = asPicture(ln, e, set, why);
      const cls = set.as === 'button' || (kind === 'button' && set.as === undefined) ? 'ImageButton' : 'ImageLabel';
      seat({ x: false, y: false }, null);
      obj.picture = pic.pic?.id;
      if (!pic.pad) return finish(cls, pic.props, []);
      // Shadows and outlines stick out: the art is a little larger than the layer, inside it.
      const W = e.w + pic.pad * 2, H = e.h + pic.pad * 2;
      const art = make(`${n.key}#art`, 'ImageLabel', 'Art', { ...pic.props, AnchorPoint: ['vector2', 0.5, 0.5], Position: ['udim2', 0.5, 0, 0.5, 0], Size: ['udim2', e.w < 1 ? 0 : r5(W / e.w), e.w < 1 ? int(W) : 0, e.h < 1 ? 0 : r5(H / e.h), e.h < 1 ? int(H) : 0] });
      art.picture = pic.pic?.id;
      obj.picture = undefined;
      return finish(cls === 'ImageButton' ? 'TextButton' : 'Frame', { BackgroundTransparency: 1, BorderSizePixel: 0, ...(cls === 'ImageButton' ? { Text: '' } : {}) }, [art]);
    }

    if (n.type === 'text') {
      const t = text(ln, kind, opacity, at);
      grow = t.grow;
      if (scaled) {
        // TextScaled fills the height of its box, so the box is exactly as tall as the text should be; and a little
        // wider, because Roblox's letters are up to a hundredth wider and it would shrink the text to fit.
        const oneLine = !t.props.TextWrapped;
        const h = oneLine ? t.line : exact.h;
        const extra = oneLine ? exact.w * 0.08 : 0;
        const a = t.props.TextXAlignment === 'Left' ? 0 : t.props.TextXAlignment === 'Right' ? 1 : 0.5;
        exact = { x: exact.x - extra * a, y: exact.y + (exact.h - h) / 2, w: exact.w + extra, h };
        px = whole(exact);
        if (obj.box) obj.box = [exact.x, exact.y, exact.w, exact.h];
      }
      seat({ x: false, y: false }, t.auto);
      // Freely placed text that hugs its words grows away from the edge it is stuck to.
      if (at.mode === 'placed' && (p.textGrowth ?? 'auto') === 'auto' && !p.textAlign && !scaled) {
        const a = (box.AnchorPoint as any)?.[1] ?? 0;
        t.props.TextXAlignment = a === 1 ? 'Right' : a === 0.5 ? 'Center' : 'Left';
      }
      obj.loose = true;
      if (kind !== 'textbox') obj.lines = t.lines;
      return finish(t.class, t.props, t.children);
    }

    if (line) {
      const look = st ? flatten(st.fills, exact.w, exact.h) : null;
      seat({ x: false, y: false }, null);
      const c = look?.gradient ? look.gradient.stops[0].c : look?.color;
      return finish('Frame', c ? { BackgroundColor3: ['color', hex(c)], BackgroundTransparency: see(c.a * opacity), BorderSizePixel: 0 } : { BackgroundTransparency: 1, BorderSizePixel: 0 }, []);
    }

    // ---------- a box: frame, group, rectangle, circle ----------
    const flow: 'row' | 'column' | null = n.type !== 'frame' || p.layout === 'none' ? null : p.layout === 'vertical' ? 'column' : 'row';
    const inFlow = ln.children.filter(c => flow && props(c.node).layoutPosition !== 'absolute');
    const loose = ln.children.filter(c => !inFlow.includes(c));
    const live = !!flow && settings.lists === 'live' && !scaled && inFlow.length > 0;
    const overflows = (axis: 'x' | 'y') => ln.children.some(c => (axis === 'x' ? c.x + c.w > ln.w + 4 : c.y + c.h > ln.h + 4));
    // A clipped list that is longer than its box is meant to scroll.
    const scroll = kind === 'scroll' || (!set.as && kind !== 'button' && n.type === 'frame' && p.clip === true && !!flow && overflows(flow === 'row' ? 'x' : 'y'));
    if (scroll && set.as !== 'scroll') note(n, 'has more in it than it shows, so it is a scrolling area (set it to Frame to only cut it off)');

    const shaped = drawnBox(n, p, ln.w, ln.h);
    const rounded = !shaped && (Array.isArray(p.cornerRadius) ? p.cornerRadius.some((v: any) => num(v) > 0) : num(p.cornerRadius) > 0);
    const inCorner = () => {
      const rs = Array.isArray(p.cornerRadius) ? p.cornerRadius.map((v: any) => num(v)) : [0, 0, 0, 0].fill(num(p.cornerRadius));
      const at0 = [[0, 0], [ln.w, 0], [ln.w, ln.h], [0, ln.h]];
      // Less than a third of the radius from the corner is where a rounded corner cuts something off.
      return ln.children.some(c => at0.some(([x, y], i) => rs[i] > 1 && c.x <= Math.abs(x - rs[i] * 0.29) + 0.5 && c.x + c.w >= Math.abs(x - rs[i] * 0.29) - 0.5 && c.y <= Math.abs(y - rs[i] * 0.29) + 0.5 && c.y + c.h >= Math.abs(y - rs[i] * 0.29) - 0.5));
    };
    let cls = 'Frame';
    let faded = opacity;
    const wantGroup = kind === 'group' || (ln.children.length > 0 && (opacity < 0.995 || (p.clip === true && rounded && !scroll && inCorner())));
    if (kind === 'button') {
      cls = 'TextButton';
      if (wantGroup && opacity < 0.995) note(n, 'is a see-through button: only its own colours are see-through, not what is on it');
      else if (wantGroup) note(n, 'is a button with rounded corners that cut off what is on it: Roblox only does that for a Canvas group');
    } else if (wantGroup) {
      cls = 'CanvasGroup';
      faded = 1;
      if (p.clip !== true && ln.children.some(c => c.x < -1 || c.y < -1 || c.x + c.w > ln.w + 1 || c.y + c.h > ln.h + 1)) note(n, 'is see-through as a whole, which in Roblox also cuts off what sticks out of it');
    }
    const bg = background(ln, e, set, faded);
    if (bg.image) {
      if (cls === 'TextButton') cls = 'ImageButton';
      else if (cls === 'Frame') cls = 'ImageLabel';
      else {
        // A canvas group cannot show a picture itself.
        bg.mods.push(make(`${n.key}#background`, 'ImageLabel', 'Background', { ...bg.props, Size: ['udim2', 1, 0, 1, 0] }));
        bg.mods[bg.mods.length - 1].picture = bg.pic?.id;
        bg.props = { BackgroundTransparency: 1, BorderSizePixel: 0 };
        bg.pic = null;
      }
      obj.picture = bg.pic?.id;
    }
    const { mods, lines } = n.type === 'group' || shaped ? { mods: [], lines: [] } : modifiers(n, p, e, faded);
    if (effectList(p.effect).some(f => f.type === 'background_blur')) note(n, 'blurs what is behind it; Roblox has nothing like that for UI');
    if (p.blendMode && p.blendMode !== 'normal') note(n, 'has a blend mode, which Roblox does not have');
    const own: Record<string, Value> = { ...bg.props };
    if (cls === 'TextButton') own.Text = '';
    if (cls === 'CanvasGroup' && opacity < 0.995) own.GroupTransparency = see(opacity);
    if (p.clip === true && cls !== 'CanvasGroup') own.ClipsDescendants = true;

    // Things that are not part of the list (absolute layers, one-sided outlines) would be put in it, and a scrolling
    // area cannot have round corners: then the contents get a box of their own.
    const styled = mods.length > 0 || lines.length > 0 || bg.image || shaped;
    const inner = (live && (loose.length > 0 || lines.length > 0 || bg.mods.some(m => m.class === 'ImageLabel'))) || (scroll && (styled || cls !== 'Frame'));
    const hugs = { x: false, y: false };
    if (live && !inner && !scroll) {
      const fit = (axis: 'width' | 'height') => { const s = parseSizing(p[axis]); return s.mode === 'fit' && s.fallback === undefined; };
      hugs.x = fit('width') && !(flow === 'row' && inFlow.some(c => isFill(c, 'width'))) && !(flow === 'column' && inFlow.every(c => isFill(c, 'width')));
      hugs.y = fit('height') && !(flow === 'column' && inFlow.some(c => isFill(c, 'height'))) && !(flow === 'row' && inFlow.every(c => isFill(c, 'height')));
    }
    seat(hugs, null);
    if (live) obj.loose = true;

    const list: Rbx[] = [];
    if (live) {
      const pad = padding(p.padding);
      if (pad.some(v => v)) {
        const v: Record<string, Value> = {};
        (['PaddingTop', 'PaddingRight', 'PaddingBottom', 'PaddingLeft'] as const).forEach((k, i) => pad[i] && (v[k] = ['udim', 0, int(pad[i])]));
        list.push(make(`${n.key}#padding`, 'UIPadding', 'UIPadding', v));
      }
      const l: Record<string, Value> = { FillDirection: flow === 'row' ? 'Horizontal' : 'Vertical', SortOrder: 'LayoutOrder' };
      if (num(p.gap)) l.Padding = ['udim', 0, int(num(p.gap))];
      const j = p.justifyContent, a = p.alignItems;
      const H = ['Left', 'Center', 'Right'], V = ['Top', 'Center', 'Bottom'];
      const main = j === 'center' ? 1 : j === 'end' ? 2 : 0, cross = a === 'center' ? 1 : a === 'end' ? 2 : 0;
      l.HorizontalAlignment = H[flow === 'row' ? main : cross];
      l.VerticalAlignment = V[flow === 'row' ? cross : main];
      const spread = j === 'space_around' ? 'SpaceAround' : j === 'space_between' && inFlow.length > 1 ? 'SpaceBetween' : null;
      if (spread && !inFlow.some(c => isFill(c, flow === 'row' ? 'width' : 'height'))) l[flow === 'row' ? 'HorizontalFlex' : 'VerticalFlex'] = spread;
      list.push(make(`${n.key}#list`, 'UIListLayout', 'UIListLayout', l));
    }

    // In a scrolling area a fraction is one of everything there is to scroll through, not of what is in view.
    const whole2 = { w: Math.max(ln.w, ...ln.children.map(c => c.x + c.w)), h: Math.max(ln.h, ...ln.children.map(c => c.y + c.h)) };
    if (whole2.w <= ln.w + 1) whole2.w = ln.w;
    if (whole2.h <= ln.h + 1) whole2.h = ln.h;
    const canvas = scroll && !live;
    const childAt = (mode: Place['mode'], order: number): Place => ({
      mode, order, turned, overlap: num(p.gap) < 0, origin: { x: exact.x - e.x, y: exact.y - e.y },
      px: canvas ? { ...px, w: whole2.w > ln.w ? int(whole2.w) : px.w, h: whole2.h > ln.h ? int(whole2.h) : px.h } : px,
      exact: canvas ? { ...exact, ...whole2 } : exact,
    });
    const content: Rbx[] = [], around: Rbx[] = [];
    let i = 0;
    for (const c of ln.children) {
      i++;
      const flows = inFlow.includes(c);
      const out = emit(c, childAt(live && flows ? (flow as 'row' | 'column') : 'placed', i));
      if (out) (inner && !(scroll && !live) && !flows ? around : content).push(out);
    }
    if (scroll) {
      const s: Record<string, Value> = { CanvasSize: ['udim2', 0, 0, 0, 0], ScrollBarThickness: 6, ScrollingDirection: flow === 'row' ? 'X' : flow === 'column' ? 'Y' : 'XY' };
      if (live) s.AutomaticCanvasSize = flow === 'row' ? 'X' : 'Y';
      // (A fraction in CanvasSize is one of what the scrolling area is in, as with Size.)
      else s.CanvasSize = scaled ? ['udim2', whole2.w > ln.w ? r5(whole2.w / Math.max(1, inner ? ln.w : at.exact.w)) : 0, 0, whole2.h > ln.h ? r5(whole2.h / Math.max(1, inner ? ln.h : at.exact.h)) : 0, 0] : ['udim2', 0, whole2.w > ln.w ? int(whole2.w) : 0, 0, whole2.h > ln.h ? int(whole2.h) : 0];
      if (inner) {
        const area = make(`${n.key}#scroll`, 'ScrollingFrame', 'Scroll', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: ['udim2', 1, 0, 1, 0], ...s }, [...list, ...content]);
        return finish(cls, own, [...bg.mods, ...mods, area, ...around, ...top3(lines, ln.children.length)]);
      }
      return finish('ScrollingFrame', { ...own, ...s }, [...list, ...content]);
    }
    if (inner) {
      const first = ln.children.findIndex(c => inFlow.includes(c)) + 1;
      const area = make(`${n.key}#content`, 'Frame', 'Content', { BackgroundTransparency: 1, BorderSizePixel: 0, Size: ['udim2', 1, 0, 1, 0], ...(first > 1 ? { ZIndex: first } : {}) }, [...list, ...content]);
      return finish(cls, own, [...bg.mods, ...mods, area, ...around, ...top3(lines, ln.children.length)]);
    }
    return finish(cls, own, [...bg.mods, ...mods, ...list, ...content, ...top3(lines, ln.children.length)]);
  }
  /** Outlines lie over everything in the box. */
  const top3 = (lines: Rbx[], n: number) => lines.map(l => ({ ...l, props: { ...l.props, ZIndex: n + 1 } }));

  // ---------- the frame itself ----------
  const e = extent(top);
  const size = { w: e.w, h: e.h };
  const set0 = layerSettings(p0);
  const ratio = size.w / Math.max(1, size.h);
  const round0 = (Array.isArray(p0.cornerRadius) ? p0.cornerRadius : [p0.cornerRadius]).some((v: any) => num(v) > 0);
  // A frame with round corners is a drawn phone or monitor when it has the shape of one, and else a panel.
  const likeScreen = round0 ? (ratio > 2.13 && ratio < 2.26) || (size.w >= 1280 && Math.abs(ratio - 16 / 9) < 0.02) : ratio > 1.2 && ratio < 2.6;
  const screen = !set0.anchor && (!!p0.robloxDevice || (top.node.type === 'frame' && size.w >= 600 && size.h >= 320 && likeScreen));
  // As if it lay at 0,0 and was not turned: that is where it stands in its ScreenGui.
  const base: Box = { x: 0, y: 0, w: size.w, h: size.h };
  // The player's own screen has corners and an edge already.
  const drawn = screen && round0 && set0.as !== 'group';
  if (drawn) note(top.node, "has the round corners of a drawn device: they and its outline are left out, as the player's screen has its own (set it to Canvas group to keep them)");
  const over0: Record<string, any> = { ...(props(top.node).rotation ? { rotation: undefined } : {}), ...(drawn ? { cornerRadius: undefined, stroke: undefined, strokes: undefined, strokeWidth: undefined } : {}) };
  const node0 = Object.keys(over0).length ? { ...top.node, props: { ...top.node.props, ...over0 } } : top.node;
  flat = { ...top, node: node0, x: 0, y: 0, local: [1, 0, 0, 1, -e.x, -e.y] };
  const root = emit(flat, { mode: 'placed', order: 1, px: whole(base), exact: base, origin: { x: 0, y: 0 }, turned: false });
  if (!root) throw new Error('this layer is set to be left out of the Roblox export');
  delete root.props.ZIndex;
  delete root.props.AutomaticSize;
  if (screen) {
    root.props.Size = ['udim2', 1, 0, 1, 0];
    root.props.Position = ['udim2', 0, 0, 0, 0];
    delete root.props.AnchorPoint;
  } else if (scaled) {
    // A panel as a fraction of a 1920 x 1080 screen, in its own shape.
    root.props.Size = ['udim2', r5(size.w / 1920), 0, r5(size.h / 1080), 0];
    seatRoot(set0.anchor ?? 'center');
  } else {
    root.props.Size = ['udim2', 0, int(size.w), 0, int(size.h)];
    seatRoot(set0.anchor ?? 'center');
  }
  function seatRoot(a: Anchor) {
    const x = /left/.test(a) ? 0 : /right/.test(a) ? 1 : 0.5, y = /top/.test(a) ? 0 : /bottom/.test(a) ? 1 : 0.5;
    root!.props.AnchorPoint = ['vector2', x, y];
    root!.props.Position = ['udim2', x, 0, y, 0];
  }
  const shape = (o: Rbx, b: { w: number; h: number }) => o.children.push(make(`${o.id}#shape`, 'UIAspectRatioConstraint', 'UIAspectRatioConstraint', { AspectRatio: r5(b.w / Math.max(1, b.h)) }));
  if (scaled) {
    if (!screen) shape(root, size);
    // On a screen of another shape each part keeps its own; what goes from edge to edge stretches.
    else
      (function parts(o: Rbx) {
        for (const c of o.children) {
          if (!c.box) continue;
          if (c.box[2] >= size.w * 0.98 || c.box[3] >= size.h * 0.98) parts(c);
          else shape(c, { w: c.box[2], h: c.box[3] });
        }
      })(root);
  }
  if (settings.resize === 'fit') {
    root.children.push(make(`${root.id}#fit`, 'UIScale', 'FitScale', { Scale: 1 }));
    root.children.push(make(`${root.id}#fitscript`, 'LocalScript', 'FitToScreen', { Source: fitScript(root.name, int(size.w), int(size.h), screen) }));
  }
  (function walk(o: Rbx) {
    counts[o.class] = (counts[o.class] ?? 0) + 1;
    o.children.forEach(walk);
  })(root);
  return { root, name: root.name, size, screen, settings, pictures: [...pictures.values()], notes, counts, skipped };
}

function padding(v: any): [number, number, number, number] {
  if (Array.isArray(v)) {
    if (v.length === 2) return [num(v[0]), num(v[1]), num(v[0]), num(v[1])];
    if (v.length === 4) return [num(v[0]), num(v[1]), num(v[2]), num(v[3])];
    return [num(v[0]), num(v[0]), num(v[0]), num(v[0])];
  }
  const p = num(v);
  return [p, p, p, p];
}
