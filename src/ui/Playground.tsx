// SVG Playground: shapes for UI made from a recipe instead of drawn point by point. On the left the library, in the
// middle the shape with handles to drag, on the right its numbers. A shape keeps its notches and corners at any size,
// which the strip under it shows. It covers the whole editor while it is open (store.modal 'playground'; Modals.tsx
// closes it on Escape) and hands the result to the design as a frame with a `shape` (editor/playground.ts).
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Check, Copy, Redo2, Search, Trash2, Undo2 } from 'lucide-react';
import '../styles/playground.css';
import { useStore } from '../editor/store';
import { currentTree } from '../editor/tree';
import { applyDraft, currentDraft, forgetShape, keepDraft, savedShapes, saveShape, shapesInDesign, type Draft, type SavedShape } from '../editor/playground';
import { FEATURE_KINDS, shapeOf, shapeOutline, type FeatureKind } from '../model/shape';
import { editShape, nearestEdge } from '../model/shapeEdit';
import { SHAPE_GROUPS, findPresets, type ShapeGroup } from '../model/shapePresets';
import { copyText } from './ContextMenu';
import { NumberField, Seg, Select, pressable } from './common';
import { KIND_EDGE, KIND_HELP, KIND_NAME, ShapeControls, putFeature } from './ShapeControls';
import { ShapeHandles } from './ShapeHandles';

export function Playground() {
  const open = useStore(s => s.modal === 'playground');
  return open ? <Table /> : null;
}

const MAX = 4000;
const clampSize = (v: number) => Math.max(8, Math.min(MAX, Math.round(v)));

function Table() {
  const [draft, setDraft] = useState<Draft>(currentDraft);
  const [picked, setPicked] = useState<number | null>(null);
  const past = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  /** The change that is still going on: a drag, or a number being scrubbed. It is one step back. */
  const run = useRef<{ key: string; t: number } | null>(null);
  const now = useRef(draft);

  const show = (d: Draft) => {
    now.current = d;
    keepDraft(d);
    setDraft(d);
  };
  const change = (c: Partial<Draft>, going?: string) => {
    const t = Date.now(), r = run.current;
    if (!going || !r || r.key !== going || t - r.t > 1500) past.current = [...past.current.slice(-99), now.current];
    run.current = going ? { key: going, t } : null;
    future.current = [];
    show({ ...now.current, ...c });
  };
  const step = (from: React.MutableRefObject<Draft[]>, to: React.MutableRefObject<Draft[]>) => {
    const d = from.current.pop();
    if (!d) return;
    to.current.push(now.current);
    run.current = null;
    setPicked(null);
    show(d);
  };
  const undo = () => step(past, future), redo = () => step(future, past);
  const take = () => applyDraft(now.current);

  // Before anything else sees the key: VS Code would undo in the design's file, which is not on screen now.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
      const act = mod && k === 'enter' ? take : typing ? null : mod && k === 'z' ? (e.shiftKey ? redo : undo) : mod && k === 'y' ? redo : (k === 'delete' || k === 'backspace') && picked !== null ? removePicked : null;
      if (!act) return;
      e.preventDefault();
      e.stopPropagation();
      // A field being typed in hands over its number first.
      if (typing) t!.blur();
      setTimeout(act);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  const removePicked = () => {
    const i = picked!;
    setPicked(null);
    change({ shape: editShape(now.current.shape, s => s.features.splice(i, 1)) });
  };

  const target = draft.target ? currentTree()?.byKey.get(draft.target) : null;
  // The layer it came from was deleted meanwhile: it is a new shape now.
  useEffect(() => {
    if (draft.target && !target) show({ ...now.current, target: null });
  }, [draft.target, target]);
  /** Something from the library: the whole of it for a new shape, its recipe alone for a layer that has its size already. */
  const pick = (p: { name: string; w: number; h: number; shape: string }) => {
    setPicked(null);
    change(target ? { shape: p.shape } : { name: p.name, w: p.w, h: p.h, shape: p.shape, radius: undefined });
  };
  const add = (kind: FeatureKind, at?: { x: number; y: number }) => {
    const d = now.current;
    const spot = at ? nearestEdge(at.x, at.y, d.w, d.h) : null;
    putFeature(d.shape, kind, spot?.edge ?? KIND_EDGE[kind], d.w, d.h, (shape, i) => {
      change({ shape });
      setPicked(i);
    }, spot?.at);
  };

  return (
    <div className="pg" role="dialog" aria-label="SVG Playground">
      <div className="topbar pg-bar">
        <div className="tb-pill fixed">
          <button className="pg-back" title="Back to the design (Esc)" onClick={() => useStore.setState({ modal: null })}>
            <ArrowLeft strokeWidth={1.75} />
            <span>Design</span>
          </button>
        </div>
        <div className="tb-pill pg-title">
          <span className="pg-name">SVG Playground</span>
          {target && <span className="pg-of">editing {draft.name}</span>}
        </div>
        <div className="tb-pill fixed">
          <button className="tool" title="Undo (Ctrl+Z)" disabled={!past.current.length} onClick={undo}>
            <Undo2 strokeWidth={1.75} />
          </button>
          <button className="tool" title="Redo (Ctrl+Shift+Z)" disabled={!future.current.length} onClick={redo}>
            <Redo2 strokeWidth={1.75} />
          </button>
        </div>
        <span className="tb-space" data-tauri-drag-region="" />
        <button className="tb-present pg-use" title="Ctrl+Enter" onClick={take}>
          <Check strokeWidth={2.5} />
          <span>{target ? 'Update layer' : 'Use in design'}</span>
        </button>
      </div>
      <Library draft={draft} onPick={pick} onAdd={add} />
      <div className="pg-mid">
        <Stage draft={draft} picked={picked} onPicked={setPicked} change={change} onAdd={add} />
        <OtherSizes draft={draft} />
      </div>
      <Numbers draft={draft} picked={picked} onPicked={setPicked} change={change} />
    </div>
  );
}

// ---------- the library ----------

/** A shape drawn into a small box, at the size it is made for. */
export function ShapeThumb({ shape, w, h, bw = 92, bh = 52 }: { shape: string; w: number; h: number; bw?: number; bh?: number }) {
  const o = useMemo(() => shapeOutline(shapeOf(shape), w, h), [shape, w, h]);
  const x = -o.over.left, y = -o.over.top, W = w + o.over.left + o.over.right, H = h + o.over.top + o.over.bottom;
  return (
    <svg className="pg-thumb" viewBox={`${x} ${y} ${W} ${H}`} style={{ width: bw, height: bh }} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <path d={o.d} fillRule="evenodd" />
    </svg>
  );
}

type Tab = 'library' | 'saved';

function Library({ draft, onPick, onAdd }: { draft: Draft; onPick: (p: { name: string; w: number; h: number; shape: string }) => void; onAdd: (kind: FeatureKind) => void }) {
  const [tab, setTab] = useState<Tab>('library');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<ShapeGroup | 'all'>('all');
  const [saved, setSaved] = useState(savedShapes);
  const [used] = useState(() => shapesInDesign());
  // Saving is done on the other side of the screen.
  useEffect(() => {
    const again = () => setSaved(savedShapes());
    window.addEventListener('pen-shape-saved', again);
    return () => window.removeEventListener('pen-shape-saved', again);
  }, []);
  const list = findPresets(query, group === 'all' ? null : group);
  const card = (p: { id: string; name: string; w: number; h: number; shape: string }, onRemove?: () => void) => (
    <div key={p.id} className={'pg-card' + (p.shape === draft.shape ? ' on' : '')} title={p.name} {...pressable(() => onPick(p))} onClick={() => onPick(p)}>
      <span className="pg-pic">
        <ShapeThumb {...p} />
      </span>
      <span className="pg-label">{p.name}</span>
      {onRemove && (
        <button
          className="icon-btn sm pg-forget"
          title={`Remove ${p.name}`}
          onClick={e => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 />
        </button>
      )}
    </div>
  );
  return (
    <div className="island pg-left">
      <div className="pg-tabs">
        <Seg
          value={tab}
          options={[
            { value: 'library', icon: 'Library', title: 'The shapes that come with Superpencil' },
            { value: 'saved', icon: 'Yours', title: 'Shapes you saved, and the ones in this design' },
          ]}
          onChange={setTab}
        />
      </div>
      {tab === 'library' && (
        <div className="pg-find">
          <label className="search-box">
            <Search />
            <input
              placeholder="Search shapes"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
            />
          </label>
          <Select value={group} options={[{ value: 'all', label: 'Every kind' }, ...SHAPE_GROUPS.map(g => ({ value: g.id, label: g.name }))]} onChange={v => setGroup(v as ShapeGroup | 'all')} />
        </div>
      )}
      <div className="pg-scroll">
        {tab === 'library' ? (
          list.length ? (
            <div className="pg-grid">{list.map(p => card(p))}</div>
          ) : (
            <div className="pg-none">No shape is called that. Pick a simple one and add to it below.</div>
          )
        ) : (
          <>
            <div className="pg-head">Saved</div>
            {saved.length ? <div className="pg-grid">{saved.map((p: SavedShape) => card(p, () => setSaved(forgetShape(p.id))))}</div> : <div className="pg-none">Nothing saved yet. The bookmark next to a shape's name keeps it here for every design.</div>}
            <div className="pg-head">In this design</div>
            {used.length ? <div className="pg-grid">{used.map(p => card(p))}</div> : <div className="pg-none">No layer in this design has a shape yet.</div>}
          </>
        )}
      </div>
      <div className="pg-parts">
        <div className="pg-head">Add to an edge</div>
        <div className="pg-chips">
          {FEATURE_KINDS.map(k => (
            <button key={k} className="pg-chip" draggable title={`${KIND_HELP[k]}. Click to add it, or drag it onto an edge.`} onClick={() => onAdd(k)} onDragStart={e => (e.dataTransfer.setData(DRAG, k), (e.dataTransfer.effectAllowed = 'copy'))}>
              {KIND_NAME[k]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
const DRAG = 'application/x-superpencil-feature';

// ---------- the shape ----------

type Change = (c: Partial<Draft>, going?: string) => void;
type Grip = 'right' | 'bottom' | 'corner';

function Stage({ draft, picked, onPicked, change, onAdd }: { draft: Draft; picked: number | null; onPicked: (i: number | null) => void; change: Change; onAdd: (kind: FeatureKind, at: { x: number; y: number }) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [held, setHeld] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  /** The wheel makes the picture bigger or smaller than what fits; a double click puts it back. */
  const [mag, setMag] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setMag(m => Math.max(0.2, Math.min(12, m * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : e.ctrlKey ? 0.004 : 0.0015)))));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  const { w, h, shape, radius } = draft;
  const o = shapeOutline(shapeOf(shape), w, h, radius);
  const pad = Math.max(24, Math.min(90, room.w * 0.12));
  const fit = Math.max(0.02, Math.min(3, (room.w - pad * 2) / w, (room.h - pad * 2) / h));
  // While something is dragged the picture stays at the size it had, or it would shrink away from the pointer.
  const zoom = held ?? fit * mag;
  const x = (room.w - w * zoom) / 2, y = (room.h - h * zoom) / 2;
  const grip = useRef<{ kind: Grip; x: number; y: number; w: number; h: number } | null>(null);
  const grips = useRef(0);
  const letGo = () => {
    grip.current = null;
    setHeld(null);
  };
  const resize = (kind: Grip) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      grips.current++;
      grip.current = { kind, x: e.clientX, y: e.clientY, w, h };
      setHeld(zoom);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const g = grip.current;
      if (!g) return;
      // The shape stays in the middle, so its side moves half as far as its size changes.
      const dx = ((e.clientX - g.x) * 2) / zoom, dy = ((e.clientY - g.y) * 2) / zoom;
      change({ w: g.kind === 'bottom' ? g.w : clampSize(g.w + dx), h: g.kind === 'right' ? g.h : clampSize(g.h + dy) }, 'size' + grips.current);
    },
    onPointerUp: letGo,
    onLostPointerCapture: letGo,
  });
  const drop = (e: React.DragEvent) => {
    setOver(false);
    const kind = e.dataTransfer.getData(DRAG) as FeatureKind;
    if (!(FEATURE_KINDS as readonly string[]).includes(kind)) return;
    e.preventDefault();
    e.stopPropagation();
    const r = ref.current!.getBoundingClientRect();
    onAdd(kind, { x: (e.clientX - r.left - x) / zoom, y: (e.clientY - r.top - y) / zoom });
  };
  return (
    <div
      ref={ref}
      className={'pg-stage' + (over ? ' over' : '')}
      onPointerDown={() => onPicked(null)}
      onDoubleClick={() => setMag(1)}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes(DRAG)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {room.w > 0 && (
        <svg className="pg-svg" width={room.w} height={room.h}>
          <g transform={`translate(${x} ${y}) scale(${zoom})`}>
            <path d={o.d} fillRule="evenodd" className="pg-shape" />
          </g>
          <rect x={x} y={y} width={w * zoom} height={h * zoom} className="pg-box" />
          <g className="pg-grips">
            <rect x={x + w * zoom + 10} y={y + (h * zoom) / 2 - 16} width={5} height={32} rx={2.5} style={{ cursor: 'ew-resize' }} {...resize('right')}>
              <title>Width</title>
            </rect>
            <rect x={x + (w * zoom) / 2 - 16} y={y + h * zoom + 10} width={32} height={5} rx={2.5} style={{ cursor: 'ns-resize' }} {...resize('bottom')}>
              <title>Height</title>
            </rect>
            <rect x={x + w * zoom + 7} y={y + h * zoom + 7} width={10} height={10} rx={3} style={{ cursor: 'nwse-resize' }} {...resize('corner')}>
              <title>Width and height</title>
            </rect>
          </g>
          <ShapeHandles text={shape} w={w} h={h} radius={radius} x={x} y={y} zoom={zoom} picked={picked} onPick={onPicked} onDrag={on => setHeld(on ? zoom : null)} onChange={(t, drag) => change({ shape: t }, drag)} />
        </svg>
      )}
      <div className="pg-size">
        {w} × {h}
      </div>
    </div>
  );
}

/** The same recipe in other boxes: what a path could not do. */
function OtherSizes({ draft }: { draft: Draft }) {
  const { w, h, shape, radius } = draft;
  const ten = (v: number) => clampSize(Math.round(v / 10) * 10);
  const sizes = [
    { w: ten(w * 0.65), h, name: 'Narrower' },
    { w: ten(w * 1.5), h, name: 'Wider' },
    { w, h: ten(h * 1.6), name: 'Taller' },
  ];
  const all = sizes.map(s => ({ ...s, o: shapeOutline(shapeOf(shape), s.w, s.h, radius) }));
  // All at one scale, or they could not be compared.
  const k = Math.min(1, 74 / Math.max(...all.map(s => s.h + s.o.over.top + s.o.over.bottom)), 560 / all.reduce((t, s) => t + s.w + s.o.over.left + s.o.over.right, 0));
  return (
    <div className="island pg-sizes">
      <div className="pg-head">
        At other sizes <span>corners and cut-outs keep their size</span>
      </div>
      <div className="pg-row">
        {all.map(s => {
          const W = s.w + s.o.over.left + s.o.over.right, H = s.h + s.o.over.top + s.o.over.bottom;
          return (
            <figure key={s.name}>
              <svg className="pg-thumb" width={W * k} height={H * k} viewBox={`${-s.o.over.left} ${-s.o.over.top} ${W} ${H}`} aria-hidden>
                <path d={s.o.d} fillRule="evenodd" />
              </svg>
              <figcaption>
                {s.name} <span>{`${s.w} × ${s.h}`}</span>
              </figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  );
}

// ---------- the numbers ----------

function Numbers({ draft, picked, onPicked, change }: { draft: Draft; picked: number | null; onPicked: (i: number | null) => void; change: Change }) {
  const { w, h, shape, radius } = draft;
  const copy = (what: 'svg' | 'path' | 'css') => {
    const o = shapeOutline(shapeOf(shape), w, h, radius);
    const r = (v: number) => Math.round(v * 100) / 100;
    const W = r(w + o.over.left + o.over.right), H = r(h + o.over.top + o.over.bottom);
    const text = what === 'path' ? o.d : what === 'css' ? `clip-path: path("${o.d}");` : `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${r(-o.over.left)} ${r(-o.over.top)} ${W} ${H}"><path d="${o.d}" fill="currentColor"/></svg>`;
    void copyText(text, what === 'svg' ? 'the SVG' : what === 'path' ? 'the path' : 'the CSS');
  };
  return (
    <div className="island pg-right">
      <div className="rp-head">
        <div className="rp-titles">
          <div className="rp-kicker">{draft.target ? 'Shape of a layer' : 'New shape'}</div>
          <input
            value={draft.name}
            title="Rename"
            disabled={!!draft.target}
            onChange={e => change({ name: e.target.value }, 'name')}
            onKeyDown={e => {
              if (e.key !== 'Enter' && e.key !== 'Escape') return;
              e.stopPropagation();
              e.currentTarget.blur();
            }}
          />
        </div>
        <button
          className="icon-btn"
          title="Save this shape for other designs"
          onClick={() => {
            saveShape(draft);
            window.dispatchEvent(new Event('pen-shape-saved'));
          }}
        >
          <Bookmark />
        </button>
      </div>
      <div className="pg-scroll">
        <div className="section">
          <div className="section-head">
            <span>Box</span>
          </div>
          <div className="row2">
            <NumberField label="W" value={w} min={8} max={MAX} title="Width" onChange={(v, sc) => change({ w: clampSize(v) }, sc ? 'w' : undefined)} />
            <NumberField label="H" value={h} min={8} max={MAX} title="Height" onChange={(v, sc) => change({ h: clampSize(v) }, sc ? 'h' : undefined)} />
          </div>
        </div>
        <div className="section">
          <div className="section-head">
            <span>Shape</span>
          </div>
          <ShapeControls text={shape} w={w} h={h} radius={radius} picked={picked} onPick={onPicked} onChange={(t, sc) => change({ shape: t }, sc ? 'number' : undefined)} />
        </div>
        <div className="section">
          <div className="section-head">
            <span>Copy</span>
          </div>
          <div className="pg-copy">
            <button className="rp-btn" title="The shape at this size, as SVG code" onClick={() => copy('svg')}>
              <Copy /> SVG
            </button>
            <button className="rp-btn" title="Only the path's d" onClick={() => copy('path')}>
              <Copy /> Path
            </button>
            <button className="rp-btn" title="As a CSS clip-path, for a box of this size" onClick={() => copy('css')}>
              <Copy /> CSS
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
