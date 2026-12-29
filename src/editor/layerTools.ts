// Quality-of-life actions on layers: copy / paste style, select matching, copy as PNG.
import type { RNode } from '../model/types';
import { applyProps, keySource, useStore } from './store';
import { currentTree } from './tree';
import { inVsCode, request } from './host';
import { renderNodeImage } from '../skia/offscreen';

// ---------- style ----------

/** What "style" means: how a layer looks, not where it is, how big, or what it says. */
const STYLE_KEYS = [
  'fill', 'stroke', 'strokeWidth', 'strokeAlignment', 'strokeDash', 'strokeLinecap', 'strokeLinejoin', 'cornerRadius', 'shape', 'effect', 'opacity', 'blendMode',
  // text
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textAlignVertical', 'textDecoration', 'textTransform',
];
const TEXT_ONLY = new Set(['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'textAlign', 'textAlignVertical', 'textDecoration', 'textTransform']);

type Style = { from: string; props: Record<string, any> };
const STYLE_STORE = 'pen.styleClipboard';

async function saveStyle(s: Style) {
  // In VS Code each design is its own page, so the style is kept by the extension where every design can read it.
  if (inVsCode) await request('styleClipboard', { style: s });
  else {
    try {
      localStorage.setItem(STYLE_STORE, JSON.stringify(s));
    } catch {
      /* not kept */
    }
  }
}

async function loadStyle(): Promise<Style | null> {
  if (inVsCode) return ((await request('styleClipboard', {})) as Style) ?? null;
  try {
    return JSON.parse(localStorage.getItem(STYLE_STORE) ?? 'null');
  } catch {
    return null;
  }
}

/** Ctrl+Alt+C: the first selected layer's fills, strokes, corners, effects, opacity and text style. */
export async function copyStyle() {
  const s = useStore.getState();
  const n = s.selection[0] ? currentTree()?.byKey.get(s.selection[0]) : null;
  if (!n) return s.notify('Select a layer to copy its style');
  const props: Record<string, any> = {};
  for (const k of STYLE_KEYS) if (n.props[k] !== undefined) props[k] = JSON.parse(JSON.stringify(n.props[k]));
  await saveStyle({ from: n.type, props });
  s.notify(`Copied the style of ${n.props.name ?? n.type}`);
}

/** Ctrl+Alt+V: that style onto every selected layer (text styles only onto text; what the source didn't set is cleared). */
export async function pasteStyle() {
  const s = useStore.getState();
  const style = await loadStyle();
  if (!style) return s.notify('Copy a style first (Ctrl+Alt+C)');
  const tree = currentTree();
  const targets = s.selection.filter(k => tree?.byKey.has(k));
  if (!targets.length) return s.notify('Select the layers to paste the style onto');
  s.edit(d => {
    for (const k of targets) {
      const t = tree!.byKey.get(k)!;
      const patch: Record<string, any> = {};
      for (const key of STYLE_KEYS) {
        if (TEXT_ONLY.has(key) && (t.type !== 'text' || style.from !== 'text')) continue;
        // Set what the source had; clear what it didn't (a pasted style is the whole look, not a merge).
        patch[key] = key in style.props ? JSON.parse(JSON.stringify(style.props[key])) : undefined;
      }
      applyProps(d, k, patch);
    }
  });
  s.notify(`Pasted the style onto ${targets.length} layer${targets.length > 1 ? 's' : ''}`);
}

// ---------- select matching ----------

export type MatchKind = 'fill' | 'stroke' | 'font' | 'type' | 'instances';

const same = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Which kinds of matching make sense for this layer. */
export function matchKinds(n: RNode): MatchKind[] {
  const out: MatchKind[] = [];
  if (n.props.fill !== undefined) out.push('fill');
  if (n.props.stroke !== undefined) out.push('stroke');
  if (n.type === 'text') out.push('font');
  if (n.instanceOf || n.props.reusable) out.push('instances');
  out.push('type');
  return out;
}

export const MATCH_LABEL: Record<MatchKind, string> = {
  fill: 'Same fill',
  stroke: 'Same stroke',
  font: 'Same font',
  type: 'Same layer type',
  instances: 'All instances of this component',
};

/** Selects every real layer in the design that matches the first selected one on `kind`. */
export function selectMatching(kind: MatchKind) {
  const s = useStore.getState();
  const tree = currentTree();
  const n = s.selection[0] ? tree?.byKey.get(s.selection[0]) : null;
  if (!n || !tree) return;
  const comp = n.props.reusable ? n.key : n.instanceOf;
  const test = (m: RNode) =>
    kind === 'fill' ? same(m.props.fill, n.props.fill)
    : kind === 'stroke' ? same(m.props.stroke, n.props.stroke) && same(m.props.strokeWidth, n.props.strokeWidth)
    : kind === 'font' ? m.type === 'text' && m.props.fontFamily === n.props.fontFamily && same(m.props.fontSize, n.props.fontSize) && same(m.props.fontWeight, n.props.fontWeight)
    : kind === 'instances' ? !!comp && m.instanceOf === comp
    : m.type === n.type;
  const found: string[] = [];
  const walk = (m: RNode) => {
    // Layers inside instances belong to their component: matching picks the instance, not its insides.
    if (keySource(m.key).kind === 'real' && test(m)) found.push(m.key);
    if (!m.instanceOf) m.children.forEach(walk);
  };
  tree.roots.forEach(walk);
  s.select(found);
  s.notify(`Selected ${found.length} layer${found.length === 1 ? '' : 's'} (${MATCH_LABEL[kind].toLowerCase()})`);
}

// ---------- copy as PNG ----------

/** The first selected layer as a PNG on the clipboard, at twice its size (sharp when pasted into chat or Studio). */
export async function copyAsPng() {
  const s = useStore.getState();
  const key = s.selection[0];
  if (!key) return;
  try {
    const img = await renderNodeImage(key, { scale: 2, maxSize: 4096, format: 'png' });
    let done = false;
    try {
      const blob = await (await fetch(img.dataUrl)).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      done = true;
    } catch {
      /* a VS Code page may not write pictures to the clipboard: the extension does it */
    }
    if (!done && inVsCode) {
      const r: any = await request('clipboardImage', { dataUrl: img.dataUrl });
      if (r?.error) throw new Error(r.error);
      done = true;
    }
    if (!done) throw new Error('the clipboard does not accept pictures here');
    s.notify(`Copied as PNG (${img.width}×${img.height})`);
  } catch (e) {
    s.notify(`Could not copy as PNG: ${e instanceof Error ? e.message : e}`);
  }
}
