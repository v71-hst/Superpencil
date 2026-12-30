// The introduction on the first run: four scenes on one stage (stage.ts), which stays while the camera goes from one to
// the next. Everything can be skipped, and every choice made here is the real setting. It begins inside the title
// sequence, whose camera arrives in the first scene, and ends with the start page putting itself together.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FolderOpen, Plus, Volume2, VolumeX } from 'lucide-react';
import { isWheelNotch, setZoomSettings, useZoomSettings, zoomSettings } from '../editor/smoothZoom';
import { useStore } from '../editor/store';
import { SHOW, SPRING, clamp } from './film';
import { CHATS, ChatAnswer, Choice, NodeMissing, STATES, T3, keepFocus, useConnect, type ChatId } from './Settings';
import { armSound, endSound, play, setSound } from './sound';
import { burst, calm, closeStage, effect, filmReady, goTo, openStage, playFilm, setLinks, setStageTheme, setView, useStage } from './stage';
import { Handles, Mark, examplePicture, newBlank, newFromExample } from './Start';
import { openDesign, setSetting, useAppState, type ThemeChoice } from './state';

type SceneProps = { here: boolean; next: () => void; made: (what: () => Promise<boolean>) => void };
const SCENES: { name: string; Scene: (p: SceneProps) => React.ReactNode }[] = [
  { name: 'Moving around', Scene: MoveScene },
  { name: 'Theme', Scene: ThemeScene },
  { name: 'AI chats', Scene: ChatScene },
  { name: 'Start', Scene: StartScene },
];
/** How long a scene that is left stays on its way out (app.css, .scene.gone). */
const LEAVE_MS = 260;
const middle = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
/** Where the last click was: the new theme spreads from there. */
let pressed: { x: number; y: number } | undefined;

export function Onboarding() {
  const state = useAppState(s => s.state);
  const start = useAppState(s => s.start);
  const doc = useStore(s => !!s.doc);
  const theme = useStore(s => s.uiTheme);
  const { phase, arrived, replay } = useStage();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const due = start && !doc && !!state && (replay || state.settings.onboarded !== true);

  // Begin: at the end of the film if it is running, else on the bare stage.
  useLayoutEffect(() => {
    if (open || !start || doc || !state) return;
    if (due) {
      setOpen(true);
      if (replay) {
        useStage.setState({ replay: false });
        playFilm(theme);
      } else if (phase === 'off') openStage(theme);
      filmReady();
    } else if (phase === 'film' && !arrived) filmReady();
    else if (phase !== 'off' && arrived) closeStage(true); // introduced before: from the title straight to the start page
  }, [open, due, phase, arrived, start, doc, !state]);

  // A design has come: there is something better to look at.
  useLayoutEffect(() => {
    if (!doc) return;
    if (useStage.getState().phase !== 'off') closeStage(false);
    if (open) {
      setOpen(false);
      endSound();
    }
  }, [doc]);

  useEffect(() => setStageTheme(theme, pressed), [theme]);

  const finish = useCallback(() => {
    setLeaving(true);
    play('release');
    setSetting('onboarded', true).catch(() => undefined);
    closeStage(true);
    setTimeout(
      () => {
        setOpen(false);
        setLeaving(false);
        endSound();
        setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>('.start .frame-open')?.focus({ preventScroll: true }), 0);
      },
      calm() ? 0 : SHOW.gather * 1000,
    );
  }, []);

  if (!open || !arrived) return null;
  return <Intro leaving={leaving} finish={finish} />;
}

function Intro({ leaving, finish }: { leaving: boolean; finish: () => void }) {
  const [step, setStep] = useState(0);
  const [gone, setGone] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const sound = useAppState(s => s.state?.settings.sound !== false);
  const box = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const last = step === SCENES.length - 1;

  useEffect(() => setSound(sound), [sound]);
  useEffect(() => {
    goTo(step);
    box.current?.querySelector<HTMLElement>('.scene:not(.gone) h1')?.focus({ preventScroll: true });
    if (gone === null) return;
    const t = setTimeout(() => setGone(null), LEAVE_MS);
    return () => clearTimeout(t);
  }, [step]);

  const go = (to: number) => {
    if (to < 0 || to >= SCENES.length || to === step) return;
    setProblem('');
    setGone(step);
    setStep(to);
    play('step');
  };
  const next = () => (last ? finish() : go(step + 1));

  /** Something was chosen that ends in a design. The introduction is over once there is one. */
  const made = async (what: () => Promise<boolean>) => {
    if (busy.current) return;
    busy.current = true;
    setProblem('');
    try {
      if (await what()) {
        setSetting('onboarded', true).catch(() => undefined);
        setTimeout(() => !useStore.getState().doc && finish(), 3000);
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
    busy.current = false;
  };

  const onKey = (e: React.KeyboardEvent<HTMLElement>) => {
    keepFocus(e);
    const on = e.target as HTMLElement;
    if (e.key === 'Escape') finish();
    else if (e.key === 'Enter' && !on.closest('button')) next();
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={'intro' + (leaving ? ' leaving' : '')}
      role="dialog"
      aria-modal="true"
      aria-label="Introduction"
      ref={box}
      style={{ '--spring': SPRING } as React.CSSProperties}
      onKeyDown={onKey}
      onPointerDownCapture={e => {
        pressed = { x: e.clientX, y: e.clientY };
        armSound();
      }}
      onKeyDownCapture={armSound}
    >
      <div className="intro-top">
        <button className="icon-btn" aria-pressed={!sound} title={sound ? 'Turn sound off' : 'Turn sound on'} aria-label={sound ? 'Turn sound off' : 'Turn sound on'} onClick={() => setSetting('sound', !sound).catch(() => undefined)}>
          {sound ? <Volume2 /> : <VolumeX />}
        </button>
        <button className="app-btn small" onClick={finish}>
          Skip
        </button>
      </div>

      {SCENES.map(({ name, Scene }, i) =>
        i === step || i === gone ? (
          <div key={name} className={'scene' + (i === gone && i !== step ? ' gone' : '')} style={{ '--way': (i === step ? step - (gone ?? step - 1) : step - i) >= 0 ? 1 : -1 } as React.CSSProperties} aria-hidden={i !== step || undefined} {...(i !== step ? { inert: '' } : {})}>
            <Scene here={i === step} next={next} made={made} />
          </div>
        ) : null,
      )}

      <div className="intro-foot">
        <PenLine at={step} />
        {problem && (
          <span className="intro-problem" role="alert">
            {problem}
          </span>
        )}
        <div className="intro-go">
          {step > 0 && (
            <button className="app-btn" onClick={() => go(step - 1)}>
              Back
            </button>
          )}
          <button className="app-btn primary glows" onClick={next}>
            {last ? 'Go to the start page' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** How far you are: a line that the pen draws from point to point. */
function PenLine({ at }: { at: number }) {
  const n = SCENES.length - 1, wave = 'M10 16C30 2 54 2 74 16C94 30 118 30 138 16C158 2 182 2 202 16';
  return (
    <div className="pen-line" role="img" aria-label={`Step ${at + 1} of ${SCENES.length}: ${SCENES[at].name}`}>
      <svg width="212" height="32" viewBox="0 0 212 32" aria-hidden="true">
        <path className="pen-rest" d={wave} />
        <path className="pen-done" d={wave} pathLength={n} strokeDasharray={`${n} ${n}`} style={{ strokeDashoffset: n - at }} />
        {SCENES.map((s, i) => (
          <rect key={s.name} className={i <= at ? 'on' : ''} x={10 + 64 * i - 4} y={12} width={8} height={8} />
        ))}
      </svg>
      <i className="pen-head" style={{ offsetPath: `path('${wave}')`, offsetDistance: `${(at / n) * 100}%` } as React.CSSProperties} />
      <span>{SCENES[at].name}</span>
    </div>
  );
}

const Words = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="scene-words">
    <h1 tabIndex={-1}>{title}</h1>
    {children}
  </div>
);

// ---------- 1: the canvas ----------

/** Positions on the little canvas, in its own units: the paper tag, the outline on it, and where the lure lies at first. */
const TAG = { x: 262, y: 0 }, SLOT = { x: 286, y: 76 }, LURE = { x: 0, y: 236 };
const EXTENT = { w: 552, h: 384 };
const REACH = 78;

function Lure() {
  return (
    <svg viewBox="0 0 240 130" width="240" height="130" aria-hidden="true">
      <g fill="none" stroke="#8fa3a8" strokeWidth="4" strokeLinecap="round">
        <path d="M92 86V102C92 118 114 118 114 102V97M158 78V96C158 110 178 110 178 96V91" />
        <circle cx="12" cy="56" r="6.5" strokeWidth="3.5" />
      </g>
      <path fill="#2f8c8a" d="M186 58C202 52 216 42 230 28C224 48 224 68 230 88C216 76 202 64 186 58ZM20 58C52 22 118 16 168 42C180 48 188 54 196 58C188 64 178 72 164 78C116 100 52 94 20 58Z" />
      <path fill="#e9f2d0" d="M20 58C62 72 132 74 196 58C188 64 178 72 164 78C116 100 52 94 20 58Z" />
      <path fill="none" stroke="#00000040" strokeWidth="4" strokeLinecap="round" d="M74 38C84 50 84 66 74 80" />
      <path fill="#00000038" d="M100 46a6 6 0 1 0 12 0a6 6 0 1 0-12 0M125 42a5 5 0 1 0 10 0a5 5 0 1 0-10 0M146 49a4 4 0 1 0 8 0a4 4 0 1 0-8 0" />
      <circle cx="50" cy="51" r="9" fill="#fff8e6" />
      <circle cx="49" cy="51" r="4.5" fill="#12191c" />
    </svg>
  );
}

function MoveScene({ here }: SceneProps) {
  const zoom = useZoomSettings();
  const [done, setDone] = useState<{ hang?: true; zoom?: true; move?: true }>({});
  const did = useCallback((what: 'hang' | 'zoom' | 'move') => {
    setDone(d => {
      if (d[what]) return d;
      if (what !== 'hang') play('tick');
      return { ...d, [what]: true };
    });
  }, []);
  const [asked, setAsked] = useState(0);
  /** `again`: how often the user should have looked here; each time the line shakes its head. */
  const task = (what: 'hang' | 'zoom' | 'move', text: React.ReactNode, again = 0) => (
    <li key={what + again} className={(done[what] ? 'done' : '') + (again ? ' again' : '')}>
      <i />
      <span>{text}</span>
    </li>
  );
  return (
    <>
      <Words title="This is your canvas">
        <p>Everything you draw lies on one like it. Take the lure and hang it on its tag.</p>
        <ul className="tasks">
          {task('hang', 'Drag the lure to the tag')}
          {task('zoom', zoom.wheelZooms ? 'Turn the wheel to zoom' : <><kbd>Ctrl</kbd> and the wheel zoom</>)}
          {task('move', <>{zoom.wheelZooms ? <><kbd>Ctrl</kbd> and the wheel</> : 'The wheel'}, or <kbd>Space</kbd> and dragging, move</>, asked)}
        </ul>
        <div className="scene-options">
          <Choice
            label="What the mouse wheel does"
            value={zoom.wheelZooms ? 'zoom' : 'move'}
            options={[
              { value: 'move', label: 'Wheel moves' },
              { value: 'zoom', label: 'Wheel zooms' },
            ]}
            onChange={v => setZoomSettings({ wheelZooms: v === 'zoom' })}
          />
          <Choice
            label="How the canvas moves"
            value={zoom.classic ? 'classic' : 'smooth'}
            options={[
              { value: 'smooth', label: 'Glides' },
              { value: 'classic', label: 'Instant' },
            ]}
            onChange={v => setZoomSettings({ classic: v === 'classic' })}
          />
        </div>
      </Words>
      <Playground here={here} did={did} missed={() => setAsked(n => n + 1)} />
    </>
  );
}

function Playground({ here, did, missed }: { here: boolean; did: (what: 'hang' | 'zoom' | 'move') => void; missed: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const lure = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [hung, setHung] = useState(false);
  const [grab, setGrab] = useState(false);
  const at = useRef({ ...LURE });
  /** The view, where it is going, and where it began. */
  const cam = useRef({ x: 0, y: 0, k: 1, tx: 0, ty: 0, tk: 1, x0: 0, y0: 0, k0: 1, raf: 0, last: 0 });

  const show = () => {
    const c = cam.current, r = box.current!.getBoundingClientRect();
    world.current!.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.k})`;
    if (!here || (c.x === c.x0 && c.y === c.y0 && c.k === c.k0)) return;
    // The dots of the whole stage go along: the one in the middle of the window belongs to a place of this canvas.
    const mx = innerWidth / 2 - r.left, my = innerHeight / 2 - r.top;
    setView({ x: c.x + ((mx - c.x0) / c.k0) * c.k - mx, y: c.y + ((my - c.y0) / c.k0) * c.k - my, k: c.k / c.k0 });
  };
  const glide = (now: number) => {
    const c = cam.current, dt = c.last ? Math.min(0.05, (now - c.last) / 1000) : 0.016;
    c.last = now;
    const k = zoomSettings().classic || calm() ? 1 : 1 - Math.exp(-dt * 15);
    c.x += (c.tx - c.x) * k, c.y += (c.ty - c.y) * k, c.k += (c.tk - c.k) * k;
    const there = Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) < 0.2 && Math.abs(c.tk - c.k) < 0.0005;
    if (there) (c.x = c.tx), (c.y = c.ty), (c.k = c.tk);
    show();
    c.raf = there ? 0 : requestAnimationFrame(glide);
    if (there) c.last = 0;
  };
  const move = () => {
    if (!cam.current.raf) cam.current.raf = requestAnimationFrame(glide);
  };
  /** The lure's place; dragged fast, it leans back. */
  const put = (lean = 0) => {
    lure.current!.style.transform = `translate(${at.current.x}px, ${at.current.y}px) rotate(${lean}deg)`;
  };

  useLayoutEffect(() => {
    const fit = () => {
      const c = cam.current, r = box.current!.getBoundingClientRect();
      const k = clamp(Math.min((r.width - 24) / EXTENT.w, (r.height - 24) / EXTENT.h), 0.4, 1.35) || 1;
      c.k = c.tk = c.k0 = k;
      c.x = c.tx = c.x0 = (r.width - EXTENT.w * k) / 2;
      c.y = c.ty = c.y0 = (r.height - EXTENT.h * k) / 2;
      show();
    };
    fit();
    put();
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('resize', fit);
      cancelAnimationFrame(cam.current.raf);
      setView(null);
    };
  }, []);
  useEffect(() => {
    if (here) return;
    cancelAnimationFrame(cam.current.raf);
    setView(null);
  }, [here]);

  const hang = () => {
    if (hung) return;
    at.current = { ...SLOT };
    setHung(true);
    setNear(false);
    put();
    setTimeout(
      () => {
        if (!lure.current) return;
        const m = middle(lure.current);
        burst(m.x, m.y, true);
        play('snap');
        did('hang');
      },
      calm() ? 0 : 130,
    );
  };

  // Wheel, and Space with dragging, as on the real canvas (ui/Canvas.tsx).
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = cam.current, set = zoomSettings(), ctrl = e.ctrlKey || e.metaKey;
      const zooms = !set.wheelZooms ? ctrl : ctrl ? e.shiftKey || !isWheelNotch(e) : !e.shiftKey;
      const lines = e.deltaMode === 1 ? 33 : 1;
      if (zooms) {
        const notch = isWheelNotch(e) && !set.classic;
        const f = clamp(notch ? (1 + set.wheelStep) ** ((-e.deltaY * lines) / 100) : Math.exp(-e.deltaY * lines * 0.0035), 0.4, 2.5);
        const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, to = clamp(c.tk * f, c.k0 * 0.4, c.k0 * 4);
        c.tx = x - ((x - c.tx) / c.tk) * to, c.ty = y - ((y - c.ty) / c.tk) * to, c.tk = to;
        did('zoom');
      } else {
        c.tx -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * lines, c.ty -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * lines;
        did('move');
      }
      move();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const space = useRef(false);
  useEffect(() => {
    if (!here) return;
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      // On a button that was reached with Tab, Space presses it.
      if ((e.target as Element | null)?.closest?.('button:focus-visible')) return;
      e.preventDefault();
      space.current = e.type === 'keydown';
      setGrab(space.current);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
    };
  }, [here]);

  const pan = (e: React.PointerEvent<HTMLElement>) => {
    const pans = space.current || e.button === 1;
    if (!pans && e.button !== 0) return;
    e.preventDefault();
    const c = cam.current, sx = e.clientX, sy = e.clientY, fx = c.tx, fy = c.ty, el = e.currentTarget;
    let told = false;
    el.setPointerCapture?.(e.pointerId);
    const on = (m: PointerEvent) => {
      if (pans) {
        c.x = c.tx = fx + m.clientX - sx, c.y = c.ty = fy + m.clientY - sy;
        show();
        did('move');
      } else if (!told && Math.hypot(m.clientX - sx, m.clientY - sy) > 24) {
        told = true;
        missed(); // dragging alone does not move the canvas: the line that says what does shakes its head
      }
    };
    const off = () => {
      el.removeEventListener('pointermove', on);
      el.removeEventListener('pointerup', off);
      el.removeEventListener('pointercancel', off);
    };
    el.addEventListener('pointermove', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
  };

  const drag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (space.current || e.button !== 0) return; // that is panning
    e.stopPropagation();
    if (hung) return;
    const el = e.currentTarget, sx = e.clientX, sy = e.clientY, from = { ...at.current };
    let lx = sx, lean = 0, close = false;
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('held');
    const on = (m: PointerEvent) => {
      const k = cam.current.k, x = from.x + (m.clientX - sx) / k, y = from.y + (m.clientY - sy) / k;
      const far = Math.hypot(x - SLOT.x, y - SLOT.y), pull = far < REACH ? 0.55 * (1 - far / REACH) + 0.25 : 0;
      at.current = { x: x + (SLOT.x - x) * pull, y: y + (SLOT.y - y) * pull };
      lean = lean * 0.8 + clamp((m.clientX - lx) * 1.1, -16, 16) * 0.2;
      lx = m.clientX;
      close = far < REACH;
      setNear(close);
      put(calm() ? 0 : lean);
    };
    const off = () => {
      el.removeEventListener('pointermove', on);
      el.removeEventListener('pointerup', off);
      el.removeEventListener('pointercancel', off);
      el.classList.remove('held');
      if (close) hang();
      else put();
    };
    el.addEventListener('pointermove', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
  };
  const byKey = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
    if (hung || !step) return;
    e.preventDefault();
    at.current = { x: at.current.x + step[0], y: at.current.y + step[1] };
    if (Math.hypot(at.current.x - SLOT.x, at.current.y - SLOT.y) < REACH / 2) hang();
    else put();
  };

  return (
    <div className={'play' + (grab ? ' grab' : '')} ref={box} onPointerDown={pan}>
      <div className="play-world" ref={world}>
        <div className={'tag' + (hung ? ' alive' : '')} style={{ left: TAG.x, top: TAG.y }}>
          <span className="play-label">Item tag</span>
          <svg width="288" height="362" viewBox="0 0 288 362" aria-hidden="true">
            <path className="tag-paper" fillRule="evenodd" d="M40 0H248L288 40V362H0V40ZM144 24a12 12 0 1 0 0 24a12 12 0 1 0 0-24Z" />
            {!hung && <path className="tag-slot" d="M44 134C76 98 142 92 192 118C204 124 212 130 220 134C230 128 242 118 254 104C248 124 248 144 254 164C242 152 230 142 220 134C212 140 202 148 188 154C140 176 76 170 44 134Z" />}
          </svg>
          <b>Harbour Pike</b>
          <span className="tag-price">
            <i /> 240
          </span>
        </div>
        {near && <span className="guides" style={{ left: SLOT.x, top: SLOT.y }} aria-hidden="true" />}
        <button ref={lure} className={'lure' + (hung ? ' hung' : '')} aria-label={hung ? 'The lure hangs on its tag' : 'Lure: drag it to the tag, or press Enter'} onPointerDown={drag} onKeyDown={byKey} onClick={e => e.detail === 0 && hang()}>
          <Lure />
          {!hung && <Handles />}
        </button>
      </div>
    </div>
  );
}

// ---------- 2: the theme ----------

const THEMES: { value: ThemeChoice; name: string }[] = [
  { value: 'dark', name: 'Dark' },
  { value: 'light', name: 'Light' },
  { value: 'system', name: 'Like the system' },
];

function ThemeScene() {
  const chosen = useAppState(s => s.state?.settings.theme as ThemeChoice | undefined);
  const now = useStore(s => s.uiTheme);
  const [problem, setProblem] = useState('');
  const choose = (v: ThemeChoice, e: React.MouseEvent<HTMLElement>) => {
    const at = e.detail && e.clientX ? { x: e.clientX, y: e.clientY } : middle(e.currentTarget);
    pressed = at;
    const before = useStore.getState().uiTheme;
    setSetting('theme', v).then(
      () => setProblem(''),
      err => setProblem(`This will be forgotten when you close the app. ${err instanceof Error ? err.message : err}`),
    );
    if (useStore.getState().uiTheme !== before) play('flood');
    else effect({ kind: 'ripple', ...at, force: 0.7 });
  };
  return (
    <>
      <Words title="Dark or light">
        <p>Only the editor changes. Your designs keep their own colours.</p>
        {problem && (
          <p className="chat-answer bad" role="alert">
            {problem}
          </p>
        )}
      </Words>
      <div className="tiles" role="group" aria-label="Theme">
        {THEMES.map(t => (
          <button key={t.value} className={`tile ${t.value}`} aria-pressed={(chosen ?? now) === t.value} onClick={e => choose(t.value, e)}>
            <span className="tile-name">{t.name}</span>
            <span className="tile-picture" aria-hidden="true">
              {t.value === 'system' ? (
                <>
                  <Mini look="dark" />
                  <Mini look="light" />
                </>
              ) : (
                <Mini look={t.value} />
              )}
              <Handles />
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

/** The editor, very small: the bar, the layers, a design, and the panel. */
const Mini = ({ look }: { look: 'dark' | 'light' }) => (
  <span className={`mini ${look}`}>
    <i className="mini-bar" />
    <i className="mini-left" />
    <img src={examplePicture} alt="" draggable={false} />
    <i className="mini-right" />
  </span>
);

// ---------- 3: AI chats ----------

function ChatScene({ here }: SceneProps) {
  const chats = useAppState(s => s.state?.chats);
  const app = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<ChatId, HTMLDivElement>());
  const began = useRef(false);
  const [lit, setLit] = useState<Partial<Record<ChatId, boolean>>>({});
  const { busy, answer, connect } = useConnect();
  const connected = CHATS.filter(c => chats?.[c.key] === 'connected').map(c => c.id).join();

  const draw = () => {
    if (!app.current || !chats?.node) return setLinks([]);
    const a = app.current.getBoundingClientRect(), stacked = getComputedStyle(app.current).display === 'none';
    if (stacked) return setLinks([]);
    setLinks(
      connected.split(',').filter(Boolean).map((id, i) => {
        const r = cards.current.get(id as ChatId)!.getBoundingClientRect();
        return {
          id,
          x1: a.right,
          y1: a.top + a.height / 2,
          x2: r.left,
          y2: r.top + r.height / 2,
          fresh: true,
          delay: began.current ? 0 : 0.35 + i * 0.16,
          landed: () => {
            setLit(l => ({ ...l, [id]: true }));
            burst(r.left, r.top + r.height / 2, began.current);
            play('land');
          },
        };
      }),
    );
  };
  // Drawn once the scene has come to rest, and again when a chat is connected or the window changes.
  useEffect(() => {
    if (!here) return setLinks([]);
    const t = setTimeout(
      () => {
        draw();
        began.current = true;
      },
      began.current || calm() ? 0 : SHOW.travel * 1000,
    );
    const again = () => draw();
    window.addEventListener('resize', again);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', again);
    };
  }, [here, connected, chats?.node, answer]);
  useEffect(() => () => setLinks([]), []);

  return (
    <>
      <Words title="Bring your AI chat">
        <p>A connected chat opens your designs, changes them while you watch, and looks at the result. It uses the account you already have.</p>
        <p className="aside">{T3}</p>
        {chats && !chats.node && <NodeMissing />}
      </Words>
      <div className="wires">
        <div className="wires-app" ref={app} aria-hidden="true">
          <Mark size={44} />
        </div>
        <div className="wires-chats">
          {CHATS.map(c => {
            const state = chats?.[c.key] ?? 'missing';
            return (
              <div key={c.id} className={`chat-node ${state}${lit[c.id] ? ' lit' : ''}`} ref={el => void (el ? cards.current.set(c.id, el) : cards.current.delete(c.id))}>
                <div className="chat-names">
                  <b>{c.name}</b>
                  <span>{state === 'available' ? c.what : STATES[state]}</span>
                </div>
                {state === 'available' && (
                  <button className="app-btn small glows" disabled={!chats?.node || !!busy} onClick={() => connect(c.id)}>
                    {busy === c.id ? 'Connecting…' : 'Connect'}
                  </button>
                )}
                {answer?.id === c.id && <ChatAnswer answer={answer} />}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

// ---------- 4: go ----------

function StartScene({ made }: SceneProps) {
  return (
    <>
      <Words title="Make something">
        <p>Start here, or go to the start page and look around first. The introduction can be seen again from the settings.</p>
      </Words>
      <div className="starts">
        <button className="start-card example" onClick={() => made(newFromExample)}>
          <span className="frame-name">Open the example</span>
          <span className="frame-picture">
            <img src={examplePicture} alt="" draggable={false} />
            <Handles />
          </span>
        </button>
        <button className="start-card" onClick={() => made(newBlank)}>
          <Plus /> New design
        </button>
        <button className="start-card" onClick={() => made(() => openDesign())}>
          <FolderOpen /> Open a design…
        </button>
      </div>
    </>
  );
}
