// The stage at the top of a page in the rig style: one canvas that moves from
// page to page, labels beside it, and lines from each label to its part. All
// words and numbers are ordinary text on the page; the canvas only shows shapes.
import { S, html, raw } from '../app.js';
import { t } from '../i18n.js';
import { hex, toLch } from '../look.js';
import { paint } from '../projects.js';
import { Model } from './kit.js';
import { apply, onto } from './math.js';
import { ROUNDS, Renderer, linear } from './gl.js';
import { SCENES } from './scenes.js';
import { panelClick, shut } from './panels.js';
import { partAt } from '../base.js';
import { row, settle, slots } from './pins.js';
import { pageHow } from '../guide.js';

const A = { el: null, R: null, scene: null, key: '', model: null, tags: [], raf: 0, last: 0, goal: 0, drag: null, vyaw: 0, back: -1, fade: 0, stale: false, hot: '', seen: true, slow: 0, ease: 0, hist: [], dead: false, since: 0, shown: 0 };
// nobody has moved a mouse or pressed a key for two minutes: lights and fans stand still, and the graphics chip rests
A.touched = performance.now(); for (const k of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(k, () => { const was = A.touched; A.touched = performance.now(); if (A.touched - was > 120000) wake(); }, { passive: true, capture: true });
const calm = matchMedia('(prefers-reduced-motion: reduce)'); const still = () => calm.matches || document.documentElement.dataset.motion === 'off';
let want = {}; try { want = JSON.parse(localStorage.getItem('ld-rig') || '{}'); } catch { /* private window */ }
A.ease = want.ease > 0.5 && want.ease < 1 ? want.ease : 0; A.slow = A.ease ? 1 : 0; // what this graphics chip turned out to manage last time
const keep = () => { try { localStorage.setItem('ld-rig', JSON.stringify(want)); } catch { /* private window */ } };
const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();

function make() {
  const el = document.createElement('section'); el.className = 'cl-stage'; el.innerHTML = '<div class="cl-pic"><canvas aria-hidden="true"></canvas><svg class="cl-lines" aria-hidden="true"></svg><div class="cl-screens"></div><div class="cl-pins" aria-hidden="true"></div><div class="cl-caps"></div></div><div class="cl-mid"></div><div class="cl-tags"></div><aside class="cl-panel" hidden><header><h2></h2><span></span><a class="btn sm" href="#overview">✕</a></header><div class="pn-h"></div><div class="pn-b"></div><div class="pn-c"></div><footer></footer></aside><div class="cl-ctl"></div>'; A.el = el; A.pan = el.querySelector('.cl-panel'); A.canvas = el.querySelector('canvas'); A.pic = el.querySelector('.cl-pic');
  A.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(A.raf); A.raf = 0; A.R = null; }); A.canvas.addEventListener('webglcontextrestored', () => { A.key = ''; start(); });
  new ResizeObserver(() => { if (A.el.isConnected) { layout(); wake(); } }).observe(A.pic); new IntersectionObserver((l) => { A.seen = l.at(-1).isIntersecting; if (A.seen) wake(); }).observe(A.pic); document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); }); input(); start();
}
// without 3D the labels stand on their own, as a row of numbers
function start() { try { A.R = new Renderer(A.canvas); } catch (e) { A.dead = true; A.R = null; A.el.classList.add('flat'); console.warn('rig:', e.message); } colours(); }

// ---------- colours come from the look, so the owner's own colour and light or dark work here too ----------
function colours() {
  const light = document.documentElement.dataset.mode === 'light'; const c = (k, d) => { const v = css(k); return linear(/^#[0-9a-f]{6}$/i.test(v) ? v : d); }; const mix = (a, b, x) => a.map((v, i) => v + (b[i] - v) * x); const white = [1, 1, 1]; const strong = c('--cl-fill', '#7c67d2'); const page = c('--page', '#e9e6f0'); const [, pc, hue] = toLch(/^#[0-9a-f]{6}$/i.test(css('--page')) ? css('--page') : '#e7e4ee'); const g = Math.min(2.2, pc / (light ? 0.0105 : 0.0096)); const of = (L, C) => linear(hex(L, C * g, hue)); const accent = c('--s7', '#9887ef'); A.trio = [c('--rgb1', '#a98bff'), c('--rgb2', '#ff6fce'), c('--rgb3', '#4fe3d2')];
  const good = c('--good', '#0aac23'); const warning = c('--warning', '#fbb315'); const critical = c('--critical', '#dc3c3d'); let L;
  // how each material takes light: gloss, shine, metal, glow
  if (light) {
    const pal = [of(0.955, 0.008), mix(of(0.845, 0.02), accent, 0.05), mix(white, accent, 0.3), of(0.45, 0.03), of(0.865, 0.013), white, of(0.985, 0.004), mix(white, accent, 0.25), mix(of(0.79, 0.022), accent, 0.1), mix(white, accent, 0.62), of(0.865, 0.022), of(0.982, 0.004), mix(white, accent, 0.72), mix(white, accent, 0.3), of(0.9, 0.012), of(0.8, 0.03), mix(white, A.trio[0], 0.17), of(0.72, 0.02), mix(white, A.trio[1], 0.5), of(0.9, 0.02), of(0.93, 0.014)];
    L = { key: [-0.45, 0.8, 1], spread: 0.2, keyPower: 0.78, keyColour: [1, 0.985, 0.96], skyPower: 0.56, skyColour: [0.97, 0.965, 1], ambient: [0.27, 0.265, 0.285], empty: of(0.86, 0.02), line: of(0.39, 0.048), dusk: of(0.52, 0.052), page, pool: [...white, 0.34], shade: 0.95, mats: pal, how: [[14, 0.25, 0, 0], [14, 0.25, 0, 0], [20, 0.35, 0, 0], [18, 0.4, 0, 0], [40, 0.9, 0.7, 0], [30, 0.5, 0, 0.12], [30, 0.2, 0, 0.1], [90, 2.2, 0, 0], [18, 0.3, 0, 0], [40, 0.9, 0.45, 0], [20, 0.3, 0, 0.1], [14, 0.2, 0, 0], [20, 0.3, 0, 0.1], [20, 0.35, 0, 0], [60, 0.7, 0.1, 0], [40, 0.7, 0.4, 0], [40, 0.6, 0.1, 0], [40, 0.6, 0.1, 0], [50, 0.6, 0.1, 0], [20, 0.3, 0, 0], [30, 0.4, 0, 0]], duo: mix(white, A.trio[1], 0.2) };
    A.tone = { face: of(0.965, 0.007), grey: of(0.832, 0.02), soft: mix(white, accent, 0.36), amber: linear('#ffe0a3'), free: of(0.985, 0.004), other: of(0.47, 0.03), dim: of(0.8, 0.02), liquid: 0, deep: (i, k) => mix(white, A.trio[i], 0.1 + k * 0.5) };
  } else {
    // the paints: its three colours, dark enough that light and words stand out on them
    const deep = (i, k) => { const m = Math.max(...A.trio[i]); return A.trio[i].map((v) => (v / m) ** 1.25 * k ** 2); };
    const pal = [of(0.285, 0.016), of(0.205, 0.012), mix(of(0.26, 0.03), accent, 0.3), of(0.12, 0.008), [0.5, 0.5, 0.54], [0, 0, 0], of(0.115, 0.012), of(0.4, 0.02), of(0.165, 0.02), linear('#cf8f58'), of(0.2, 0.016), of(0.66, 0.012), [0, 0, 0], of(0.2, 0.012), of(0.1, 0.008), linear('#dcb064'), deep(0, 0.34), of(0.27, 0.01), deep(1, 0.52), of(0.2, 0.016), mix(of(0.235, 0.02), deep(0, 0.3), 0.4)];
    L = { neon: true, key: [-0.3, 1, 0.75], spread: 0.28, keyPower: 1.5, keyColour: [1, 0.97, 0.94], skyPower: 0.5, skyColour: [0.82, 0.84, 1], ambient: [0.05, 0.047, 0.062], rims: [{ from: [-1, 0.4, -0.75], colour: A.trio[1], power: 0.5 }, { from: [1, 0.35, -0.7], colour: A.trio[2], power: 0.45 }], rimA: A.trio[1], rimB: A.trio[2], empty: of(0.17, 0.014), line: of(0.92, 0.04), dusk: [0, 0, 0], pool: [...mix(page, white, 0.05), 0.55], shade: 0.7, mirror: 0.55, haze: 0.34, page, mats: pal, how: [[26, 0.6, 0.22, 0], [16, 0.35, 0.08, 0], [34, 0.55, 0.1, 0], [18, 0.4, 0, 0], [60, 1, 0.92, 0], [30, 0.4, 0, 0], [70, 0.008, 0, 0], [90, 1.6, 0, 0], [22, 0.4, 0.1, 0], [50, 0.9, 0.86, 0], [34, 0.55, 0.12, 0], [20, 0.35, 0.2, 0], [20, 0, 0, 0], [40, 0.7, 0.1, 0], [90, 1, 0.12, 0], [50, 0.9, 0.9, 0], [80, 0.95, 0.3, 0], [60, 0.85, 0.15, 0], [90, 1, 0.25, 0], [30, 0.35, 0.05, 0], [50, 0.7, 0.18, 0]], duo: deep(1, 0.34) };
    A.tone = { face: mix(of(0.225, 0.018), deep(0, 0.34), 0.6), grey: mix(of(0.17, 0.012), deep(0, 0.22), 0.45), soft: mix(of(0.21, 0.02), accent, 0.09), amber: mix(of(0.2, 0.01), warning, 0.12), free: null, other: of(0.5, 0.012), dim: of(0.36, 0.014), liquid: 0.75, deep };
  }
  L.fill = strong; A.R?.colours(L); Object.assign(A.tone, { fill: strong, warning, critical, good, empty: L.empty, neon: !light, rgb: A.trio }); hues(0);
}
// the run of colours moves on; they are always the ones that were chosen, whatever happens on the computer
function hues(dt, speed = 0) {
  if (!A.R || !A.tone.neon) return; A.flow = (A.flow || 0) + dt * speed;
  for (let i = 0; i < 3; i++) { const p = (((A.flow + i / 3) % 1) + 1) % 1 * 3; const a = Math.floor(p) % 3; const f = p - Math.floor(p); for (let k = 0; k < 3; k++) A.R.hue[i * 3 + k] = A.trio[a][k] * (1 - f) + A.trio[(a + 1) % 3][k] * f; }
}
// a colour from the page, for a part: a CSS variable or a hex colour
export const ink = (v) => { if (Array.isArray(v)) return v; const m = /^var\((--[\w-]+)\)$/.exec(v || ''); const x = m ? css(m[1]) : v; return /^#[0-9a-f]{6}$/i.test(x || '') ? linear(x) : A.tone.fill; };
export function relook() { if (!A.el) return; colours(); if (A.scene && A.R) { A.scene.data?.(A.model, tools); refresh(); layout(); } }

// ---------- page by page ----------
const tools = { ink: (v) => ink(v), get tone() { return A.tone; } };
const sceneOf = (view) => (view === 'computer' ? { '': 'maint', home: 'maint', startup: 'boot' }[location.hash.split('/')[1] || ''] || view : view);
export function place(view, page) {
  const name = sceneOf(page); const sc = SCENES[name]; if (!sc) return leave(); if (!A.el) make(); A.came ||= !A.scene || A.name !== name; A.scene = sc; A.name = name; A.key = ''; A.hot = ''; A.focus = ''; A.pan.hidden = true; A.chart = ''; A.el.dataset.scene = name; A.el.setAttribute('aria-label', t(sc.title)); A.el.style.setProperty('--slim', sc.slim || 0.6); A.calm = false; A.el.className = `cl-stage moving ${A.dead ? 'flat' : ''}`; for (const k of ['.cl-tags', '.cl-caps', '.cl-pins', '.cl-screens', '.cl-mid', '.cl-lines']) A.el.querySelector(k).replaceChildren(); A.tagEl = new Map(); A.capEl = new Map(); A.tags = []; A.caps = []; const tabs = view.querySelector(':scope > .subtabs'); if (tabs) tabs.after(A.el); else view.prepend(A.el); update();
}
export const drawn = () => !A.scene || !A.el || A.el.hidden || A.dead || Boolean(A.model && A.R && A.R.build > 0.02);
export function leave() { cancelAnimationFrame(A.raf); A.raf = 0; A.scene = null; A.el?.remove(); }
export function update() {
  const sc = A.scene; if (!sc || !A.el.isConnected) return; const off = sc.when ? !sc.when() : false; if (off !== A.el.hidden) { A.el.hidden = off; A.w = 0; } if (off) return; clearTimeout(A.ask); const key = sc.key(); if (key == null) A.ask = setTimeout(update, 500); A.el.classList.toggle('wait', key == null); if (key == null) return;
  if (key !== A.key) build(sc, key); else { const was = marks(); sc.data?.(A.model, tools); if (marks() !== was) later(); } near(); if (A.focus) for (const p of A.model.parts) p.want = p.pick === A.focus ? 0 : 1; text(); if (A.fresh) { A.fresh = false; layout(true); wake(); } else if (A.resized()) layout(); lines();
}
// A model is put together in front of you whenever its page is opened, but not when only its numbers changed (A.came)
const marks = () => (A.model ? A.model.parts.map((p) => `${Math.round((p.size ? p.size[1] : p.level) * 60)}${p.fill ? p.fill.map((v) => v.toFixed(2)) : ''}${p.glow}${p.tint.toFixed(1)}${p.lift.toFixed(2)}`).join() : '');
function build(sc, key) {
  const came = A.came; A.came = false; A.key = key; const m = new Model(); m.screens = []; m.spots = {}; m.floor = 0; m.sheen = sc.sheen ?? (sc.caps ? 1.5 : 0.42); sc.build(m); A.model = m; sc.data?.(m, tools); A.apart = want.closed ? 0 : 1; A.goal = sc.apart === false ? 0 : A.apart; A.mesh = Boolean(want.mesh); A.fresh = true; if (!A.R) return;
  A.R.load(m); A.R.goal = A.goal; Object.assign(A.R.cam, { yaw: -0.55, pitch: 0.36, fov: 0.34, blur: 0 }, sc.cam || {}); A.home = A.base = [A.R.cam.yaw, A.R.cam.pitch]; A.focus = ''; A.R.mesh = A.mesh ? 1 : 0; const show = came && !still(); A.R.build = show ? 0 : 1; A.R.apart = show ? 0 : A.goal; A.back = -1; A.vyaw = 0;
}

// ---------- going up to one part ----------
// The address says which. The camera goes there, the rest steps back into the
// dark and out of focus, and what can be known and done about it opens beside it.
function near() {
  const sc = A.scene; const f = sc.focus?.() || ''; if (f === A.focus) return; const { R } = A; const from = document.activeElement; const byKey = f && from?.closest?.('.cl-tags'); const was = A.focus; A.focus = f; A.el.classList.toggle('near', Boolean(f)); A.hot = ''; tip(null); A.pan.hidden = !f; A.chart = '';
  for (const p of A.model.parts) p.want = f && p.pick !== f ? 1 : 0; A.goal = sc.apart === false ? 0 : f || !want.closed ? 1 : 0;
  if (R) { R.goal = A.goal; if (A.fresh) { aim(); for (const p of A.model.parts) p.dim = p.want; R.veil = f ? 1 : 0; } else { reframe(); wake(); } }
  if (byKey) requestAnimationFrame(() => A.pan.querySelector('header a').focus({ preventScroll: true })); else if (!f && was && (!from || from === document.body || A.pan.contains(from))) A.tagEl.get(was)?.focus?.({ preventScroll: true });
}
const aim = () => { const c = A.R.cam; const to = A.focus ? A.scene.stand?.(A.focus) || A.base : A.base; [c.yaw, c.pitch] = to; A.home = to.slice(); A.vyaw = 0; A.home2 = false; };
function panel() {
  if (!A.focus) return; const p = A.scene.panel(A.focus); if (!p) return; const q = (s) => A.pan.querySelector(s); A.pan.setAttribute('aria-label', p.title); q('header a').setAttribute('aria-label', t('close')); q('header a').href = `#${partAt().page}`; if (q('h2').textContent !== p.title) q('h2').textContent = p.title; if (q('header span').textContent !== p.sub) q('header span').textContent = p.sub;
  paint(q('.pn-h'), p.head); paint(q('.pn-b'), p.body); paint(q('footer'), p.foot); const c = q('.pn-c'); c.hidden = !p.chart; const k = `${A.focus}${p.chartKey}${A.pan.clientWidth}`; if (p.chart && k !== A.chart) { A.chart = k; p.chart(c); } const b = q('.pn-b'); if (p.chart && A.wide && b.scrollHeight > b.clientHeight + 4) c.hidden = true;
}

// ---------- words ----------
function text() {
  const sc = A.scene; const el = A.el; const tags = (sc.tags?.() || []).filter(Boolean); const box = el.querySelector('.cl-tags'); const ids = new Set(tags.map((x) => x.id)); for (const [id, e] of A.tagEl) if (!ids.has(id)) { e.remove(); A.tagEl.delete(id); A.fresh = true; }
  for (const x of tags) { let e = A.tagEl.get(x.id); if (!e || (e.tagName === 'A') !== Boolean(x.href)) { e?.remove(); e = document.createElement(x.href ? 'a' : 'div'); e.dataset.tag = x.id; A.tagEl.set(x.id, e); A.fresh = true; } if (x.href) e.href = x.href; e.className = `cl-tag ${x.kind || ''}`; paint(e, x.html); if (box.children[tags.indexOf(x)] !== e) box.insertBefore(e, box.children[tags.indexOf(x)] || null); } A.tags = tags;
  const caps = (sc.caps?.() || []).filter(Boolean); const cb = el.querySelector('.cl-caps'); const cids = new Set(caps.map((x) => x.id)); for (const [id, e] of A.capEl) if (!cids.has(id)) { e.remove(); A.capEl.delete(id); } for (const x of caps) { let e = A.capEl.get(x.id); if (!e) { e = document.createElement(x.href ? 'a' : 'div'); e.dataset.cap = x.id; A.capEl.set(x.id, e); cb.append(e); } if (x.href) e.href = x.href; e.className = `cl-cap ${x.kind || ''}`; if (paint(e, x.html) || !e.wide) { e.style.cssText = 'display: block; position: absolute; width: max-content; max-width: 220px'; e.wide = e.offsetWidth; e.style.cssText = ''; } } A.caps = caps; pinText(el);
  const mid = A.focus ? '' : sc.mid?.(); const me = el.querySelector('.cl-mid'); me.hidden = !mid; if (mid) paint(me, mid); const sb = el.querySelector('.cl-screens'); const scr = sc.screens?.() || {}; for (const e of [...sb.children]) if (!scr[e.dataset.s]) e.remove();
  for (const s of A.model.screens) { let e = sb.querySelector(`[data-s="${CSS.escape(s.id)}"]`); const c = scr[s.id]; if (!c) { e?.remove(); continue; } if (!e) { e = document.createElement('div'); e.dataset.s = s.id; e.className = 'cl-screen'; sb.append(e); } paint(e, c); }
  const both = sc.apart !== false && !sc.plain && !A.focus; paint(el.querySelector('.cl-ctl'), html`<div class="seg" role="group" aria-label="${t('cl_view')}">${both ? html`<button type="button" class="${A.goal ? 'on' : ''}" data-cl="apart">${t('cl_apart')}</button><button type="button" class="${A.goal ? '' : 'on'}" data-cl="whole">${t('cl_whole')}</button>` : ''}</div><div class="seg"><button type="button" class="${A.mesh ? 'on' : ''}" aria-pressed="${A.mesh ? 'true' : 'false'}" data-cl="mesh">${t('cl_mesh')}</button></div>${A.mesh ? html`<span class="cl-count num">${t('cl_count', { p: A.model.parts.length, n: Math.round(A.model.points / 3).toLocaleString() })}</span>` : sc.focus && !A.focus ? html`<span class="cl-hint">${t('pn_hint')}</span>` : ''}${A.focus ? '' : pageHow('cl-how')}`); if (sc.after) sc.after(el); panel();
}

// On a phone the labels stand below the picture, so each part also carries its name
// and its number (`pin` text of a tag). Below stands the same in full, so a screen reader skips these.
function pinText(el) {
  const box = el.querySelector('.cl-pins'); const l = A.wide ? [] : A.tags.filter((x) => x.tiny); const ids = new Set(l.map((x) => x.id)); for (const e of [...box.children]) if (!ids.has(e.dataset.pin)) e.remove();
  for (const x of l) { let e = box.querySelector(`[data-pin="${CSS.escape(x.id)}"]`); if (!e) { e = document.createElement('div'); e.dataset.pin = x.id; box.append(e); } e.className = `cl-pin ${x.kind || ''}`; e.style.setProperty('--i', l.indexOf(x)); paint(e, x.tiny); }
  const more = l.length ? 34 : A.tight && A.caps.length ? A.tall + 6 : 0; if (more !== A.more2) { A.more2 = more; A.pic.style.setProperty('--more', `${more}px`); }
}
// the part of the picture that everything with this pick covers
function areaOf(x) {
  let [l, tp, r, b] = [1e9, 1e9, -1e9, -1e9]; const parts = x.on ? A.model.parts.filter((p) => x.on.test(p.id)) : A.model.all(x.pick); for (const p of parts) for (let i = 0; i < 8; i++) { const [u, v] = A.R.screen(A.R.spot(p, [p.box[i & 1][0], p.box[(i >> 1) & 1][1], p.box[i >> 2][2]]), A.vp); l = Math.min(l, u * A.w); r = Math.max(r, u * A.w); tp = Math.min(tp, v * A.h); b = Math.max(b, v * A.h); } return parts.length ? [l, tp, r, b] : null;
}
function pins() {
  const box = A.el.querySelector('.cl-pins'); if (!box.children.length || A.wide || A.focus) return ''; if (!A.calm) return ''; const whole = !A.goal && A.scene.apart !== false; let out = '';
  const l = [...box.children].map((e) => { const x = A.tags.find((q) => q.id === e.dataset.pin); const a = x && areaOf(x); e.hidden = !a; if (!a) return null; // a laptop shows one drive, however many it has
    const [w, h] = [e.offsetWidth, e.offsetHeight]; const c = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
    return { e, w, h, c, x: whole ? (x.side === 'l' ? 0 : A.w - w) : c[0] - w / 2, y: whole ? c[1] - h / 2 : x.at === 'down' ? a[3] + 3 : a[1] - h - 3, whole, side: x.side }; }).filter(Boolean); for (const q of l) { q.x0 = Math.max(0, Math.min(A.w - q.w, q.x)); q.y0 = Math.max(0, Math.min(A.h - q.h, q.y)); }
  settle(l, A.w, A.h).forEach((q) => { const tr = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px)`; if (q.e.style.transform !== tr) q.e.style.transform = tr; const off = !q.whole && Math.hypot(q.x - q.x0, q.y - q.y0) > 12; if (q.whole || off) { const x1 = off ? Math.max(q.x, Math.min(q.x + q.w, q.c[0])) : q.side === 'l' ? q.w + 3 : A.w - q.w - 3; out += `<g><path d="M${x1} ${(off ? (q.c[1] > q.y ? q.y + q.h : q.y) : q.y + q.h / 2).toFixed(1)}L${q.c[0].toFixed(1)} ${q.c[1].toFixed(1)}"/><circle cx="${q.c[0].toFixed(1)}" cy="${q.c[1].toFixed(1)}" r="2.5"/></g>`; } });
  return out;
}
// The words on a model wait until its parts have arrived and stand still. While it is
// put together, taken apart or turned they are gone, instead of running after the parts.
function words(R) {
  const calm = R.build === 1 && R.apart === A.goal && !A.move && !A.home2 && !(A.drag?.far > 4) && Math.abs(A.vyaw) <= 0.0004; if (calm === A.calm) return;
  A.calm = calm; if (calm) lines(); A.el.classList.toggle('moving', !calm);
}

// ---------- where everything goes ----------
A.resized = () => { const b = A.pic.getBoundingClientRect(); return b.width !== A.w || b.height !== A.h; };
// as many pixels as the screen has, up to a limit; on a slow graphics chip fewer while something moves, and all of them again once it stands still
const best = () => Math.min(devicePixelRatio || 1, 2);
function pixels(want) { const { R } = A; if (A.w < 8 || A.h < 8) return; const k = Math.min(want, Math.sqrt(2.4e6 / (A.w * A.h))); const [W, H] = [Math.round(A.w * k), Math.round(A.h * k)]; if (W === R.w && H === R.h) return; R.ratio = k; R.size(W, H); R.reset(); A.back = -1; }
function layout(fit = false) {
  if (!A.model || !A.el.isConnected) return; const b = A.pic.getBoundingClientRect(); if (!b.width) return; const grew = b.width !== A.w || b.height !== A.h; A.w = b.width; A.h = b.height; A.u = Math.max(0, -parseFloat(getComputedStyle(A.pic).marginBottom) || 0); const was = A.wide; A.wide = b.width >= 860; A.el.classList.toggle('wide', A.wide); if (was !== A.wide) pinText(A.el); const sc = A.scene; if (!A.R) return;
  pixels(best()); if (grew || fit) { A.move = null; frame(); } lines();
}
function frame() { const sc = A.scene; const col = A.wide && A.tags.length ? Math.min(0.3, 300 / A.w) : 0.02; const k = (A.h - A.u) / A.h; const [l, tp, r, b] = A.focus ? sc.close(A.focus, A.wide) : A.wide ? sc.room?.(A.w, A.h, col) || [col, 0.05, 1 - col, 0.95] : A.listed && A.caps.length ? [0.03, 0.06, 0.97, 0.92] : A.tight && A.caps.length ? [0.03, 0.05, 0.97, (A.h - A.tall - 8) / A.h] : A.more2 ? [0.03, 26 / A.h, 0.97, 1 - 24 / A.h] : sc.narrow || [0.03, 0.05, 0.97, 0.95]; A.R.fit([l, tp * k, r, b * k], A.focus ? (p) => p.pick === A.focus : null); A.R.cam.blur = A.focus ? (sc.soft || 0) * A.R.cam.dist : 0; }
// taken apart it needs more room than in one piece: the camera goes along
const pose = (c) => ({ at: c.at, dist: c.dist, shift: c.shift, yaw: c.yaw, pitch: c.pitch, blur: c.blur });
function reframe() { const c = A.R.cam; const from = pose(c); aim(); frame(); A.move = { from, to: pose(c), t: 0 }; Object.assign(c, from); }
function pinOf(x) { const p = typeof x.pin === 'function' ? x.pin(A.model) : A.model.get(x.pin); if (!p) return null; const w = Array.isArray(p) ? p : A.R.spot(p, x.spot || p.pin); const [u, v] = A.R.screen(w, A.vp); return [u * A.w, v * A.h]; }
// where the line from the panel ends on a part without a label: the middle of its right edge
function edgeOf(pick) { const p = A.model.parts.find((x) => x.pick === pick); if (!p) return null; const [a, b] = p.box; const [u, v] = A.R.screen(A.R.spot(p, [b[0], (a[1] + b[1]) / 2, b[2]]), A.vp); return [u * A.w, v * A.h]; }
function lines() {
  if (!A.R || !A.R.w || !A.model) return; A.vp = A.R.view(); const svg = A.el.querySelector('.cl-lines'); svg.setAttribute('viewBox', `0 0 ${A.w} ${A.h}`); let out = '';
  if (A.focus) { const x = A.wide && A.tags.find((q) => q.pick === A.focus); const p = x ? pinOf(x) : A.wide && edgeOf(A.focus); if (p) { const b = A.pan.getBoundingClientRect(); const o = A.pic.getBoundingClientRect(); const [x1, y1] = [b.left - o.left + 8, b.top - o.top + 21]; out = `<g class="on"><path d="M${x1.toFixed(1)} ${y1.toFixed(1)}H${Math.max(p[0], x1 - 46).toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}"/><circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4"/></g>`; } }
  else if (A.R.apart > 0.6 && A.R.build === 1) for (const id of A.scene.axes || []) { const p = A.model.get(id); if (!p) continue; const [a, b] = [apply(A.R.matrix(p, 0), p.pin), A.R.spot(p)].map((w) => A.R.screen(w, A.vp)); out += `<path class="ax" d="M${(a[0] * A.w).toFixed(1)} ${(a[1] * A.h).toFixed(1)}L${(b[0] * A.w).toFixed(1)} ${(b[1] * A.h).toFixed(1)}"/>`; }
  if (A.focus) { /* its panel says it all */ } else if (A.wide && A.tags.length) {
    const list = A.tags.map((x) => ({ x, e: A.tagEl.get(x.id), p: pinOf(x) })).filter((q) => q.p); const top = 14; const room = A.h - A.u - 28;
    for (const side of ['l', 'r']) {
      const l = list.filter((q) => (q.x.side || (q.p[0] < A.w / 2 ? 'l' : 'r')) === side).sort((a, b) => (a.x.rank ?? a.p[1]) - (b.x.rank ?? b.p[1])); let y = top; const hs = l.map((q) => q.e.offsetHeight); const free = Math.max(0, room - (side === 'r' && !A.caps.length ? 44 : 0) - hs.reduce((a, v) => a + v + 14, -14)); const gap = 14 + Math.min(30, free / Math.max(1, l.length)); const spare = Math.max(0, free - (gap - 14) * (l.length - 1)); // room goes between the labels first
      l.forEach((q, i) => { const h = hs[i]; const like = Math.max(y, Math.min(q.p[1] - 26, top + hs.slice(0, i).reduce((a, v) => a + v + gap, 0) + spare)); q.e.dataset.side = side; const tr = `translate(${side === 'l' ? 0 : A.w - q.e.offsetWidth}px, ${Math.round(like)}px)`; if (q.e.style.transform !== tr) q.e.style.transform = tr; y = like + h + gap;
        const x1 = side === 'l' ? q.e.offsetWidth + 6 : A.w - q.e.offsetWidth - 6; const y1 = Math.round(like) + 20.5; const x2 = side === 'l' ? Math.min(x1 + 34, q.p[0]) : Math.max(x1 - 34, q.p[0]); out += `<g class="${A.hot && A.hot === q.x.pick ? 'on' : ''}"><path d="M${x1} ${y1}H${x2.toFixed(1)}L${q.p[0].toFixed(1)} ${q.p[1].toFixed(1)}"/><circle cx="${q.p[0].toFixed(1)}" cy="${q.p[1].toFixed(1)}" r="3.5"/></g>`; });
    }
  } else { for (const e of A.tagEl.values()) if (e.style.transform) e.style.transform = ''; out += pins(); }
  const how = A.caps.length ? listing() : ''; if (how === 'tight') {
    const l = row(A.caps.map((x) => { const e = A.capEl.get(x.id); const [u, v] = A.R.screen(A.model.spots[x.spot] || [0, 0, 0], A.vp); return { e, x: u * A.w, y: v * A.h, w: e.offsetWidth }; }).sort((a, b) => a.x - b.x), A.w); const y = Math.round(Math.min(Math.max(...l.map((q) => q.y)) + 2, A.h - A.tall)); for (const q of l) { const tr = `translate(${Math.round(q.x)}px, ${y}px)`; if (q.e.style.transform !== tr) q.e.style.transform = tr; }
  } else if (A.caps.length && !how) { const l = A.caps.map((x) => { const e = A.capEl.get(x.id); const [u, v] = A.R.screen(A.model.spots[x.spot] || [0, 0, 0], A.vp); return { e, x: u * A.w, y: v * A.h, w: e.offsetWidth, h: e.offsetHeight }; }).sort((a, b) => a.x - b.x); const base = Math.max(...l.map((q) => q.y)); const max4 = (q, o) => (o && Math.abs(o.x - q.x) < (q.e.wide + o.e.wide) / 2 + 8 ? Math.abs(o.x - q.x) - 8 : 220); l.forEach((q, i) => { const max = `${Math.round(Math.max(48, Math.min(max4(q, l[i - 1]), max4(q, l[i + 1]))))}px`; if (q.e.style.maxWidth !== max) { q.e.style.maxWidth = max; q.w = q.e.offsetWidth; q.h = q.e.offsetHeight; } const tr = `translate(${Math.round(Math.max(0, Math.min(A.w - q.w, q.x - q.w / 2)))}px, ${Math.round(Math.min(base, A.h - A.u - q.h))}px)`; if (q.e.style.transform !== tr) q.e.style.transform = tr; }); }
  // a line passes behind a screen, so it never runs through what the screen says
  const lids = out ? A.model.screens.filter((s) => !A.focus || s.part.pick === A.focus).map((s) => s.at.map((p) => { const [u, v] = A.R.screen(A.R.spot(s.part, p), A.vp); return `${(u * A.w).toFixed(1)},${(v * A.h).toFixed(1)}`; }).join(' ')) : []; if (lids.length) out = `<mask id="clm" maskUnits="userSpaceOnUse" x="0" y="0" width="${A.w}" height="${A.h}"><rect width="${A.w}" height="${A.h}" fill="#fff"/>${lids.map((l) => `<polygon points="${l}" fill="#000"/>`).join('')}</mask><g mask="url(#clm)">${out}</g>`;
  if (A.linesHtml !== out) { svg.innerHTML = out; A.linesHtml = out; } screens(); A.scene.follow?.(A.el, (p) => { const [u, v] = A.R.screen(p, A.vp); return [u * A.w, v * A.h]; }, A);
}
// On a phone the words under the models can be too close together to be read. Then
// they get smaller, each as wide as its model has room, on up to three lines. If one
// still does not fit whole, they all stand below the picture in two columns instead.
function listing() {
  const k = `${A.key}|${A.w}|${A.caps.map((x) => x.html).join().length}`; if (A.listKey === k) return A.listed ? 'list' : A.tight ? 'tight' : ''; A.listKey = k;
  const at = A.caps.map((x) => ({ e: A.capEl.get(x.id), w: A.capEl.get(x.id).wide, x: A.R.screen(A.model.spots[x.spot] || [0, 0, 0], A.vp)[0] * A.w })).sort((a, b) => a.x - b.x); const box = A.el.querySelector('.cl-caps'); const was = `${A.listed}|${A.tight}|${A.tall}`; let how = '';
  if (!A.wide && (A.scene.tight || at.some((q, i) => i && (q.w + at[i - 1].w) / 2 + 10 > q.x - at[i - 1].x))) {
    if (box.parentElement !== A.pic) A.pic.append(box); box.classList.remove('list'); box.classList.add('tight'); const room = slots(at.map((q) => q.x), A.w); at.forEach((q, i) => { q.e.style.cssText = `max-width: ${Math.min(132, room[i])}px`; });
    how = at.every(({ e }) => [...e.children].every((c) => c.scrollWidth <= c.clientWidth + 1 && c.scrollHeight <= c.clientHeight + 2)) ? 'tight' : 'list'; A.tall = how === 'tight' ? Math.max(...at.map((q) => q.e.offsetHeight)) : 0;
  }
  A.listed = how === 'list'; A.tight = how === 'tight'; box.classList.toggle('list', A.listed); box.classList.toggle('tight', A.tight); if (A.listed) A.pic.after(box); else if (box.parentElement !== A.pic) A.pic.append(box); if (!A.tight) for (const q of at) q.e.style.cssText = '';
  if (was !== `${A.listed}|${A.tight}|${A.tall}`) { pinText(A.el); frame(); A.vp = A.R.view(); refresh(); } return how;
}
function screens() {
  for (const s of A.model.screens) { const e = A.el.querySelector(`.cl-screens [data-s="${CSS.escape(s.id)}"]`); if (!e) continue; const c = s.at.map((p) => { const [u, v] = A.R.screen(A.R.spot(s.part, p), A.vp); return [u * A.w, v * A.h]; }); const px = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]); if (A.sized !== A.key + A.w) s.w = 0; const w = s.w ||= Math.max(24, Math.round(px)); const h = Math.round(w / s.ratio); if (e.dataset.w !== String(w)) { e.dataset.w = w; e.style.width = `${w}px`; e.style.height = `${h}px`; } e.style.transform = `matrix3d(${onto(w, h, c).map((v) => +v.toFixed(7)).join()})`; e.style.opacity = A.R.build < 0.96 || (A.focus && s.part.pick !== A.focus) ? 0 : 1; }
  A.sized = A.key + A.w;
}

// ---------- drawing, only when there is something to draw ----------
function refresh() { if (!A.R) return; A.stale = true; A.fed = performance.now(); wake(); }
// new numbers: the labels show them at once, the picture follows, but not more often than every eight seconds
function later() { if (A.wait) return; A.wait = setTimeout(() => { A.wait = 0; refresh(); }, Math.max(0, 8000 - (performance.now() - (A.fed || -1e4)))); }
export function wake() { if (!A.raf && A.R && A.scene && A.model) { A.last = performance.now(); A.raf = requestAnimationFrame(tick); } }
function tick(now) {
  A.raf = 0; const { R } = A; if (!R || !A.scene || !A.el.isConnected || A.el.hidden || document.hidden || !A.seen || !R.w || !A.w) return; const dt = Math.min(0.05, (now - A.last) / 1000); A.last = now; let turned = false; let shaped = false;
  if (R.build < 1) { R.build = Math.min(1, R.build + dt / 1.1); shaped = true; } const goal = A.goal; if (R.build > 0.72 && R.apart !== goal) { const step = still() ? 1 : dt / 0.95; R.apart = goal > R.apart ? Math.min(goal, R.apart + step) : Math.max(goal, R.apart - step); shaped = true; }
  if (A.drag) { turned = A.drag.moved; A.drag.moved = false; } else if (Math.abs(A.vyaw) > 0.0004) { spinBy(A.vyaw, 0); A.vyaw *= 0.9; turned = true; } if (A.home2) { const c = R.cam; const e = 1 - Math.exp(-dt * 9); c.yaw += (A.home[0] - c.yaw) * e; c.pitch += (A.home[1] - c.pitch) * e; turned = true; if (Math.abs(A.home[0] - c.yaw) < 0.002) A.home2 = false; }
  if (A.move) { const m = A.move; m.t = still() ? 1 : Math.min(1, m.t + dt / 0.95); const e = m.t < 0.5 ? 4 * m.t ** 3 : 1 - (-2 * m.t + 2) ** 3 / 2; const mix = (a, b) => a + (b - a) * e; Object.assign(R.cam, { at: m.from.at.map((v, i) => mix(v, m.to.at[i])), dist: mix(m.from.dist, m.to.dist), shift: m.from.shift.map((v, i) => mix(v, m.to.shift[i])), yaw: mix(m.from.yaw, m.to.yaw), pitch: mix(m.from.pitch, m.to.pitch), blur: mix(m.from.blur, m.to.blur) }); if (m.t >= 1) { A.move = null; A.sized = ''; } turned = true; }
  words(R); const veil = A.focus ? 1 : 0; if ((R.veil || 0) !== veil) { const s = still() ? 1 : dt / 0.6; R.veil = veil ? Math.min(1, (R.veil || 0) + s) : Math.max(0, R.veil - s); turned = true; }
  for (const p of A.model.parts) if ((p.dim || 0) !== (p.want || 0)) { const s = still() ? 1 : dt / 0.6; p.dim = p.want ? Math.min(1, (p.dim || 0) + s) : Math.max(0, p.dim - s); turned = true; }
  const rest = now - A.touched > 120000; const flows = !still() && !rest && A.tone.neon; if (flows) hues(dt, 0.045 + load() * 0.3); const turns = !still() && !rest && R.vao.live.n > 0 && spin(dt); const live = turns || flows;
  if (R.round === 0) { A.since = now; A.more = true; }
  if (shaped || turned) { pixels(best() * (A.ease || 1)); if (shaped) R.moved = true; R.quick = shaped && A.kept === A.key; A.kept = A.key; R.round = 0; A.back = -1; A.stale = false; R.add(R.front, 0); R.quick = false; R.round = 1; R.show(); lines(); pace(dt); A.since = now; A.more = true; }
  else if (R.round < ROUNDS && now - A.since < 6000 && A.more) { if (A.ease && now - A.since > 150) pixels(best()); const n = A.slow || A.tone.neon ? 1 : 2; for (let i = 0; i < n && R.round < ROUNDS; i++) R.add(R.front, R.round++); R.show(); if (R.round >= ROUNDS) { A.more = false; A.stale = false; } }
  else if (A.stale && A.back < 0) { A.back = 0; A.stale = false; A.since = now; }
  else if (A.back >= 0 && A.back < ROUNDS) { const n = dt > 0.02 || A.tone.neon ? 1 : 2; for (let i = 0; i < n && A.back < ROUNDS; i++) { A.back++; R.add(1 - R.front, A.back - 1, A.back === ROUNDS); } A.fade = 0; if (live) R.show(); }
  else if (A.back >= ROUNDS) { A.fade = Math.min(1, A.fade + dt / 0.28); R.show(A.fade); if (A.fade >= 1) { R.front = 1 - R.front; A.back = -1; } }
  else if (live) { if (now - A.shown > 38) { A.shown = now; R.show(); } } else { R.show(); A.idle = true; if (!A.stale) return; }
  A.idle = false; A.raf = requestAnimationFrame(tick);
}
// slow graphics: fewer pixels rather than a picture that stutters
function pace(dt) { A.hist.push(dt); if (A.hist.length < 10) return; const m = A.hist.sort((a, b) => a - b)[6]; A.hist = []; if (m > 0.024 && (A.ease || 1) > 0.6) { A.ease = want.ease = (A.ease || 1) * 0.8; A.slow = 1; keep(); } }
const loads = () => { const st = S.st || {}; return { cpu: (S.pulse?.cpuPct ?? st.cpuPct ?? 0) / 100, gpu: (S.pulse?.gpuPct ?? st.gpu?.utilPct ?? 0) / 100, ...(A.scene.load?.() || {}) }; }; const load = () => { const l = loads(); return Math.max(l.cpu, l.gpu); };
function spin(dt) { const load = loads(); let on = false; for (const p of A.model.parts) if (p.kind === 'live') { const v = load[p.spin] ?? p.speed ?? 0; if (v <= 0.005) continue; p.spun = ((p.spun || 0) - dt * (0.8 + v * 9)) % (Math.PI * 2); on = true; } return on; }
function spinBy(dx, dy) { const c = A.R.cam; const [y0, p0] = A.home; c.yaw = Math.max(y0 - 0.6, Math.min(y0 + 0.6, c.yaw + dx)); c.pitch = Math.max(0.06, Math.min(Math.max(p0 + 0.45, 0.8), c.pitch + dy)); }

// ---------- mouse and touch ----------
function input() {
  const c = A.canvas; const at = (e) => { const b = c.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  c.addEventListener('pointerdown', (e) => { if (e.button || !A.R) return; A.drag = { x: e.clientX, y: e.clientY, far: 0 }; A.home2 = false; try { c.setPointerCapture(e.pointerId); } catch { /* gone already */ } });
  c.addEventListener('pointermove', (e) => { if (!A.R) return; const d = A.drag; if (d) { const dx = e.clientX - d.x; const dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.far += Math.abs(dx) + Math.abs(dy); if (d.far > 4) { A.vyaw = -dx * 0.0052; spinBy(A.vyaw, e.pointerType === 'touch' ? 0 : dy * 0.004); d.moved = true; wake(); } } else if (e.pointerType === 'mouse') { const p = A.R.w ? A.R.hit(...at(e)) : null; heat(p?.pick || ''); tip(p && p.pick !== A.focus && (A.scene.tip?.(p) || (A.scene.way?.(p) && t('pn_open', { x: A.scene.panel(p.pick)?.title || '' }))), ...at(e)); c.style.cursor = p && (A.scene.way?.(p) || A.scene.click || [...A.tags, ...A.caps].some((x) => x.pick === p.pick && x.href)) ? 'pointer' : 'grab'; } });
  const up = (e) => { const d = A.drag; A.drag = null; wake(); if (d && d.far <= 4 && e.type === 'pointerup' && A.R) { const p = A.R.hit(...at(e)); const x = p && [...A.tags, ...A.caps].find((q) => q.pick === p.pick && q.href); const to = x?.href || (p && A.scene.way?.(p)); if (to) location.href = to; else if (p && A.scene.click) A.scene.click(p); else if (A.focus) shut(); } }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => { if (!A.drag) { heat(''); tip(null); } }); c.addEventListener('dblclick', () => { A.home2 = true; A.vyaw = 0; wake(); });
  A.el.addEventListener('pointerover', (e) => { const x = e.target.closest('[data-tag]'); if (x) heat(A.tags.find((q) => q.id === x.dataset.tag)?.pick || ''); }); A.el.addEventListener('pointerout', (e) => { if (e.target.closest('[data-tag]')) heat(''); });
  A.el.addEventListener('click', async (e) => { if (await panelClick(e, () => { A.chart = ''; update(); })) return; const b = e.target.closest('[data-cl]'); if (!b) return; const k = b.dataset.cl; if (k === 'mesh') { A.mesh = want.mesh = !A.mesh; if (A.R) { A.R.mesh = A.mesh ? 1 : 0; refresh(); } } else { A.goal = k === 'apart' ? 1 : 0; want.closed = k === 'whole'; if (A.R) { A.R.goal = A.goal; reframe(); } wake(); } keep(); if (k !== 'mesh' && A.focus) location.hash = '#overview'; text(); });
}
// the name of what is under the pointer, for things too small to carry it
function tip(x, u = 0, v = 0) { let e = A.el.querySelector('.cl-tip'); if (!x) return e?.remove(); if (!e) { e = document.createElement('div'); e.className = 'cl-tip'; A.pic.append(e); } if (e.textContent !== x) e.textContent = x; e.style.transform = `translate(${Math.round(Math.min(u * A.w + 14, A.w - e.offsetWidth - 4))}px, ${Math.round(v * A.h + 16)}px)`; }
// the part under the pointer, or the one whose label is under it
function heat(pick) { if (pick === A.hot) return; A.hot = pick; for (const [id, e] of A.tagEl) e.classList.toggle('hot', Boolean(pick) && A.tags.find((x) => x.id === id)?.pick === pick); lines(); }
export const debug = A;
