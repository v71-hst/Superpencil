// The few quiet sounds of the introduction, made on the spot (no files). Nothing is heard before the user's first click or
// key, and the button in the corner turns them off for good (setting `sound`).
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let on = true;

export function setSound(v: boolean) {
  on = v;
  if (out && ctx) out.gain.setTargetAtTime(v ? 0.16 : 0, ctx.currentTime, 0.02);
}

/** Called on the first click or key: browsers allow sound only from then on. */
export function armSound() {
  if (ctx || !on || typeof AudioContext !== 'function') return;
  try {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.16;
    out.connect(ctx.destination);
  } catch {
    ctx = out = null;
  }
}
/** Lets go of the sound card once the introduction is over. */
export function endSound() {
  const c = ctx;
  ctx = out = null;
  if (c) setTimeout(() => void c.close().catch(() => undefined), 1500);
}

function note(hz: number, at: number, long: number, loud: number, kind: OscillatorType = 'sine', to = hz) {
  const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + at;
  o.type = kind;
  o.frequency.setValueAtTime(hz, t);
  if (to !== hz) o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(loud, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  o.connect(g).connect(out!);
  o.start(t);
  o.stop(t + long + 0.02);
}
/** Air: noise through a filter that opens and closes. */
function air(long: number, from: number, to: number, loud: number) {
  const n = Math.floor(ctx!.sampleRate * long), b = ctx!.createBuffer(1, n, ctx!.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / n) * Math.PI);
  const s = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
  s.buffer = b;
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, ctx!.currentTime);
  f.frequency.exponentialRampToValueAtTime(to, ctx!.currentTime + long);
  g.gain.value = loud;
  s.connect(f).connect(g).connect(out!);
  s.start();
}

const SOUNDS = {
  /** Another step. */
  step: () => (air(0.32, 500, 1900, 0.35), note(660, 0.02, 0.09, 0.18)),
  /** A thing done. */
  tick: () => note(880, 0, 0.1, 0.35),
  /** The lure finds its place. */
  snap: () => (note(150, 0, 0.12, 0.9, 'sine', 70), note(659, 0.03, 0.22, 0.4, 'triangle'), note(988, 0.09, 0.32, 0.32, 'triangle')),
  /** A chat is connected. */
  land: () => (note(120, 0, 0.16, 0.8, 'sine', 60), note(523, 0.02, 0.3, 0.32, 'triangle'), note(784, 0.09, 0.42, 0.3, 'triangle')),
  /** The theme runs over the stage. */
  flood: () => air(0.65, 260, 2600, 0.7),
  /** The end. */
  release: () => (air(0.7, 900, 180, 0.7), note(90, 0.2, 0.5, 1, 'sine', 42), [392, 523, 659, 784].forEach((hz, i) => note(hz, 0.24 + i * 0.05, 0.75, 0.26, 'triangle'))),
};
export function play(name: keyof typeof SOUNDS) {
  if (!on || !ctx || !out) return;
  try {
    SOUNDS[name]();
  } catch {
    /* without it, then */
  }
}
