// The start page: what a window without a design shows. Start something on the left, go on with something on the right.
// Recent designs lie there as frames do on the canvas: a label above each, a blue outline under the pointer, and the
// chosen one has its corner handles.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { ROBLOX_DEVICES, type RobloxDevice } from '../editor/robloxScreens';
import { useLoading } from './Loading';
import { openSettings } from './Settings';
import { SPRING, SPRING_MS, dice } from './film';
import { calm, useStage } from './stage';
import { forgetRecent, newDesign, openDesign, recentPicture, refreshAppState, useAppState, type AppState, type Recent } from './state';
import example from './art/example.json'; // a design like any other: rename it to .spen to change it

// ---------- what can be started ----------

export const EXAMPLE = 'Tackle shop';
// Written so that every bundler understands it (the tests bundle this file too).
export const examplePicture = new URL('./art/example-shop.jpg', import.meta.url).href;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const newBlank = () => newDesign({ name: 'Untitled' });
export const newFromExample = () => newDesign({ name: EXAMPLE, text: JSON.stringify(example, null, 2) });

/** A design with one empty screen of that device, the same frame as "Roblox screen" in the editor makes. */
export function screenDesign(dev: RobloxDevice): string {
  const screen = { type: 'frame', id: 'screen', name: dev.name, x: 0, y: 0, width: dev.w, height: dev.h, fill: '#1E1F24', clip: true, layout: 'none', robloxDevice: dev.id, children: [] };
  return JSON.stringify({ version: '2.25', children: [screen] }, null, 2);
}

const SIZES = [
  { id: 'pc-1080', label: 'Roblox on a PC', file: 'PC screen' },
  { id: 'ipad-10', label: 'Roblox on a tablet', file: 'Tablet screen' },
  { id: 'iphone-16-pro', label: 'Roblox on a phone', file: 'Phone screen' },
];
/** The outlines beside the sizes are to scale: this many screen points to a pixel. */
const POINTS_PER_PX = 74;

/** Opens a design of the list in this window, with the loading screen if it takes more than a moment. */
export async function openRecent(r: { path: string; name: string }): Promise<void> {
  const t = setTimeout(() => useLoading.setState({ opening: r.name }), 150);
  const stop = () => {
    clearTimeout(t);
    useLoading.setState({ opening: null });
  };
  try {
    await openDesign(r.path);
    // It arrives as a message of its own, which ends this (boot.tsx). If it is open in another window, none comes.
    setTimeout(stop, 3000);
  } catch (e) {
    stop();
    void refreshAppState().catch(() => undefined); // it may be gone since the list was made
    throw e;
  }
}

// ---------- words ----------

export function when(t: number, now = Date.now()): string {
  if (!t) return '';
  const min = Math.floor((now - t) / 60_000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  const day = (x: number) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  if (days < 1) return `${Math.floor(min / 60)} h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(t).toLocaleDateString('en-GB', { weekday: 'long' });
  const year = new Date(t).getFullYear();
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

/** The last two folders of a path say enough; the whole of it is in the tooltip. */
export function shortDir(dir: string): string {
  const slash = dir.includes('\\') ? '\\' : '/', parts = dir.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? `…${slash}${parts.slice(-2).join(slash)}` : dir;
}

const CHAT_NAMES = { claudeCode: 'Claude Code', claudeDesktop: 'Claude app', codex: 'Codex' } as const;
export function chatLine(chats: AppState['chats']): { text: string; connected: boolean } {
  const names = (Object.keys(CHAT_NAMES) as (keyof typeof CHAT_NAMES)[]).filter(k => chats[k] === 'connected').map(k => CHAT_NAMES[k]);
  if (!names.length) return { text: 'No AI chat connected', connected: false };
  if (!chats.node) return { text: 'AI chats need Node.js', connected: false };
  return { text: `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} connected`, connected: true };
}

// ---------- pictures of designs ----------

const pictures = new Map<string, string | null>();
const waiting: { key: string; path: string; done: (p: string | null) => void }[] = [];
let asking = false;

/** One at a time, so that a long list never holds up opening a design. */
async function askPictures() {
  if (asking) return;
  asking = true;
  for (let w = waiting.shift(); w; w = waiting.shift()) {
    if (!pictures.has(w.key)) pictures.set(w.key, await recentPicture(w.path).catch(() => null));
    w.done(pictures.get(w.key) ?? null);
  }
  asking = false;
}

/** The picture of a recent design, asked for once its card comes near the view. */
function usePicture(r: Recent, box: React.RefObject<HTMLElement>): string | null {
  const key = `${r.path}|${r.t}`;
  const [picture, setPicture] = useState<string | null>(pictures.get(key) ?? null);
  useEffect(() => {
    if (!r.exists || pictures.has(key)) return setPicture(pictures.get(key) ?? null);
    const w = { key, path: r.path, done: setPicture as (p: string | null) => void };
    const ask = () => {
      waiting.push(w);
      void askPictures();
    };
    let eye: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === 'function' && box.current) {
      eye = new IntersectionObserver(
        seen => {
          if (!seen.some(s => s.isIntersecting)) return;
          eye!.disconnect();
          ask();
        },
        { rootMargin: '200px' },
      );
      eye.observe(box.current);
    } else ask();
    return () => {
      eye?.disconnect();
      w.done = () => undefined;
      const i = waiting.indexOf(w);
      if (i >= 0) waiting.splice(i, 1);
    };
  }, [key, r.exists]);
  return picture;
}

// ---------- pieces ----------

/** The Superpencil bucket (media/mark.svg). */
export function Mark({ size }: { size: number }) {
  return (
    <svg className="app-mark" width={size} height={size} viewBox="237.5 205 780 780" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M398 332A270 106 0 0 1 938 332L938 872A270 92 0 0 1 398 872ZM452.5 345A215.5 63 0 0 1 883.5 345A215.5 63 0 0 1 846 380.5L846 622A39 39 0 0 1 768 622L768 572C768 556 758 544 742 543L724 542.5C708 541 699 528 697 508C694 470 686 440 655 420C632 407 598 405.5 560 399.5A215.5 63 0 0 1 452.5 345Z" />
      <path d="M398 421.5C352 442 303 480 274 520C266 533 258.5 549 257 566C256 596 277 625 315 630C345 634 392 623 431 610C480 592 530 569 573 544L582.7 547.4L590 506L500 440ZM398 480C380 491 364 502 350 513C334 525 320 541 317 556C316 565 320 570 326 570.5C350 571 378 566 398 557Z" />
    </svg>
  );
}

/** Corner handles, as on a selected frame. */
export const Handles = () => (
  <span className="frame-handles" aria-hidden="true">
    <i />
    <i />
    <i />
    <i />
  </span>
);

/** At the end of the introduction the pieces of this page fly to their places from the middle of the window. */
function useAssembly(page: React.RefObject<HTMLElement>) {
  const times = useStage(s => s.assembled);
  const seen = useRef(times);
  useLayoutEffect(() => {
    if (times === seen.current) return;
    seen.current = times;
    if (calm() || !page.current) return;
    const roll = dice(5), cx = innerWidth / 2, cy = innerHeight / 2;
    page.current.querySelectorAll<HTMLElement>('[data-piece]').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2), turn = (roll() - 0.5) * 50;
      el.animate?.(
        [
          { transform: `translate(${dx * 0.92}px, ${dy * 0.92}px) rotate(${turn}deg) scale(0.15)`, opacity: 0 },
          { opacity: 1, offset: 0.25 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: SPRING_MS + 250, delay: i * 34, easing: SPRING, fill: 'backwards' },
      );
    });
  }, [times]);
}

// ---------- the page ----------

const MANY = 8;

export function Start() {
  const state = useAppState(s => s.state);
  const [problem, setProblem] = useState('');
  const [find, setFind] = useState('');
  const busy = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const recents = state?.recents ?? [];
  const mac = state?.platform === 'macos';
  const key = (k: string) => (mac ? `⌘${k}` : `Ctrl ${k}`);
  useAssembly(page);

  useEffect(() => {
    useLoading.setState({ shown: true });
    return () => useLoading.setState({ shown: false });
  }, []);

  /** One thing at a time: a second click while a dialog of the system is open does nothing. */
  const run = async (what: () => Promise<unknown>, trouble: string) => {
    if (busy.current) return;
    busy.current = true;
    setProblem('');
    try {
      await what();
    } catch (e) {
      setProblem(`${trouble} ${said(e)}`);
    }
    busy.current = false;
  };
  const blank = () => run(newBlank, 'The design was not made.');
  const open = () => run(() => openDesign(), 'The design was not opened.');
  const openExample = () => run(newFromExample, 'The example was not opened.');

  const list = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return recents.filter(r => words.every(w => `${r.name} ${r.dir}`.toLowerCase().includes(w)));
  }, [recents, find]);

  // The newest design is chosen from the start: Enter goes on with it.
  const cards = () => [...(page.current?.querySelectorAll<HTMLElement>('.frame-open') ?? [])];
  const showing = useStage(s => s.phase !== 'off');
  const first = recents[0]?.path;
  useEffect(() => {
    if (showing || (document.activeElement && document.activeElement !== document.body)) return;
    cards()[0]?.focus({ preventScroll: true });
  }, [first, showing]);

  /** Arrows go from frame to frame, also from outside the list; Delete takes one off the list. */
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"], .modal')) return;
    const all = cards();
    const el = document.activeElement as HTMLElement | null;
    const at = el ? all.indexOf(el) : -1;
    const typing = el?.tagName === 'INPUT';
    if (typing && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault();
      if (e.key === 'Escape') setFind('');
      else all[0]?.click();
      return;
    }
    if (e.key === 'Delete' && at >= 0) {
      const r = list.find(x => x.path === all[at].dataset.path);
      if (r) void forget(r);
      return;
    }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[e.key];
    if (!step || !all.length || (typing && e.key !== 'ArrowDown')) return;
    if (at < 0 && el && !typing && el !== document.body) return; // on another button: Tab goes on from there
    e.preventDefault();
    const top = (c: HTMLElement) => c.getBoundingClientRect().top, row = top(all[0]);
    const across = Math.max(1, all.filter(c => Math.abs(top(c) - row) < 4).length);
    const to = at < 0 ? 0 : at + (Math.abs(step) === 2 ? (step / 2) * across : step);
    if (to < 0) {
      if (step === -2) page.current?.querySelector<HTMLElement>('.start-find input')?.focus();
      return;
    }
    all[Math.min(to, all.length - 1)].focus();
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const forget = async (r: Recent) => {
    const at = cards().findIndex(c => c.dataset.path === r.path);
    setProblem('');
    try {
      await forgetRecent(r.path);
      setTimeout(() => (cards()[at] ?? cards()[at - 1])?.focus(), 0);
    } catch (e) {
      setProblem(`${r.name} is still in the list. ${said(e)}`);
    }
  };

  const chats = state && chatLine(state.chats);
  return (
    <div className="start" ref={page}>
      <div className="app-backdrop" aria-hidden="true" />
      <aside className="start-side">
        <div className="start-brand" data-piece>
          <Mark size={30} />
          Superpencil
        </div>
        <button className="app-btn primary" data-piece onClick={blank}>
          <Plus /> New design <kbd>{key('N')}</kbd>
        </button>
        <button className="app-btn" data-piece onClick={open}>
          <FolderOpen /> Open… <kbd>{key('O')}</kbd>
        </button>

        <h2 data-piece>Start with a screen</h2>
        <div className="start-rows">
          {SIZES.map(s => {
            const dev = ROBLOX_DEVICES.find(d => d.id === s.id)!;
            return (
              <button key={s.id} className="start-row" data-piece title={dev.name} onClick={() => run(() => newDesign({ name: s.file, text: screenDesign(dev) }), 'The design was not made.')}>
                <span className="start-size">
                  <i style={{ width: Math.round(dev.w / POINTS_PER_PX), height: Math.round(dev.h / POINTS_PER_PX) }} />
                </span>
                <span>{s.label}</span>
                <span className="meta">
                  {dev.w} × {dev.h}
                </span>
              </button>
            );
          })}
        </div>
        {recents.length > 0 && (
          <button className="app-link" data-piece onClick={openExample}>
            Open the example
          </button>
        )}

        <div className="start-foot" data-piece>
          {chats && (
            <div className="start-chat">
              <span>{chats.text}</span>
              {!chats.connected && (
                <button className="app-link" onClick={() => openSettings('chats')}>
                  {state.chats.node ? 'Connect' : 'Set up'}
                </button>
              )}
            </div>
          )}
          <button className="icon-btn" title={`Settings (${key(',')})`} aria-label="Settings" onClick={() => openSettings()}>
            <SlidersHorizontal />
          </button>
        </div>
      </aside>

      <main className="start-main">
        {problem && (
          <div className="app-problem" role="alert">
            <span>{problem}</span>
            <button className="icon-btn" aria-label="Close this message" onClick={() => setProblem('')}>
              <X />
            </button>
          </div>
        )}
        {state && !recents.length && <FirstTime open={openExample} />}
        {recents.length > 0 && (
          <>
            <div className="start-head">
              <h1 data-piece>Recent designs</h1>
              {recents.length > MANY && (
                <label className="start-find">
                  <Search />
                  <input value={find} placeholder="Find by name or folder" aria-label="Find a recent design" onChange={e => setFind(e.target.value)} />
                </label>
              )}
            </div>
            {list.length ? (
              <ul className="frames">
                {list.map(r => (
                  <Frame key={r.path} r={r} open={() => run(() => openRecent(r), `${r.name} was not opened.`)} forget={() => forget(r)} />
                ))}
              </ul>
            ) : (
              <p className="start-none">
                No recent design matches “{find.trim()}”.{' '}
                <button className="app-link" onClick={() => setFind('')}>
                  Show all
                </button>
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Frame({ r, open, forget }: { r: Recent; open: () => void; forget: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const picture = usePicture(r, box);
  const ext = r.name.match(/\.s?pen$/i)?.[0] ?? '';
  const name = ext ? r.name.slice(0, -ext.length) : r.name;
  const about = (
    <>
      <span className="frame-name">
        {name}
        {ext.toLowerCase() === '.pen' && <small>.pen</small>}
      </span>
      <span className="frame-picture" ref={box}>
        {picture ? <img src={picture} alt="" draggable={false} /> : r.exists ? <Mark size={34} /> : <span>Moved or deleted</span>}
        {r.exists && <Handles />}
      </span>
      <span className="frame-about">
        <span className="frame-dir">{shortDir(r.dir)}</span>
        <span>{when(r.t)}</span>
      </span>
    </>
  );
  if (!r.exists)
    return (
      <li className="frame missing" title={r.path} data-piece>
        <div className="frame-body">{about}</div>
        <button className="app-btn small" onClick={forget}>
          Remove from list
        </button>
      </li>
    );
  return (
    <li className="frame" data-piece>
      <button className="frame-open frame-body" data-path={r.path} title={r.path} onClick={open}>
        {about}
      </button>
      <button className="frame-forget icon-btn" title="Remove from list" aria-label={`Remove ${name} from the list`} onClick={forget}>
        <X />
      </button>
    </li>
  );
}

function FirstTime({ open }: { open: () => void }) {
  return (
    <div className="first">
      <div className="first-words" data-piece>
        <h1>No designs yet</h1>
        <p>What you make or open is listed here. You can also drop a .spen or .pen file on this window.</p>
      </div>
      <button className="frame-open frame-body first-example" data-piece onClick={open}>
        <span className="frame-name">{EXAMPLE}</span>
        <span className="frame-picture">
          <img src={examplePicture} alt="" draggable={false} />
          <Handles />
        </span>
      </button>
      <div className="first-under" data-piece>
        <p>An example to take apart: two screens of a fishing game. You choose where your copy goes.</p>
        <button className="app-btn" onClick={open}>
          Open the example
        </button>
      </div>
    </div>
  );
}
