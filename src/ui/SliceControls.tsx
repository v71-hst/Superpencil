// 9-slice settings of an image fill, in the paint editor: the picture with four lines to drag. What is outside the
// lines keeps its size when the layer is resized; what is between them stretches.
import React, { useEffect, useRef, useState } from 'react';
import { suggestSlice, pictureUrl } from '../editor/slicePicture';
import { useStore } from '../editor/store';
import { NumberField } from './common';

const W = 216, H = 170;
type Side = 0 | 1 | 2 | 3; // left, top, right, bottom
const NAME = ['Left', 'Top', 'Right', 'Bottom'];

export function SliceControls({ paint, onChange }: { paint: any; onChange: (p: any) => void }) {
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef(paint);
  now.current = paint;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const url = pictureUrl(String(paint.url ?? ''));
  useEffect(() => setFailed(false), [url]);
  const s: number[] = [0, 1, 2, 3].map(i => (typeof paint.slice?.[i] === 'number' ? paint.slice[i] : 0));
  const nat = size?.url === url ? size : null;
  const k = nat ? Math.min(W / nat.w, H / nat.h) : 1;

  const set = (side: Side, v: number) => {
    const cur = now.current;
    const next = [0, 1, 2, 3].map(i => (typeof cur.slice?.[i] === 'number' ? cur.slice[i] : 0));
    const length = nat ? (side % 2 ? nat.h : nat.w) : Infinity;
    // At least one pixel is left between two lines.
    next[side] = Math.max(0, Math.min(Math.round(v), length - 1 - next[(side + 2) % 4]));
    onChange({ ...cur, slice: next });
  };
  const drag = (side: Side) => (e: React.PointerEvent) => {
    if (e.button !== 0 || !nat) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = box.current!.getBoundingClientRect();
      set(side, (side === 0 ? ev.clientX - r.left : side === 1 ? ev.clientY - r.top : side === 2 ? r.right - ev.clientX : r.bottom - ev.clientY) / k);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const again = () =>
    suggestSlice(String(paint.url))
      .then(slice => alive.current && onChange({ ...now.current, slice }))
      .catch(e => useStore.getState().notify(`9-slice: ${e instanceof Error ? e.message : e}`));

  return (
    <div className="slice">
      <div className="slice-stage">
        {failed ? (
          <span className="slice-none">The picture could not be loaded.</span>
        ) : (
          <div ref={box} className="slice-box" style={nat ? { width: nat.w * k, height: nat.h * k } : { width: W, height: 60 }}>
            <img src={url} alt="" draggable={false} onLoad={e => setSize({ url, w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })} onError={() => setFailed(true)} />
            {nat &&
              ([0, 1, 2, 3] as Side[]).map(i => (
                <div key={i} data-slice={NAME[i].toLowerCase()} className={'slice-line ' + (i % 2 ? 'h' : 'v')} title={`${NAME[i]}: drag to where the ${i % 2 ? 'rows' : 'columns'} start to look the same`} style={{ [NAME[i].toLowerCase()]: s[i] * k }} onPointerDown={drag(i)} />
              ))}
          </div>
        )}
      </div>
      <div className="sub-label">Outside the lines keeps its size, the middle stretches.</div>
      <div className="slice-fields">
        {([0, 2, 1, 3] as Side[]).map(i => (
          <NumberField key={i} label={NAME[i][0]} title={`${NAME[i]}, in pixels of the picture`} value={s[i]} min={0} onChange={v => set(i, v)} />
        ))}
      </div>
      <div className="row-flex">
        <NumberField label="Size" suffix="%" title="How big the corners are drawn (SliceScale in Roblox)" value={Math.round((paint.sliceScale ?? 1) * 100)} min={5} max={1000} step={5} onChange={v => onChange({ ...paint, sliceScale: v === 100 ? undefined : v / 100 })} />
        <button className="rp-btn slice-guess" title="Find the lines from the picture" onClick={again}>
          Find for me
        </button>
      </div>
    </div>
  );
}
