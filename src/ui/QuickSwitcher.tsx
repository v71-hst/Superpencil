// Quick switcher (Ctrl+P): type to jump to any frame, layer, component or saved view, or run a command by name.
// Layers are matched by name (and type), frames and components first; picking one selects it and travels there.
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Component, Frame, Hash, Layers, Navigation, TerminalSquare } from 'lucide-react';
import { keySource, useStore } from '../editor/store';
import { currentTree } from '../editor/tree';
import { selectAll, zoomToFit, zoomToKeys, setZoom } from '../editor/ops';
import { savedViews, goToView, saveView } from '../editor/savedViews';
import { setPerfMode } from '../editor/perf';
import { setZoomSettings, zoomSettings } from '../editor/smoothZoom';
import type { RNode } from '../model/types';

let isOpen = false;
const listeners = new Set<() => void>();
export function openQuickSwitcher() {
  isOpen = true;
  listeners.forEach(l => l());
}
function close() {
  isOpen = false;
  listeners.forEach(l => l());
}

type Item = { id: string; label: string; detail?: string; kind: 'frame' | 'component' | 'layer' | 'view' | 'command'; run: () => void };

function commands(): Item[] {
  const s = useStore.getState();
  const c = (label: string, run: () => void, detail?: string): Item => ({ id: 'cmd:' + label, label, detail, kind: 'command', run });
  return [
    c('Zoom to fit', () => zoomToFit(), 'Shift+1'),
    c('Zoom to selection', () => zoomToKeys(useStore.getState().selection, 8), 'Shift+2'),
    c('Zoom to 100%', () => setZoom(1), 'Shift+0'),
    c('Select all', selectAll, 'Ctrl+A'),
    c('Save this view', () => saveView([1, 2, 3, 4, 5, 6, 7, 8, 9].find(n => !savedViews()[n]) ?? 9), 'Ctrl+Alt+1–9'),
    c('Find & replace', () => useStore.setState({ modal: 'find' }), 'Ctrl+F'),
    c('Variables & themes', () => useStore.setState({ modal: 'variables' })),
    c('Design lint', () => useStore.setState({ modal: 'lint' })),
    c('Settings', () => useStore.setState({ modal: 'settings' })),
    c('Keyboard shortcuts', () => useStore.setState({ modal: 'shortcuts' }), 'Ctrl+/'),
    c('Toggle layers sidebar', () => useStore.setState({ leftOpen: !useStore.getState().leftOpen }), 'Ctrl+\\'),
    c('Toggle performance mode', () => setPerfMode(!s.perfMode)),
    c(zoomSettings().classic ? 'Movement: switch to Smooth' : 'Movement: switch to Classic (faster)', () => setZoomSettings({ classic: !zoomSettings().classic })),
    c('Present', () => useStore.setState({ presenting: 0 }), 'Ctrl+Alt+Enter'),
  ];
}

function collect(): Item[] {
  const tree = currentTree();
  const out: Item[] = [];
  for (const [slot, v] of Object.entries(savedViews())) out.push({ id: 'view:' + slot, label: `View ${slot}${v.name ? ': ' + v.name : ''}`, detail: `Alt+${slot}`, kind: 'view', run: () => goToView(Number(slot)) });
  if (!tree) return out;
  const go = (n: RNode) => () => {
    useStore.getState().select([n.key]);
    zoomToKeys([n.key], n.type === 'frame' && !tree.parent.get(n.key) ? 1 : 8);
  };
  const walk = (n: RNode, path: string) => {
    if (keySource(n.key).kind !== 'real') return;
    const name = String(n.props.name ?? n.type);
    const top = !tree.parent.get(n.key);
    out.push({ id: n.key, label: name, detail: path || undefined, kind: n.props.reusable ? 'component' : top && n.type === 'frame' ? 'frame' : 'layer', run: go(n) });
    // Inside an instance everything belongs to its component.
    if (!n.instanceOf) for (const c of n.children) walk(c, path ? `${path} / ${name}` : name);
  };
  tree.roots.forEach(r => walk(r, ''));
  return out;
}

/** Subsequence match: every typed character in order. Scores word starts and runs higher; null if no match. */
export function fuzzy(query: string, text: string): number | null {
  const q = query.toLowerCase(), t = text.toLowerCase();
  if (!q) return 0;
  let score = 0, ti = 0, run = 0;
  for (const ch of q) {
    const at = t.indexOf(ch, ti);
    if (at < 0) return null;
    const wordStart = at === 0 || /[\s_\-/.]/.test(t[at - 1]) || (text[at] >= 'A' && text[at] <= 'Z' && text[at - 1] >= 'a' && text[at - 1] <= 'z');
    run = at === ti ? run + 1 : 0;
    score += 1 + (wordStart ? 6 : 0) + run * 2 - Math.min(3, at - ti) * 0.5;
    ti = at + 1;
  }
  if (t.startsWith(q)) score += 10;
  if (t === q) score += 20;
  return score - t.length * 0.02;
}

const KIND_RANK = { command: 0, view: 1, frame: 2, component: 3, layer: 4 };
const ICON = { frame: Frame, component: Component, layer: Layers, view: Navigation, command: TerminalSquare };

function Switcher() {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const all = useMemo(() => [...commands(), ...collect()], []);
  // ">" at the start shows commands only, as in VS Code; otherwise everything, commands first when they match well.
  const results = useMemo(() => {
    const cmdOnly = q.startsWith('>');
    const query = (cmdOnly ? q.slice(1) : q).trim();
    const pool = cmdOnly ? all.filter(i => i.kind === 'command') : all;
    if (!query) return pool.filter(i => i.kind !== 'layer').sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]).slice(0, 60);
    const scored: { i: Item; s: number }[] = [];
    for (const i of pool) {
      const s = fuzzy(query, i.label);
      if (s !== null) scored.push({ i, s: s - KIND_RANK[i.kind] * 0.8 });
    }
    return scored.sort((a, b) => b.s - a.s).slice(0, 60).map(x => x.i);
  }, [q, all]);
  useEffect(() => {
    input.current?.focus();
  }, []);
  useEffect(() => {
    setActive(0);
  }, [q]);
  useEffect(() => {
    list.current?.querySelector('.qs-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const pick = (i: Item | undefined) => {
    if (!i) return;
    close();
    i.run();
  };
  return createPortal(
    <div className="qs-backdrop" onPointerDown={e => e.target === e.currentTarget && close()}>
      <div className="qs" role="dialog" aria-label="Quick switcher">
        <input
          ref={input}
          className="qs-input"
          placeholder="Go to a frame, layer, component or view — type > for commands"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Escape') close();
            else if (e.key === 'ArrowDown') (e.preventDefault(), setActive(a => Math.min(results.length - 1, a + 1)));
            else if (e.key === 'ArrowUp') (e.preventDefault(), setActive(a => Math.max(0, a - 1)));
            else if (e.key === 'Enter') (e.preventDefault(), pick(results[active]));
          }}
        />
        <div className="qs-list" ref={list}>
          {results.map((i, n) => {
            const Icon = ICON[i.kind];
            return (
              <div key={i.id} className={'qs-row' + (n === active ? ' active' : '')} onPointerEnter={() => setActive(n)} onClick={() => pick(i)}>
                <Icon className={'qs-icon ' + i.kind} />
                <span className="qs-label">{i.label}</span>
                {i.detail && <span className="qs-detail">{i.detail}</span>}
              </div>
            );
          })}
          {!results.length && (
            <div className="qs-empty">
              <Hash /> Nothing matches “{q}”
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function QuickSwitcherHost() {
  const open = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => isOpen,
  );
  return open ? <Switcher /> : null;
}
