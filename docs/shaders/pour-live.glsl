// The opening: white paint pours in, one drop becomes the bucket, a drop from the bucket becomes the button.
// Every picture depends only on the time: u_at >= 0 shows that second, u_at < 0 plays it in a loop.
// Put it as an effect on a 1600 x 1000 frame; what the frame holds (the name, the button's word) arrives with it.
/** @resolution */ uniform vec2 u_res;
/** @time */ uniform float u_time;
/** @content */ uniform sampler2D u_content;
/**
 * @label Second (-1 plays)
 * @default -1
 * @range -1, 6
 */
uniform float u_at;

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
  float d = t < 2.2 ? curtain(p, t) : 1e4;
  if (t > 0.98) {
    float fall = inq(0.98, LAND, t);
    float y = mix(252.0, MARK.y, fall);
    float thin = 1.0 - ease(0.98, 1.2, t);
    if (t < 1.2) d = smin(d, cone(p, vec2(800.0, 110.0), vec2(800.0, y), 2.0, 9.0 * thin + 0.5), 20.0);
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
  return box(p - BUTTON, vec2(mix(20.0, 104.0, s), mix(20.0, 28.0, min(s, 1.15))), mix(20.0, 28.0, min(s, 1.0)));
}

// The bucket is round: its body bulges towards you.
float bulge(vec2 p, float t) {
  float wide = 270.0 + 60.0 * (1.0 - ease(1.84, 2.5, t));
  float u = clamp(((p.x - MARK.x) / SIZE - 64.0) / wide, -1.0, 1.0);
  // While it is still loose the edge of the bulge is soft; a hard one shows as a seam.
  float soft = (1.0 - u * u) * (1.0 - u * u);
  return 150.0 * mix(soft, sqrt(1.02 - u * u), ease(2.15, 2.6, t)) * ease(1.85, 2.5, t);
}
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

void main() {
  vec2 p = gl_FragCoord.xy * 1600.0 / u_res.x;
  float t = u_at < 0.0 ? mod(u_time, 6.4) - 0.2 : u_at;
  const float e = 1.25;
  float r = mix(mix(34.0, 62.0, ease(1.38, 1.6, t)), 20.0, ease(1.8, 2.5, t));
  float dw = white(p, t);
  float db = blue(p, t);
  float aa = 0.75 * 1600.0 / u_res.x;

  vec4 o = vec4(0.0);
  // What the frame holds: the name rises in letter by letter, the button's word comes last.
  vec2 uv = gl_FragCoord.xy / u_res;
  if (p.y > 720.0) {
    float at = 2.35 + (p.x - 90.0) / 1420.0 * 0.42;
    float s = t < at ? 0.0 : outq(at, at + 0.55, t);
    vec2 q = uv + vec2(0.0, -(1.0 - s) * 0.12);
    if (q.y > 0.72) o = texture2D(u_content, q) * ease(0.0, 0.5, s);
  }

  float cw = 1.0 - smoothstep(-aa, aa, dw);
  if (cw > 0.0) {
    float h = height(dw, r) + bulge(p, t);
    vec2 px = p + vec2(e, 0.0), py = p + vec2(0.0, e);
    vec3 n = normalize(vec3((h - height(white(px, t), r) - bulge(px, t)) / e, (h - height(white(py, t), r) - bulge(py, t)) / e, 1.0));
    vec3 w = wet(n, vec3(0.93, 0.935, 0.95) * mix(1.04, 0.84, sat((p.x * 0.5 + p.y) / 1500.0)), 0.85);
    float lit = ease(2.9, 3.3, t) * mix(1.0, 1.35, ease(3.5, 3.9, t));
    vec2 bc = blueAt(t);
    w += vec3(0.02, 0.22, 0.75) * lit * sat(0.25 + n.y) * exp(-length(p - bc) / 95.0);
    o = mix(o, vec4(w, 1.0), cw);
  }
  float cb = 1.0 - smoothstep(-aa, aa, db);
  if (cb > 0.0) {
    float flatb = ease(3.5, 4.1, t);
    float rb = mix(20.0, 6.0, flatb);
    float h = height(db, rb);
    vec3 n = normalize(vec3((h - height(blue(p + vec2(e, 0.0), t), rb)) / e, (h - height(blue(p + vec2(0.0, e), t), rb)) / e, 1.0));
    vec3 col = mix(vec3(0.86, 0.865, 0.88), vec3(0.039, 0.424, 1.0), ease(2.9, 3.3, t));
    vec4 b = vec4(wet(n, col, mix(0.85, 0.3, flatb)), 1.0);
    vec4 word = texture2D(u_content, uv) * ease(3.75, 4.05, t);
    b = word + b * (1.0 - word.a);
    o = mix(o, b, cb);
  }
  gl_FragColor = o;
}
