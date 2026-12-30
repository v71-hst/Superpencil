// The bucket on its own, on a square box of any size. u_fill: how full of white it is; the empty part is black enamel.
/** @resolution */ uniform vec2 u_res;
/**
 * @default 1
 * @range 0, 1
 */
uniform float u_fill;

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

// The bucket, in the units of media/mark.svg (its box is 780 wide, from 237.5, 205). loose: 1 while it is still a lump.
float mark(vec2 p, float loose) {
  float u = clamp((p.x - 668.0) / 270.0, -mix(0.985, 0.80, loose), mix(0.985, 0.80, loose));
  float c = sqrt(1.0 - u * u);
  float st = 0.393 * u / c, sb = 0.341 * u / c;
  float body = abs(p.x - 668.0) - 270.0;
  body = smax(body, (332.0 - 106.0 * c - p.y) / sqrt(1.0 + st * st), mix(36.0, 170.0, loose));
  body = smax(body, (p.y - 872.0 - 92.0 * c) / sqrt(1.0 + sb * sb), mix(36.0, 170.0, loose));
  float hole = ell(p - vec2(668.0, 345.0), vec2(215.5, 63.0));
  float run = smin(box(p - vec2(771.5, 440.0), vec2(74.5, 103.0), 34.0), box(p - vec2(807.0, 500.0), vec2(39.0, 161.0), 39.0), 34.0);
  hole = smin(hole, max(run, p.x - 846.0), 84.0);
  vec2 k = p - vec2(590.0, 506.0);
  float ring = abs(length(k) - 52.0) - 10.0;
  ring = max(ring, 30.0 - length(k - vec2(-43.0, 30.0)));
  float band = min(cone(p, vec2(380.0, 636.0), vec2(482.0, 602.0), 18.0, 16.0), cone(p, vec2(482.0, 602.0), vec2(574.0, 553.0), 16.0, 12.0));
  vec2 e = p - vec2(395.0, 525.0);
  e = vec2(e.x * 0.839 - e.y * 0.545, e.x * 0.545 + e.y * 0.839);
  float hand = max(rd(abs(ell(e, vec2(118.0, 62.0))), 27.0), p.x - 412.0);
  hand = smin(hand, cone(p, vec2(408.0, 583.0), vec2(572.0, 524.0), 27.0, 24.0), 12.0);
  float d = smax(body, -hole, 14.0);
  d = smin(d, hand, 6.0);
  return smax(d, -min(ring, band), 8.0);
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

float field(vec2 p) { return mark(p, 0.0); }
float tall(vec2 p) {
  float u = clamp((p.x - 668.0) / 270.0, -1.0, 1.0);
  return height(field(p), 36.0) + 268.0 * sqrt(1.02 - u * u);
}
void main() {
  float k = 780.0 / u_res.x;
  vec2 p = gl_FragCoord.xy * k + vec2(207.5, 205.0);
  float d = field(p);
  float cov = 1.0 - smoothstep(-0.7 * k, 0.7 * k, d);
  if (cov <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float e = max(1.6, k * 0.8);
  float h = tall(p);
  vec3 n = normalize(vec3((h - tall(p + vec2(e, 0.0))) / e, (h - tall(p + vec2(0.0, e))) / e, 1.0));
  vec3 full = wet(n, vec3(0.945, 0.948, 0.962) * mix(1.03, 0.86, sat((p.x + p.y - 600.0) / 1100.0)), 0.85);
  vec3 bare = wet(n, vec3(0.055, 0.057, 0.066), 0.5);
  float level = mix(985.0, 210.0, u_fill) + 15.0 * sin(p.x * 0.013) + 7.0 * sin(p.x * 0.031 + 1.0);
  float w = u_fill >= 0.999 ? 1.0 : smoothstep(-1.5, 1.5, p.y - level);
  gl_FragColor = vec4(mix(bare, full, w), 1.0) * cov;
}
