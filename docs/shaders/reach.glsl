// Paint reaches the chats that are connected and covers them. u_a..u_d: how far it has come to each row (0..1).
// A fill on a 1600 x 1000 box; the rows are 640 x 96 at x 880, middles at y 300, 428 (through the first), 556, 684.
/**
 * @default 1
 * @range 0, 1
 */
uniform float u_a;
/**
 * @default 0.62
 * @range 0, 1
 */
uniform float u_b;
/**
 * @default 0
 * @range 0, 1
 */
uniform float u_c;
/**
 * @default 1
 * @range 0, 1
 */
uniform float u_d;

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

const float R = 34.0;
float row(vec2 p, float y, float on) {
  if (on < 0.8) return 1e4;
  float w = mix(20.0, 320.0, ease(0.8, 1.0, on));
  return box(p - vec2(880.0 + w, y), vec2(w, 48.0), 28.0);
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
  vec2 q = p - vec2(40.0, 1010.0);
  float a = atan(q.y, q.x);
  float d = rd(length(q), 370.0 + 20.0 * sin(a * 5.0 + 1.0) + 13.0 * sin(a * 9.0 + 2.4));
  d = smin(d, arm(p, vec2(250.0, 800.0), vec2(900.0, 300.0), u_a, 27.0), 90.0);
  d = smin(d, arm(p, vec2(270.0, 850.0), vec2(900.0, 556.0), u_b, 21.0), 90.0);
  d = smin(d, arm(p, vec2(290.0, 900.0), vec2(900.0, 684.0), u_c, 21.0), 90.0);
  d = min(d, rd(length(p - vec2(474.0, 930.0)), 13.0));
  d = min(d, rd(length(p - vec2(520.0, 958.0)), 6.0));
  float rows = min(row(p, 300.0, u_a), min(row(p, 556.0, u_b), row(p, 684.0, u_c)));
  // From one row down to the one that works through it.
  if (u_d > 0.0) {
    rows = min(rows, row(p, 428.0, u_d));
    rows = smin(rows, cone(p, vec2(960.0, 330.0), vec2(960.0, mix(350.0, 400.0, min(u_d / 0.8, 1.0))), 13.0, 13.0), 34.0);
  }
  return smin(d, rows, 40.0);
}
void main() {
  vec2 p = gl_FragCoord.xy;
  const float e = 1.25;
  float d = field(p);
  float cov = 1.0 - smoothstep(-0.8, 0.8, d);
  if (cov <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float h = height(d, R);
  vec3 n = normalize(vec3((h - height(field(p + vec2(e, 0.0)), R)) / e, (h - height(field(p + vec2(0.0, e)), R)) / e, 1.0));
  vec3 c = vec3(0.945, 0.948, 0.962) * mix(0.94, 1.0, sat(p.x / 900.0));
  gl_FragColor = vec4(wet(n, c, 0.85), 1.0) * cov;
}
