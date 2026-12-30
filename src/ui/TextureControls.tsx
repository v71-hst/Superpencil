// The controls of a texture fill (render/texture.ts) in the paint popover: a picture of every texture to choose from,
// then only the settings the chosen one has.
import React, { useEffect, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { TEXTURES, TEXTURE_KINDS, textureFill, textureOf, texturePng, type TextureKind } from '../render/texture';
import { isVarRef, resolveVariable } from '../model/resolve';
import { ColorValue } from './AssetControls';
import { NumberField } from './common';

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
export function withKind(f: any, kind: TextureKind): any {
  const { amount, weight, angle, ...rest } = f ?? {};
  return { ...rest, type: 'texture', kind, ...START[kind] };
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

export function TextureControls({ paint, onChange, theme }: { paint: any; onChange: (p: any) => void; theme: any }) {
  const t = textureOf(paint);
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
  if (!t) return null;
  const info = TEXTURES[t.kind];
  const has = (s: (typeof info.uses)[number]) => info.uses.includes(s);
  const put = (more: object) => onChange({ ...paint, ...more });
  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const dark = t.kind === 'vignette';
  return (
    <>
      {(['Surface', 'Pattern', 'Shading'] as const).map(group => (
        <React.Fragment key={group}>
          <div className="sub-label">{group}</div>
          <div className="tex-grid">
            {TEXTURE_KINDS.filter(k => TEXTURES[k].group === group).map(k => (
              <button key={k} className={'tex-thumb' + (k === t.kind ? ' on' : '')} title={TEXTURES[k].label} aria-label={TEXTURES[k].label} aria-pressed={k === t.kind} style={{ backgroundImage: thumbs.get(thumbKey(k)) }} onClick={() => k !== t.kind && onChange(withKind(paint, k))} />
            ))}
          </div>
        </React.Fragment>
      ))}
      <div className="tex-name">
        <b>{info.label}</b>
        {has('seed') && (
          <button className="icon-btn" title="Another one like it" onClick={() => put({ seed: 1 + Math.floor(Math.random() * 9999) })}>
            <Shuffle />
          </button>
        )}
      </div>
      <Slide label="Strength" value={t.amount} min={0} max={1} step={0.01} format={percent} onChange={amount => put({ amount })} />
      {has('scale') && <Slide label={info.group === 'Shading' ? 'Reach' : 'Size'} value={t.scale} min={0.25} max={info.group === 'Shading' ? 2 : 4} step={0.05} format={percent} onChange={scale => put({ scale })} />}
      {has('weight') && <Slide label={t.kind === 'dots' ? 'Dot size' : 'Line width'} value={t.weight} min={0.01} max={1} step={0.01} format={percent} onChange={weight => put({ weight })} />}
      {has('center') && (
        <>
          <Slide label="Across" value={t.center.x} min={0} max={1} step={0.01} format={percent} onChange={x => put({ center: { ...t.center, x } })} />
          {t.kind !== 'sheen' && <Slide label="Down" value={t.center.y} min={0} max={1} step={0.01} format={percent} onChange={y => put({ center: { ...t.center, y } })} />}
        </>
      )}
      {has('angle') &&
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
        {!dark && (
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
  const look = (c: any) => (isVarRef(c) ? resolveVariable(doc, c.slice(1), theme) : c);
  return textureThumb({ ...f, ...(f.color ? { color: look(f.color) } : {}), ...(f.shade ? { shade: look(f.shade) } : {}), scale: Math.min(1, (f.scale ?? 1) * 0.6) }, 36) ?? '#71717a';
}
