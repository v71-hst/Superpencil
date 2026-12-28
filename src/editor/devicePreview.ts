// One screen as it comes out on another device: the logic, without the editor (tests/devices-unit.mjs runs it in node).
//
// Nothing here makes a document. The screen's root in the layer tree is copied (that one object, with another size)
// and its children are the very same objects, so the components, variables, pictures, fonts and scripts they use are
// already resolved, and the open document, its history and the canvas's caches (all keyed by these objects) are never
// touched. The layout engine keeps its result per root object, so the copy gets a layout of its own.
//
// The problems reported are the ones the DEVICE causes: a glow that hangs off the screen in the design as well is how
// it was drawn, so everything is compared with the design at its own size.
import type { RobloxDevice } from './robloxScreens';
import type { PenDoc, PenNode, RNode } from '../model/types';
import { cloneWithNewIds, displayName } from '../model/doc';
import { GENERATED_MARK, isVarRef } from '../model/resolve';
import { scaleSubtree } from '../model/scale';
import { resolvedProps, worldBounds, type LayoutNode, type MeasureText } from '../layout/layout';

export type Size = { w: number; h: number };
export type Area = { x: number; y: number; w: number; h: number; label: string };

/** Phones and tablets can be turned; computers and consoles cannot. */
export const canTurn = (d: RobloxDevice) => d.group === 'Phone' || d.group === 'Tablet';

export function sizeOn(d: RobloxDevice, portrait: boolean): Size {
  return portrait && canTurn(d) ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}

const GROUPS: RobloxDevice['group'][] = ['Phone', 'Tablet', 'Computer', 'Console'];
export const GROUP_NAMES: Record<RobloxDevice['group'], string> = { Phone: 'Phones', Tablet: 'Tablets', Computer: 'Computers', Console: 'On the TV' };

/** Phones, tablets, computers, TV; smallest screen first in each. */
export function inOrder(devices: RobloxDevice[]): { group: RobloxDevice['group']; devices: RobloxDevice[] }[] {
  return GROUPS.map(group => ({ group, devices: devices.filter(d => d.group === group).sort((a, b) => a.w * a.h - b.w * b.h || a.w - b.w) })).filter(g => g.devices.length);
}

// ---------- the screen at another size ----------

const TAG = '\u0001';
const hasShader = (v: any): boolean => (Array.isArray(v) ? v.some(hasShader) : !!v && typeof v === 'object' && v.type === 'shader');
const shaderInside = new WeakMap<RNode, boolean>();
function containsShader(n: RNode): boolean {
  let yes = shaderInside.get(n);
  if (yes === undefined) shaderInside.set(n, (yes = hasShader(n.props.fill) || hasShader(n.props.effect) || n.children.some(containsShader)));
  return yes;
}
/**
 * A running shader is kept by its layer's key, with one size: drawn at another size under the same key it would be
 * started over on the canvas each time. Those layers, and what holds them, get keys of their own (layerKey undoes it).
 */
function withOwnShaders(n: RNode, tag: string): RNode {
  return containsShader(n) ? { ...n, key: n.key + TAG + tag, children: n.children.map(c => withOwnShaders(c, tag)) } : n;
}

const bare = (key: string) => key.split(TAG)[0];

/** The layer in the open design that a layer of a derived screen stands for (script output: the script layer). */
export function layerKey(key: string): string {
  const k = bare(key);
  const g = k.indexOf(GENERATED_MARK);
  return g < 0 ? k : k.slice(0, g);
}

/** The screen `n` standing at 0,0 with the device's size, or (no size) its own. Its children keep their own rules. */
export function screenAt(n: RNode, size: Size | null, tag: string): RNode {
  const own = withOwnShaders(n, tag);
  return { ...own, props: { ...n.props, x: 0, y: 0, rotation: undefined, ...(size ? { width: size.w, height: size.h } : {}) } };
}

/** Where a whole design made smaller (or larger) to fit a screen goes: how much, and centred, as a UIScale does. */
export function fitInto(design: Size, screen: Size): { k: number; x: number; y: number } {
  const k = Math.min(screen.w / Math.max(1, design.w), screen.h / Math.max(1, design.h));
  return { k, x: (screen.w - design.w * k) / 2, y: (screen.h - design.h * k) / 2 };
}

// ---------- problems ----------

export type ProblemKind = 'off' | 'cut' | 'text' | 'gone' | 'topbar' | 'notch' | 'homebar' | 'touch' | 'small';
export type Problem = { kind: ProblemKind; /** Layers of the open design. */ keys: string[]; text: string };

/** Under this many points a finger misses it. */
export const MIN_TOUCH = 44;
/** Under this many points nobody reads it (the same limit as design lint). */
export const MIN_TEXT = 10;

const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const SENTENCES: Record<ProblemKind, (n: number) => string> = {
  off: n => `${count(n, 'layer')} ${n === 1 ? 'goes' : 'go'} off the screen`,
  cut: n => `${count(n, 'layer')} ${n === 1 ? 'is' : 'are'} cut off by the frame around ${n === 1 ? 'it' : 'them'}`,
  text: n => `${count(n, 'text')} ${n === 1 ? 'does' : 'do'} not fit ${n === 1 ? 'its' : 'their'} space`,
  gone: n => `${count(n, 'layer')} ${n === 1 ? 'has' : 'have'} no room left`,
  topbar: n => `${count(n, 'layer')} ${n === 1 ? 'is' : 'are'} under the Roblox top bar`,
  notch: n => `${count(n, 'layer')} ${n === 1 ? 'is' : 'are'} behind the notch`,
  homebar: n => `${count(n, 'layer')} ${n === 1 ? 'is' : 'are'} behind the home bar`,
  touch: n => `${count(n, 'button')} ${n === 1 ? 'is' : 'are'} too small to tap`,
  small: n => `${count(n, 'text')} ${n === 1 ? 'is' : 'are'} too small to read`,
};
const ORDER = Object.keys(SENTENCES) as ProblemKind[];

const coverKind = (a: Area): ProblemKind => (a.label === 'Notch' ? 'notch' : a.label === 'Home bar' ? 'homebar' : 'topbar');

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (n: LayoutNode): Box => {
  const b = worldBounds(n);
  return { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
};
const meet = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const empty = (b: Box) => b.x1 - b.x0 <= 0.5 || b.y1 - b.y0 <= 0.5;
/** How far a box reaches past each side of another. */
const past = (b: Box, of: Box) => [of.x0 - b.x0, of.y0 - b.y0, b.x1 - of.x1, b.y1 - of.y1].map(v => Math.max(0, v));

/** Whether `now` is newly outside `edge`: further than in the design (`was` past `wasEdge`), or all of it now. */
function newlyPast(now: Box, edge: Box, was: Box | null, wasEdge: Box): { all: boolean; sides: boolean[] } | null {
  const over = past(now, edge);
  const all = empty(meet(now, edge));
  if (all && !(was && empty(meet(was, wasEdge)))) return { all, sides: over.map(v => v > 1) };
  if (all) return null;
  const before = was ? past(was, wasEdge) : [0, 0, 0, 0];
  const sides = over.map((v, i) => v > before[i] + 1);
  return sides.some(Boolean) ? { all: false, sides } : null;
}

/** Reaches from edge to edge in the direction it spills over: a backdrop or a strip, which only gets cropped. */
const spans = (b: Box, edge: Box, sides: boolean[]) =>
  (!(sides[0] || sides[2]) || (b.x0 <= edge.x0 + 1 && b.x1 >= edge.x1 - 1)) && (!(sides[1] || sides[3]) || (b.y0 <= edge.y0 + 1 && b.y1 >= edge.y1 - 1));

const PRESS_LAST = /(^| )(btn|button|cta|close|tab|toggle|checkbox|switch|link)( \d+)?$/;
const PRESS_FIRST = /^(btn|button) /;
/** "Button row", "Btn label": what holds buttons or sits on one. */
const NOT_PRESS = / (row|bar|group|list|area|container|panel|holder|wrapper|stack|grid|column|label|text|icon|bg|background|shadow|glow)$/;
/** A layer the player presses, as far as a design says: it has a prototype link, or its name ends in a word for one. */
export function looksPressable(n: RNode): boolean {
  if (n.type === 'text' || n.type === 'group' || n.type === 'icon' || n.type === 'icon_font') return !!n.props.link;
  if (n.props.link) return true;
  const words = displayName(n.props)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z\d]+/g, ' ')
    .trim()
    .toLowerCase();
  return PRESS_LAST.test(words) || (PRESS_FIRST.test(words) && !NOT_PRESS.test(words));
}

export type ProblemInput = {
  /** The screen laid out for this device, or (scaled to fit) the design's own layout. */
  screen: LayoutNode;
  /** The design at its own size: its root, and every layer of it by key. */
  design: LayoutNode;
  size: Size;
  /** Scaled to fit: how the design sits on the device. Left out: `screen` is the device's size. */
  fit?: { k: number; x: number; y: number };
  /** What Roblox and the device cover (robloxScreens.ts coveredAreas); empty when that is switched off. */
  covers: Area[];
  /** Fingers are used on it (phones). */
  touch: boolean;
  measure: MeasureText;
  doc?: Pick<PenDoc, 'variables'>;
};

/** What goes wrong on this device, in plain words, the worst first. */
export function findProblems({ screen, design, size, fit, covers, touch, measure, doc }: ProblemInput): Problem[] {
  const found = new Map<ProblemKind, Set<string>>();
  const report = (kind: ProblemKind, n: LayoutNode) => {
    let set = found.get(kind);
    if (!set) found.set(kind, (set = new Set()));
    set.add(layerKey(n.key));
  };
  const k = fit?.k ?? 1;
  const place = (b: Box): Box => (fit ? { x0: b.x0 * k + fit.x, y0: b.y0 * k + fit.y, x1: b.x1 * k + fit.x, y1: b.y1 * k + fit.y } : b);
  const device: Box = { x0: 0, y0: 0, x1: size.w, y1: size.h };
  const shades = covers.map(a => ({ kind: coverKind(a), box: { x0: a.x, y0: a.y, x1: a.x + a.w, y1: a.y + a.h } }));

  type Frame = { box: Box; clip: Box; wasBox: Box | null; wasClip: Box; pressed: boolean };
  /** Returns how many layers in here (this one included) were reported as off the screen or cut off. */
  const visit = (n: LayoutNode, was: LayoutNode | null, at: Frame): number => {
    const p = resolvedProps(n.node, doc);
    if (p.enabled === false || p.mask === true || p.opacity === 0) return 0;
    const kids = (frame: Frame) => {
      if (!n.children.length) return 0;
      let sum = 0;
      const before = new Map(was?.children.map(c => [bare(c.key), c]));
      for (const c of n.children) sum += visit(c, before.get(bare(c.key)) ?? null, frame);
      return sum;
    };
    // A group is only what is in it.
    if (n.node.type === 'group' && !(n.w > 0 && n.h > 0)) return kids(at);

    const box = boxOf(n), wasBox = was ? boxOf(was) : null;
    const line = n.node.type === 'line' || n.node.type === 'path';
    if ((n.w < 1 || n.h < 1) && !line) {
      if (was && was.w >= 1 && was.h >= 1) report('gone', n);
      return 0;
    }
    const isText = n.node.type === 'text', isIcon = n.node.type === 'icon' || n.node.type === 'icon_font';
    const press = looksPressable(n.node);
    // One thing to the eye: reported itself instead of what is in it.
    const whole = !n.children.length || press || (!!n.node.instanceOf && n.node.inInstance === false);

    // Cut off by a frame inside the design, then by the device's edges. Scaled to fit, neither is news.
    let hits = 0;
    if (!fit) {
      for (const [kind, now, edge, before, wasEdge] of [
        ['cut', box, at.clip, wasBox, at.wasClip],
        ['off', meet(box, at.clip), device, wasBox && meet(wasBox, at.wasClip), { x0: 0, y0: 0, x1: design.w, y1: design.h }],
      ] as const) {
        const out = empty(now) ? null : newlyPast(now, edge, before, wasEdge);
        if (!out) continue;
        const crossing = !isText && spans(now, edge, out.sides);
        if (out.all || (whole && !crossing)) {
          report(kind, n);
          if (out.all) return 1;
          hits = 1;
          break;
        }
      }
    }
    const seen = meet(place(meet(box, at.clip)), device);
    if (empty(seen)) return hits;

    if (isText && !hits) {
      const tall = p.textGrowth === 'fixed-width-height' && measure(n.node, n.w).h > n.h + 1;
      const over = !tall && !fit && past(box, at.box).some((v, i) => v > (wasBox && at.wasBox ? past(wasBox, at.wasBox)[i] : 0) + 1);
      if (tall || over) report('text', n);
    }
    if (isText && (typeof p.fontSize === 'number' ? p.fontSize : 14) * k < MIN_TEXT - 0.05) report('small', n);

    // Buttons, and text and icons that are not on one, have to stay clear of what is covered.
    const backdrop = seen.x0 <= 1 && seen.y0 <= 1 && seen.x1 >= size.w - 1 && seen.y1 >= size.h - 1;
    const button = press && !at.pressed && !backdrop;
    if (button || ((isText || isIcon) && !at.pressed)) {
      const under = shades.find(s => {
        const m = meet(seen, s.box);
        return m.x1 - m.x0 > 2 && m.y1 - m.y0 > 2;
      });
      if (under) report(under.kind, n);
    }
    if (button && touch && Math.min(box.x1 - box.x0, box.y1 - box.y0) * k < MIN_TOUCH - 0.5) report('touch', n);

    const clips = n.node.type === 'frame' && p.clip === true;
    if (hits) return hits;
    const inside = kids({
      box,
      clip: clips ? meet(at.clip, box) : at.clip,
      wasBox,
      wasClip: clips && wasBox ? meet(at.wasClip, wasBox) : at.wasClip,
      pressed: at.pressed || button,
    });
    // A card whose edge is off the screen while everything on it is not.
    if (!inside && !fit && !whole && (p.fill || p.stroke)) {
      const out = newlyPast(meet(box, at.clip), device, wasBox && meet(wasBox, at.wasClip), { x0: 0, y0: 0, x1: design.w, y1: design.h });
      if (out && !spans(box, device, out.sides)) {
        report('off', n);
        return 1;
      }
    }
    return inside;
  };

  const far: Box = { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 };
  const wasOf = new Map(design.children.map(c => [bare(c.key), c]));
  for (const c of screen.children) visit(c, wasOf.get(bare(c.key)) ?? null, { box: boxOf(screen), clip: far, wasBox: boxOf(design), wasClip: far, pressed: false });
  return ORDER.filter(kind => found.has(kind)).map(kind => {
    const keys = [...found.get(kind)!];
    return { kind, keys, text: SENTENCES[kind](keys.length) };
  });
}

// ---------- making it a screen of its own ----------

/** Lengths that a "$variable" may set: a scaled copy needs the number itself. */
const LENGTHS = ['x', 'y', 'width', 'height', 'gap', 'padding', 'cornerRadius', 'strokeWidth', 'strokeDash', 'fontSize', 'letterSpacing'];

/** A layer and everything in it as plain layers: instances taken apart (a component's insides do not scale with them). */
function takeApart(n: RNode, doc: Pick<PenDoc, 'variables'>): PenNode {
  const { ref, descendants, state, states, reusable, children, ...own } = n.props;
  const p = resolvedProps(n, doc);
  const out: PenNode = { ...own, type: n.type, id: n.key };
  for (const k of LENGTHS) if (isVarRef(own[k]) || (Array.isArray(own[k]) && own[k].some(isVarRef))) out[k] = p[k];
  // The sizes a layer has when none is written.
  if (n.type === 'text') out.fontSize ??= 14;
  if (n.type === 'icon' || n.type === 'icon_font') (out.width ??= 24), (out.height ??= 24);
  if (out.stroke) out.strokeWidth ??= 1;
  if (n.children.length && n.type !== 'script') out.children = n.children.map(c => takeApart(c, doc));
  return out;
}

export type DeviceCopy = { device: Pick<RobloxDevice, 'id' | 'name'>; size: Size; portrait: boolean; x: number; y: number };

/**
 * A copy of the screen for a device, as a layer to put in the document. `source` is the screen in the document;
 * `scaled` makes the whole design smaller to fit instead, inside a frame of the device's size.
 */
export function deviceCopy(source: PenNode, to: DeviceCopy, existing: Set<string>, scaled?: { root: RNode; doc: Pick<PenDoc, 'variables'>; design: Size }): PenNode {
  const label = { name: `${displayName(source)} · ${to.device.name}${to.portrait ? ' (portrait)' : ''}`, x: to.x, y: to.y, width: to.size.w, height: to.size.h, robloxDevice: to.device.id };
  let copy: PenNode;
  if (scaled) {
    const f = fitInto(scaled.design, to.size);
    const inner = scaleSubtree(takeApart(scaled.root, scaled.doc), f.k);
    Object.assign(inner, { x: Math.round(f.x), y: Math.round(f.y), width: Math.round(scaled.design.w * f.k), height: Math.round(scaled.design.h * f.k) });
    for (const k of ['rotation', 'robloxDevice', 'robloxPortrait']) delete inner[k];
    copy = cloneWithNewIds({ type: 'frame', id: source.id + '-screen', ...label, fill: '#000000', clip: true, layout: 'none', children: [inner] }, existing);
  } else {
    copy = Object.assign(cloneWithNewIds(source, existing), label);
    // It is a screen, not a second component.
    for (const k of ['reusable', 'states', 'slot', 'rotation', 'robloxPortrait']) delete copy[k];
  }
  if (to.portrait) copy.robloxPortrait = true;
  return copy;
}

/** The first place to the right of `from`, level with it, where a box of this size covers nothing. */
export function freeSpot(from: { x: number; y: number; w: number; h: number }, size: Size, others: { x: number; y: number; w: number; h: number }[], gap = 80): { x: number; y: number } {
  let x = Math.round(from.x + from.w + gap);
  const y = Math.round(from.y);
  for (let i = 0; i <= others.length; i++) {
    const hit = others.find(o => o.x < x + size.w + gap / 2 && o.x + o.w > x - gap / 2 && o.y < y + size.h + gap / 2 && o.y + o.h > y - gap / 2);
    if (!hit) break;
    x = Math.round(hit.x + hit.w + gap);
  }
  return { x, y };
}
