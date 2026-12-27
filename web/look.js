// The owner's own look: one main colour, light or dark, a background and how
// glassy the cards are. Everything else is worked out from that, in a colour
// space where equal steps look equal, so text stays readable for any choice.
import { ROOT } from './base.js';

export const LOOK = { style: 'glass', mode: 'dark', accent: '#a996f5', tone: null, colour: 60, background: 'ribbons', dim: 30, blur: 0, motion: true, glass: 50, frost: 36, corners: 20, font: 'system', v: '' };
export const PRESETS = {
  violet: {}, graphite: { accent: '#b9b2d8', tone: '#6f7480', colour: 14, background: 'glow', dim: 10 }, sea: { accent: '#5fc9c4', colour: 55, background: 'ribbons' }, rose: { accent: '#f29bb5', colour: 52, background: 'glow', dim: 15 },
  forest: { accent: '#8ccf8f', tone: '#5f8f6f', colour: 45, background: 'mesh', dim: 25 }, amber: { accent: '#f0b45e', tone: '#8a6a4a', colour: 40, background: 'glow', dim: 20 }, day: { mode: 'light', accent: '#7b66d9', colour: 60, background: 'ribbons', dim: 20, glass: 60 }, paper: { mode: 'light', accent: '#b0673a', tone: '#c9a27a', colour: 45, background: 'dots', dim: 0, glass: 75, frost: 10, font: 'serif' },
};
// The other style: a gaming rig on a black stage, with looks of its own; every setting works in both.
export const RIG = { style: 'rig', mode: 'dark', accent: '#a98bff', tone: '#8d80b8', colour: 40, background: 'studio', dim: 0, blur: 0, motion: true, glass: 92, frost: 0, corners: 10, font: 'system' };
export const RIG_PRESETS = { neon: RIG, lava: { ...RIG, accent: '#ff8a5c', tone: '#a8857a', colour: 30 }, aurora: { ...RIG, accent: '#4fdcae', tone: '#7a9a92', colour: 30 }, sakura: { ...RIG, accent: '#ff8fc7', tone: '#a8809a', colour: 34 }, white: { ...RIG, mode: 'light', accent: '#8f79e0', tone: '#8d84a8', colour: 34 } };
// What somebody sees who never chose a look. LOOK stays the base every saved look is measured from.
export const START = { ...LOOK, ...RIG };
export const presetsOf = (look) => (look.style === 'rig' ? RIG_PRESETS : PRESETS);
const FONT = { system: '"Inter", "Segoe UI Variable", "Segoe UI", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif', serif: 'Georgia, "Noto Serif TC", "Source Han Serif TC", "Songti TC", PMingLiU, serif', kai: '"Segoe UI", "DFKai-SB", "BiauKai", "Kaiti TC", "KaiTi", serif', mono: '"Cascadia Code", "SF Mono", Consolas, "Noto Sans Mono CJK TC", "Microsoft JhengHei", monospace' };

// ---------- colour: sRGB <-> OKLCH ----------
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); const gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function toLch(hex) {
  const [r, g, b] = rgb(hex).map((v) => lin(v / 255)); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b); const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b); const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s; const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s; const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s; return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
function raw(L, C, h) { const a = C * Math.cos(h * Math.PI / 180); const b = C * Math.sin(h * Math.PI / 180); const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3; const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3; const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]; }
// less colourful until the screen can show it
export function hex(L, C, h) { L = Math.min(1, Math.max(0, L)); let c = C; for (let i = 0; i < 40 && c > 0; i++) { if (raw(L, c, h).every((v) => v > -0.0005 && v < 1.0005)) break; c *= 0.92; } return `#${raw(L, c, h).map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0')).join('')}`; }
const lum = (x) => { const [r, g, b] = rgb(x).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// the nearest lightness in one direction that reads well on a background
function readable(L, C, h, on, want, dir) { for (let l = L; l >= 0 && l <= 1; l += dir * 0.01) if (contrast(hex(l, C, h), on) >= want) return hex(l, C, h); return dir > 0 ? '#ffffff' : '#000000'; }

export function palette(look) {
  const o = { ...LOOK, ...look }; const light = o.mode === 'light'; const [, aC, aH] = toLch(o.accent); const [, tC, tH] = toLch(o.tone || o.accent); const k = o.colour / 60 * Math.min(1, tC / 0.1); const T = (L, C) => hex(L, C * k, tH); const C1 = Math.min(0.17, aC * 1.05);
  const deep = o.style === 'rig' && !light; const page = light ? T(0.925, 0.03) : deep ? T(0.15, 0.024) : T(0.235, 0.052); const surface = light ? T(0.985, 0.012) : deep ? T(0.215, 0.032) : T(0.33, 0.062); const ink = light ? T(0.25, 0.05) : '#ffffff'; const strong = readable(0.57, C1, aH, '#ffffff', 4.5, -1); const [, , sH] = toLch(strong);
  return {
    light, page, surface, bg: light ? T(0.95, 0.025) : T(0.275, 0.05), ink, text: light ? T(0.24, 0.045) : T(0.97, 0.01), text2: readable(light ? 0.4 : 0.88, 0.03 * k, tH, surface, 7, light ? -1 : 1), text3: readable(light ? 0.5 : 0.79, 0.045 * k, tH, surface, 4.6, light ? -1 : 1),
    accent: readable(light ? 0.5 : 0.87, light ? C1 : Math.min(0.07, aC), aH, surface, 4.6, light ? -1 : 1), strong, strong2: hex(toLch(strong)[0] - 0.05, C1, sH), series: hex(light ? 0.6 : 0.7, Math.max(aC, 0.02), aH), tint: light ? T(0.45, 0.09) : hex(0.87, Math.min(0.07, aC), aH), pop: light ? T(0.985, 0.01) : deep ? T(0.2, 0.03) : T(0.29, 0.056), hue: tH, k, aH, aC,
    rgb: [[0.7, 0.21, 0], [0.72, 0.22, 60], [0.82, 0.15, -95]].map(([L, C, d]) => { const h = (aH + d + 720) % 360; const gold = h > 75 && h < 128; return hex((gold ? 0.85 : L) - (light ? 0.12 : 0), C - (light ? 0.04 : 0), gold ? 82 : h); }), // three colours for LEDs: its own and two that go with it
  };
}

// ---------- backgrounds ----------
let ribbons = null;
function recolour(svg, p) {
  return svg.replace(/#[0-9a-f]{6}/gi, (c) => { const [L, C] = toLch(c); return p.light ? hex(0.985 - 0.27 * L, C * 0.75 * Math.max(0.2, p.k), p.hue) : hex(L, C * Math.max(0.12, p.k), p.hue); });
}
async function wallpaper(o, p) {
  const a = (c, x) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${x})`; }; const s = p.light ? 0.55 : 0.75;
  if (o.background === 'image') return `url("${stored() ? '' : ROOT}/api/look/image?v=${encodeURIComponent(o.v || '')}") center / cover no-repeat, ${p.page}`;
  if (o.background === 'plain') return p.page;
  if (o.background === 'studio') return p.light ? `radial-gradient(64rem 22rem at 50% 24rem, ${hex(0.972, 0.008 * p.k, p.hue)} 0%, ${p.page} 100%)` : `radial-gradient(46rem 26rem at 10% 20rem, ${a(p.rgb[1], 0.09)}, transparent 70%), radial-gradient(46rem 26rem at 90% 18rem, ${a(p.rgb[2], 0.07)}, transparent 70%), ${p.page}`;
  if (o.background === 'dots') return `radial-gradient(circle at 1px 1px, ${a(p.ink === '#ffffff' ? p.tint : p.ink, p.light ? 0.2 : 0.16)} 1.4px, transparent 1.6px) 0 0 / 26px 26px, ${p.page}`;
  if (o.background === 'glow') return `radial-gradient(75% 65% at 78% 8%, ${a(p.series, 0.42 * s)} 0%, transparent 62%), radial-gradient(70% 60% at 8% 95%, ${a(p.strong, 0.45 * s)} 0%, transparent 60%), ${p.page}`;
  if (o.background === 'mesh') { const m = (d, x) => a(hex(p.light ? 0.8 : 0.5, 0.11 * Math.max(0.35, p.k), (p.hue + d + 360) % 360), x * s); return `radial-gradient(55% 60% at 12% 18%, ${m(-38, 0.9)}, transparent 70%), radial-gradient(60% 55% at 88% 12%, ${m(24, 0.85)}, transparent 70%), radial-gradient(65% 60% at 75% 92%, ${m(58, 0.75)}, transparent 70%), radial-gradient(55% 60% at 18% 92%, ${m(0, 0.9)}, transparent 70%), ${p.page}`; }
  try { ribbons ||= await (await fetch('wallpaper.svg')).text(); return `url("data:image/svg+xml,${encodeURIComponent(recolour(ribbons, p))}") center / cover no-repeat`; } catch { return p.page; }
}

// ---------- put it on the page ----------
const VARS = ['--bg', '--surface', '--page', '--glass-tint', '--tint-rgb', '--ink', '--shade', '--text', '--text-2', '--text-3', '--accent', '--accent-strong', '--accent-grad', '--accent-edge', '--accent-soft', '--heading', '--pop', '--s7', '--blur', '--r', '--k-r', '--dim', '--veil', '--bg-blur', '--wallpaper', '--edge', '--edge-hi', '--hair', '--s-other', '--note', '--font', '--cl-fill', '--rgb1', '--rgb2', '--rgb3'];
let turn = 0;
export async function applyLook(look, root = document.documentElement) {
  const mine = ++turn; const o = { ...LOOK, ...(look || {}) }; const s = root.style; const same = Object.keys(LOOK).every((k) => o[k] === LOOK[k]);
  root.dataset.style = o.style === 'rig' ? 'rig' : 'glass'; const told = () => root.dispatchEvent(new CustomEvent('ld-look'));
  if (same) { for (const v of VARS) s.removeProperty(v); root.dataset.mode = 'dark'; root.dataset.motion = 'on'; meta('#241f3a'); if (root === document.documentElement) keepVars(root); return told(); }
  const p = palette(o); const n = (c) => rgb(c).join(','); const set = (k, v) => s.setProperty(k, v); const g = o.glass / 100;
  root.dataset.mode = o.mode; root.dataset.motion = o.motion ? 'on' : 'off'; meta(p.page);
  set('--bg', p.bg); set('--surface', p.surface); set('--page', p.page); set('--ink', n(p.ink)); set('--shade', p.light ? n(hex(0.5, 0.06 * p.k, p.hue)) : '0,0,0'); set('--glass-tint', `rgba(${n(p.light ? '#ffffff' : hex(0.3, 0.062 * p.k, p.hue))},${g})`); set('--tint-rgb', n(p.tint));
  set('--text', p.text); set('--text-2', p.text2); set('--text-3', p.text3); set('--heading', p.text); set('--accent', p.accent); set('--accent-strong', p.strong); set('--accent-grad', `linear-gradient(135deg, ${p.strong}, ${p.strong2})`); set('--accent-edge', `rgba(${n(p.accent)},.45)`); set('--accent-soft', `rgba(${n(p.accent)},.1)`); set('--s7', p.series); set('--pop', p.pop); set('--s-other', p.light ? hex(0.66, 0.02 * p.k, p.hue) : hex(0.62, 0.035 * p.k, p.hue)); set('--note', p.light ? '#8a5a00' : '#fde68a');
  set('--edge', `rgba(${n(p.ink)},${p.light ? 0.12 : 0.1})`); set('--edge-hi', `rgba(${n(p.ink)},.24)`); set('--hair', `rgba(${n(p.ink)},${p.light ? 0.1 : 0.07})`);
  set('--blur', o.frost ? `blur(${o.frost}px) saturate(125%) brightness(${p.light ? 1.04 : 0.88})` : 'none'); set('--r', `${o.corners}px`); set('--k-r', String(o.corners / 20)); set('--veil', n(p.page)); set('--dim', String(o.dim / 100)); set('--bg-blur', `${o.blur}px`); set('--font', FONT[o.font] || FONT.system); set('--cl-fill', p.light ? p.strong : p.series); p.rgb.forEach((c, i) => set(`--rgb${i + 1}`, c)); told();
  const w = await wallpaper(o, p); if (mine !== turn) return; set('--wallpaper', w); if (root === document.documentElement) keepVars(root);
}
// what early.js puts on before anything is drawn the next time
function keepVars(root) { try { const v = {}; for (const k of VARS) { const x = root.style.getPropertyValue(k); if (x && x.length < 4000) v[k] = x; } localStorage.setItem('ld-vars', JSON.stringify({ style: root.dataset.style, mode: root.dataset.mode, motion: root.dataset.motion, meta: document.querySelector('meta[name="theme-color"]')?.content, v })); } catch { /* private window */ } }
export const kept = () => { try { return Boolean(localStorage.getItem('ld-vars')); } catch { return false; } };
function meta(c) { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c); }
// a small picture of a look, for the preset buttons
export function swatch(look) { const o = { ...LOOK, ...look }; const p = palette(o); return `background:radial-gradient(80% 90% at 85% 0%, ${p.series}, transparent 70%), radial-gradient(80% 90% at 0% 100%, ${p.strong}, transparent 70%), ${p.page};--c:${p.light ? 'rgba(255,255,255,.72)' : 'rgba(255,255,255,.16)'};--d:${p.series};--t:${p.text}`; }

// ---------- remembering ----------
export const stored = () => { try { const x = JSON.parse(localStorage.getItem('ld-look')); return x && typeof x === 'object' ? x : null; } catch { return null; } };
export const store = (o) => { try { localStorage.setItem('ld-look', JSON.stringify(o)); } catch { /* private window */ } };
// a look as text, to keep or to give away
export const pack = (o) => btoa(JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== 'v' && v !== LOOK[k])))).replace(/=+$/, '');
export function unpack(s) { try { const x = JSON.parse(atob(String(s).trim())); return x && typeof x === 'object' && !Array.isArray(x) ? x : null; } catch { return null; } }

// Smaller, and without the place and time a phone writes into its photos.
export async function shrink(file, max = 2560) {
  const img = await createImageBitmap(file); const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/webp', 0.86));
}
