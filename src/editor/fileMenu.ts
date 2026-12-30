// The file commands of the app: the menu under the file's name (ui/Chrome.tsx) and Ctrl+N / Ctrl+O. Rust shows the
// dialogs and decides which window a design opens in (this one when it has none yet).
import type { MenuItem } from '../ui/common';
import { newDesign, openDesign, useAppState } from '../app/state';
import { saveCopyAs, saveDoc, saveDocAs } from './fileio';
import { post } from './host';
import { useStore } from './store';

/** Runs one of the app's requests; what goes wrong is said in a toast. */
const run = (p: Promise<unknown>) => void p.catch(e => useStore.getState().notify(e instanceof Error ? e.message : String(e)));

export const fileMenu = {
  newDesign: () => run(newDesign()),
  open: (path?: string) => run(openDesign(path)),
};

const SHOW_IN = { windows: 'Show in Explorer', macos: 'Show in Finder', linux: 'Show in folder' };
const RECENT = 10;

export function appFileMenu(): MenuItem[] {
  const app = useAppState.getState().state;
  const here = useStore.getState().file?.place;
  const recents = (app?.recents ?? []).filter(r => r.exists && r.path !== here).slice(0, RECENT);
  return [
    { label: 'New design…', kbd: 'Ctrl+N', onClick: fileMenu.newDesign },
    { label: 'Open…', kbd: 'Ctrl+O', onClick: () => fileMenu.open() },
    ...(recents.length ? [{ label: 'Open recent', items: recents.map(r => ({ label: r.name, kbd: r.dir.split(/[\\/]/).filter(Boolean).pop() ?? '', onClick: () => fileMenu.open(r.path) })) }] : []),
    { sep: true },
    { label: 'Save', kbd: 'Ctrl+S', onClick: () => void saveDoc() },
    { label: 'Save as…', kbd: 'Ctrl+Shift+S', onClick: () => void saveDocAs() },
    { label: 'Save a copy as .pen (pen.dev)…', onClick: () => void saveCopyAs('.pen') },
    { label: 'Save a copy as .spen (Superpencil)…', onClick: () => void saveCopyAs('.spen') },
    { label: SHOW_IN[app?.platform ?? 'windows'], onClick: () => post({ type: 'revealDesign' }) },
    { sep: true },
    { label: 'Version history', onClick: () => useStore.setState({ modal: 'history' }) },
    { label: 'Settings', kbd: 'Ctrl+,', onClick: () => useAppState.setState({ settingsOpen: true }) },
  ];
}
