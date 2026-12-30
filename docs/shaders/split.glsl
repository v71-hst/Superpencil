// Dark or light: the light side is paint that has run half way over the room. u_split 0..1 is how far it has come
// (0.5: undecided; 0: gone, dark chosen; 1: everywhere, light chosen). A fill on a 1600 x 1000 box.
/**
 * @default 0.5
 * @range 0, 1
 */
uniform float u_split;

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

const float R = 64.0;
// The same line cuts the light editor in the design: x = edge(y).
float edge(float y) { return 1600.0 * (1.0 - u_split) + 46.0 * sin(y * 0.0062 + 0.4) + 20.0 * sin(y * 0.0151 + 1.7) + 9.0 * sin(y * 0.031); }
float field(vec2 p) {
  float s = 0.2852 * cos(p.y * 0.0062 + 0.4) + 0.302 * cos(p.y * 0.0151 + 1.7) + 0.279 * cos(p.y * 0.031);
  float d = (edge(p.y) - p.x) / sqrt(1.0 + s * s);
  float x = 1600.0 * (1.0 - u_split);
  d = smin(d, rd(length(p - vec2(x - 92.0, 38.0)), 14.0), 46.0);
  d = min(d, rd(length(p - vec2(x - 128.0, 54.0)), 6.0));
  d = smin(d, rd(length(p - vec2(x - 150.0, 792.0)), 23.0), 60.0);
  d = min(d, rd(length(p - vec2(x - 206.0, 828.0)), 9.0));
  d = min(d, rd(length(p - vec2(x - 88.0, 560.0)), 6.0));
  return d;
}
void main() {
  vec2 p = gl_FragCoord.xy;
  const float e = 1.25;
  float d = field(p);
  float cov = 1.0 - smoothstep(-0.8, 0.8, d);
  if (cov <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float h = height(d, R);
  vec3 n = normalize(vec3((h - height(field(p + vec2(e, 0.0)), R)) / e, (h - height(field(p + vec2(0.0, e)), R)) / e, 1.0));
  // Lit from the right, so that the edge facing the dark stands up.
  n.x = -n.x;
  gl_FragColor = vec4(wet(n, vec3(0.949, 0.949, 0.969), 0.9), 1.0) * cov;
}
