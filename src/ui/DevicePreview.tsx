// See it on every device: a panel along the bottom that shows one screen on phones, tablets, computers and a TV, side
// by side, with what goes wrong on each. It is a panel and not a dialog so the design stays editable above it: a
// moment after an edit settles, the devices are drawn again, one at a time while the editor is idle.
//
// Opened by the menu through store.modal 'devices' (Modals.tsx leaves that one to this file). While it is closed, or
// the tab is hidden, nothing here runs. Layout, problems and pictures: editor/deviceShots.ts and devicePreview.ts.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, MonitorSmartphone, Plus, RectangleHorizontal, RectangleVertical, X } from 'lucide-react';
import '../styles/devices.css';
import { useStore } from '../editor/store';
import { CHROME, leftShown, rightShown } from '../editor/chromeSpace';
import { currentTree } from '../editor/tree';
import { canvasRect, clientToWorld } from '../editor/measure';
import { zoomToKeys } from '../editor/ops';
import { ROBLOX_DEVICES, deviceById, useRobloxSettings, type RobloxDevice } from '../editor/robloxScreens';
import { GROUP_NAMES, canTurn, inOrder, type Problem } from '../editor/devicePreview';
import { copyToDevice, drawLook, lookOn, type Look } from '../editor/deviceShots';
import { displayName } from '../model/doc';
import type { RNode } from '../model/types';
import { layoutOf, rootOf } from '../skia/layoutIndex';
import { loadKit } from '../skia/kit';
import { loadBundledFonts, onFontsChanged } from '../skia/fonts';
import { CheckRow, Seg, Select } from './common';

// ---------- what is remembered ----------

type Choice = { on: string[]; fit: boolean };
const KEY = 'pen.devicePreview';
const DEFAULT: Choice = { on: ['iphone-7', 'iphone-16-pro-max', 'ipad-10', 'pc-1366', 'pc-1080'], fit: false };

function loadChoice(): Choice {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { on: Array.isArray(c.on) ? c.on.filter((id: unknown) => deviceById(id)) : DEFAULT.on, fit: c.fit === true };
  } catch {
    return DEFAULT;
  }
}
function saveChoice(c: Choice) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* not kept */
  }
}

// ---------- which screen ----------

type Screen = { key: string; name: string; w: number; h: number };

function screenOf(n: RNode, layOut: boolean): Screen {
  const { width: w, height: h } = n.props;
  const l = typeof w === 'number' && typeof h === 'number' ? { w, h } : layOut ? layoutOf(n.key) : null;
  return { key: n.key, name: displayName(n.props), w: Math.round(l?.w ?? 0), h: Math.round(l?.h ?? 0) };
}
const canShow = (n: RNode | null | undefined): n is RNode => !!n && n.type === 'frame' && n.props.enabled !== false;
/** The top-level frames, with the sizes written in the document: no frame is laid out just to be listed (0 = not known). */
function screensNow(): Screen[] {
  return (currentTree()?.roots ?? []).filter(canShow).map(n => screenOf(n, false));
}
/** The screen a layer is on, if that is one worth showing. */
function screenWith(key: string | undefined): string | null {
  const root = key ? rootOf(key) : null;
  const n = root ? currentTree()?.byKey.get(root) : null;
  return canShow(n) && screenSized(screenOf(n, true)) ? n.key : null;
}
/** Not a button or a card lying beside the screens. */
const screenSized = (s: Screen) => Math.max(s.w, s.h) >= 480 && Math.min(s.w, s.h) >= 240;

/** The selected layer's screen, else the one nearest the middle of the view. */
function firstScreen(list: Screen[]): string | null {
  const picked = screenWith(useStore.getState().selection[0]);
  if (picked) return picked;
  const big = list.filter(screenSized);
  const c = canvasRect();
  const mid = clientToWorld(c.left + c.width / 2, c.top + c.height / 2);
  const tree = currentTree();
  let best: string | null = null, near = Infinity;
  for (const x of big.length ? big : list) {
    const p = tree?.byKey.get(x.key)?.props;
    const px = Number(p?.x) || 0, py = Number(p?.y) || 0;
    const d = Math.hypot(Math.max(px - mid.x, 0, mid.x - px - x.w), Math.max(py - mid.y, 0, mid.y - py - x.h));
    if (d < near) (near = d), (best = x.key);
  }
  return best;
}

/** How long the design has to stay still before anything is worked out again. */
const SETTLE_MS = 350;
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
// The timeout is short because VS Code's webview often calls back only when it runs out.
const idle = () => new Promise<void>(r => (window.requestIdleCallback ? window.requestIdleCallback(() => r(), { timeout: 200 }) : setTimeout(r, 30)));

/** The screens there are and the one shown: it follows the selection, and `pick` chooses another. */
function useScreen() {
  const [screens, setScreens] = useState(screensNow);
  const [key, setKey] = useState(() => firstScreen(screens));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const now = screensNow();
      setScreens(old => (JSON.stringify(old) === JSON.stringify(now) ? old : now));
      setKey(k => (k && now.some(x => x.key === k) ? k : firstScreen(now)));
    };
    const off = useStore.subscribe((s, was) => {
      if (s.doc !== was.doc) {
        clearTimeout(timer);
        timer = setTimeout(refresh, SETTLE_MS);
      }
      if (s.selection !== was.selection && s.selection[0]) {
        const root = screenWith(s.selection[0]);
        if (root) setKey(root);
      }
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);
  return { screens, key, pick: setKey };
}

// ---------- the pictures ----------

type Shown = { look: Look; url: string };

/** The screen on each device, kept up to date with the design: one device per idle moment, stale work dropped. */
function useShown(rootKey: string | null, devices: RobloxDevice[], turned: boolean, fit: boolean, height: number) {
  const settings = useRobloxSettings();
  const [shown, setShown] = useState<Record<string, Shown>>({});
  const [state, setState] = useState<'busy' | 'done' | 'failed'>('busy');
  const ids = devices.map(d => d.id).join();
  useEffect(() => setShown({}), [rootKey]);
  useEffect(() => {
    if (!rootKey) return;
    let dead = false, job = 0, editedAt = -Infinity, again = true;
    let doing: RNode | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const away = () => document.hidden || useStore.getState().asleep;

    const start = async (root: RNode) => {
      const mine = ++job;
      const stale = () => dead || mine !== job || away();
      const dpr = devicePixelRatio || 1;
      doing = root;
      setState('busy');
      let failed = false;
      let whole: string | null = null; // scaled to fit, every device shows the same picture
      await loadBundledFonts(await loadKit());
      for (const device of devices) {
        await idle();
        while (!stale() && performance.now() - editedAt < SETTLE_MS) await sleep(100);
        if (stale()) break;
        try {
          const look = lookOn(root, device, turned, fit);
          const url: string = whole ?? (await drawLook(look, height * dpr * Math.max(1, fit ? look.drawn.w / look.drawn.h : look.size.w / look.size.h), stale)).dataUrl;
          if (stale()) break;
          if (fit) whole = url;
          setShown(s => ({ ...s, [device.id]: { look, url } }));
        } catch {
          if (stale()) break;
          failed = true;
        }
      }
      if (dead || mine !== job) return;
      if (away()) doing = null; // picked up again when the tab is shown
      else setState(failed ? 'failed' : 'done');
    };
    const check = () => {
      if (dead || away()) return;
      const root = currentTree()?.byKey.get(rootKey);
      // An edit somewhere else in the file leaves this screen the same object: nothing to do.
      if (!root || (root === doing && !again)) return;
      again = false;
      void start(root);
    };
    const later = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(check, ms);
    };
    const off = useStore.subscribe((s, was) => {
      if (s.doc !== was.doc) editedAt = performance.now();
      // A shader or script file changed: the layers are the same, what they show is not.
      if (s.assetVersion !== was.assetVersion) again = true;
      if (s.doc !== was.doc || s.assetVersion !== was.assetVersion || s.previewTheme !== was.previewTheme || s.stateView !== was.stateView || s.asleep !== was.asleep) later(SETTLE_MS);
    });
    const offFonts = onFontsChanged(() => {
      again = true; // text was measured with a stand-in
      later(SETTLE_MS);
    });
    const onShow = () => later(100);
    document.addEventListener('visibilitychange', onShow);
    later(0);
    return () => {
      dead = true;
      off();
      offFonts();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [rootKey, ids, turned, fit, height, settings]);
  return { shown, state };
}

// ---------- one device ----------

const pct = (v: number) => `${v * 100}%`;
const nameOf = (l: Pick<Look, 'device' | 'portrait'>) => l.device.name + (l.portrait ? ', portrait' : '');

/** The screen's picture on the device, with what Roblox and the device cover shaded as on the canvas. */
function Picture({ look, url, w, h }: { look: Look; url: string; w: number; h: number }) {
  const { size, fit, drawn, covers } = look;
  return (
    <span className="dv-screen" style={{ width: w, height: h }}>
      <img src={url} alt="" draggable={false} style={fit ? { left: pct(fit.x / size.w), top: pct(fit.y / size.h), width: pct((drawn.w * fit.k) / size.w), height: pct((drawn.h * fit.k) / size.h) } : undefined} />
      {covers.map((a, i) => (
        <span key={i} className="roblox-cover" style={{ left: pct(a.x / size.w), top: pct(a.y / size.h), width: pct(a.w / size.w), height: pct(a.h / size.h) }}>
          {w > 420 && (a.w / size.w) * w > 120 && <span>{a.label}</span>}
        </span>
      ))}
    </span>
  );
}

/** Selects the layers a problem is about and shows them. */
function showProblem(p: Problem) {
  const s = useStore.getState();
  const tree = currentTree();
  const keys = p.keys.filter(k => tree?.byKey.has(k));
  if (!keys.length) return;
  s.select(keys);
  zoomToKeys(keys, 1);
}

function ProblemList({ problems, max = Infinity, onPick, onMore }: { problems: Problem[]; max?: number; onPick?: () => void; onMore?: () => void }) {
  if (!problems.length) return <div className="dv-fine">No problems found</div>;
  // A "1 more" line would take the room of the problem itself.
  const list = problems.length > max + 1 ? problems.slice(0, max) : problems;
  return (
    <div className="dv-problems">
      {list.map(p => (
        <button
          key={p.kind}
          className="dv-problem"
          title={`${p.text}. Click to select ${p.keys.length === 1 ? 'it' : 'them'}`}
          onClick={() => {
            onPick?.();
            showProblem(p);
          }}
        >
          <span>{p.text}</span>
        </button>
      ))}
      {list.length < problems.length && (
        <button className="dv-problem more" onClick={onMore}>
          <span>{problems.length - list.length} more</span>
        </button>
      )}
    </div>
  );
}

function Card({ device, turned, item, height, onOpen }: { device: RobloxDevice; turned: boolean; item?: Shown; height: number; onOpen: () => void }) {
  const flip = turned && canTurn(device);
  const w = Math.round((height * (flip ? device.h : device.w)) / (flip ? device.w : device.h));
  // Until it is drawn again after a turn, the picture is of the other way round.
  const ready = item && item.look.portrait === flip ? item : null;
  return (
    <div className="dv-card" style={{ width: Math.max(w, 168) }}>
      <button className="dv-open" disabled={!ready} title={ready ? 'See it larger' : undefined} onClick={onOpen}>
        {ready ? <Picture look={ready.look} url={ready.url} w={w} h={height} /> : <span className="dv-screen" style={{ width: w, height }} />}
        <span className="dv-label">
          <span className="dv-name">{device.name}</span>
          <span className="dv-size">{flip ? `${device.h} × ${device.w}` : `${device.w} × ${device.h}`}</span>
        </span>
      </button>
      {ready && <ProblemList problems={ready.look.problems} max={1} onMore={onOpen} />}
    </div>
  );
}

// ---------- the larger view ----------

function Large({ item, fit, onClose, onStep, onMake }: { item: Shown; fit: boolean; onClose: () => void; onStep: ((by: number) => void) | null; onMake: () => void }) {
  const { look } = item;
  const box = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  const [sharp, setSharp] = useState<{ look: Look; url: string } | null>(null);
  const room = { w: Math.min(1180, win.w - 32) - 48, h: win.h - 300 };
  const k = Math.max(0.05, Math.min(room.w / look.size.w, room.h / look.size.h, 1.5));
  useEffect(() => {
    let dead = false;
    const px = Math.max(look.drawn.w, look.drawn.h) * (look.fit?.k ?? 1) * k * (devicePixelRatio || 1);
    drawLook(look, px, () => dead).then(
      r => !dead && setSharp({ look, url: r.dataUrl }),
      () => undefined, // the small picture stays
    );
    return () => {
      dead = true;
    };
  }, [look, k]);
  const keys = useRef({ onClose, onStep });
  keys.current = { onClose, onStep };
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const resize = () => setWin({ w: innerWidth, h: innerHeight });
    // The canvas's shortcuts wait (Delete would remove the selected layer behind this); saving still works.
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') return;
      e.stopPropagation();
      if (e.key === 'Escape') keys.current.onClose();
      if (e.key === 'ArrowLeft') keys.current.onStep?.(-1);
      if (e.key === 'ArrowRight') keys.current.onStep?.(1);
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', resize);
      if (back?.isConnected) back.focus();
    };
  }, []);
  const w = Math.round(look.size.w * k), h = Math.round(look.size.h * k);
  return createPortal(
    <div className="modal-backdrop" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="modal dv-large" role="dialog" aria-modal="true" aria-label={nameOf(look)} tabIndex={-1} ref={box}>
        <div className="dv-large-head">
          <div className="dv-large-title">
            <div>{nameOf(look)}</div>
            <div className="dv-size">
              {look.size.w} × {look.size.h}
              {fit ? `, the design at ${Math.round((look.fit?.k ?? 1) * 100)}%` : ''}
            </div>
          </div>
          {onStep && (
            <>
              <button className="icon-btn" title="Previous device (left arrow)" onClick={() => onStep(-1)}>
                <ChevronLeft />
              </button>
              <button className="icon-btn" title="Next device (right arrow)" onClick={() => onStep(1)}>
                <ChevronRight />
              </button>
            </>
          )}
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="dv-large-body">
          <Picture look={look} url={sharp?.look === look ? sharp.url : item.url} w={w} h={h} />
          <ProblemList problems={look.problems} onPick={onClose} />
        </div>
        <div className="dv-large-foot">
          <span className="hint">{fit ? 'Adds the smaller design in a frame of this size.' : 'Adds a copy at this size next to the design, to fix it by hand.'}</span>
          <button className="dv-make" onClick={onMake}>
            Make this a screen
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- the panel ----------

/** Narrower than this between the side panels, it takes the whole width and they end above it. */
const ENOUGH = 560;

function Dock({ onClose }: { onClose: () => void }) {
  const left = useStore(leftShown);
  const right = useStore(rightShown);
  const [win, setWin] = useState({ w: innerWidth, h: innerHeight });
  const [choice, setChoiceState] = useState(loadChoice);
  const [turns, setTurns] = useState<Record<string, boolean>>({});
  const [picking, setPicking] = useState(false);
  const [large, setLarge] = useState<string | null>(null);
  const { screens, key, pick } = useScreen();
  const dock = useRef<HTMLDivElement>(null);
  const setChoice = (c: Choice) => {
    setChoiceState(c);
    saveChoice(c);
  };
  const groups = useMemo(() => inOrder(ROBLOX_DEVICES.filter(d => choice.on.includes(d.id))), [choice.on]);
  const devices = useMemo(() => groups.flatMap(g => g.devices), [groups]);
  const screen = screens.find(s => s.key === key);
  // Phones and tablets are held the way the screen was drawn, until turned here.
  const turned = key ? (turns[key] ?? (!!screen && screen.h > screen.w)) : false;
  const height = Math.round(Math.max(84, Math.min(150, win.h * 0.16)));
  const { shown, state } = useShown(key, devices, turned, choice.fit, height);

  useEffect(() => {
    const resize = () => setWin({ w: innerWidth, h: innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!picking) return;
    const down = (e: PointerEvent) => !(e.target as Element | null)?.closest?.('.dv-picker, .dv-devices') && setPicking(false);
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [picking]);

  // The canvas fits designs into what is left above (chromeSpace.ts), and what floats at the bottom moves up.
  const between = win.w - (left ? CHROME.side : 12) - (right ? CHROME.side : 12) >= ENOUGH;
  useLayoutEffect(() => {
    document.body.classList.add('dv-open');
    return () => {
      document.body.classList.remove('dv-open', 'dv-under');
      document.body.style.removeProperty('--dock-h');
      useStore.setState({ dockHeight: undefined });
    };
  }, []);
  useLayoutEffect(() => void document.body.classList.toggle('dv-under', !between), [between]);
  useLayoutEffect(() => {
    const el = dock.current!;
    const measure = () => {
      const h = Math.round(el.offsetHeight + 12);
      document.body.style.setProperty('--dock-h', `${h}px`);
      if (useStore.getState().dockHeight !== h) useStore.setState({ dockHeight: h });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const make = (id: string) => {
    const device = deviceById(id);
    if (!device || !key) return;
    setLarge(null);
    if (!copyToDevice(key, device, turned, choice.fit)) return useStore.getState().notify('That screen could not be copied');
    // The copy is selected now; the panel goes on showing the original.
    pick(key);
    useStore.getState().notify(`Added “${screen?.name ?? 'the screen'}” for ${device.name}`);
  };
  const step = (by: number) => setLarge(id => {
    const list = devices.filter(d => shown[d.id]);
    const i = list.findIndex(d => d.id === id);
    return i < 0 ? null : list[(i + by + list.length) % list.length].id;
  });
  const tick = (id: string, on: boolean) => setChoice({ ...choice, on: on ? [...choice.on, id] : choice.on.filter(x => x !== id) });
  const big = large && devices.some(d => d.id === large) ? shown[large] : null;

  return (
    <div
      className="island dv-dock"
      ref={dock}
      role="region"
      aria-label="See it on every device"
      style={{ left: between && left ? CHROME.side : 12, right: between && right ? CHROME.side : 12 }}
      // Enter and Space press the button that has the focus, not the canvas's shortcuts.
      onKeyDown={e => {
        if (e.key === 'Escape' && picking) setPicking(false);
        else if (e.key !== 'Enter' && e.key !== ' ') return;
        e.stopPropagation();
      }}
    >
      <div className="dv-head">
        <div className="dv-title">Every device</div>
        {screens.length > 0 && (
          <Select
            value={key ?? ''}
            title="The screen shown here. It follows what you select"
            options={screens.map(s => ({ value: s.key, label: s.w && s.h ? `${s.name}  ${s.w} × ${s.h}` : s.name }))}
            onChange={pick}
          />
        )}
        <div className="seg dv-seg">
          <button className={choice.fit ? '' : 'on'} aria-pressed={!choice.fit} title="Laid out again at each size. What has a fixed place or size keeps it" onClick={() => setChoice({ ...choice, fit: false })}>
            Real size
          </button>
          <button className={choice.fit ? 'on' : ''} aria-pressed={choice.fit} title="The whole design made smaller, as a UIScale does" onClick={() => setChoice({ ...choice, fit: true })}>
            Scale to fit
          </button>
        </div>
        <Seg
          value={turned ? 'portrait' : 'landscape'}
          options={[
            { value: 'landscape', icon: <RectangleHorizontal />, title: 'Phones and tablets on their side' },
            { value: 'portrait', icon: <RectangleVertical />, title: 'Phones and tablets upright' },
          ]}
          onChange={v => key && setTurns(t => ({ ...t, [key]: v === 'portrait' }))}
        />
        <button className="rp-btn dv-devices" aria-expanded={picking} onClick={() => setPicking(p => !p)}>
          <Plus /> Devices
        </button>
        <span className="dv-status" aria-live="polite">
          {state === 'busy' && key && devices.length ? 'Updating…' : state === 'failed' ? 'Some could not be drawn' : ''}
        </span>
        <button className="icon-btn" title="Close" onClick={onClose}>
          <X />
        </button>
      </div>
      {!key ? (
        <div className="dv-empty">
          <MonitorSmartphone />
          <span>There is no screen to show yet. Draw a frame (F), then come back to it here.</span>
        </div>
      ) : !devices.length ? (
        <div className="dv-empty">
          <MonitorSmartphone />
          <span>No devices are ticked. Choose some with Devices.</span>
        </div>
      ) : (
        <div className="dv-row" onWheel={e => !e.shiftKey && !e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && (e.currentTarget.scrollLeft += e.deltaY)}>
          {groups.map(g => (
            <div key={g.group} className="dv-group">
              <div className="dv-group-name">{GROUP_NAMES[g.group]}</div>
              <div className="dv-cards">
                {g.devices.map(d => (
                  <Card key={d.id} device={d} turned={turned} item={shown[d.id]} height={height} onOpen={() => setLarge(d.id)} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {picking && (
        <div className="dv-picker" role="group" aria-label="Devices to show">
          {inOrder(ROBLOX_DEVICES).map(g => (
            <div key={g.group}>
              <div className="dv-group-name">{GROUP_NAMES[g.group]}</div>
              {g.devices.map(d => (
                <div key={d.id} className="dv-pick">
                  <CheckRow checked={choice.on.includes(d.id)} label={d.name} onChange={on => tick(d.id, on)} />
                  <span className="dv-size">
                    {d.w} × {d.h}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {big && large && <Large item={big} fit={choice.fit} onClose={() => setLarge(null)} onStep={devices.length > 1 ? step : null} onMake={() => make(large)} />}
    </div>
  );
}

/** Always mounted while a design is open (App.tsx); draws nothing until the menu asks for it. */
export const DevicePreview = React.memo(function DevicePreview() {
  const asked = useStore(s => s.modal === 'devices');
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!asked) return;
    useStore.setState({ modal: null });
    setOpen(true);
  }, [asked]);
  return open ? <Dock onClose={() => setOpen(false)} /> : null;
});
