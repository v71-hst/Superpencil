// Export many layers at once, at several sizes, into one folder. Three views in one dialog: what to export and how,
// a question when files are already in the folder, and the progress with its result. What is offered and what the files
// are called: editor/exportAll.ts. The work itself: editor/exportRun.ts (it goes on when the dialog is closed).
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Folder, Minus, Search } from 'lucide-react';
import { useStore } from '../editor/store';
import { useTree } from '../editor/tree';
import { cleanSettings, collect, count, groupTitle, MAX_SIDE, overRoblox, planFiles, pixelsOf, ROBLOX_SIDE, SCALES, tickedAtFirst, type Box, type GroupId, type Item, type Settings, type SizeOf } from '../editor/exportAll';
import { answerExisting, beginExport, cancelExport, canOpenPlace, clearJob, exportJob, openPlace, pickPlace, remember, remembered, savedPlace, sizer, summary, useExportJob, type Job, type Place } from '../editor/exportRun';
import { renderNodeImage } from '../skia/offscreen';
import { CheckRow, NumberField, pressable } from './common';
import '../styles/exportAll.css';

export function ExportAll() {
  const job = useExportJob();
  // A result that was on screen has been read once the dialog closes.
  useEffect(
    () => () => {
      if (exportJob().phase === 'done' || exportJob().phase === 'ask') clearJob();
    },
    [],
  );
  if (job.phase === 'ask') return <AskExisting job={job} />;
  if (job.phase === 'running' || job.phase === 'done') return <Progress job={job} />;
  return <Choose starting={job.phase === 'starting'} />;
}

// ---------- choosing ----------

function Choose({ starting }: { starting: boolean }) {
  const tree = useTree();
  const selection = useStore(s => s.selection);
  const [settings, setSettings] = useState<Settings>(() => cleanSettings(remembered().settings));
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => remembered().ticks ?? {});
  const [search, setSearch] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    let gone = false;
    void savedPlace().then(p => !gone && setPlace(p));
    return () => void (gone = true);
  }, []);

  const sizeOf = useMemo(sizer, [tree]);
  const items = useMemo(() => (tree ? collect(tree.roots, selection, sizeOf) : []), [tree, selection, sizeOf]);
  const choosing = items.some(i => i.group === 'selected');
  // Ticks for a selection are about that selection: they start fresh and are not remembered for the design.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const own = choosing ? picked : ticks;
  const atFirst = useMemo(() => tickedAtFirst(items), [items]);
  const isOn = useCallback((i: Item) => own[i.key] ?? atFirst(i), [own, atFirst]);
  const setOn = (list: Item[], on: boolean) => {
    const next = { ...own };
    for (const i of list) {
      if (atFirst(i) === on) delete next[i.key];
      else next[i.key] = on;
    }
    if (choosing) return setPicked(next);
    setTicks(next);
    remember({ ticks: next });
  };
  const change = (part: Partial<Settings>) => {
    const next = { ...settings, ...part };
    setSettings(next);
    remember({ settings: next });
  };

  const chosen = useMemo(() => items.filter(isOn), [items, isOn]);
  const files = useMemo(() => planFiles(chosen, settings, sizeOf), [chosen, settings, sizeOf]);
  const needle = search.trim().toLowerCase();
  const shown = useMemo(() => (needle ? items.filter(i => i.name.toLowerCase().includes(needle)) : items), [items, needle]);
  const svg = settings.format === 'svg';
  const noSize = !svg && !settings.scales.length && !settings.roblox && !settings.custom;
  const large = svg ? 0 : files.filter(overRoblox).length;
  const reduced = files.filter(f => f.reduced).length;
  // The example shows what the settings do to a name: the last file of the first layer has its size in it.
  const example = files.length ? files.filter(f => f.key === files[0].key).at(-1)!.path : '';

  if (!items.length)
    return <div className="ex-empty">There is nothing to export yet. Draw something, or show the layers you want: hidden ones are left out.</div>;

  return (
    <div className="ex">
      <div className="ex-cols">
        <div className="ex-pick">
          <label className="ex-search">
            <Search />
            <input
              autoFocus
              value={search}
              placeholder="Search by name"
              aria-label="Search by name"
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => {
                // Escape clears the search first, then closes the dialog.
                if (e.key === 'Escape' && search) {
                  e.stopPropagation();
                  setSearch('');
                }
              }}
            />
          </label>
          <PickList items={shown} isOn={isOn} setOn={setOn} sizeOf={sizeOf} empty={`No layer is called “${search.trim()}”.`} />
        </div>
        <div className="ex-set">
          <section className="ex-box">
            <h4>Format</h4>
            <div className="ex-chips" role="group" aria-label="Format">
              {(['png', 'jpg', 'svg'] as const).map(f => (
                <Chip key={f} on={settings.format === f} onClick={() => change({ format: f })}>
                  {f.toUpperCase()}
                </Chip>
              ))}
            </div>
            <p>
              {settings.format === 'png' && 'Keeps see-through areas. Right for Roblox and icons.'}
              {settings.format === 'jpg' && 'Smaller files. See-through areas turn white.'}
              {svg && 'Sharp at any size, so each layer is one file. Made for web pages: some drawing programs show it empty.'}
            </p>
          </section>
          {!svg && (
            <section className="ex-box">
              <h4>Sizes</h4>
              <div className="ex-chips" role="group" aria-label="Sizes">
                {SCALES.map(n => (
                  <Chip key={n} on={settings.scales.includes(n)} onClick={() => change({ scales: SCALES.filter(s => (s === n) !== settings.scales.includes(s)) })}>
                    {n}x
                  </Chip>
                ))}
              </div>
              <CheckRow checked={settings.roblox} label={`${ROBLOX_SIDE} px, the largest Roblox takes`} onChange={v => change({ roblox: v })} />
              <div className="ex-side">
                <CheckRow checked={settings.custom} label="Longest side" onChange={v => change({ custom: v })} />
                <NumberField value={settings.side} min={8} max={MAX_SIDE} suffix="px" title="Longest side in pixels" onChange={v => change({ side: Math.round(v), custom: true })} />
              </div>
              <CheckRow checked={settings.square} label="Make them square, centred" onChange={v => change({ square: v })} />
              {settings.square && <p>Empty space is added around the picture. Screens keep their shape.</p>}
            </section>
          )}
          <section className="ex-box">
            <h4>File names</h4>
            <label className="ex-prefix">
              Start with
              <input value={settings.prefix} placeholder="nothing" maxLength={40} onChange={e => change({ prefix: e.target.value })} />
            </label>
            <CheckRow checked={settings.folders} label="A folder for each group" onChange={v => change({ folders: v })} />
            <CheckRow checked={settings.index} label="Add a list of names and sizes" onChange={v => change({ index: v })} />
            {example && (
              <p className="ex-example" title={example}>
                For example <b>{example}</b>
              </p>
            )}
          </section>
        </div>
      </div>
      <div className="ex-foot">
        <div className="ex-notes">
          {large > 0 && (
            <div className="ex-warn">
              {count(large, 'picture')} will be larger than {ROBLOX_SIDE} × {ROBLOX_SIDE}, the most Roblox takes.{' '}
              <button className="ex-link" onClick={() => change({ scales: [], custom: false, roblox: true })}>
                Make them {ROBLOX_SIDE} px instead
              </button>
            </div>
          )}
          {reduced > 0 && <div>{reduced === 1 ? 'One picture is' : `${reduced} pictures are`} made at {MAX_SIDE} px, the largest possible.</div>}
          <div className="ex-place">
            <Folder />
            <span title={place?.path}>{place ? `Goes into ${place.path ? `“${place.name}”` : place.name}` : 'You pick the folder when you export'}</span>
            {place && (
              <button className="ex-link" onClick={() => void pickPlace().then(p => p && setPlace(p), () => undefined)}>
                Change
              </button>
            )}
          </div>
        </div>
        <span className="ex-count" aria-live="polite">
          {!chosen.length ? 'Tick what you want' : noSize ? 'Choose a size' : `${count(files.length, svg ? 'file' : 'picture')} will be made`}
        </span>
        <button className="ex-btn primary" disabled={!files.length || starting} onClick={() => void beginExport(files, settings)}>
          Export
        </button>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={'ex-chip' + (on ? ' on' : '')} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

// ---------- the list ----------
// A design can have thousands of layers to offer: only the rows in view exist.

const GROUP_H = 38;
const ROW_H = 46;
type Row = { top: number; group: GroupId; items: Item[] } | { top: number; item: Item };

function PickList({ items, isOn, setOn, sizeOf, empty }: { items: Item[]; isOn: (i: Item) => boolean; setOn: (list: Item[], on: boolean) => void; sizeOf: SizeOf; empty: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, h: 400 });
  // A new `sizeOf` means the design changed: the small pictures are made again.
  const thumbs = useMemo(() => new Thumbs(), [sizeOf]);
  useEffect(() => () => thumbs.close(), [thumbs]);
  const { rows, height } = useMemo(() => {
    const rows: Row[] = [];
    let top = 0;
    for (const id of [...new Set(items.map(i => i.group))]) {
      const list = items.filter(i => i.group === id);
      rows.push({ top, group: id, items: list });
      top += GROUP_H;
      for (const item of list) {
        rows.push({ top, item });
        top += ROW_H;
      }
    }
    return { rows, height: top };
  }, [items]);
  const measure = () => {
    const el = ref.current;
    if (el) setView(v => (v.top === el.scrollTop && v.h === el.clientHeight ? v : { top: el.scrollTop, h: el.clientHeight }));
  };
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, [height]);
  const spare = ROW_H * 4;
  const visible = rows.filter(r => r.top + ROW_H > view.top - spare && r.top < view.top + view.h + spare);
  return (
    <div className="ex-list" ref={ref} onScroll={measure}>
      {!items.length && <div className="ex-none">{empty}</div>}
      <div style={{ height, position: 'relative' }}>
        {visible.map(r => {
          if ('item' in r) {
            const on = isOn(r.item);
            const flip = () => setOn([r.item], !on);
            return (
              <div key={r.item.key} className="ex-row" style={{ top: r.top, height: ROW_H }} aria-checked={on} aria-label={r.item.name} {...pressable(flip, 'checkbox')} onClick={flip}>
                <Tick on={on} />
                <Thumb k={r.item.key} thumbs={thumbs} />
                <span className="name" title={r.item.name}>
                  {r.item.name}
                </span>
                <SizeText box={sizeOf(r.item.key)} />
              </div>
            );
          }
          const n = r.items.filter(isOn).length;
          const all = n === r.items.length;
          const flip = () => setOn(r.items, !all);
          return (
            <div key={r.group} className="ex-row ex-group" style={{ top: r.top, height: GROUP_H }} aria-checked={all ? true : n ? 'mixed' : false} aria-label={`${groupTitle(r.group)}, all`} {...pressable(flip, 'checkbox')} onClick={flip}>
              <Tick on={all} some={n > 0} />
              <span className="name">{groupTitle(r.group)}</span>
              <span className="size">
                {n} of {r.items.length}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Tick({ on, some }: { on: boolean; some?: boolean }) {
  return <span className={'checkbox' + (on || some ? ' on' : '')}>{on ? <Check strokeWidth={3} /> : some ? <Minus strokeWidth={3} /> : null}</span>;
}

function SizeText({ box }: { box: Box | null }) {
  const p = pixelsOf(box, null, false);
  return <span className="size">{p.width ? `${p.width} × ${p.height}` : ''}</span>;
}

/** Small pictures for the rows in view, made one after the other; the newest asked for first. */
class Thumbs {
  private made = new Map<string, string>();
  private asked: { key: string; done: (url: string) => void }[] = [];
  private busy = false;
  private closed = false;

  get(key: string) {
    return this.made.get(key) ?? null;
  }
  want(key: string, done: (url: string) => void): () => void {
    const ask = { key, done };
    this.asked.push(ask);
    void this.work();
    return () => void (this.asked = this.asked.filter(a => a !== ask));
  }
  close() {
    this.closed = true;
    this.asked = [];
  }
  private async work() {
    if (this.busy) return;
    this.busy = true;
    // The rows of one screenful ask together, and scrolling past takes requests back: begin after that settles.
    await new Promise(r => setTimeout(r, 60));
    for (let ask = this.asked.pop(); ask && !this.closed; ask = this.asked.pop()) {
      const url = await renderNodeImage(ask.key, { scale: 4, maxSize: 72, waitMs: 2500 }).then(r => r.dataUrl, () => '');
      this.made.set(ask.key, url);
      if (!this.closed) ask.done(url);
      await new Promise(r => setTimeout(r, 0));
    }
    this.busy = false;
  }
}

function Thumb({ k, thumbs }: { k: string; thumbs: Thumbs }) {
  const [url, setUrl] = useState(thumbs.get(k));
  useEffect(() => {
    const have = thumbs.get(k);
    setUrl(have);
    if (have === null) return thumbs.want(k, setUrl);
  }, [k, thumbs]);
  return <span className="ex-thumb">{url && <img src={url} alt="" draggable={false} />}</span>;
}

// ---------- files that are already there ----------

function AskExisting({ job }: { job: Job }) {
  const n = job.existing.length;
  return (
    <div className="ex-talk">
      <div className="ex-title">
        {count(n, 'file')} {n === 1 ? 'is' : 'are'} already in “{job.place}”
      </div>
      <p>Replacing them cannot be undone here.</p>
      <ul className="ex-names">
        {job.existing.slice(0, 100).map(f => (
          <li key={f}>{f}</li>
        ))}
        {n > 100 && <li>and {n - 100} more</li>}
      </ul>
      <div className="ex-actions">
        <button className="ex-btn" onClick={clearJob}>
          Back
        </button>
        <span className="ex-gap" />
        {n < job.total && (
          <button className="ex-btn" onClick={() => answerExisting('skip')}>
            Keep them, make the rest
          </button>
        )}
        <button className="ex-btn primary" autoFocus onClick={() => answerExisting('replace')}>
          Replace {n === 1 ? 'it' : 'them'}
        </button>
      </div>
    </div>
  );
}

// ---------- progress and result ----------

function Progress({ job }: { job: Job }) {
  const running = job.phase === 'running';
  return (
    <div className="ex-talk">
      <div className="ex-title" aria-live="polite">
        {running ? `${job.done} of ${job.total}` : summary(job)}
      </div>
      {running && (
        <>
          <div className="ex-bar" role="progressbar" aria-valuemin={0} aria-valuemax={job.total} aria-valuenow={job.done} aria-label="Exporting">
            <div style={{ width: `${(job.done / Math.max(1, job.total)) * 100}%` }} />
          </div>
          <p className="ex-now">{job.now}</p>
          <p>You can close this window and keep working: the export goes on.</p>
        </>
      )}
      {!running && job.skipped > 0 && <p>{count(job.skipped, 'file')} {job.skipped === 1 ? 'was' : 'were'} already there and left alone.</p>}
      {job.failures.length > 0 && (
        <>
          <h4>{job.failures.length} could not be made</h4>
          <ul className="ex-names">
            {job.failures.slice(0, 200).map(f => (
              <li key={f.path}>
                <b>{f.path}</b> {f.why}
              </li>
            ))}
            {job.failures.length > 200 && <li>and {job.failures.length - 200} more</li>}
          </ul>
        </>
      )}
      <div className="ex-actions">
        {running ? (
          <>
            <span className="ex-gap" />
            <button className="ex-btn" onClick={cancelExport}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="ex-btn" onClick={clearJob}>
              Export more
            </button>
            <span className="ex-gap" />
            {canOpenPlace() && job.written > 0 ? (
              <button className="ex-btn primary" autoFocus onClick={openPlace}>
                Open the folder
              </button>
            ) : (
              <button className="ex-btn primary" autoFocus onClick={() => useStore.setState({ modal: null })}>
                Done
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
