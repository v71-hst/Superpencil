import React, { Suspense, lazy, useEffect, useState } from 'react';
import { ContextMenuHost } from './ui/ContextMenu';
import { QuickSwitcherHost } from './ui/QuickSwitcher';
import { useStore } from './editor/store';
import { chromeMargins, leftShown, resized, rightShown } from './editor/chromeSpace';
import { installDesignPanel } from './editor/designPanel';
import { installShortcuts } from './editor/keys';
import { openDroppedFile, isDesignFile, openFromWorkspace, watchFile } from './editor/fileio';
import { clientToWorld, zoomToFit } from './editor/ops';
import { addPictureFiles, isPictureFile } from './editor/pictures';
import { Canvas, containerAt } from './ui/Canvas';
import { LeftPanel } from './ui/LeftPanel';
import { RightPanel } from './ui/RightPanel';
import { DevicePreview } from './ui/DevicePreview';
import { Playground } from './ui/Playground';
import { Tour } from './ui/Tour';
import { FpsMeter, SectionBar, Toast, TopBar } from './ui/Chrome';
import { Modals, openFigmaImport } from './ui/Modals';
import { Home } from './ui/Home';
import { Presenter } from './ui/Present';
import { isDirty } from './editor/store';
import { hosted, inApp, installVsCodeBridge, post } from './editor/host';
import { lookOf, storedLooks, type Looks } from './app/looks';
import { useAppState } from './app/state';
import { fileMenu } from './editor/fileMenu';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { installDiagnostics } from './editor/diagnostics';
import { installPerf } from './editor/perf';
import { installLibraries } from './editor/libraries';
import { installHistory } from './editor/history';

/** The app's start page: a file of its own, which the extension and the browser build never load. */
const Start = lazy(() => import('./app/Start').then(m => ({ default: m.Start })));

function EditorCrashed({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="home">
      <div className="home-card">
        <h1>Something went wrong in the editor</h1>
        <p style={{ fontFamily: 'var(--mono)', fontSize: 12, whiteSpace: 'pre-wrap' }}>{error.message}</p>
        <p>The error was written to the Superpencil log. Your document is safe — nothing is lost.</p>
        <div className="home-actions">
          <button className="primary" onClick={reset}>
            Try again
          </button>
          <button onClick={() => (hosted ? post({ type: 'reload' }) : location.reload())}>Reload editor</button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const doc = useStore(s => s.doc);
  const file = useStore(s => s.file);
  const left = useStore(leftShown);
  const right = useStore(rightShown);
  const pane = useStore(s => s.pane);
  const uiTheme = useStore(s => s.uiTheme);
  const loadError = useStore(s => (s as any).loadError as string | undefined);
  const start = useAppState(s => s.start);
  const [dragging, setDragging] = useState<false | 'design' | 'picture'>(false);

  useEffect(() => installShortcuts(), []);
  useEffect(() => installVsCodeBridge(), []);
  useEffect(() => installDiagnostics(), []);
  useEffect(() => installDesignPanel(), []);

  useEffect(() => {
    document.documentElement.className = uiTheme;
  }, [uiTheme]);
  const looks = useAppState(s => s.state?.settings.looks as Looks | undefined);
  useEffect(() => {
    if (inApp) document.documentElement.dataset.look = lookOf(uiTheme, looks ?? storedLooks());
  }, [uiTheme, looks]);

  useEffect(() => installPerf(), []);
  useEffect(() => installLibraries(), []);
  useEffect(() => installHistory(), []);

  // A narrow pane shows fewer panels (chromeSpace.ts). The state only changes when the pane crosses a limit.
  useEffect(() => {
    const measure = () => useStore.setState(s => resized(s, innerWidth));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Open ?file=… on startup.
  useEffect(() => {
    const f = new URLSearchParams(location.search).get('file');
    if (f && !inApp) openFromWorkspace(f).catch(err => useStore.getState().notify(String(err)));
  }, []);

  // Fit the document whenever a new file is opened.
  useEffect(() => {
    if (!doc || file?.moved) return;
    // Skip the initial fit if the user already started panning/zooming.
    const before = useStore.getState().view;
    requestAnimationFrame(() => requestAnimationFrame(() => useStore.getState().view === before && zoomToFit(true)));
  }, [file?.name, file?.path]);

  useEffect(() => {
    if (inApp) return; // the window's title is Rust's
    document.title = file ? `${isDirty(useStore.getState()) ? '● ' : ''}${file.name} — pen editor` : 'pen editor';
  });

  useEffect(() => {
    if (!file?.path) return;
    return watchFile(file.path);
  }, [file?.path]);

  useEffect(() => {
    if (inApp) return; // Rust asks for the last edits and about saving before a window closes
    const warn = (e: BeforeUnloadEvent) => {
      if (isDirty(useStore.getState())) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const onDrop = (e: React.DragEvent) => {
    setDragging(false);
    const fig = [...e.dataTransfer.files].find(x => /\.fig$/i.test(x.name));
    if (fig && useStore.getState().doc) {
      e.preventDefault();
      openFigmaImport(fig);
      return;
    }
    const f = [...e.dataTransfer.files].find(x => isDesignFile(x.name));
    // Pictures go where they are dropped: into the frame there, or onto the canvas.
    const pictures = [...e.dataTransfer.files].filter(isPictureFile);
    if (!f && pictures.length && useStore.getState().doc) {
      e.preventDefault();
      void addPictureFiles(pictures, { at: clientToWorld(e.clientX, e.clientY), centred: true, parent: containerAt(e.clientX, e.clientY) });
      return;
    }
    if (!f) {
      if (inApp && !useStore.getState().doc && e.dataTransfer.files.length) useStore.getState().notify('Open a design first, or drop a .spen or .pen file here');
      return;
    }
    e.preventDefault();
    openDroppedFile(f).catch(err => useStore.getState().notify(inApp && err instanceof Error ? err.message : String(err)));
  };

  return (
    <div
      style={{ position: 'fixed', inset: 0, ...chromeMargins(left, right, pane) }}
      onDragOver={e => {
        const files = [...e.dataTransfer.items].filter(i => i.kind === 'file');
        if (files.length) {
          e.preventDefault();
          setDragging(files.some(i => i.type.startsWith('image/')) ? 'picture' : 'design');
        }
      }}
      onDragLeave={e => e.relatedTarget === null && setDragging(false)}
      onDrop={onDrop}
    >
      {doc ? (
        <ErrorBoundary name="editor" fallback={(e, reset) => <EditorCrashed error={e} reset={reset} />}>
          {/* Each part is isolated: a failure in one panel never takes the canvas or the toolbar with it. */}
          <ErrorBoundary name="canvas" resetKey={doc} fallback={(e, reset) => <EditorCrashed error={e} reset={reset} />}>
            <Canvas />
          </ErrorBoundary>
          <ErrorBoundary name="left panel" resetKey={doc}>
            {left && <LeftPanel />}
          </ErrorBoundary>
          <ErrorBoundary name="toolbar">
            <TopBar />
          </ErrorBoundary>
          <ErrorBoundary name="chrome" resetKey={doc}>
            <SectionBar />
          </ErrorBoundary>
          <ErrorBoundary name="design panel" resetKey={doc}>
            <RightPanel />
          </ErrorBoundary>
          <ErrorBoundary name="devices" resetKey={doc}>
            <DevicePreview />
          </ErrorBoundary>
          <ErrorBoundary name="playground" resetKey={doc}>
            <Playground />
          </ErrorBoundary>
        </ErrorBoundary>
      ) : hosted && loadError ? (
        <div className="home">
          <div className="home-card" role="alert">
            <h1>This file can't be opened as a design</h1>
            <p>Part of it is missing or damaged. You can go back to an earlier version; the text it has now is kept as a version too.</p>
            <p style={{ fontFamily: 'var(--mono, monospace)', overflowWrap: 'anywhere' }}>{loadError}</p>
            <div className="home-actions" style={{ marginBottom: 0 }}>
              <button className="primary" onClick={() => useStore.setState({ modal: 'history' })}>
                Version history
              </button>
              {inApp && <button onClick={() => fileMenu.open()}>Open another design…</button>}
            </div>
          </div>
        </div>
      ) : inApp ? (
        // Nothing until Rust says what this window is for: the loading screen of app.html is still there.
        start && (
          <Suspense fallback={null}>
            <Start />
          </Suspense>
        )
      ) : hosted ? (
        <div className="home" style={{ color: 'var(--muted)', fontSize: 13 }}>
          Loading…
        </div>
      ) : (
        <Home />
      )}
      <Modals />
      <ContextMenuHost />
      <QuickSwitcherHost />
      <Presenter />
      <ErrorBoundary name="guide">
        <Tour />
      </ErrorBoundary>
      <Toast />
      <FpsMeter />
      {dragging && <div className="drop-hint">{dragging === 'picture' ? 'Drop the picture to put it here' : 'Drop a .spen or .pen file to open it, or a picture to add it'}</div>}
    </div>
  );
}
