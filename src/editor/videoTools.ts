// Video for an AI. A model cannot watch a video, but it can read pictures: read_video turns a video file into
// labelled stills. By default they come as contact sheets (a grid of small frames, each with its number and time), so
// a whole clip fits in one or two pictures; the AI then asks again for a part of the clip, or for single larger stills.
// The browser engine does the decoding (a <video> element that is never shown), so nothing is downloaded or bundled:
// what plays in VS Code can be read (H.264 MP4, WebM), and anything else gets a message saying to convert it.
import { hosted, inApp, request } from './host';

export type VideoParams = {
  /** VS Code and the app: a one-time ticket from the bridge for reading the file in pieces (the page cannot open files). */
  token?: string;
  size?: number;
  name?: string;
  /** Browser build: a path the dev server reads. */
  file?: string;
  /** A URL the page can fetch directly (data:, blob:). */
  video?: string;
  start?: number;
  end?: number;
  count?: number;
  every?: number;
  times?: number[];
  layout?: 'sheet' | 'frames';
  columns?: number;
  max_size?: number;
};

const CHUNK = 4 * 1024 * 1024;
const MAX_SHEET_FRAMES = 60;
const MAX_STILLS = 20;
/** Longest side of a sheet: about the most a vision model reads without shrinking it. */
const SHEET_SIDE = 1568;
const GAP = 6;
const LABEL_H = 24;

const typeOf = (name: string) => (/\.(mp4|m4v|mov)$/i.test(name) ? 'video/mp4' : /\.(webm|mkv)$/i.test(name) ? 'video/webm' : /\.ogv$/i.test(name) ? 'video/ogg' : '');

async function videoBlob(p: VideoParams): Promise<Blob> {
  if (p.video) return (await fetch(p.video)).blob();
  if (p.token && hosted) {
    const size = Number(p.size) || 0;
    const parts: Blob[] = [];
    for (let at = 0; at < size; at += CHUNK) {
      const piece = await request<any>('mediaChunk', { token: p.token, offset: at, length: Math.min(CHUNK, size - at) });
      if (typeof piece !== 'string') throw new Error(piece?.error ?? 'the video file could not be read');
      // Base64 text crosses the webview boundary the same way in every VS Code version; the engine decodes it.
      parts.push(await (await fetch('data:application/octet-stream;base64,' + piece)).blob());
    }
    return new Blob(parts, { type: typeOf(p.name ?? '') });
  }
  if (p.file) {
    const r = await fetch(`/api/media?path=${encodeURIComponent(p.file)}`);
    if (!r.ok) throw new Error(`the video file could not be read: ${p.file}`);
    return new Blob([await r.blob()], { type: typeOf(p.file) });
  }
  throw new Error('no video given');
}

const unsupported = () =>
  `this video cannot be decoded here. ${inApp ? 'Superpencil' : 'VS Code'} reads H.264 MP4 and WebM (VP8/VP9); H.265/HEVC, ProRes, AVI and most MKV files are not supported. Convert it first, for example: ffmpeg -i in.mov -c:v libx264 -pix_fmt yuv420p -an out.mp4`;

function mediaError(v: HTMLVideoElement) {
  const code = v.error?.code;
  return new Error(code === 3 || code === 4 || !code ? unsupported() : `the video could not be loaded (${v.error?.message || 'error ' + code})`);
}

/** Resolves on the event, rejects on the element's error event or after `ms`. Timers, not animation frames: the tab may be hidden. */
function once(v: HTMLVideoElement, event: string, ms: number, doing: string) {
  return new Promise<void>((resolve, reject) => {
    const off = () => {
      clearTimeout(timer);
      v.removeEventListener(event, ok);
      v.removeEventListener('error', bad);
    };
    const ok = () => {
      off();
      resolve();
    };
    const bad = () => {
      off();
      reject(mediaError(v));
    };
    const timer = setTimeout(() => {
      off();
      reject(new Error(`the video did not respond while ${doing}`));
    }, ms);
    v.addEventListener(event, ok);
    v.addEventListener('error', bad);
  });
}

async function seek(v: HTMLVideoElement, t: number) {
  const done = once(v, 'seeked', 20_000, `seeking to ${clock(t)}`);
  v.currentTime = t;
  await done;
  // The frame for the new time can arrive a moment after the seek is reported.
  for (let i = 0; i < 100 && v.readyState < 2; i++) await new Promise(r => setTimeout(r, 20));
  if (v.readyState < 2) throw new Error(`no picture at ${clock(t)}`);
}

/** 83.456 -> "1:23.46" */
export function clock(t: number) {
  const s = Math.max(0, t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = (s % 60).toFixed(2).padStart(5, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The moments to take, from times, or every, or count (in that order of preference). */
export function frameTimes(p: VideoParams, duration: number, most: number): { times: number[]; cut: boolean } {
  // Exactly the end of a video has no frame to show.
  const lastFrame = Math.max(0, duration - 0.05);
  const start = clamp(Number(p.start) || 0, 0, lastFrame);
  const end = clamp(p.end === undefined || !isFinite(Number(p.end)) ? duration : Number(p.end), start, duration);
  const last = Math.max(start, Math.min(end, lastFrame));
  if (Array.isArray(p.times) && p.times.length) {
    const all = p.times.map(Number).filter(isFinite).map(t => clamp(t, 0, lastFrame));
    return { times: all.slice(0, most), cut: all.length > most };
  }
  if (Number(p.every) > 0) {
    const step = Number(p.every);
    const n = Math.floor((last - start) / step + 1e-6) + 1;
    return { times: Array.from({ length: Math.min(n, most) }, (_, i) => start + i * step), cut: n > most };
  }
  const n = clamp(Math.round(Number(p.count) || 12), 1, most);
  if (n === 1 || last - start < 1e-3) return { times: [n === 1 ? (start + last) / 2 : start], cut: false };
  return { times: Array.from({ length: n }, (_, i) => start + (i * (last - start)) / (n - 1)), cut: (Number(p.count) || 0) > most };
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(x, y, w, LABEL_H);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 15px ui-monospace, Consolas, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 6, y + LABEL_H / 2 + 1, w - 12);
}

const newCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#151515';
  ctx.fillRect(0, 0, c.width, c.height);
  return { c, ctx };
};

export async function readVideo(p: VideoParams): Promise<{ text: string; images: string[]; duration: number; width: number; height: number; times: number[] }> {
  const blob = await videoBlob(p);
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  try {
    const ready = once(v, 'loadedmetadata', 30_000, 'opening');
    v.src = url;
    await ready;
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) throw new Error(unsupported());
    let duration = v.duration;
    if (!isFinite(duration) || duration <= 0) {
      // Recordings made by a browser carry no length: jumping far past the end makes the engine work it out.
      const done = once(v, 'seeked', 30_000, 'measuring its length');
      v.currentTime = 1e7;
      await done;
      duration = isFinite(v.duration) && v.duration > 0 ? v.duration : v.currentTime;
    }
    if (!(duration > 0)) throw new Error('the video has no length');

    const stills = p.layout === 'frames';
    const { times, cut } = frameTimes(p, duration, stills ? MAX_STILLS : MAX_SHEET_FRAMES);
    const images: string[] = [];
    let how: string;

    if (stills) {
      const side = clamp(Math.round(Number(p.max_size) || 1024), 64, 2048);
      const k = Math.min(1, side / Math.max(vw, vh));
      const w = Math.round(vw * k), h = Math.round(vh * k);
      for (let i = 0; i < times.length; i++) {
        await seek(v, times[i]);
        const { c, ctx } = newCanvas(w, h + LABEL_H);
        label(ctx, `#${i + 1}  ${clock(times[i])}`, 0, 0, w);
        ctx.drawImage(v, 0, LABEL_H, w, h);
        images.push(c.toDataURL('image/jpeg', 0.9));
      }
      how = `${times.length} still${times.length > 1 ? 's' : ''} at ${w}×${h}, one picture each, in order`;
    } else {
      const n = times.length;
      const wide = vw >= vh;
      const cols = clamp(Math.round(Number(p.columns)) || (wide ? (n <= 2 ? n : n <= 6 ? 3 : 4) : n <= 4 ? n : n <= 10 ? 5 : 6), 1, Math.min(8, n));
      const cw = Math.min(vw, Math.floor((SHEET_SIDE - GAP * (cols + 1)) / cols));
      const ch = Math.max(1, Math.round((cw * vh) / vw));
      const rowH = LABEL_H + ch + GAP;
      const rowsPerSheet = Math.max(1, Math.floor((SHEET_SIDE - GAP) / rowH));
      const perSheet = rowsPerSheet * cols;
      for (let at = 0; at < n; at += perSheet) {
        const here = Math.min(perSheet, n - at);
        const rows = Math.ceil(here / cols);
        const { c, ctx } = newCanvas(GAP + cols * (cw + GAP), GAP + rows * rowH);
        for (let j = 0; j < here; j++) {
          const i = at + j;
          await seek(v, times[i]);
          const x = GAP + (j % cols) * (cw + GAP), y = GAP + Math.floor(j / cols) * rowH;
          label(ctx, `#${i + 1}  ${clock(times[i])}`, x, y, cw);
          ctx.drawImage(v, x, y + LABEL_H, cw, ch);
        }
        images.push(c.toDataURL('image/jpeg', 0.86));
      }
      how = `${n} frame${n > 1 ? 's' : ''} on ${images.length} sheet${images.length > 1 ? 's' : ''} (${cols} across, read left to right then down; each frame has its number and time above it)`;
    }

    const name = p.name ?? (p.file ? p.file.split(/[\\/]/).pop() : 'video');
    const mb = blob.size / 1048576;
    const spread = times.length > 1 ? `, ${clock(times[0])} to ${clock(times[times.length - 1])}` : ` at ${clock(times[0])}`;
    const text = [
      `${name}: ${vw}×${vh}, ${clock(duration)} long, ${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB. Sound is not read.`,
      `${how}${spread}.${cut ? ` Only the first ${times.length} of the frames asked for fit in one call: ask for the rest with start.` : ''}`,
      `Times (seconds): ${times.map(t => +t.toFixed(2)).join(', ')}`,
      stills
        ? 'For other moments call read_video again with other times.'
        : 'To look closer: call read_video again with start and end around the part you need (the frames are then spread over just that part), or with times: [...] and layout: "frames" for larger stills of single moments.',
    ].join('\n');
    return { text, images, duration, width: vw, height: vh, times };
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}
