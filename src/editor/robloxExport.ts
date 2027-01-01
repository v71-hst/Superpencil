// The Roblox export on the open design: plans a frame (src/roblox/plan.ts), draws the pictures it needs, keeps their
// uploaded ids on the document, and answers the MCP tool. EXPERIMENTAL and only on request: see CLAUDE.md.
import type { RNode } from '../model/types';
import { displayName } from '../model/doc';
import { resolvedProps } from '../layout/layout';
import { buildPlan, MAX_PICTURE, type Picture, type Plan } from '../roblox/plan';
import { planScript, type ScriptOptions } from '../roblox/luau';
import { planModel } from '../roblox/model';
import { planSheet, planSummary } from '../roblox/sheet';
import { texturesOf } from '../render/textureFiles';
import { assetId, type ExportSettings } from '../roblox/settings';
import { getImage } from '../skia/images';
import { layoutOf, skiaTextMeasurer } from '../skia/layoutIndex';
import { loadKit } from '../skia/kit';
import { fontStats, loadBundledFonts } from '../skia/fonts';
import { renderNodeImage } from '../skia/offscreen';
import { makeUrlResolver } from './fileio';
import { agentEdit } from './review';
import { flushEdits } from './host';
import { useStore } from './store';
import { currentTree } from './tree';

type Over = Partial<Record<keyof ExportSettings, unknown>>;
let last: { doc: unknown; root: RNode; assets: number; over: string; plan: Plan } | null = null;

/** Picture files used in a layer and everything in it, as the design writes them. */
function urlsIn(root: RNode): string[] {
  const out = new Set<string>();
  const doc = useStore.getState().doc ?? undefined;
  const visit = (n: RNode) => {
    const f = resolvedProps(n, doc).fill;
    for (const x of Array.isArray(f) ? f : [f]) if (x?.type === 'image' && typeof x.url === 'string' && x.url) out.add(x.url);
    n.children.forEach(visit);
  };
  visit(root);
  return [...out];
}

export async function robloxPlan(key: string, over: Over = {}): Promise<Plan> {
  const ck = await loadKit();
  await loadBundledFonts(ck);
  const root = currentTree()?.byKey.get(key);
  if (!root) throw new Error(`layer "${key}" not found`);
  const resolve = makeUrlResolver(useStore.getState().file?.path ?? null);
  // A 9-slice needs the size of its picture file, so those have to be read first.
  const urls = urlsIn(root).map(resolve);
  await texturesOf(root);
  const loading = () => fontStats().loading || urls.some(u => getImage(u, false).status === 'loading');
  for (const until = performance.now() + 8000; loading() && performance.now() < until; ) await new Promise(r => setTimeout(r, 50));
  const { doc, assetVersion: assets } = useStore.getState();
  const o = JSON.stringify(over);
  // The layer is another object when the theme or the shown state is another.
  const now = currentTree()?.byKey.get(key);
  if (last && last.doc === doc && last.root === now && last.assets === assets && last.over === o) return last.plan;
  const layout = layoutOf(key);
  if (!doc || !layout) throw new Error(`"${displayName(root.props)}" is hidden, so there is nothing to export`);
  const plan = buildPlan({
    layout,
    doc,
    measure: skiaTextMeasurer(),
    settings: over,
    imageSize: url => {
      const g = getImage(resolve(url), false);
      return g.w > 0 && g.h > 0 ? { w: g.w, h: g.h } : null;
    },
  });
  // Pictures and fonts that were still loading change the plan once they are there.
  last = loading() || !now ? null : { doc, root: now, assets, over: o, plan };
  return plan;
}

/** Marks what the script makes, so that a frame moved or renamed in Studio is found again. */
export const designName = (key: string) => `${useStore.getState().file?.name ?? 'design'}#${key}`;

export async function drawPicture(p: Picture): Promise<{ dataUrl: string; width: number; height: number }> {
  if (p.png) return { dataUrl: p.png, width: p.px.w, height: p.px.h };
  const r = await renderNodeImage(p.node.key, { root: p.node, scale: p.px.w / Math.max(1, p.w), maxSize: MAX_PICTURE, waitMs: 15000 });
  if (!r.complete) throw new Error(`"${p.name}": a picture or font in it did not load in time. Try again.`);
  return { dataUrl: r.dataUrl, width: r.width, height: r.height };
}

/** File names for the pictures: readable, and no two the same. */
export function pictureNames(plan: Plan): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const p of plan.pictures) {
    const base = p.name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim() || 'picture';
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    used.add(name.toLowerCase());
    out.set(p.id, `${name}.png`);
  }
  return out;
}

/** Remembers which Roblox image a picture became; an empty id forgets it. Returns the ids it did not understand. */
export function savePictureIds(ids: Record<string, unknown>): string[] {
  const bad: string[] = [];
  const put: [string, string | null][] = [];
  for (const [id, v] of Object.entries(ids)) {
    const a = v === null || v === '' ? null : assetId(v);
    if (v && !a) bad.push(`${id}: ${String(v).slice(0, 80)}`);
    else if (/^[a-z0-9]{1,16}$/.test(id)) put.push([id, a]);
    else bad.push(id);
  }
  if (put.length)
    useStore.getState().edit(d => {
      const now: Record<string, string> = d.robloxImages && typeof d.robloxImages === 'object' && !Array.isArray(d.robloxImages) ? { ...d.robloxImages } : {};
      for (const [id, a] of put) {
        if (a) now[id] = a;
        else delete now[id];
      }
      if (Object.keys(now).length) d.robloxImages = now;
      else delete d.robloxImages;
    });
  return bad;
}

// ---------- for the AI (export_roblox) ----------

export async function robloxForAgent(params: any): Promise<any> {
  const key = String(params.id);
  if (params.uploaded) {
    // Under file names or picture ids, whichever it was given.
    const names = new Map([...pictureNames(await robloxPlan(key, params.settings ?? {}))].map(([id, name]) => [name.toLowerCase(), id]));
    const ids: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(params.uploaded)) {
      // An address has its spaces and accents as %20 and the like.
      let file = k.split(/[\\/]/).pop()!;
      try {
        file = decodeURIComponent(file);
      } catch {
        // a % of its own
      }
      ids[names.get(file.toLowerCase()) ?? k] = v;
    }
    const bad = agentEdit('roblox pictures', () => savePictureIds(ids), () => [key]);
    flushEdits();
    if (bad.length) throw new Error(`these are not Roblox image ids (rbxassetid://123) or not pictures of this design: ${bad.join('; ')}`);
  }
  const plan = await robloxPlan(key, params.settings ?? {});
  const names = pictureNames(plan);
  switch (params.action) {
    case 'sheet':
      return { text: planSheet(plan), summary: planSummary(plan) };
    case 'script':
      return { name: plan.name, code: planScript(plan, { ...(params.script as ScriptOptions), design: designName(key) }), summary: planSummary(plan) };
    case 'model':
      return { name: plan.name, xml: planModel(plan, designName(key)), summary: planSummary(plan) };
    case 'pictures':
      return { name: plan.name, pictures: plan.pictures.map(p => ({ id: p.id, name: p.name, file: names.get(p.id), asset: p.asset, why: p.why, size: `${p.px.w}x${p.px.h}` })) };
    case 'picture': {
      const p = plan.pictures.find(x => x.id === params.picture);
      if (!p) throw new Error(`no picture ${params.picture}: the design changed, ask for the list again`);
      return drawPicture(p);
    }
    default:
      return { summary: planSummary(plan) };
  }
}
