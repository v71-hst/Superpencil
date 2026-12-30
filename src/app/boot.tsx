// Starts the editor and what the app adds to it. Loaded by main.tsx once the loading screen is on screen.
import React, { useEffect, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../App';
import { useStore } from '../editor/store';
import { skiaStatus } from '../skia/SkiaLayer';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { Loading, hideLoading, loadingFailed, useLoading } from './Loading';
import { Onboarding } from './Onboarding';
import { ProjectDialog } from './Projects';
import { Settings } from './Settings';
import { UpdateCard } from './Updates';
import { useAppState } from './state';
// Inter, which designs use unless they say otherwise: from the app's own files (index.html gets it from Google).
import '@fontsource/inter/100.css';
import '@fontsource/inter/200.css';
import '@fontsource/inter/300.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/inter/900.css';
import '../styles.css';
import './app.css';
import './looks.css';

/** The canvas has something on it (or cannot have). Never waited for longer than this. */
const CANVAS_MS = 1500;
const SLOW_MS = 20_000;

/** Takes the loading screen away as soon as there is something behind it. */
function Curtain() {
  const doc = useStore(s => !!s.doc);
  const error = useStore(s => !!(s as any).loadError);
  const opening = useLoading(s => s.opening);
  const shown = useLoading(s => s.shown);

  useEffect(() => {
    if (doc || error) useLoading.setState({ opening: null });
  }, [doc, error]);

  useEffect(() => {
    if (doc) {
      const until = performance.now() + CANVAS_MS;
      const t = setInterval(() => {
        const s = skiaStatus();
        if (s.draws || s.surface === 'failed' || performance.now() > until) {
          clearInterval(t);
          hideLoading();
        }
      }, 40);
      return () => clearInterval(t);
    }
    if (error || (shown && !opening)) return hideLoading();
    if (shown) return;
    const t = setTimeout(() => loadingFailed('This is taking longer than usual', 'The design may be very large. You can wait, or start over.'), SLOW_MS);
    return () => clearTimeout(t);
  }, [doc, error, opening, shown]);

  return !doc && !error && opening ? <Loading name={opening} /> : null;
}

/** Tells the window's buttons (frame.ts) what they stand over. */
function Corner() {
  const over = useStore(s => (!s.doc ? '' : s.presenting === null || s.presenting === undefined ? 'design' : 'present'));
  useLayoutEffect(() => {
    document.documentElement.dataset.window = over;
  }, [over]);
  return null;
}

function Crashed({ error }: { error: Error }) {
  useEffect(() => loadingFailed('Something went wrong', `${error.message} Saved designs are not affected.`), [error]);
  return null;
}

export function boot() {
  void import('./Start'); // fetched now, so that it is there when Rust says that this window needs it
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary name="app" fallback={e => <Crashed error={e} />}>
      <App />
      <ErrorBoundary name="settings of the app">
        <Settings />
      </ErrorBoundary>
      <ErrorBoundary name="project">
        <ProjectDialog />
      </ErrorBoundary>
      <ErrorBoundary name="updates">
        <UpdateCard />
      </ErrorBoundary>
      <ErrorBoundary name="introduction">
        <Onboarding />
      </ErrorBoundary>
      <Curtain />
      <Corner />
    </ErrorBoundary>,
  );
}
