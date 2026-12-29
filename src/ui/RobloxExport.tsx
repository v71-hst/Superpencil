// Export to Roblox: the dialog (one frame as a script or a file for Studio, with the pictures it needs and what to know
// about it) and the "In Roblox" section of the right panel (what one layer becomes). What is built is decided in
// src/roblox; the open design's side is editor/robloxExport.ts. Experimental, and never the default way of an AI.
import React, { useEffect, useMemo, useState } from 'react';
import type { RNode } from '../model/types';
import { displayName } from '../model/doc';
import { isGeneratedKey } from '../model/resolve';
import { applyProps, useStore } from '../editor/store';
import { useTree } from '../editor/tree';
import { zoomToKeys } from '../editor/ops';
import { downloadDataUrl, inVsCode, post } from '../editor/host';
import { writeClipboard } from '../editor/crossCopy';
import { looksPressable } from '../editor/devicePreview';
import { designName, drawPicture, pictureNames, robloxPlan, savePictureIds } from '../editor/robloxExport';
import { renderNodeImage } from '../skia/offscreen';
import type { Picture, Plan } from '../roblox/plan';
import { defaultPath, planScript } from '../roblox/luau';
import { planModel } from '../roblox/model';
import { ANCHORS, assetId, cleanPath, EXPORT_DEFAULTS, exportSettings, KINDS, layerSettings, LISTS, RESIZE, type Anchor, type ExportSettings, type Lists, type Resize } from '../roblox/settings';
import { Section } from './RightPanel';
import { Select } from './common';
import '../styles/exportAll.css';

const options = <T extends string>(o: Record<T, string>) => (Object.keys(o) as T[]).map(value => ({ value, label: o[value] }));
const plain = (o: Record<string, unknown>) => {
  const left = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
  return Object.keys(left).length ? left : undefined;
};
const say = (text: string) => useStore.getState().notify(text);
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- the dialog ----------

export function RobloxExport() {
  const tree = useTree();
  const doc = useStore(s => s.doc);
  const selection = useStore(s => s.selection);
  // Frames of the page, and the selected layer when it is inside one.
  const { frames, first } = useMemo(() => {
    const roots = (tree?.roots ?? []).filter(r => r.props.enabled !== false && (r.type === 'frame' || r.type === 'group' || r.instanceOf));
    const sel = selection.length === 1 ? tree?.byKey.get(selection[0]) : undefined;
    const inside = sel && !roots.includes(sel) && ['frame', 'group'].includes(sel.type) ? sel : null;
    let top = sel;
    while (top && !roots.includes(top)) top = tree?.parent.get(top.key) ?? undefined;
    return { frames: inside ? [...roots, inside] : roots, first: top?.key ?? roots[0]?.key ?? '' };
  }, [tree, selection]);
  const [picked, setPicked] = useState(first);
  const node = frames.find(f => f.key === picked) ?? frames.find(f => f.key === first);
  const key = node?.key ?? '';
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    setError('');
    robloxPlan(key).then(
      p => !gone && setPlan(p),
      e => !gone && (setPlan(null), setError(why(e))),
    );
    return () => void (gone = true);
  }, [key, doc]);

  if (!node) return <div className="ex-empty">There is nothing to export yet. Draw a frame first: a screen, a panel or a button.</div>;
  const settings = exportSettings(node.props);
  const change = (c: Partial<ExportSettings>) => {
    const next = { ...settings, ...c };
    // Only what differs from the usual is written into the file.
    const kept = plain(Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== EXPORT_DEFAULTS[k as keyof ExportSettings])));
    useStore.getState().edit(d => void applyProps(d, key, { roblox: plain({ ...(node.props.roblox ?? {}), export: kept }) }), 'roblox-export');
  };
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    try {
      await what();
    } catch (e) {
      say(why(e));
    } finally {
      setBusy(false);
    }
  };
  const copy = (mode: 'build' | 'check') =>
    run(async () => {
      const p = await robloxPlan(key);
      await writeClipboard(planScript(p, { mode, design: designName(key) }));
      say(mode === 'build' ? 'Script copied. In Studio: View > Command Bar, paste, press Enter' : 'Compare script copied. Paste it into Studio’s command bar: the answer is in the Output window');
    });
  const save = () =>
    run(async () => {
      const p = await robloxPlan(key);
      downloadDataUrl(`${fileSafe(p.name)}.rbxmx`, 'data:text/xml;charset=utf-8,' + encodeURIComponent(planModel(p, designName(key))));
    });
  const savePictures = (list: Picture[]) =>
    run(async () => {
      const p = await robloxPlan(key);
      const names = pictureNames(p);
      const files: { name: string; dataUrl: string }[] = [];
      const failed: string[] = [];
      for (const pic of list) {
        try {
          files.push({ name: names.get(pic.id) ?? `${pic.id}.png`, dataUrl: (await drawPicture(pic)).dataUrl });
        } catch (e) {
          failed.push(why(e));
        }
      }
      if (inVsCode && files.length) post({ type: 'saveFiles', files });
      else for (const f of files) downloadDataUrl(f.name, f.dataUrl);
      if (failed.length) say(failed[0]);
    });

  // Not the plan of the frame that was picked before.
  const shown = plan?.root.id === key ? plan : null;
  const waiting = shown?.pictures.filter(p => !p.asset) ?? [];
  const objects = shown ? Object.values(shown.counts).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="ex">
      <div className="ex-cols rb-cols">
        <div className="ex-pick">
          <section className="ex-box rb-list">
            <div className="rb-head">
              <h4>Pictures</h4>
              {shown && shown.pictures.length > 0 && (
                <button className="ex-link" disabled={busy} onClick={() => void savePictures(waiting.length ? waiting : shown.pictures)}>
                  {waiting.length ? `Save ${waiting.length} to upload` : 'Save them again'}
                </button>
              )}
            </div>
            {!shown && <p>{error || 'Looking at the design…'}</p>}
            {shown && !shown.pictures.length && <p>None needed: all of it can be made from Roblox’s own objects.</p>}
            {shown && shown.pictures.length > 0 && <p>Icons and drawings have to be uploaded to Roblox (Creator Hub, or Studio’s Asset Manager). Put each image’s id here: the design remembers it.</p>}
            {shown?.pictures.map(p => <PictureRow key={p.id} p={p} />)}
          </section>
          {shown && shown.notes.length > 0 && (
            <section className="ex-box">
              <h4>Worth knowing</h4>
              {shown.notes.map((n, i) => (
                <button
                  key={i}
                  className="rb-note"
                  title="Show this layer"
                  onClick={() => {
                    useStore.setState({ modal: null });
                    useStore.getState().select([n.key]);
                    zoomToKeys([n.key], 2);
                  }}
                >
                  <b>{n.name}</b> {n.text}
                </button>
              ))}
            </section>
          )}
        </div>
        <div className="ex-set">
          <section className="ex-box">
            <h4>What</h4>
            <Select value={key} options={frames.map(f => ({ value: f.key, label: displayName(f.props) }))} onChange={setPicked} title="The frame to export" />
            <p>{shown ? `${shown.size.w} × ${shown.size.h}, ${shown.screen ? 'fills the screen' : `a panel (${ANCHOR_NAMES[layerSettings(node.props).anchor ?? 'center'].toLowerCase()} of the screen)`}, ${objects} objects.` : ' '}</p>
          </section>
          <section className="ex-box">
            <h4>On other screens</h4>
            <Select value={settings.resize} options={options<Resize>(RESIZE)} onChange={resize => change({ resize })} />
            <p>{RESIZE_HINT[settings.resize]}</p>
          </section>
          {settings.resize !== 'scale' && (
            <section className="ex-box">
              <h4>Rows and columns</h4>
              <Select value={settings.lists} options={options<Lists>(LISTS)} onChange={lists => change({ lists })} />
              <p>{settings.lists === 'live' ? 'Add or remove an item in Studio and the rest moves along.' : 'Every layer has its own position, as in the design.'}</p>
            </section>
          )}
          <section className="ex-box">
            <h4>Goes into</h4>
            <PathField value={settings.into} usual={shown ? defaultPath({ ...shown, settings: { ...shown.settings, into: '' } }) : 'StarterGui'} onChange={into => change({ into })} />
          </section>
        </div>
      </div>
      <div className="ex-foot">
        <div className="ex-notes">
          <div>Experimental. Export again after changing the design: your own scripts and changes in Studio stay.</div>
          {waiting.length > 0 && <div className="ex-warn">{waiting.length === 1 ? 'One picture has' : `${waiting.length} pictures have`} no Roblox image yet and will be empty.</div>}
        </div>
        <button className="ex-btn" disabled={!shown || busy} title="Lists what differs between the design and what is in Studio, also when it was built by hand" onClick={() => void copy('check')}>
          Copy compare script
        </button>
        <button className="ex-btn" disabled={!shown || busy} title="A .rbxmx file: right-click StarterGui in Studio, Insert from File" onClick={() => void save()}>
          Save Studio file
        </button>
        <button className="ex-btn primary" disabled={!shown || busy} title="For Studio's command bar: builds it, or updates what it built before" onClick={() => void copy('build')}>
          Copy script
        </button>
      </div>
    </div>
  );
}

const RESIZE_HINT: Record<Resize, string> = {
  fit: 'Everything keeps its shape. A small script in it does the resizing.',
  pixels: 'Best for a small HUD part. Large panels may not fit a phone.',
  scale: 'No script, but text sizes itself, so compare it with the design.',
};
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'design';

function PathField({ value, usual, onChange }: { value: string; usual: string; onChange: (v: string) => void }) {
  return (
    <label className="ex-prefix">
      <input
        key={value}
        defaultValue={value}
        placeholder={usual}
        spellCheck={false}
        title="A ScreenGui, frame or folder in Studio, by its path. One that does not exist yet is made."
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={e => cleanPath(e.target.value) !== value && onChange(cleanPath(e.target.value))}
      />
    </label>
  );
}

function PictureRow({ p }: { p: Picture }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let gone = false;
    renderNodeImage(p.node.key, { root: p.node, scale: 4, maxSize: 72, waitMs: 4000, cancelled: () => gone }).then(
      r => !gone && setUrl(r.dataUrl),
      () => undefined,
    );
    return () => void (gone = true);
  }, [p]);
  const save = (el: HTMLInputElement) => {
    const v = el.value.trim();
    if (v === (p.asset ?? '')) return;
    if (v && !assetId(v)) {
      say('That is not an image id: it is a number, or rbxassetid:// and a number');
      return;
    }
    savePictureIds({ [p.id]: v || null });
  };
  return (
    <div className="rb-pic">
      <span className="ex-thumb">{url && <img src={url} alt="" draggable={false} />}</span>
      <span className="rb-name" title={`${p.name}: ${p.why}`}>
        <b>{p.name}</b>
        <span>
          {p.px.w} × {p.px.h}
          {p.keys.length > 1 ? `, used ${p.keys.length} times` : ''}
        </span>
      </span>
      <input
        key={p.asset}
        defaultValue={p.asset?.replace('rbxassetid://', '') ?? ''}
        placeholder="Image id"
        aria-label={`Roblox image id of ${p.name}`}
        spellCheck={false}
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={e => save(e.currentTarget)}
      />
    </div>
  );
}

// ---------- one layer (right panel) ----------

const ANCHOR_NAMES: Record<Anchor, string> = {
  'top-left': 'Top left', top: 'Top', 'top-right': 'Top right', left: 'Left', center: 'Middle', right: 'Right', 'bottom-left': 'Bottom left', bottom: 'Bottom', 'bottom-right': 'Bottom right',
};

export function RobloxLayerSection({ nodes }: { nodes: RNode[] }) {
  const tree = useTree();
  const n = nodes[0];
  const now = layerSettings(n.props);
  const parent = tree?.parent.get(n.key);
  const inList = !!parent && parent.type === 'frame' && parent.props.layout !== 'none' && n.props.layoutPosition !== 'absolute';
  if (['note', 'prompt', 'context', 'missing_ref'].includes(n.type) || nodes.some(x => isGeneratedKey(x.key))) return null;
  const set = (c: Record<string, unknown>) =>
    useStore.getState().edit(d => {
      for (const x of nodes) applyProps(d, x.key, { roblox: plain({ ...(x.props.roblox && typeof x.props.roblox === 'object' ? x.props.roblox : {}), ...c }) });
    });
  const auto = looksPressable(n) ? 'Automatic (a button)' : 'Automatic';
  const field = (name: 'name' | 'image', label: string, placeholder: string, check: (v: string) => string | null) => (
    <>
      <div className="sub-label">{label}</div>
      <div className="field">
        <input
          key={`${n.key}${now[name]}`}
          defaultValue={name === 'image' ? now.image?.replace('rbxassetid://', '') : now.name}
          placeholder={placeholder}
          spellCheck={false}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={e => {
            const v = e.target.value.trim();
            const ok = v ? check(v) : '';
            if (ok === null) return say('That is not an image id: it is a number, or rbxassetid:// and a number');
            if ((ok || undefined) !== now[name]) set({ [name]: ok || undefined });
          }}
        />
      </div>
    </>
  );
  return (
    <Section title="In Roblox" collapsible>
      <div className="sub-label">Becomes</div>
      <Select value={(now.as ?? 'auto') as string} options={Object.entries(KINDS).map(([value, label]) => ({ value, label: value === 'auto' ? auto : label }))} onChange={v => set({ as: v === 'auto' ? undefined : v })} />
      {!inList && now.as !== 'skip' && (
        <>
          <div className="sub-label">Sticks to</div>
          <Select value={(now.anchor ?? 'auto') as string} title={parent ? 'Which side of the frame around it this layer stays with when the screen has another shape' : 'Where this frame sits on the screen, as a panel. Automatic: it fills the screen when it has the shape of one, and else goes in the middle'} options={[{ value: 'auto', label: parent ? 'The nearest side' : 'Automatic' }, ...ANCHORS.map(value => ({ value: value as string, label: ANCHOR_NAMES[value] }))]} onChange={v => set({ anchor: v === 'auto' ? undefined : v })} />
        </>
      )}
      {nodes.length === 1 && now.as !== 'skip' && field('name', 'Name in Studio', displayName(n.props), v => Array.from(v).slice(0, 100).join(''))}
      {(now.as === 'picture' || now.image || ['path', 'polygon', 'icon', 'icon_font', 'rectangle', 'script'].includes(n.type)) && now.as !== 'skip' && field('image', 'Roblox image to use', 'Made from the design', assetId)}
    </Section>
  );
}
