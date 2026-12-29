// The plan as a Roblox model file (.rbxmx, XML), to drag or insert into Studio. The objects carry the same marks as the
// ones the script makes, so the script can update them later.
import type { Plan, Rbx, Value } from './plan';
import { propList } from './luau';

const ENUMS: Record<string, Record<string, number>> = {
  AutomaticSize: { None: 0, X: 1, Y: 2, XY: 3 },
  FillDirection: { Horizontal: 0, Vertical: 1 },
  SortOrder: { Name: 0, LayoutOrder: 2 },
  HorizontalAlignment: { Center: 0, Left: 1, Right: 2 },
  VerticalAlignment: { Center: 0, Top: 1, Bottom: 2 },
  HorizontalFlex: { None: 0, Fill: 1, SpaceAround: 2, SpaceBetween: 3, SpaceEvenly: 4 },
  VerticalFlex: { None: 0, Fill: 1, SpaceAround: 2, SpaceBetween: 3, SpaceEvenly: 4 },
  FlexMode: { None: 0, Grow: 1, Shrink: 2, Fill: 3, Custom: 4 },
  AutomaticCanvasSize: { None: 0, X: 1, Y: 2, XY: 3 },
  ScrollingDirection: { X: 1, Y: 2, XY: 4 },
  ScaleType: { Stretch: 0, Slice: 1, Tile: 2, Fit: 3, Crop: 4 },
  Type: { Linear: 0, Radial: 1, Conical: 2, Elliptical: 3 },
  ApplyStrokeMode: { Contextual: 0, Border: 1 },
  BorderStrokePosition: { Outer: 0, Center: 1, Inner: 2 },
  StrokeSizingMode: { FixedSize: 0, ScaledSize: 1 },
  LineJoinMode: { Round: 0, Bevel: 1, Miter: 2 },
  Mode: { Shape: 0, Text: 1 },
  TextXAlignment: { Left: 0, Right: 1, Center: 2 },
  TextYAlignment: { Top: 0, Center: 1, Bottom: 2 },
};
const INTS = new Set(['LayoutOrder', 'ZIndex', 'BorderSizePixel', 'ScrollBarThickness', 'MinTextSize', 'MaxTextSize']);
const WEIGHTS: Record<string, number> = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Heavy: 900 };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const rgb = (h: string) => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

function prop(name: string, v: Value): string {
  const tag = (t: string, inner: string) => `<${t} name="${name}">${inner}</${t}>`;
  if (Array.isArray(v)) {
    switch (v[0]) {
      case 'udim2': return tag('UDim2', `<XS>${v[1]}</XS><XO>${v[2]}</XO><YS>${v[3]}</YS><YO>${v[4]}</YO>`);
      case 'udim': return tag('UDim', `<S>${v[1]}</S><O>${v[2]}</O>`);
      case 'vector2': return tag('Vector2', `<X>${v[1]}</X><Y>${v[2]}</Y>`);
      case 'rect': return tag('Rect2D', `<min><X>${v[1]}</X><Y>${v[2]}</Y></min><max><X>${v[3]}</X><Y>${v[4]}</Y></max>`);
      case 'color': {
        const [r, g, b] = rgb(v[1]);
        return tag('Color3', `<R>${r}</R><G>${g}</G><B>${b}</B>`);
      }
      case 'font': return tag('Font', `<Family><url>${esc(v[1])}</url></Family><Weight>${WEIGHTS[v[2]] ?? 400}</Weight><Style>${v[3] ? 'Italic' : 'Normal'}</Style>`);
      case 'colors': return tag('ColorSequence', (v.slice(1) as [number, string][]).map(([t, c]) => `${t} ${rgb(c).join(' ')} 0 `).join(''));
      case 'numbers': return tag('NumberSequence', (v.slice(1) as [number, number][]).map(([t, n]) => `${t} ${n} 0 `).join(''));
    }
  }
  if (typeof v === 'boolean') return tag('bool', String(v));
  if (typeof v === 'number') return INTS.has(name) ? tag('int', String(Math.round(v))) : tag('float', String(v));
  if (name === 'Image') return tag('Content', v ? `<url>${esc(String(v))}</url>` : '<null></null>');
  if (name === 'Source') return `<ProtectedString name="Source"><![CDATA[${String(v).replace(/]]>/g, ']] >')}]]></ProtectedString>`;
  const e = ENUMS[name];
  if (e) return tag('token', String(e[String(v)] ?? 0));
  return tag('string', esc(String(v)));
}

/** Attributes as the file keeps them: a count, then per attribute its name, a type byte (2 = string) and its value. */
function attributes(list: [string, string][]): string {
  const enc = new TextEncoder();
  const bytes: number[] = [];
  const u32 = (n: number) => bytes.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
  const str = (s: string) => {
    const b = enc.encode(s);
    u32(b.length);
    for (const x of b) bytes.push(x);
  };
  u32(list.length);
  for (const [k, v] of list) {
    str(k);
    bytes.push(2);
    str(v);
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `<BinaryString name="AttributesSerialize">${btoa(bin)}</BinaryString>`;
}

export function planModel(plan: Plan, design = plan.root.id): string {
  let ref = 0;
  // SuperpencilMade: what the object was given, so that the script can tell later what was changed in Studio.
  const item = (r: Rbx, within = '', extra: [string, string][] = []): string =>
    `<Item class="${r.class}" referent="Superpencil${++ref}"><Properties><string name="Name">${esc(r.name)}</string>${attributes([['Superpencil', r.id], ['SuperpencilMade', JSON.stringify({ n: r.name, p: within, v: propList(plan, r) })], ...extra])}${Object.entries(r.props).map(([k, v]) => prop(k, v)).join('')}</Properties>${r.children.map(c => item(c, r.id)).join('')}</Item>`;
  const gui = `<string name="Name">${esc(plan.name)}</string><bool name="ResetOnSpawn">false</bool><token name="ZIndexBehavior">1</token>${plan.screen ? '<token name="ScreenInsets">0</token>' : ''}`;
  return `<roblox version="4"><Item class="ScreenGui" referent="Superpencil0"><Properties>${gui}</Properties>${item(plan.root, '', [['SuperpencilDesign', design]])}</Item></roblox>\n`;
}
