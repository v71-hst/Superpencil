// What the app's own screens (start page, onboarding, settings) and the editor's file menu know about the app, and the
// questions they ask Rust. Only used in the app; docs/APP.md lists the messages. Every function throws an Error whose
// message can be shown to the user. Nothing here may call useStore while loading (import cycle through host.ts).
import { create } from 'zustand';
import { request } from '../editor/host';
import { useStore } from '../editor/store';

export type ChatState = 'connected' | 'available' | 'missing';
export type Recent = { path: string; name: string; dir: string; t: number; exists: boolean };
export type AppState = {
  version: string;
  platform: 'windows' | 'macos' | 'linux';
  memoryGb: number;
  recents: Recent[];
  /** Set by the page, only stored by Rust. `theme` ('dark' | 'light' | 'system') and `onboarded` are among them. */
  settings: Record<string, any>;
  chats: { node: boolean; claudeCode: ChatState; claudeDesktop: ChatState; codex: ChatState };
};

/** `start`: this window has no design, so it shows the start page (false until Rust has said so). */
export const useAppState = create<{ state: AppState | null; settingsOpen: boolean; start: boolean }>(() => ({ state: null, settingsOpen: false, start: false }));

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

/** Asks where to keep a new design (empty, or `text`), writes it there and opens it. False when the user closed the dialog. */
export async function newDesign(opts: { text?: string; name?: string } = {}): Promise<boolean> {
  return opened(await ask('newDesign', opts));
}

export async function forgetRecent(path: string): Promise<void> {
  await ask('forgetRecent', { path });
  useAppState.setState(s => ({ state: s.state && { ...s.state, recents: s.state.recents.filter(r => r.path !== path) } }));
}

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
  if (key === 'theme') applyTheme(value);
  await ask('setSetting', { key, value });
  tellOtherWindows();
}

// ---------- the theme: the user's choice, in VS Code it is VS Code's ----------

export type ThemeChoice = 'dark' | 'light' | 'system';
const LIGHT = '(prefers-color-scheme: light)';

/** Without a choice yet, the theme stays what it is. The result is kept so that the next window starts in it. */
function applyTheme(choice: ThemeChoice | undefined = useAppState.getState().state?.settings.theme) {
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
