// The plan as text: every object with its exact property values, for building an interface by hand (or for an AI that
// writes the code itself) without measuring anything.
import type { Plan, Rbx, Value } from './plan';
import { defaultPath } from './luau';
import { ASSET_FONTS } from './fonts';

const n = (v: number) => String(Math.round(v * 10000) / 10000);
/** rbxasset://fonts/families/BuilderSans.json is BuilderSans; fonts that are assets get their name from fonts.ts. */
const fontName = (family: string) => family.match(/([^/]+)\.json$/)?.[1] ?? ASSET_FONTS[family] ?? family;
function show(v: Value): string {
  if (!Array.isArray(v)) return typeof v === 'string' ? (/^[A-Z][A-Za-z]*$/.test(v) ? v : JSON.stringify(v)) : typeof v === 'number' ? n(v) : String(v);
  switch (v[0]) {
    case 'color': return `#${v[1]}`;
    case 'udim2': return `{${n(v[1])},${n(v[2])}},{${n(v[3])},${n(v[4])}}`;
    case 'udim': return `${n(v[1])},${n(v[2])}`;
    case 'vector2': return `${n(v[1])},${n(v[2])}`;
    case 'rect': return v.slice(1).join(',');
    case 'font': return `${fontName(v[1])} ${v[2]}${v[3] ? ' Italic' : ''}`;
    default: return (v.slice(1) as [number, string | number][]).map(([t, c]) => `${n(t)}:${typeof c === 'string' ? '#' + c : n(c)}`).join(' ');
  }
}
/** Not worth a word: the engine's own value, or the same on every object (said once at the top). */
const PLAIN: Record<string, unknown> = { BorderSizePixel: 0, BackgroundTransparency: 0, HorizontalAlignment: 'Left', VerticalAlignment: 'Top', SortOrder: 'LayoutOrder', ScrollBarThickness: 6, ZIndex: 1, ApplyStrokeMode: 'Border', PaddingTop: null };
/** What a copy in a list may differ in and still be the same thing. */
const PLACE = new Set(['Position', 'AnchorPoint', 'LayoutOrder', 'ZIndex']);
const alike = (r: Rbx, top = true): string => JSON.stringify([r.class, top ? '' : r.name, Object.entries(r.props).filter(([k]) => !top || !PLACE.has(k)), r.picture, r.children.map(c => alike(c, false))]);
const words = (r: Rbx, just?: Set<string>) =>
  Object.entries(r.props)
    .filter(([k, v]) => (!just || just.has(k)) && PLAIN[k] !== v && k !== 'Source' && !(k === 'Text' && v === ''))
    .map(([k, v]) => `${k} ${k === 'Text' || k === 'PlaceholderText' ? JSON.stringify(v) : show(v)}`)
    .join(' | ');

export function planSheet(plan: Plan): string {
  const out: string[] = [];
  const line = (r: Rbx, depth: number) => {
    const kids = r.children.filter(c => c.class !== 'LocalScript');
    const small = kids.filter(c => !c.box && !('Size' in c.props) && c.class !== 'ImageLabel');
    const at = r.box ? ` @${r.box.map(v => Math.round(v)).join(',')}` : '';
    out.push(`${'  '.repeat(depth)}${JSON.stringify(r.name)} ${r.class} [${r.id}]${at}: ${words(r)}${r.picture ? ` | picture ${r.picture}` : ''}`);
    for (const c of small) out.push(`${'  '.repeat(depth)}  + ${c.class}: ${words(c)}${c.children.map(g => ` + ${g.class}: ${words(g)}`).join('')}`);
    const seen = new Map<string, string>();
    for (const c of kids) {
      if (small.includes(c)) continue;
      const like = alike(c), first = seen.get(like);
      if (first === undefined) {
        seen.set(like, c.name);
        line(c, depth + 1);
      } else out.push(`${'  '.repeat(depth + 1)}${JSON.stringify(c.name)} ${c.class} [${c.id}]${c.box ? ` @${c.box.map(v => Math.round(v)).join(',')}` : ''}: the same as ${JSON.stringify(first)} above with all in it, but ${words(c, PLACE)}`);
    }
  };
  line(plan.root, 0);
  const how = {
    fit: `Sizes are pixels at the design's size (${plan.size.w} x ${plan.size.h}). FitScale (a UIScale in the root) times everything by ${plan.screen ? 'min(screen width / design width, screen height / design height), and the root is 1/that in scale so it fills the screen' : 'min(screen width / 1920, screen height / 1080)'}.`,
    pixels: 'Sizes are pixels and stay the same on every screen.',
    scale: 'Sizes are fractions of the parent; text is TextScaled.',
  }[plan.settings.resize];
  return [
    `${plan.name}, goes in ${defaultPath(plan)} (ScreenGui: ResetOnSpawn false, ZIndexBehavior Sibling${plan.screen ? ', ScreenInsets None' : ''}). ${how}`,
    'Not repeated below: BorderSizePixel 0; BackgroundTransparency 0, ZIndex 1, HorizontalAlignment Left, VerticalAlignment Top where nothing is said; SortOrder LayoutOrder in every list; ApplyStrokeMode Border on outlines of boxes (those of text say Contextual). @x,y,w,h is where it is in the design, in pixels from the frame\'s corner. TextSize is already converted (Roblox\'s TextSize is the height of a line, not the font size).',
    ...Object.entries(ASSET_FONTS).filter(([id, name]) => out.some(l => l.includes(`FontFace ${name} `)) && id).map(([id, name]) => `FontFace ${name} is Font.new("${id}", weight).`),
    ...out,
  ].join('\n');
}

const RESIZES = { fit: 'grows and shrinks with the screen (a UIScale and a small script)', pixels: 'keeps the same size on every screen', scale: 'fractions of the screen' };
const plural = (c: number, one: string) => `${c} ${one}${c === 1 ? '' : 's'}`;

/** What a frame becomes, in a few lines: what a person or an AI should know before building it. */
export function planSummary(plan: Plan): string {
  const total = Object.values(plan.counts).reduce((a, b) => a + b, 0);
  const waiting = plan.pictures.filter(p => !p.asset);
  const out = [
    `${plan.name}, ${plan.size.w} x ${plan.size.h}, ${plan.screen ? 'a whole screen' : 'a panel'}: ${plural(total, 'object')} (${Object.entries(plan.counts).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${k} ${c}`).join(', ')}).`,
    `Goes in ${defaultPath(plan)}; ${RESIZES[plan.settings.resize]}; ${plan.settings.lists === 'live' && plan.settings.resize !== 'scale' ? 'rows and columns stay lists' : 'everything has a fixed place'}.`,
  ];
  if (plan.skipped) out.push(`${plural(plan.skipped, 'layer')} left out (notes, or set to be left out).`);
  if (plan.pictures.length) out.push(`${plural(plan.pictures.length, 'picture')}, ${waiting.length ? `${waiting.length} not uploaded yet` : 'all uploaded'}:`, ...plan.pictures.map(p => `- ${p.id} "${p.name}" ${p.px.w}x${p.px.h}, ${p.why}, on ${p.keys.slice(0, 4).map(k => '#' + k).join(' ')}${p.keys.length > 4 ? ` and ${p.keys.length - 4} more` : ''}${p.asset ? `: ${p.asset}` : ''}`));
  if (plan.notes.length) out.push('Worth knowing:', ...plan.notes.map(x => `- "${x.name}" [#${x.key}] ${x.text}`));
  return out.join('\n');
}
