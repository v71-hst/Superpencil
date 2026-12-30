// The start page: what a window without a design shows. It is a canvas: recent designs lie on it as frames do, each in its
// own shape with a label above it, and opening one goes into it. Something new starts in the panel on the left.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, LayoutTemplate, Monitor, Play, Plus, Search, Settings2, Smartphone, Tablet, X } from 'lucide-react';
import { ROBLOX_DEVICES, type RobloxDevice } from '../editor/robloxScreens';
import { useLoading } from './Loading';
import { openSettings } from './Settings';
import { EASE, clamp, layRows, type Tile } from './motion';
import { bucketPicture, emptyBucketPicture, examplePicture, introPicture } from './pictures';
import { calm, useStage } from './stage';
import { forgetRecent, newDesign, openDesign, recentPicture, refreshAppState, useAppState, type AppState, type Recent } from './state';
import example from './art/example.json'; // a design like any other: rename it to .spen to change it

// ---------- what can be started ----------

export const EXAMPLE = 'Tackle shop';
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const newBlank = () => newDesign({ name: 'Untitled' });
export const newFromExample = () => newDesign({ name: EXAMPLE, text: JSON.stringify(example, null, 2) });

/** A design with one empty screen of that device, the same frame as "Roblox screen" in the editor makes. */
export function screenDesign(dev: RobloxDevice): string {
  const screen = { type: 'frame', id: 'screen', name: dev.name, x: 0, y: 0, width: dev.w, height: dev.h, fill: '#1E1F24', clip: true, layout: 'none', robloxDevice: dev.id, children: [] };
  return JSON.stringify({ version: '2.25', children: [screen] }, null, 2);
}

const SIZES = [
  { id: 'pc-1080', label: 'PC', file: 'PC screen', Icon: Monitor },
  { id: 'ipad-10', label: 'Tablet', file: 'Tablet screen', Icon: Tablet },
  { id: 'iphone-16-pro', label: 'Phone', file: 'Phone screen', Icon: Smartphone },
];
const device = (id: string) => ROBLOX_DEVICES.find(d => d.id === id)!;

/** Opens a design of the list in this window, with the loading screen if it takes longer than going into it. */
export async function openRecent(r: { path: string; name: string }): Promise<void> {
  const t = setTimeout(() => useLoading.setState({ opening: r.name }), 450);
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

/** The bucket: white paint, in the light theme black enamel. */
const Bucket = () => (
  <span className="start-bucket" aria-hidden="true">
    <img className="on-dark" src={bucketPicture} alt="" draggable={false} />
    <img className="on-light" src={emptyBucketPicture} alt="" draggable={false} />
  </span>
);

/** At the end of the introduction the page puts itself together: the panel from the left, the designs from below. */
function useAssembly(page: React.RefObject<HTMLElement>) {
  const times = useStage(s => s.assembled);
  const seen = useRef(times);
  useLayoutEffect(() => {
    if (times === seen.current) return;
    seen.current = times;
    if (calm() || !page.current) return;
    page.current.querySelectorAll<HTMLElement>('[data-piece]').forEach((el, i) => {
      const from = el.dataset.piece === 'side' ? 'translateX(-110%)' : el.dataset.piece === 'top' ? 'translateY(-160%)' : 'translateY(90px) scale(0.94)';
      el.animate?.([{ transform: from, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 720, delay: 60 + Math.min(i, 9) * 55, easing: EASE, fill: 'backwards' });
    });
  }, [times]);
}

/** The camera goes into a design that is being opened, until it fills the window. The way back is for one that did not open. */
const DIVE_MS = 420;
function dive(page: HTMLElement | null, picture: Element | null | undefined): () => void {
  const world = page?.querySelector<HTMLElement>('.start-world');
  if (!page || !world || !picture || calm()) return () => undefined;
  const r = picture.getBoundingClientRect(), w = world.getBoundingClientRect();
  if (!r.width) return () => undefined;
  const k = Math.max(innerWidth / r.width, innerHeight / r.height), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  page.classList.add('diving');
  world.style.transformOrigin = `${cx - w.left}px ${cy - w.top}px`;
  const flight = world.animate?.([{ transform: 'none' }, { transform: `translate(${innerWidth / 2 - cx}px, ${innerHeight / 2 - cy}px) scale(${k})` }], { duration: DIVE_MS, easing: 'cubic-bezier(0.5, 0, 0.15, 1)', fill: 'forwards' });
  return () => {
    page.classList.remove('diving');
    if (!flight) return;
    flight.reverse();
    flight.onfinish = () => flight.cancel();
  };
}

// ---------- the designs, lying on the canvas ----------

/** Width to height of each design's picture, kept so that the page is right at once the next time. */
const SHAPES = 'pen.shapes';
function storedShapes(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(SHAPES) ?? '{}');
    return all && typeof all === 'object' ? all : {};
  } catch {
    return {};
  }
}
/** Very long ones are shown cut off. */
const shown = (ratio: unknown) => clamp(typeof ratio === 'number' && ratio > 0 ? ratio : 1.6, 0.74, 3);

/** The room for designs, in pixels. */
function useRoom(box: React.RefObject<HTMLElement>) {
  const [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const look = () => setRoom(r => (r.w === (box.current?.clientWidth ?? 0) && r.h === innerHeight ? r : { w: box.current?.clientWidth ?? 0, h: innerHeight }));
    look();
    const eye = new ResizeObserver(look);
    if (box.current) eye.observe(box.current);
    window.addEventListener('resize', look);
    return () => {
      eye.disconnect();
      window.removeEventListener('resize', look);
    };
  }, []);
  return { w: room.w || Math.max(300, innerWidth - 430), h: room.h || innerHeight };
}

// ---------- the page ----------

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
  const screen = (s: (typeof SIZES)[number]) => run(() => newDesign({ name: s.file, text: screenDesign(device(s.id)) }), 'The design was not made.');
  const watch = () => useStage.setState({ replay: true });
  const enter = (r: Recent, card: HTMLElement) =>
    run(async () => {
      const back = dive(page.current, card.querySelector('.frame-picture'));
      try {
        await openRecent(r);
        // Still here after a while: it was open in another window, which has come to the front.
        setTimeout(back, 3000);
      } catch (e) {
        back();
        throw e;
      }
    }, `${r.name} was not opened.`);

  const list = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return recents.filter(r => words.every(w => `${r.name} ${r.dir}`.toLowerCase().includes(w)));
  }, [recents, find]);

  // The newest design is chosen from the start: Enter goes on with it.
  const cards = () => [...(page.current?.querySelectorAll<HTMLElement>('.frame-open') ?? [])];
  const showing = useStage(s => s.phase !== 'off');
  const first = recents[0]?.path;
  useEffect(() => {
    if (!first || showing || (document.activeElement && document.activeElement !== document.body)) return;
    cards()[0]?.focus({ preventScroll: true });
  }, [first, showing]);

  /** Arrows go from frame to frame, also from outside the list; Delete takes one off the list. */
  const onKey = (e: KeyboardEvent) => {
    if (document.querySelector('[role="dialog"], .modal') || showing) return;
    const search = page.current?.querySelector<HTMLInputElement>('.start-find input');
    if ((mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && search) {
      e.preventDefault();
      search.focus();
      search.select();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const all = cards();
    const el = document.activeElement as HTMLElement | null;
    const at = el ? all.indexOf(el) : -1;
    const typing = el?.tagName === 'INPUT';
    if (typing && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault();
      if (e.key === 'Enter') all[0]?.click();
      else if (find) setFind('');
      else el!.blur();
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
    if (at < 0) return all[0].focus();
    if (Math.abs(step) === 1) return all[clamp(at + step, 0, all.length - 1)].focus();
    // Up and down: in the next row, the one that is most nearly above or below.
    const place = all.map(c => c.getBoundingClientRect()), here = place[at];
    const beyond = place.map(r => Math.sign(step) * (r.top - here.top)).map(d => (d > 4 ? d : Infinity)), row = Math.min(...beyond);
    if (row === Infinity) return void (step < 0 && search?.focus());
    const off = (r: DOMRect) => Math.abs(r.left + r.width / 2 - here.left - here.width / 2);
    all[place.reduce((best, r, i) => (Math.abs(beyond[i] - row) < 4 && (best < 0 || off(r) < off(place[best])) ? i : best), -1)].focus();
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
  const none = !!state && !recents.length;
  return (
    <div className="start" ref={page}>
      <main className="start-main">
        <div className="start-world">
          {none && <FirstTime screen={screen} example={openExample} watch={watch} />}
          {recents.length > 0 && <h1 className="unseen">Recent designs</h1>}
          {recents.length > 0 &&
            (list.length ? (
              <Designs list={list} open={enter} forget={forget} />
            ) : (
              <p className="start-none">
                No design matches “{find.trim()}”.{' '}
                <button className="app-link" onClick={() => setFind('')}>
                  Show all
                </button>
              </p>
            ))}
        </div>
      </main>

      <aside className="start-side glass" data-piece="side">
        <div className="start-top">
          <div className="start-title" data-tauri-drag-region="deep">
            <Bucket />
            <span>Superpencil</span>
            <h2>Designs</h2>
          </div>
          <div className="start-begin">
            <button className="start-big primary" onClick={blank}>
              New design <kbd>{key('N')}</kbd>
            </button>
            <button className="start-big" onClick={open}>
              Open… <kbd>{key('O')}</kbd>
            </button>
          </div>
          {!none && (
            <div className="start-group">
              <h3>Start with a screen</h3>
              <div className="start-rows">
                {SIZES.map(s => (
                  <button key={s.id} className="start-row" title={device(s.id).name} onClick={() => screen(s)}>
                    <s.Icon /> {s.label}
                    <span>
                      {device(s.id).w} × {device(s.id).h}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="start-rows">
            <button className="start-row" onClick={openExample}>
              <LayoutTemplate /> Open the example <ChevronRight className="end" />
            </button>
            <button className="start-row" onClick={watch}>
              <Play /> Watch the intro <ChevronRight className="end" />
            </button>
          </div>
        </div>
        {chats && (
          <div className="start-chat">
            <i className={chats.connected ? 'on' : ''} />
            <span>{chats.text}</span>
            {!chats.connected && (
              <button className="app-link" onClick={() => openSettings('chats')}>
                {state.chats.node ? 'Connect' : 'Set up'}
              </button>
            )}
          </div>
        )}
      </aside>

      <div className="start-find glass" data-piece="top">
        {recents.length > 0 && (
          <label>
            <Search />
            <input value={find} placeholder="Search designs" aria-label="Search recent designs" spellCheck={false} onChange={e => setFind(e.target.value)} />
            <kbd>{key('K')}</kbd>
          </label>
        )}
        <button className="icon-btn" title={`Settings (${key(',')})`} aria-label="Settings" onClick={() => openSettings()}>
          <Settings2 />
        </button>
      </div>

      {problem && (
        <div className="app-problem glass" role="alert">
          <span>{problem}</span>
          <button className="icon-btn" aria-label="Close this message" onClick={() => setProblem('')}>
            <X />
          </button>
        </div>
      )}
    </div>
  );
}

function Designs({ list, open, forget }: { list: Recent[]; open: (r: Recent, card: HTMLElement) => void; forget: (r: Recent) => void }) {
  const box = useRef<HTMLUListElement>(null);
  const room = useRoom(box);
  const [shapes, setShapes] = useState(storedShapes);
  const { tiles, height } = useMemo(() => layRows(list.map(r => shown(shapes[r.path])), room.w, clamp(room.h * 0.44, 200, 560), clamp(room.h * 0.27, 150, 340)), [list, shapes, room.w, room.h]);
  /** A picture has arrived: the design gets its shape. */
  const learn = (path: string, ratio: number) => {
    if (!ratio || Math.abs((shapes[path] ?? 0) - ratio) < 0.01) return;
    setShapes(before => {
      const now = { ...before, [path]: +ratio.toFixed(3) };
      try {
        const known = new Set(useAppState.getState().state?.recents.map(r => r.path));
        localStorage.setItem(SHAPES, JSON.stringify(Object.fromEntries(Object.entries(now).filter(([p]) => known.has(p)))));
      } catch {
        /* learned again the next time */
      }
      return now;
    });
  };
  return (
    <ul className="frames" ref={box} style={{ height }}>
      {list.map((r, i) => (
        <Frame key={r.path} r={r} at={tiles[i]} learn={learn} open={card => open(r, card)} forget={() => forget(r)} />
      ))}
    </ul>
  );
}

const placed = (t: Tile): React.CSSProperties => ({ left: t.x, top: t.y - 26, width: t.w, height: t.h + 26 });

function Frame({ r, at, learn, open, forget }: { r: Recent; at: Tile; learn: (path: string, ratio: number) => void; open: (card: HTMLElement) => void; forget: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const picture = usePicture(r, box);
  const ext = r.name.match(/\.s?pen$/i)?.[0] ?? '';
  const name = ext ? r.name.slice(0, -ext.length) : r.name;
  const about = (
    <>
      <span className="start-label">
        <span className="frame-name">
          {name}
          {ext.toLowerCase() === '.pen' && <small>.pen</small>}
        </span>
        <span className="frame-dir">{shortDir(r.dir)}</span>
        <span className="frame-when">{when(r.t)}</span>
      </span>
      <span className="frame-picture" ref={box}>
        {picture ? <img src={picture} alt="" draggable={false} onLoad={e => learn(r.path, e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} /> : r.exists ? <Mark size={Math.min(64, at.h * 0.3)} /> : null}
        {r.exists && <Handles />}
      </span>
    </>
  );
  if (!r.exists)
    return (
      <li className="frame missing" title={r.path} style={placed(at)} data-piece>
        <div className="frame-body">{about}</div>
        <div className="frame-lost">
          <span>Moved or deleted</span>
          <button className="app-btn small" onClick={forget}>
            Remove from list
          </button>
        </div>
      </li>
    );
  return (
    <li className="frame" style={placed(at)} data-piece>
      <button className="frame-open frame-body" data-path={r.path} title={r.path} onClick={e => open(e.currentTarget)}>
        {about}
      </button>
      <button className="frame-forget icon-btn" title="Remove from list" aria-label={`Remove ${name} from the list`} onClick={forget}>
        <X />
      </button>
    </li>
  );
}

/** Nothing opened yet: empty screens to start on, and the example. */
function FirstTime({ screen, example, watch }: { screen: (s: (typeof SIZES)[number]) => void; example: () => void; watch: () => void }) {
  const label = (name: string, more: string) => (
    <span className="start-label">
      <span className="frame-name">{name}</span>
      <span className="frame-when">{more}</span>
    </span>
  );
  return (
    <div className="first">
      {SIZES.map((s, i) => {
        const d = device(s.id);
        return (
          <button key={s.id} className={`frame-open frame-body first-screen ${s.label.toLowerCase()}`} aria-label={`Start with an empty ${s.label} screen, ${d.w} by ${d.h}`} data-piece onClick={() => screen(s)}>
            {label(s.label, `${d.w} × ${d.h}`)}
            <span className="frame-picture" style={{ aspectRatio: `${d.w} / ${d.h}` }}>
              {i ? (
                <Plus />
              ) : (
                <span className="first-words">
                  <b>
                    Your first design
                    <br />
                    goes here
                  </b>
                  Click a screen to start on it.
                </span>
              )}
              <Handles />
            </span>
          </button>
        );
      })}
      <button className="frame-open frame-body first-example" data-piece onClick={example}>
        {label(EXAMPLE, 'The example, yours to take apart')}
        <span className="frame-picture">
          <img src={examplePicture} alt="" draggable={false} />
          <Handles />
        </span>
      </button>
      <button className="frame-open frame-body first-film" data-piece onClick={watch}>
        {label('Watch the intro', '5 seconds')}
        <span className="frame-picture">
          <img src={introPicture} alt="" draggable={false} />
          <Handles />
        </span>
      </button>
    </div>
  );
}
