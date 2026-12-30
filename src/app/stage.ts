// The one canvas behind the opening and the introduction: runs the clock for the pictures of film.ts. It draws only while
// something moves, stops when the window is hidden (no animation frames then), and gives up resolution on a slow computer.
import { create } from 'zustand';
import { FILM, HITS, SHOW, clamp, clockAt, drawCalmTitle, drawFilm, drawStage, filmTime, lasts, spring, type Effect, type Link, type Scene, type Theme } from './film';

/**
 * `film`: the title sequence is on. `stage`: the canvas is there for the introduction. `arrived`: the camera is (nearly)
 * through, so the first step can come. `assembled` counts how often the start page was put together in front of the user.
 * `replay`: the user asked to see the introduction again.
 */
export const useStage = create<{ phase: 'off' | 'film' | 'stage'; arrived: boolean; assembled: number; replay: boolean }>(() => ({ phase: 'off', arrived: false, assembled: 0, replay: false }));

export const SEEN = 'pen.intro';
const CALM_SECONDS = 1.6;
/** Longest step of the clock: a hiccup while the editor loads holds the film up, it does not cut a piece out of it. */
const MAX_STEP = 0.034;

/** Asked for less movement. */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let raf = 0, last = 0, sharp = 1, slow = 0;
/** Seconds: of the film's own clock, and of the stage. */
let clock = 0, t = 0;
let ready = false;
/** As every key and click does; it only says so. The introduction has its own in the same place. */
let skipButton: HTMLButtonElement | null = null;
let scene: Scene = fresh('dark');
let travel: { from: number; to: number; born: number } | null = null;
const pointer = { x: 0, y: 0 };
const landings: { at: number; run: () => void }[] = [];

function fresh(theme: Theme): Scene {
  return { t: 0, theme, at: 0, speed: 0, px: 0, py: 0, effects: [], links: [], view: { x: 0, y: 0, k: 1 } };
}

function size() {
  if (!canvas) return;
  const k = Math.min(devicePixelRatio || 1, 2) * sharp;
  canvas.width = Math.round(innerWidth * k);
  canvas.height = Math.round(innerHeight * k);
  ctx?.setTransform(k, 0, 0, k, 0, 0);
  wake();
}
const point = (e: PointerEvent) => {
  if (calm()) return;
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = (e.clientY / innerHeight) * 2 - 1;
  wake();
};

/** Puts the canvas on the page. False when there is none to draw on: then there is no show, and nothing waits for one. */
function mount(theme: Theme): boolean {
  unmount();
  canvas = document.createElement('canvas');
  canvas.className = 'app-stage';
  canvas.setAttribute('aria-hidden', 'true');
  try {
    ctx = canvas.getContext('2d', { alpha: false });
  } catch {
    ctx = null;
  }
  document.body.append(canvas);
  scene = fresh(theme);
  t = clock = last = slow = 0;
  sharp = 1;
  travel = null;
  landings.length = 0;
  held = false;
  size();
  window.addEventListener('resize', size);
  window.addEventListener('pointermove', point);
  return !!ctx;
}
function unmount() {
  cancelAnimationFrame(raf);
  raf = 0;
  window.removeEventListener('resize', size);
  window.removeEventListener('pointermove', point);
  canvas?.remove();
  canvas = ctx = null;
}

const wake = () => {
  if (!raf && canvas) raf = requestAnimationFrame(frame);
};

function frame(now: number) {
  raf = 0;
  if (!canvas) return;
  const real = last ? (now - last) / 1000 : 0, step = Math.min(real, MAX_STEP);
  last = now;
  measure(real);
  const filming = useStage.getState().phase === 'film';
  let busy = filming;
  if (filming) film(step);
  else busy = stage(step);
  if (busy) wake();
  else last = 0;
}

/** Too many long frames in a row: fewer pixels from here on. */
function measure(real: number) {
  slow = real > 0.024 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 14 && sharp > 0.5) {
    sharp *= 0.7;
    slow = 0;
    size();
  }
}

// ---------- the title sequence ----------

export function playFilm(theme: Theme) {
  ready = false;
  const drawn = mount(theme);
  skipButton = document.createElement('button');
  skipButton.className = 'film-skip';
  skipButton.textContent = 'Skip';
  skipButton.addEventListener('click', skipFilm); // for screen readers, which click without a pointer
  document.body.append(skipButton);
  useStage.setState({ phase: 'film', arrived: false });
  window.addEventListener('keydown', skipOn, true);
  window.addEventListener('pointerdown', skipOn, true);
  if (!drawn) clock = 99;
  wake();
}
/** Any key or click goes to the end. Keys that only modify others do not count. */
function skipOn(e: Event) {
  if (e instanceof KeyboardEvent && ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
  e.preventDefault();
  e.stopPropagation();
  skipFilm();
}
export function skipFilm() {
  if (useStage.getState().phase !== 'film') return;
  clock = 99;
  wake();
}
/** There is something to arrive at. Until then the film waits at its last picture before the camera goes. */
export function filmReady() {
  ready = true;
  wake();
}

function film(step: number) {
  const quiet = calm(), hold = quiet ? CALM_SECONDS * 0.6 : clockAt(FILM.push[0]);
  const skipped = clock >= 99;
  if (!skipped) clock = ready ? clock + step : Math.min(clock + step, Math.max(clock, hold));
  const w = innerWidth, h = innerHeight, at = filmTime(clock);
  if (ctx) quiet ? drawCalmTitle(ctx, w, h, skipped ? 1 : clock / CALM_SECONDS, scene.theme) : drawFilm(ctx, w, h, Math.min(at, FILM.end), scene.theme);
  if (!ready) return;
  if (skipped || (quiet ? clock >= CALM_SECONDS * 0.85 : at >= FILM.arrive)) {
    if (!useStage.getState().arrived) useStage.setState({ arrived: true });
  }
  if (skipped || (quiet ? clock >= CALM_SECONDS : at >= FILM.end)) {
    endFilm();
    useStage.setState({ phase: 'stage' });
  }
}
function noSkip() {
  skipButton?.remove();
  skipButton = null;
  window.removeEventListener('keydown', skipOn, true);
  window.removeEventListener('pointerdown', skipOn, true);
}
function endFilm() {
  noSkip();
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    /* then it is shown again */
  }
}

// ---------- the introduction ----------

/** The stage without the film before it. */
export function openStage(theme: Theme) {
  mount(theme);
  useStage.setState({ phase: 'stage', arrived: true });
  wake();
}

function stage(step: number): boolean {
  t += step;
  let busy = false;
  const before = scene.at;
  if (travel) {
    const age = t - travel.born;
    scene.at = calm() || age >= SHOW.travel ? travel.to : travel.from + (travel.to - travel.from) * spring(age, 1.15, 0.78);
    if (scene.at === travel.to) travel = null;
    busy = true;
  }
  scene.speed = step ? (scene.at - before) / step : 0;
  const v = scene.view;
  if (!held && (v.x || v.y || v.k !== 1)) {
    // Let go: the canvas comes back to where it was.
    const near = Math.abs(v.x) + Math.abs(v.y) < 0.5 && Math.abs(v.k - 1) < 0.004, k = 1 - Math.exp(-step * 7);
    scene.view = near ? { x: 0, y: 0, k: 1 } : { x: v.x * (1 - k), y: v.y * (1 - k), k: v.k ** (1 - k) };
    busy = true;
  }
  const ease = 1 - Math.exp(-step * 9), dx = pointer.x - scene.px, dy = pointer.y - scene.py;
  if (Math.abs(dx) + Math.abs(dy) > 0.004) {
    scene.px += dx * ease;
    scene.py += dy * ease;
    busy = true;
  }
  scene.effects = scene.effects.filter(e => t - e.born < lasts(e));
  busy ||= scene.effects.length > 0 || scene.links.some(l => l.born !== null && t - l.born < SHOW.link + 1);
  for (let i = landings.length - 1; i >= 0; i--) if (t >= landings[i].at) landings.splice(i, 1)[0].run();
  busy ||= landings.length > 0;
  scene.t = t;
  if (ctx) drawStage(ctx, innerWidth, innerHeight, scene);
  return busy;
}

/** The camera goes to a step. */
export function goTo(step: number) {
  if (travel?.to === step || (!travel && scene.at === step)) return;
  travel = { from: scene.at, to: step, born: t };
  wake();
}

let held = false;
/** The canvas as the user has moved it (null: let go of it). */
export function setView(view: Scene['view'] | null) {
  held = !!view;
  if (view) scene.view = view;
  wake();
}

type Thrown = Effect extends infer E ? (E extends Effect ? Omit<E, 'born'> : never) : never;
export function effect(e: Thrown) {
  if (calm() && e.kind !== 'flood') return;
  scene.effects = [...scene.effects, { ...e, born: t } as Effect];
  wake();
}
/** Sparks and a ring where something landed. */
export function burst(x: number, y: number, big = false) {
  effect({ kind: 'sparks', x, y, seed: Math.round(x * 7 + y), count: big ? 34 : 20, reach: big ? 230 : 130 });
  effect({ kind: 'ripple', x, y, force: big ? 1 : 0.75 });
}

/** The other theme, from the point where it was chosen. */
export function setStageTheme(theme: Theme, at?: { x: number; y: number }) {
  if (!canvas || scene.theme === theme) return;
  const from = scene.theme;
  scene.theme = theme;
  scene.effects = scene.effects.filter(e => e.kind !== 'flood');
  if (!calm() && useStage.getState().phase === 'stage') effect({ kind: 'flood', x: at?.x ?? innerWidth / 2, y: at?.y ?? innerHeight / 2, from });
  wake();
}

/** The lines from the app to its chats. New ones (`fresh`) are drawn by the pen; `landed` is called when one is there. */
export function setLinks(links: (Omit<Link, 'born'> & { id: string; fresh?: boolean; delay?: number; landed?: () => void })[]) {
  const known = new Map(scene.links.map(l => [(l as any).id as string, l]));
  scene.links = links.map(({ fresh: isNew, delay = 0, landed, ...l }) => {
    const old = known.get(l.id);
    if (old || !isNew || calm()) {
      if (!old && isNew) landed?.();
      return { ...l, born: old ? old.born : null };
    }
    const born = t + delay;
    if (landed) landings.push({ at: born + SHOW.link, run: landed });
    return { ...l, born };
  });
  wake();
}

/**
 * The end of the show. With `release` everything is drawn to the middle first and thrown out again, while the start page
 * puts itself together; the canvas fades over it.
 */
export function closeStage(release: boolean) {
  const el = canvas;
  noSkip();
  if (!el) return void useStage.setState({ phase: 'off', arrived: false });
  const go = release && !calm();
  if (go) effect({ kind: 'release', x: innerWidth / 2, y: innerHeight / 2 });
  setTimeout(
    () => {
      el.classList.add('gone');
      useStage.setState(s => ({ phase: 'off', arrived: false, assembled: s.assembled + (go ? 1 : 0) }));
      setTimeout(() => canvas === el && unmount(), 520);
    },
    go ? SHOW.gather * 1000 : 0,
  );
}

/** For tests: how many pauses the film has, and the clock. */
export const stageInfo = () => ({ clock, t, phase: useStage.getState().phase, effects: scene.effects.length, links: scene.links.length, hits: HITS.length, running: !!raf, sharp: clamp(sharp) });
