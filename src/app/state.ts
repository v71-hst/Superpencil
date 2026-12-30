// What the app's own screens (start page, onboarding, settings) and the editor's file menu know about the app, and the
// questions they ask Rust. Only used in the app; docs/APP.md lists the messages. Every function throws an Error whose
// message can be shown to the user. Nothing here may call useStore while loading (import cycle through host.ts).
import { create } from 'zustand';
import { request } from '../editor/host';
import { useStore } from '../editor/store';
import { LOOKS_KEY } from './looks';

export type ChatState = 'connected' | 'available' | 'missing';
export type Recent = { path: string; name: string; dir: string; t: number; exists: boolean };
/** A folder of designs; `newest` is the design in it that was changed last. */
export type Project = { path: string; name: string; game: string; description: string; t: number; exists: boolean; count: number; newest: Recent | null };
export type ProjectPage = Project & { designs: Recent[] };
export type AppState = {
  version: string;
  /** The owner's copy: when the page in ~/.pen-editor/app-page was built, while that one is shown (docs/APP.md). */
  page?: number | null;
  /** This is the owner's copy, whatever its page. */
  own?: boolean;
  /** "Update now" does it all (Windows); otherwise the browser downloads the installer. */
  updatesItself?: boolean;
  /** 'x86_64' or 'aarch64' */
  arch?: string;
  platform: 'windows' | 'macos' | 'linux';
  memoryGb: number;
  recents: Recent[];
  projects: Project[];
  /** Where a new project goes unless the user says otherwise. */
  projectsFolder: string;
  /** Set by the page, only stored by Rust. `theme` ('dark' | 'light' | 'system'), `looks` (looks.ts) and `onboarded` are among them. */
  settings: Record<string, any>;
  chats: { node: boolean; claudeCode: ChatState; claudeDesktop: ChatState; codex: ChatState };
};

/** What the project dialog is open for: a new project, or one that is there. */
export type AskedProject = { edit?: Project; done?: (p: Project) => void };
export const askProject = (a: AskedProject) => useAppState.setState({ projectDialog: a });

/** `updating`: a new version is on its way, `done` of it (0 to 1) is here. `start`: this window has no design, so it shows the start page (false until Rust has said so). */
export const useAppState = create<{ state: AppState | null; settingsOpen: boolean; start: boolean; projectDialog: AskedProject | null; updating: { done: number } | null }>(() => ({ state: null, settingsOpen: false, start: false, projectDialog: null, updating: null }));

async function ask<T>(type: string, payload: Record<string, any> = {}): Promise<T> {
  const r = await request<any>(type, payload);
  if (r && typeof r === 'object' && r.error) throw new Error(String(r.error));
  return r as T;
}

/** Settings changed here, and when: an answer that was asked for earlier does not know them yet. */
const changed = new Map<string, { value: any; at: number }>();
let clock = 0;

/** Takes over what Rust says; `asked` is when it was asked (now, for what it says by itself). */
export function setAppState(state: AppState, asked = clock) {
  const settings = { ...state.settings };
  for (const [k, c] of changed) if (c.at > asked) settings[k] = c.value;
  useAppState.setState({ state: { ...state, settings } });
  applyTheme();
}

export async function refreshAppState(): Promise<AppState> {
  const asked = clock;
  setAppState(await ask<AppState>('appState'), asked);
  return useAppState.getState().state!;
}

/** False when the user closed the dialog. */
const opened = (r: any) => !r?.cancelled;

/** Opens a design; without a path the system asks which. False when the user closed that dialog. */
export async function openDesign(path?: string): Promise<boolean> {
  return opened(await ask('openDesign', path ? { path } : {}));
}

/** Asks where to keep a new design (empty, or `text`; `dir` is the folder offered), writes it there and opens it. False when the user closed the dialog. */
export async function newDesign(opts: { text?: string; name?: string; dir?: string } = {}): Promise<boolean> {
  return opened(await ask('newDesign', opts));
}

export async function forgetRecent(path: string): Promise<void> {
  await ask('forgetRecent', { path });
  useAppState.setState(s => ({ state: s.state && { ...s.state, recents: s.state.recents.filter(r => r.path !== path) } }));
}

// ---------- projects ----------

const known = (list: Project[] | undefined, p: Project) => [p, ...(list ?? []).filter(x => x.path !== p.path)];
const listed = (p: Project) => useAppState.setState(s => ({ state: s.state && { ...s.state, projects: known(s.state.projects, p) } }));

/** Makes the folder (in `at`, or where the last one is) and what it says about itself. */
export async function newProject(p: { name: string; game: string; description: string; at?: string }): Promise<ProjectPage> {
  const page = await ask<ProjectPage>('newProject', p);
  listed(page);
  tellOtherWindows();
  return page;
}
/** Any folder can be opened as a project; without a path the system asks which. Null when that dialog was closed. */
export async function openProject(path?: string): Promise<ProjectPage | null> {
  const r = await ask<any>('openProject', path ? { path } : {});
  if (!opened(r)) return null;
  listed(r);
  tellOtherWindows();
  return r;
}
/** What is in the project now. */
export const readProject = (path: string) => ask<ProjectPage>('project', { path });
export async function saveProject(path: string, says: { name: string; game: string; description: string }): Promise<Project> {
  await ask('saveProject', { path, ...says });
  const p = { ...useAppState.getState().state!.projects.find(x => x.path === path)!, path, ...says };
  useAppState.setState(s => ({ state: s.state && { ...s.state, projects: s.state.projects.map(x => (x.path === path ? p : x)) } }));
  tellOtherWindows();
  return p;
}
export async function forgetProject(path: string): Promise<void> {
  await ask('forgetProject', { path });
  useAppState.setState(s => ({ state: s.state && { ...s.state, projects: s.state.projects.filter(p => p.path !== path) } }));
  tellOtherWindows();
}
export const revealProject = (path: string) => ask('revealProject', { path });
export async function pickFolder(at: string): Promise<string | null> {
  const r = await ask<any>('pickFolder', { at });
  return opened(r) ? String(r.path) : null;
}

/** The project a design is in: the nearest folder above it that is one. */
export function projectOf(design: string | undefined): Project | undefined {
  const plain = (p: string) => p.replace(/[\\/]+/g, '/').toLowerCase();
  const all = useAppState.getState().state?.projects ?? [], at = design && plain(design);
  return at ? all.filter(p => at.startsWith(plain(p.path).replace(/\/$/, '') + '/')).sort((a, b) => b.path.length - a.path.length)[0] : undefined;
}

/** Which project the start page shows when it comes next. It is told through this key, once. */
export const SHOW_PROJECT = 'pen.showProject';
/** From a design to the start page, in the same window, at a project or at all of them. Unsaved changes are asked about first; false when the user stayed. */
export async function goHome(project = ''): Promise<boolean> {
  try {
    localStorage.setItem(SHOW_PROJECT, JSON.stringify({ project, t: Date.now() }));
  } catch {
    /* it shows all of them */
  }
  const gone = opened(await ask('goHome'));
  if (!gone) localStorage.removeItem(SHOW_PROJECT);
  return gone;
}

/** Gets and starts the installer of that version. The app closes and comes back; false when the user kept a design open. */
export const updateNow = async (version: string) => opened(await ask('update', { version }));
/** What lies ready for the owner's copy. */
export const ownUpdate = () => ask<{ version: string } | null>('ownUpdate');

/** A `data:` picture of that design, or null when there is none. */
export const recentPicture = (path: string) => ask<string | null>('recentPicture', { path });

/** Connects an AI chat program; the answer says what was done, in a sentence for the user. */
export async function connectChat(to: 'claude-code' | 'claude-desktop' | 'codex'): Promise<string> {
  const r = await ask<{ message?: string }>('connect', { to });
  await refreshAppState().catch(() => undefined);
  return r?.message ?? 'Connected.';
}

/** Settings and recent designs are shared by every window: this key changes with them, so the others ask again. */
const CHANGED_KEY = 'pen.appChanged';
let told = 0;

export function tellOtherWindows() {
  try {
    localStorage.setItem(CHANGED_KEY, `${Date.now()}.${++told}`);
  } catch {
    /* they know when they are opened again */
  }
}

export async function setSetting(key: string, value: any): Promise<void> {
  changed.set(key, { value, at: ++clock });
  useAppState.setState(s => ({ state: s.state && { ...s.state, settings: { ...s.state.settings, [key]: value } } }));
  if (key === 'theme' || key === 'looks') applyTheme();
  await ask('setSetting', { key, value });
  tellOtherWindows();
}

// ---------- the theme: the user's choice, in VS Code it is VS Code's ----------

export type ThemeChoice = 'dark' | 'light' | 'system';
const LIGHT = '(prefers-color-scheme: light)';

/** Without a choice yet, the theme stays what it is. The result is kept so that the next window starts in it. The look
    of the theme is set by App.tsx. */
function applyTheme() {
  const { theme: choice, looks } = useAppState.getState().state?.settings ?? {};
  try {
    if (looks) localStorage.setItem(LOOKS_KEY, JSON.stringify(looks));
  } catch {
    /* only for this window */
  }
  const theme = choice === 'system' ? (matchMedia(LIGHT).matches ? 'light' : 'dark') : choice;
  if (theme !== 'dark' && theme !== 'light') return;
  if (useStore.getState().uiTheme !== theme) useStore.setState({ uiTheme: theme });
  try {
    localStorage.setItem('pen.uiTheme', theme);
  } catch {
    /* only for this window */
  }
}

/** Keeps the theme and the settings in step with the system and the other windows. The state itself comes with 'start' or after 'load'. */
export function installAppState() {
  matchMedia(LIGHT).addEventListener('change', () => applyTheme());
  window.addEventListener('storage', e => {
    if (e.key === CHANGED_KEY) void refreshAppState().catch(() => undefined);
  });
}
