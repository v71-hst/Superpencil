// The controls of a texture fill (render/texture.ts) in the paint popover: a picture of every texture to choose from,
// the ones made here and the library's, then only the settings the chosen one has.
import React, { useEffect, useMemo, useState } from 'react';
import { RotateCw, Search, Shuffle } from 'lucide-react';
import { TEXTURES, TEXTURE_KINDS, ownSize, textureFill, textureInfo, textureOf, texturePng, type TextureKind } from '../render/texture';
import { HAS_FILES, sheetUrl } from '../render/textureFiles';
import { CATEGORIES, PACK, searchPack, type Category, type Fit, type PackTexture } from '../render/texturePack';
import { isVarRef, resolveVariable } from '../model/resolve';
import { ColorValue } from './AssetControls';
import { NumberField, Select } from './common';

const thumbs = new Map<string, string>();

/** A small picture of a texture on a middle grey, as a CSS image. */
export function textureThumb(f: any, px = 62): string | null {
  const t = textureOf(f);
  if (!t) return null;
  const strong = { ...f, amount: Math.min(1, Math.max(0.3, t.amount * 1.7)) };
  const key = JSON.stringify([px, t.kind, t.color, t.shade, strong.amount, t.scale, t.weight, t.angle, t.seed, t.center]);
  const known = thumbs.get(key);
  if (known) return known;
  const made = textureFill(strong, px, px, ['#5B6270']);
  if (!made) return null;
  const { picture: p, alpha } = made, base = [0x5b, 0x62, 0x70], data = new Uint8Array(px * px * 4).fill(255);
  for (let y = 0; y < px; y++)
    for (let x = 0; x < px; x++) {
      const at = (n: number, size: number, pixels: number) => (p.tile ? Math.floor((n / size) * pixels) % pixels : Math.min(pixels - 1, Math.floor((n / px) * pixels)));
      const i = (at(y, p.size.h, p.h) * p.w + at(x, p.size.w, p.w)) * 4, a = (p.data[i + 3] / 255) * alpha, o = (y * px + x) * 4;
      for (let c = 0; c < 3; c++) data[o + c] = Math.round(base[c] + (p.data[i + c] - base[c]) * a);
    }
  let s = '';
  for (const b of texturePng({ w: px, h: px, data, tile: false, size: { w: px, h: px } })) s += String.fromCharCode(b);
  const url = `url("data:image/png;base64,${btoa(s)}")`;
  if (thumbs.size > 200) for (const k of thumbs.keys()) if (!k.startsWith('kind:')) { thumbs.delete(k); break; }
  thumbs.set(key, url);
  return url;
}

/** What a texture starts with where the usual settings are not the ones people mean by its name. */
const START: Partial<Record<TextureKind, object>> = { lines: { angle: 45 }, sheen: { angle: 25 } };

/** Another kind for a texture fill: its colours, size and place stay, what belonged to the old kind goes. */
export function withKind(f: any, kind: string): any {
  const { amount, weight, angle, fit, ...rest } = f ?? {};
  const made = { ...rest, type: 'texture', kind, ...START[kind as TextureKind] };
  // Twice as coarse and twice as large as the layer are not the same thing.
  if (f?.kind && ownSize(f) !== ownSize(made)) delete made.scale;
  return made;
}

/** A library texture's place on the sheet of thumbnails (textures/make.mjs: 20 in a row), for a background. */
const ROW = 20;
const rows = Object.fromEntries(CATEGORIES.map(c => [c, Math.ceil([...PACK.values()].filter(t => t.category === c).length / ROW)])) as Record<Category, number>;
function onSheet(t: PackTexture) {
  const down = rows[t.category];
  return { image: `url("${sheetUrl(t.category)}")`, position: `${((t.at % ROW) / (ROW - 1)) * 100}% ${down > 1 ? (Math.floor(t.at / ROW) / (down - 1)) * 100 : 0}%`, size: `${ROW * 100}% ${down * 100}%` };
}

function Slide({ label, value, min, max, step = 1, format, onChange }: { label: string; value: number; min: number; max: number; step?: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="tex-slide">
      <span>{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
      <output>{format(value)}</output>
    </label>
  );
}

const BASICS = 'Basics';
type Shelf = typeof BASICS | Category;

/** Every texture to choose from: one shelf at a time, or whatever the search finds on all of them. */
function Picker({ kind, onPick }: { kind: string; onPick: (kind: string) => void }) {
  const own = PACK.get(kind)?.category ?? BASICS;
  const [shelf, setShelf] = useState<Shelf>(own);
  const [query, setQuery] = useState('');
  // The pictures take a moment each: one after the other, so the popover opens at once.
  const [ready, setReady] = useState(() => TEXTURE_KINDS.filter(k => thumbs.has(thumbKey(k))).length);
  useEffect(() => {
    if (ready >= TEXTURE_KINDS.length) return;
    const wait = setTimeout(() => {
      thumbFor(TEXTURE_KINDS[ready]);
      setReady(ready + 1);
    }, 0);
    return () => clearTimeout(wait);
  }, [ready]);
  const words = query.trim();
  const found = useMemo(() => (words ? searchPack(words) : shelf === BASICS ? [] : searchPack('', shelf)), [words, shelf]);
  const basic = (k: TextureKind) => (
    <button key={k} className={'tex-thumb' + (k === kind ? ' on' : '')} title={TEXTURES[k].label} aria-label={TEXTURES[k].label} aria-pressed={k === kind} style={{ backgroundImage: thumbs.get(thumbKey(k)) }} onClick={() => k !== kind && onPick(k)} />
  );
  const basics = words ? TEXTURE_KINDS.filter(k => words.toLowerCase().split(/\s+/).every(w => `${k} ${TEXTURES[k].label} ${TEXTURES[k].about}`.toLowerCase().includes(w))) : [];
  return (
    <>
      {HAS_FILES && (
        <div className="tex-find">
          <label className="search-box">
            <Search />
            <input placeholder={`Search ${PACK.size + TEXTURE_KINDS.length} textures`} aria-label="Search textures" value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          {!words && <Select value={shelf} options={[BASICS, ...CATEGORIES].map(c => ({ value: c as Shelf, label: c }))} onChange={setShelf} title="Which textures to show" />}
        </div>
      )}
      {!words && shelf === BASICS ? (
        (['Surface', 'Pattern', 'Shading'] as const).map(group => (
          <React.Fragment key={group}>
            <div className="sub-label">{group}</div>
            <div className="tex-grid">{TEXTURE_KINDS.filter(k => TEXTURES[k].group === group).map(basic)}</div>
          </React.Fragment>
        ))
      ) : found.length + basics.length ? (
        <div className="tex-shelf" key={words || shelf} ref={shown}>
          <div className="tex-grid">
            {basics.map(basic)}
            {found.map(t => {
              const s = onSheet(t);
              return <button key={t.key} className={'tex-thumb' + (t.key === kind ? ' on' : '')} title={t.label} aria-label={t.label} aria-pressed={t.key === kind} style={{ backgroundImage: s.image, backgroundPosition: s.position, backgroundSize: s.size }} onClick={() => t.key !== kind && onPick(t.key)} />;
            })}
          </div>
        </div>
      ) : (
        <div className="tex-none">Nothing called “{words}”</div>
      )}
    </>
  );
}

/** Opens a shelf where the chosen texture is. */
const shown = (el: HTMLDivElement | null) => {
  const on = el?.querySelector<HTMLElement>('.tex-thumb.on');
  if (el && on) el.scrollTop += on.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 3;
};

const FITS: Record<Fit, string> = { tile: 'Repeat', cover: 'Fill the layer', contain: 'Fit inside', stretch: 'Stretch' };

export function TextureControls({ paint, onChange, theme }: { paint: any; onChange: (p: any) => void; theme: any }) {
  const t = textureOf(paint);
  if (!t) return null;
  const info = textureInfo(t.kind)!, pack = info.pack;
  const has = (s: (typeof info.uses)[number]) => info.uses.includes(s);
  const put = (more: object) => onChange({ ...paint, ...more });
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const dark = t.kind === 'vignette';
  return (
    <>
      <Picker kind={t.kind} onPick={k => onChange(withKind(paint, k))} />
      <div className="tex-name">
        <b>{info.label}</b>
        {has('seed') && (
          <button className="icon-btn" title="Another one like it" onClick={() => put({ seed: 1 + Math.floor(Math.random() * 9999) })}>
            <Shuffle />
          </button>
        )}
        {pack && (
          <button className="icon-btn" title="Turn it a quarter" onClick={() => put({ angle: (Math.round(t.angle / 90) * 90 + 90) % 360 })}>
            <RotateCw />
          </button>
        )}
      </div>
      <Slide label="Strength" value={t.amount} min={0} max={1} step={0.01} format={percent} onChange={amount => put({ amount })} />
      {has('scale') && <Slide label={info.group === 'Shading' ? 'Reach' : 'Size'} value={t.scale} min={0.25} max={info.group === 'Shading' ? 2 : 4} step={0.05} format={percent} onChange={scale => put({ scale })} />}
      {has('weight') && <Slide label={t.kind === 'dots' ? 'Dot size' : 'Line width'} value={t.weight} min={0.01} max={1} step={0.01} format={percent} onChange={weight => put({ weight })} />}
      {has('fit') && (
        <div className="tex-slide">
          <span>Placed</span>
          <Select value={t.fit} options={(pack?.tile ? (['tile', 'cover', 'stretch'] as Fit[]) : (['cover', 'contain', 'stretch'] as Fit[])).map(v => ({ value: v, label: FITS[v] }))} onChange={fit => put({ fit })} title="How it sits in the layer" />
        </div>
      )}
      {has('center') && (
        <>
          <Slide label="Across" value={t.center.x} min={0} max={1} step={0.01} format={percent} onChange={x => put({ center: { ...t.center, x } })} />
          {t.kind !== 'sheen' && <Slide label="Down" value={t.center.y} min={0} max={1} step={0.01} format={percent} onChange={y => put({ center: { ...t.center, y } })} />}
        </>
      )}
      {has('angle') && !pack &&
        (t.kind === 'wood' || t.kind === 'brushed' ? (
          <label className="tex-slide">
            <span>Upright</span>
            <input type="checkbox" checked={t.angle % 180 >= 45 && t.angle % 180 < 135} onChange={e => put({ angle: e.target.checked ? 90 : 0 })} />
          </label>
        ) : t.kind === 'dots' ? (
          <label className="tex-slide">
            <span>Staggered</span>
            <input type="checkbox" checked={Math.round(t.angle / 45) % 2 === 1} onChange={e => put({ angle: e.target.checked ? 45 : 0 })} />
          </label>
        ) : (
          <NumberField label="∠" value={t.angle} suffix="°" onChange={angle => put({ angle })} title="Angle" />
        ))}
      <div className="tex-colors">
        {!dark && !pack?.colored && (
          <div>
            <div className="sub-label">{has('shade') ? 'Light' : 'Color'}</div>
            <ColorValue value={paint.color ?? '#FFFFFF'} theme={theme} onChange={color => put({ color })} />
          </div>
        )}
        {(dark || has('shade')) && (
          <div>
            <div className="sub-label">{dark ? 'Color' : 'Dark'}</div>
            <ColorValue value={paint.shade ?? '#000000'} theme={theme} onChange={shade => put({ shade })} />
          </div>
        )}
      </div>
    </>
  );
}

/** Large shapes are shown smaller, so a thumbnail holds more than a corner of one. */
const SMALL: Partial<Record<TextureKind, number>> = { camo: 0.3, clouds: 0.35, grid: 0.4, topo: 0.5 };
const plain = (k: TextureKind) => ({ type: 'texture', kind: k, scale: SMALL[k] ?? (TEXTURES[k].group === 'Surface' ? 0.6 : TEXTURES[k].group === 'Pattern' ? 0.7 : 1), ...START[k] });
const ids = new Map<TextureKind, string>();
/** The key its picture is kept under, once it is made. */
const thumbKey = (k: TextureKind) => ids.get(k) ?? '';
function thumbFor(k: TextureKind) {
  const url = textureThumb(plain(k));
  if (!url) return;
  ids.set(k, `kind:${k}`);
  thumbs.set(`kind:${k}`, url);
}

/** The swatch of a texture fill in the design panel, with its variables looked up. */
export function textureSwatch(f: any, doc: any, theme: any): string {
  const pack = PACK.get(f.kind);
  if (pack) {
    const s = onSheet(pack);
    return HAS_FILES ? `${s.image} ${s.position} / ${s.size}` : '#71717a';
  }
  const look = (c: any) => (isVarRef(c) ? resolveVariable(doc, c.slice(1), theme) : c);
  return textureThumb({ ...f, ...(f.color ? { color: look(f.color) } : {}), ...(f.shade ? { shade: look(f.shade) } : {}), scale: Math.min(1, (f.scale ?? 1) * 0.6) }, 36) ?? '#71717a';
}
