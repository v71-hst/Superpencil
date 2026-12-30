// Enough of a 2D canvas for the app's title sequence and stage (src/app/film.ts), drawn by Skia in node: no browser.
// makeCanvas(ck, w, h, fonts) -> { ctx, png() }. `fonts`: { 800: Uint8Array } for fillText.
export function installPath2D(ck) {
  globalThis.Path2D = class {
    constructor(d) { this.p = ck.Path.MakeFromSVGString(d); }
  };
}
export function makeCanvas(ck, w, h, font) {
  const surface = ck.MakeSurface(w, h), c = surface.getCanvas();
  const face = font && ck.Typeface.MakeFreeTypeFaceFromData(font.buffer.slice(font.byteOffset, font.byteOffset + font.byteLength));
  const fresh = () => ({ fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '10px x', textBaseline: 'alphabetic' });
  let s = fresh();
  const stack = [];
  let path = new ck.PathBuilder();
  const colour = v => ck.parseColorString(v.replace(/\s/g, ''));
  const paintOf = (style, stroke) => {
    const p = new ck.Paint();
    p.setAntiAlias(true);
    if (typeof style === 'string') p.setColor(colour(style));
    else p.setShader(style.make());
    p.setAlphaf((typeof style === 'string' ? p.getColor()[3] : 1) * s.globalAlpha);
    if (stroke) {
      p.setStyle(ck.PaintStyle.Stroke), p.setStrokeWidth(s.lineWidth);
      p.setStrokeCap({ round: ck.StrokeCap.Round, square: ck.StrokeCap.Square }[s.lineCap] ?? ck.StrokeCap.Butt);
      p.setStrokeJoin(s.lineJoin === 'round' ? ck.StrokeJoin.Round : ck.StrokeJoin.Miter);
    }
    return p;
  };
  const gradient = make => {
    const stops = [];
    return { addColorStop: (at, col) => stops.push([at, colour(col)]), make: () => make(stops.map(x => x[1]), stops.map(x => x[0])) };
  };
  const sizeOf = () => +/(\d+(\.\d+)?)px/.exec(s.font)[1];
  const fontOf = () => new ck.Font(face, sizeOf());
  const width = t => { const f = fontOf(); return f.getGlyphWidths(f.getGlyphIDs(t)).reduce((a, b) => a + b, 0); };
  const ctx = {
    save() { stack.push({ ...s }), c.save(); },
    restore() { if (stack.length) s = stack.pop(), c.restore(); },
    translate: (x, y) => c.translate(x, y), scale: (x, y) => c.scale(x, y), rotate: a => c.rotate((a * 180) / Math.PI, 0, 0),
    setTransform() {},
    beginPath() { path = new ck.PathBuilder(); }, closePath: () => path.close(),
    moveTo: (x, y) => path.moveTo(x, y), lineTo: (x, y) => path.lineTo(x, y), rect: (x, y, a, b) => path.addRect(ck.XYWHRect(x, y, a, b)),
    arc(x, y, r) { path.addCircle(x, y, r); },
    fill(p, rule) {
      const shape = p?.p ?? path.snapshot();
      shape.setFillType(rule === 'evenodd' ? ck.FillType.EvenOdd : ck.FillType.Winding);
      c.drawPath(shape, paintOf(s.fillStyle));
    }, stroke(p) { c.drawPath(p?.p ?? path.snapshot(), paintOf(s.strokeStyle, true)); },
    clip(p) { c.clipPath(p?.p ?? path.snapshot(), ck.ClipOp.Intersect, true); },
    fillRect(x, y, a, b) { c.drawRect(ck.XYWHRect(x, y, a, b), paintOf(s.fillStyle)); },
    clearRect() { c.clear(ck.TRANSPARENT); },
    createLinearGradient: (x0, y0, x1, y1) => gradient((cs, at) => ck.Shader.MakeLinearGradient([x0, y0], [x1, y1], cs, at, ck.TileMode.Clamp)),
    createRadialGradient: (x, y, _r, _x, _y, r) => gradient((cs, at) => ck.Shader.MakeRadialGradient([x, y], r, cs, at, ck.TileMode.Clamp)),
    measureText: t => ({ width: width(t) }),
    fillText(t, x, y) { c.drawText(t, x, y, paintOf(s.fillStyle), fontOf()); },
  };
  for (const k of Object.keys(s)) Object.defineProperty(ctx, k, { get: () => s[k], set: v => (s[k] = v) });
  return { ctx, png: () => (surface.flush(), surface.makeImageSnapshot().encodeToBytes()), pixels: () => (surface.flush(), surface.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB })) };
}
