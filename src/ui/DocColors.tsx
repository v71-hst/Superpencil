// Under the colour picker: your colours (the design's colour variables), the colours already in this design, and the
// last few picked in any design. A right-click finds the layers behind a colour, replaces it everywhere or makes it a
// variable; the two small forms that need are here too.
import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, MoreHorizontal } from 'lucide-react';
import { useStore } from '../editor/store';
import { currentTree } from '../editor/tree';
import { libraryVariable } from '../model/libraries';
import { isVarRef, resolveVariable } from '../model/resolve';
import type { PenDoc, Theme } from '../model/types';
import { colorCss } from '../render/paint';
import { applyChange, cleanName, colorCounts, layersText, layersUsing, makeVariable, normalColor, plainColors, pushRecent, reachText, replaceColor, replaceReach, suggestName, variableFor, type ColorUse } from '../editor/docColors';
import { useMenu, type MenuItem } from './common';
import '../styles/colors.css';

/** Two rows of swatches; the rest open with "Show all". */
const FIRST = 16;
/** More swatches than anyone looks through: a design made from traced pictures can have thousands of colours. */
const MOST = 400;

// ---------- recent colours ----------

const RECENT_KEY = 'pen.recentColors';
const recentListeners = new Set<() => void>();
let recentRaw: string | null = null;
let recentList: string[] = [];

/** Read again each time, so a colour picked in another design is there when this picker opens. */
function recentColors(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RECENT_KEY);
  } catch {
    return recentList; // storage is off: they last as long as the page
  }
  if (raw !== recentRaw) {
    recentRaw = raw;
    try {
      const v = JSON.parse(raw ?? '[]');
      recentList = Array.isArray(v) ? v.filter(x => normalColor(x)) : [];
    } catch {
      recentList = [];
    }
  }
  return recentList;
}

/** Remembers a colour once it is settled on (not every step of a drag). Variables belong to their design: not kept. */
export function noteRecent(color: string) {
  const before = recentColors();
  const next = pushRecent(before, color);
  if (next === before) return;
  recentList = next;
  try {
    localStorage.setItem(RECENT_KEY, (recentRaw = JSON.stringify(next)));
  } catch {
    /* kept for this page only */
  }
  recentListeners.forEach(f => f());
}

const useRecent = () =>
  useSyncExternalStore(f => {
    recentListeners.add(f);
    return () => void recentListeners.delete(f);
  }, recentColors);

// ---------- what the design uses ----------

type Counted = { plain: ColorUse[]; counts: Map<string, number> };

/** Colours keep their place while the picker is open (they would move from under the pointer); new ones go last. */
function count(doc: PenDoc, before: Counted | null): Counted {
  const now = plainColors(doc);
  if (!before) return { plain: now, counts: colorCounts(doc) };
  const byColor = new Map(now.map(u => [u.color, u]));
  const kept = before.plain.map(u => byColor.get(u.color)).filter((u): u is ColorUse => !!u);
  const had = new Set(kept.map(u => u.color));
  return { plain: [...kept, ...now.filter(u => !had.has(u.color))], counts: colorCounts(doc) };
}

/** Counted when the picker opens (about 10 ms for 40,000 layers), and again once an edit has settled: never during a drag. */
function useCounted(): Counted | null {
  const [counted, setCounted] = useState<Counted | null>(() => {
    const doc = useStore.getState().doc;
    return doc && count(doc, null);
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let held = false;
    const refresh = () => {
      if (held) return void (timer = setTimeout(refresh, 200));
      const doc = useStore.getState().doc;
      if (doc) setCounted(c => count(doc, c));
    };
    const off = useStore.subscribe((s, p) => {
      if (s.doc === p.doc) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, 400);
    });
    const down = () => (held = true);
    const up = () => (held = false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      clearTimeout(timer);
      off();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  return counted;
}

// ---------- the lists ----------

type Open = (color: string, e: React.MouseEvent) => void;
type Hover = (color: string | null) => void;

const Swatches = memo(function Swatches({ uses, current, onPick, onMenu, onHover }: { uses: ColorUse[]; current: string | null; onPick: (c: string) => void; onMenu?: Open; onHover: Hover }) {
  return (
    <div className="dc-grid" onPointerLeave={() => onHover(null)}>
      {uses.map(u => (
        <button
          key={u.color}
          className={'swatch dc-swatch' + (u.color === current ? ' on' : '')}
          title={onMenu ? `${u.color}, ${layersText(u.layers)}. Right-click for more` : u.color}
          aria-label={onMenu ? `${u.color}, used by ${layersText(u.layers)}` : u.color}
          aria-pressed={u.color === current}
          onClick={() => onPick(u.color)}
          onContextMenu={e => {
            e.preventDefault();
            onMenu?.(u.color, e);
          }}
          onPointerEnter={() => onHover(u.color)}
          onFocus={() => onHover(u.color)}
          onBlur={() => onHover(null)}
        >
          <i style={{ background: colorCss(u.color) }} />
        </button>
      ))}
    </div>
  );
});

export type ColorTask = { kind: 'replace' | 'name'; color: string };

export function DocColors({
  value,
  onPick,
  theme,
  onTask,
  onClose,
  menuOpen,
}: {
  /** The colour being edited, marked in the lists: a colour or a '$variable'. */
  value: any;
  onPick: (c: string) => void;
  theme: Theme;
  /** Replacing and naming take over the popover. Left out where the lists only choose a colour. */
  onTask?: (t: ColorTask) => void;
  onClose?: () => void;
  /** Set while the right-click menu is open, so Escape closes only that. */
  menuOpen?: React.MutableRefObject<boolean>;
}) {
  const counted = useCounted();
  const variables = useStore(s => s.doc?.variables);
  const recent = useRecent();
  const [all, setAll] = useState(false);
  const [over, setOver] = useState<{ list: 'design' | 'recent'; color: string } | null>(null);
  const menu = useMenu();
  const counts = counted?.counts;
  const uses = (c: string) => counts?.get(c) ?? 0;

  // The swatches stay as they are while a colour is dragged: they get functions that never change.
  const latest = useRef({ onPick, openMenu: (() => undefined) as Open });
  latest.current.onPick = c => {
    // A step of its own to undo, however soon it comes after a drag in the picker.
    useStore.setState({ lastMerge: null });
    onPick(c);
    useStore.setState({ lastMerge: null });
  };
  const pick = useCallback((c: string) => {
    latest.current.onPick(c);
    noteRecent(c);
  }, []);
  // Not moved to the front: the swatch would slip away from under the pointer.
  const pickRecent = useCallback((c: string) => latest.current.onPick(c), []);
  const openMenu = useCallback<Open>((c, e) => latest.current.openMenu(c, e), []);
  const overDesign = useCallback<Hover>(c => setOver(c ? { list: 'design', color: c } : null), []);
  const overRecent = useCallback<Hover>(c => setOver(c ? { list: 'recent', color: c } : null), []);

  latest.current.openMenu = (color, e) => {
    if (!onTask) return;
    const doc = useStore.getState().doc;
    if (!doc) return;
    const own = !isVarRef(color) || !!doc.variables?.[color.slice(1)];
    const same = isVarRef(color) ? null : variableFor(doc, color);
    const items: MenuItem[] = [
      { heading: `${isVarRef(color) ? color.slice(1) : color} · ${layersText(uses(color))}` },
      { label: 'Select layers using it', disabled: !uses(color), onClick: () => selectLayers(color, onClose) },
    ];
    if (own) items.push({ label: 'Replace everywhere…', onClick: () => onTask({ kind: 'replace', color }) });
    if (same) items.push({ label: `Link to your colour “${same}”`, onClick: () => commit(d => replaceColor(d, color, `$${same}`, theme), n => `Linked ${n} to “${same}”`, reachOf(color, `$${same}`)) });
    else if (!isVarRef(color)) items.push({ label: 'Make it a variable…', onClick: () => onTask({ kind: 'name', color }) });
    const el = e.currentTarget as HTMLElement;
    menu.open({ anchor: el.getBoundingClientRect(), items });
    // Opened with the keyboard (Enter on the button, the menu key): go on with the keyboard.
    if (e.type === 'contextmenu' ? e.button !== 2 : e.detail === 0) setTimeout(() => document.querySelector<HTMLElement>('.menu .menu-item:not(.disabled)')?.focus());
  };
  useEffect(() => {
    if (!menu.isOpen || !menuOpen) return;
    menuOpen.current = true;
    // After the key press that closed it has been seen by everyone.
    return () => void setTimeout(() => (menuOpen.current = false));
  }, [menu.isOpen]);

  const vars = useMemo(() => {
    const own = Object.entries(variables ?? {}).filter(([, v]) => v?.type === 'color').map(([name]) => name);
    // Colours of a library this design uses: they can be used again here, not changed.
    const fromLibraries = [...(counts?.keys() ?? [])].filter(c => isVarRef(c) && c.includes(':') && libraryVariable(c.slice(1))?.type === 'color').map(c => c.slice(1));
    return [...own, ...fromLibraries];
  }, [variables, counts]);
  const plain = counted?.plain ?? [];
  const shown = useMemo(() => (all ? plain.slice(0, MOST) : plain.length > FIRST ? plain.slice(0, FIRST) : plain), [plain, all]);
  const recentUses = useMemo(() => recent.map(color => ({ color, layers: 0 })), [recent]);
  const current = isVarRef(value) ? value : normalColor(value);
  const inList = (list: ColorUse[]) => (current && list.some(u => u.color === current) ? current : null);
  const inDesign = inList(plain);
  const doc = useStore.getState().doc;

  const head = (label: string, held: string | null) => (
    <div className="dc-head">
      <span className="sub-label">{label}</span>
      {held && onTask && (
        <button className="icon-btn dc-more" title="More for this colour" aria-label="More for this colour" onClick={e => openMenu(held, e)}>
          <MoreHorizontal />
        </button>
      )}
    </div>
  );

  if (!vars.length && !plain.length && !recent.length) return null;
  return (
    <div className="dc">
      {vars.length > 0 && (
        <div className="dc-group">
          {head('Your colours', isVarRef(current) && vars.includes(current.slice(1)) ? current : null)}
          <div className="var-list dc-vars">
            {vars.map(name => {
              const ref = `$${name}`;
              return (
                <button
                  key={name}
                  className={'var-item' + (value === ref ? ' on' : '')}
                  title={`${name}, ${layersText(uses(ref))}${onTask ? '. Right-click for more' : ''}`}
                  aria-pressed={value === ref}
                  onClick={() => pick(ref)}
                  onContextMenu={e => {
                    e.preventDefault();
                    openMenu(ref, e);
                  }}
                >
                  <span className="swatch" style={{ margin: 0 }}>
                    <i style={{ background: colorCss(doc ? resolveVariable(doc, name, theme) : null) }} />
                  </span>
                  <span className="dc-name">{name}</span>
                  {uses(ref) > 0 && <span className="dc-count">{uses(ref).toLocaleString('en-US')}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {plain.length > 0 && (
        <div className="dc-group">
          {head(over?.list === 'design' ? `${over.color} · ${layersText(uses(over.color))}` : 'In this design', inDesign)}
          <Swatches uses={shown} current={inDesign} onPick={pick} onMenu={onTask ? openMenu : undefined} onHover={overDesign} />
          {plain.length > FIRST && (
            <button className="dc-all" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : plain.length > MOST ? `Show the ${MOST} most used` : `Show all ${plain.length}`}
            </button>
          )}
        </div>
      )}
      {recent.length > 0 && (
        <div className="dc-group">
          {head(over?.list === 'recent' ? over.color : 'Recent', null)}
          <Swatches uses={recentUses} current={inList(recentUses)} onPick={pickRecent} onHover={overRecent} />
        </div>
      )}
      {menu.node}
    </div>
  );
}

// ---------- actions ----------

function selectLayers(color: string, onClose?: () => void) {
  const s = useStore.getState();
  const tree = currentTree();
  if (!s.doc || !tree) return;
  const keys = layersUsing(s.doc, [color]).filter(k => tree.byKey.has(k));
  onClose?.();
  if (s.modal === 'variables') s.set({ modal: null }); // picked from the variables table: out of the way of the canvas
  s.select(keys);
  s.notify(`Selected ${layersText(keys.length)}`);
}

const reachOf = (from: string, to: string) => replaceReach(useStore.getState().doc!, from, to).layers;

function commit(change: (doc: PenDoc) => ReturnType<typeof replaceColor>, done: (layers: string) => string, layers: number) {
  const s = useStore.getState();
  if (!s.doc) return;
  const c = change(s.doc);
  s.edit(d => applyChange(d, c));
  s.notify(done(layersText(layers)));
}

const Chip = ({ color, theme }: { color: string; theme: Theme }) => {
  const doc = useStore.getState().doc!;
  return (
    <span className="dc-chip">
      <span className="swatch" style={{ margin: 0 }}>
        <i style={{ background: colorCss(isVarRef(color) ? resolveVariable(doc, color.slice(1), theme) : color) }} />
      </span>
      <span className="dc-name">{color.replace(/^\$/, '')}</span>
    </span>
  );
};

/** The top of the popover while one of the two forms has it. */
export function TaskHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="popover-head dc-task-head">
      <button className="icon-btn" title="Back" aria-label="Back" onClick={onBack}>
        <ArrowLeft />
      </button>
      <span>{title}</span>
    </div>
  );
}

/** Old colour, new colour, what will change, and the button that does it. The new colour is chosen in the picker above. */
export function ReplaceBox({ from, to, theme, onDone }: { from: string; to: string; theme: Theme; onDone: () => void }) {
  const doc = useStore(s => s.doc);
  const target = isVarRef(to) ? to : (normalColor(to) ?? from);
  // The sentence is the same for every new colour: not worked out again while one is dragged.
  const toVar = isVarRef(target) ? target : '';
  const text = useMemo(() => (doc ? reachText(doc, from, toVar || '#000000') : ''), [doc, from, toVar]);
  const same = target === from || (isVarRef(from) && !!doc && normalColor(resolveVariable(doc, from.slice(1), theme)) === target);
  const apply = () => {
    commit(d => replaceColor(d, from, target, theme), n => `Changed ${n}`, reachOf(from, target));
    noteRecent(target);
    onDone();
  };
  return (
    <div className="dc-box">
      <div className="dc-swap">
        <Chip color={from} theme={theme} />
        <ArrowRight />
        <Chip color={target} theme={theme} />
      </div>
      <div className="dc-text">{same ? 'Pick the new colour above, or one from the lists below.' : text}</div>
      <button className="rp-btn dc-primary" disabled={same} onClick={apply}>
        Replace everywhere
      </button>
    </div>
  );
}

export function NameBox({ color, theme, onDone }: { color: string; theme: Theme; onDone: () => void }) {
  const doc = useStore(s => s.doc)!;
  const [text, setText] = useState(() => suggestName(doc, color));
  const name = cleanName(text);
  const taken = !!doc.variables?.[name];
  const layers = colorCounts(doc).get(color) ?? 0;
  const apply = () => {
    if (!name || taken) return;
    commit(d => makeVariable(d, color, name), n => `“${name}” is now one of your colours, linked to ${n}`, layers);
    onDone();
  };
  return (
    <div className="dc-box">
      <Chip color={color} theme={theme} />
      <div className="field">
        <input
          autoFocus
          aria-label="Name"
          value={text}
          style={{ paddingLeft: 8 }}
          onFocus={e => e.target.select()}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') apply();
          }}
        />
      </div>
      <div className="dc-text">{taken ? `There is already one called “${name}”.` : `Links ${layersText(layers)} to this name. Change the colour once and they all change.`}</div>
      <button className="rp-btn dc-primary" disabled={!name || taken} onClick={apply}>
        Make it a variable
      </button>
    </div>
  );
}
