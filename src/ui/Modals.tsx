// Modal dialogs: keyboard shortcuts, variables & themes, settings, about.
import { VersionHistory } from './VersionHistory';
import { ExportAll } from './ExportAll';
import { RenameMany } from './RenameMany';
import { SwapComponent } from './SwapComponent';
import { RobloxExport } from './RobloxExport';
import React, { useEffect, useState } from 'react';
import { setRobloxSettings, useRobloxSettings } from '../editor/robloxScreens';
import { Plus, Trash2, X } from 'lucide-react';
import { useStore } from '../editor/store';
import { inApp } from '../editor/host';
import { LookPicker } from '../app/LookPicker';
import { setSetting, useAppState } from '../app/state';
import { leftShown, rightShown, showPanel } from '../editor/chromeSpace';
import { setDesignPanel } from '../editor/designPanel';
import { defaultTheme, resolveVariable, isVarRef } from '../model/resolve';
import { colorCss } from '../render/paint';
import { PaintPopover } from './ColorPicker';
import { CheckRow, Select } from './common';
import { setZoomSettings, useZoomSettings, ZOOM_DEFAULTS } from '../editor/smoothZoom';
import { FindReplace, LintPanel } from './FindLint';
import { figmaPages, figmaSummary, importFigma, importHtml, zoomToKeys } from '../editor/ops';

export function Modals() {
  const modal = useStore(s => s.modal);
  // On the window: after a click on a tick box or a row, nothing inside the dialog has the focus.
  useEffect(() => {
    if (!modal || modal === 'devices') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && useStore.setState({ modal: null });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal]);
  // 'devices' opens the panel along the bottom (DevicePreview.tsx), which leaves the canvas free.
  // 'playground' draws its own screen (Playground.tsx); Escape above closes it too.
  if (!modal || modal === 'devices' || modal === 'playground') return null;
  const close = () => useStore.setState({ modal: null });
  const titles: Record<string, string> = { shortcuts: 'Keyboard Shortcuts', variables: 'Variables & Themes', settings: 'Settings', about: 'About', find: 'Find & Replace', lint: 'Design Lint', importHtml: 'Import a web page or HTML', importFigma: 'Import from Figma', history: 'Version history', exportAll: 'Export everything', rename: 'Rename layers', swap: 'Swap component', roblox: 'Export to Roblox' };
  const widths: Partial<Record<string, number>> = { settings: 560, about: 560, find: 560, lint: 560, importHtml: 560, importFigma: 560, history: 820, exportAll: 760, rename: 520, swap: 660, roblox: 760 };
  return (
    <div className="modal-backdrop" onPointerDown={e => e.target === e.currentTarget && close()}>
      <div className="modal" style={widths[modal] ? { width: widths[modal] } : undefined}>
        <div className="modal-head">
          {titles[modal]}
          <button className="icon-btn" onClick={close}>
            <X />
          </button>
        </div>
        <div className="modal-body">
          {modal === 'shortcuts' && <Shortcuts />}
          {modal === 'variables' && <Variables />}
          {modal === 'settings' && <Settings />}
          {modal === 'about' && <About />}
          {modal === 'find' && <FindReplace />}
          {modal === 'lint' && <LintPanel />}
          {modal === 'importHtml' && <ImportHtml />}
          {modal === 'importFigma' && <ImportFigma />}
          {modal === 'history' && <VersionHistory />}
          {modal === 'exportAll' && <ExportAll />}
          {modal === 'rename' && <RenameMany />}
          {modal === 'swap' && <SwapComponent />}
          {modal === 'roblox' && <RobloxExport />}
        </div>
      </div>
    </div>
  );
}

/** A web address, pasted markup or an .html file, and the width to lay it out at. */
function ImportHtml() {
  const [source, setSource] = useState('');
  const [width, setWidth] = useState('1280');
  const [busy, setBusy] = useState(false);
  const isUrl = /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(source.trim()) && !source.includes('<');
  const run = async () => {
    const s = useStore.getState();
    setBusy(true);
    try {
      const r = await importHtml(isUrl ? { url: source.trim() } : { html: source }, { width: Number(width) });
      s.select([r.id]);
      zoomToKeys([r.id]);
      s.notify(`Imported ${r.layers} layers${r.warnings.length ? ` (left out: ${r.warnings.join('; ')})` : ''}`);
      useStore.setState({ modal: null });
    } catch (e) {
      s.notify(`Could not import: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.html,.htm,text/html';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (f) setSource(await f.text());
    };
    input.click();
  };
  return (
    <div style={{ display: 'grid', gap: 10, fontSize: 12 }}>
      <div style={{ color: 'var(--muted)', lineHeight: 1.5 }}>
        Type a web address, paste HTML (with its styles), or choose an .html file. Every visible element becomes an editable layer, placed where the browser puts it. Scripts are not run, so pages that are built by JavaScript may import empty.
      </div>
      <textarea className="textarea" style={{ minHeight: 150, fontFamily: 'var(--mono)' }} placeholder="https://example.com   or   <div>…</div>" value={source} onChange={e => setSource(e.target.value)} onKeyDown={e => e.stopPropagation()} />
      <div className="row-flex">
        <Select
          value={width}
          options={[
            { value: '1440', label: 'Desktop, 1440 wide' },
            { value: '1280', label: 'Desktop, 1280 wide' },
            { value: '768', label: 'Tablet, 768 wide' },
            { value: '390', label: 'Phone, 390 wide' },
          ]}
          onChange={setWidth}
        />
        <button className="rp-btn" style={{ padding: '0 12px' }} onClick={pick}>
          Choose file…
        </button>
        <button className="rp-btn" style={{ padding: '0 16px', background: 'var(--primary)', color: 'var(--primary-fg)' }} disabled={busy || !source.trim()} onClick={run}>
          {busy ? 'Importing…' : isUrl ? 'Fetch and import' : 'Import'}
        </button>
      </div>
    </div>
  );
}

/** A .fig file handed over from outside the dialog (dropped on the window), picked up when the dialog opens. */
let handedFig: File | null = null;
export function openFigmaImport(file: File) {
  handedFig = file;
  useStore.setState({ modal: 'importFigma' });
}

function ImportFigma() {
  const s = useStore();
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [pages, setPages] = useState<{ name: string; frames: number }[]>([]);
  const [page, setPage] = useState('0');
  const [busy, setBusy] = useState('');
  const load = async (f: File) => {
    setBusy('Reading…');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const info = await figmaPages(bytes);
      setFile({ name: f.name, bytes });
      setPages(info.pages);
      setPage(String(Math.max(0, info.pages.findIndex(p => p.frames > 0))));
    } catch (e) {
      setFile(null);
      s.notify(`Could not read that file: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy('');
    }
  };
  useEffect(() => {
    if (handedFig) void load(handedFig);
    handedFig = null;
  }, []);
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.fig';
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) void load(f);
    };
    input.click();
  };
  const run = async () => {
    if (!file) return;
    setBusy('Importing…');
    // Let the button show "Importing…" before the conversion takes the thread.
    await new Promise(r => setTimeout(r, 30));
    try {
      const r = await importFigma({ bytes: file.bytes }, { page: pages.length ? Number(page) : undefined });
      useStore.setState({ modal: null });
      s.select(r.ids);
      zoomToKeys(r.ids);
      s.notify(figmaSummary(r));
    } catch (e) {
      s.notify(`Could not import: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy('');
    }
  };
  return (
    <div style={{ display: 'grid', gap: 10, fontSize: 12 }}>
      <div style={{ color: 'var(--muted)', lineHeight: 1.5 }}>
        Choose a .fig file (in Figma: File › Save local copy). One page is imported at a time, as editable layers beside what the design already has; pictures are saved in an images folder next to the design. You can also copy layers in Figma and paste them here with Ctrl V.
      </div>
      <div className="row-flex">
        <button className="rp-btn" style={{ padding: '0 12px' }} onClick={pick} disabled={!!busy}>
          Choose file…
        </button>
        <span data-fig-name style={{ color: file ? 'var(--fg)' : 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 }}>
          {file ? file.name : busy || 'No file chosen'}
        </span>
      </div>
      {file && pages.length > 0 && (
        <div className="row-flex">
          <span style={{ color: 'var(--muted)' }}>Page</span>
          <Select value={page} options={pages.map((p, i) => ({ value: String(i), label: `${p.name || 'Untitled'} (${p.frames} layer${p.frames === 1 ? '' : 's'})` }))} onChange={setPage} />
        </div>
      )}
      <div style={{ color: 'var(--muted)', lineHeight: 1.5 }}>
        Component instances come in as plain layers. Text keeps Figma's font names, so fonts that are not on Google Fonts fall back. Prototype links, variables and a few effects are left out; the result says what was not exact.
      </div>
      <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
        <button className="rp-btn" data-fig-import style={{ padding: '0 16px', background: 'var(--primary)', color: 'var(--primary-fg)' }} disabled={!!busy || !file || (pages.length > 0 && !pages[Number(page)]?.frames)} onClick={run}>
          {busy === 'Importing…' ? busy : 'Import'}
        </button>
      </div>
    </div>
  );
}

const SHORTCUTS: [string, [string, string][]][] = [
  [
    'Tools',
    [
      ['Move', 'V'],
      ['Scale', 'K'],
      ['Rectangle', 'R'],
      ['Ellipse', 'O'],
      ['Pen', 'P'],
      ['Text', 'T'],
      ['Frame', 'F / A'],
      ['Note', 'N'],
      ['Eyedropper (Shift: stroke)', 'I'],
      ['Hand (hold)', 'H / Space'],
    ],
  ],
  [
    'Edit',
    [
      ['Undo', 'Ctrl Z'],
      ['Redo', 'Ctrl Shift Z'],
      ['Copy / Cut / Paste', 'Ctrl C / X / V'],
      ['Duplicate', 'Ctrl D'],
      ['Delete', 'Del'],
      ['Select all', 'Ctrl A'],
      ['Group', 'Ctrl G'],
      ['Frame selection', 'Ctrl Alt G'],
      ['Ungroup', 'Ctrl Shift G'],
      ['Tidy up', 'Ctrl Alt T'],
      ['Make auto layout', 'Shift A'],
      ['Create component', 'Ctrl Alt K'],
      ['Rename (several at once too)', 'Ctrl R'],
      ['Hide / show', 'Ctrl Shift H'],
      ['Bring forward / send backward', 'Ctrl ] / ['],
      ['Bring to front / send to back', 'Ctrl Shift ] / ['],
      ['Paste in place', 'Ctrl Shift V'],
      ['Copy / paste style', 'Ctrl Alt C / V'],
      ['More actions', 'Right-click a layer'],
      ['Nudge', 'Arrows (Shift ×10)'],
      ['Select parent / children', 'Esc / Enter'],
      ['Deep select', 'Ctrl click'],
    ],
  ],
  [
    'View',
    [
      ['Zoom in / out', 'Ctrl + / -, Ctrl + wheel'],
      ['Fine zoom', 'Ctrl Shift + wheel'],
      ['Drag zoom (right/up = in)', 'Z + drag, Ctrl Space + drag'],
      ['Pan the view (nothing selected)', 'Arrows (Shift ×4)'],
      ['Throw the view', 'Space-drag and let go while moving'],
      ['Zoom to fit', 'Shift 1'],
      ['Save the view / go back to it', 'Ctrl Alt 1–9 / Alt 1–9'],
      ['Go to anything (frames, layers, commands)', 'Ctrl P'],
      ['Zoom to selection', 'Shift 2'],
      ['Zoom to 100%', 'Shift 0'],
      ['Toggle sidebar', 'Ctrl \\'],
      ['Toggle design panel', 'Ctrl Shift \\'],
      ['Show frame rate (FPS)', 'F8'],
      ['Edit a path\'s points', 'Enter / double-click'],
      ['Distances to the hovered layer', 'Alt + hover'],
      ['Present', 'Ctrl Alt Enter'],
    ],
  ],
  [
    'File',
    [
      ['Save', 'Ctrl S'],
      ['Save as', 'Ctrl Shift S'],
      ['Open', 'Ctrl O'],
    ],
  ],
];
const APP_SHORTCUTS: [string, string][] = [
  ['New project; in a project, new design', 'Ctrl N'],
  ['Settings', 'Ctrl ,'],
];

function Shortcuts() {
  return (
    <div className="kbd-grid">
      {SHORTCUTS.map(([group, list]) => (
        <React.Fragment key={group}>
          <h4>{group}</h4>
          {(inApp && group === 'File' ? [...list, ...APP_SHORTCUTS] : list).map(([label, k]) => (
            <div key={label} className="kbd-line">
              {label} <kbd>{k}</kbd>
            </div>
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

function Variables() {
  const doc = useStore(s => s.doc);
  const preview = useStore(s => s.previewTheme);
  const edit = useStore(s => s.edit);
  const [picker, setPicker] = useState<{ name: string; idx: number; anchor: DOMRect } | null>(null);
  if (!doc) return null;
  const themes = doc.themes ?? {};
  const theme = { ...defaultTheme(doc), ...(preview ?? {}) };
  const vars = Object.entries(doc.variables ?? {});
  const axes = Object.keys(themes);
  // Columns: one per value of the first theme axis (enough for Light/Dark style files), else a single value column.
  const axis = axes[0];
  const columns: (string | null)[] = axis ? themes[axis] : [null];

  const entryFor = (v: any, col: string | null) => {
    if (!Array.isArray(v.value)) return { idx: -1, value: v.value };
    if (col === null) return { idx: 0, value: v.value[0]?.value };
    const idx = v.value.findIndex((e: any) => e.theme?.[axis] === col);
    if (idx >= 0) return { idx, value: v.value[idx].value };
    const base = v.value.findIndex((e: any) => !e.theme || !(axis in e.theme));
    return { idx: -2, value: base >= 0 ? v.value[base].value : undefined };
  };

  const setValue = (name: string, col: string | null, value: any) =>
    edit(d => {
      const v = d.variables![name];
      if (!Array.isArray(v.value)) {
        if (col === null || col === themes[axis]?.[0]) v.value = value;
        else v.value = [{ value: v.value }, { value, theme: { [axis]: col } }];
        return;
      }
      const idx = col === null ? 0 : v.value.findIndex((e: any) => e.theme?.[axis] === col);
      if (idx >= 0) v.value[idx].value = value;
      else v.value.push({ value, theme: { [axis]: col! } });
    }, `var-${name}-${col}`);

  const coerce = (type: string, text: string) => (type === 'number' ? Number(text) : type === 'boolean' ? text === 'true' : text);

  return (
    <>
      {axes.length > 0 && (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
          <span style={{ color: 'var(--muted)' }}>Preview theme:</span>
          {axes.map(a => (
            <label key={a} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {a}
              <Select value={theme[a]} options={themes[a].map(v => ({ value: v, label: v }))} onChange={v => useStore.setState({ previewTheme: { ...(preview ?? {}), [a]: v } })} style={{ width: 120 }} />
            </label>
          ))}
        </div>
      )}
      <table className="var-table">
        <thead>
          <tr>
            <th style={{ width: '30%' }}>Name</th>
            <th style={{ width: 80 }}>Type</th>
            {columns.map(c => (
              <th key={String(c)}>{c ?? 'Value'}</th>
            ))}
            <th style={{ width: 32 }} />
          </tr>
        </thead>
        <tbody>
          {vars.map(([name, v]) => (
            <tr key={name}>
              <td>
                <input
                  defaultValue={name}
                  onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                  onBlur={e => {
                    const nn = e.target.value.trim();
                    if (!nn || nn === name || doc.variables?.[nn]) return;
                    edit(d => {
                      const entries = Object.entries(d.variables!).map(([k, val]) => [k === name ? nn : k, val] as const);
                      d.variables = Object.fromEntries(entries);
                      const ref = `$${name}`;
                      const walk = (x: any): any => {
                        if (x === ref) return `$${nn}`;
                        if (Array.isArray(x)) return x.map(walk);
                        if (x && typeof x === 'object') {
                          for (const k of Object.keys(x)) x[k] = walk(x[k]);
                        }
                        return x;
                      };
                      walk(d.children);
                      walk(d.variables);
                    });
                  }}
                />
              </td>
              <td style={{ color: 'var(--muted)' }}>{v.type}</td>
              {columns.map(c => {
                const { value } = entryFor(v, c);
                const shown = isVarRef(value) ? resolveVariable(doc, value.slice(1), c ? { ...theme, [axis]: c } : theme) : value;
                return (
                  <td key={String(c)}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {v.type === 'color' && (
                        <button
                          className="swatch swatch-btn"
                          style={{ margin: 0 }}
                          onClick={e => setPicker({ name, idx: columns.indexOf(c), anchor: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
                        >
                          <i style={{ background: colorCss(shown) }} />
                        </button>
                      )}
                      <input key={String(value)} defaultValue={value === undefined ? '' : String(value)} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} onBlur={e => e.target.value !== String(value ?? '') && setValue(name, c, coerce(v.type, e.target.value))} />
                    </div>
                  </td>
                );
              })}
              <td>
                <button
                  className="icon-btn"
                  title="Delete variable"
                  onClick={() =>
                    edit(d => {
                      delete d.variables![name];
                    })
                  }
                >
                  <Trash2 />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        {(['color', 'number', 'string', 'boolean'] as const).map(t => (
          <button
            key={t}
            className="rp-btn"
            style={{ padding: '0 10px', height: 28 }}
            onClick={() =>
              edit(d => {
                d.variables ??= {};
                let i = 1;
                while (d.variables[`${t}-${i}`]) i++;
                d.variables[`${t}-${i}`] = { type: t, value: t === 'color' ? '#000000' : t === 'number' ? 0 : t === 'boolean' ? false : '' };
              })
            }
          >
            <Plus /> {t}
          </button>
        ))}
      </div>
      {picker && (
        <PaintPopover
          anchor={picker.anchor}
          theme={theme}
          allowImage={false}
          paint={entryFor(doc.variables![picker.name], columns[picker.idx]).value ?? '#000000'}
          onClose={() => setPicker(null)}
          onChange={p => setValue(picker.name, columns[picker.idx], typeof p === 'string' ? p : p.color ?? '#000000')}
        />
      )}
    </>
  );
}

function Settings() {
  const uiTheme = useStore(s => s.uiTheme);
  const chosen = useAppState(s => s.state?.settings.theme as string | undefined);
  const layers = useStore(leftShown);
  const design = useStore(rightShown);
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        Interface theme
        <Select<string>
          value={inApp ? (chosen ?? uiTheme) : uiTheme}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
            ...(inApp ? [{ value: 'system', label: 'Same as the system' }] : []),
          ]}
          onChange={v => {
            if (inApp) return void setSetting('theme', v).catch(e => useStore.getState().notify(String(e?.message ?? e)));
            useStore.setState({ uiTheme: v as 'dark' | 'light' });
            try {
              localStorage.setItem('pen.uiTheme', v);
            } catch {
              /* ignore */
            }
          }}
          style={{ width: 140 }}
        />
      </label>
      {inApp && <LookPicker onPick={saving => void saving.catch(e => useStore.getState().notify(String(e?.message ?? e)))} />}
      <CheckRow checked={layers} label="Show layers sidebar" onChange={v => useStore.setState(s => showPanel(s, 'left', v))} />
      <CheckRow checked={design} label="Show design panel" onChange={setDesignPanel} />
      <ZoomSettingsSection />
      <RobloxSettingsSection />
    </div>
  );
}

function RobloxSettingsSection() {
  const rs = useRobloxSettings();
  return (
    <div style={{ display: 'grid', gap: 12, borderTop: '1px solid var(--sep)', paddingTop: 14 }}>
      <b>Roblox screens</b>
      <CheckRow checked={rs.overlay} label="Shade what Roblox's UI and the device cover on device frames" onChange={v => setRobloxSettings({ overlay: v })} />
      <Slider label="Roblox top bar height" hint="58 px since Roblox's 2024 top bar (it was 36). Change it if Roblox changes it again." value={rs.topBar} min={0} max={100} step={1} format={v => `${v} px`} onChange={v => setRobloxSettings({ topBar: v })} />
    </div>
  );
}

function Slider({ label, hint, value, min, max, step, format, onChange }: { label: string; hint?: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label style={{ display: 'grid', gridTemplateColumns: '1fr 150px 52px', alignItems: 'center', gap: 10 }} title={hint}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--sel)' }} />
      <span style={{ textAlign: 'right', color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{format(value)}</span>
    </label>
  );
}

function ZoomSettingsSection() {
  const z = useZoomSettings();
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div style={{ display: 'grid', gap: 12, borderTop: '1px solid var(--sep)', paddingTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <b>Movement</b>
        <button className="rp-btn" style={{ padding: '0 12px' }} onClick={() => setZoomSettings({ ...ZOOM_DEFAULTS })}>Reset</button>
      </div>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} title="Smooth: zoom and scrolling glide, flicks coast, jumps travel. Classic: everything happens at once, like before 1.2.0, which draws the canvas less often and suits slower PCs.">
        Style
        <Select
          value={z.classic ? 'classic' : 'smooth'}
          options={[
            { value: 'smooth', label: 'Smooth' },
            { value: 'classic', label: 'Classic (faster)' },
          ]}
          onChange={v => setZoomSettings({ classic: v === 'classic' })}
          style={{ width: 180 }}
        />
      </label>
      {z.classic && <div style={{ color: 'var(--muted)', lineHeight: 1.5 }}>Everything moves at once, as before 1.2.0: no glide, no coasting, the wheel zooms about 40% a notch, and arrow keys only nudge. Fine zoom (Ctrl Shift + wheel) and Z + drag still work.</div>}
      <div style={{ color: 'var(--muted)', fontSize: 13, fontWeight: 600 }}>Zoom</div>
      <Slider label="Smoothness" hint="How softly the view glides to the new zoom. 0 = instant." value={z.smoothness} min={0} max={1} step={0.05} format={v => (v === 0 ? 'Off' : pct(v))} onChange={v => setZoomSettings({ smoothness: v })} />
      <Slider label="Mouse wheel step" hint="How much one notch of the wheel zooms." value={z.wheelStep} min={0.02} max={0.6} step={0.01} format={pct} onChange={v => setZoomSettings({ wheelStep: v })} />
      <Slider label="Fine zoom (Ctrl Shift + wheel)" hint="The wheel step is divided by this while Ctrl and Shift are held." value={z.fineFactor} min={2} max={12} step={1} format={v => `÷${v}`} onChange={v => setZoomSettings({ fineFactor: v })} />
      <Slider label="Touchpad / pinch speed" value={z.trackpadSpeed} min={0.2} max={3} step={0.1} format={v => `${v.toFixed(1)}×`} onChange={v => setZoomSettings({ trackpadSpeed: v })} />
      <Slider label="Drag zoom speed (Z + drag)" value={z.dragSpeed} min={0.2} max={3} step={0.1} format={v => `${v.toFixed(1)}×`} onChange={v => setZoomSettings({ dragSpeed: v })} />
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        Zoom towards
        <Select
          value={z.anchor}
          options={[
            { value: 'pointer', label: 'The pointer' },
            { value: 'center', label: 'Middle of the screen' },
          ]}
          onChange={v => setZoomSettings({ anchor: v })}
          style={{ width: 180 }}
        />
      </label>
      <CheckRow checked={z.wheelZooms} label="Mouse wheel zooms without Ctrl (Ctrl + wheel pans)" onChange={v => setZoomSettings({ wheelZooms: v })} />
      <CheckRow checked={z.smoothTrackpad} label="Smooth touchpad zooming too" onChange={v => setZoomSettings({ smoothTrackpad: v })} />
      <div style={{ color: 'var(--muted)', fontSize: 13, fontWeight: 600, marginTop: 4 }}>Pan</div>
      <Slider label="Scroll smoothness" hint="How softly a mouse-wheel scroll glides. 0 = instant. Touchpads always follow your fingers." value={z.panSmoothness} min={0} max={1} step={0.05} format={v => (v === 0 ? 'Off' : pct(v))} onChange={v => setZoomSettings({ panSmoothness: v })} />
      <Slider label="Scroll speed" value={z.scrollSpeed} min={0.25} max={3} step={0.05} format={v => `${v.toFixed(2)}×`} onChange={v => setZoomSettings({ scrollSpeed: v })} />
      <CheckRow checked={z.momentum} label="Momentum: the view coasts when you let go of a drag-pan while moving" onChange={v => setZoomSettings({ momentum: v })} />
      {z.momentum && <Slider label="Coast distance" value={z.momentumGlide} min={0} max={1} step={0.05} format={pct} onChange={v => setZoomSettings({ momentumGlide: v })} />}
      <Slider label="Arrow keys pan (nothing selected)" hint="Screen pixels per press; Shift moves 4x. 0 = off." value={z.arrowPan} min={0} max={300} step={10} format={v => (v === 0 ? 'Off' : `${v} px`)} onChange={v => setZoomSettings({ arrowPan: v })} />
      <div style={{ color: 'var(--muted)', fontSize: 13, fontWeight: 600, marginTop: 4 }}>Jumps</div>
      <Slider label="Zoom to fit / selection / layer" hint="How long the view takes to travel there. 0 = cut straight there." value={z.flyMs} min={0} max={900} step={20} format={v => (v === 0 ? 'Instant' : `${v} ms`)} onChange={v => setZoomSettings({ flyMs: v })} />
    </div>
  );
}

function About() {
  return (
    <div style={{ lineHeight: 1.6, color: 'var(--muted)' }}>
      Superpencil edits <b style={{ color: 'var(--fg)' }}>.spen</b> designs (the default for new files) and pen.dev <b style={{ color: 'var(--fg)' }}>.pen</b> files. Both are the same plain JSON, so a design can
      be saved as either and opened in pen.dev too ({inApp ? 'click the file’s name' : 'File menu'} → Save a copy as .pen). {inApp ? 'When' : 'When opened from the workspace,'} {inApp ? 'another program changes the file, the change shows up here.' : 'the editor reloads automatically if the file changes on disk.'}
    </div>
  );
}
