// Makes the sounds of the app's opening. No samples: thick paint is worked out from how bubbles ring in a liquid, the
// notes from how struck wood and glass ring, and all of it stands in one room and one key (D major), so sounds that fall
// on each other fit.
//   node src/app/sounds/make.mjs [folder] [name ...]      needs ffmpeg on the PATH
// Without a folder it writes the ones the app is built with (beside this file). With `~/.pen-editor/sounds` as the folder
// an installed app plays them from the next time its window is chosen: nothing has to be built or installed
// (docs/APP.md, "Sounds"). It also writes film.mp3 into any other folder than its own: the film as it will sound.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 48000, TAU = Math.PI * 2;
const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- tools ----------

/** The same sounds every time. */
let seed = 1;
const rnd = (a = 0, b = 1) => ((seed = (seed * 48271) % 2147483647), a + ((seed - 1) / 2147483646) * (b - a));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => ((x = clamp((x - a) / (b - a))), x * x * (3 - 2 * x));
const mix = (a, b, x) => a + (b - a) * x;
const glide = (a, b, x) => a * (b / a) ** x;
/** Notes by name: D4 is 293.66 Hz. */
const hz = name => {
  const [, n, sharp, octave] = name.match(/^([A-G])(#?)(\d)$/);
  return 440 * 2 ** (({ C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[n] + (sharp ? 1 : 0)) / 12 + (Number(octave) - 4));
};

/** A sound being made: two channels, and what goes to the room. */
class Take {
  constructor(seconds) {
    this.n = Math.round(seconds * RATE);
    [this.l, this.r, this.wl, this.wr] = Array.from({ length: 4 }, () => new Float64Array(this.n));
  }
  /** `f(seconds since at)` for `long` seconds; `pan` -1 to 1, `room` how much of it the room hears. */
  add(at, long, f, { pan = 0, room = 0.2, gain = 1 } = {}) {
    const a = Math.round(at * RATE), n = Math.round(long * RATE), moving = typeof pan === 'function';
    for (let i = Math.max(0, -a); i < n && a + i < this.n; i++) {
      const t = i / RATE, v = f(t) * gain, p = ((moving ? pan(t) : pan) + 1) * Math.PI / 4;
      const l = v * Math.cos(p) * Math.SQRT2, r = v * Math.sin(p) * Math.SQRT2;
      this.l[a + i] += l, this.r[a + i] += r, this.wl[a + i] += l * room, this.wr[a + i] += r * room;
    }
    return this;
  }
}

/** A filter whose frequency may move (state variable, stays stable when it does). */
function filter(kind) {
  let a = 0, b = 0;
  return (x, freq, q = 0.7) => {
    const g = Math.tan(Math.PI * Math.min(freq, 20000) / RATE), k = 1 / q, v1 = (a + g * (x - b)) / (1 + g * (g + k)), v2 = b + g * v1;
    a = 2 * v1 - a, b = 2 * v2 - b;
    return kind === 'low' ? v2 : kind === 'band' ? v1 * k : x - k * v1 - v2;
  };
}
/** Noise that is darker than white. */
function brown() {
  let v = 0;
  return () => (v = v * 0.985 + rnd(-1, 1) * 0.17);
}

// ---------- what things are made of ----------

/**
 * A bubble in a liquid: it rings at 3 / radius Hz, dies away as fast as its size says, and rises in pitch as it comes to
 * the surface (Minnaert; van den Doel 2005). `thick` makes it last longer than in water.
 */
function bubble(take, at, freq, { gain = 0.5, rise = 0.12, thick = 1, pan = 0, room = 0.25 } = {}) {
  const damp = (0.043 * freq + 0.0014 * freq ** 1.5) / thick, up = rise * damp, long = Math.min(0.9, 7 / damp);
  let phase = 0;
  take.add(at, long, t => {
    phase += (TAU * freq * (1 + up * t)) / RATE;
    return (Math.sin(phase) + 0.12 * Math.sin(phase * 2)) * Math.exp(-damp * t) * smooth(0, 0.0025, t);
  }, { gain, pan, room });
}
/** Many bubbles: `every(x)` a second and of what `pitch(x)`, for x from 0 to 1 over the time. */
function bubbles(take, at, long, { every, pitch, gain = () => 0.3, wide = 0.6, spread = 0.35, thick = 1.6, rise = 0.12, room = 0.25, from = null }) {
  for (let t = 0; t < long; ) {
    const x = t / long;
    bubble(take, at + t, pitch(x) * 2 ** rnd(-spread, spread), { gain: gain(x) * rnd(0.45, 1), rise: rise * rnd(0.6, 1.5), thick, pan: from ? clamp(from(x) + rnd(-0.25, 0.25), -1, 1) : rnd(-wide, wide), room });
    t += -Math.log(1 - rnd(0, 0.98)) / Math.max(0.5, every(x));
  }
}
/** The body of liquid running: dark noise through the hollow it runs into. Fuller, the hollow sounds higher. */
function stream(take, at, long, { loud, hollow, q = 2.2, dark = 900, pan = 0, room = 0.2, gain = 1 }) {
  for (const side of [-1, 1]) {
    const n = brown(), one = filter('band'), two = filter('band'), low = filter('low'), wob = [rnd(0, 9), rnd(0, 9)];
    take.add(at, long, t => {
      const x = t / long, s = n() * (1 + 0.35 * Math.sin(t * 31 + wob[0]) * Math.sin(t * 13.7 + wob[1])), f = hollow(x);
      return (one(s, f, q) * 1.6 + two(s, f * 2.63, q * 1.3) * 0.7 + low(s, dark, 0.6) * 0.35) * loud(x);
    }, { pan: typeof pan === 'function' ? t => clamp(pan(t) + side * 0.45, -1, 1) : clamp(pan + side * 0.55, -1, 1), room, gain });
  }
}
/** The wet detail on top: tiny bubbles and droplets, short and high. It is what small loudspeakers have of a liquid. */
const fizz = (take, at, long, every, gain, { from = 1700, to = 3400, pan = null, room = 0.2 } = {}) =>
  bubbles(take, at, long, { every: typeof every === 'function' ? every : () => every, pitch: x => glide(from, to, x), gain: typeof gain === 'function' ? gain : () => gain, spread: 0.6, wide: 0.9, thick: 2.6, rise: 0.1, room, from: pan });
/** Weight: a deep tone that falls. */
function thump(take, at, { from = 120, to = 46, fall = 0.045, long = 0.4, gain = 1, room = 0.06 } = {}) {
  let phase = 0;
  take.add(at, long, t => {
    phase += (TAU * (to + (from - to) * Math.exp(-t / fall))) / RATE;
    return Math.tanh(1.5 * Math.sin(phase)) * Math.exp((-t * 5.2) / long) * smooth(0, 0.002, t) * (1 - smooth(long * 0.8, long, t));
  }, { gain, room });
}
/** Something wet that hits: a burst of noise that closes quickly. */
function slap(take, at, { from = 3800, to = 420, long = 0.16, gain = 0.6, pan = 0, room = 0.35 } = {}) {
  for (const side of [-1, 1]) {
    const f = filter('low'), h = filter('high');
    take.add(at + (side > 0 ? 0.0011 : 0), long, t => h(f(rnd(-1, 1), glide(from, to, clamp(t / long)), 1.1), 160, 0.7) * Math.exp((-t * 6) / long) * smooth(0, 0.0012, t), { gain, pan: clamp(pan + side * 0.6, -1, 1), room });
  }
}
/** A struck bar of wood with a tube under it, a felt mallet. `bright` 0 to 1. */
function wood(take, at, note, { gain = 0.4, pan = 0, room = 0.35, bright = 0.4, long = 1 } = {}) {
  const f = typeof note === 'string' ? hz(note) : note, ring = 0.62 * long * (440 / f) ** 0.45, knock = filter('band');
  const parts = [[1, 1, 1], [1.003, 0.35, 0.9], [3.93, 0.24 * bright + 0.05, 0.22], [9.6, 0.16 * bright, 0.08]];
  take.add(at, Math.min(3, ring * 6.5), t => {
    let v = 0;
    for (const [k, a, d] of parts) if (f * k < 15000) v += a * Math.sin(TAU * f * k * t) * Math.exp(-t / (ring * d));
    return v * smooth(0, 0.0018, t) + (t < 0.03 ? knock(rnd(-1, 1), Math.min(5200, f * 3.2), 1.2) * Math.exp(-t / 0.005) * (0.25 + 0.5 * bright) : 0);
  }, { gain, pan, room });
}
/** Glass: thin, high, long. */
function glass(take, at, note, { gain = 0.12, pan = 0, room = 0.7, long = 1 } = {}) {
  const f = typeof note === 'string' ? hz(note) : note, a = rnd(0, TAU);
  take.add(at, 2.6 * long, t => {
    const swim = 1 + 0.12 * Math.sin(TAU * 4.6 * t + a);
    return (Math.sin(TAU * f * t) * Math.exp(-t / (0.62 * long)) * swim + 0.32 * Math.sin(TAU * f * 2.756 * t) * Math.exp(-t / (0.2 * long)) + 0.1 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t / (0.05 * long))) * smooth(0, 0.003, t);
  }, { gain, pan, room });
}
/** A soft chord that swells and goes: what is left in the room. */
function warmth(take, at, notes, { gain = 0.08, up = 0.18, long = 1.8, room = 0.6 } = {}) {
  notes.forEach((note, i) => {
    const f = hz(note);
    for (const side of [-1, 1]) {
      const d = 1 + side * 0.0016, a = rnd(0, TAU);
      take.add(at, long, t => (Math.sin(TAU * f * d * t + a) + 0.22 * Math.sin(TAU * f * d * 2 * t + a) + 0.07 * Math.sin(TAU * f * d * 3 * t)) * smooth(0, up, t) * Math.exp(-Math.max(0, t - up) * 2.4 / (long - up)) * (1 - smooth(long * 0.75, long, t)), { gain: gain / (1 + i * 0.12), pan: side * 0.6, room });
    }
  });
}
/** Air that moves past. */
function rush(take, at, long, { from, to, q = 0.9, gain = 0.3, peak = 0.6, pan = 0, room = 0.35 }) {
  const f = filter('band'), g = filter('low'), h = filter('high');
  take.add(at, long, t => {
    const x = t / long, freq = glide(from, to, x);
    return h(g(f(rnd(-1, 1), freq, q), freq * 2.2, 0.6), 130, 0.7) * smooth(0, peak, x) ** 1.4 * (1 - smooth(peak, 1, x)) * 2.4;
  }, { gain, pan, room });
}

// ---------- the room ----------

/** Complex numbers in place, length a power of two. */
function fft(re, im, back) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) ([re[i], re[j]] = [re[j], re[i]]), ([im[i], im[j]] = [im[j], im[i]]);
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = ((back ? 1 : -1) * TAU) / len, half = len >> 1;
    const cos = Float64Array.from({ length: half }, (_, k) => Math.cos(a * k)), sin = Float64Array.from({ length: half }, (_, k) => Math.sin(a * k));
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < half; k++) {
        const p = i + k, q = p + half, x = re[q] * cos[k] - im[q] * sin[k], y = re[q] * sin[k] + im[q] * cos[k];
        (re[q] = re[p] - x), (im[q] = im[p] - y), (re[p] += x), (im[p] += y);
      }
  }
  if (back) for (let i = 0; i < n; i++) (re[i] /= n), (im[i] /= n);
}
/** A warm, middling room: a few early echoes, then a tail whose high end goes first. */
const ROOM = (() => {
  const keep = seed;
  seed = 77;
  const n = Math.round(1.7 * RATE), sides = [0, 1].map(side => {
    const out = new Float64Array(n), low = filter('low'), high = filter('high');
    for (let i = 0; i < n; i++) {
      const t = i / RATE, wait = 0.014;
      const v = t < wait ? 0 : rnd(-1, 1) * Math.exp(-(t - wait) / 0.3) * smooth(wait, wait + 0.03, t);
      out[i] = high(low(v, glide(9000, 1300, clamp(t / 1.1)), 0.6), 190, 0.7) * 0.05;
    }
    for (const [at, a] of [[0.0091, 0.5], [0.0147, 0.38], [0.0213, 0.3], [0.0291, 0.22], [0.0379, 0.16]]) out[Math.round((at + side * 0.0017) * RATE)] += a * (side ? 0.92 : 1);
    return out;
  });
  seed = keep;
  return sides;
})();
function through(x, answer) {
  let n = 1;
  while (n < x.length + answer.length) n <<= 1;
  const [a, b, c, d] = Array.from({ length: 4 }, () => new Float64Array(n));
  a.set(x), c.set(answer);
  fft(a, b), fft(c, d);
  for (let i = 0; i < n; i++) ([a[i], b[i]] = [a[i] * c[i] - b[i] * d[i], a[i] * d[i] + b[i] * c[i]]);
  fft(a, b, true);
  return a;
}

/** The room, no rumble, soft peaks, the loudness it is to have, and an end without a click. */
function finish(take, loud) {
  const sides = [[take.l, take.wl, ROOM[0]], [take.r, take.wr, ROOM[1]]].map(([dry, wet, room]) => {
    const w = through(wet, room), h = filter('high'), h2 = filter('high');
    return dry.map((v, i) => h2(h(v + w[i] * 0.55, 30, 0.7), 24, 0.7));
  });
  const k = 10 ** ((loud - loudest(sides)) / 20), fade = 0.12 * RATE, n = take.n;
  return sides.map(s => s.map((v, i) => 0.92 * Math.tanh((v * k) / 0.92) * smooth(0, 1, (n - i) / fade)));
}
/** The loudest 0.2 seconds as the ear weighs them (ITU-R BS.1770), in LUFS. */
export function loudest(sides) {
  const weighed = sides.map(s => {
    const h = filter('high'), shelf = filter('high');
    return s.map(v => ((v = h(v, 38, 0.5)), v + 0.585 * shelf(v, 1680, 0.7)));
  });
  const win = Math.round(0.2 * RATE), hop = win >> 2;
  let most = 1e-9;
  for (let a = 0; a < sides[0].length; a += hop) {
    let sum = 0;
    for (const s of weighed) for (let i = a; i < Math.min(a + win, s.length); i++) sum += s[i] * s[i];
    most = Math.max(most, sum / win);
  }
  return -0.691 + 10 * Math.log10(most);
}

// ---------- the sounds ----------

/** Name: how long, how loud (LUFS of its loudest moment), and what is in it. The moments are those of FILM in motion.ts. */
export const SOUNDS = {
  // The film. Paint runs down the window, thicker and thicker, and a drop of it falls (lands at 1.33 from here).
  pour: [2, -21, s => {
    stream(s, 0, 1.4, { loud: x => smooth(0, 0.35, x) * (1 - smooth(0.82, 1, x)), hollow: x => glide(150, 420, x), gain: 0.55 });
    bubbles(s, 0.12, 1.1, { every: x => mix(9, 30, x), pitch: x => glide(150, 390, x), gain: x => mix(0.25, 0.6, x), thick: 2.4, rise: 0.16 });
    bubbles(s, 0.4, 0.9, { every: () => 24, pitch: () => 950, gain: x => 0.2 + 0.12 * x, spread: 0.7, wide: 0.9, thick: 1.8 });
    fizz(s, 0.15, 1.15, x => mix(20, 75, x), x => mix(0.12, 0.34, x));
    rush(s, 0.93, 0.42, { from: 1500, to: 340, gain: 0.16, peak: 0.85 });
  }],
  // It lands: weight, wet, and what flies off it.
  splat: [1.7, -15, s => {
    thump(s, 0, { from: 170, to: 43, fall: 0.05, long: 0.55, gain: 1.05 });
    slap(s, 0, { from: 9500, to: 340, long: 0.22, gain: 0.95 });
    slap(s, 0.035, { from: 2400, to: 260, long: 0.26, gain: 0.4, room: 0.5 });
    bubble(s, 0.012, 175, { gain: 0.75, thick: 2.6, rise: 0.28 });
    bubble(s, 0.06, 255, { gain: 0.5, thick: 2.2, rise: 0.22, pan: -0.3 });
    bubbles(s, 0.05, 0.42, { every: x => mix(70, 14, x), pitch: x => glide(520, 1500, x), gain: x => mix(0.32, 0.1, x), spread: 0.6, wide: 1, thick: 1.5, rise: 0.2, room: 0.5 });
    fizz(s, 0.02, 0.5, x => mix(150, 25, x), x => mix(0.5, 0.12, x), { from: 1900, to: 4200, room: 0.4 });
  }],
  // It is pulled together: everything runs inwards and upwards, and closes with a small "thup".
  gather: [1.3, -20, s => {
    rush(s, 0, 0.62, { from: 260, to: 2100, q: 1.3, gain: 0.4, peak: 0.86 });
    fizz(s, 0.1, 0.5, x => mix(20, 120, x), x => mix(0.1, 0.3, x));
    bubbles(s, 0.02, 0.58, { every: x => mix(12, 62, x * x), pitch: x => glide(170, 880, x), gain: x => mix(0.16, 0.42, x), spread: 0.16, from: x => (rnd() < 0.5 ? -1 : 1) * (1 - x) * 0.95, thick: 1.8 });
    thump(s, 0.6, { from: 210, to: 88, fall: 0.02, long: 0.16, gain: 0.5, room: 0.2 });
    bubble(s, 0.6, 440, { gain: 0.5, rise: 0.5, thick: 1.5, room: 0.4 });
  }],
  // Eleven letters, eleven bars of wood, from the left to the right.
  name: [3.2, -17, s => {
    ['D4', 'F#4', 'A4', 'B4', 'D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'F#6'].forEach((n, i) => {
      const at = 0.05 + i * 0.045, pan = mix(-0.75, 0.75, i / 10);
      wood(s, at, n, { gain: mix(0.3, 0.42, i / 10) * (i === 10 ? 1.2 : 1), pan, bright: mix(0.25, 0.6, i / 10), room: 0.45, long: 1.25 });
      if (i > 5) glass(s, at + 0.012, hz(n) * 2, { gain: 0.035, pan: -pan });
    });
    wood(s, 0.05, 'D3', { gain: 0.4, bright: 0.15, long: 1.5 });
    warmth(s, 0.3, ['D3', 'A3', 'D4', 'F#4', 'E5'], { gain: 0.075, up: 0.35, long: 2.8 });
  }],
  // A drop comes loose and falls.
  drip: [0.9, -23, s => {
    bubble(s, 0, 330, { gain: 0.25, rise: 0.7, thick: 2 });
    rush(s, 0.06, 0.34, { from: 1900, to: 700, q: 3, gain: 0.1, peak: 0.8 });
    bubble(s, 0.385, 620, { gain: 0.6, rise: 0.42, thick: 2.2, room: 0.5 });
    bubble(s, 0.392, 1480, { gain: 0.3, rise: 0.4, thick: 3, room: 0.6 });
  }],
  // It is the button: round, and pleased with itself.
  pop: [2, -18, s => {
    thump(s, 0, { from: 260, to: 98, fall: 0.018, long: 0.2, gain: 0.55, room: 0.15 });
    bubble(s, 0.004, 392, { gain: 0.6, rise: 0.6, thick: 1.9, room: 0.35 });
    wood(s, 0.03, 'A5', { gain: 0.3, pan: -0.2, bright: 0.5, long: 1.2 });
    wood(s, 0.115, 'D6', { gain: 0.34, pan: 0.2, bright: 0.55, long: 1.4 });
    glass(s, 0.12, 'D7', { gain: 0.05, pan: 0.4 });
  }],
  // Start: a deep click, the bucket goes up, paint comes in.
  start: [2.6, -16, s => {
    thump(s, 0, { from: 230, to: 55, fall: 0.03, long: 0.38, gain: 1 });
    wood(s, 0, 'D4', { gain: 0.42, bright: 0.7 });
    wood(s, 0.07, 'A4', { gain: 0.3, bright: 0.5, pan: 0.25 });
    rush(s, 0.05, 0.95, { from: 210, to: 2700, q: 0.8, gain: 0.75, peak: 0.62, pan: t => mix(-0.3, 0.5, t) });
    fizz(s, 0.1, 0.8, 60, x => mix(0.34, 0.16, x));
    bubbles(s, 0.1, 0.85, { every: x => mix(40, 14, x), pitch: x => glide(190, 760, x), gain: x => mix(0.36, 0.14, x), thick: 2, from: x => mix(-0.4, 0.6, x) });
    warmth(s, 0.15, ['D3', 'A3', 'E4', 'A4'], { gain: 0.085, up: 0.45, long: 2.3 });
  }],

  // The steps. Any button, going down: felt more than heard.
  tap: [0.16, -31, s => {
    thump(s, 0, { from: 330, to: 170, fall: 0.008, long: 0.05, gain: 0.7, room: 0.1 });
    slap(s, 0, { from: 6500, to: 1200, long: 0.018, gain: 0.3, room: 0.1 });
    wood(s, 0, 660, { gain: 0.16, bright: 0.9, long: 0.12, room: 0.1 });
  }],
  // The next step (played a little higher each time).
  step: [1.5, -22, s => {
    rush(s, 0, 0.34, { from: 420, to: 1700, q: 1.1, gain: 0.2, peak: 0.45, pan: t => mix(-0.5, 0.5, t / 0.34) });
    bubble(s, 0.02, 294, { gain: 0.32, rise: 0.4, thick: 1.8 });
    wood(s, 0.045, 'D5', { gain: 0.36, bright: 0.4, room: 0.45 });
    wood(s, 0.12, 'A5', { gain: 0.24, bright: 0.4, pan: 0.3, room: 0.5 });
  }],
  // Paint runs over the room (light) ...
  flood: [2, -18, s => {
    stream(s, 0, 0.72, { loud: x => smooth(0, 0.4, x) * (1 - smooth(0.7, 1, x)), hollow: x => glide(190, 760, x), dark: 1500, gain: 0.8, pan: t => mix(0.8, -0.6, t / 0.72) });
    rush(s, 0, 0.7, { from: 330, to: 3600, gain: 0.55, peak: 0.7, pan: t => mix(0.7, -0.6, t / 0.7) });
    bubbles(s, 0.03, 0.62, { every: () => 44, pitch: x => glide(230, 980, x), gain: () => 0.28, thick: 1.8, from: x => mix(0.8, -0.8, x) });
    fizz(s, 0.05, 0.62, x => mix(40, 110, x), 0.32, { pan: x => mix(0.8, -0.8, x) });
    thump(s, 0.5, { from: 130, to: 58, long: 0.34, gain: 0.5 });
    ['A4', 'D5', 'F#5', 'A5'].forEach((n, i) => wood(s, 0.42 + i * 0.05, n, { gain: 0.2 + i * 0.02, pan: mix(0.4, -0.4, i / 3), room: 0.55, bright: 0.45 }));
  }],
  // ... and out of it again (dark).
  drain: [2, -18, s => {
    stream(s, 0, 0.74, { loud: x => smooth(0, 0.18, x) * (1 - smooth(0.6, 1, x)), hollow: x => glide(700, 150, x), dark: 1100, gain: 0.85, pan: t => mix(-0.6, 0.8, t / 0.74) });
    rush(s, 0, 0.66, { from: 2300, to: 260, gain: 0.48, peak: 0.3, pan: t => mix(-0.6, 0.7, t / 0.66) });
    bubbles(s, 0.03, 0.68, { every: x => mix(46, 12, x), pitch: x => glide(760, 150, x), gain: () => 0.32, thick: 2.2, from: x => mix(-0.7, 0.8, x) });
    fizz(s, 0.02, 0.6, x => mix(110, 25, x), 0.3, { from: 3300, to: 1500, pan: x => mix(-0.7, 0.8, x) });
    thump(s, 0.52, { from: 105, to: 41, long: 0.5, gain: 0.7 });
    ['A4', 'F#4', 'D4', 'A3'].forEach((n, i) => wood(s, 0.4 + i * 0.055, n, { gain: 0.22, pan: mix(-0.3, 0.4, i / 3), room: 0.55, bright: 0.2 }));
  }],
  // Paint sets out for a chat.
  reach: [1.1, -24, s => {
    stream(s, 0, 0.6, { loud: x => smooth(0, 0.3, x) * (1 - smooth(0.7, 1, x)), hollow: x => glide(180, 480, x), gain: 0.6, pan: t => mix(-0.6, 0.4, t / 0.6) });
    bubbles(s, 0.02, 0.55, { every: x => mix(12, 34, x), pitch: x => glide(180, 560, x), gain: () => 0.36, thick: 2.2, spread: 0.2, from: x => mix(-0.7, 0.4, x) });
    fizz(s, 0.03, 0.55, 65, 0.28, { pan: x => mix(-0.7, 0.4, x) });
  }],
  // It is there: the chat is connected.
  land: [2.2, -17, s => {
    thump(s, 0, { from: 190, to: 62, fall: 0.03, long: 0.3, gain: 0.75 });
    slap(s, 0, { from: 6000, to: 420, long: 0.13, gain: 0.5 });
    bubble(s, 0.01, 262, { gain: 0.45, rise: 0.4, thick: 2 });
    wood(s, 0.02, 'A4', { gain: 0.36, bright: 0.5, pan: -0.2 });
    wood(s, 0.125, 'D5', { gain: 0.4, bright: 0.55, pan: 0.05 });
    wood(s, 0.23, 'F#5', { gain: 0.36, bright: 0.55, pan: 0.3, long: 1.3 });
    glass(s, 0.24, 'F#6', { gain: 0.045, pan: -0.4 });
  }],
  // A little more paint in a key (played higher, the fuller it is).
  fill: [0.4, -24, s => {
    bubble(s, 0, 236, { gain: 0.7, rise: 0.34, thick: 1.7, room: 0.18 });
    bubble(s, 0.028, 520, { gain: 0.32, rise: 0.3, thick: 1.6, pan: 0.25 });
    fizz(s, 0, 0.07, 90, 0.4);
    slap(s, 0, { from: 5000, to: 700, long: 0.035, gain: 0.3 });
  }],
  // The key is full.
  full: [2, -17, s => {
    bubble(s, 0, 520, { gain: 0.5, rise: 0.7, thick: 1.7, room: 0.4 });
    thump(s, 0.02, { from: 240, to: 92, fall: 0.018, long: 0.18, gain: 0.5 });
    ['D5', 'A5', 'D6'].forEach((n, i) => wood(s, 0.03 + i * 0.075, n, { gain: 0.32 + i * 0.03, bright: 0.55, pan: mix(-0.35, 0.35, i / 2), long: 1.2, room: 0.45 }));
    glass(s, 0.19, 'A6', { gain: 0.06, pan: 0.3 }), glass(s, 0.25, 'D7', { gain: 0.045, pan: -0.4 });
  }],
  // The end: everything lets go, and the start page puts itself together.
  release: [4, -15, s => {
    thump(s, 0, { from: 150, to: 36, fall: 0.07, long: 0.9, gain: 1 });
    rush(s, 0, 0.85, { from: 2400, to: 260, gain: 0.7, peak: 0.16 });
    fizz(s, 0.02, 0.7, x => mix(120, 15, x), x => mix(0.4, 0.1, x), { to: 4500 });
    bubbles(s, 0.02, 0.7, { every: x => mix(60, 10, x), pitch: x => glide(300, 1300, x), gain: x => mix(0.3, 0.08, x), spread: 0.4, wide: 1, thick: 1.7, room: 0.5 });
    ['D3', 'A3', 'D4', 'F#4', 'A4', 'C#5', 'E5', 'A5', 'D6'].forEach((n, i) => wood(s, 0.06 + i * 0.058, n, { gain: 0.34, bright: mix(0.2, 0.6, i / 8), pan: mix(-0.7, 0.7, (i * 5 % 9) / 8), room: 0.55, long: 1.5 }));
    ['F#6', 'A6', 'D7'].forEach((n, i) => glass(s, 0.6 + i * 0.09, n, { gain: 0.05, pan: [-0.6, 0.6, 0][i], long: 1.3 }));
    warmth(s, 0.12, ['D3', 'A3', 'F#4', 'C#5', 'E5'], { gain: 0.1, up: 0.5, long: 3.7 });
  }],
};
/** When each is heard in the film. The same as CUES in stage.ts; Start is pressed at 6.2 here. */
const FILM = [[0.05, 'pour'], [1.38, 'splat'], [1.8, 'gather'], [2.35, 'name'], [3.1, 'drip'], [3.5, 'pop'], [6.2, 'start']];

export function render(name) {
  const [long, loud, make] = SOUNDS[name], s = new Take(long);
  seed = 1 + [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
  make(s);
  return finish(s, loud);
}
function wav(sides) {
  const n = sides[0].length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0), b.writeUInt32LE(36 + n * 4, 4), b.write('WAVEfmt ', 8), b.writeUInt32LE(16, 16), b.writeUInt16LE(1, 20), b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24), b.writeUInt32LE(RATE * 4, 28), b.writeUInt16LE(4, 32), b.writeUInt16LE(16, 34), b.write('data', 36), b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (const c of [0, 1]) b.writeInt16LE(Math.round(clamp(sides[c][i] + (rnd() - rnd()) / 65536, -1, 1) * 32767), 44 + i * 4 + c * 2);
  return b;
}
/** Written beside and moved into place: the app may look at the folder at any moment. */
function mp3(sides, file) {
  const part = file + '.part';
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', part], { input: wav(sides) });
  fs.renameSync(part, file);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [to, ...only] = process.argv.slice(2), dir = to ? path.resolve(to.replace(/^~/, os.homedir())) : here;
  fs.mkdirSync(dir, { recursive: true });
  const made = {};
  for (const name of only.length ? only : Object.keys(SOUNDS)) {
    made[name] = render(name);
    mp3(made[name], path.join(dir, name + '.mp3'));
    const peak = made[name].reduce((m, s) => s.reduce((a, v) => Math.max(a, Math.abs(v)), m), 0);
    console.log(`${name.padEnd(8)} ${SOUNDS[name][0].toFixed(1)} s   loudest ${loudest(made[name]).toFixed(1)} LUFS   peak ${(20 * Math.log10(peak)).toFixed(1)} dB`);
  }
  if (dir !== here && path.basename(dir) !== 'sounds') {
    const film = [0, 1].map(() => new Float64Array(9.2 * RATE));
    for (const [at, name] of FILM) (made[name] ?? render(name)).forEach((s, c) => s.forEach((v, i) => { const k = Math.round(at * RATE) + i; if (k < film[c].length) film[c][k] += v; }));
    mp3(film.map(s => s.map(v => Math.tanh(v))), path.join(dir, 'film.mp3'));
  }
}
