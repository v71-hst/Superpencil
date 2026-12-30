// Looks on GitHub whether there is a newer version, and says so on a small card. Nothing is downloaded or installed by
// itself: Download opens the installer's address in the browser, and "Not now" is an answer. The page asks GitHub directly
// (its list of releases is public and needs no sign-in); nothing about the user or their designs is sent.
import React, { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useStore } from '../editor/store';
import { openPage } from './Settings';
import { useStage } from './stage';
import { useAppState, type AppState } from './state';

const LIST = 'https://api.github.com/repos/v71-hst/Superpencil/releases?per_page=15';
const PAGES = 'https://github.com/v71-hst/Superpencil/releases/';
/** Asked for this often; "Not now" is good for three days, or until something newer comes. */
const EVERY = 6 * 3_600_000;
const QUIET = 3 * 86_400_000;
const FIRST = 8000;

/** `file`: the installer for this computer. Kept in localStorage, so that all windows ask once between them. */
export type Update = { version: string; page: string; file: string };
type Kept = { t: number; update: Update | null; quiet?: { version: string; until: number } };
const KEY = 'pen.update';
function kept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (k && typeof k.t === 'number') return k;
  } catch {
    /* as if it had never been asked */
  }
  return { t: 0, update: null };
}
export const useUpdate = create<Kept>(() => kept());
function keep(k: Partial<Kept>) {
  const all = { ...kept(), ...k };
  useUpdate.setState(all);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* only this window knows */
  }
}

/** "v3.1.0" and "app-v3.1" as numbers. Null for anything else, trial versions such as 3.1.0-beta included. */
const numbers = (v: string) => /^(?:app-)?v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(v.trim())?.slice(1).map(n => Number(n ?? 0)) ?? null;
export function isNewer(a: string, b: string): boolean {
  const x = numbers(a), y = numbers(b);
  if (!x || !y) return false;
  const i = x.findIndex((n, i) => n !== y[i]);
  return i >= 0 && x[i] > y[i];
}

/** How this computer's installer is called (docs/RELEASE_APP.md). */
function installer(state: Pick<AppState, 'platform' | 'arch'>): RegExp {
  if (state.platform === 'windows') return /_x64-setup\.exe$/;
  if (state.platform === 'linux') return /_amd64\.AppImage$/;
  return state.arch === 'x86_64' ? /_x64\.dmg$/ : /_aarch64\.dmg$/;
}

/** The newest release that has an installer for this computer, if it is newer than the app. */
export function newest(releases: any, state: Pick<AppState, 'version' | 'platform' | 'arch'>): Update | null {
  let best: Update | null = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const version = numbers(String(r?.tag_name ?? ''))?.join('.');
    if (!version || r.draft || r.prerelease || !isNewer(version, best?.version ?? state.version)) continue;
    const file = (Array.isArray(r.assets) ? r.assets : []).find((a: any) => installer(state).test(String(a?.name)))?.browser_download_url;
    if (typeof file !== 'string' || !file.startsWith(PAGES) || !String(r.html_url).startsWith(PAGES)) continue;
    best = { version, page: r.html_url, file };
  }
  return best;
}

/** Asks GitHub now. Throws when it cannot be reached. */
export async function lookForUpdate(state: AppState): Promise<Update | null> {
  const r = await fetch(LIST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit' });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const update = newest(await r.json(), state);
  keep({ t: Date.now(), update });
  return update;
}

/** What is there to be had, as far as is known. An answer from before the last update does not count any more. */
export function useNewer(): Update | null {
  const version = useAppState(s => s.state?.version);
  const update = useUpdate(s => s.update);
  return update && version && isNewer(update.version, version) ? update : null;
}
/** The owner's copy takes its page from a folder; a release over it would end that (docs/APP.md). */
export const ownCopy = (state: AppState | null) => !!(state?.own || state?.page);
export const wantsUpdates = (state: AppState | null) => state?.settings.updates !== false;

export function UpdateCard() {
  const state = useAppState(s => s.state);
  const update = useNewer();
  const quiet = useUpdate(s => s.quiet);
  const busy = useStage(s => s.phase !== 'off');
  const design = useStore(s => !!s.doc), presenting = useStore(s => s.presenting !== null && s.presenting !== undefined);
  const [, tick] = useState(0);
  const looks = !!state && wantsUpdates(state) && !ownCopy(state);

  useEffect(() => {
    if (!looks) return;
    const look = () => {
      tick(n => n + 1); // "Not now" may be over
      const now = useAppState.getState().state;
      // Without the internet nothing is said: it is asked again later.
      if (now && Date.now() - kept().t > EVERY) void lookForUpdate(now).catch(() => undefined);
    };
    const first = setTimeout(look, FIRST), again = setInterval(look, 30 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [looks]);
  useEffect(() => {
    // Another window asked, or was told "Not now". The settings show it too, so this goes on when the card is turned off.
    const others = (e: StorageEvent) => e.key === KEY && useUpdate.setState(kept(), true);
    window.addEventListener('storage', others);
    return () => window.removeEventListener('storage', others);
  }, []);

  if (!looks || !update || busy || presenting || (quiet?.version === update.version && Date.now() < quiet.until)) return null;
  const later = () => keep({ quiet: { version: update.version, until: Date.now() + QUIET } });
  return (
    <div className={'update-card' + (design ? ' over-design' : '')} role="status">
      <div>
        <b>Superpencil {update.version} is out</b>
        <span>You have {state.version}. Your designs stay as they are.</span>
      </div>
      <button className="app-link" onClick={() => openPage(update.page)}>
        What’s new
      </button>
      <button className="app-btn small" onClick={later}>
        Not now
      </button>
      <button
        className="app-btn small primary"
        title="Opens the download in your browser. Save your designs and close Superpencil before you run it."
        onClick={() => {
          openPage(update.file);
          later();
          useStore.getState().notify('The installer is downloading in your browser. Close Superpencil before you run it.');
        }}
      >
        Download
      </button>
    </div>
  );
}
