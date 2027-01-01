// The introduction on the first run, after the film: dark or light, the AI chats, the canvas. The paint is stage.ts's, on
// a canvas between two layers of this page: `.intro-under` lies under the paint, `.intro` above it. Everything can be
// skipped, and every choice made here is the real setting.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Volume2, VolumeX } from 'lucide-react';
import { isWheelNotch, useZoomSettings, zoomSettings } from '../editor/smoothZoom';
import { useStore } from '../editor/store';
import { GRIP, frameOver } from './frame';
import { LOOKS } from './looks';
import { PAINT, clamp } from './motion';
import { CHATS, ChatAnswer, NodeMissing, STATES, keepFocus, useConnect, type ChatId } from './Settings';
import { editorDark, editorLight, examplePicture } from './pictures';
import { armSound, endSound, play, setSound } from './sound';
import { calm, closeStage, dropLight, dropRows, fillKey, filmReady, openStage, playFilm, runLight, setHalf, setKeys, setRows, setStageTheme, useStage, type Row } from './stage';
import { setSetting, useAppState, type AppState, type ThemeChoice } from './state';

const STEPS = 3;
/** How long a step that is left stays on its way out: the paint needs it. The words are gone sooner (app.css). */
const LEAVE_MS = 650;

/**
 * After the introduction: the first design on the start page gets the focus, unless the person has put it somewhere
 * already. The introduction is taken off the page by React after this is asked for, so the button that was pressed can
 * still hold the focus for a moment, and the start page can still be on its way: try for a short while, and count focus
 * on the leaving introduction (or on nothing) as no focus.
 */
function focusFirstDesign(tries = 20) {
  setTimeout(() => {
    const a = document.activeElement as HTMLElement | null;
    const free = !a || a === document.body || !a.isConnected || !!a.closest('.intro, .intro-under, .app-stage');
    if (!free) return;
    const first = document.querySelector<HTMLElement>('.start .frame-open');
    if (first && !document.querySelector('.intro')) return void first.focus({ preventScroll: true });
    if (tries > 0) focusFirstDesign(tries - 1);
  }, tries === 20 ? 0 : 50);
}

export function Onboarding() {
  const state = useAppState(s => s.state);
  const start = useAppState(s => s.start);
  const doc = useStore(s => !!s.doc);
  const theme = useStore(s => s.uiTheme);
  const { phase, replay } = useStage();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => setStageTheme(theme), [theme, open]);

  useLayoutEffect(() => {
    if (open || !start || doc || !state) return;
    if (replay) {
      useStage.setState({ replay: false });
      setSound(state.settings.sound !== false);
      playFilm();
      filmReady();
      setOpen(true);
    } else if (state.settings.onboarded === true) {
      if (phase === 'film') filmReady();
      else if (phase === 'stage') {
        closeStage(true); // from the film straight to the start page
        endSound();
      }
    } else {
      setOpen(true);
      if (phase === 'off') openStage();
      else filmReady();
    }
  }, [open, replay, phase, start, doc, !state]);

  // A design has come: there is something better to look at.
  useLayoutEffect(() => {
    if (!doc) return;
    if (useStage.getState().phase !== 'off') closeStage(false);
    if (open) setOpen(false);
    endSound();
  }, [doc]);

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
        focusFirstDesign();
      },
      calm() ? 0 : 320,
    );
  }, []);

  if (!open || (phase === 'film' && !leaving) || !state) return null;
  return <Intro leaving={leaving} finish={finish} state={state} />;
}

type StepProps = { here: boolean; next: () => void; back: () => void; state: AppState };

function Intro({ leaving, finish, state }: { leaving: boolean; finish: () => void; state: AppState }) {
  const [step, setStep] = useState(0);
  const [gone, setGone] = useState<number | null>(null);
  /** What the paint covers in the first step: nothing, half, everything. */
  const [light, setLight] = useState(0.5);
  const [grab, setGrab] = useState(false);
  const flat = useStage(s => s.flat);
  const sound = state.settings.sound !== false;
  const box = useRef<HTMLDivElement>(null), under = useRef<HTMLDivElement>(null);
  const there = (i: number) => i === step || i === gone;

  useEffect(() => setSound(sound), [sound]);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('.step:not(.gone) h1')?.focus({ preventScroll: true });
    if (gone === null) return;
    const t = setTimeout(() => setGone(null), LEAVE_MS);
    return () => clearTimeout(t);
  }, [step]);

  const go = (to: number) => {
    if (to < 0 || to === step) return;
    if (to >= STEPS) return finish();
    setGone(step);
    setStep(to);
    play('step', [1, 9 / 8, 5 / 4][to]); // a note higher each time, D, E, F sharp
  };
  const onKey = (e: React.KeyboardEvent<HTMLElement>) => {
    keepFocus(e);
    if (e.key === 'Escape') finish();
    else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) go(step + 1);
    else return;
    e.preventDefault();
  };

  // In the first step the corners lie on paint, or beside it.
  const over = leaving || step !== 0 ? null : light > 0 ? 'light' : 'dark';
  useEffect(() => {
    frameOver(over);
    return () => frameOver(null);
  }, [over]);

  const props = (i: number): StepProps => ({ here: i === step && !leaving, next: () => go(i + 1), back: () => go(i - 1), state });
  // The paint is made for these two looks, whatever the user has chosen (an introduction shown again).
  const look = LOOKS[useStore(s => s.uiTheme)][0].id;
  const layer = 'look intro-layer' + (leaving ? ' leaving' : '') + (flat ? ' flat' : '');
  return (
    <>
      <div className={'intro-under ' + layer} data-look={look} ref={under} aria-hidden="true">
        <div className="intro-dots" />
        {there(2) && (
          <div className={'play-view' + (step === 2 ? '' : ' gone')}>
            <div className="play-world">
              <span className="play-label">Tackle shop</span>
              <img src={examplePicture} alt="" draggable={false} />
            </div>
          </div>
        )}
        {there(0) && <Room look="dark" here={step === 0} />}
      </div>
      <div
        className={'intro ' + layer + (grab ? ' grab' : '')}
        role="dialog"
        aria-modal="true"
        aria-label="Introduction"
        ref={box}
        data-look={look}
        data-paint={step === 0 ? (light === 0.5 ? 'half' : light ? 'light' : 'dark') : undefined}
        onKeyDown={onKey}
        onPointerDownCapture={e => {
          armSound();
          const b = (e.target as HTMLElement).closest('button');
          if (b && !b.disabled) play('tap');
        }}
        onKeyDownCapture={armSound}
      >
        <div className="win-strip" {...GRIP} />
        {there(0) && <ThemeStep key="theme" {...props(0)} light={light} setLight={setLight} />}
        {there(1) && <ChatStep key="chats" {...props(1)} />}
        {there(2) && <CanvasStep key="canvas" {...props(2)} front={box} under={under} setGrab={setGrab} />}
        <span className="intro-count" aria-live="polite">
          {step + 1} of {STEPS}
        </span>
        <div className="intro-top">
          <button className="icon-btn" aria-pressed={!sound} title={sound ? 'Turn sound off' : 'Turn sound on'} aria-label={sound ? 'Turn sound off' : 'Turn sound on'} onClick={() => setSetting('sound', !sound).catch(() => undefined)}>
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button className="intro-skip" onClick={finish}>
            Skip
          </button>
        </div>
      </div>
    </>
  );
}

const Step = ({ name, here, children }: { name: string; here: boolean; children: React.ReactNode }) => (
  <div className={`step ${name}${here ? '' : ' gone'}`} aria-hidden={!here || undefined} {...(here ? {} : { inert: '' })}>
    {children}
  </div>
);

// ---------- 1: dark or light ----------

const Room = React.forwardRef<HTMLDivElement, { look: 'dark' | 'light'; here: boolean }>(({ look, here }, ref) => (
  <div className={`room ${look}${here ? '' : ' gone'}`} ref={ref} aria-hidden="true">
    <img src={look === 'dark' ? editorDark : editorLight} alt="" draggable={false} />
    <b>{look === 'dark' ? 'Dark' : 'Light'}</b>
  </div>
));

function ThemeStep({ here, next, state, light, setLight }: StepProps & { light: number; setLight: (v: number) => void }) {
  const chosen = state.settings.theme as ThemeChoice | undefined;
  const now = useStore(s => s.uiTheme);
  const half = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState('');

  useLayoutEffect(() => {
    setHalf(half.current);
    setLight(0.5);
    runLight(0.5, PAINT.half, 0.12);
    return dropLight; // by now the page itself is that colour
  }, []);
  // Next: the rest of the room follows what was chosen.
  useEffect(() => {
    if (!here) runLight(useStore.getState().uiTheme === 'light' ? 1 : 0, 0.55);
  }, [here]);

  const choose = (v: ThemeChoice) => {
    setSetting('theme', v).then(
      () => setProblem(''),
      e => setProblem(`This will be forgotten when you close the app. ${e instanceof Error ? e.message : e}`),
    );
    const to = useStore.getState().uiTheme === 'light' ? 1 : 0;
    if (to !== light) play(to ? 'flood' : 'drain');
    setLight(to);
    runLight(to);
  };
  const options: { value: ThemeChoice; name: string }[] = [
    { value: 'dark', name: 'Dark' },
    { value: 'light', name: 'Light' },
    { value: 'system', name: state.platform === 'windows' ? 'Like Windows' : state.platform === 'macos' ? 'Like macOS' : 'Like the system' },
  ];
  return (
    <>
      <Room look="light" here={here} ref={half} />
      <Step name="theme" here={here}>
        <h1 className="unseen" tabIndex={-1}>
          Dark or light
        </h1>
        {problem && (
          <p className="step-problem" role="alert">
            {problem}
          </p>
        )}
        <div className="pill">
          <div role="group" aria-label="Theme">
            {options.map(o => (
              <button key={o.value} aria-pressed={(chosen ?? now) === o.value} onClick={() => choose(o.value)}>
                {o.name}
              </button>
            ))}
          </div>
          <button className="go" onClick={next}>
            Next
          </button>
        </div>
      </Step>
    </>
  );
}

// ---------- 2: AI chats ----------

type Line = { id: ChatId | 't3'; name: string; on: boolean; said: string; can: boolean };

/** The rows, in the order of stage.ts: the second is reached through the first when that is connected. */
function lines(chats: AppState['chats']): Line[] {
  const of = (id: ChatId): Line => {
    const c = CHATS.find(x => x.id === id)!, state = chats[c.key];
    const on = chats.node && state === 'connected';
    return { id, name: c.name, on, can: chats.node && state === 'available', said: state === 'missing' ? 'Not on this computer' : chats.node ? STATES[state] : 'Needs Node.js' };
  };
  const code = of('claude-code'), codex = of('codex'), through = code.on ? code : codex.on ? codex : null;
  return [code, { id: 't3', name: 'T3 Code', on: !!through, can: false, said: through ? `Works through ${through.name}` : 'Needs Claude Code or Codex' }, of('claude-desktop'), codex];
}

function ChatStep({ here, next, back, state }: StepProps) {
  const { busy, answer, connect } = useConnect();
  const [held, setHeld] = useState<ChatId | null>(null);
  const [painted, setPainted] = useState<Record<string, boolean>>({});
  const [, moved] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const all = lines(state.chats);

  // The paint is told where the rows are and how each of them stands, whenever something about it may have changed.
  useLayoutEffect(() => {
    if (!here || !list.current) return;
    const rows = [...list.current.children].map((el, i): Row => {
      const r = el.getBoundingClientRect(), l = all[i];
      return { box: [r.left + r.width / 2, r.top + r.height / 2, r.width / 2, r.height / 2], state: l.on ? 'on' : l.id === busy || l.id === held ? 'reaching' : 'off', dim: !l.on && !l.can };
    });
    setRows(rows, all[0].on ? [0, 1] : null, i => {
      setPainted(p => ({ ...p, [all[i].id]: true }));
      play('land');
    });
  });
  useEffect(() => {
    if (!here) return dropRows();
    const again = () => moved(n => n + 1);
    const eye = new ResizeObserver(again);
    eye.observe(list.current!);
    window.addEventListener('resize', again);
    return () => {
      eye.disconnect();
      window.removeEventListener('resize', again);
    };
  }, [here]);
  useEffect(() => dropRows, []);
  useEffect(() => {
    if (!held) return;
    const off = () => setHeld(null);
    window.addEventListener('pointerup', off);
    window.addEventListener('pointercancel', off);
    return () => {
      window.removeEventListener('pointerup', off);
      window.removeEventListener('pointercancel', off);
    };
  }, [held]);

  return (
    <Step name="chats" here={here}>
      <div className="words">
        <h1 tabIndex={-1}>
          Let your
          <br />
          AI chat in
        </h1>
        <p>It opens your designs, changes them while you watch, and looks at the result.</p>
        {!state.chats.node && <NodeMissing />}
      </div>
      <div className="chat-rows" ref={list}>
        {all.map(l => (
          <div key={l.id} className={'chat-row' + (l.on && painted[l.id] ? ' painted' : '') + (!l.on && !l.can ? ' dim' : '')}>
            <b>{l.name}</b>
            {l.can ? (
              <button className="soft-btn" disabled={!!busy} onPointerDown={() => (setHeld(l.id as ChatId), play('reach'))} onClick={() => connect(l.id as ChatId)}>
                {busy === l.id ? 'Connecting…' : 'Connect'}
              </button>
            ) : (
              <span>
                {l.said}
                {l.on && <Check aria-hidden="true" />}
              </span>
            )}
            {answer?.id === l.id && <ChatAnswer answer={answer} />}
          </div>
        ))}
      </div>
      <div className="step-foot">
        <button className="soft-btn" onClick={back}>
          Back
        </button>
        <button className="go" onClick={next}>
          Next
        </button>
      </div>
    </Step>
  );
}

// ---------- 3: the canvas ----------

const DOT = 24;

function CanvasStep({ here, next, back, state, front, under, setGrab }: StepProps & { front: React.RefObject<HTMLDivElement>; under: React.RefObject<HTMLDivElement>; setGrab: (v: boolean) => void }) {
  const wheelZooms = useZoomSettings().wheelZooms;
  const space = useRef<HTMLDivElement>(null), ctrl = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState([false, false]);
  const [asked, setAsked] = useState(0);
  /** The view, and where it is going. */
  const cam = useRef({ x: 0, y: 0, k: 1, tx: 0, ty: 0, tk: 1, raf: 0, last: 0 });
  const filled = useRef([0, 0]);
  const glug = useRef(0);

  /** Using a key fills it; full, it has been understood. */
  const use = (i: number, more: number) => {
    const f = filled.current, before = f[i];
    if (before >= 1) return;
    f[i] = Math.min(1, before + more);
    fillKey(i, f[i]);
    // the word turns as the paint passes under it, not when the key is full
    if (f[i] >= 0.5) (i ? ctrl : space).current?.classList.add('inked');
    if (f[i] < 1) {
      // Each swallow is higher than the one before, as when a bottle fills.
      const now = performance.now();
      if (now - glug.current > 95) (glug.current = now), play('fill', 0.85 + f[i] * 0.95);
      return;
    }
    setDone(d => d.map((x, j) => x || j === i));
    play('full');
  };

  const show = () => {
    const c = cam.current, world = under.current?.querySelector<HTMLElement>('.play-world'), dots = under.current?.querySelector<HTMLElement>('.intro-dots');
    if (world) world.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.k})`;
    if (!dots) return;
    let step = DOT * c.k;
    while (step < 16) step *= 2;
    while (step > 40) step /= 2;
    dots.style.backgroundSize = `${step}px ${step}px`;
    dots.style.backgroundPosition = `${c.x}px ${c.y}px`;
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

  // The keys: where they are, for the paint.
  useLayoutEffect(() => {
    if (!here) return setKeys([]);
    const place = () =>
      setKeys(
        [space, ctrl].map(k => {
          // Not getBoundingClientRect: the words are still on their way in (step-in), and the paint would stay below them.
          let x = 0, y = 0;
          for (let el: HTMLElement | null = k.current; el; el = el.offsetParent as HTMLElement | null) (x += el.offsetLeft), (y += el.offsetTop);
          const w = k.current!.offsetWidth / 2, h = k.current!.offsetHeight / 2;
          return [x + w, y + h, w, h];
        }),
      );
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [here, wheelZooms]);
  // Leaving: the canvas goes back to where it was, under the next step.
  useEffect(() => {
    if (here) return;
    Object.assign(cam.current, { tx: 0, ty: 0, tk: 1 });
    move();
  }, [here]);
  useEffect(
    () => () => {
      cancelAnimationFrame(cam.current.raf);
      Object.assign(cam.current, { x: 0, y: 0, k: 1 });
      show();
      setKeys([]);
      setGrab(false);
    },
    [],
  );

  // Wheel, and Space with dragging, as on the real canvas (ui/Canvas.tsx).
  const spaced = useRef(false);
  useEffect(() => {
    const el = front.current;
    if (!here || !el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = cam.current, set = zoomSettings(), mod = e.ctrlKey || e.metaKey;
      const zooms = !set.wheelZooms ? mod : mod ? e.shiftKey || !isWheelNotch(e) : !e.shiftKey;
      const lines = e.deltaMode === 1 ? 33 : 1;
      if (zooms) {
        const notch = isWheelNotch(e) && !set.classic;
        const f = clamp(notch ? (1 + set.wheelStep) ** ((-e.deltaY * lines) / 100) : Math.exp(-e.deltaY * lines * 0.0035), 0.4, 2.5);
        const to = clamp(c.tk * f, 0.3, 5);
        c.tx = e.clientX - ((e.clientX - c.tx) / c.tk) * to, c.ty = e.clientY - ((e.clientY - c.ty) / c.tk) * to;
        use(1, Math.abs(Math.log(to / c.tk)) / 0.75);
        c.tk = to;
      } else c.tx -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * lines, c.ty -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * lines;
      move();
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      // On a button that was reached with Tab, Space presses it.
      if ((e.target as Element | null)?.closest?.('button:focus-visible')) return;
      e.preventDefault();
      if (e.repeat) return;
      spaced.current = e.type === 'keydown';
      setGrab(spaced.current);
    };
    const down = (e: PointerEvent) => {
      const pans = spaced.current || e.button === 1;
      if ((e.target as Element).closest('button') || (!pans && e.button !== 0)) return;
      e.preventDefault();
      const c = cam.current;
      let x = e.clientX, y = e.clientY, far = 0;
      const on = (m: PointerEvent) => {
        const dx = m.clientX - x, dy = m.clientY - y;
        far += Math.hypot(dx, dy);
        (x = m.clientX), (y = m.clientY);
        if (!pans) return;
        c.x = c.tx = c.tx + dx, c.y = c.ty = c.ty + dy;
        show();
        use(0, Math.hypot(dx, dy) / 420);
      };
      const off = () => {
        window.removeEventListener('pointermove', on);
        window.removeEventListener('pointerup', off);
        window.removeEventListener('pointercancel', off);
        if (!pans && far > 24) setAsked(n => n + 1); // dragging alone moves nothing: the key that is missing shakes its head
      };
      window.addEventListener('pointermove', on);
      window.addEventListener('pointerup', off);
      window.addEventListener('pointercancel', off);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      spaced.current = false;
    };
  }, [here]);

  return (
    <Step name="canvas" here={here}>
      <div className="words">
        <h1 tabIndex={-1}>
          Grab the
          <br />
          canvas
        </h1>
        <p>Try both. Each key fills with paint when you have got it.</p>
        <ul className="keys">
          <li>
            <div className={'key wide' + (done[0] ? ' painted' : '')} ref={space}>
              <span key={asked} className={asked ? 'again' : ''}>
                Space
              </span>
            </div>
            and drag to move
          </li>
          <li>
            <div className={'key' + (done[1] ? ' painted' : '')} ref={ctrl}>
              <span>{wheelZooms ? 'Wheel' : state.platform === 'macos' ? '⌘' : 'Ctrl'}</span>
            </div>
            {wheelZooms ? 'to zoom' : 'and scroll to zoom'}
          </li>
        </ul>
      </div>
      <div className="step-foot">
        <button className="go" onClick={next}>
          Start designing
        </button>
        <button className="soft-btn" onClick={back}>
          Back
        </button>
      </div>
    </Step>
  );
}
