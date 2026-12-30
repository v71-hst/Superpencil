// The program around the editor: VS Code's extension (extension/extension.ts) or the Superpencil app (Rust, reached
// through src/app/hostApi.ts). Both get and send the same messages; docs/APP.md lists them. In a plain browser (the
// dev server) there is none, and nothing here does anything.
import { appApi, editsOnTheWay } from '../app/hostApi';
import { installAppState, refreshAppState, setAppState, tellOtherWindows, useAppState } from '../app/state';
import { useStore } from './store';
import { applyDefaultPerfMode } from './perf';
import { parsePen, serialize } from './fileio';
import { handleAgentRequest } from './agent';
import { bringAssets } from './crossCopy';
import { invalidateAssets } from '../render/scripts';
import { log, uiSnapshot } from './diagnostics';

declare function acquireVsCodeApi(): { postMessage(m: any): void; getState(): any; setState(s: any): void };

export const vscodeApi = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;
/** VS Code only: for what VS Code itself does or cannot do (undo, its menus, printing). */
export const inVsCode = !!vscodeApi;
/** The Superpencil app. */
export const inApp = !vscodeApi && !!appApi;
/** Either: something outside the page has the file, the clipboard and the dialogs. */
export const hosted = inVsCode || inApp;
const api = vscodeApi ?? appApi;

let baseUri = '';
let fileName = '';
let lastSentText: string | null = null;
let lastSyncedDoc: any = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** App: the document that is being saved. The user may go on editing before 'saved' arrives. */
let savingDoc: any = null;
let reqId = 0;
const pending = new Map<number, (v: any) => void>();

/** Where files beside the design are read from, with a / at the end ('' without a host). */
export function vscodeBaseUri() {
  return baseUri;
}

export function post(msg: any) {
  if (inApp && (msg.type === 'save' || msg.type === 'saveAs')) savingDoc = useStore.getState().doc;
  api?.postMessage(msg);
}

/** Request/response round trip to the host. */
export function request<T = any>(type: string, payload: any = {}): Promise<T> {
  const id = ++reqId;
  return new Promise(resolve => {
    pending.set(id, resolve);
    post({ type, id, ...payload });
  });
}

/** Why the file's text cannot be shown as a design at the moment (null: it can). */
function setLoadError(error: string | null) {
  if (((useStore.getState() as any).loadError ?? null) !== error) useStore.setState({ loadError: error ?? undefined } as any);
}

/** Pushes the current document text to the host, which saves it (VS Code also owns undo). True when there was any. */
export function flushEdits(): boolean {
  clearTimeout(timer);
  timer = undefined;
  const { doc } = useStore.getState();
  if (!doc || doc === lastSyncedDoc) return false;
  lastSyncedDoc = doc;
  const text = serialize(doc);
  if (text === lastSentText) return false;
  lastSentText = text;
  post({ type: 'edit', text });
  setLoadError(null);
  return true;
}

/** Connects the editor to the program around it (VS Code or the app; nothing happens in a browser). */
export function installVsCodeBridge() {
  if (!api) return;
  window.addEventListener('message', ev => {
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    // The app's messages have no sender: anything else comes from a page shown inside this one.
    if (inApp && (ev as MessageEvent).source) return;
    if (inApp && onlyInApp(m)) return;
    switch (m.type) {
      case 'load': {
        baseUri = m.baseUri ?? '';
        fileName = m.fileName ?? '';
        if (inApp) enterDesign();
        else if (m.theme) useStore.setState({ uiTheme: m.theme });
        if (applyDefaultPerfMode(m.memoryGb)) setTimeout(() => useStore.getState().notify(`Performance mode is on (this PC has ${Math.round(m.memoryGb)} GB of memory). Turn it off with the lightning button by the zoom control.`), 1200);
        try {
          const doc = parsePen(m.text);
          lastSentText = m.text;
          lastSyncedDoc = doc;
          useStore.getState().openDoc(doc, { name: m.fileName, path: null, ...(m.path ? { place: m.path } : {}) });
          if (m.dirty) useStore.setState({ savedDoc: null });
          setLoadError(null);
        } catch (e) {
          setLoadError(String(e));
        }
        break;
      }
      case 'update': {
        // The document changed outside the webview (text editor, undo/redo, AI agent, git…).
        if (m.text === lastSentText) return;
        try {
          const doc = parsePen(m.text);
          // App: an edit that crossed this message on its way reaches Rust after it, which would then have that text
          // while this shows the file's. The last word is what is on screen.
          if (inApp && editsOnTheWay()) post({ type: 'edit', text: m.text });
          lastSentText = m.text;
          lastSyncedDoc = doc;
          const s = useStore.getState();
          // The file could not be opened as a design until now: this is the first time it can.
          if (!s.doc) s.openDoc(doc, { name: fileName, path: null });
          else if (inApp) {
            // The editor's own undo: what was here before is one step back, unsaved edits included.
            const past = [...s.past.slice(-199), s.doc];
            useStore.setState({ doc, savedDoc: m.dirty ? null : doc, past, future: [], lastMerge: null, editingKey: null, crop: null, gradientEdit: null, pathEdit: null, selection: s.selection.filter(k => keyExists(doc, k)) });
          } else useStore.setState({ doc, savedDoc: doc, editingKey: null, selection: s.selection.filter(k => keyExists(doc, k)) });
          setLoadError(null);
        } catch (e) {
          // Invalid JSON while the user is typing in a text editor: the design stays as it was until the text parses.
          // The file no longer holds the text sent last, so putting that very text back is a change again.
          lastSentText = null;
          setLoadError(String(e));
        }
        break;
      }
      case 'editRefused':
        // The host did not take the last edit: the next one sends the whole design again.
        lastSentText = null;
        lastSyncedDoc = null;
        break;
      case 'saved':
        if (inApp) markSavedInApp();
        else useStore.getState().markSaved();
        break;
      case 'theme':
        useStore.setState({ uiTheme: m.theme });
        break;
      case 'locks':
        useStore.setState({ locks: m.locks ?? [] });
        break;
      case 'assetsChanged':
        invalidateAssets();
        break;
      case 'mcp':
        // Request from an AI agent (via the extension's MCP bridge).
        {
          const t0 = performance.now();
          Promise.resolve()
            .then(() => {
              // Edits not sent yet belong to the version kept before the AI's change. Only waits when one is due.
              if (m.write && m.method !== 'restoreVersion' && (flushEdits() || m.keep)) return request('history', { op: 'beforeAi' });
            })
            .then(() => handleAgentRequest(m.method, m.params ?? {}))
            .then(result => {
              if (m.write) flushEdits();
              post({ type: 'mcpResult', id: m.id, result });
              log('info', `mcp ${m.method} ok in ${Math.round(performance.now() - t0)}ms`);
              checkUiAfter(m.method);
            })
            .catch(err => {
              post({ type: 'mcpResult', id: m.id, error: err instanceof Error ? err.message : String(err) });
              log('warn', `mcp ${m.method} failed: ${err instanceof Error ? err.message : err}`);
              checkUiAfter(m.method);
            });
        }
        break;
      case 'response': {
        const r = pending.get(m.id);
        pending.delete(m.id);
        r?.(m.result);
        break;
      }
    }
  });
  useStore.subscribe((s, prev) => {
    if (s.doc && s.doc !== prev.doc && s.doc !== lastSyncedDoc) {
      clearTimeout(timer);
      timer = setTimeout(flushEdits, 250);
    }
  });
  window.addEventListener('blur', flushEdits);
  if (inApp) installAppState();
  post({ type: 'ready' });
}

// ---------- only in the app ----------

/** Rust says this when the file has every edit it got: the last one sent, or the one saved if a newer is on its way. */
function markSavedInApp() {
  const saved = editsOnTheWay() ? savingDoc : lastSyncedDoc;
  savingDoc = null;
  if (saved) useStore.setState({ savedDoc: saved });
}

/** This window has a design now, which also makes it a recent one. */
function enterDesign() {
  savingDoc = null;
  useAppState.setState({ start: false });
  void refreshAppState().then(tellOtherWindows, () => undefined);
}

/** With the slash at the end, which a drive's own folder (C:\) needs. */
const folderOf = (path: string) => path.replace(/[^\\/]*$/, '');

/** The messages VS Code has no need of. True when `m` was one. */
function onlyInApp(m: any): boolean {
  const s = useStore.getState();
  switch (m.type) {
    case 'start':
      // No design in this window: the start page (App.tsx).
      clearTimeout(timer);
      baseUri = fileName = '';
      lastSentText = lastSyncedDoc = savingDoc = null;
      s.closeDoc();
      useStore.setState({ modal: null, presenting: null, pending: null, stateView: null, locks: [] });
      setLoadError(null);
      if (m.state) setAppState(m.state);
      useAppState.setState({ start: true });
      return true;
    case 'flush':
      // Asked before the window closes. A field that is being typed in hands over its text when it loses the focus.
      (document.activeElement as HTMLElement | null)?.blur?.();
      flushEdits();
      post({ type: 'flushed', id: m.id });
      return true;
    case 'updating':
      // How far the new version is; null when nothing came of it.
      useAppState.setState({ updating: m.step ?? null });
      return true;
    case 'notice':
      s.notify(String(m.text ?? ''));
      return true;
    case 'theme':
      // The theme is the user's choice here; this says that it was made in another window.
      void refreshAppState().catch(() => undefined);
      return true;
    case 'moved': {
      // Save As: the same design, now in another file. View, undo and selection stay.
      const from = s.file?.place;
      baseUri = m.baseUri ?? baseUri;
      fileName = m.fileName ?? fileName;
      useStore.setState({ file: { name: fileName, path: null, place: m.path ?? undefined, moved: true } });
      if (!m.dirty) markSavedInApp();
      if (from && m.path && folderOf(from) !== folderOf(m.path)) void bringAssets(folderOf(from)).finally(invalidateAssets);
      void refreshAppState().then(tellOtherWindows, () => undefined);
      return true;
    }
  }
  return false;
}

/** After an agent request, verify the editor UI is intact; log a full snapshot if anything is missing. */
function checkUiAfter(method: string) {
  setTimeout(() => {
    const snap = uiSnapshot();
    const v = snap.view;
    if (!snap.dom.toolbar || !snap.dom.canvas || !isFinite(v.x) || !isFinite(v.y) || !isFinite(v.zoom) || snap.presenting !== null || snap.modal) {
      log('error', `UI problem after mcp ${method}`, snap);
    }
  }, 400);
}

function keyExists(doc: any, key: string) {
  const id = key.split('/')[0];
  const walk = (nodes: any[]): boolean => nodes.some(n => n?.id === id || (n?.children && walk(n.children)));
  return walk(doc.children ?? []);
}

/** Saves a data URL to disk: via the host's save dialog, or a browser download. */
export function downloadDataUrl(name: string, dataUrl: string) {
  if (hosted) {
    post({ type: 'download', name, dataUrl });
    return;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = name;
  a.click();
}

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise(res => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.readAsDataURL(b);
  });
}
