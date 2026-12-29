// The plan as a Luau script: compact data (JSON in a long string) and the runtime that builds, updates or checks it.
import type { Plan, Rbx, Value } from './plan';
import { PROPS, RUNTIME } from './runtime';
import { cleanPath } from './settings';

export type ScriptOptions = {
  /** build (or update what a former run made), dry (say what would change), check (compare what is there). */
  mode?: 'build' | 'dry' | 'check';
  /** Only this part of layers that are there already. */
  update?: 'all' | 'layout' | 'look' | 'text';
  /** The design's values also where they were changed in Studio. */
  force?: boolean;
  /** Where it goes / what to check. Default: the plan's setting, or where it was found in Studio. */
  into?: string;
  /** A ModuleScript that returns the function, instead of a script that runs it. */
  module?: boolean;
  /** Which design it is: finds it again when it was moved or renamed in Studio. */
  design?: string;
};

const LETTER: Record<string, string> = { color: 'c', udim2: 'd', udim: 'u', vector2: 'v', rect: 'r', font: 'f', colors: 'C', numbers: 'N' };
const index = new Map<string, number>();
PROPS.forEach((p, i) => index.set(p, i + 1));

/** The number of a property in PROPS, by its name, the kind of value it has here, and the object it is on. */
export function propNumber(cls: string, name: string, v: Value): number {
  const kind = Array.isArray(v) ? LETTER[v[0]] : 'p';
  const part = cls === 'UIGradient' || cls === 'UIShadow' || cls === 'UIStroke' ? 'K' : null;
  const order = part ? [part] : ['L', 'K', 'T'];
  for (const c of order) {
    const i = index.get(`${name}:${kind}${c}`);
    if (i) return i;
  }
  throw new Error(`the export does not know the property ${cls}.${name}`);
}

const luaString = (s: string) => `"${s.replace(/[\u0000-\u001f]+/g, ' ').replace(/[\\"]/g, '\\$&')}"`;
const bare = (v: Value): unknown => (Array.isArray(v) ? (v[0] === 'color' ? v[1] : v.slice(1)) : v);

/** Where the plan goes when nothing was said: a ScreenGui named after the frame. */
export const defaultPath = (plan: Plan) => plan.settings.into || `StarterGui.${plan.name.replace(/\./g, ' ').trim() || 'Design'}`;

/** An object's properties as the script keeps them: number, value, number, value. */
export function propList(plan: Plan, r: Rbx): unknown[] {
  const p: unknown[] = [];
  for (const [k, v] of Object.entries(r.props)) {
    // Fitted to the screen: the size and the scale are the FitToScreen script's.
    if (plan.settings.resize === 'fit' && ((r === plan.root && plan.screen && k === 'Size') || (r.id.endsWith('#fit') && k === 'Scale'))) continue;
    p.push(propNumber(r.class, k, v), bare(v));
  }
  return p;
}

export function planData(plan: Plan, o: ScriptOptions = {}): string {
  let order = 0;
  const node = (r: Rbx): unknown => {
    const p = propList(plan, r);
    const kids = r.children.map(node);
    return {
      c: r.class,
      n: r.name,
      k: r.id,
      p,
      ...(r.box ? { b: r.box.map(v => Math.round(v * 10) / 10), o: ++order } : 'Size' in r.props ? { g: 1 } : {}),
      ...(r.loose ? { l: 1 } : {}),
      ...(r.lines && r.box ? { t: r.lines } : {}),
      ...(r.picture ? { i: r.picture } : {}),
      ...(kids.length ? { s: kids } : {}),
    };
  };
  return JSON.stringify({
    name: plan.name,
    design: o.design ?? plan.root.id,
    into: cleanPath(o.into) || defaultPath(plan),
    screen: plan.screen,
    fit: plan.settings.resize === 'fit',
    size: [Math.round(plan.size.w), Math.round(plan.size.h)],
    props: PROPS,
    pictures: Object.fromEntries(plan.pictures.map(p => [p.id, p.name])),
    root: node(plan.root),
  });
}

export function planScript(plan: Plan, o: ScriptOptions = {}): string {
  const data = planData(plan, o);
  let eq = '=';
  while (data.includes(`]${eq}]`)) eq += '=';
  const args = [o.mode === 'dry' ? 'dry = true' : o.mode === 'check' ? 'check = true' : '', o.update && o.update !== 'all' ? `update = "${o.update}"` : '', o.force ? 'force = true' : '', cleanPath(o.into) ? `into = ${luaString(cleanPath(o.into))}` : ''].filter(Boolean).join(', ');
  const title = plan.name.replace(/[\r\n\]]+/g, ' ');
  const head = o.module
    ? `--[=[ "${title}" from Superpencil, for Roblox Studio. Run it from the command bar: print(require(path.to.this:Clone())())\nOptions: { dry = true } only says what would change, { check = true } compares, { update = "layout" or "look" or "text" },\n{ force = true } also where you changed something in Studio, { into = "StarterGui.Name" }. ]=]\n`
    : `--[=[ "${title}" from Superpencil. Paste it into Roblox Studio's command bar (View > Command Bar) and press Enter.\nRunning it again updates what it made: your own objects, scripts and changes stay. ]=]\n`;
  // Without the comments and blank lines, which only cost whoever has to pass the script on. (No line comments at all,
  // also in the runtime behind code: a command bar may join the lines.)
  const runtime = RUNTIME.split('\n').filter(l => l.trim() && !/^\s*--/.test(l)).join('\n');
  return `${head}local DATA = [${eq}[${data}]${eq}]\n${runtime}\n${o.module ? 'return build\n' : `local report = build({ ${args} })\nprint(report)\nreturn report\n`}`;
}
