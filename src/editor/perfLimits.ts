// What performance mode lowers (see perf.ts). Kept apart from perf.ts so render modules can read the limits without
// importing the modules that perf.ts resets.
import { useStore } from './store';

export type PerfLimits = {
  /** Longest side of a zoomed-out snapshot, in pixels. */
  bitmapSide: number;
  /** Snapshots are made for at most this many device pixels per CSS pixel. */
  bitmapDpr: number;
  shaderFrameMs: number;
  shaderMaxScale: number;
  shaderMaxPixels: number;
  /**
   * Time a canvas draw may spend making new pictures and far-zoom copies (scene.ts), in ms: while the view moves
   * (a glide, a coast, a drag-pan) and while it is still. Lower keeps each frame of a camera move short on a slow PC;
   * the pictures then sharpen over a few more frames once it stops.
   */
  moveWorkMs: number;
  stillWorkMs: number;
};
const NORMAL: PerfLimits = { bitmapSide: 2048, bitmapDpr: 4, shaderFrameMs: 1000 / 30, shaderMaxScale: 2, shaderMaxPixels: 420_000, moveWorkMs: 5, stillWorkMs: 14 };
const LOW: PerfLimits = { bitmapSide: 1024, bitmapDpr: 1, shaderFrameMs: 1000 / 12, shaderMaxScale: 1, shaderMaxPixels: 160_000, moveWorkMs: 2, stillWorkMs: 8 };

export function perfLimits(): PerfLimits {
  return useStore.getState().perfMode ? LOW : NORMAL;
}
