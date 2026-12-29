// Dragging a shape by its edges: the handles of every notch, tab, tail and so on, over the shape in SVG Playground and
// over a selected layer on the canvas.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useStore, applyProps } from '../editor/store';
import { currentTree } from '../editor/tree';
import { worldRectOf } from '../editor/ops';
import { recipeOf, shapeOf, shapeOutline } from '../model/shape';
import { pullHandle, shapeHandles, type ShapeHandle } from '../model/shapeEdit';

/** How near, on screen, counts as the middle or the end of an edge. */
const SNAP = 6;
/** Counts the drags, so each is one step back, also when the next one follows at once. */
let drags = 0;

export function ShapeHandles({ text, w, h, radius, x, y, zoom, onChange, onDrag, picked, onPick }: { text: string; w: number; h: number; radius?: unknown; /** Where the box is on screen, and how big a unit is there. */ x: number; y: number; zoom: number; /** `drag` is another word for every drag: its changes belong together. */ onChange: (text: string, drag: string) => void; onDrag?: (on: boolean) => void; picked?: number | null; onPick?: (index: number) => void }) {
  const drag = useRef<{ text: string; w: number; h: number; hd: ShapeHandle; x: number; y: number } | null>(null);
  const o = shapeOutline(shapeOf(text), w, h, radius);
  const S = (px: number, py: number) => [x + px * zoom, y + py * zoom] as const;
  const end = () => {
    if (drag.current) onDrag?.(false);
    drag.current = null;
  };
  return (
    <>
      {o.placed.map(p => {
        const [x1, y1] = S(p.a[0], p.a[1]), [x2, y2] = S(p.b[0], p.b[1]);
        return picked === p.index ? <line key={'l' + p.index} x1={x1} y1={y1} x2={x2} y2={y2} className="shape-span" /> : null;
      })}
      {shapeHandles(o).map(hd => {
        const [cx, cy] = S(hd.x, hd.y);
        const cursor = hd.dir === 'both' ? 'move' : (hd.dir === 'along') !== hd.vertical ? 'ew-resize' : 'ns-resize';
        const handlers = {
          onPointerDown: (e: React.PointerEvent) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            drags++;
            drag.current = { text, w, h, hd, x: e.clientX, y: e.clientY };
            onPick?.(hd.index);
            onDrag?.(true);
          },
          onPointerMove: (e: React.PointerEvent) => {
            const d = drag.current;
            if (!d) return;
            e.stopPropagation();
            // From how it was when the drag began, so nothing adds up. Alt: no snapping.
            onChange(pullHandle(d.text, d.w, d.h, radius, d.hd.index, d.hd.kind, (e.clientX - d.x) / zoom, (e.clientY - d.y) / zoom, e.altKey ? 0 : SNAP / zoom), 'pull' + drags);
          },
          onPointerUp: end,
          onLostPointerCapture: end,
        };
        const name = `${o.placed.find(p => p.index === hd.index)!.feature.kind}: ${hd.kind === 'tip' ? 'depth' : hd.kind === 'place' ? 'place' : 'width'}`;
        return (
          <g key={hd.index + hd.kind} style={{ cursor }} className="shape-handle" data-handle={`${hd.index}-${hd.kind}`} {...handlers}>
            <title>{name}</title>
            {/* Easier to hit than it is to see. */}
            <circle cx={cx} cy={cy} r={11} fill="transparent" />
            {hd.kind === 'tip' || hd.kind === 'place' ? <circle cx={cx} cy={cy} r={4.5} className="path-anchor" style={{ cursor }} /> : <rect x={cx - 4} y={cy - 4} width={8} height={8} rx={1.5} className="path-anchor" style={{ cursor }} />}
          </g>
        );
      })}
    </>
  );
}

/** On the canvas: the handles of the one selected layer that has a shape. */
export function ShapeOverlay() {
  const key = useStore(s => (s.selection.length === 1 && s.tool === 'select' && !s.pathEdit && !s.crop && !s.gradientEdit && !s.editingKey && !s.modal ? s.selection[0] : null));
  const doc = useStore(s => s.doc);
  if (!key || !doc) return null;
  const tree = currentTree();
  const n = tree?.byKey.get(key);
  const text = n && recipeOf(n.type, n.props);
  if (!n || !text) return null;
  // Turned or mirrored, itself or with what it is in: the handles would not be where the shape is.
  for (let p: typeof n | null | undefined = n; p; p = tree!.parent.get(p.key)) if (p.props.rotation || p.props.flipX || p.props.flipY) return null;
  return <LayerHandles nodeKey={key} text={text} radius={n.props.cornerRadius} />;
}

function LayerHandles({ nodeKey, text, radius }: { nodeKey: string; text: string; radius: unknown }) {
  const view = useStore(s => s.view);
  const doc = useStore(s => s.doc);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useLayoutEffect(() => setBox(worldRectOf(nodeKey)), [nodeKey, view, doc]);
  // Too small on screen to tell the handles apart.
  if (!box || box.w * view.zoom < 48 || box.h * view.zoom < 20) return null;
  return (
    <svg className="shape-overlay">
      <ShapeHandles
        text={text}
        w={box.w}
        h={box.h}
        radius={radius}
        x={view.x + box.x * view.zoom}
        y={view.y + box.y * view.zoom}
        zoom={view.zoom}
        picked={picked}
        onPick={setPicked}
        onChange={(t, drag) => useStore.getState().edit(d => applyProps(d, nodeKey, { shape: t }), `shape-${nodeKey}-${drag}`)}
      />
    </svg>
  );
}
