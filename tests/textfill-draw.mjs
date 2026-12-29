// Text filled with a gradient, drawn by Skia itself: the letters carry the gradient and nothing is painted behind them.
// No browser (Skia runs in node). Usage: node textfill-draw.mjs
import fs from 'node:fs';
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
// The bundled fonts are asked for by their path on this disk.
globalThis.fetch = async file => new Response(fs.readFileSync(file));
const { loadKit, loadBundledFonts, recordPicture, skiaMeasureText, layoutTree, TreeBuilder, defaultTheme } = await load('skia/kit.ts', 'skia/fonts.ts', 'skia/painter.ts', 'layout/layout.ts', 'model/resolve.ts');
const { ok, done } = checker();
const ck = await loadKit();
await loadBundledFonts(ck);

const W = 400, H = 100;
/** The pixels of one text layer: how many are painted, and the mean colour of the painted ones on each side. */
function draw(props) {
  const doc = { version: '2.25', children: [{ id: 't', type: 'text', x: 0, y: 0, content: 'IIII IIII', fontFamily: 'Inter', fontSize: 60, fontWeight: '700', ...props }] };
  const ctx = { ck, doc, resolveUrl: u => u };
  const root = layoutTree(new TreeBuilder().build(doc, defaultTheme(doc))[0], skiaMeasureText(ctx), { doc });
  const s = ck.MakeSurface(W, H), c = s.getCanvas();
  c.clear(ck.TRANSPARENT);
  c.drawPicture(recordPicture(ctx, root));
  s.flush();
  const px = s.makeImageSnapshot().readPixels(0, 0, { width: W, height: H, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB });
  const w = Math.min(W, Math.round(root.w)), h = Math.min(H, Math.round(root.h));
  const side = (from, to) => {
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < h; y++) for (let x = Math.round(from); x < to; x++) {
      const i = (y * W + x) * 4;
      if (px[i + 3] < 200) continue;
      n++;
      for (let k = 0; k < 3; k++) sum[k] += px[i + k];
    }
    return { n, mean: sum.map(v => Math.round(v / Math.max(1, n))) };
  };
  return { cover: side(0, w).n / (w * h), left: side(0, w / 4).mean, right: side((w * 3) / 4, w).mean };
}
const gradient = { type: 'gradient', gradientType: 'linear', rotation: 270, colors: [{ color: '#ff0000', position: 0 }, { color: '#0000ff', position: 1 }] };
const plain = draw({ fill: '#ff0000' });
ok('plain text paints letters, not a box', plain.cover > 0.05 && plain.cover < 0.6, plain);
let g = draw({ fill: gradient });
ok('gradient text paints exactly the same letters', Math.abs(g.cover - plain.cover) < 0.01, { gradient: g.cover, plain: plain.cover });
ok('and the gradient runs across them', g.left[0] > 180 && g.left[2] < 80 && g.right[2] > 180 && g.right[0] < 80, g);
const fixed = { textGrowth: 'fixed-width', width: 300 };
g = draw({ fill: [gradient], ...fixed });
ok('the same in a fixed-width text', Math.abs(g.cover - draw({ fill: '#ff0000', ...fixed }).cover) < 0.01, g);
done();
