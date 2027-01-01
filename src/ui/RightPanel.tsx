// Right island: the design/properties panel for the current selection.
import { nodeToHtml, nodeToHtmlDocument } from '../export/html';
import { setFrameStatus, sharedStatus, statusTargets, type FrameStatus } from '../editor/frameStatus';
import { ROBLOX_DEVICES, deviceById, setFrameDevice } from '../editor/robloxScreens';
import { currentTree as currentTreeForPanel } from '../editor/tree';
import { nodeToSvg } from '../export/svg';
import { renderNodeImage } from '../skia/offscreen';
import React, { useEffect, useState } from 'react';
import {
  AlignCenterHorizontal,
  ArrowRightLeft,
  AlignCenterVertical,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  LayoutGrid,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronRight,
  Diamond,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  FoldVertical,
  Grid2x2,
  Maximize,
  Minus,
  MoveHorizontal,
  PanelRight,
  Play,
  Plus,
  RotateCw,
  Scan,
  SlidersHorizontal,
  Spline,
  SquareDashed,
  Unlink,
  Variable,
  WrapText,
  Blend,
  Expand,
  Type as TypeIcon,
  ALargeSmall,
  Baseline,
  Crop,
} from 'lucide-react';
import { useStore, applyProps, keySource } from '../editor/store';
import { rightShown } from '../editor/chromeSpace';
import { setDesignPanel } from '../editor/designPanel';
import { useTree, type Tree } from '../editor/tree';
import type { PenDoc, RNode } from '../model/types';
import { deepResolve, isVarRef, resolveVariable } from '../model/resolve';
import { allIds, displayName, indexDoc, locate, newId } from '../model/doc';
import { scaleSubtree } from '../model/scale';
import { dashOf, fillList, parseColor, toHex } from '../render/paint';
import { parseSizing } from '../model/props';
import { align, detachInstance, elFor, goToComponent, parentLayoutOf, removeBackgroundOf, toggleComponent, vectorizeNode, worldRectOf } from '../editor/ops';
import { CheckRow, NumberField, Seg, Select, fmt, layerIconFor, useMenu } from './common';
import { PaintPopover, paintSwatch } from './ColorPicker';
import { withKind } from './TextureControls';
import { isTexture, textureInfo, textureOf } from '../render/texture';
import { texturesOf } from '../render/textureFiles';
import { ICON_NAMES } from './icons';
import { blobToDataUrl, downloadDataUrl } from '../editor/host';
import { ScriptControls, ShaderControls } from './AssetControls';
import { StartPanel } from './StartPanel';
import { makeAutoLayout, selectionSpacing, spaceOut, tidyUp } from '../editor/tidy';
import { AiPenSection, InstanceStateSection, PrototypeSection, StatesSection } from './RightPanelExtras';
import { RobloxLayerSection } from './RobloxExport';
import { ShapeSection } from './ShapeControls';
import { recipeOf, shapeOf } from '../model/shape';
import { exportLayers, useExportJob } from '../editor/exportRun';

type Ctx = {
  n: RNode;
  p: any; // raw (unresolved) props
  r: any; // resolved props
  set: (changes: Record<string, any>, merge?: string) => void;
  theme: any;
};

export function RightPanel() {
  const selection = useStore(s => s.selection);
  const tree = useTree();
  const doc = useStore(s => s.doc);
  const shown = useStore(rightShown);
  if (!tree || !doc) return null;
  if (!shown)
    return (
      <button className="island side-toggle" style={{ right: 12, top: 68, width: 44, height: 44, display: 'grid', placeItems: 'center', borderRadius: 22 }} title="Show the design panel (Ctrl+Shift+\)" onClick={() => setDesignPanel(true)}>
        <PanelRight strokeWidth={1.75} />
      </button>
    );
  // A selected layer can be gone for a moment (deleted, undone, another state shown): what is left counts.
  const nodes = selection.map(k => tree.byKey.get(k)).filter((x): x is RNode => !!x);
  // One panel for both contents, so it rises into place only when it opens and not on every click on a layer.
  return <div className="island right-panel">{nodes.length ? <LayerPanel nodes={nodes} tree={tree} doc={doc} /> : <StartPanel />}</div>;
}

/** The panel's contents for the selected layers; the first one gives its name and values. */
function LayerPanel({ nodes, tree, doc }: { nodes: RNode[]; tree: Tree; doc: PenDoc }) {
  const n = nodes[0];
  const p = n.props;
  // With a mixed selection each section edits only the layers it applies to (font size goes to texts only, ...)
  // and shows the values of the first such layer.
  const ctxOf = (m: RNode, keep: (x: RNode) => boolean = () => true): Ctx => {
    const keys = nodes.filter(keep).map(x => x.key);
    return {
      n: m,
      p: m.props,
      r: Object.fromEntries(Object.entries(m.props).map(([k, v]) => [k, k === 'children' ? v : deepResolve(doc, v, m.theme)])),
      set: (changes, merge) =>
        useStore.getState().edit(d => {
          for (const k of keys) applyProps(d, k, changes);
        }, merge),
      theme: m.theme,
    };
  };
  const ctx = ctxOf(n);
  const set = ctx.set;
  const hasGraphicsT = (x: RNode) => !['group', 'icon', 'icon_font', 'note', 'prompt', 'context', 'script', 'missing_ref', 'line'].includes(x.type);
  const boxStrokeT = (x: RNode) => (hasGraphicsT(x) && x.type !== 'text') || x.type === 'line';
  // Text has an outline of its own; selected together with boxes, the section is about the boxes.
  const strokeT = nodes.some(boxStrokeT) ? boxStrokeT : (x: RNode) => x.type === 'text';
  const iconT = (x: RNode) => x.type === 'icon' || x.type === 'icon_font';
  const textT = (x: RNode) => x.type === 'text';
  const first = (pred: (x: RNode) => boolean) => nodes.find(pred);
  const fillN = first(hasGraphicsT);
  const strokeN = first(strokeT);
  const textN = first(textT);
  const iconN = first(iconT);
  const isFrame = n.type === 'frame';
  const { Icon, cls } = layerIconFor(n);
  const multi = nodes.length > 1;
  const mixed = multi && new Set(nodes.map(x => x.type)).size > 1;
  return (
    <>
      <div className="rp-head">
        <div className="rp-titles">
          <div className="rp-kicker">
            <span className={'layer-icon ' + cls} style={{ margin: 0, width: 'auto' }}>
              <Icon strokeWidth={1.75} />
            </span>
            {multi ? (mixed ? 'Mixed selection' : `${nodes.length} × ${kindLabel(n)}`) : kindLabel(n)}
          </div>
        <input
          key={n.key}
          defaultValue={multi ? `${nodes.length} layers${mixed ? ' (mixed)' : ''}` : displayName(p)}
          disabled={multi}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          onBlur={e => {
            const v = e.target.value.trim();
            if (!multi && v && v !== displayName(p)) set({ name: v });
          }}
          title={multi ? undefined : 'Rename'}
        />
        </div>
        <button
          className="icon-btn"
          title="Present"
          onClick={() => {
            const i = tree.roots.findIndex(x => x.key === (ancestorRoot(tree, n.key) ?? n.key));
            useStore.setState({ presenting: Math.max(0, i) });
          }}
        >
          <Play />
        </button>
        <button className="icon-btn" title="Hide this panel (Ctrl+Shift+\)" onClick={() => setDesignPanel(false)}>
          <PanelRight />
        </button>
      </div>
      <div className="right-scroll">
        <ComponentButtons n={n} />
        {!multi && <StatesSection n={n} />}
        <InstanceStateSection n={n} set={set} />
        <ContextSection {...ctx} />
        <AlignmentSection several={multi} />
        <PositionSection {...ctx} />
        {isFrame || n.type !== 'group' ? <LayoutSection {...ctx} /> : null}
        <AppearanceSection {...ctx} />
        {!multi && <ShapeSection {...ctx} />}
        {!multi && <SlotSection {...ctx} />}
        {!multi && <RobloxScreenSection n={n} p={p} />}
        <StatusSection />
        {n.type === 'script' && (
          <Section title="Script">
            <ScriptControls props={p} theme={n.theme} set={set} />
          </Section>
        )}
        {fillN && <PaintSection {...ctxOf(fillN, hasGraphicsT)} prop="fill" title={mixed ? 'Fill (shapes & text)' : 'Fill'} />}
        {strokeN && <PaintSection {...ctxOf(strokeN, strokeT)} prop="stroke" title={strokeN.type === 'text' ? 'Outline' : 'Stroke'} />}
        {textN && <TypographySection {...ctxOf(textN, textT)} />}
        {iconN && <IconSection {...ctxOf(iconN, iconT)} />}
        {iconN && <PaintSection {...ctxOf(iconN, iconT)} prop="fill" title={mixed ? 'Icon color' : 'Color'} />}
        <EffectsSection {...ctx} />
        <PrototypeSection n={n} set={set} />
        {!multi && <AiPenSection n={n} />}
        <CodeSection n={n} />
        <RobloxLayerSection nodes={nodes} />
        <ExportSection n={n} />
      </div>
    </>
  );
}

const KIND: Record<string, string> = {
  frame: 'Frame',
  group: 'Group',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  line: 'Line',
  path: 'Vector',
  text: 'Text',
  icon: 'Icon',
  icon_font: 'Icon',
  note: 'Note',
  prompt: 'Prompt',
  context: 'Context note',
  script: 'Script',
  browser: 'Web page',
  missing_ref: 'Missing component',
};

/** What a layer is, in words: the small grey line over its name in the panel. */
function kindLabel(n: RNode): string {
  if (n.props.reusable === true) return 'Component';
  if (n.instanceOf) return 'Instance';
  const base = KIND[n.type] ?? n.type.charAt(0).toUpperCase() + n.type.slice(1);
  if (n.type === 'frame') {
    const l = n.props.layout;
    if (l === 'vertical') return 'Frame, in a column';
    if (l === 'none') return 'Frame';
    return 'Frame, in a row';
  }
  return base;
}

function ancestorRoot(tree: ReturnType<typeof useTree>, key: string): string | null {
  let k: string | undefined = key;
  let last: string | null = null;
  while (k && tree) {
    last = k;
    k = tree.parent.get(k)?.key;
  }
  return last;
}

/**
 * With the Scale tool (K): type a factor to scale the layer and everything in it (sizes, text, strokes, radii,
 * effects). The field goes back to 1 afterwards: it is something you apply, not a property of the layer.
 */
function ScaleField({ nodeKey }: { nodeKey: string }) {
  const tool = useStore(s => s.tool);
  const src = keySource(nodeKey);
  if (tool !== 'scale' || src.kind !== 'real') return null;
  return (
    <>
      <div className="sub-label">Scale</div>
      <div className="row2">
        <NumberField
          label="×"
          value={1}
          min={0.01}
          step={0.1}
          title="Scale this layer and everything in it by a factor (2 doubles it)"
          onChange={(v, scrubbing) => {
            if (scrubbing || !isFinite(v) || v <= 0 || v === 1) return;
            useStore.getState().edit(d => {
              const loc = locate(d, src.id);
              if (loc) scaleSubtree(loc.node, v);
            });
          }}
        />
      </div>
    </>
  );
}

export function Section({ title, children, onAdd, extra, collapsible, empty }: { title: string; children?: React.ReactNode; onAdd?: () => void; extra?: React.ReactNode; collapsible?: boolean; empty?: boolean }) {
  const [open, setOpen] = useState(!collapsible);
  return (
    <div className={'section' + (empty || (collapsible && !open) ? ' empty' : '')}>
      <div className="section-head">
        <span>{title}</span>
        <span style={{ display: 'flex', gap: 2 }}>
          {extra}
          {onAdd && (
            <button className="icon-btn" title={`Add ${title.toLowerCase()}`} onClick={onAdd}>
              <Plus />
            </button>
          )}
          {collapsible && (
            <button className="icon-btn" onClick={() => setOpen(!open)}>
              {open ? <ChevronDown /> : <ChevronDown style={{ transform: 'rotate(-90deg)' }} />}
            </button>
          )}
        </span>
      </div>
      {(!collapsible || open) && children}
    </div>
  );
}

function ComponentButtons({ n }: { n: RNode }) {
  const real = keySource(n.key).kind === 'real';
  if (n.instanceOf && real)
    return (
      <div className="row2 rp-top-btn">
        <button className="rp-btn" style={{ gridColumn: '1 / -1' }} title="Change it into another component, in the same place" onClick={() => useStore.setState({ modal: 'swap' })}>
          <ArrowRightLeft /> Swap component
        </button>
        <button className="rp-btn" onClick={() => goToComponent(n.key)}>
          <Diamond /> Go to component
        </button>
        <button className="rp-btn" onClick={() => detachInstance(n.key)}>
          <Unlink /> Detach
        </button>
      </div>
    );
  if (!real) return <div className="rp-top-btn" style={{ color: 'var(--muted)', fontSize: 12 }}>Inside an instance — edits are saved as overrides.</div>;
  return (
    <div className="rp-top-btn">
      <button className="rp-btn" style={{ width: '100%' }} onClick={toggleComponent}>
        <Diamond /> {n.isComponent ? 'Remove Component' : 'Create Component'}
      </button>
    </div>
  );
}

function ContextSection({ p, set }: Ctx) {
  return (
    <Section title="Notes for AI" collapsible>
      <textarea
        className="textarea"
        placeholder="Describe what this layer is for (shared with AI agents)…"
        defaultValue={p.context ?? ''}
        key={p.id}
        onKeyDown={e => e.stopPropagation()}
        onBlur={e => {
          const v = e.target.value;
          if (v !== (p.context ?? '')) set({ context: v || undefined });
        }}
      />
    </Section>
  );
}

/** Several layers: one click for a neat row, column or grid, the space between them, and an auto layout from them. */
function TidyRows() {
  const selection = useStore(s => s.selection);
  const tree = useTree();
  const count = selection.length;
  // Measured once things are still, not on every step of a drag. undefined: not known yet.
  const [gap, setGap] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    const t = setTimeout(() => setGap(selectionSpacing()), 120);
    return () => clearTimeout(t);
  }, [selection, tree]);
  return (
    <>
      <button className="rp-btn" title="Make a neat row, column or grid (Ctrl+Alt+T)" onClick={() => tidyUp()}>
        <LayoutGrid /> Tidy up
      </button>
      <div className="row2">
        <NumberField
          label={<MoveHorizontal />}
          value={gap ?? undefined}
          display={gap === null ? 'Mixed' : undefined}
          min={0}
          title="Space between the layers"
          onChange={(v, s) => tidyUp(v, s ? 'scrub-tidy' : undefined)}
        />
        <div className="seg">
          <button title="Space evenly, side to side" disabled={count < 3} onClick={() => spaceOut('x')}>
            <AlignHorizontalDistributeCenter />
          </button>
          <button title="Space evenly, top to bottom" disabled={count < 3} onClick={() => spaceOut('y')}>
            <AlignVerticalDistributeCenter />
          </button>
        </div>
      </div>
      <button className="rp-btn" title="Put them in a frame that keeps them in place when their size changes (Shift+A)" onClick={makeAutoLayout}>
        <SquareDashed /> Make auto layout
      </button>
    </>
  );
}

function AlignmentSection({ several }: { several: boolean }) {
  return (
    <Section title="Line up">
      <div className="align-row">
        <div className="seg">
          <button title="Align left" onClick={() => align('left')}>
            <AlignStartVertical />
          </button>
          <button title="Align horizontal centers" onClick={() => align('hcenter')}>
            <AlignCenterVertical />
          </button>
          <button title="Align right" onClick={() => align('right')}>
            <AlignEndVertical />
          </button>
        </div>
        <div className="seg">
          <button title="Align top" onClick={() => align('top')}>
            <AlignStartHorizontal />
          </button>
          <button title="Align vertical centers" onClick={() => align('vcenter')}>
            <AlignCenterHorizontal />
          </button>
          <button title="Align bottom" onClick={() => align('bottom')}>
            <AlignEndHorizontal />
          </button>
        </div>
      </div>
      {several && <TidyRows />}
    </Section>
  );
}

function numOrVar(raw: any, resolved: any) {
  return { value: typeof resolved === 'number' ? resolved : undefined, varName: isVarRef(raw) ? raw.slice(1) : undefined };
}

function PositionSection({ n, p, r, set }: Ctx) {
  const inFlex = parentLayoutOf(n.key) !== 'none';
  const absolute = p.layoutPosition === 'absolute';
  const disabled = inFlex && !absolute;
  return (
    <Section title="Position">
      <div className="row2">
        <NumberField label="X" {...numOrVar(p.x, r.x ?? 0)} value={typeof r.x === 'number' ? r.x : 0} disabled={disabled} onChange={(v, s) => set({ x: v }, s ? 'scrub-x' : undefined)} />
        <NumberField label="Y" {...numOrVar(p.y, r.y ?? 0)} value={typeof r.y === 'number' ? r.y : 0} disabled={disabled} onChange={(v, s) => set({ y: v }, s ? 'scrub-y' : undefined)} />
      </div>
      <div className="row2">
        <NumberField label="∟" value={typeof r.rotation === 'number' ? r.rotation : 0} suffix="°" onChange={(v, s) => set({ rotation: v || undefined }, s ? 'scrub-rot' : undefined)} title="Rotation (counter-clockwise)" />
        <div className="seg" style={{ background: 'transparent' }}>
          <button title="Rotate 90°" onClick={() => set({ rotation: (((r.rotation ?? 0) + 90) % 360) || undefined })}>
            <RotateCw />
          </button>
          <button title="Flip vertical" onClick={() => set({ flipY: p.flipY === true ? undefined : true })}>
            <FlipVertical2 />
          </button>
          <button title="Flip horizontal" onClick={() => set({ flipX: p.flipX === true ? undefined : true })}>
            <FlipHorizontal2 />
          </button>
        </div>
      </div>
      {inFlex && <CheckRow checked={absolute} label="Absolute position (ignore auto layout)" onChange={v => set({ layoutPosition: v ? 'absolute' : undefined })} />}
    </Section>
  );
}

function sizeDisplay(raw: any, measured: number | undefined): { value: number | undefined; display?: string } {
  const s = parseSizing(raw);
  if (s.mode === 'fixed') return { value: s.px };
  const label = s.mode === 'fill' ? 'Fill' : 'Hug';
  return { value: measured, display: measured !== undefined ? `${fmt(measured, 1)} (${label})` : label };
}

function LayoutSection({ n, p, r, set }: Ctx) {
  const isFrame = n.type === 'frame';
  const isText = n.type === 'text';
  const layout = isFrame ? (p.layout === 'none' || p.layout === 'vertical' ? p.layout : r.layout === 'none' || r.layout === 'vertical' ? r.layout : 'horizontal') : 'none';
  const wr = worldRectOf(n.key);
  const parentFlex = parentLayoutOf(n.key) !== 'none';
  const growth = p.textGrowth ?? 'auto';
  const sizeText = (axis: 'width' | 'height') => (text: string) => {
    const t = text.trim().toLowerCase();
    if (t === 'fill' || t === 'fill_container') return set({ [axis]: 'fill_container' }), true;
    if (t === 'hug' || t === 'fit' || t === 'fit_content' || t === 'auto') return set({ [axis]: 'fit_content' }), true;
    return false;
  };
  const W = sizeDisplay(p.width, wr?.w);
  const H = sizeDisplay(p.height, wr?.h);
  const setSize = (axis: 'width' | 'height', v: number, scrub?: boolean) => {
    const ch: any = { [axis]: v };
    if (isText && growth === 'auto') ch.textGrowth = axis === 'width' ? 'fixed-width' : 'fixed-width-height';
    if (isText && growth === 'fixed-width' && axis === 'height') ch.textGrowth = 'fixed-width-height';
    set(ch, scrub ? 'scrub-' + axis : undefined);
  };
  const pad = p.padding;
  const padArr: number[] | null = Array.isArray(r.padding) ? (r.padding.length === 2 ? [r.padding[0], r.padding[1], r.padding[0], r.padding[1]] : r.padding) : null;
  const [padOpen, setPadOpen] = useState(Array.isArray(pad));
  return (
    <Section
      title="Layout"
      extra={
        isFrame && layout === 'none' ? (
          <button className="icon-btn" title="Add auto layout" onClick={() => set({ layout: 'vertical' })}>
            <SquareDashed />
          </button>
        ) : undefined
      }
    >
      {isFrame && (
        <Seg
          value={layout}
          onChange={v => set({ layout: v === 'horizontal' && p.layout === undefined ? undefined : v })}
          options={[
            { value: 'none', icon: <Grid2x2 />, title: 'Freeform (no auto layout)' },
            { value: 'vertical', icon: <ArrowDownToLine />, title: 'Vertical auto layout' },
            { value: 'horizontal', icon: <ArrowRightToLine />, title: 'Horizontal auto layout' },
          ]}
        />
      )}
      {isFrame && layout !== 'none' && (
        <>
          <div className="row2">
            <NumberField label={<MoveHorizontal />} {...numOrVar(p.gap, r.gap)} value={typeof r.gap === 'number' ? r.gap : 0} min={0} onChange={(v, s) => set({ gap: v || undefined }, s ? 'scrub-gap' : undefined)} title="Gap" />
            {!padOpen ? (
              <div className="row-flex">
                <NumberField label={<Scan />} value={typeof r.padding === 'number' ? r.padding : padArr ? padArr[0] : 0} display={padArr ? 'Mixed' : undefined} min={0} onChange={(v, s) => set({ padding: v || undefined }, s ? 'scrub-pad' : undefined)} title="Padding" />
                <button className="icon-btn sm" title="Padding per side" onClick={() => setPadOpen(true)}>
                  <Expand />
                </button>
              </div>
            ) : (
              <button className="icon-btn sm" style={{ justifySelf: 'end' }} title="Uniform padding" onClick={() => setPadOpen(false)}>
                <FoldVertical />
              </button>
            )}
          </div>
          {padOpen && (
            <div className="row2">
              {(['Top', 'Right', 'Bottom', 'Left'] as const).map((side, i) => (
                <NumberField
                  key={side}
                  label={side[0]}
                  value={padArr ? padArr[i] : typeof r.padding === 'number' ? r.padding : 0}
                  min={0}
                  title={`Padding ${side.toLowerCase()}`}
                  onChange={(v, s) => {
                    const cur = padArr ? [...padArr] : Array(4).fill(typeof r.padding === 'number' ? r.padding : 0);
                    cur[i] = v;
                    set({ padding: cur }, s ? 'scrub-pad' + i : undefined);
                  }}
                />
              ))}
            </div>
          )}
          <div className="row2">
            <Select
              value={p.justifyContent ?? 'start'}
              title="Distribution along the main axis"
              options={[
                { value: 'start', label: 'Start' },
                { value: 'center', label: 'Center' },
                { value: 'end', label: 'End' },
                { value: 'space_between', label: 'Space between' },
                { value: 'space_around', label: 'Space around' },
              ]}
              onChange={v => set({ justifyContent: v === 'start' ? undefined : v })}
            />
            <Select
              value={p.alignItems ?? 'start'}
              title="Alignment on the cross axis"
              options={[
                { value: 'start', label: layout === 'vertical' ? 'Left' : 'Top' },
                { value: 'center', label: 'Center' },
                { value: 'end', label: layout === 'vertical' ? 'Right' : 'Bottom' },
              ]}
              onChange={v => set({ alignItems: v === 'start' ? undefined : v })}
            />
          </div>
        </>
      )}
      {n.type !== 'group' && (
        <>
          <div className="sub-label">Dimensions</div>
          <div className="row2">
            <NumberField label="W" {...W} disabled={isText && growth === 'auto' && false} onText={sizeText('width')} min={0} onChange={(v, s) => setSize('width', v, s)} />
            <NumberField label="H" {...H} disabled={isText && growth !== 'fixed-width-height'} onText={sizeText('height')} min={0} onChange={(v, s) => setSize('height', v, s)} />
          </div>
          <div className="row2">
            {parentFlex || p.width === 'fill_container' ? (
              <CheckRow checked={parseSizing(p.width).mode === 'fill'} label="Fill width" onChange={v => set({ width: v ? 'fill_container' : Math.round(wr?.w ?? 100) })} />
            ) : isFrame && layout !== 'none' ? (
              <CheckRow checked={parseSizing(p.width).mode === 'fit'} label="Fit width to content" onChange={v => set({ width: v ? 'fit_content' : Math.round(wr?.w ?? 100) })} />
            ) : (
              <CheckRow checked={false} label="Fill width" onChange={v => v && set({ width: 'fill_container' })} />
            )}
            {parentFlex || p.height === 'fill_container' ? (
              <CheckRow checked={parseSizing(p.height).mode === 'fill'} label="Fill height" onChange={v => set({ height: v ? 'fill_container' : Math.round(wr?.h ?? 100) })} />
            ) : isFrame && layout !== 'none' ? (
              <CheckRow checked={parseSizing(p.height).mode === 'fit'} label="Fit height to content" onChange={v => set({ height: v ? 'fit_content' : Math.round(wr?.h ?? 100) })} />
            ) : (
              <CheckRow checked={false} label="Fill height" onChange={v => v && set({ height: 'fill_container' })} />
            )}
          </div>
          <ScaleField nodeKey={n.key} />
          {isText && (
            <>
              <div className="sub-label">Resizing</div>
              <Seg
                value={growth}
                onChange={v => {
                  if (v === 'auto') set({ textGrowth: undefined, width: undefined, height: undefined });
                  else if (v === 'fixed-width') set({ textGrowth: v, width: p.width ?? Math.round(wr?.w ?? 100), height: undefined });
                  else set({ textGrowth: v, width: p.width ?? Math.round(wr?.w ?? 100), height: p.height ?? Math.round(wr?.h ?? 20) });
                }}
                options={[
                  { value: 'auto', icon: <ArrowRightToLine />, title: 'Auto width' },
                  { value: 'fixed-width', icon: <WrapText />, title: 'Auto height (fixed width)' },
                  { value: 'fixed-width-height', icon: <Maximize />, title: 'Fixed size' },
                ]}
              />
            </>
          )}
        </>
      )}
    </Section>
  );
}

/**
 * Component slots (pen.dev's `slot: string[]` on a frame): a place inside a component that each instance fills with
 * its own content. On a frame of a component: mark it as a slot and name the components suggested for it. On the
 * slot inside an instance: put components in (they become that instance's children of the slot), or clear it.
 */
/** Top-level frames: mark them out of date or up to date (frameStatus.ts); the canvas outlines them red or green. */
function StatusSection() {
  const selection = useStore(s => s.selection);
  useStore(s => s.doc);
  const targets = statusTargets(selection, true);
  if (!targets.length) return null;
  const now = sharedStatus(targets);
  const opts: { value: FrameStatus | null; label: string; title: string }[] = [
    { value: null, label: 'None', title: 'No status' },
    { value: 'outdated', label: 'Out of date', title: 'Out of date: has to follow the new design (Alt+R)' },
    { value: 'current', label: 'Up to date', title: 'Up to date with the design (Alt+G)' },
  ];
  return (
    <Section title="Status">
      <div className="seg status-seg">
        {opts.map(o => (
          <button key={o.label} className={now === o.value ? 'on' : ''} title={o.title} onClick={() => setFrameStatus(targets, o.value)}>
            <span>
              {o.value && <span className={'status-dot ' + o.value} />}
              {o.label}
            </span>
          </button>
        ))}
      </div>
    </Section>
  );
}

/** Top-level frames: size it like a Roblox screen (and show what Roblox's UI covers on it). */
function RobloxScreenSection({ n, p }: { n: RNode; p: any }) {
  const tree = useStore.getState().doc ? currentTreeForPanel() : null;
  if (n.type !== 'frame' || tree?.parent.get(n.key) || keySource(n.key).kind !== 'real') return null;
  const dev = deviceById(p.robloxDevice);
  const portrait = !!p.robloxPortrait;
  return (
    <Section title="Roblox screen">
      <div className="row2">
        <Select
          value={(dev?.id ?? 'none') as string}
          options={[{ value: 'none', label: 'Not a device' }, ...ROBLOX_DEVICES.map(d => ({ value: d.id, label: `${d.name} · ${portrait ? `${d.h}×${d.w}` : `${d.w}×${d.h}`}` }))]}
          onChange={v => setFrameDevice(n.key, v === 'none' ? null : v, portrait)}
          style={{ width: '100%' }}
        />
        <button className="rp-btn" disabled={!dev} title="Turn between landscape and portrait" onClick={() => dev && setFrameDevice(n.key, dev.id, !portrait)}>
          {portrait ? 'Portrait' : 'Landscape'}
        </button>
      </div>
      {dev && <div className="hint">Shaded on the canvas: what Roblox's top bar{dev.left || dev.bottom ? ' and the device' : ''} cover. Keep buttons and text out of it (a ScreenGui does that by default).</div>}
    </Section>
  );
}

function SlotSection({ n, r, set }: Ctx) {
  const doc = useStore(s => s.doc);
  const menu = useMenu();
  if (n.type !== 'frame' || !doc) return null;
  const idx = indexDoc(doc);
  const isSlot = Array.isArray(r.slot);
  const suggested: string[] = isSlot ? r.slot.filter((x: any) => typeof x === 'string') : [];
  const comps = idx.components.filter(c => c.id !== n.key);
  const nameOf = (id: string) => displayName(idx.byId.get(id) ?? ({ id, type: 'frame' } as any));
  const src = keySource(n.key);
  if (src.kind === 'virtual') {
    if (!isSlot) return null;
    // What this instance has put in the slot so far (not the component's own default children).
    const inst = idx.byId.get(src.instanceId);
    const mine: any[] = inst?.descendants?.[src.path]?.children ?? [];
    const add = (compId: string) => set({ children: [...mine, { type: 'ref', id: newId(allIds(doc)), ref: compId }] });
    return (
      <Section title="Slot">
        <div className="hint">This is a slot: what you put here belongs to this instance only.</div>
        {suggested.map(id => (
          <button key={id} className="rp-btn" onClick={() => add(id)}>
            <Plus /> {nameOf(id)}
          </button>
        ))}
        <div className="row2">
          <button className="rp-btn" disabled={!comps.length} onClick={e => menu.open({ anchor: (e.currentTarget as HTMLElement).getBoundingClientRect(), items: comps.map(c => ({ label: displayName(c), onClick: () => add(c.id) })) })}>
            Add component…
          </button>
          <button className="rp-btn" disabled={!mine.length} onClick={() => set({ children: undefined })}>
            Clear ({mine.length})
          </button>
        </div>
        {menu.node}
      </Section>
    );
  }
  // A document frame: offered inside components, and wherever the flag is already set.
  const inComponent = (() => {
    for (let k: string | undefined = n.key; k; k = idx.parentOf.get(k)?.id) if (idx.byId.get(k)?.reusable) return true;
    return false;
  })();
  if (!inComponent && !isSlot) return null;
  return (
    <Section title="Slot">
      <CheckRow checked={isSlot} label="Slot (instances fill this frame with their own content)" onChange={v => set({ slot: v ? [] : undefined })} />
      {isSlot && (
        <>
          <div className="sub-label">Suggested components</div>
          {suggested.map(id => (
            <div key={id} className="row-flex">
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nameOf(id)}</span>
              <button className="icon-btn sm" title="Remove" onClick={() => set({ slot: suggested.filter(x => x !== id) })}>
                <Minus />
              </button>
            </div>
          ))}
          <button
            className="rp-btn"
            disabled={!comps.filter(c => !suggested.includes(c.id)).length}
            onClick={e => menu.open({ anchor: (e.currentTarget as HTMLElement).getBoundingClientRect(), items: comps.filter(c => !suggested.includes(c.id)).map(c => ({ label: displayName(c), onClick: () => set({ slot: [...suggested, c.id] }) })) })}
          >
            <Plus /> Suggest a component
          </button>
        </>
      )}
      {menu.node}
    </Section>
  );
}

function AppearanceSection({ n, p, r, set }: Ctx) {
  const radius = r.cornerRadius;
  const perCorner = Array.isArray(radius);
  const [open, setOpen] = useState(perCorner);
  // A shape with corners of its own does not look at the layer's radius (its fields are in the Shape section).
  const recipe = recipeOf(n.type, r);
  const hasRadius = ['frame', 'rectangle', 'polygon', 'browser'].includes(n.type) && !(recipe && shapeOf(recipe).corners);
  return (
    <Section title="Look">
      <div className="row-flex">
        <NumberField label={<Blend />} value={Math.round((typeof r.opacity === 'number' ? r.opacity : 1) * 100)} suffix="%" min={0} max={100} title="Opacity" onChange={(v, s) => set({ opacity: v >= 100 ? undefined : v / 100 }, s ? 'scrub-op' : undefined)} />
        {hasRadius && (
          <>
            <NumberField
              label={<SquareDashed />}
              {...numOrVar(p.cornerRadius, radius)}
              value={perCorner ? radius[0] : typeof radius === 'number' ? radius : 0}
              display={perCorner ? 'Mixed' : undefined}
              min={0}
              title="Corner radius"
              onChange={(v, s) => set({ cornerRadius: v || undefined }, s ? 'scrub-rad' : undefined)}
            />
            <button className={'icon-btn sm' + (open ? ' on' : '')} title="Independent corners" onClick={() => setOpen(!open)}>
              <Expand />
            </button>
          </>
        )}
      </div>
      {hasRadius && open && (
        <div className="row2">
          {['↖', '↗', '↘', '↙'].map((lbl, i) => (
            <NumberField
              key={i}
              label={lbl}
              value={perCorner ? radius[i] : typeof radius === 'number' ? radius : 0}
              min={0}
              onChange={(v, s) => {
                const cur = perCorner ? [...radius] : Array(4).fill(typeof radius === 'number' ? radius : 0);
                cur[i] = v;
                set({ cornerRadius: cur }, s ? 'scrub-rad' + i : undefined);
              }}
            />
          ))}
        </div>
      )}
      {n.type === 'frame' && <CheckRow checked={r.clip === true} label="Clip content (hide what spills out)" onChange={v => set({ clip: v || undefined })} />}
      {['rectangle', 'ellipse', 'polygon', 'path', 'frame'].includes(n.type) && (
        <CheckRow checked={r.mask === true} label="Use as mask (clips the layers above it)" onChange={v => set({ mask: v || undefined })} />
      )}
      {n.type === 'ellipse' && (
        <>
          <div className="sub-label">Ellipse</div>
          <div className="row2">
            <NumberField label="⟳" value={r.startAngle ?? 0} suffix="°" title="Start angle" onChange={(v, s) => set({ startAngle: v || undefined }, s ? 'scrub-sa' : undefined)} />
            <NumberField label="◔" value={r.sweepAngle ?? 360} suffix="°" min={-360} max={360} title="Sweep" onChange={(v, s) => set({ sweepAngle: v === 360 ? undefined : v }, s ? 'scrub-sw' : undefined)} />
          </div>
          <div className="row2">
            <NumberField label="◎" value={Math.round((r.innerRadius ?? 0) * 100)} suffix="%" min={0} max={100} title="Inner radius" onChange={(v, s) => set({ innerRadius: v ? v / 100 : undefined }, s ? 'scrub-ir' : undefined)} />
          </div>
        </>
      )}
      {n.type === 'polygon' && (
        <div className="row2">
          <NumberField label="#" value={r.polygonCount ?? 3} min={3} max={60} title="Sides" onChange={(v, s) => set({ polygonCount: Math.round(v) }, s ? 'scrub-pc' : undefined)} />
        </div>
      )}
    </Section>
  );
}

// ---------- fill / stroke ----------

function strokeParts(p: any) {
  const s = p.stroke;
  if (s && typeof s === 'object' && !Array.isArray(s) && ('thickness' in s || 'align' in s || ('fill' in s && !s.type))) {
    return { fills: fillList(s.fill), width: p.strokeWidth ?? s.thickness, align: p.strokeAlignment ?? s.align, legacy: true };
  }
  return { fills: fillList(s), width: p.strokeWidth, align: p.strokeAlignment, legacy: false };
}

const WIDE = { gridColumn: '1 / -1' };
/** Solid, dashed or dotted, and the lengths: a field for the dash and one for the gap, or one for a longer pattern. */
function DashControls({ p, set, width }: { p: any; set: Ctx['set']; width: number }) {
  const dash = dashOf(p.strokeDash);
  const dotted = !!dash && dash.length === 2 && dash[0] === 0 && p.strokeLinecap === 'round';
  const kind = !dash ? 'solid' : dotted ? 'dotted' : 'dashed';
  const w = Math.max(1, width);
  const pick = (k: string) => {
    if (k === kind) return;
    const cap = k === 'dotted' ? 'round' : dotted ? undefined : p.strokeLinecap;
    set({ strokeDash: k === 'solid' ? undefined : k === 'dotted' ? [0, w * 2] : [w >= 3 ? w * 2 : w * 3, w >= 3 ? w : w * 2], strokeLinecap: cap });
  };
  // "6, 4, 1, 4" in either field sets the whole pattern.
  const pattern = (text: string) => {
    const list = text.trim().split(/[\s,]+/).map(Number);
    if (list.length < 2 || !dashOf(list)) return false;
    set({ strokeDash: list });
    return true;
  };
  const at = (i: number, v: number, scrub?: boolean) => {
    const next = dash!.map((x, j) => (j === i ? v : x));
    // Without a gap it would be solid, and the fields gone while typing.
    if (dashOf(next)) set({ strokeDash: next }, scrub ? 'scrub-dash' : undefined);
  };
  return (
    <div className="row2">
      <div className="sub-label" style={dash ? undefined : WIDE}>Style</div>
      {dash && <div className="sub-label">{dotted ? 'Spacing' : dash.length > 2 ? 'Pattern' : 'Dash, gap'}</div>}
      <Select value={kind} style={dash ? undefined : WIDE} options={[{ value: 'solid', label: 'Solid' }, { value: 'dashed', label: 'Dashed' }, { value: 'dotted', label: 'Dotted' }]} onChange={pick} />
      {!dash ? null : dash.length > 2 ? (
        <NumberField value={undefined} display={dash.map(fmt).join(', ')} title="Dash, gap, dash, gap …" onText={pattern} onChange={() => {}} />
      ) : (
        <div className="row-flex">
          {!dotted && <NumberField value={dash[0]} min={0} title="Dash length (or a pattern: 6, 4, 1, 4)" onText={pattern} onChange={(v, s) => at(0, v, s)} />}
          <NumberField value={dash[1]} min={0.5} title={dotted ? 'From one dot to the next' : 'Gap length'} onText={pattern} onChange={(v, s) => at(1, v, s)} />
        </div>
      )}
    </div>
  );
}

function PaintSection({ n, p, set, theme, prop, title }: Ctx & { prop: 'fill' | 'stroke'; title: string }) {
  const doc = useStore(s => s.doc)!;
  const [editing, setEditing] = useState<{ i: number; anchor: DOMRect } | null>(null);
  const vmenu = useMenu();
  const sp = prop === 'stroke' ? strokeParts(p) : null;
  const list: any[] = sp ? sp.fills : fillList(p.fill);
  const write = (next: any[], merge?: string) => {
    const value = next.length === 0 ? undefined : next.length === 1 && !Array.isArray(prop === 'fill' ? p.fill : p.stroke) ? next[0] : next;
    if (sp?.legacy) set({ stroke: value, strokeWidth: sp.width ?? 1, strokeAlignment: sp.align === 'inside' ? 'inner' : sp.align === 'outside' ? 'outer' : sp.align }, merge);
    else set({ [prop]: value }, merge);
  };
  const add = () => {
    const def = prop === 'fill' ? (n.type === 'text' ? '#000000' : '#D9D9D9') : '#000000';
    const next = [...list, def];
    if (prop === 'stroke' && !list.length && p.strokeWidth === undefined) set({ stroke: def, strokeWidth: n.type === 'text' ? 2 : 1 });
    else write(next);
  };
  const enabled = (f: any) => !(typeof f === 'object' && f.enabled === false);
  const label = (f: any) => {
    const v = typeof f === 'string' ? f : f.type === 'color' ? f.color : null;
    if (v !== null) return isVarRef(v) ? v.slice(1) : null;
    if (f.type === 'gradient') return (f.gradientType ?? 'linear').replace(/^./, (c: string) => c.toUpperCase());
    if (f.type === 'image') return Array.isArray(f.slice) ? '9-slice picture' : 'Image';
    if (f.type === 'mesh_gradient') return 'Mesh gradient';
    if (f.type === 'shader') return 'Shader';
    if (isTexture(f)) return textureInfo(f.kind)!.label;
    return f.type;
  };
  const strokeWidth = sp?.width;
  const perSide = strokeWidth && typeof strokeWidth === 'object';
  // Sharp corners on letters grow spikes, so their outline is round unless it says otherwise.
  const usualJoin = n.type === 'text' ? 'round' : 'miter';
  // Letters have no loose ends, unless they are dashed.
  const ends = n.type !== 'text' || !!dashOf(p.strokeDash);
  return (
    <Section title={title} onAdd={add} empty={!list.length}>
      {list
        .map((f, i) => ({ f, i }))
        .reverse()
        .map(({ f, i }) => {
          const solid = typeof f === 'string' || f.type === 'color';
          const raw = typeof f === 'string' ? f : f.color;
          const isVar = solid && isVarRef(raw);
          const resolved = solid ? (isVar ? resolveVariable(doc, raw.slice(1), theme) : raw) : null;
          const rgba = resolved ? parseColor(resolved) : null;
          const opacity = solid ? Math.round((rgba?.a ?? 1) * 100) : Math.round((textureOf(f)?.amount ?? f.opacity ?? 1) * 100);
          return (
            <div className="paint-row" key={i}>
              <div className="paint-main">
                <button className="swatch swatch-btn" onClick={e => setEditing({ i, anchor: (e.currentTarget as HTMLElement).getBoundingClientRect() })}>
                  <i style={{ background: paintSwatch(f, doc, theme) }} />
                </button>
                <span className="paint-label">
                  {solid && !isVar ? (
                    <input
                      key={raw}
                      defaultValue={toHex({ ...(rgba ?? { r: 0, g: 0, b: 0, a: 1 }), a: 1 }).slice(1)}
                      onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      onBlur={e => {
                        const c = parseColor('#' + e.target.value.replace('#', ''));
                        if (!c) return;
                        const hex = toHex({ ...c, a: rgba?.a ?? 1 });
                        write(list.map((x, j) => (j === i ? (typeof x === 'string' ? hex : { ...x, color: hex }) : x)));
                      }}
                    />
                  ) : (
                    label(f)
                  )}
                </span>
                {isVar ? (
                  <span className="var-chip" title={`Bound to $${raw.slice(1)}`}>
                    <Variable />
                  </span>
                ) : (
                  <span className="paint-opacity">
                    <input
                      key={opacity}
                      defaultValue={opacity}
                      onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      onBlur={e => {
                        const v = Math.max(0, Math.min(100, parseFloat(e.target.value)));
                        if (!isFinite(v) || v === opacity) return;
                        if (solid && rgba) {
                          const hex = toHex({ ...rgba, a: v / 100 });
                          write(list.map((x, j) => (j === i ? (typeof x === 'string' ? hex : { ...x, color: hex }) : x)));
                        } else write(list.map((x, j) => (j === i ? { ...x, [isTexture(x) ? 'amount' : 'opacity']: v / 100 } : x)));
                      }}
                    />
                    %
                  </span>
                )}
              </div>
              {prop === 'fill' && typeof f === 'object' && f.type === 'image' && f.url && !Array.isArray(f.slice) && (
                <button className={'icon-btn' + (f.transform ? ' on' : '')} title={f.transform ? 'Edit crop' : 'Crop'} onClick={() => useStore.setState({ crop: { key: n.key, index: i } })}>
                  <Crop />
                </button>
              )}
              {prop === 'fill' && typeof f === 'object' && f.type === 'image' && f.url && (
                <button
                  className="icon-btn"
                  title="Remove background, or trace to vectors"
                  onClick={e =>
                    vmenu.open({
                      anchor: (e.currentTarget as HTMLElement).getBoundingClientRect(),
                      align: 'right',
                      items: [
                        { label: 'Remove background', onClick: () => runRemoveBg(n.key, i, {}) },
                        { label: 'Remove background, keep enclosed areas', onClick: () => runRemoveBg(n.key, i, { inner: false }) },
                        { sep: true },
                        { label: 'Vectorize as logo (2 colors)', onClick: () => runVectorize(n.key, { colors: 2, detail: 0.6 }) },
                        { label: 'Vectorize as illustration (8 colors)', onClick: () => runVectorize(n.key, { colors: 8, detail: 0.5 }) },
                        { label: 'Vectorize detailed (24 colors)', onClick: () => runVectorize(n.key, { colors: 24, detail: 0.9 }) },
                      ],
                    })
                  }
                >
                  <Spline />
                </button>
              )}
              <button
                className="icon-btn"
                title={enabled(f) ? 'Hide' : 'Show'}
                onClick={() =>
                  write(
                    list.map((x, j) => {
                      if (j !== i) return x;
                      const obj = typeof x === 'string' ? { type: 'color', color: x } : { ...x };
                      if (obj.enabled === false) delete obj.enabled;
                      else obj.enabled = false;
                      return obj;
                    }),
                  )
                }
              >
                {enabled(f) ? <Eye /> : <EyeOff />}
              </button>
              <button className="icon-btn" title="Remove" onClick={() => write(list.filter((_, j) => j !== i))}>
                <Minus />
              </button>
            </div>
          );
        })}
      {prop === 'stroke' && list.length > 0 && (
        <>
          <div className="row2" style={{ marginTop: 2 }}>
            <div className="sub-label">Position</div>
            <div className="sub-label">Weight</div>
            <Select
              value={(sp!.align === 'inside' ? 'inner' : sp!.align === 'outside' ? 'outer' : sp!.align) ?? (n.type === 'text' ? 'outer' : n.type === 'ellipse' || n.type === 'path' || n.type === 'line' ? 'center' : 'inner')}
              options={[
                { value: 'inner', label: 'Inside' },
                { value: 'center', label: 'Center' },
                { value: 'outer', label: 'Outside' },
              ]}
              onChange={v => set({ strokeAlignment: v })}
            />
            <NumberField
              label="W"
              value={perSide ? strokeWidth.top : typeof strokeWidth === 'number' ? strokeWidth : 1}
              display={perSide ? 'Mixed' : undefined}
              min={0}
              step={0.5}
              onChange={(v, s) => set({ strokeWidth: v }, s ? 'scrub-sw' : undefined)}
            />
          </div>
          <DashControls p={p} set={set} width={perSide ? Math.max(0, ...Object.values(strokeWidth as Record<string, number>)) : typeof strokeWidth === 'number' ? strokeWidth : 1} />
          <div className="row2">
            <div className="sub-label" style={ends ? undefined : WIDE}>Join</div>
            {ends && <div className="sub-label">Cap</div>}
            <Select style={ends ? undefined : WIDE} value={p.strokeLinejoin ?? usualJoin} options={[{ value: 'miter', label: 'Miter' }, { value: 'round', label: 'Round' }, { value: 'bevel', label: 'Bevel' }]} onChange={v => set({ strokeLinejoin: v === usualJoin ? undefined : v })} />
            {ends && <Select value={p.strokeLinecap ?? 'butt'} options={[{ value: 'butt', label: 'Butt' }, { value: 'round', label: 'Round' }, { value: 'square', label: 'Square' }]} onChange={v => set({ strokeLinecap: v === 'butt' ? undefined : v })} />}
          </div>
        </>
      )}
      {vmenu.node}
      {editing && list[editing.i] !== undefined && (
        <PaintPopover
          anchor={editing.anchor}
          paint={list[editing.i]}
          theme={theme}
          allowImage={prop === 'fill'}
          target={prop === 'fill' ? { key: n.key, index: editing.i } : undefined}
          onTexture={() => {
            // Over the colour that was there; one that already lies over something is swapped.
            const texture = withKind({}, 'paper'), i = editing.i;
            if (i > 0) return write(list.map((x, j) => (j === i ? texture : x)));
            write([list[0], texture, ...list.slice(1)]);
            setEditing({ ...editing, i: 1 });
          }}
          onClose={() => setEditing(null)}
          onChange={np => write(list.map((x, j) => (j === editing.i ? np : x)), `paint-${prop}-${editing.i}`)}
        />
      )}
    </Section>
  );
}

function runRemoveBg(key: string, index: number, opts: { inner?: boolean }) {
  const notify = useStore.getState().notify;
  notify('Removing the background…');
  removeBackgroundOf(key, { ...opts, index })
    .then(r => notify(`Background removed (${Math.round(r.removed * 100)}% of the picture). Undo brings the original back.`))
    .catch(e => notify(`Remove background: ${e instanceof Error ? e.message : e}`));
}

function runVectorize(key: string, opts: { colors: number; detail: number }) {
  const notify = useStore.getState().notify;
  notify('Tracing image…');
  vectorizeNode(key, opts)
    .then(r => notify(`Vectorized into ${r.paths} editable path${r.paths === 1 ? '' : 's'}`))
    .catch(e => notify(`Vectorize failed: ${e instanceof Error ? e.message : e}`));
}

// ---------- typography ----------

const FONTS = [
  'Inter',
  'Roboto',
  'Roboto Condensed',
  'Roboto Mono',
  'Open Sans',
  'Lato',
  'Montserrat',
  'Poppins',
  'Source Sans 3',
  'Oswald',
  'Raleway',
  'Nunito',
  'Ubuntu',
  'Merriweather',
  'Playfair Display',
  'Rubik',
  'Work Sans',
  'DM Sans',
  'Manrope',
  'Space Grotesk',
  'IBM Plex Sans',
  'IBM Plex Mono',
  'JetBrains Mono',
  'Geist',
  'Barlow',
  'Barlow Condensed',
  'Bebas Neue',
  'Orbitron',
  'Rajdhani',
  'Share Tech Mono',
  'Exo 2',
  'Titillium Web',
];
const WEIGHTS = [
  { value: '100', label: 'Thin' },
  { value: '200', label: 'Extra Light' },
  { value: '300', label: 'Light' },
  { value: 'normal', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semi Bold' },
  { value: '700', label: 'Bold' },
  { value: '800', label: 'Extra Bold' },
  { value: '900', label: 'Black' },
];

function weightKey(w: any): string {
  const s = String(w ?? 'normal');
  if (s === '400' || s === 'regular') return 'normal';
  if (s === 'bold') return '700';
  return s;
}

function TypographySection({ p, r, set }: Ctx) {
  const usedFonts = FONTS;
  return (
    <Section title="Text">
      <div className="field">
        <input
          list="pen-fonts"
          key={String(p.fontFamily)}
          defaultValue={isVarRef(p.fontFamily) ? p.fontFamily : r.fontFamily ?? 'Inter'}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          onBlur={e => e.target.value.trim() && e.target.value !== (p.fontFamily ?? 'Inter') && set({ fontFamily: e.target.value.trim() })}
          style={{ paddingLeft: 8 }}
        />
        <datalist id="pen-fonts">
          {usedFonts.map(f => (
            <option key={f} value={f} />
          ))}
        </datalist>
      </div>
      <div className="row2">
        <Select value={weightKey(r.fontWeight)} options={WEIGHTS} onChange={v => set({ fontWeight: v === 'normal' ? undefined : v })} />
        <NumberField label={<ALargeSmall />} {...numOrVar(p.fontSize, r.fontSize)} value={typeof r.fontSize === 'number' ? r.fontSize : 14} min={1} onChange={(v, s) => set({ fontSize: v }, s ? 'scrub-fs' : undefined)} title="Font size" />
      </div>
      <div className="row2">
        <div className="sub-label">Line height</div>
        <div className="sub-label">Letter spacing</div>
        <NumberField
          label={<Baseline />}
          value={typeof r.lineHeight === 'number' ? r.lineHeight : undefined}
          display={typeof r.lineHeight === 'number' ? undefined : 'Auto'}
          step={0.05}
          min={0}
          onText={t => (t.trim().toLowerCase() === 'auto' || t.trim() === '' ? (set({ lineHeight: undefined }), true) : false)}
          onChange={(v, s) => set({ lineHeight: v || undefined }, s ? 'scrub-lh' : undefined)}
          title="Line height (× font size)"
        />
        <NumberField label="|A|" value={typeof r.letterSpacing === 'number' ? r.letterSpacing : 0} suffix="px" step={0.1} onChange={(v, s) => set({ letterSpacing: v || undefined }, s ? 'scrub-ls' : undefined)} title="Letter spacing" />
      </div>
      <div className="row2">
        <div className="sub-label">Horizontal</div>
        <div className="sub-label">Vertical</div>
        <Seg
          value={p.textAlign ?? 'left'}
          onChange={v => set({ textAlign: v === 'left' ? undefined : v })}
          options={[
            { value: 'left', icon: <AlignLeft />, title: 'Left' },
            { value: 'center', icon: <AlignCenter />, title: 'Center' },
            { value: 'right', icon: <AlignRight />, title: 'Right' },
            { value: 'justify', icon: <AlignJustify />, title: 'Justify' },
          ]}
        />
        <Seg
          value={p.textAlignVertical ?? 'top'}
          onChange={v => set({ textAlignVertical: v === 'top' ? undefined : v })}
          options={[
            { value: 'top', icon: <ArrowUpToLine />, title: 'Top' },
            { value: 'middle', icon: <AlignCenterHorizontal />, title: 'Middle' },
            { value: 'bottom', icon: <ArrowDownToLine />, title: 'Bottom' },
          ]}
        />
      </div>
      <div className="row-flex">
        <button className={'icon-btn' + (p.fontStyle === 'italic' ? ' on' : '')} title="Italic" onClick={() => set({ fontStyle: p.fontStyle === 'italic' ? undefined : 'italic' })}>
          <i style={{ fontFamily: 'serif', fontSize: 13 }}>I</i>
        </button>
        <button className={'icon-btn' + (p.underline === true ? ' on' : '')} title="Underline" onClick={() => set({ underline: p.underline === true ? undefined : true })}>
          <u style={{ fontSize: 12 }}>U</u>
        </button>
        <button className={'icon-btn' + (p.strikethrough === true ? ' on' : '')} title="Strikethrough" onClick={() => set({ strikethrough: p.strikethrough === true ? undefined : true })}>
          <s style={{ fontSize: 12 }}>S</s>
        </button>
      </div>
      <textarea
        className="textarea"
        key={String(p.content)}
        defaultValue={typeof p.content === 'string' ? p.content : ''}
        onKeyDown={e => e.stopPropagation()}
        onBlur={e => e.target.value !== p.content && set({ content: e.target.value })}
        title="Text content"
      />
    </Section>
  );
}

// ---------- icons ----------

function IconSection({ p, set }: Ctx) {
  const legacy = p.type === 'icon_font' || (p.iconFontName !== undefined && p.icon === undefined);
  const lib = String(legacy ? p.iconFontFamily ?? 'lucide' : p.library ?? 'lucide');
  const name = String(legacy ? p.iconFontName ?? '' : p.icon ?? '');
  const [q, setQ] = useState('');
  const setIcon = (v: string) => set(legacy ? { iconFontName: v } : { icon: v });
  const matches = lib === 'lucide' && q ? ICON_NAMES.filter(x => x.includes(q.toLowerCase())).slice(0, 48) : [];
  return (
    <Section title="Icon">
      <Select
        value={lib}
        options={['lucide', 'feather', 'Material Symbols Outlined', 'Material Symbols Rounded', 'Material Symbols Sharp', 'phosphor'].map(v => ({ value: v, label: v }))}
        onChange={v => set(legacy ? { iconFontFamily: v } : { library: v })}
      />
      <div className="field">
        <input
          key={name}
          defaultValue={name}
          placeholder="icon name"
          style={{ paddingLeft: 8 }}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          onBlur={e => e.target.value.trim() && e.target.value !== name && setIcon(e.target.value.trim())}
        />
      </div>
      {matches.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 120, overflow: 'auto' }}>
          {matches.map(m => (
            <button
              key={m}
              className="rp-btn"
              style={{ padding: '0 6px', background: m === name ? 'var(--control-active)' : undefined }}
              onMouseDown={e => {
                e.preventDefault();
                setIcon(m);
                setQ('');
              }}
            >
              {m}
            </button>
          ))}
        </div>
      )}
      <NumberField label="wt" value={typeof p.weight === 'number' ? p.weight : 400} min={100} max={700} step={50} onChange={(v, s) => set({ weight: v === 400 ? undefined : v }, s ? 'scrub-iw' : undefined)} title="Icon weight" />
    </Section>
  );
}

// ---------- effects ----------

const EFFECT_TYPES = [
  { value: 'drop', label: 'Drop Shadow' },
  { value: 'inner', label: 'Inner Shadow' },
  { value: 'blur', label: 'Layer Blur' },
  { value: 'background_blur', label: 'Background Blur' },
  { value: 'shader', label: 'Shader' },
];

function effectKind(e: any) {
  if (e.type === 'shadow') return e.shadowType === 'inner' ? 'inner' : 'drop';
  return e.type;
}

function EffectsSection({ p, set, theme }: Ctx) {
  const doc = useStore(s => s.doc)!;
  const list: any[] = p.effect === undefined ? [] : Array.isArray(p.effect) ? p.effect : [p.effect];
  const [open, setOpen] = useState<number | null>(null);
  const [colorEdit, setColorEdit] = useState<{ i: number; anchor: DOMRect } | null>(null);
  const write = (next: any[], merge?: string) => set({ effect: next.length === 0 ? undefined : next.length === 1 && !Array.isArray(p.effect) ? next[0] : next }, merge);
  const upd = (i: number, ch: any, merge?: string) => write(list.map((e, j) => (j === i ? { ...e, ...ch } : e)), merge);
  return (
    <Section title="Shadow and blur" onAdd={() => write([...list, { type: 'shadow', shadowType: 'outer', color: '#00000040', offset: { x: 0, y: 4 }, blur: 8 }])} empty={!list.length}>
      {list.map((e, i) => {
        const kind = effectKind(e);
        return (
          <React.Fragment key={i}>
            <div className="paint-row">
              <button className={'icon-btn' + (open === i ? ' on' : '')} title="Effect settings" onClick={() => setOpen(open === i ? null : i)}>
                <SlidersHorizontal />
              </button>
              <Select
                value={kind}
                options={EFFECT_TYPES}
                onChange={v => {
                  if (v === 'drop' || v === 'inner') upd(i, { type: 'shadow', shadowType: v === 'inner' ? 'inner' : 'outer', offset: e.offset ?? { x: 0, y: 4 }, blur: e.blur ?? 8, color: e.color ?? '#00000040' });
                  else if (v === 'shader') {
                    write(list.map((x, j) => (j === i ? { type: 'shader', url: x.url ?? '', uniforms: x.uniforms ?? {}, ...(x.enabled === false ? { enabled: false } : {}) } : x)));
                    setOpen(i);
                  } else write(list.map((x, j) => (j === i ? { type: v, radius: x.radius ?? x.blur ?? 8, ...(x.enabled === false ? { enabled: false } : {}) } : x)));
                }}
              />
              <button className="icon-btn" onClick={() => upd(i, { enabled: e.enabled === false ? undefined : false })}>
                {e.enabled === false ? <EyeOff /> : <Eye />}
              </button>
              <button className="icon-btn" onClick={() => write(list.filter((_, j) => j !== i))}>
                <Minus />
              </button>
            </div>
            {open === i &&
              (e.type === 'shader' ? (
                <ShaderControls value={e} theme={theme} onChange={(nv, merge) => upd(i, { url: nv.url, uniforms: nv.uniforms }, merge)} />
              ) : e.type === 'shadow' ? (
                <>
                  <div className="row2">
                    <NumberField label="X" value={e.offset?.x ?? 0} onChange={(v, s) => upd(i, { offset: { ...(e.offset ?? { y: 0 }), x: v } }, s ? 'fx' : undefined)} />
                    <NumberField label="Y" value={e.offset?.y ?? 0} onChange={(v, s) => upd(i, { offset: { ...(e.offset ?? { x: 0 }), y: v } }, s ? 'fx' : undefined)} />
                    <NumberField label="B" value={e.blur ?? 0} min={0} title="Blur" onChange={(v, s) => upd(i, { blur: v }, s ? 'fx' : undefined)} />
                    <NumberField label="S" value={e.spread ?? 0} title="Spread" onChange={(v, s) => upd(i, { spread: v || undefined }, s ? 'fx' : undefined)} />
                  </div>
                  <div className="paint-main">
                    <button className="swatch swatch-btn" onClick={ev => setColorEdit({ i, anchor: (ev.currentTarget as HTMLElement).getBoundingClientRect() })}>
                      <i style={{ background: paintSwatch(e.color ?? '#00000040', doc, theme) }} />
                    </button>
                    <span className="paint-label">{isVarRef(e.color) ? e.color.slice(1) : String(e.color ?? '#00000040').replace('#', '')}</span>
                  </div>
                </>
              ) : (
                <NumberField label="R" value={e.radius ?? 0} min={0} title="Radius" onChange={(v, s) => upd(i, { radius: v }, s ? 'fx' : undefined)} />
              ))}
          </React.Fragment>
        );
      })}
      {colorEdit && list[colorEdit.i] && (
        <PaintPopover
          anchor={colorEdit.anchor}
          paint={list[colorEdit.i].color ?? '#00000040'}
          theme={theme}
          allowImage={false}
          onClose={() => setColorEdit(null)}
          onChange={np => upd(colorEdit.i, { color: typeof np === 'string' ? np : np.color ?? np.colors?.[0]?.color }, 'fx-color')}
        />
      )}
    </Section>
  );
}

// ---------- code & export ----------

function download(name: string, href: string) {
  downloadDataUrl(name, href);
}

function CodeSection({ n }: { n: RNode }) {
  const notify = useStore(s => s.notify);
  return (
    <Section title="Code">
      <Select value="html" options={[{ value: 'html', label: 'HTML + inline CSS' }]} onChange={() => undefined} />
      <div className="row2">
        <button
          className="rp-btn"
          onClick={async () => {
            await texturesOf(n);
            await navigator.clipboard.writeText(nodeToHtml(n.key));
            notify('HTML copied to clipboard');
          }}
        >
          Copy HTML
        </button>
        <button
          className="rp-btn"
          onClick={async () => {
            const name = displayName(n.props);
            await texturesOf(n);
            blobToDataUrl(new Blob([nodeToHtmlDocument(n.key)], { type: 'text/html' })).then(url => download(`${name}.html`, url));
          }}
        >
          Export HTML
        </button>
      </div>
    </Section>
  );
}

function ExportSection({ n }: { n: RNode }) {
  const [scale, setScale] = useState('1');
  const [format, setFormat] = useState('png');
  const notify = useStore(s => s.notify);
  const selection = useStore(s => s.selection);
  const several = selection.length > 1;
  const job = useExportJob();
  const busy = job.phase === 'running' || job.phase === 'starting';
  const run = async () => {
    // Several layers: all of them into one folder (editor/exportRun.ts).
    if (several) return exportLayers(selection, Number(scale), format === 'jpeg' ? 'jpg' : (format as 'png' | 'svg'));
    try {
      let url: string;
      // PNG/JPG drawn by Skia; SVG is the layer as HTML in an SVG (export/svg.ts).
      if (format !== 'svg') url = (await renderNodeImage(n.key, { scale: Number(scale), maxSize: 16384, format: format === 'jpeg' ? 'jpg' : 'png' })).dataUrl;
      else url = (await nodeToSvg(n.key)).dataUrl;
      download(`${displayName(n.props)}${scale === '1' ? '' : `@${scale}x`}.${format === 'jpeg' ? 'jpg' : format}`, url);
    } catch (e) {
      notify(`Export failed: ${e instanceof Error ? e.message : e}`);
    }
  };
  return (
    <Section title="Export">
      <div className="row2">
        <Select value={scale} options={['0.5', '1', '2', '3', '4'].map(v => ({ value: v, label: `${v}x` }))} onChange={setScale} />
        <Select value={format} options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPG' }, { value: 'svg', label: 'SVG' }]} onChange={setFormat} />
      </div>
      <button className="rp-btn" disabled={several && busy} onClick={run}>
        {several ? (busy ? `Exporting ${job.done} of ${job.total}` : `Export ${selection.length} layers`) : 'Export layer'}
      </button>
      <button className="rp-btn" title="Icons, pictures, components and screens at several sizes, into one folder" onClick={() => useStore.setState({ modal: 'exportAll' })}>
        Export everything…
      </button>
      <button className="rp-btn" title="The whole screen as Roblox objects: a script for Studio's command bar, or a file to drag in" onClick={() => useStore.setState({ modal: 'roblox' })}>
        Export to Roblox…
      </button>
    </Section>
  );
}

export { TypeIcon, AlignHorizontalSpaceAround, ChevronRight };
