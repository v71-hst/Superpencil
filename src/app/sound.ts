// The sounds of the opening: files, made by sounds/make.mjs. A file of the same name in `~/.pen-editor/sounds` (pour.mp3,
// also wav, flac, ogg or m4a) takes the place of the app's own, without building or installing anything: the folder is
// looked at whenever the sound is switched on and whenever the window comes to the front (docs/APP.md, "Sounds").
// The button in the corner of the introduction turns sound off for good (setting `sound`).
import { appApi } from './hostApi';

const OWN = {
  // the film
  pour: new URL('./sounds/pour.mp3', import.meta.url).href,
  splat: new URL('./sounds/splat.mp3', import.meta.url).href,
  gather: new URL('./sounds/gather.mp3', import.meta.url).href,
  name: new URL('./sounds/name.mp3', import.meta.url).href,
  drip: new URL('./sounds/drip.mp3', import.meta.url).href,
  pop: new URL('./sounds/pop.mp3', import.meta.url).href,
  start: new URL('./sounds/start.mp3', import.meta.url).href,
  // the introduction
  /** A button goes down. */
  tap: new URL('./sounds/tap.mp3', import.meta.url).href,
  /** Another step. */
  step: new URL('./sounds/step.mp3', import.meta.url).href,
  /** Paint runs over the room, or out of it. */
  flood: new URL('./sounds/flood.mp3', import.meta.url).href,
  drain: new URL('./sounds/drain.mp3', import.meta.url).href,
  /** Paint sets out for a chat, and is there: it is connected. */
  reach: new URL('./sounds/reach.mp3', import.meta.url).href,
  land: new URL('./sounds/land.mp3', import.meta.url).href,
  /** A little more paint in a key; the key is full. */
  fill: new URL('./sounds/fill.mp3', import.meta.url).href,
  full: new URL('./sounds/full.mp3', import.meta.url).href,
  /** The end. */
  release: new URL('./sounds/release.mp3', import.meta.url).href,
};
export type Sound = keyof typeof OWN;
const NAMES = Object.keys(OWN) as Sound[];

/** Later than this a sound no longer belongs to what is seen. */
const TOO_LATE = 0.3;

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let on = true;
let closing: ReturnType<typeof setTimeout> | undefined;
/** What is played for a name: the app's own, or the file from the folder, by its stamp. */
const own = new Map<Sound, Promise<AudioBuffer | null>>();
const swapped = new Map<Sound, { stamp: string; sound: Promise<AudioBuffer | null> }>();

export function setSound(v: boolean) {
  on = v;
  if (out && ctx) out.gain.setTargetAtTime(v ? 1 : 0, ctx.currentTime, 0.02);
  if (v) armSound();
}

/**
 * Gets everything ready. The app's window may play at once; where a click is needed first (a browser), this is called
 * again on the first one.
 */
export function armSound() {
  clearTimeout(closing);
  if (!on || typeof AudioContext !== 'function') return;
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return;
  }
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.connect(ctx.destination);
  } catch {
    ctx = out = null;
    return;
  }
  NAMES.forEach(sound);
  lookForOwn();
  window.addEventListener('focus', lookForOwn);
}
/** Lets go of the sound card once the introduction is over and its last sound has faded. */
export function endSound() {
  clearTimeout(closing);
  closing = setTimeout(() => {
    const c = ctx;
    ctx = out = null;
    window.removeEventListener('focus', lookForOwn);
    void c?.close().catch(() => undefined);
  }, 4500);
}

const decoded = async (data: Promise<ArrayBuffer>) => {
  try {
    return await ctx!.decodeAudioData(await data);
  } catch {
    return null; // without it, then
  }
};
function sound(name: Sound): Promise<AudioBuffer | null> {
  let s = own.get(name);
  if (!s) own.set(name, (s = decoded(fetch(OWN[name]).then(r => r.arrayBuffer()))));
  return s;
}

/** Asks Rust for the folder's sounds. It sends only the ones that are new or changed. */
let asked = 0;
function lookForOwn() {
  if (!appApi || !ctx) return;
  const id = `sounds-${++asked}`;
  const hear = (e: MessageEvent) => {
    if (e.data?.type !== 'response' || e.data.id !== id) return;
    window.removeEventListener('message', hear);
    const all = e.data.result;
    if (!all || typeof all !== 'object' || all.error) return;
    for (const name of NAMES) {
      const got = all[name];
      if (!got) swapped.delete(name);
      else if (typeof got.data === 'string' && ctx) swapped.set(name, { stamp: got.stamp, sound: decoded(Promise.resolve(Uint8Array.from(atob(got.data), c => c.charCodeAt(0)).buffer)) });
    }
  };
  window.addEventListener('message', hear);
  appApi.postMessage({ type: 'sounds', id, have: Object.fromEntries([...swapped].map(([name, s]) => [name, s.stamp])) });
}

/** `pitch`: 1 as it is, 2 an octave higher. */
export function play(name: Sound, pitch = 1) {
  if (!on || !ctx) return;
  const c = ctx, asked = performance.now();
  void (async () => {
    const running = c.state === 'running' || (await Promise.race([c.resume().then(() => true), new Promise<boolean>(no => setTimeout(no, TOO_LATE * 1000, false))]));
    // One from the folder that cannot be read is not worth silence.
    const buffer = (await swapped.get(name)?.sound) ?? (await sound(name));
    const late = (performance.now() - asked) / 1000;
    if (!running || !buffer || !on || !out || ctx !== c || late > TOO_LATE) return;
    const s = c.createBufferSource();
    s.buffer = buffer;
    s.playbackRate.value = pitch;
    s.connect(out);
    s.start(0, late > 0.03 ? late : 0); // the rest of it, in step with the picture
  })().catch(() => undefined);
}

/** For tests: which sounds come from the folder, by their stamps. */
export const swappedSounds = () => Object.fromEntries([...swapped].map(([name, s]) => [name, s.stamp]));
