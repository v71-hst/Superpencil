// Traces a raster image into SVG paths locally, for converting to editable vector nodes.
//
// imagetracerjs finds the colour regions and their outlines; its own path output follows the pixel edges in short
// straight and quadratic steps, which looks jagged and leaves little notches where colours were quantised. So only its
// raw outlines are used here, and each outline is rebuilt by curveFit.ts: smoothed, sharp only at real corners, and
// fitted with as few cubic curves as hold the shape.
import ImageTracer from 'imagetracerjs';
import { fitClosedOutline, type FitOptions, type Pt } from './curveFit';

export type VectorizeOptions = {
  /** Number of colors in the traced result (2 = black & white logo). */
  colors?: number;
  /** 0 = smooth/simple … 1 = detailed. */
  detail?: number;
  /** Fine-tuning of the curve fitting (tests); the detail level sets sensible values. */
  fit?: Partial<FitOptions>;
};

type Segment = { type: 'L' | 'Q'; x1: number; y1: number; x2: number; y2: number; x3?: number; y3?: number };
type TracePath = { segments: Segment[]; holechildren: number[]; isholepath: boolean; boundingbox: number[] };
type TraceData = { layers: TracePath[][]; palette: { r: number; g: number; b: number; a: number }[] };

/** The outline as points: segment ends, plus the middle of each curved step. */
function outline(p: TracePath): Pt[] {
  const pts: Pt[] = [];
  for (const s of p.segments) {
    pts.push({ x: s.x1, y: s.y1 });
    if (s.type === 'Q' && s.x3 !== undefined && s.y3 !== undefined) pts.push({ x: 0.25 * s.x1 + 0.5 * s.x2 + 0.25 * s.x3, y: 0.25 * s.y1 + 0.5 * s.y2 + 0.25 * s.y3 });
  }
  return pts;
}

/** Fitting settings for a detail level: smoother and simpler towards 0, closer to the picture towards 1. */
export function fitOptions(detail: number): FitOptions {
  return {
    tolerance: 1.8 - detail * 1.2,
    cornerAngle: 58 + detail * 8,
    cornerSpan: 4 - detail * 1.5,
    smoothing: Math.round(9 - detail * 7),
    step: 1,
  };
}

export async function vectorizeImage(url: string, opts: VectorizeOptions = {}): Promise<{ svg: string; width: number; height: number }> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  // Trace at a bounded resolution: bigger inputs are slow and produce no better paths.
  const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h);
  const detail = Math.max(0, Math.min(1, opts.detail ?? 0.5));
  const td: TraceData = ImageTracer.imagedataToTracedata(data, {
    numberofcolors: Math.max(2, Math.min(64, Math.round(opts.colors ?? 8))),
    // Fine outlines from the tracer; the smoothing and simplifying happen in curveFit.
    ltres: 0.5,
    qtres: 0.5,
    pathomit: Math.round(16 - detail * 14),
    blurradius: detail < 0.3 ? 2 : 0,
    colorquantcycles: 3,
  });
  const fo = { ...fitOptions(detail), ...(opts.fit ?? {}) };
  const back = 1 / scale;
  const paths: string[] = [];
  td.layers.forEach((layer, li) => {
    const col = td.palette[li];
    // The tracer's background layer is fully transparent: nothing to draw.
    if (!col || col.a === 0) return;
    const fill = `rgb(${col.r},${col.g},${col.b})`;
    const opacity = col.a < 255 ? ` fill-opacity="${Math.round((col.a / 255) * 1000) / 1000}"` : '';
    layer.forEach(p => {
      if (p.isholepath) return;
      let d = fitClosedOutline(outline(p), fo, back);
      if (!d) return;
      // Holes go in the same path; even-odd filling cuts them out whichever way they run.
      for (const hi of p.holechildren) {
        const hd = fitClosedOutline(outline(layer[hi]), fo, back);
        if (hd) d += ' ' + hd;
      }
      paths.push(`<path fill="${fill}"${opacity} fill-rule="evenodd" d="${d}"/>`);
    });
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${img.naturalWidth} ${img.naturalHeight}" width="${img.naturalWidth}" height="${img.naturalHeight}">${paths.join('')}</svg>`;
  return { svg, width: img.naturalWidth, height: img.naturalHeight };
}
