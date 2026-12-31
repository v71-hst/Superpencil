// Global keyboard shortcuts (mirroring pen.dev / Figma conventions).
import { useStore } from './store';
import { toggleFrameStatus } from './frameStatus';
import { togglePanel } from './chromeSpace';
import { toggleDesignPanel } from './designPanel';
import { arrowPan, smoothZoomBy, smoothZoomTo, zoomSettings } from './smoothZoom';
import { copyStyle, pasteStyle } from './layerTools';
import { goToView, saveView } from './savedViews';
import { pressesControl, watchKeyNav } from './keyNav';
import { makeAutoLayout, tidyUp } from './tidy';
import { openRenameMany } from './rename';
import { openQuickSwitcher } from '../ui/QuickSwitcher';
import { currentTree } from './tree';
import {
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  nudge,
  paste,
  reorder,
  selectAll,
  setZoom,
  toggleComponent,
  ungroupSelection,
  zoomBy,
  zoomToFit,
  zoomToKeys,
  toggleLayersHidden,
} from './ops';
import { saveDoc, saveDocAs } from './fileio';
import { confirmDiscard, stepSection } from '../ui/Chrome';
import { flushEdits, inApp, inVsCode } from './host';
import { useAppState } from '../app/state';
import { fileMenu } from './fileMenu';
import { stopPicking } from './eyedropper';
import { watchPasteEvents } from './pictures';

function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function installShortcuts() {
  watchKeyNav();
  watchPasteEvents();
  const onKey = (e: KeyboardEvent) => {
    const s = useStore.getState();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    // File shortcuts work everywhere.
    if (mod && k === 's') {
      e.preventDefault();
      if (s.doc) (e.shiftKey ? saveDocAs : saveDoc)();
      return;
    }
    if (inApp && mod && !e.altKey && !e.shiftKey && (k === 'n' || k === 'o' || k === ',')) {
      e.preventDefault();
      if (e.repeat) return;
      if (k === ',') useAppState.setState(a => ({ settingsOpen: !a.settingsOpen }));
      else k === 'n' ? fileMenu.newDesign() : fileMenu.open();
      return;
    }
    if (mod && k === 'o' && !inVsCode && !inApp) {
      e.preventDefault();
      if (confirmDiscard()) s.closeDoc();
      return;
    }
    if (!s.doc || typing(e) || s.modal || s.presenting !== null || useAppState.getState().settingsOpen || pressesControl(e)) return;

    if (mod) {
      // Ctrl+P: quick switcher (frames, layers, components, views, commands).
      if (k === 'p' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        return openQuickSwitcher();
      }
      // Ctrl+Alt+1..9: save the view in that slot (savedViews.ts).
      if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
        e.preventDefault();
        return saveView(Number(e.code.slice(5)));
      }
      // In VS Code, undo/redo belong to the text document (VS Code routes Ctrl+Z there). In the app they are ours.
      if (inVsCode && (k === 'z' || k === 'y')) {
        flushEdits();
        return;
      }
      if (k === 'z') {
        e.preventDefault();
        return e.shiftKey ? s.redo() : s.undo();
      }
      if (k === 'y') {
        e.preventDefault();
        return s.redo();
      }
      if (k === 'c' && !e.altKey) return void copySelection();
      if (k === 'x') return void copySelection(true);
      if (k === 'v') {
        e.preventDefault();
        if (e.altKey) return void pasteStyle();
        return void paste(undefined, e.shiftKey ? 'inPlace' : 'normal');
      }
      if (k === 'c' && e.altKey) {
        e.preventDefault();
        return void copyStyle();
      }
      if (k === 'd') {
        e.preventDefault();
        return duplicateSelection();
      }
      if (k === 'a') {
        e.preventDefault();
        return selectAll();
      }
      if (k === 'g') {
        e.preventDefault();
        if (e.shiftKey) return ungroupSelection();
        return groupSelection(e.altKey);
      }
      if (k === 't' && e.altKey) {
        e.preventDefault();
        return tidyUp();
      }
      if (k === 'k' && e.altKey) {
        e.preventDefault();
        return toggleComponent();
      }
      if (k === 'h' && e.shiftKey) {
        e.preventDefault();
        return toggleLayersHidden(s.selection);
      }
      if (k === 'r') {
        e.preventDefault();
        if (openRenameMany()) return;
        const row = document.querySelector<HTMLElement>(`[data-row="${CSS.escape(s.selection[0] ?? '')}"]`);
        row?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        return;
      }
      if (e.key === ']' || e.key === '}') {
        e.preventDefault();
        return reorder(e.shiftKey ? 'front' : 'forward');
      }
      if (e.key === '[' || e.key === '{') {
        e.preventDefault();
        return reorder(e.shiftKey ? 'back' : 'backward');
      }
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        return zoomSettings().classic ? smoothZoomBy(1.25, undefined, undefined, true) : smoothZoomBy(1 + Math.max(0.1, zoomSettings().wheelStep) * (e.shiftKey && (e.ctrlKey || e.metaKey) ? 1 / zoomSettings().fineFactor : 1.6));
      }
      if (e.key === '-') {
        e.preventDefault();
        return zoomSettings().classic ? smoothZoomBy(1 / 1.25, undefined, undefined, true) : smoothZoomBy(1 / (1 + Math.max(0.1, zoomSettings().wheelStep) * (e.shiftKey && (e.ctrlKey || e.metaKey) ? 1 / zoomSettings().fineFactor : 1.6)));
      }
      if (e.key === '0') {
        e.preventDefault();
        return smoothZoomTo(1);
      }
      if (e.shiftKey && (e.key === '|' || e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        return toggleDesignPanel();
      }
      if (e.key === '\\') {
        e.preventDefault();
        return s.set(togglePanel(s, 'left'));
      }
      if (e.key === '/') {
        e.preventDefault();
        return s.set({ modal: 'shortcuts' });
      }
      if (e.key === 'Enter' && e.altKey) return s.set({ presenting: 0 });
      if (k === 'f') {
        e.preventDefault();
        return s.set({ modal: 'find' });
      }
      return;
    }

    if (e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
      e.preventDefault();
      return goToView(Number(e.code.slice(5)));
    }
    if (e.shiftKey && e.code === 'KeyP') return s.set({ tool: 'aipen' });
    if (e.shiftKey && (e.code === 'Digit1' || e.key === '!')) return zoomToFit();
    if (e.shiftKey && (e.code === 'Digit2' || e.key === '@')) return zoomToKeys(s.selection, 8);
    if (e.shiftKey && (e.code === 'Digit0' || e.key === ')')) return setZoom(1);

    switch (e.key) {
      case 'PageDown':
      case 'PageUp':
        if (s.viewer !== 'sections') return;
        e.preventDefault();
        return stepSection(e.key === 'PageDown' ? 1 : -1);
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        return deleteSelection();
      case 'Escape': {
        if (s.pickColor) return stopPicking();
        if (s.tool !== 'select') return s.set({ tool: 'select' });
        if (s.openComment) return s.set({ openComment: null });
        if (s.stateView) return s.set({ stateView: null });
        const tree = currentTree();
        const p = s.selection[0] ? tree?.parent.get(s.selection[0]) : null;
        return s.select(p ? [p.key] : []);
      }
      case 'Enter': {
        const tree = currentTree();
        const n = s.selection[0] ? tree?.byKey.get(s.selection[0]) : null;
        if (!n) return;
        e.preventDefault();
        if (n.type === 'text') return s.set({ editingKey: n.key });
        if (n.type === 'path') return s.set({ pathEdit: { key: n.key } });
        if (n.children.length) return s.select(n.children.map(c => c.key));
        return;
      }
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault();
        if (!s.selection.length && !zoomSettings().classic) return arrowPan(e.key, e.shiftKey);
        const d = e.shiftKey ? 10 : 1;
        return nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
      }
    }
    // Design status on top-level frames: Alt+G up to date, Alt+R out of date (pressed again: cleared). By key position,
    // since Alt changes the character on a Mac keyboard.
    if (e.altKey && !e.shiftKey && (e.code === 'KeyG' || e.code === 'KeyR') && s.selection.length) {
      e.preventDefault();
      return toggleFrameStatus(s.selection, e.code === 'KeyG' ? 'current' : 'outdated');
    }
    if (k === 'a' && e.shiftKey && !e.altKey) {
      e.preventDefault();
      return makeAutoLayout();
    }
    if (e.altKey || e.shiftKey) return;
    const tools: Record<string, any> = { v: 'select', k: 'scale', r: 'rect', o: 'ellipse', p: 'pen', t: 'text', f: 'frame', a: 'frame', n: 'note', h: 'hand', c: 'comment', i: 'eyedropper' };
    if (tools[k]) {
      const t = tools[k];
      if (s.pickColor) s.set({ pickColor: null });
      if (t === 'rect' || t === 'ellipse') s.set({ shapeTool: t });
      if (t === 'select' || t === 'scale') s.set({ selectTool: t });
      s.set({ tool: t });
    }
  };
  window.addEventListener('keydown', onKey);
  const browser = inApp ? keepBrowserAway() : undefined;
  return () => {
    window.removeEventListener('keydown', onKey);
    browser?.();
  };
}

/**
 * The app's page is a web page: without this F5 would reload it, Ctrl+P print it, a right-click offer "Reload", and a
 * file dropped beside the canvas take its place. The editor's own handlers for the same keys still run.
 */
function keepBrowserAway(): () => void {
  const off = new AbortController();
  const o = { capture: true, signal: off.signal };
  window.addEventListener(
    'keydown',
    e => {
      const k = e.key.toLowerCase();
      if (['f3', 'f5', 'f7'].includes(k) || ((e.ctrlKey || e.metaKey) && !e.altKey && ['f', 'g', 'j', 'o', 'p', 'r', 's', 'u'].includes(k))) e.preventDefault();
    },
    o,
  );
  // In a text field the system's menu has Copy and Paste.
  window.addEventListener('contextmenu', e => !(e.target as Element | null)?.closest?.('input, textarea, [contenteditable]') && e.preventDefault(), o);
  for (const t of ['dragover', 'drop'] as const) window.addEventListener(t, e => [...(e.dataTransfer?.types ?? [])].includes('Files') && e.preventDefault(), o);
  return () => off.abort();
}
