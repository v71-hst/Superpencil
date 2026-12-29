// The numbers of a shape recipe as fields: corners, what is on the edges, skew, holes and the text itself. Used by the
// design panel (ShapeSection) and by SVG Playground, so a shape is changed the same way in both.
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Expand, Plus, Shapes, Trash2, X } from 'lucide-react';
import type { RNode } from '../model/types';
import { CORNER_STYLES, EDGES, FEATURE_KINDS, FEATURE_NUMBERS, WHOLE_EDGE, holeText, parseShape, posText, readPos, recipeOf, shapeOf, shapeOutline, type Corner, type CornerStyle, type Edge, type Feature, type FeatureKind, type Pos, type Shape } from '../model/shape';
import { addFeature, editShape, newFeature } from '../model/shapeEdit';
import { openPlayground } from '../editor/playground';
import { nodeSize } from '../editor/measure';
import { CheckRow, NumberField, Select, useMenu, type MenuItem } from './common';
import { Section } from './RightPanel';

export const KIND_NAME: Record<FeatureKind, string> = { notch: 'Notch', bump: 'Bump', bite: 'Bite', tab: 'Tab', tail: 'Tail', point: 'Point', slant: 'Slant', wave: 'Wave', zigzag: 'Zigzag', scallop: 'Scallop' };
/** What each one is for, in a few words. */
export const KIND_HELP: Record<FeatureKind, string> = {
  notch: 'A soft dip, for a round button in a bar',
  bump: 'A soft hump, the notch turned over',
  bite: 'Half a circle cut out, as on a ticket',
  tab: 'A tab that stands on the edge, or is cut into it',
  tail: 'The pointer of a speech bubble or tooltip',
  point: 'The whole edge comes to a point, as on an arrow',
  slant: 'The whole edge runs at an angle',
  wave: 'Waves from corner to corner',
  zigzag: 'Teeth, as on a torn receipt',
  scallop: 'A row of small bites, as on a stamp',
};
/** The edge each one is usually on. */
export const KIND_EDGE: Record<FeatureKind, Edge> = { notch: 'top', bump: 'top', bite: 'bottom', tab: 'top', tail: 'bottom', point: 'right', slant: 'bottom', wave: 'bottom', zigzag: 'bottom', scallop: 'bottom' };
const EDGE_NAME: Record<Edge, string> = { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };
const EDGE_ICON = { top: ArrowUp, right: ArrowRight, bottom: ArrowDown, left: ArrowLeft };
const STYLE_NAME: Record<CornerStyle, string> = { round: 'Round', squircle: 'Squircle', concave: 'Concave', cut: 'Cut', step: 'Step', sharp: 'Sharp' };
const PILL = 9999;

type Props = {
  text: string;
  w: number;
  h: number;
  /** The layer's own corner radius, for a recipe that says nothing about its corners. */
  radius?: unknown;
  /** `scrubbing`: a number is being dragged, so the changes belong together as one step. */
  onChange: (text: string, scrubbing?: boolean) => void;
  /** The feature that is picked on the shape. */
  picked?: number | null;
  onPick?: (index: number | null) => void;
};

/** "Add": every feature, and the edge it goes on. */
export function featureMenu(text: string, w: number, h: number, add: (text: string, index: number) => void): MenuItem[] {
  return FEATURE_KINDS.map(kind => ({
    label: KIND_NAME[kind],
    items: EDGES.map(edge => {
      const Icon = EDGE_ICON[edge];
      return { label: EDGE_NAME[edge], icon: <Icon />, onClick: () => putFeature(text, kind, edge, w, h, add) };
    }),
  }));
}
export function putFeature(text: string, kind: FeatureKind, edge: Edge, w: number, h: number, add: (text: string, index: number) => void, at?: Pos) {
  const next = addFeature(text, newFeature(kind, edge, w, h, at));
  add(next, indexOfNew(text, next));
}
/** The new one among the features: writing a recipe puts the same thing on both sides on one line, which can reorder them. */
function indexOfNew(before: string, after: string): number {
  const count = (s: Shape) => s.features.map(f => JSON.stringify(f));
  const old = count(parseShape(before));
  const i = count(parseShape(after)).findIndex(f => {
    const j = old.indexOf(f);
    if (j >= 0) old.splice(j, 1);
    return j < 0;
  });
  return Math.max(0, i);
}

export function ShapeControls({ text, w, h, radius, onChange, picked, onPick }: Props) {
  const s = shapeOf(text);
  const edit = (change: (s: Shape) => void, scrubbing?: boolean) => onChange(editShape(text, change), scrubbing);
  return (
    <div className="shape-ctl">
      <Corners s={s} radius={radius} edit={edit} />
      {s.features.map((f, i) => (
        <FeatureFields key={i} f={f} i={i} s={s} w={w} h={h} radius={radius} edit={edit} on={picked === i} onPick={onPick} />
      ))}
      <Holes s={s} w={w} edit={edit} />
      <Recipe text={text} onChange={onChange} w={w} h={h} radius={radius} />
    </div>
  );
}

type Edit = (change: (s: Shape) => void, scrubbing?: boolean) => void;

function Corners({ s, radius, edit }: { s: Shape; radius: unknown; edit: Edit }) {
  const own = Array.isArray(radius) ? radius.map(Number) : Array(4).fill(typeof radius === 'number' ? radius : 0);
  const now = (s.corners ?? own.map(a => ({ style: 'round', a, b: a }))) as Corner[];
  const size = (c: Corner, i: number) => c.a ?? own[i] ?? 0;
  const same = now.every((c, i) => c.style === now[0].style && size(c, i) === size(now[0], 0) && c.b === now[0].b);
  const [open, setOpen] = useState(!same);
  // Another shape: its corners are shown one by one when they differ.
  useEffect(() => setOpen(!same), [same]);
  const put = (which: number[], change: (c: Corner) => Corner, scrubbing?: boolean) =>
    edit(x => {
      x.corners = now.map((c, i) => (which.includes(i) ? change({ ...c, a: size(c, i), b: c.b ?? size(c, i) }) : { ...c })) as Shape['corners'];
    }, scrubbing);
  const restyle = (v: string) => (c: Corner): Corner => {
    if (v === 'pill') return { style: 'round', a: PILL, b: PILL };
    if (v === 'sharp') return { style: 'sharp', a: 0, b: 0 };
    // A size to start from where the corner had none, or as much as there is room for.
    const none = c.style === 'sharp' || (c.a ?? 0) >= PILL;
    return { style: v as CornerStyle, a: none ? 12 : c.a, b: none ? 12 : c.b };
  };
  const row = (which: number[], arrow?: string) => {
    const c = now[which[0]], a = size(c, which[0]);
    const pill = c.style === 'round' && a >= PILL;
    return (
      <div className="row-flex" key={arrow ?? 'all'}>
        {arrow && <span className="shape-corner">{arrow}</span>}
        <Select
          value={pill ? 'pill' : c.style}
          title="How the corner is made"
          options={[...CORNER_STYLES.map(v => ({ value: v as string, label: STYLE_NAME[v] })), { value: 'pill', label: 'Pill' }]}
          onChange={v => put(which, restyle(v))}
        />
        <NumberField label="Size" value={pill ? undefined : a} display={pill ? 'Full' : undefined} min={0} disabled={c.style === 'sharp' || pill} title="Size of the corner, in pixels" onChange={(v, sc) => put(which, c2 => ({ ...c2, a: v, b: v }), sc)} />
        {!arrow && (
          <button className="icon-btn sm" title="Every corner on its own" onClick={() => setOpen(true)}>
            <Expand />
          </button>
        )}
      </div>
    );
  };
  return (
    <>
      <div className="sub-label shape-sub">
        Corners
        {open && (
          <button className="shape-link" title="Give all four what the first one has" onClick={() => (same ? setOpen(false) : put([0, 1, 2, 3], () => ({ ...now[0], a: size(now[0], 0), b: now[0].b ?? size(now[0], 0) })))}>
            All the same
          </button>
        )}
      </div>
      {open ? ['↖', '↗', '↘', '↙'].map((arrow, i) => row([i], arrow)) : row([0, 1, 2, 3])}
    </>
  );
}

const NAMES: Record<string, string> = { width: 'Width', deep: 'Depth', smooth: 'Smooth', round: 'Round', foot: 'Foot', lean: 'Lean', gap: 'Gap' };
const TITLES: Record<string, string> = {
  smooth: 'How gently it leaves the edge',
  round: 'Rounding of its corners',
  foot: 'Rounding where it meets the edge',
  lean: 'How far the tip leans: below 0 towards the start of the edge',
  gap: 'Space between two of them',
};

function FeatureFields({ f, i, s, w, h, radius, edit, on, onPick }: { f: Feature; i: number; s: Shape; w: number; h: number; radius: unknown; edit: Edit; on: boolean; onPick?: (i: number | null) => void }) {
  const set = (change: (f: Feature) => void, scrubbing?: boolean) => edit(x => change(x.features[i]), scrubbing);
  const has = FEATURE_NUMBERS[f.kind].numbers;
  const placed = !WHOLE_EDGE.has(f.kind) || f.kind === 'point';
  const word = typeof f.at === 'string' ? f.at : null;
  const mid = () => {
    const p = shapeOutline(s, w, h, radius).placed.find(x => x.index === i);
    if (!p) return 0;
    const flat = f.edge === 'top' || f.edge === 'bottom';
    return Math.round(f.kind === 'point' ? p.tip[flat ? 0 : 1] : p.mid[flat ? 0 : 1]);
  };
  const place = word ? mid() : 'pct' in (f.at as object) ? (f.at as { pct: number }).pct : Math.abs((f.at as { px: number }).px);
  const ends = f.kind !== 'point';
  const move = (v: number): Pos => {
    if (word) return { px: Math.max(0, Math.round(v)) };
    const at = f.at as { px: number } | { pct: number };
    return 'pct' in at ? { pct: Math.max(0, Math.min(100, v)) } : { px: at.px < 0 ? -Math.max(1, v) : Math.max(0, v) };
  };
  const field = (k: 'width' | 'deep' | 'smooth' | 'round' | 'foot' | 'lean' | 'gap') => {
    if (!(k in has)) return null;
    const pct = k === 'width' && 'pct' in f.width;
    const value = k === 'width' ? ('pct' in f.width ? f.width.pct : f.width.px) : f[k];
    const label = k === 'deep' && f.out && f.kind !== 'slant' ? 'Height' : k === 'width' && f.kind === 'scallop' ? 'Size' : NAMES[k];
    return (
      <NumberField
        key={k}
        label={label}
        value={value}
        suffix={pct ? '%' : undefined}
        min={k === 'lean' || (k === 'deep' && f.kind === 'slant') ? undefined : 0}
        title={TITLES[k]}
        onChange={(v, sc) =>
          set(x => {
            if (k === 'width') {
              const half = 'px' in x.width && Math.abs(x.deep - x.width.px / 2) < 0.01;
              x.width = pct ? { pct: v } : { px: v };
              if (x.kind === 'bite' && half) x.deep = v / 2;
            } else x[k] = v;
          }, sc)
        }
      />
    );
  };
  return (
    <div className={'shape-feature' + (on ? ' on' : '')} onPointerDown={() => onPick?.(i)}>
      <div className="row-flex">
        <span className="shape-kind">{KIND_NAME[f.kind]}</span>
        <Select value={f.edge} title="The edge it is on" options={EDGES.map(e => ({ value: e, label: EDGE_NAME[e] }))} onChange={v => set(x => (x.edge = v))} />
        <button className="icon-btn sm" title={`Remove the ${f.kind}`} onClick={() => (onPick?.(null), edit(x => x.features.splice(i, 1)))}>
          <Trash2 />
        </button>
      </div>
      {placed && (
        <div className="row-flex">
          <div className="seg shape-seg">
            {(ends ? (['start', 'center', 'end'] as const) : (['center'] as const)).map(v => (
              <button key={v} className={word === v ? 'on' : ''} onClick={() => set(x => (x.at = v))}>
                {v === 'start' ? 'Start' : v === 'end' ? 'End' : 'Centre'}
              </button>
            ))}
          </div>
          <NumberField
            value={place}
            display={word ? String(place) : posText(f.at)}
            style={{ flex: '0 0 62px' }}
            title="Its middle: pixels from the start of the edge (40), from its end (end-40), or a percentage (30%)"
            onText={t => {
              const p = readPos(t);
              if (p) set(x => (x.at = p));
              return true;
            }}
            onChange={v => set(x => (x.at = move(v)))}
          />
        </div>
      )}
      <div className="row2">{(['width', 'deep', 'smooth', 'round', 'foot', 'lean', 'gap'] as const).map(field)}</div>
      {f.kind !== 'slant' && (
        <CheckRow
          checked={f.out}
          label="Sticks out of the box"
          onChange={v =>
            set(x => {
              x.out = v;
              if (x.kind === 'notch' || x.kind === 'bump') x.kind = v ? 'bump' : 'notch';
            })
          }
        />
      )}
    </div>
  );
}

const NEW_HOLES = [
  { label: 'Circle', text: () => 'circle(center, center, 16)' },
  { label: 'Slot', text: (w: number) => `slot(center, center, ${Math.max(8, Math.round(w * 0.4))}, 10)` },
  { label: 'Line of dots', text: () => 'dots(center, 6, gap 8)' },
];

function Holes({ s, w, edit }: { s: Shape; w: number; edit: Edit }) {
  const menu = useMenu();
  return (
    <>
      <div className="row2">
        <NumberField label="Skew" value={s.skew} title="Pushes the top to the right (below 0: to the left), inside the box" onChange={(v, sc) => edit(x => (x.skew = v), sc)} />
        <button className="rp-btn" onClick={e => menu.open({ anchor: e.currentTarget.getBoundingClientRect(), align: 'right', items: NEW_HOLES.map(x => ({ label: x.label, onClick: () => edit(y => void y.holes.push(...parseShape('hole: ' + x.text(w)).holes)) })) })}>
          <Plus /> Hole
        </button>
      </div>
      {s.holes.map((g, i) => (
        <HoleField key={i} text={holeText(g)} onChange={t => edit(x => x.holes.splice(i, 1, ...parseShape('hole: ' + t).holes))} onRemove={() => edit(x => x.holes.splice(i, 1))} />
      ))}
      {menu.node}
    </>
  );
}

function HoleField({ text, onChange, onRemove }: { text: string; onChange: (t: string) => void; onRemove: () => void }) {
  const [now, setNow] = useState(text);
  useEffect(() => setNow(text), [text]);
  const done = () => {
    if (now === text) return;
    // One hole, readable: anything else puts back what was there.
    const p = parseShape('hole: ' + now);
    if (p.problems.length || p.holes.length !== 1) setNow(text);
    else onChange(now);
  };
  return (
    <div className="row-flex">
      <input
        className="text-input shape-hole"
        value={now}
        spellCheck={false}
        title="circle(x, y, size) · slot(x, y, width, height, round 6) · dots(x, size, gap 8)"
        onChange={e => setNow(e.target.value)}
        onBlur={done}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <button className="icon-btn sm" title="Remove the hole" onClick={onRemove}>
        <X />
      </button>
    </div>
  );
}

function Recipe({ text, onChange, w, h, radius }: { text: string; onChange: (t: string) => void; w: number; h: number; radius: unknown }) {
  const [now, setNow] = useState(text);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) setNow(text);
  }, [text, typing]);
  const read = parseShape(now);
  const problems = [...read.problems, ...(read.problems.length ? [] : shapeOutline(read, w, h, radius).problems)];
  return (
    <>
      <div className="sub-label">Recipe</div>
      <textarea
        className="textarea shape-recipe"
        value={now}
        spellCheck={false}
        rows={Math.min(8, Math.max(2, now.split('\n').length))}
        placeholder={'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)'}
        onFocus={() => setTyping(true)}
        onBlur={() => setTyping(false)}
        onKeyDown={e => {
          if (e.key !== 'Escape') return e.stopPropagation();
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.blur();
        }}
        onChange={e => {
          setNow(e.target.value);
          // Half a line is not a mistake yet: the shape changes once the text can be read.
          if (!parseShape(e.target.value).problems.length) onChange(e.target.value);
        }}
      />
      {problems.map(p => (
        <div key={p} className="shape-problem">
          {p}
        </div>
      ))}
    </>
  );
}

/** The design panel's section for a frame or rectangle. */
export function ShapeSection({ n, r, set }: { n: RNode; r: any; set: (changes: Record<string, any>, merge?: string) => void }) {
  const menu = useMenu();
  if (n.type !== 'frame' && n.type !== 'rectangle') return null;
  const text = recipeOf(n.type, r);
  const size = nodeSize(n.key) ?? { w: typeof r.width === 'number' ? r.width : 200, h: typeof r.height === 'number' ? r.height : 100 };
  const add = (e: React.MouseEvent) =>
    menu.open({
      anchor: e.currentTarget.getBoundingClientRect(),
      align: 'right',
      items: [
        { label: 'Pick from the library…', icon: <Shapes />, onClick: () => openPlayground(n.key) },
        { sep: true },
        ...featureMenu(text ?? '', size.w, size.h, t => set({ shape: t })),
      ],
    });
  return (
    <Section
      title="Shape"
      empty={!text}
      extra={
        <>
          {text && (
            <>
              <button className="icon-btn" title="Open in SVG Playground" onClick={() => openPlayground(n.key)}>
                <Shapes />
              </button>
              <button className="icon-btn" title="Back to a plain box" onClick={() => set({ shape: undefined })}>
                <Trash2 />
              </button>
            </>
          )}
          <button className="icon-btn" title="Add a notch, tail, tab, wave…" onClick={add}>
            <Plus />
          </button>
        </>
      }
    >
      {text && <ShapeControls text={text} w={size.w} h={size.h} radius={r.cornerRadius} onChange={(t, sc) => set({ shape: t.trim() || undefined }, sc ? 'scrub-shape' : undefined)} />}
      {menu.node}
    </Section>
  );
}
