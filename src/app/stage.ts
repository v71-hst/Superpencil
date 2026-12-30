// The show around the app's opening: the film (paint pours in and becomes the bucket, its name and the Start button) and
// the paint behind the three steps of the introduction. One WebGL canvas over the whole window, painted by paint.ts; what
// has to be read or pressed is real text and real buttons above it. It draws only while something moves, stops when the
// window is hidden (no animation frames then), and gives up resolution on a slow computer. Without WebGL everything is
// there all the same, without paint (`flat`).
import { create } from 'zustand';
import { GRIP, frameOver } from './frame';
import { FILM, LEAVE, PAINT, clamp, ease, out, paintedPart, type Lean } from './motion';
import { Painter, type Layer } from './paint';
import { bucketPicture } from './pictures';
import { armSound, play } from './sound';

/**
 * `film`: it plays, or waits at its end for Start. `stage`: the introduction, or what comes instead of it, can come.
 * `flat`: there is nothing to paint with. `assembled` counts how often the start page was put together in front of the
 * user. `replay`: the user asked for the film and the introduction again.
 */
export const useStage = create<{ phase: 'off' | 'film' | 'stage'; flat: boolean; assembled: number; replay: boolean }>(() => ({ phase: 'off', flat: false, assembled: 0, replay: false }));

export const SEEN = 'pen.intro';
const NAME = 'Superpencil';
/** Longest step of the clock: a hiccup while the editor loads holds the film up, it does not cut a piece out of it. */
const MAX_STEP = 0.034;
/** The most that is painted, in pixels; a larger window gets fewer pixels to the inch. */
const MOST = 3_700_000;
/** Longer than this nobody looks at black while the paint is being prepared. */
const PATIENCE = 4;

/** Without a curve. */
const even = (a: number, b: number, x: number) => clamp((x - a) / (b - a));

/** Asked for less movement. */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A number on its way from one value to another. */
class Way {
  private born = -1e9;
  constructor(public from: number, public to = from, private long = 0, private curve = ease) {}
  go(to: number, long: number, curve = ease) {
    if (to === this.to) return;
    this.from = this.now;
    this.to = to;
    this.long = calm() ? 0 : long;
    this.born = t;
    this.curve = curve;
    wake();
  }
  /** Is there at once. */
  set(to: number) {
    this.from = this.to = to;
    this.long = 0;
  }
  get now() {
    return this.long ? this.from + (this.to - this.from) * this.curve(0, this.long, t - this.born) : this.to;
  }
  get moving() {
    return t - this.born < this.long;
  }
}

/** Middle and half size, in pixels. */
export type Box = [x: number, y: number, w: number, h: number];
export type Row = { box: Box; state: 'off' | 'reaching' | 'on'; dim: boolean };

let canvas: HTMLCanvasElement | null = null;
let painter: Painter | null = null;
let raf = 0, last = 0, sharp = 1, slow = 0;
/** Seconds: of the film, and of everything else. */
let clock = 0, t = 0;
let ready = false, wanted = false, waited = 0;
let theme: 'dark' | 'light' = 'dark';
const later: { at: number; run: () => void }[] = [];

const press = new Way(0), leave = new Way(0);
const split = new Way(0);
const lean: Lean = { by: 0, at: 500 }, pointer = { x: -1, y: 0 };
let half: HTMLElement | null = null;
const rowsShow = new Way(0), pool = new Way(0);
let rows: Row[] = [], drips: [number, number] | null = null;
const arms = [0, 1, 2, 3].map(() => new Way(0)), covers = [0, 1, 2, 3].map(() => new Way(0));
const keysShow = new Way(0), fills = [new Way(0), new Way(0)];
let keys: Box[] = [];

function size() {
  if (!canvas) return;
  const w = innerWidth, h = innerHeight;
  const k = Math.min(Math.min(devicePixelRatio || 1, 2), Math.sqrt(MOST / Math.max(1, w * h))) * sharp;
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  wake();
}
const point = (e: PointerEvent) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  if (split.now > 0 && !calm()) wake();
};
const lost = (e: Event) => {
  e.preventDefault();
  goFlat();
};

/** Nothing to paint with (any more): the page draws plain colours instead (app.css and app.html, .flat). */
function goFlat() {
  if (useStage.getState().flat) return;
  painter = null;
  if (canvas) canvas.hidden = true;
  document.querySelectorAll('.film').forEach(el => el.classList.add('flat'));
  useStage.setState({ flat: true });
  wake();
}

function mount() {
  unmount();
  canvas = document.createElement('canvas');
  canvas.className = 'app-stage';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  t = clock = last = slow = waited = 0;
  sharp = 1;
  later.length = 0;
  rows = [];
  keys = [];
  drips = null;
  half = null;
  for (const w of [press, leave, split, rowsShow, pool, ...arms, ...covers, keysShow, ...fills]) w.set(0);
  useStage.setState({ flat: false });
  try {
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    painter = gl && new Painter(gl);
  } catch {
    painter = null;
  }
  if (!painter) goFlat();
  canvas.addEventListener('webglcontextlost', lost);
  size();
  window.addEventListener('resize', size);
  window.addEventListener('pointermove', point);
}
function unmount() {
  cancelAnimationFrame(raf);
  raf = 0;
  window.removeEventListener('resize', size);
  window.removeEventListener('pointermove', point);
  canvas?.removeEventListener('webglcontextlost', lost);
  canvas?.remove();
  canvas = painter = null;
}

const wake = () => {
  if (!raf && canvas) raf = requestAnimationFrame(frame);
};

function frame(now: number) {
  raf = 0;
  if (!canvas) return;
  const real = last ? (now - last) / 1000 : 0, step = Math.min(real, MAX_STEP);
  last = now;
  t += step;
  measure(real);
  painter?.clear();
  let busy = false;
  if (film) busy = filmFrame(step) || busy;
  busy = splitFrame(step) || busy;
  busy = rowsFrame() || busy;
  busy = keysFrame() || busy;
  for (let i = later.length - 1; i >= 0; i--) if (t >= later[i].at) later.splice(i, 1)[0].run();
  if (busy || later.length) wake();
  else last = 0;
}

/** Too many long frames in a row: fewer pixels from here on. */
function measure(real: number) {
  slow = real > 0.024 ? slow + 1 : Math.max(0, slow - 1);
  if (slow > 14 && sharp > 0.4) {
    sharp *= 0.75;
    slow = 0;
    size();
  }
}

/** Pixels of the canvas to one of the page. */
const dense = () => canvas!.width / innerWidth;
/** One unit of the steps in pixels: `--u` in app.css. */
const unit = () => Math.min(innerWidth / 1600, innerHeight / 1000);
const paint = (name: Layer, values: Parameters<Painter['draw']>[1]) => {
  if (!painter) return;
  if (painter.ready(name) === null) return goFlat();
  painter.draw(name, values);
};
/** Whether it can be painted by now. Without paint nothing has to be waited for. */
const primed = (name: Layer) => !painter || painter.ready(name) !== false;

// ---------- the film ----------

type Film = { back: HTMLElement; front: HTMLElement; letters: HTMLElement[]; button: HTMLButtonElement; word: HTMLElement };
let film: Film | null = null;
const CUES: [number, Parameters<typeof play>[0]][] = [[0.05, 'pour'], [FILM.land, 'splat'], [FILM.gather, 'gather'], [FILM.name, 'name'], [FILM.drop, 'drip'], [FILM.button, 'pop']];

export function playFilm() {
  mount();
  ready = wanted = false;
  armSound();
  frameOver('dark');
  const el = (tag: string, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
  const back = el('div', 'film film-back'), front = el('div', 'film film-front'), name = el('h1', 'film-name');
  back.style.setProperty('--bucket', `url("${bucketPicture}")`);
  name.setAttribute('aria-label', NAME);
  const letters = [...NAME].map(c => el('span', '', c));
  letters.forEach(l => l.setAttribute('aria-hidden', 'true'));
  name.append(...letters);
  const button = el('button', 'film-start') as HTMLButtonElement, word = el('span', '', 'Start');
  button.append(word);
  button.addEventListener('click', () => {
    if (clock >= FILM.word) begin();
    else skipFilm(); // for screen readers, which can press it before it is to be seen
  });
  button.addEventListener('pointerenter', () => press.go(1, 0.18, out));
  button.addEventListener('pointerleave', () => press.go(0, 0.24, out));
  button.addEventListener('pointerdown', () => press.go(-0.6, 0.08, out));
  button.addEventListener('pointerup', () => press.go(1, 0.24, out));
  const grip = el('div', 'win-strip');
  for (const [k, v] of Object.entries(GRIP)) grip.setAttribute(k, v);
  front.append(grip, name, button);
  document.body.append(back, front);
  film = { back, front, letters, button, word };
  if (!painter) [back, front].forEach(x => x.classList.add('flat'));
  useStage.setState({ phase: 'film' });
  window.addEventListener('keydown', skipOn, true);
  window.addEventListener('pointerdown', skipOn, true);
  button.focus({ preventScroll: true });
  painter?.prepare('pour');
  if (calm() || !painter) clock = FILM.end;
  dress();
  wake();
}
/** Until the button is there, any key or click goes to the end. Keys that only modify others do not count. */
function skipOn(e: Event) {
  if (e instanceof KeyboardEvent && (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey)) return;
  if (!film || clock >= FILM.word) return;
  if (e.target instanceof Element && e.target.closest('[data-tauri-drag-region], .win-buttons')) return; // the window is moved, not the film
  e.preventDefault();
  e.stopPropagation();
  skipFilm();
}
export function skipFilm() {
  if (!film || clock >= FILM.end) return;
  clock = FILM.end;
  dress();
  wake();
}
/** There is something behind the film. Until then Start waits. */
export function filmReady() {
  ready = true;
  if (wanted) begin();
}

/** Start was pressed. */
function begin() {
  if (!film || useStage.getState().phase !== 'film') return;
  wanted = true;
  film.button.disabled = true;
  film.word.textContent = ready ? 'Start' : 'One moment…';
  if (!ready) return;
  noKeys();
  frameOver(null);
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    /* then it is shown again */
  }
  play('start');
  leave.go(1, LEAVE, even);
  film.back.classList.add('gone');
  film.front.classList.add('gone');
  wake();
  useStage.setState({ phase: 'stage' });
}
function noKeys() {
  window.removeEventListener('keydown', skipOn, true);
  window.removeEventListener('pointerdown', skipOn, true);
}
function endFilm() {
  noKeys();
  film?.back.remove();
  film?.front.remove();
  film = null;
}

/** The letters of the name, and the word on the button: they rise as the paint does its part. */
function dress() {
  if (!film) return;
  const gone = leave.now;
  film.letters.forEach((l, i) => {
    const up = out(FILM.name + i * FILM.letter, FILM.name + i * FILM.letter + FILM.rise, clock), away = ease(0.02 * i, 0.02 * i + 0.4, gone);
    l.style.transform = `translateY(${((1 - up) * 105 - away * 115).toFixed(2)}%)`;
  });
  film.word.style.opacity = String(ease(FILM.word, FILM.word + 0.25, clock) * (1 - ease(0, 0.15, gone)));
}

function filmFrame(step: number): boolean {
  if (!primed('pour')) {
    if ((waited += step) > PATIENCE) {
      goFlat();
      clock = FILM.end;
    }
    return true;
  }
  const before = clock;
  if (clock < FILM.end) {
    clock = Math.min(FILM.end, clock + step);
    for (const [at, sound] of CUES) if (before < at && clock >= at) play(sound);
  }
  if (clock >= FILM.end) painter?.prepare('split', 'reach', 'keys');
  // At the end the button asks to be pressed: it swells a little, again and again.
  const rest = clock >= FILM.end && useStage.getState().phase === 'film' && !calm();
  const swell = rest ? 0.45 * Math.max(0, Math.sin(t * 2.2)) ** 6 : 0;
  const k = Math.min(innerWidth / 1400, innerHeight / 1000);
  paint('pour', { k: k * dense(), at: clock, leave: leave.now, press: press.now + swell, top: (innerHeight / k - 1000) / 2 });
  dress();
  if (leave.to && !leave.moving) endFilm();
  return clock < FILM.end || rest || press.moving || leave.moving;
}

// ---------- step 1: dark or light ----------

/** The part of the page that shows where the light paint has run. Its shape follows the edge. */
export function setHalf(el: HTMLElement | null) {
  half = el;
  if (el) shape();
}
function shape() {
  if (half) half.style.clipPath = `path('${paintedPart(innerWidth, innerHeight, split.now, wave(), lean, useStage.getState().flat ? 0 : 44)}')`;
}
const wave = () => (calm() ? 0 : 0.16 * Math.sin(t * 0.8) + 0.1 * Math.sin(t * 0.47 + 1));
/** 0: all dark, 1: light everywhere, 0.5: half way. */
export function runLight(to: number, long = PAINT.flood, wait = 0) {
  const go = () => split.go(to, long, to === 0.5 ? out : ease);
  if (wait && !calm()) later.push({ at: t + wait, run: go }), wake();
  else go();
}
/** The light side is not needed any more: the page itself is that colour now. */
export function dropLight() {
  split.set(0);
  half = null;
  wake();
}
export const lightNow = () => split.now;

function splitFrame(step: number): boolean {
  const at = split.now;
  if (at <= 0 && !split.moving && !half) return false;
  const wide = (innerWidth / innerHeight) * 1000, k = innerHeight / 1000;
  // The edge leans towards the pointer.
  const from = wide * (1 - at) + 230 * (1 - 2 * at), far = pointer.x / k - from;
  const by = pointer.x < 0 || calm() ? 0 : clamp(far * 0.35, -70, 70) * Math.exp(-((far / 420) ** 2)), soft = 1 - Math.exp(-step * 7);
  lean.by += (by - lean.by) * soft;
  lean.at += (pointer.y / k - lean.at) * (Math.abs(lean.by) < 2 ? 1 : soft);
  shape();
  if (at > 0) paint('split', { k: k * dense(), split: at, wave: wave(), lean: [lean.by, lean.at] });
  // It is never quite still, unless there is nothing to see of it.
  return split.moving || (at > 0 && at < 1 && !calm());
}

// ---------- step 2: the chats ----------

/** Where the rows are and what is with them; `drip`: from which row paint runs down to which. */
export function setRows(next: Row[], drip: [number, number] | null, landed: (row: number) => void) {
  const first = !rows.length;
  next.forEach((r, i) => {
    const old = rows[i]?.state ?? 'off';
    if (r.state === old) return;
    const under = drip?.[1] === i;
    if (r.state === 'reaching') arms[i].go(0.63, PAINT.reach, out);
    else if (r.state === 'off') {
      arms[i].go(0, PAINT.back);
      covers[i].go(0, PAINT.back);
    } else {
      // At the start one after the other; the one below another waits until paint can run down to it.
      const wait = calm() ? 0 : (first ? 0.45 + i * 0.12 : 0) + (under ? 0.45 : 0), reach = under ? 0.25 : arms[i].to ? 0.22 : PAINT.reach;
      later.push({
        at: t + wait,
        run() {
          if (rows[i]?.state !== 'on') return;
          if (!under) arms[i].go(1, reach);
          later.push({
            at: t + (calm() ? 0 : reach * 0.8),
            run() {
              if (rows[i]?.state !== 'on') return;
              covers[i].go(1, PAINT.cover, out);
              landed(i);
            },
          });
        },
      });
    }
  });
  rows = next;
  drips = drip;
  if (first) {
    rowsShow.go(1, 0.3);
    pool.go(1, 0.8, out);
  }
  wake();
}
export function dropRows() {
  rowsShow.go(0, 0.2);
  pool.go(0, 0.3);
  later.push({
    at: t + (calm() ? 0 : 0.32),
    run() {
      if (rowsShow.to) return;
      rows = [];
      for (const w of [...arms, ...covers]) w.set(0);
    },
  });
  wake();
}
function rowsFrame(): boolean {
  if (!rows.length || (!rowsShow.now && !rowsShow.moving)) return false;
  const k = unit(), off = [-1e4, -1e4, 0, 0], ways = [rowsShow, pool, ...arms, ...covers];
  const place = (r?: Row) => (r ? r.box.map(v => v / k) : off);
  const under = drips && rows[drips[0]] && rows[drips[1]] ? drips : null;
  const run = under ? Math.min(clamp((covers[under[0]].now - 0.3) * 2), covers[under[1]].to ? 1 : 0) : 0;
  const a = place(rows[under?.[0] ?? 0]), b = place(rows[under?.[1] ?? 0]);
  paint('reach', {
    k: k * dense(),
    row: [0, 1, 2, 3].map(i => place(rows[i])),
    arm: arms.map(x => x.now),
    on: covers.map(x => x.now),
    dim: [0, 1, 2, 3].map(i => (rows[i]?.dim ? 1 : 0)),
    drip: [a[0] - a[2] + 84, a[1], b[1], run],
    pool: pool.now,
    wave: calm() ? 0 : 0.5 * Math.sin(t * 0.6),
    ink: theme === 'light' ? 1 : 0,
    show: rowsShow.now,
  });
  return (!calm() && !!painter) || ways.some(w => w.moving);
}

// ---------- step 3: the keys ----------

export function setKeys(next: Box[]) {
  if (next.length && !keysShow.to) {
    fills.forEach(f => f.set(0));
    keysShow.go(1, 0.3);
  }
  if (!next.length) keysShow.go(0, 0.2);
  else keys = next;
  wake();
}
export const fillKey = (i: number, to: number) => fills[i].go(clamp(to), PAINT.key, out);
function keysFrame(): boolean {
  if (keys.length && (keysShow.now || keysShow.moving)) {
    const k = unit();
    paint('keys', { k: k * dense(), key: keys.map(b => b.map(v => v / k)), fill: fills.map(f => f.now), ink: theme === 'light' ? 1 : 0, show: keysShow.now });
  }
  return keysShow.moving || fills.some(f => f.moving);
}

// ---------- around it ----------

/** The stage without the film before it. */
export function openStage() {
  mount();
  painter?.prepare('split', 'reach', 'keys');
  useStage.setState({ phase: 'stage' });
}
/** White paint in the dark theme, black in the light one. */
export function setStageTheme(next: 'dark' | 'light') {
  theme = next;
  wake();
}

/** The end of the show. With `release` the start page puts itself together while the paint goes. */
export function closeStage(release: boolean) {
  const el = canvas, go = release && !calm();
  if (!el) return void useStage.setState({ phase: 'off' });
  noKeys();
  frameOver(null);
  el.classList.add('gone');
  film?.back.classList.add('gone');
  film?.front.classList.add('gone');
  useStage.setState(s => ({ phase: 'off', assembled: s.assembled + (go ? 1 : 0) }));
  setTimeout(() => {
    if (canvas !== el) return;
    endFilm();
    unmount();
  }, 620);
}

/** For tests: where everything is. */
export const stageInfo = () => ({ clock, t, phase: useStage.getState().phase, split: split.now, arms: arms.map(a => a.now), covers: covers.map(c => c.now), fills: fills.map(f => f.now), rows: rows.length, running: !!raf, sharp });
