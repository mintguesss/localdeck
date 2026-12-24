// Draws a Model with plain WebGL2, no libraries.
//
// While something moves, a frame uses eight lights with shadows. Once it stands
// still, frame after frame is added up, each with eight other lights and the
// camera nudged by less than a pixel: that becomes soft light, dark corners,
// smooth edges and a floor that mirrors softly. After ROUNDS frames the picture
// is finished and nothing is worked out again.
//
// The coloured LEDs never make that start over. Light adds up, so what each of
// three coils of LEDs does to the scene is kept in a picture of its own, and the
// colours are only multiplied in when it is shown. They can flow for free.
import { apply, dir, identity, lens, look, mul, place, project, sun, turn } from './math.js';

const K = 8; const ROUNDS = 48; const MAP = 1024; const ROW = 6; const LAMPS = 12; // lights at once, frames to add up, shadow size, texels per part, LEDs that light up what is near
const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArrayShadow;`;
const PLACE = `uniform highp sampler2D parts; vec4 T(int r, uint i) { return texelFetch(parts, ivec2(r, int(i)), 0); }
vec3 world(vec3 p, uint i) { vec4 q = vec4(p, 1); return vec3(dot(T(0, i), q), dot(T(1, i), q), dot(T(2, i), q)); }`;
const VS = `${COMMON}
layout(location=0) in vec3 p; layout(location=1) in vec4 nn; layout(location=2) in uvec4 k; layout(location=3) in uvec2 q;
${PLACE} uniform mat4 vp; uniform vec4 fold; uniform vec2 blurry; out vec3 w; out vec3 n; out vec3 bary; out float u; out vec3 lp; out vec3 ln; flat out uint mat; flat out vec4 st; flat out vec4 fill; flat out vec4 ex;
void main() {
  lp = p; ln = nn.xyz;
  uint i = q.x; w = world(p, i); n = vec3(dot(T(0, i).xyz, nn.xyz), dot(T(1, i).xyz, nn.xyz), dot(T(2, i).xyz, nn.xyz));
  int c = gl_VertexID % 3; bary = vec3(c == 0, c == 1, c == 2); for (int e = 0; e < 3; e++) if ((k.y >> uint(e) & 1u) == 0u) bary[e] = 1.;
  u = float(k.z) / 255.; mat = k.x; st = T(3, i); fill = T(4, i); ex = T(5, i); vec3 at = w; if (fold.x > 0.) { float h = w.y - fold.y; at.y = fold.y - h; at.xz += blurry * h; } gl_Position = vp * vec4(at, 1);
}`;
// three coils: a place on the run of colours belongs to one or two of them
const COILS = `vec3 coil(float p) { p = fract(p) * 3.; return max(vec3(0), 1. - vec3(min(p, 3. - p), abs(p - 1.), abs(p - 2.))); }
uniform vec4 lampAt[${LAMPS}]; uniform vec2 lampHow[${LAMPS}];
vec3 lamps(vec3 w, vec3 N, float wrap) { vec3 g = vec3(0); for (int i = 0; i < ${LAMPS}; i++) { if (lampHow[i].y <= 0.) continue; vec3 d = lampAt[i].xyz - w; float r2 = dot(d, d); float R = lampAt[i].w; float x = r2 / (R * R); if (x >= 1.) continue; float nl = max((dot(N, d) * inversesqrt(r2 + 1e-4) + wrap) / (1. + wrap), 0.); g += coil(lampHow[i].x) * lampHow[i].y * nl * (1. - x) * (1. - x) / (.25 + r2); } return g; }`;
const LIT = `uniform mat4 lm[${K}]; uniform vec3 ld[${K}]; uniform vec3 lc[${K}]; uniform float lk[${K}]; uniform sampler2DArrayShadow sh; uniform float shadows; uniform vec3 eye; uniform vec3 amb; uniform float neon;
float seen(int i, vec3 w, vec3 N) { vec4 c = lm[i] * vec4(w + N * .02, 1); return texture(sh, vec4(c.xy * .5 + .5, float(i), c.z * .5 + .5 - .0012)); }`;
// what shells are finished with. skin: paint that changes colour with the angle, with contour lines; carbon: twill; hex: tiles; city: lit windows
const COAT = `float rnd(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hill(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }
vec2 face(vec3 p, vec3 n) { vec3 a = abs(n); return a.x > a.y && a.x > a.z ? p.zy : a.y > a.z ? p.xz : p.xy; }
vec3 honey(vec2 p) { const vec2 s = vec2(1., 1.7320508); vec4 c = floor(vec4(p, p - vec2(.5, 1.)) / s.xyxy) + .5; vec4 h = vec4(p - c.xy * s, p - (c.zw + .5) * s); bool k = dot(h.xy, h.xy) < dot(h.zw, h.zw); vec2 q = abs(k ? h.xy : h.zw); return vec3(.5 - max(dot(q, s * .5), q.x), k ? c.xy : c.zw + 7.); }
// gives the colour of a finish and, apart from it, how much light its lines give off and where on the run of colours that sits
vec3 coat(uint m, vec3 base, vec3 duo, vec4 fill, vec3 lp, vec3 ln, float nv, float neon, out vec2 lineLight) {
  lineLight = vec2(0); vec2 f = face(lp, ln); float fw = length(fwidth(lp)) + 1e-5; vec3 a = fill.a > 0. ? fill.rgb : base; vec3 b = fill.a > 0. ? mix(fill.rgb, duo, .35) : duo; float up = neon > 0. ? 1. : -1.;
  if (m == 16u) { vec3 c = mix(a, b, smoothstep(.12, 1., 1. - nv + (f.y + f.x) * .05) * .85); float h = (hill(f * .62 + 3.1) * .72 + hill(f * 1.55 + 9.7) * .28) * 9.; float w = fwidth(h); float l = (1. - smoothstep(.5, 1.5, abs(fract(h) - .5) / w)) * (1. - smoothstep(.2, .55, w)); float major = step(3.5, mod(floor(h), 4.)); lineLight = vec2(l * mix(.05, .2, major), h * .11); return up > 0. ? mix(c, c * 2.4 + .015, l * mix(.35, .9, major)) : c * (1. - l * mix(.07, .2, major)); }
  if (m == 17u) { float k = fill.a > 0. ? 17. : 12.; vec2 q = f * k; vec2 c = floor(q); float over = step(2., mod(c.x - c.y, 4.)); float t = sin(3.14159 * (over > .5 ? fract(q.x) : fract(q.y))); float s = mix(over > .5 ? .55 + .9 * t : .3 + .45 * t, .72, smoothstep(.25, .7, fw * k)); if (fill.a > 0.) return mix(a, b, smoothstep(-1.2, 1.6, f.x)) * (up > 0. ? .8 + .3 * s : .93 + .09 * s); return a * (up > 0. ? s * 1.5 : .9 + .14 * s); }
  if (m == 18u) { return mix(a, b, smoothstep(.1, .9, 1. - nv)); }
  if (m == 19u) { vec3 c = a; if (abs(ln.y) < .5) { vec2 q = f * vec2(6.5, 5.); vec2 i = floor(q); vec2 e = abs(fract(q) - .5); float win = (1. - smoothstep(.26, .32, e.x)) * (1. - smoothstep(.24, .3, e.y)); win = mix(win, .28, smoothstep(.4, 1., fw * 6.5)); float on = step(.42, rnd(i + floor(ln.xz * 3.) * 11.)); lineLight = vec2(win * on * (.35 + .65 * rnd(i + 5.)), rnd(i + 2.) * .34); c *= 1. - win * .5 * (1. - on); } else { vec2 q = abs(fract(f * 1.6 + .5) - .5) / fwidth(f * 1.6); float l = 1. - smoothstep(.4, 1.4, min(q.x, q.y)); vec2 i = floor(f * 1.6); c = mix(c, b, .1 + .22 * rnd(i)) * (up > 0. ? 1. + l * .9 : 1. - l * .08); } return c; }
  if (m == 20u) { vec3 h = honey(f * 2.7); float l = 1. - smoothstep(fw * 1.6, fw * 4., h.x); l *= 1. - smoothstep(.06, .16, fw); float t = rnd(h.yz); lineLight = vec2(l * .16, h.y * .05); vec3 c = a * mix(1., .72 + .6 * t, neon > 0. ? 1. : .16); return up > 0. ? mix(c, c * 2.2 + .012, l * .7) : c * (1. - l * .14); }
  return base;
}`;
// gone up close, things run out of the picture: they fade before its edge does
const ENDS = `float ends(vec2 p) { return smoothstep(0., .11, p.x) * smoothstep(1., .93, p.x) * smoothstep(0., .22, p.y) * smoothstep(1., .84, p.y); }`;
// what bright light looks like on a screen: it turns towards white instead of clipping
const FILM = `vec3 film(vec3 c) { float m = max(c.r, max(c.g, c.b)); if (m <= .62) return c; float t = .62 + .38 * (1. - exp(-(m - .62) / .55)); c *= t / m; return mix(c, vec3(t), clamp((m - 1.1) * .1, 0., .55)); }
vec3 srgb(vec3 k) { return mix(k * 12.92, 1.055 * pow(max(k, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, k)); }`;
const FS = `${COMMON}
in vec3 w; in vec3 n; in vec3 bary; in float u; in vec3 lp; in vec3 ln; flat in uint mat; flat in vec4 st; flat in vec4 fill; flat in vec4 ex; layout(location=0) out vec4 o; layout(location=1) out vec4 g;
uniform vec3 mats[21]; uniform vec4 how[21]; uniform vec3 duo; uniform float mesh; uniform vec3 line; uniform vec3 empty; uniform float px; uniform vec4 fold; uniform vec3 rimA; uniform vec3 rimB; uniform vec4 floorAt; uniform vec2 full; uniform vec3 back; uniform float veil; uniform float last; uniform vec3 hue[3]; ${LIT} ${COILS} ${FILM} ${COAT} ${ENDS}
void main() {
  if (fold.x > 0. && w.y < fold.y) discard; vec3 V = normalize(eye - w); vec3 N = normalize(n); if (dot(N, V) < 0.) N = -N; vec4 h = how[mat]; vec3 base = mats[mat]; float shine = h.w; float a = 1.; vec3 own = vec3(0); vec3 run = vec3(0);
  if (mat == 5u) {
    float e = fwidth(u) * .75 + 1e-4; float on = st.x <= 0. ? 0. : 1. - smoothstep(st.x - e, st.x + e, u);
    if (neon > 0.) { base = mix(empty, vec3(.02), on); if (fill.a > 0.) own = fill.rgb * on * 1.5 * ex.z; else run = coil(ex.x + u * ex.y) * on * 1.45 * ex.z; } else { base = mix(empty * .82, fill.rgb, on); shine += st.z * step(u, st.x); }
  } else if (mat == 6u || mat == 10u) { base = mix(base, fill.rgb, fill.a); shine += st.z; }
  else if (mat == 12u) { if (neon > 0.) { if (fill.a > 0.) own = fill.rgb * 2.2 * ex.z; else run = coil(ex.x + u * ex.y) * 2.1 * ex.z; base = vec3(.02); } else base = mix(base, fill.rgb, fill.a); }
  else if (mat >= 16u) { vec2 l; base = coat(mat, base, duo, fill, lp, ln, max(dot(N, V), 0.), neon, l); if (neon > 0.) run = coil(ex.x + l.y) * l.x * (mat == 19u ? 1.25 : 1.) * ex.z; else if (mat == 19u) base = mix(base, base * .62, l.x); }
  else base = mix(base, fill.rgb, st.y);
  vec3 lit = amb * (.75 + .25 * N.y); vec3 spec = vec3(0); float gloss = h.x; float nv = max(dot(N, V), 0.);
  for (int i = 0; i < ${K}; i++) {
    float nl = dot(N, ld[i]); if (nl <= 0.) continue; float v = shadows > 0. ? seen(i, w, N) : .9; lit += lc[i] * nl * v;
    if (h.y > 0.) { vec3 H = normalize(ld[i] + V); spec += lc[i] * v * h.y * pow(max(dot(N, H), 0.), gloss) * (gloss + 2.) * .04 * nl; }
  }
  vec3 R = reflect(-V, N); float rim = pow(1. - nv, 4.); vec3 col;
  if (neon > 0.) {
    // the room it stands in: long lamps overhead and a coloured panel on either side, near enough to slide along a surface
    float S = floorAt.w; vec3 c = w - vec3(floorAt.x, floorAt.y, floorAt.z); vec2 q = (c.xz + R.xz * (S * 1.5 - c.y) / max(R.y, .06)) / S; float up = smoothstep(.03, .25, R.y);
    float bars = up * (smoothstep(.16, .06, abs(q.x + .55)) + .7 * smoothstep(.1, .03, abs(q.x - .1)) + .5 * smoothstep(.14, .05, abs(q.x - .75))) * smoothstep(1.7, .9, abs(q.y));
    if (fold.x > 0.) bars *= .12; vec3 A = normalize(vec3(-1.25, .42, -.5) * S - c); vec3 B = normalize(vec3(1.25, .4, -.45) * S - c); vec3 room = vec3(.03, .028, .04) + vec3(1., .97, .94) * bars * .8 + (rimA * pow(max(dot(R, A), 0.), 14.) + rimB * pow(max(dot(R, B), 0.), 14.)) * mix(.62, .3, h.z);
    vec3 F = mix(vec3(.045), base, h.z); F += (1. - F) * rim * h.y; col = base * lit * (1. - h.z * .75) + room * F * (h.y + h.z) + spec + base * shine + own;
    float soak = dot(base, vec3(.333)) * (1. - h.z * .5) + .05 + h.y * .06; run += lamps(w, N, mat == 13u ? .9 : .15) * (mat == 13u ? .55 : soak); if (h.y > .5) run += lamps(w, normalize(mix(N, R, .75)), 0.) * h.y * .05;
  } else {
    float sky = smoothstep(-.35, .9, R.y) * .85 + smoothstep(.55, .75, R.y) * smoothstep(.98, .8, R.y) * .35; col = base * mix(lit, lit * .45 + vec3(sky), h.z) + spec + base * shine + rim * h.y * .5 * lit;
  }
  if (mat == 7u) { if (neon > 0.) { a = .05 + rim * .45; col = (rimA * step(0., -R.x) + rimB * step(0., R.x)) * rim * .55 + vec3(.5, .5, .55) * rim * .5 + spec * .5; run *= .4; } else { a = .10 + rim * .5; col = mix(vec3(1), base, .4) * (.35 + .9 * rim) + spec; } }
  vec3 d = bary / max(fwidth(bary), vec3(1e-6)); float wire = 1. - smoothstep(px * .4, px * 1.1, min(d.x, min(d.y, d.z))); vec3 e3 = fwidth(bary); float fine = 1. - smoothstep(.12, .5, max(e3.x, max(e3.y, e3.z)));
  float m = max(mesh * (mat == 7u ? .4 : 1.), 0.); float wm = wire * m * mix(.22, .85, fine) * (mat == 5u || mat == 12u ? .4 : 1.); col = mix(col, line, wm); run *= 1. - wm * .7; a = max(a, wire * m * .5 * fine);
  if (st.w > 0.) { if (st.w > .99 && wire < .3) discard; float keep = smoothstep(st.w - .12, st.w, 1.); col = mix(line, col, keep); run *= keep; }
  if (ex.w > 0.) { col = mix(col, back, ex.w * .88); run *= 1. - ex.w * .95; if (mat == 7u) a *= 1. - ex.w * .8; } // what is not looked at steps back
  if (last > 0.) { vec3 c = col + run.r * hue[0] + run.g * hue[1] + run.b * hue[2]; c = mix(c, back, veil * (1. - ends(gl_FragCoord.xy / full))); o = vec4(srgb(clamp(film(c), 0., 1.)), 1); g = vec4(0); return; }
  float k = fold.x > 0. ? fold.z * exp(-(w.y - fold.y) * fold.w) * smoothstep(0., .16, gl_FragCoord.y / full.y) : 1.; o = vec4(col * a, a) * k; g = vec4(run, a) * k;
}`;
const GVS = `${COMMON}
uniform mat4 vp; uniform vec4 floorAt; out vec3 w; void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; w = vec3(floorAt.x + c.x * floorAt.w * 2.6, floorAt.y, floorAt.z + c.y * floorAt.w * 2.6); gl_Position = vp * vec4(w, 1); }`;
const GFS = `${COMMON}
in vec3 w; layout(location=0) out vec4 o; layout(location=1) out vec4 g; uniform vec4 floorAt; uniform vec2 full; uniform vec3 dusk; uniform vec4 pool; uniform vec3 line; uniform float mesh; uniform float shade; ${LIT} ${COILS}
void main() {
  float all = 0.; float got = 0.; for (int i = 0; i < ${K}; i++) { float p = lk[i] * max(ld[i].y, 0.); all += p; got += p * seen(i, w, vec3(0, 1, 0)); }
  float r = length(w.xz - floorAt.xz) / floorAt.w; float fade = 1. - smoothstep(.9, 2.3, r); float s = (1. - got / max(all, 1e-4)) * shade * fade;
  float glow = pool.a * exp(-r * r * 1.7) * (1. - s * .8); vec2 l = abs(fract(w.xz - .5) - .5) / fwidth(w.xz); float grid = (1. - smoothstep(.4, 1.3, min(l.x, l.y))) * (mix(.05, .011, neon) + .22 * mesh) * (1. - smoothstep(.35, 1.5, r));
  vec2 e = gl_FragCoord.xy / full; float edge = smoothstep(0., .07, e.x) * smoothstep(1., .93, e.x) * smoothstep(0., .1, e.y) * smoothstep(1., .88, e.y); s *= edge; glow *= edge; grid *= edge;
  o = vec4(dusk, 1) * s; o = o * (1. - glow) + vec4(pool.rgb, 1) * glow; o = o * (1. - grid) + vec4(line, 1) * grid; g = vec4(neon > 0. ? lamps(w, vec3(0, 1, 0), .1) * .16 * edge * (1. - s * .5) : vec3(0), o.a);
}`;
const FULL = `${COMMON}
out vec2 uv; void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(uv * 2. - 1., 0, 1); }`;
const COPY = `${COMMON}
in vec2 uv; layout(location=0) out vec4 o; layout(location=1) out vec4 q; uniform sampler2D a; uniform sampler2D b; void main() { o = texture(a, uv); q = texture(b, uv); }`;
// the haze around bright things: keep only what is brighter than paper, then blur it, small and wide
const BRIGHT = `${COMMON}
in vec2 uv; layout(location=0) out vec4 o; layout(location=1) out vec4 q; uniform sampler2D a; uniform sampler2D b; uniform vec2 px; uniform float cut;
vec3 four(sampler2D t) { return (texture(t, uv + px * vec2(1, 1)).rgb + texture(t, uv + px * vec2(-1, 1)).rgb + texture(t, uv + px * vec2(1, -1)).rgb + texture(t, uv + px * vec2(-1, -1)).rgb) * .25; }
vec3 over(vec3 c) { float m = max(c.r, max(c.g, c.b)); return c * smoothstep(cut * .7, cut * 1.3, m); }
void main() { vec3 x = four(a); vec3 y = four(b); o = vec4(cut > 0. ? over(x) : x, 1); q = vec4(cut > 0. ? over(y) : y, 1); }`;
const BLUR = `${COMMON}
in vec2 uv; layout(location=0) out vec4 o; layout(location=1) out vec4 q; uniform sampler2D a; uniform sampler2D b; uniform vec2 px;
void main() { o = texture(a, uv) * .1964; q = texture(b, uv) * .1964; for (int i = 0; i < 3; i++) { float d = i == 0 ? 1.411 : i == 1 ? 3.294 : 5.176; float k = i == 0 ? .2969 : i == 1 ? .0944 : .0105; o += (texture(a, uv + px * d) + texture(a, uv - px * d)) * k; q += (texture(b, uv + px * d) + texture(b, uv - px * d)) * k; } }`;
const SHOW = `${COMMON}
in vec2 uv; out vec4 o; uniform sampler2D a; uniform sampler2D b; uniform sampler2D ga; uniform sampler2D gb; uniform sampler2D na; uniform sampler2D ng; uniform sampler2D wa; uniform sampler2D wg; uniform highp sampler2D z; uniform float mixed; uniform float neon; uniform float haze; uniform float veil; uniform vec3 hue[3]; uniform vec3 bg; ${FILM} ${ENDS}
vec3 tone(vec3 c) { vec3 hi = .8 + .2 * (1. - exp(-(c - .8) / .2)); return mix(c, hi, step(.8, c)); } vec3 paint(vec3 g) { return g.r * hue[0] + g.g * hue[1] + g.b * hue[2]; }
void main() {
  float show = 1. - veil * (1. - ends(uv)); vec4 c = mix(texture(a, uv), texture(b, uv), mixed) * show; float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5; gl_FragDepth = texture(z, uv).r;
  if (neon > 0.) {
    vec2 e = min(uv, 1. - uv); float soft = haze * smoothstep(0., .07, e.x) * smoothstep(0., .13, e.y); // no hard end where the canvas stops
    vec3 l = c.rgb + paint(mix(texture(ga, uv).rgb, texture(gb, uv).rgb, mixed)) * show + (texture(na, uv).rgb + paint(texture(ng, uv).rgb)) * soft + (texture(wa, uv).rgb + paint(texture(wg, uv).rgb)) * soft * 1.5;
    // worked out over the colour of the page, then given as what has to be laid on top of it
    vec3 done = srgb(clamp(film(l + bg * (1. - c.a)), 0., 1.)) + n / 200.; o = vec4(max(done - srgb(bg) * (1. - c.a), 0.), c.a); return;
  }
  vec3 k = c.a > 1e-4 ? c.rgb / c.a : vec3(0); k = srgb(tone(k)); k += n / 255.; o = vec4(clamp(k, 0., 1.) * c.a, c.a + n / 255. * step(.002, c.a) * step(c.a, .998));
}`;
const DVS = `${COMMON}
layout(location=0) in vec3 p; layout(location=3) in uvec2 q; ${PLACE} uniform mat4 vp; void main() { gl_Position = vp * vec4(world(p, q.x), 1); }`;
const DFS = `${COMMON}
void main() {}`;

const halton = (i, b) => { let f = 1; let r = 0; for (let n = i; n > 0; n = Math.floor(n / b)) { f /= b; r += f * (n % b); } return r; };
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
export const linear = (hex) => [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, powerPreference: 'low-power', preserveDrawingBuffer: false }); if (!gl) throw new Error('no webgl2'); if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no float buffers');
    this.canvas = canvas; this.gl = gl; this.prog = Object.fromEntries([['main', VS, FS], ['ground', GVS, GFS], ['depth', DVS, DFS], ['copy', FULL, COPY], ['bright', FULL, BRIGHT], ['blur', FULL, BLUR], ['show', FULL, SHOW]].map(([k, v, f]) => [k, this.compile(v, f)])); this.empty = gl.createVertexArray();
    this.sh = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sh); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT16, MAP, MAP, K); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    this.shf = Array.from({ length: K }, (_, i) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.sh, 0, i); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); return f; }); this.partTex = gl.createTexture();
    this.cam = { yaw: -0.5, pitch: 0.35, dist: 20, at: [0, 0, 0], fov: 0.42, shift: [0, 0], blur: 0 }; this.mesh = 0; this.apart = 0; this.build = 1; this.w = this.h = 0; this.front = 0; this.lightSet = -1; this.round = 0; this.hue = new Float32Array(9).fill(1);
  }
  compile(v, f) {
    const { gl } = this; const p = gl.createProgram(); for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link'); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); } return { p, u };
  }
  size(w, h) {
    if (w === this.w && h === this.h) return; const { gl } = this; this.w = w; this.h = h; this.canvas.width = w; this.canvas.height = h; for (const t of this.old || []) t(); this.old = [];
    const tex = (fmt, filter, tw = w, th = h) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, tw, th); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); this.old.push(() => gl.deleteTexture(t)); return t; }; const fb = () => { const f = gl.createFramebuffer(); this.old.push(() => gl.deleteFramebuffer(f)); gl.bindFramebuffer(gl.FRAMEBUFFER, f); return f; };
    const two = (tw = w, th = h) => { const f = fb(); const t = [0, 1].map((i) => { const x = tex(gl.RGBA16F, gl.LINEAR, tw, th); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); return x; }); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); return { f, t, w: tw, h: th }; };
    const samples = Math.min(w * h > 1.4e6 ? 2 : 4, gl.getParameter(gl.MAX_SAMPLES)); this.msaa = fb(); for (const [at, fmt] of [[gl.COLOR_ATTACHMENT0, gl.RGBA16F], [gl.COLOR_ATTACHMENT1, gl.RGBA16F], [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24]]) { const r = gl.createRenderbuffer(); this.old.push(() => gl.deleteRenderbuffer(r)); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmt, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); } gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.one = two(); this.zTex = tex(gl.DEPTH_COMPONENT24, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, this.one.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.zTex, 0); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer');
    const small = (d) => [Math.max(8, Math.round(w / d)), Math.max(8, Math.round(h / d))]; this.sum = [0, 1].map(() => ({ ...two(), near: [two(...small(4)), two(...small(4))], wide: [two(...small(14)), two(...small(14))] })); this.round = 0;
  }
  load(model) {
    const { gl } = this; for (const v of Object.values(this.vao || {})) { gl.deleteVertexArray(v.a); gl.deleteBuffer(v.b); } this.vao = {}; this.model = model;
    for (const [k, pts] of Object.entries(model.sets)) { const a = gl.createVertexArray(); const b = gl.createBuffer(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, pts.bytes(), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 24, 12); gl.enableVertexAttribArray(2); gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, 24, 16); gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 2, gl.UNSIGNED_SHORT, 24, 20); this.vao[k] = { a, b, n: pts.n }; }
    gl.bindVertexArray(null); gl.deleteTexture(this.partTex); this.partTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.partTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ROW, model.parts.length); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); this.data = new Float32Array(ROW * 4 * model.parts.length); this.bounds(); this.reset();
  }
  // the ball everything fits in, taken apart or not
  bounds() { const lo = [1e9, 1e9, 1e9]; const hi = [-1e9, -1e9, -1e9]; for (const p of this.model.parts) for (const e of [0, 1]) for (let c = 0; c < 8; c++) { const w = apply(this.matrix(p, e, 1), [0, 1, 2].map((k) => p.box[c >> k & 1][k])); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], w[k]); hi[k] = Math.max(hi[k], w[k]); } } this.ball = { c: lo.map((v, i) => (v + hi[i]) / 2), r: Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2 + 0.2, floor: this.model.floor ?? lo[1] }; }
  // how far one part has moved: parts leave one after the other, and arrive the same way
  ease(p, t) { const x = Math.max(0, Math.min(1, t * 1.6 - (p.order || 0) * 0.6)); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; }
  matrix(p, apart = this.apart, build = this.build) {
    const e = this.ease(p, apart); const b = 1 - this.ease(p, build); const at = p.at.map((v, i) => v + p.out[i] * e + (i === 1 ? b * 1.4 + p.lift : 0)); let m = place(...at); if (p.rot) m = mul(m, turn(...p.rot)); if (p.spun) m = mul(m, turn(0, 0, p.spun)); const g = 1 + ((p.grow || 1) - 1) * e; if (p.size || g !== 1) for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= g * (p.size ? p.size[c] : 1); return m;
  }
  parts() {
    const { gl, data } = this; const lamps = []; for (const p of this.model.parts) { const m = this.matrix(p); const o = p.i * ROW * 4; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[o + r * 4 + c] = m[c * 4 + r]; const b = this.ease(p, this.build); data.set([p.level, p.tint, p.glow, b >= 1 ? 0 : 1.12 * (1 - b) + 0.0001, ...(p.fill || this.look.fill), p.fill ? 1 : 0, p.phase, p.span, p.power, p.dim || 0], o + 12); for (const l of p.lamp ? (Array.isArray(p.lamp[0]) ? p.lamp : [p.lamp]) : []) lamps.push([...apply(m, l), l[3], l[4] + p.phase, l[5] * p.power * b * (1 - (p.dim || 0) * 0.8)]); }
    gl.bindTexture(gl.TEXTURE_2D, this.partTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, this.model.parts.length, gl.RGBA, gl.FLOAT, data); lamps.sort((a, b) => b[5] * b[3] - a[5] * a[3]); this.lampAt = new Float32Array(LAMPS * 4); this.lampHow = new Float32Array(LAMPS * 2); lamps.slice(0, LAMPS).forEach((l, i) => { this.lampAt.set(l.slice(0, 4), i * 4); this.lampHow.set(l.slice(4), i * 2); });
  }
  // colours for light or dark, all in linear light
  colours(look) { this.look = look; this.mats = new Float32Array(look.mats.flat()); this.how = new Float32Array(look.how.flat()); this.reset(); }
  view(jx = 0, jy = 0, lx = 0, ly = 0) {
    const c = this.cam; const cy = Math.cos(c.pitch); this.eye = [c.at[0] + c.dist * cy * Math.sin(c.yaw), c.at[1] + c.dist * Math.sin(c.pitch), c.at[2] + c.dist * cy * Math.cos(c.yaw)]; const P = lens(c.fov, this.w / this.h, Math.max(0.5, c.dist - this.ball.r * 2.2), c.dist + this.ball.r * 3.5); const V = look(this.eye, c.at);
    P[8] -= c.shift[0] + jx * 2 / this.w + lx * P[0] / c.dist; P[9] -= c.shift[1] + jy * 2 / this.h + ly * P[5] / c.dist; if (lx || ly) { V[12] -= lx; V[13] -= ly; } return mul(P, V);
  }
  // quick: while parts move, half of the shadows are drawn anew each time; the others are one frame old
  lights(n) {
    if (this.lightSet === n && !this.moved) return; this.lightSet = n; const { gl } = this; const L = this.look; const { c, r } = this.ball; const cone = (to, spread, i, of) => { const k = unit(to); const s = unit([k[2], 0, -k[0]]); const t = [s[1] * k[2] - s[2] * k[1], s[2] * k[0] - s[0] * k[2], s[0] * k[1] - s[1] * k[0]].map((v) => -v); const q = spread * Math.sqrt((i + halton(n * K + i + 1, 2)) / of); const f = (n * 0.618 + i / of) * Math.PI * 2; return unit(k.map((v, j) => v + q * (Math.cos(f) * s[j] + Math.sin(f) * t[j]))); }; this.L = [];
    const rims = L.rims || []; const keys = 3 - Math.min(1, rims.length); const sky = K - keys - rims.length; const add = (d, col, w, i) => this.L.push({ d, col: col.map((v) => v * w), w, m: sun(d, c, r, n * 2.4 + i) });
    for (let i = 0; i < keys; i++) add(cone(L.key, L.spread, i, keys), L.keyColour, L.keyPower / keys, i); rims.forEach((x, i) => add(cone(x.from, 0.25, 0, 1), x.colour, x.power, 3 + i));
    for (let i = 0; i < sky; i++) { const j = n * K + i + 4; const y = Math.sqrt((i + halton(j, 2)) / sky * 0.94 + 0.03); const f = ((i + halton(n + 1, 3)) / K + n * 0.618034 + i * 0.3819) * Math.PI * 2; const q = Math.sqrt(1 - y * y); add([q * Math.cos(f), y, q * Math.sin(f)], L.skyColour, L.skyPower / sky, 5 + i); }
    const { p, u } = this.prog.depth; gl.useProgram(p); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.viewport(0, 0, MAP, MAP); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.partTex); gl.uniform1i(u.parts, 0); gl.bindVertexArray(this.vao.solid.a);
    this.half = this.quick ? 1 - (this.half || 0) : -1; for (let i = 0; i < K; i++) { if (this.half >= 0 && i % 2 !== this.half) continue; gl.bindFramebuffer(gl.FRAMEBUFFER, this.shf[i]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(u.vp, false, this.L[i].m); gl.drawArrays(gl.TRIANGLES, 0, this.vao.solid.n); } gl.disable(gl.POLYGON_OFFSET_FILL); this.moved = false;
  }
  bind({ p, u }, vp, { fold = [0, 0, 0, 0], blurry = [0, 0], last = 0, shadows = 1 } = {}) {
    const { gl } = this; const L = this.look; gl.useProgram(p); gl.uniformMatrix4fv(u.vp, false, vp); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.partTex); gl.uniform1i(u.parts, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sh); gl.uniform1i(u.sh, 1); gl.uniformMatrix4fv(u.lm, false, this.L.flatMap((x) => [...x.m])); gl.uniform3fv(u.ld, this.L.flatMap((x) => x.d)); gl.uniform3fv(u.lc, this.L.flatMap((x) => x.col)); gl.uniform1fv(u.lk, this.L.map((x) => x.w));
    const { c, r, floor } = this.ball; const eye = fold[0] ? [this.eye[0], 2 * floor - this.eye[1], this.eye[2]] : this.eye; gl.uniform3fv(u.eye, eye); gl.uniform3fv(u.amb, L.ambient); gl.uniform1f(u.mesh, this.mesh); gl.uniform3fv(u.line, L.line); gl.uniform1f(u.shadows, shadows); gl.uniform3fv(u.mats, this.mats); gl.uniform4fv(u.how, this.how); gl.uniform3fv(u.empty, L.empty); gl.uniform3fv(u.duo, L.duo); gl.uniform1f(u.px, Math.max(1, this.ratio || 1)); gl.uniform4f(u.floorAt, c[0], floor, c[2], r); gl.uniform3fv(u.dusk, L.dusk); gl.uniform4fv(u.pool, L.pool); gl.uniform1f(u.shade, L.shade); gl.uniform2f(u.full, this.w, this.h); gl.uniform3fv(u.back, L.page); gl.uniform1f(u.veil, this.veil || 0);
    gl.uniform1f(u.neon, L.neon ? 1 : 0); gl.uniform4fv(u.fold, fold); gl.uniform2fv(u.blurry, blurry); gl.uniform1f(u.last, last); gl.uniform3fv(u.hue, this.hue); gl.uniform3fv(u.rimA, L.rimA || [0, 0, 0]); gl.uniform3fv(u.rimB, L.rimB || [0, 0, 0]); gl.uniform4fv(u.lampAt, this.lampAt); gl.uniform2fv(u.lampHow, this.lampHow);
  }
  scene(vp, blurry) {
    const { gl } = this; const L = this.look; const { main, ground } = this.prog; const draw = (set) => { if (this.vao[set].n) { gl.bindVertexArray(this.vao[set].a); gl.drawArrays(gl.TRIANGLES, 0, this.vao[set].n); } }; gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaa); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); const floor = this.model.floor !== null;
    // first what the floor mirrors, then the floor over it, then the things themselves
    if (L.neon && floor) { this.bind(main, vp, { fold: [1, this.ball.floor, L.mirror, this.model.sheen || 0.42], blurry }); draw('solid'); }
    const over = () => { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }; const ground1 = () => { over(); this.bind(ground, vp); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true); gl.disable(gl.BLEND); }; if (L.neon && floor) ground1();
    this.bind(main, vp); draw('solid'); if (!L.neon && floor) ground1(); over(); if (this.vao.glass.n) { this.bind(main, vp); draw('glass'); } gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaa); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.one.f); const all = [0, 0, this.w, this.h, 0, 0, this.w, this.h]; gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.blitFramebuffer(...all, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST); if (L.neon) { gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]); gl.blitFramebuffer(...all, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
  }
  full(prog, set) { const { gl } = this; gl.useProgram(prog.p); set(prog.u); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  tex(u, list) { const { gl } = this; list.forEach(([k, x], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(u[k], i); }); }
  // one more picture into a sum; the first one replaces what was there
  add(to, round, haze = true) {
    const { gl } = this; this.parts(); this.lights(round); const a = Math.sqrt(halton(round + 1, 5)); const f = round * 2.399963; const rough = 0.055; const b = a * this.cam.blur; this.scene(this.view(...(round ? [halton(round, 2) - 0.5, halton(round, 3) - 0.5, b * Math.cos(f), b * Math.sin(f)] : [0, 0, 0, 0])), round ? [rough * a * Math.cos(f * 1.7), rough * a * Math.sin(f * 1.7)] : [0, 0]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sum[to].f); gl.disable(gl.DEPTH_TEST); if (round) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 1 / (round + 1)); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); } else gl.disable(gl.BLEND); this.full(this.prog.copy, (u) => this.tex(u, [['a', this.one.t[0]], ['b', this.one.t[1]]])); gl.disable(gl.BLEND); if (haze && this.look.neon) this.haze(to);
  }
  haze(i) {
    const { gl } = this; const s = this.sum[i]; const pass = (prog, from, to, px, cut) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h); this.full(prog, (u) => { this.tex(u, [['a', from.t[0]], ['b', from.t[1]]]); gl.uniform2fv(u.px, px); gl.uniform1f(u.cut, cut); }); }; gl.disable(gl.DEPTH_TEST);
    for (const [from, [a, b], cut] of [[s, s.near, 0.75], [s.near[0], s.wide, 0]]) { pass(this.prog.bright, from, a, [1 / from.w, 1 / from.h], cut); for (let k = 0; k < 2; k++) { pass(this.prog.blur, a, b, [1 / a.w, 0], 0); pass(this.prog.blur, b, a, [0, 1 / a.h], 0); } }
  }
  show(mixed = 0) {
    const { gl } = this; const L = this.look; const [a, b] = [this.sum[this.front], this.sum[1 - this.front]]; const h = mixed > 0.5 ? b : a; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.w, this.h); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true);
    this.full(this.prog.show, (u) => { this.tex(u, [['a', a.t[0]], ['b', b.t[0]], ['ga', a.t[1]], ['gb', b.t[1]], ['na', h.near[0].t[0]], ['ng', h.near[0].t[1]], ['wa', h.wide[0].t[0]], ['wg', h.wide[0].t[1]], ['z', this.zTex]]); gl.uniform1f(u.mixed, mixed); gl.uniform1f(u.neon, L.neon ? 1 : 0); gl.uniform1f(u.haze, L.haze || 0); gl.uniform1f(u.veil, this.veil || 0); gl.uniform3fv(u.hue, this.hue); gl.uniform3fv(u.bg, L.page); }); gl.depthFunc(gl.LEQUAL);
    if (this.vao.live.n) { this.parts(); this.bind(this.prog.main, this.view(), { last: 1, shadows: 0 }); gl.bindVertexArray(this.vao.live.a); gl.drawArrays(gl.TRIANGLES, 0, this.vao.live.n); }
  }
  reset() { this.round = 0; this.moved = true; this.lightSet = -1; }
  screen(p, vp = this.view()) { const [x, y, w] = project(vp, p); return [(x * 0.5 + 0.5), (0.5 - y * 0.5), w]; }
  spot(part, local = part.pin) { return apply(this.matrix(part), local); }
  // the part under a point of the canvas: a ray against every box
  hit(x, y) { // what is inside a case comes before the case
    const c = this.cam; this.view(); const V = look(this.eye, c.at); const t = Math.tan(c.fov / 2); const nx = (x * 2 - 1 - c.shift[0]) * t * this.w / this.h; const ny = (1 - y * 2 - c.shift[1]) * t; const d = unit([0, 1, 2].map((i) => V[i * 4] * nx + V[i * 4 + 1] * ny - V[i * 4 + 2])); let best = null; let near = 1e9; let shell = null; let far = 1e9;
    for (const p of this.model.parts) { if (!p.pick) continue; const m = this.matrix(p); const q2 = [0, 1, 2].map((i) => m[i * 4] ** 2 + m[i * 4 + 1] ** 2 + m[i * 4 + 2] ** 2); const inv = (v) => [0, 1, 2].map((i) => (m[i * 4] * v[0] + m[i * 4 + 1] * v[1] + m[i * 4 + 2] * v[2]) / q2[i]); const o = inv([0, 1, 2].map((i) => this.eye[i] - m[12 + i])); const q = inv(d); let a = 0; let b = 1e9; for (let i = 0; i < 3; i++) { const u = (p.box[0][i] - o[i]) / q[i]; const v = (p.box[1][i] - o[i]) / q[i]; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); } if (a > b) continue; if (p.pick.endsWith('case')) { if (a < far) { far = a; shell = p; } } else if (a < near) { near = a; best = p; } }
    return best || shell;
  }
  // move back until everything fits a part of the canvas: left, top, right, bottom from 0 to 1
  // only: some of the parts; the camera then turns around those
  fit([l, t, r, b] = [0.05, 0.05, 0.95, 0.95], only = null) {
    const c = this.cam; const pts = []; for (const p of this.model.parts) { if (only ? !only(p) : p.loose) continue; const m = this.matrix(p, this.goal ?? this.apart, 1); for (let k = 0; k < 8; k++) pts.push(apply(m, [0, 1, 2].map((i) => p.box[k >> i & 1][i]))); } if (!pts.length) return; c.at = only ? [0, 1, 2].map((i) => (Math.min(...pts.map((p) => p[i])) + Math.max(...pts.map((p) => p[i]))) / 2) : this.ball.c.slice(); c.shift = [0, 0]; const least = only ? 2 : this.ball.r * 1.3;
    let lo; let hi; const span = () => { const vp = this.view(); lo = [9, 9]; hi = [-9, -9]; for (const p of pts) { const [x, y] = project(vp, p); lo = [Math.min(lo[0], x), Math.min(lo[1], y)]; hi = [Math.max(hi[0], x), Math.max(hi[1], y)]; } }; c.dist = this.ball.r * 6; for (let i = 0; i < 12; i++) { span(); const k = Math.max((hi[0] - lo[0]) / 2 / (r - l), (hi[1] - lo[1]) / 2 / (b - t)); c.dist = Math.max(least, c.dist * k); if (Math.abs(k - 1) < 0.002) break; }
    span(); c.shift = [(l + r - 1) - (lo[0] + hi[0]) / 2, (1 - t - b) - (lo[1] + hi[1]) / 2];
  }
  close() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
export { K, ROUNDS, identity, dir };
