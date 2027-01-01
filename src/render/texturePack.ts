// The texture library: what there is, without the pictures (textures/list.ts is made by textures/make.mjs). A library
// texture is an ordinary texture fill whose `kind` is the name of a picture: { type: 'texture', kind: 'IconSwords' }.
import { LIST } from '../textures/list';
import { PRESETS } from '../textures/presets';

export type Category = 'Patterns' | 'Halftones' | 'Gradients' | 'Color Meshes' | 'Special FX';
export type Fit = 'tile' | 'cover' | 'contain' | 'stretch';
export type PackTexture = {
  key: string;
  label: string;
  category: Category;
  /** Its place on the sheet of thumbnails of its category. */
  at: number;
  /** The ways it repeats. */
  tile: '' | 'x' | 'y' | 'xy';
  /** How large it is at its normal size, in design units (one that repeats both ways). */
  size: number;
  /** One that does not repeat both ways: how it sits in a layer. One that repeats one way: the side it is strongest on. */
  fit: Fit;
  side: -1 | 0 | 1;
  /** The file was squeezed with a little loss (render/textureFiles.ts undoes what can be undone). */
  lossy: boolean;
  /** It has colours of its own; every other one is drawn in the fill's colour. */
  colored: boolean;
  tags: string;
};

const spaced = (k: string) => k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

export const PACK = new Map<string, PackTexture>();
for (const [category, lines] of Object.entries(LIST) as [Category, string][])
  lines.trim().split('\n').forEach((line, at) => {
    const [key, label, tile, size, place, lossy, tags] = line.split('|');
    PACK.set(key, {
      key, category, at, tags,
      label: label || spaced(key),
      tile: tile as PackTexture['tile'],
      size: Number(size),
      fit: tile === 'x' || tile === 'y' ? 'tile' : ((place || 'tile') as Fit),
      side: place === 'start' ? -1 : place === 'end' ? 1 : 0,
      lossy: lossy === '1',
      colored: category === 'Color Meshes',
    });
  });
export const CATEGORIES = Object.keys(LIST) as Category[];
/** How strong a library texture is unless told otherwise. */
export const PACK_AMOUNT: Record<Category, number> = { Patterns: 0.2, Halftones: 0.35, Gradients: 0.4, 'Special FX': 0.8, 'Color Meshes': 1 };

/** Library textures matching every word (or, when none does, any of them), names before tags. */
export function searchPack(query: string, category?: Category): PackTexture[] {
  const words = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const all = [...PACK.values()].filter(t => !category || t.category === category);
  if (!words.length) return all;
  const scored = all.map(t => {
    const name = ` ${t.label.toLowerCase()} ${t.key.toLowerCase()}`, more = ` ${t.tags.toLowerCase()} ${t.category.toLowerCase()}`;
    let hits = 0, score = 0;
    for (const full of words) {
      // "stripes" finds "stripe" too.
      const w = full.length > 3 ? full.replace(/s$/, '') : full;
      const n = name.includes(' ' + w) ? 4 : name.includes(w) ? 3 : more.includes(' ' + w) ? 2 : more.includes(w) ? 1 : 0;
      if (n) hits++;
      score += n;
    }
    return { t, hits, score };
  });
  const need = scored.some(s => s.hits === words.length) ? words.length : 1;
  return scored.filter(s => s.hits >= need).sort((a, b) => b.hits - a.hits || b.score - a.score).map(s => s.t);
}

// ---------- gradient presets ----------

export type Preset = { name: string; group: string; rotation: number; colors: { color: string; position: number }[] };
/** Gradients to start from. Once used they are ordinary gradients. */
export const GRADIENTS: Preset[] = Object.entries(PRESETS).flatMap(([group, lines]) =>
  lines.trim().split('\n').map(line => {
    const [name, rotation, stops] = line.split('|');
    return { name, group, rotation: Number(rotation), colors: stops.split(',').map(s => ({ color: '#' + s.split(' ')[1], position: Number(s.split(' ')[0]) })) };
  }),
);
export const GRADIENT_GROUPS = Object.keys(PRESETS);
