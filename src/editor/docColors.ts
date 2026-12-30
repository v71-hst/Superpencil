// The colours a design uses: counting them, finding the layers behind one, replacing one everywhere, and making one a
// variable. Works on the raw document (not the expanded layer tree), so a component's colour counts once, not once per
// instance, and changes on instances and component states are covered too. No store, no page: tests/colors-unit.mjs
// runs it in node.
//
// Counts are kept per top-level layer. An edit keeps every untouched layer as the same object, so counting again after
// one walks only the top-level layers that changed.
import type { PenDoc, PenNode, Theme, VariableDef } from '../model/types';
import { parseColor, toHex } from '../render/paint';

/** `color` is a colour in its one spelling ('#RRGGBB', '#RRGGBBAA' when see-through) or a variable ('$name'). */
export type ColorUse = { color: string; layers: number };

// ---------- one spelling per colour ----------

const spelled = new Map<string, string | null>();

/** '#FFF', '#ffffff' and '#FFFFFFFF' are all '#FFFFFF'. null for anything that is not a plain colour. */
export function normalColor(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let out = spelled.get(v);
  if (out !== undefined) return out;
  const c = parseColor(v);
  out = c && isFinite(c.r + c.g + c.b + c.a) ? toHex(c) : null;
  if (spelled.size > 5000) spelled.clear();
  spelled.set(v, out);
  return out;
}

const isVar = (v: string) => v.length > 1 && v[0] === '$';
/** What a value counts as: a variable, a colour in its one spelling, or nothing. */
const colorKey = (v: string) => (isVar(v) ? v : normalColor(v));

// ---------- every place a colour can be ----------
// One walk for reading and for changing: `fn` gets each colour with the key of the layer it is on, and what it returns
// takes its place. Parts where nothing changed come back as the same objects.

type Fn = (color: string, key: string) => string;

function mapList<T>(list: T[], f: (x: T) => T): T[] {
  let out: T[] | null = null;
  for (let i = 0; i < list.length; i++) {
    const r = f(list[i]);
    if (r !== list[i]) (out ??= list.slice())[i] = r;
  }
  return out ?? list;
}

/** A fill, stroke or effect, or a list of them. Pictures have no colour; a shader's settings count when they are one. */
function mapPaint(p: any, key: string, fn: Fn): any {
  if (typeof p === 'string') return fn(p, key);
  if (!p || typeof p !== 'object') return p;
  if (Array.isArray(p)) return mapList(p, x => mapPaint(x, key, fn));
  let out = p;
  const put = (k: string, v: any) => {
    if (v !== p[k]) out = out === p ? { ...p, [k]: v } : ((out[k] = v), out);
  };
  if (typeof p.color === 'string') put('color', fn(p.color, key)); // solid fills, shadows, the light side of a texture
  if (p.type === 'texture' && typeof p.shade === 'string') put('shade', fn(p.shade, key));
  if (Array.isArray(p.colors)) put('colors', mapList(p.colors, (s: any) => (typeof s === 'string' ? fn(s, key) : s && typeof s.color === 'string' ? swap(s, 'color', fn(s.color, key)) : s)));
  if (p.type === 'shader' && p.uniforms && typeof p.uniforms === 'object') {
    let u = p.uniforms;
    for (const k of Object.keys(p.uniforms)) if (typeof p.uniforms[k] === 'string') u = swap(u, k, fn(p.uniforms[k], key));
    put('uniforms', u);
  }
  if (!p.type && p.fill !== undefined) put('fill', mapPaint(p.fill, key, fn)); // old strokes: { align, thickness, fill }
  return out;
}

const swap = (o: any, k: string, v: any) => (v === o[k] ? o : { ...o, [k]: v });

/** The colours directly on a layer, or on the changes an instance or a state makes to one. */
function mapOwn(n: any, key: string, fn: Fn): any {
  let out = n;
  if (n.fill !== undefined) out = swap(out, 'fill', mapPaint(n.fill, key, fn));
  if (n.stroke !== undefined) out = swap(out, 'stroke', mapPaint(n.stroke, key, fn));
  if (n.effect !== undefined) out = swap(out, 'effect', mapPaint(n.effect, key, fn));
  // What a script is given. Only what is surely a colour: "#100" may be a number in a list, and "$size" a number.
  if (n.inputs && typeof n.inputs === 'object' && !Array.isArray(n.inputs)) {
    let i = n.inputs;
    for (const k of Object.keys(n.inputs)) if (typeof n.inputs[k] === 'string' && /^(#([0-9a-f]{6}|[0-9a-f]{8})|\$.+)$/i.test(n.inputs[k])) i = swap(i, k, fn(n.inputs[k], key));
    out = swap(out, 'inputs', i);
  }
  return out;
}

/** `inside`: this is a layer inside an instance, whose layers are named by their path ("<instance>/<id>/<id>"). */
function mapNode(n: any, key: string, inside: boolean, fn: Fn): any {
  if (!n || typeof n !== 'object') return n;
  let out = mapOwn(n, key, fn);
  if (Array.isArray(n.children)) out = swap(out, 'children', mapList(n.children, (c: any) => (c && typeof c === 'object' ? mapNode(c, inside ? `${key}/${c.id}` : c.id, inside, fn) : c)));
  if (n.descendants && typeof n.descendants === 'object') {
    let d = n.descendants;
    for (const path of Object.keys(n.descendants)) d = swap(d, path, mapNode(n.descendants[path], `${key}/${path}`, true, fn));
    out = swap(out, 'descendants', d);
  }
  if (n.states && typeof n.states === 'object') {
    let all = n.states;
    for (const name of Object.keys(n.states)) {
      const st = n.states[name];
      if (!st || typeof st !== 'object') continue;
      let next = st;
      if (st.root && typeof st.root === 'object') next = swap(next, 'root', mapOwn(st.root, key, fn));
      if (st.descendants && typeof st.descendants === 'object') {
        let d = st.descendants;
        for (const path of Object.keys(st.descendants)) d = swap(d, path, mapNode(st.descendants[path], stateLayer(n, path), true, fn));
        next = swap(next, 'descendants', d);
      }
      all = swap(all, name, next);
    }
    out = swap(out, 'states', all);
  }
  return out;
}

/** The layer a state's path names: the last id, or the path from the instance on when it goes into one. */
function stateLayer(comp: any, path: string): string {
  const ids = path.split('/');
  let level: any[] | undefined = comp.children;
  for (let i = 0; i < ids.length; i++) {
    const n: any = level?.find(c => c?.id === ids[i]);
    if (n?.type === 'ref' && i < ids.length - 1) return ids.slice(i).join('/');
    level = n?.children;
  }
  return ids[ids.length - 1];
}

// ---------- counting ----------

type Uses = Map<string, Set<string>>;
const perRoot = new WeakMap<object, Uses>();

function usesIn(root: PenNode): Uses {
  let uses = perRoot.get(root);
  if (uses) return uses;
  uses = new Map();
  const found = uses;
  mapNode(root, root.id, false, (v, key) => {
    const c = colorKey(v);
    if (c) {
      const at = found.get(c);
      if (at) at.add(key);
      else found.set(c, new Set([key]));
    }
    return v;
  });
  perRoot.set(root, uses);
  return uses;
}

const roots = (doc: PenDoc) => doc.children.filter(n => n && typeof n === 'object');

const perDoc = new WeakMap<object, Map<string, number>>();

/** How many layers use each colour and each variable ('$name'), directly on the layer. */
export function colorCounts(doc: PenDoc): Map<string, number> {
  let counts = perDoc.get(doc);
  if (counts) return counts;
  counts = new Map();
  for (const r of roots(doc)) for (const [c, keys] of usesIn(r)) counts.set(c, (counts.get(c) ?? 0) + keys.size);
  perDoc.set(doc, counts);
  return counts;
}

/** The plain colours layers use, most used first. Fully see-through ones (the far end of a fade) are left out. */
export function plainColors(doc: PenDoc): ColorUse[] {
  const out: ColorUse[] = [];
  for (const [color, layers] of colorCounts(doc)) if (color[0] === '#' && !(color.length === 9 && color.endsWith('00'))) out.push({ color, layers });
  return out.sort((a, b) => b.layers - a.layers || (a.color < b.color ? -1 : 1));
}

/** Keys of the layers using any of these colours or variables. */
export function layersUsing(doc: PenDoc, colors: string[]): string[] {
  const keys = new Set<string>();
  for (const r of roots(doc)) {
    const uses = usesIn(r);
    for (const c of colors) for (const k of uses.get(c) ?? []) keys.add(k);
  }
  return [...keys];
}

// ---------- variables ----------

const isColorVar = (def: VariableDef | undefined) => def?.type === 'color';
const valuesOf = (def: VariableDef): any[] => (Array.isArray(def.value) ? def.value.map(e => e?.value) : [def.value]);

/** A colour variable whose one value (no themes) is this colour. */
export function variableFor(doc: PenDoc, color: string): string | null {
  for (const [name, def] of Object.entries(doc.variables ?? {})) if (isColorVar(def) && !Array.isArray(def.value) && normalColor(def.value) === color) return name;
  return null;
}

/** These variables ('$name') and the ones that take their colour from them. */
function withFollowers(doc: PenDoc, names: string[]): string[] {
  const all = new Set(names);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [name, def] of Object.entries(doc.variables ?? {})) {
      if (!all.has(`$${name}`) && valuesOf(def).some(v => all.has(v))) {
        all.add(`$${name}`);
        grew = true;
      }
    }
  }
  return [...all];
}

/** Which of a variable's theme values is the one being looked at (the resolver's rule, model/resolve.ts pickThemed). */
function themedIndex(list: any[], theme: Theme): number {
  let best = -1, score = -1;
  list.forEach((e, i) => {
    if (!e || typeof e !== 'object' || !('value' in e)) return;
    const cond = Object.entries(e.theme ?? {});
    if (cond.length >= score && cond.every(([k, v]) => theme[k] === v)) {
      best = i;
      score = cond.length;
    }
  });
  return best;
}

// ---------- changing a colour everywhere ----------

/** What a change puts in place of the old: only the top-level layers that differ, and the variables if they do. */
export type ColorChange = {
  roots: [index: number, node: PenNode][];
  variables?: Record<string, VariableDef>;
};

/** Every use of `from` on a layer becomes `to`. */
function onLayers(doc: PenDoc, from: string, to: string): ColorChange['roots'] {
  const out: ColorChange['roots'] = [];
  doc.children.forEach((r, i) => {
    if (!r || typeof r !== 'object' || !usesIn(r).has(from)) return;
    out.push([i, mapNode(r, r.id, false, v => (colorKey(v) === from ? to : v))]);
  });
  return out;
}

/**
 * Puts `to` in place of `from` in the whole design; both are a colour or a '$variable'.
 * - colour to colour: on the layers, and in every variable that holds it
 * - colour to variable, variable to variable: the layers are pointed at the variable (variables keep their values)
 * - variable to colour: the variable's own value changes (the one of the theme being looked at), so its layers follow
 */
export function replaceColor(doc: PenDoc, from: string, to: string, theme: Theme): ColorChange {
  if (from === to) return { roots: [] };
  if (isVar(from) && !isVar(to)) {
    const name = from.slice(1);
    const def = doc.variables?.[name];
    if (!def) return { roots: [] };
    let value: any = to;
    if (Array.isArray(def.value)) {
      const at = themedIndex(def.value, theme);
      value = at < 0 ? [{ value: to }, ...def.value] : def.value.map((e, i) => (i === at ? { ...e, value: to } : e));
    }
    return { roots: [], variables: { ...doc.variables, [name]: { ...def, value } } };
  }
  const change: ColorChange = { roots: onLayers(doc, from, to) };
  if (isVar(to)) return change;
  let vars: Record<string, VariableDef> = doc.variables ?? {};
  for (const name of variablesHolding(doc, from)) {
    const def = doc.variables![name];
    const value = Array.isArray(def.value) ? def.value.map(e => (normalColor(e?.value) === from ? { ...e, value: to } : e)) : to;
    vars = { ...vars, [name]: { ...def, value } };
  }
  if (vars !== doc.variables && Object.keys(vars).length) change.variables = vars;
  return change;
}

function variablesHolding(doc: PenDoc, color: string): string[] {
  return Object.entries(doc.variables ?? {}).filter(([, def]) => isColorVar(def) && valuesOf(def).some(v => normalColor(v) === color)).map(([name]) => name);
}

/** What replaceColor would touch, in the words the dialog needs. */
export function replaceReach(doc: PenDoc, from: string, to: string): { layers: number; variables: string[]; otherThemes: boolean } {
  if (isVar(to)) return { layers: layersUsing(doc, [from]).length, variables: [], otherThemes: false };
  if (isVar(from)) return { layers: layersUsing(doc, withFollowers(doc, [from])).length, variables: [from.slice(1)], otherThemes: Array.isArray(doc.variables?.[from.slice(1)]?.value) && doc.variables![from.slice(1)].value.length > 1 };
  const variables = variablesHolding(doc, from);
  return { layers: layersUsing(doc, [from, ...withFollowers(doc, variables.map(v => `$${v}`))]).length, variables, otherThemes: false };
}

export const layersText = (n: number) => `${n.toLocaleString('en-US')} layer${n === 1 ? '' : 's'}`;

/** One sentence saying what replaceColor will do. */
export function reachText(doc: PenDoc, from: string, to: string): string {
  const { layers, variables, otherThemes } = replaceReach(doc, from, to);
  const n = layersText(layers);
  if (isVar(from) && isVar(to)) return `Changes ${n} from “${from.slice(1)}” to “${to.slice(1)}”.`;
  if (isVar(to)) return `Changes ${n} to your colour “${to.slice(1)}”.`;
  if (isVar(from)) return (layers ? `Changes your colour “${from.slice(1)}” and the ${n} using it.` : `Changes your colour “${from.slice(1)}”. No layers use it yet.`) + (otherThemes ? ' Other themes keep their own.' : '');
  return `Changes ${n}${variables.length === 1 ? ` and your colour “${variables[0]}”` : variables.length ? ` and ${variables.length} of your colours` : ''}.`;
}

/** A new colour variable, with every layer that used the colour pointed at it. */
export function makeVariable(doc: PenDoc, color: string, name: string): ColorChange {
  return { roots: onLayers(doc, color, `$${name}`), variables: { ...doc.variables, [name]: { type: 'color', value: color } } };
}

/** Writes a change into the document being edited (inside the store's `edit`): one undo step. */
export function applyChange(d: PenDoc, change: ColorChange) {
  for (const [i, node] of change.roots) d.children[i] = node;
  if (change.variables) d.variables = change.variables;
}

// ---------- names ----------

const HUES: [number, string][] = [[15, 'red'], [42, 'orange'], [68, 'yellow'], [160, 'green'], [195, 'teal'], [255, 'blue'], [290, 'purple'], [345, 'pink'], [361, 'red']];

/** A plain name for a colour ("dark-blue"), with a number when the design already has one called that. */
export function suggestName(doc: PenDoc, color: string): string {
  const c = parseColor(color);
  let base = 'colour';
  if (c) {
    const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b), d = max - min;
    const light = (max + min) / 510;
    if (d < 18) base = light > 0.95 ? 'white' : light < 0.08 ? 'black' : light > 0.7 ? 'light-gray' : light < 0.3 ? 'dark-gray' : 'gray';
    else {
      const h = (max === c.r ? ((c.g - c.b) / d + 6) % 6 : max === c.g ? (c.b - c.r) / d + 2 : (c.r - c.g) / d + 4) * 60;
      const hue = HUES.find(([to]) => h < to)![1];
      base = light > 0.8 ? `light-${hue}` : light < 0.27 ? `dark-${hue}` : hue;
    }
  }
  let name = base;
  for (let i = 2; doc.variables?.[name]; i++) name = `${base}-${i}`;
  return name;
}

/** A typed variable name made usable: no '$' in front, no ':' (that points into a library). */
export const cleanName = (s: string) => s.trim().replace(/^\$+/, '').replace(/:/g, '-').trim();

// ---------- recent colours ----------

export const RECENT_MAX = 8;

/** The list with this colour in front. Only trying another opacity takes the place of the last one. */
export function pushRecent(list: string[], color: string): string[] {
  const c = normalColor(color);
  if (!c || c === list[0]) return list;
  const rest = list.filter((x, i) => x !== c && !(i === 0 && x.slice(0, 7) === c.slice(0, 7)));
  return [c, ...rest].slice(0, RECENT_MAX);
}
