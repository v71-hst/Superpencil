// The paint of the opening: WebGL programs that draw thick glossy paint, and the small painter that runs them. Each is a
// function of its numbers and keeps nothing; stage.ts runs the clock and says what they are. The same shaders, as fills to
// look at in a design, are in docs/shaders (ui-redesign.spen, "E").
//
// Lengths are in design units: 1600 x 1000 of them fit the window (u_k device pixels each), as `--u` in app.css.

const LIB = `precision highp float;
uniform vec2 u_px;
uniform float u_k;
// From the top left, y down.
vec2 at() { return vec2(gl_FragCoord.x, u_px.y - gl_FragCoord.y) / u_k; }

float sat(float x) { return clamp(x, 0.0, 1.0); }
float ease(float a, float b, float t) { t = sat((t - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
float outq(float a, float b, float t) { t = 1.0 - sat((t - a) / (b - a)); return 1.0 - t * t * t; }
float inq(float a, float b, float t) { t = sat((t - a) / (b - a)); return t * t; }
// Arrives, goes past a little and settles.
float spring(float a, float t) { float s = max(0.0, t - a); return 1.0 - exp(-6.5 * s) * cos(11.0 * s); }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }

float ell(vec2 p, vec2 r) { float a = length(p / r); float b = length(p / (r * r)); return a * (a - 1.0) / max(b, 1e-5); }
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }
// Distance to something round: true outside, and inside without a crease along its middle.
float rd(float l, float r) { return l < r ? (l * l - r * r) / (2.0 * r) : l - r; }
float cone(vec2 p, vec2 a, vec2 b, float ra, float rb) { vec2 d = b - a; float h = sat(dot(p - a, d) / dot(d, d)); return rd(length(p - a - d * h), max(0.1, mix(ra, rb, h))); }

float height(float d, float r) { float s = max(0.0, 1.5 - d); float w = r * 0.5; return 0.92 * sqrt(2.0 * r * w * (1.0 - exp(-s / w))); }

// Thick wet paint: a big soft light up on the left, a thin strip of light from the lower right.
vec3 wet(vec3 n, vec3 flatc, float gloss) {
  vec3 l = normalize(vec3(-0.50, -0.74, 0.86));
  float k = dot(n, l) / l.z;
  vec3 c = flatc * mix(vec3(0.17, 0.18, 0.205), vec3(1.0), smoothstep(-0.75, 1.0, k));
  c += flatc * 0.12 * sat(k - 1.0);
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float soft = smoothstep(0.20, 0.52, -r.y) * (1.0 - smoothstep(0.80, 1.0, -r.y)) * smoothstep(-0.95, -0.55, r.x) * (1.0 - smoothstep(0.06, 0.50, r.x));
  c = mix(c, vec3(1.0), soft * gloss);
  float low = r.x * 0.80 + r.y * 0.60;
  float strip = smoothstep(0.74, 0.93, low) * smoothstep(0.30, 0.62, n.z);
  c += vec3(0.40, 0.43, 0.50) * strip * gloss;
  return c;
}

vec3 paintColour(float ink) { return mix(vec3(0.945, 0.948, 0.962), vec3(0.055, 0.057, 0.066), ink); }
`;

// Each shape is looked at once more to the right and once below for its slope: a loop, so that it is compiled only once more.

/** The intro: paint pours in, one drop becomes the bucket, a drop from the bucket becomes the button. */
const POUR = `uniform float u_at;
uniform float u_leave;
uniform float u_press;
uniform float u_top;

// The bucket, in the units of media/mark.svg (its box is 780 wide, from 237.5, 205). loose: 1 while it is still a
// smooth lump; as it goes to 0 the opening widens, the paint runs down from it and the handle comes out of the side.
float mark(vec2 p, float loose) {
  float x = (p.x - 668.0) / 270.0;
  float u = clamp(x, -0.985, 0.985), v = clamp(x, -1.3, 1.3);
  float c = sqrt(1.0 - u * u);
  float arch = mix(c, 1.0 - 0.5 * v * v, loose), slope = mix(u / c, v, loose);
  float st = 0.393 * slope, sb = 0.341 * slope;
  float body = abs(p.x - 668.0) - 270.0;
  float corner = mix(36.0, 250.0, loose);
  body = smax(body, (332.0 - 106.0 * arch - p.y) / sqrt(1.0 + st * st), corner);
  body = smax(body, (p.y - 872.0 - 92.0 * arch) / sqrt(1.0 + sb * sb), corner);
  vec2 mouth = vec2(215.5, 63.0) * mix(1.0, 0.45, loose), m = p - vec2(668.0, 345.0);
  float hole = max(ell(m, mouth), (length(m / mouth) - 1.0) * mouth.y) + 170.0 * loose * loose;
  vec2 r = p + vec2(0.0, 300.0 * loose);
  float run = smin(box(r - vec2(771.5, 440.0), vec2(74.5, 103.0), 34.0), box(r - vec2(807.0, 500.0), vec2(39.0, 161.0), 39.0), 34.0);
  run = smax(run, 345.0 - p.y, 60.0 * min(1.0, 4.0 * loose) + 1.0) + 60.0 * loose * loose;
  hole = smin(hole, max(run, p.x - 846.0), 84.0 * (1.0 - loose) + 1.0);
  vec2 k = p - vec2(590.0, 506.0);
  float ring = abs(length(k) - 52.0) - 10.0;
  ring = max(ring, 30.0 - length(k - vec2(-43.0, 30.0)));
  float band = min(cone(p, vec2(380.0, 636.0), vec2(482.0, 602.0), 18.0, 16.0), cone(p, vec2(482.0, 602.0), vec2(574.0, 553.0), 16.0, 12.0));
  vec2 e = p - vec2(395.0 + 190.0 * loose, 525.0);
  e = vec2(e.x * 0.839 - e.y * 0.545, e.x * 0.545 + e.y * 0.839);
  float hand = max(rd(abs(ell(e, vec2(118.0, 62.0))), 27.0), p.x - 412.0);
  hand = smin(hand, cone(p, vec2(408.0, 583.0), vec2(572.0, 524.0), 27.0, 24.0), 12.0);
  float d = smax(body, -hole, 14.0);
  d = smin(d, hand, 6.0);
  return smax(d, -min(ring, band) - 170.0 * loose * loose, 8.0);
}

// Paint hanging from the top edge.
float hang(vec2 p, float x, float len, float w, float bulb) {
  float d = cone(p, vec2(x, -60.0), vec2(x, len), w * 1.5, w);
  return smin(d, rd(length((p - vec2(x, len)) * vec2(1.0, 0.84)), bulb), 48.0);
}
float curtain(vec2 p, float t) {
  float g = outq(-0.25, 1.25, t);
  float up = inq(1.35, 2.1, t);
  p.y += up * 520.0;
  float edge = 30.0 * g + 16.0 * sin(p.x * 0.0047 + 0.9) + 7.0 * sin(p.x * 0.0131 + 2.0) - 40.0 * (1.0 - g);
  float d = p.y - edge;
  d = smin(d, hang(p, 96.0, 96.0 * g, 21.0, 25.0), 90.0);
  d = smin(d, hang(p, 214.0, 246.0 * g, 15.0, 21.0), 100.0);
  d = smin(d, hang(p, 268.0, 118.0 * g, 12.0, 15.0), 70.0);
  d = smin(d, hang(p, 470.0, 388.0 * outq(0.0, 1.5, t), 17.0, 26.0), 120.0);
  d = smin(d, hang(p, 1040.0, 142.0 * g, 19.0, 24.0), 110.0);
  d = smin(d, hang(p, 1236.0, 96.0 * g, 12.0, 15.0), 70.0);
  d = smin(d, hang(p, 1302.0, 566.0 * outq(0.05, 1.7, t), 21.0, 33.0), 130.0);
  d = smin(d, hang(p, 1496.0, 210.0 * g, 16.0, 21.0), 100.0);
  // The one in the middle: it lets its drop go.
  float len = 236.0 * outq(0.0, 0.95, t) - 120.0 * ease(1.0, 1.35, t);
  d = smin(d, hang(p, 800.0, len, mix(25.0, 15.0, ease(0.7, 1.0, t)), mix(46.0, 20.0, ease(0.96, 1.06, t))), 90.0);
  return d;
}

float finger(vec2 q, vec2 to, float root, float tip, float o) {
  float d = cone(q, vec2(0.0), to, root + 26.0, tip * 0.42);
  return smin(d, rd(length(q - to), tip * (0.6 + 0.4 * o)), 22.0);
}

const vec2 MARK = vec2(800.0, 330.0);
const float SIZE = 0.56;
const vec2 BUTTON = vec2(800.0, 660.0);
const float LAND = 1.38;

float white(vec2 p, float t) {
  float d = t < 2.2 ? curtain(p + vec2(0.0, u_top), t) : 1e4;
  if (t > 0.98) {
    float fall = inq(0.98, LAND, t);
    float y = mix(252.0 - u_top, MARK.y, fall);
    float thin = 1.0 - ease(0.98, 1.2, t);
    if (t < 1.2) d = smin(d, cone(p, vec2(800.0, 110.0 - u_top), vec2(800.0, y), 2.0, 9.0 * thin + 0.5), 20.0);
    // It lands and spreads, its edge still moving, and is pulled together into the bucket.
    float s = spring(LAND, t);
    float grow = t < LAND ? 0.0 : s;
    vec2 q = p - vec2(800.0, y);
    float a = atan(q.y, q.x);
    float calm = 1.0 - ease(1.62, 2.1, t);
    float wob = (sin(a * 3.0 + 0.4 - t * 4.0) * 13.0 + sin(a * 7.0 + 1.0) * 6.0 + sin(a * 2.0 + 2.0) * 12.0) * grow * calm * smoothstep(20.0, 110.0, length(q));
    vec2 st = mix(vec2(1.06, 0.80), vec2(1.0), ease(LAND, LAND + 0.1, t));
    float blob = rd(length(q * st), mix(44.0, 150.0, grow) + wob);
    // Fingers thrown out by the landing; the pull brings them back in.
    float o1 = outq(LAND, LAND + 0.34, t) * (1.0 - ease(1.64, 2.0, t));
    if (o1 > 0.0) {
      blob = smin(blob, finger(q, vec2(-338.0, -74.0) * o1, 30.0, 24.0, o1), 60.0);
      blob = smin(blob, finger(q, vec2(-196.0, -214.0) * o1, 24.0, 15.0, o1), 60.0);
      blob = smin(blob, finger(q, vec2(118.0, -252.0) * o1, 26.0, 20.0, o1), 60.0);
      blob = smin(blob, finger(q, vec2(372.0, -118.0) * o1, 30.0, 29.0, o1), 70.0);
      blob = smin(blob, finger(q, vec2(262.0, 132.0) * o1, 28.0, 17.0, o1), 60.0);
      blob = smin(blob, finger(q, vec2(74.0, 262.0) * o1, 30.0, 27.0, o1), 60.0);
      blob = smin(blob, finger(q, vec2(-232.0, 176.0) * o1, 26.0, 19.0, o1), 60.0);
      blob = min(blob, rd(length(q - vec2(-452.0, -128.0) * o1), 11.0));
      blob = min(blob, rd(length(q - vec2(468.0, -20.0) * o1), 15.0));
      blob = min(blob, rd(length(q - vec2(-318.0, 262.0) * o1), 8.0));
      blob = min(blob, rd(length(q - vec2(236.0, -286.0) * o1), 9.0));
    }
    float m = ease(1.60, 1.92, t);
    if (m > 0.0) {
      // Gathered: first a smooth lump, then its openings appear.
      vec2 lp = (p - MARK) / SIZE + vec2(604.0, 595.0);
      blob = mix(blob, mark(lp, 1.0 - ease(1.84, 2.5, t)) * SIZE, m);
    }
    d = smin(d, blob, 30.0);
  }
  return d;
}

// The drop out of the bucket's own drip, and the button it turns into.
vec2 blueAt(float t) {
  vec2 from = MARK + (vec2(807.0, 640.0) - vec2(604.0, 595.0)) * SIZE;
  float f = inq(3.1, 3.5, t);
  return vec2(mix(from.x, BUTTON.x, ease(3.1, 3.5, t)), mix(from.y + 12.0 * outq(2.75, 3.1, t), BUTTON.y, f));
}
float blue(vec2 p, float t) {
  if (t < 2.75) return 1e4;
  float swell = outq(2.75, 3.1, t);
  float f = inq(3.1, 3.5, t);
  vec2 c = blueAt(t);
  if (t < 3.5) return rd(length((p - c) * vec2(1.0, 1.0 - 0.2 * sin(3.14159 * f))), 20.0 * swell + 0.1);
  float s = spring(3.5, t);
  vec2 b = vec2(mix(20.0, 104.0, s), mix(20.0, 28.0, min(s, 1.15))) + u_press * vec2(5.0, 2.5);
  float left = 1.0 - ease(0.0, 0.32, u_leave);
  return box(p - BUTTON, b * left, min(b.y, mix(20.0, 28.0, min(s, 1.0))) * left) + (1.0 - left) * 2.0;
}

// The bucket is round: its body bulges towards you.
float bulge(vec2 p, float t) {
  float wide = 270.0 + 60.0 * (1.0 - ease(1.84, 2.5, t));
  float u = clamp(((p.x - MARK.x) / SIZE - 64.0) / wide, -1.0, 1.0);
  // While it is still loose the edge of the bulge is soft; a hard one shows as a seam.
  float soft = (1.0 - u * u) * (1.0 - u * u);
  return 150.0 * mix(soft, sqrt(1.02 - u * u), ease(2.15, 2.6, t)) * ease(1.85, 2.5, t);
}

void main() {
  float t = u_at;
  vec2 p = at() + vec2(800.0 - 0.5 * u_px.x / u_k, -u_top);
  // Leaving: the bucket is lifted out of the picture, the button dries up where it is.
  vec2 pw = p + vec2(0.0, 1100.0 * u_leave * u_leave * (2.2 * u_leave - 1.2 + 0.6 * (1.0 - u_leave)));
  const float e = 1.25;
  float r = mix(mix(34.0, 62.0, ease(1.38, 1.6, t)), 20.0, ease(1.8, 2.5, t));
  float dw = white(pw, t);
  float db = blue(p, t);
  float aa = 0.75 / u_k;
  vec4 o = vec4(0.0);
  float cw = 1.0 - smoothstep(-aa, aa, dw);
  if (cw > 0.0) {
    float h = height(dw, r) + bulge(pw, t);
    vec2 g = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 o = i == 0 ? vec2(e, 0.0) : vec2(0.0, e);
      float s = (h - height(white(pw + o, t), r) - bulge(pw + o, t)) / e;
      if (i == 0) g.x = s; else g.y = s;
    }
    vec3 n = normalize(vec3(g, 1.0));
    vec3 w = wet(n, vec3(0.93, 0.935, 0.95) * mix(1.04, 0.84, sat((pw.x * 0.5 + pw.y) / 1500.0)), 0.85);
    float lit = ease(2.9, 3.3, t) * mix(1.0, 1.35, ease(3.5, 3.9, t)) * (1.0 - sat(u_leave * 3.0));
    w += vec3(0.02, 0.22, 0.75) * lit * sat(0.25 + n.y) * exp(-length(pw - blueAt(t)) / 95.0);
    o = vec4(w, 1.0) * cw;
  }
  float cb = (1.0 - smoothstep(-aa, aa, db)) * (1.0 - ease(0.24, 0.32, u_leave));
  if (cb > 0.0) {
    float flatb = ease(3.5, 4.1, t);
    float rb = mix(20.0, 6.0, flatb);
    float h = height(db, rb);
    vec3 n = normalize(vec3((h - height(blue(p + vec2(e, 0.0), t), rb)) / e, (h - height(blue(p + vec2(0.0, e), t), rb)) / e, 1.0));
    vec3 col = mix(vec3(0.86, 0.865, 0.88), vec3(0.039, 0.424, 1.0), ease(2.9, 3.3, t));
    o = mix(o, vec4(wet(n, col, mix(0.85, 0.3, flatb)), 1.0), cb);
  }
  gl_FragColor = o;
}`;

/** Dark or light: the light side is paint that has run over the room. The same line is edgeAt() in motion.ts. */
const SPLIT = `uniform float u_split;
uniform float u_wave;
uniform vec2 u_lean;
const float R = 64.0;
float middle() { return u_px.x / u_k * (1.0 - u_split) + 230.0 * (1.0 - 2.0 * u_split); }
float edge(float y) {
  float q = (y - u_lean.y) / 170.0;
  return middle() + 46.0 * sin(y * 0.0062 + 0.4 + u_wave) + 20.0 * sin(y * 0.0151 + 1.7 - u_wave * 1.7) + 9.0 * sin(y * 0.031 + u_wave * 2.3) + u_lean.x * exp(-q * q);
}
float field(vec2 p) {
  float s = 0.2852 * cos(p.y * 0.0062 + 0.4 + u_wave) + 0.302 * cos(p.y * 0.0151 + 1.7 - u_wave * 1.7) + 0.279 * cos(p.y * 0.031 + u_wave * 2.3);
  float d = (edge(p.y) - p.x) / sqrt(1.0 + s * s);
  float x = middle() + 5.0 * sin(u_wave * 2.0);
  d = smin(d, rd(length(p - vec2(x - 92.0, 38.0)), 14.0), 46.0);
  d = min(d, rd(length(p - vec2(x - 128.0, 54.0)), 6.0));
  d = smin(d, rd(length(p - vec2(x - 150.0, 792.0)), 23.0), 60.0);
  d = min(d, rd(length(p - vec2(x - 206.0, 828.0)), 9.0));
  d = min(d, rd(length(p - vec2(x - 88.0, 560.0)), 6.0));
  return d;
}
void main() {
  vec2 p = at();
  const float e = 1.25;
  float d = field(p), aa = 0.8 / u_k;
  float cov = 1.0 - smoothstep(-aa, aa, d);
  if (cov <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float h = height(d, R);
  vec2 g = vec2(0.0);
  if (d > -3.0 * R) {
    for (int i = 0; i < 2; i++) {
      float s = (h - height(field(p + (i == 0 ? vec2(e, 0.0) : vec2(0.0, e))), R)) / e;
      if (i == 0) g.x = s; else g.y = s;
    }
  }
  vec3 n = normalize(vec3(g, 1.0));
  // Lit from the right, so that the edge facing the dark stands up.
  n.x = -n.x;
  gl_FragColor = vec4(wet(n, vec3(0.949, 0.949, 0.969), 0.9), 1.0) * cov;
}`;

/** The glass of a box that is not painted yet: the page's own colour with a thin light edge. u_ink: 1 = black paint (light theme). */
const GLASS = `uniform float u_ink;
uniform float u_show;
vec4 glass(float d, float dim) {
  float aa = 0.8 / u_k;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  float line = inside * smoothstep(-1.4 - aa, -1.4 + aa, d);
  vec4 fill = mix(vec4(0.112, 0.112, 0.131, 1.0), vec4(1.0), u_ink) * mix(0.92, 0.5, dim);
  vec4 rim = mix(vec4(1.0), vec4(0.0, 0.0, 0.0, 1.0), u_ink) * mix(0.11, 0.07, dim);
  return fill * inside * (1.0 - rim.a * line) + rim * line;
}
`;

/** Paint reaches the chats that are connected and covers them. */
const REACH = `uniform vec4 u_row[4];
uniform vec4 u_on;
uniform vec4 u_arm;
uniform vec4 u_dim;
uniform vec4 u_drip;
uniform float u_pool;
uniform float u_wave;
const float R = 34.0;
float row(vec2 p, vec4 b, float on) {
  if (on <= 0.0) return 1e4;
  float w = mix(min(20.0, b.z), b.z, on);
  return box(p - vec2(b.x - b.z + w, b.y), vec2(w, b.w), min(28.0, b.w));
}
// A curved arm of paint from the pool to a row; its end is a drop while it has not arrived.
float arm(vec2 p, vec2 a, vec2 b, float on, float w) {
  if (on <= 0.0) return 1e4;
  float reach = min(on / 0.8, 1.0);
  float t = clamp((p.x - a.x) / (b.x - a.x), 0.0, reach);
  float s = t * t * (3.0 - 2.0 * t);
  float slope = (b.y - a.y) / (b.x - a.x) * 6.0 * t * (1.0 - t);
  vec2 c = vec2(mix(a.x, b.x, t), mix(a.y, b.y, s));
  float k = inversesqrt(1.0 + slope * slope);
  vec2 q = p - c;
  float l = length(vec2(q.x, q.y * k));
  float r = w * (0.62 + 0.9 * pow(abs(2.0 * t - 1.0), 3.0) + 0.10 * sin(t * 17.0));
  float d = rd(l, r);
  if (on < 0.8) {
    float e = reach * reach * (3.0 - 2.0 * reach);
    d = smin(d, rd(length(p - vec2(mix(a.x, b.x, reach), mix(a.y, b.y, e))), w * 1.45), 40.0);
  }
  return d;
}
float field(vec2 p) {
  float bottom = u_px.y / u_k;
  vec2 q = p - vec2(40.0, bottom + 10.0 + 420.0 * (1.0 - u_pool));
  float a = atan(q.y, q.x);
  float d = rd(length(q), 370.0 + 20.0 * sin(a * 5.0 + 1.0 + u_wave) + 13.0 * sin(a * 9.0 + 2.4 - u_wave * 1.6));
  vec2 from = vec2(250.0, bottom - 200.0);
  d = smin(d, arm(p, from, vec2(u_row[0].x - u_row[0].z + 20.0, u_row[0].y), u_arm.x, 27.0), 90.0);
  d = smin(d, arm(p, from + vec2(8.0, 22.0), vec2(u_row[1].x - u_row[1].z + 20.0, u_row[1].y), u_arm.y, 21.0), 90.0);
  d = smin(d, arm(p, from + vec2(20.0, 50.0), vec2(u_row[2].x - u_row[2].z + 20.0, u_row[2].y), u_arm.z, 21.0), 90.0);
  d = smin(d, arm(p, from + vec2(40.0, 100.0), vec2(u_row[3].x - u_row[3].z + 20.0, u_row[3].y), u_arm.w, 21.0), 90.0);
  if (u_pool > 0.98) {
    d = min(d, rd(length(p - vec2(474.0, bottom - 70.0)), 13.0));
    d = min(d, rd(length(p - vec2(520.0, bottom - 42.0)), 6.0));
  }
  float rows = min(min(row(p, u_row[0], u_on.x), row(p, u_row[1], u_on.y)), min(row(p, u_row[2], u_on.z), row(p, u_row[3], u_on.w)));
  // From one row down to the one that works through it: u_drip = x, from y, to y, how far.
  if (u_drip.w > 0.0) rows = smin(rows, cone(p, u_drip.xy, vec2(u_drip.x, mix(u_drip.y, u_drip.z, u_drip.w)), 13.0, 13.0), 34.0);
  return smin(d, rows, 40.0);
}
vec4 under(vec2 p, vec4 b, float dim) { return glass(box(p - b.xy, b.zw, min(28.0, b.w)), dim); }
void main() {
  vec2 p = at();
  const float e = 1.25;
  vec4 o = under(p, u_row[0], u_dim.x) + under(p, u_row[1], u_dim.y) + under(p, u_row[2], u_dim.z) + under(p, u_row[3], u_dim.w);
  float d = field(p), aa = 0.8 / u_k;
  float cov = 1.0 - smoothstep(-aa, aa, d);
  if (cov > 0.0) {
    float h = height(d, R);
    vec2 g = vec2(0.0);
    if (d > -3.0 * R) {
      for (int i = 0; i < 2; i++) {
        float s = (h - height(field(p + (i == 0 ? vec2(e, 0.0) : vec2(0.0, e))), R)) / e;
        if (i == 0) g.x = s; else g.y = s;
      }
    }
    vec3 n = normalize(vec3(g, 1.0));
    vec3 c = paintColour(u_ink) * mix(0.94, 1.0, sat(p.x / 900.0));
    o = mix(o, vec4(wet(n, c, mix(0.85, 0.5, u_ink)), 1.0), cov);
  }
  gl_FragColor = o * u_show;
}`;

/** Keys that fill with paint as they are used. */
const KEYS = `uniform vec4 u_key[2];
uniform vec2 u_fill;
const float R = 26.0;
float body(vec2 p, vec4 b) { return box(p - b.xy, b.zw - 1.0, min(28.0, b.w)); }
float coat(vec2 p, vec4 b, float on) {
  if (on <= 0.0) return 1e4;
  float d = body(p, b);
  vec2 q = p - b.xy + b.zw;
  float x = 2.0 * b.z * on * 1.1 + 9.0 * sin(q.y * 0.06 + 1.0 + on * 5.0) + 5.0 * sin(q.y * 0.13 - on * 7.0) - 8.0 * (1.0 - on);
  return on < 0.999 ? smax(d, q.x - x, 30.0) : d;
}
float field(vec2 p) { return min(coat(p, u_key[0], u_fill.x), coat(p, u_key[1], u_fill.y)); }
void main() {
  vec2 p = at();
  const float e = 1.25;
  vec4 o = glass(body(p, u_key[0]), 0.0) + glass(body(p, u_key[1]), 0.0);
  float d = field(p), aa = 0.8 / u_k;
  float cov = 1.0 - smoothstep(-aa, aa, d);
  if (cov > 0.0) {
    float h = height(d, R);
    vec2 g = vec2(0.0);
    if (d > -3.0 * R) {
      for (int i = 0; i < 2; i++) {
        float s = (h - height(field(p + (i == 0 ? vec2(e, 0.0) : vec2(0.0, e))), R)) / e;
        if (i == 0) g.x = s; else g.y = s;
      }
    }
    vec3 n = normalize(vec3(g, 1.0));
    o = mix(o, vec4(wet(n, paintColour(u_ink), mix(0.85, 0.5, u_ink)), 1.0), cov);
  }
  gl_FragColor = o * u_show;
}`;

export const SHADERS = { pour: LIB + POUR, split: LIB + SPLIT, reach: LIB + GLASS + REACH, keys: LIB + GLASS + KEYS };
export type Layer = keyof typeof SHADERS;
const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';

type Program = { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null>; state: 'compiling' | 'ready' | 'bad' };

/** Runs the programs on one canvas. Compiling goes on beside the page: ask ready() before drawing with one. */
export class Painter {
  private programs = new Map<Layer, Program>();
  private parallel: any;
  constructor(private gl: WebGLRenderingContext) {
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** Starts compiling, without waiting for it. */
  prepare(...layers: Layer[]) {
    const gl = this.gl;
    for (const name of layers) {
      if (this.programs.has(name)) continue;
      const p = gl.createProgram()!;
      for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, SHADERS[name]]] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, text);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'a');
      gl.linkProgram(p);
      this.programs.set(name, { p, at: new Map(), state: 'compiling' });
    }
  }
  /** Whether it can be drawn with; null: it never will be. */
  ready(name: Layer): boolean | null {
    this.prepare(name);
    const it = this.programs.get(name)!, gl = this.gl;
    if (it.state === 'compiling') {
      if (this.parallel && !gl.getProgramParameter(it.p, this.parallel.COMPLETION_STATUS_KHR)) return false;
      it.state = gl.getProgramParameter(it.p, gl.LINK_STATUS) ? 'ready' : 'bad';
      if (it.state === 'bad' && !gl.isContextLost()) console.error('[superpencil] paint', name, gl.getProgramInfoLog(it.p), (gl.getAttachedShaders(it.p) ?? []).map(s => gl.getShaderInfoLog(s)).join(' '));
    }
    return it.state === 'ready' ? true : null;
  }
  clear() {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  /** Numbers, or lists of 2, 3 or 4; lists of lists are arrays of vec4. */
  draw(name: Layer, values: Record<string, number | number[] | number[][]>) {
    if (!this.ready(name)) return;
    const gl = this.gl, { p, at } = this.programs.get(name)!;
    gl.useProgram(p);
    const where = (u: string) => (at.has(u) || at.set(u, gl.getUniformLocation(p, u)), at.get(u)!);
    gl.uniform2f(where('u_px'), gl.drawingBufferWidth, gl.drawingBufferHeight);
    for (const [key, v] of Object.entries(values)) {
      const u = where(`u_${key}`);
      if (typeof v === 'number') gl.uniform1f(u, v);
      else if (Array.isArray(v[0])) gl.uniform4fv(u, (v as number[][]).flat());
      else gl[`uniform${v.length as 2 | 3 | 4}fv`](u, v as number[]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
