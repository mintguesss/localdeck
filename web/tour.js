// The tour. The page goes dark, one thing on it stays lit, and a card says what
// it is for. It turns the pages by itself but never presses a button of theirs:
// everything under it is out of reach until it ends.
import { $, S, html, raw, set } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { openAsk, closeAsk } from './ask.js';
import { openFind } from './find.js';
import { openLook } from './look-panel.js';
import { PLAY, guideKit, learned, openGuide, partOf, step, stepsHere, stepsOf } from './guide.js';

const PAUSE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 6v12M15.500 6v12" stroke-width="3"/></svg>';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches; const small = () => innerWidth < 760;
const T = { x: null, list: [], i: 0, el: null, rect: null, turn: 0, auto: false, timer: 0, raf: 0, up: '', hop: 0, off: 0 };
const box = () => $('#tour'); const nap = (ms) => new Promise((ok) => setTimeout(ok, ms)); const frame = () => new Promise((ok) => { const id = setTimeout(ok, 120); requestAnimationFrame(() => { clearTimeout(id); ok(); }); });

// panels a step opens for itself, and how they go away again
const PANEL = {
  find: { on: () => openFind(), off: () => $('#findBox')?.close() }, look: { on: () => openLook(), off: () => { if ($('#lookPanel')) $('#lookPanel').hidden = true; } }, ask: { on: () => openAsk(), off: () => closeAsk() },
  type: { on: async () => { await openFind(); const i = $('#fdIn'); if (!i) return; const w = t('services'); for (let n = calm() ? w.length : 1; n <= w.length; n++) { i.value = w.slice(0, n); i.dispatchEvent(new Event('input')); await nap(140); } }, off: () => $('#findBox')?.close() },
};
const family = (k) => (k === 'type' ? 'find' : k); const top = () => { const d = box(); T.hop++; d.close(); d.showModal(); d.querySelector('[data-tr="next"]')?.focus({ preventScroll: true }); };
async function panel(k = '') { if (T.up && family(T.up) !== family(k)) PANEL[T.up].off(); const had = T.up; T.up = k; if (!k || had === k) return; if (family(had) === family(k) && k !== 'type') return; const job = PANEL[k].on(); if (family(k) === 'find' && family(had) !== 'find') top(); await Promise.race([job, nap(1500)]); }

// "projects/*" is the page of the first project in the list
const where = (p) => (p.endsWith('/*') ? open().length > p.length - 1 && open().startsWith(p.slice(0, -1)) ? open() : `${p.slice(0, -1)}${$('#pjItems a[href^="#projects/"], #pjBoard a[href^="#projects/"]')?.hash.split('/')[1] || S.projects[0]?.id || ''}` : p);
const open = () => location.hash.slice(1) || 'overview';
// asked for on a page: only what is about the tab that is open; the other tabs are
// offered at the end. "but": the steps that were just shown
export function tour(x, here = false, but = []) {
  const whole = stepsOf(x).filter((s) => !but.includes(s.n)); const list = here ? stepsHere(x, open()) : whole; const rest = here && x.page && whole.some((s) => !list.some((y) => y.n === s.n));
  Object.assign(T, { x, list, rest, part: here && list.length < whole.length ? partOf(x) : '', i: 0, el: null, rect: null, auto: false, up: '' }); box()?.remove(); const d = document.createElement('dialog'); d.id = 'tour'; d.className = 'tr shut'; d.setAttribute('aria-label', t(`gd_${x.id}`)); document.body.append(d);
  set(d, html`<div class="tr-l"><i></i></div><section class="tr-c"></section>`); d.showModal();
  T.hop = 0; d.addEventListener('close', () => { if (T.hop) T.hop--; else if (box() === d) end(false); }); // it is told a moment later, also when it only came back on top d.addEventListener('cancel', (e) => { e.preventDefault(); end(false); });
  d.onclick = (e) => { const b = e.target.closest('[data-tr]'); if (!b) return; const k = b.dataset.tr; if (k === 'next') go(T.i + 1); else if (k === 'prev') go(T.i - 1); else if (k === 'auto') { T.auto = !T.auto; card(); wait(); } else if (k === 'more') { end(false); openGuide(); } else if (k === 'rest') { const y = T.x; const was = T.list.map((s) => s.n); end(false); setTimeout(() => tour(y, false, was), calm() ? 0 : 280); } else if (k === 'fin') end(true); else if (k === 'x') end(false); else go(Number(k)); };
  d.onkeydown = (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); go(T.i + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(T.i - 1); } };
  addEventListener('hashchange', left); follow(); go(0);
}
const left = () => { const p = T.x && T.at; if (p && !T.going && open() !== p) end(false); }; // went to another page by itself, with the back button
function end(stay) {
  const d = box(); if (!T.x || !d) return; const { x, el, up } = T; const last = T.i === T.list.length - 1; T.x = null; T.turn++; clearTimeout(T.timer); cancelAnimationFrame(T.raf); removeEventListener('hashchange', left); if (up && !(stay && up !== 'type')) PANEL[up].off(); if (last) learned(T.part || x.id); d.classList.add('bye'); setTimeout(() => d.remove(), calm() ? 0 : 260); if (d.open) d.close();
  if (stay && el?.isConnected) { el.classList.add('gd-here'); setTimeout(() => el.classList.remove('gd-here'), 3000); }
}

// what is folded away still has a size, so ask for more than that
const seen = (el) => { if (!el || (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true }))) return false; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4; };
function look(sel) {
  for (const s of sel.split(' | ')) for (const el of document.querySelectorAll(s)) { if (seen(el)) return el; for (let f = el.parentElement?.closest('details:not([open])'); f; f = f.parentElement?.closest('details:not([open])')) f.open = true; if (seen(el)) return el; }
  return null;
}
function bring(el) {
  const f = el.closest('.drawer, .finder, .top, .bottomnav'); if (f && !f.matches('.drawer')) return; const root = document.documentElement; root.style.scrollPadding = `${($('.top')?.offsetHeight || 60) + 24}px 0 24px`;
  el.scrollIntoView({ block: small() || el.getBoundingClientRect().height > innerHeight * 0.55 ? 'start' : 'center', behavior: calm() ? 'auto' : 'smooth' }); root.style.scrollPadding = '';
}
async function go(i) {
  const { x, list } = T; if (!x || i < 0 || i >= list.length) return; const back = i < T.i; const d = box(); const me = ++T.turn; const on = () => T.x && T.turn === me; clearTimeout(T.timer); T.i = i; const { sel, panel: pane, when } = list[i]; const page = where(list[i].page); T.at = page;
  const same = !page || open() === page; const out = () => { list.splice(i, 1); return go(Math.max(0, Math.min(list.length - 1, back ? i - 1 : i))); }; // not on the page at the moment: it is no step then
  if (same && when === '?' && i && !pane && !look(sel)) return out(); if (!same || !sel || pane !== T.up) { d.classList.add('shut'); T.el = null; } card(true);
  if (!same) { T.going = true; location.hash = `#${page}`; await nap(60); T.going = false; } if (!on()) return; await panel(pane); if (!on()) return;
  if (sel) {
    let el = null; const most = when === '?' ? 12 : 70; for (let n = 0; n < most && on() && !(el = look(sel)); n++) await nap(100); if (!on()) return;
    if (!el && when === '?' && list.length > 1) return out();
    T.miss = !el;
    if (el) { bring(el);
      let was = ''; for (let n = 0, still = 0; n < 90 && still < 6 && on(); n++) { await frame(); if (!el.isConnected) el = look(sel) || el; const r = el.getBoundingClientRect(); const now = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.height / 8)}`; still = now === was ? still + 1 : 0; was = now; } }
    if (!on()) return; T.el = el; T.sel = sel;
  } else T.miss = false;
  card(true); d.classList.toggle('shut', !T.el); place(true); wait();
}

// ---------- the light, and where the card goes ----------
function follow() { T.raf = requestAnimationFrame(follow); if (T.el) { if (!T.el.isConnected || !seen(T.el)) T.el = look(T.sel) || T.el; place(); out(); } }
// what came in late can push it off the screen: fetch it back
function out() { const b = T.el.getBoundingClientRect(); const off = b.bottom < 60 || b.top > innerHeight - 60 || (b.top > innerHeight * 0.5 && b.bottom > innerHeight + 24); if (!off) T.off = 0; else if (!T.off) T.off = Date.now(); else if (Date.now() - T.off > 350) { T.off = Date.now() + 700; bring(T.el); } }
function place(anew = false) {
  const d = box(); if (!d) return; const l = d.querySelector('.tr-l'); const c = d.querySelector('.tr-c'); const w = innerWidth; const h = innerHeight; const pad = 8; let r = null;
  if (T.el) { const b = T.el.getBoundingClientRect(); const x = Math.max(6, b.x - pad); const y = Math.max(6, b.y - pad); r = { x, y, w: Math.max(0, Math.min(w - 6, b.right + pad) - x), h: Math.max(0, Math.min(h - 6, b.bottom + pad + Math.min(0, parseFloat(getComputedStyle(T.el).marginBottom) || 0)) - y) }; if (r.w < 8 || r.h < 8) r = null; }
  const cw = c.offsetWidth; const ch = c.offsetHeight; const key = r ? [r.x, r.y, r.w, r.h, cw, ch, w, h].map(Math.round).join() : `0,${cw},${ch},${w},${h}`; if (!anew && key === T.key) return; T.key = key;
  if (r) { const o = getComputedStyle(T.el).borderTopLeftRadius; const p = parseFloat(o) || 0; Object.assign(l.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: `${Math.min(p + pad, r.h / 2)}px` }); l.classList.toggle('tap', r.w < 420 && r.h < 120); }
  else { const b = l.getBoundingClientRect(); if (!T.key0) Object.assign(l.style, { left: `${w / 2}px`, top: `${h / 2}px`, width: '0px', height: '0px' }); else Object.assign(l.style, { left: `${b.x + b.width / 2}px`, top: `${b.y + b.height / 2}px`, width: '0px', height: '0px' }); } T.key0 = true;
  const g = 18; const fit = (v, lo, hi) => Math.max(lo, Math.min(hi, v)); let x = (w - cw) / 2; let y = (h - ch) / 2; let side = '';
  if (small()) { x = (w - cw) / 2; y = r && r.y + r.h / 2 > h * 0.52 && r.y > ch + 20 ? 10 : r || !T.big ? h - ch - 10 : y; }
  else if (r) {
    if (r.y + r.h + g + ch < h - 10) { side = 'b'; y = r.y + r.h + g; x = fit(r.x + Math.min(r.w, 520) / 2 - cw / 2, 14, w - cw - 14); } else if (r.x + r.w + g + cw < w - 10) { side = 'r'; x = r.x + r.w + g; y = fit(r.y + Math.min(r.h, 300) / 2 - ch / 2, 14, h - ch - 14); } else if (r.x - g - cw > 10) { side = 'l'; x = r.x - g - cw; y = fit(r.y + Math.min(r.h, 300) / 2 - ch / 2, 14, h - ch - 14); } else if (r.y - g - ch > 10) { side = 't'; y = r.y - g - ch; x = fit(r.x + Math.min(r.w, 520) / 2 - cw / 2, 14, w - cw - 14); } else { x = w - cw - 26; y = h - ch - 26; }
  }
  c.dataset.side = side; c.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

// ---------- the card ----------
async function card(turned = false) {
  const { x, i } = T; const c = box()?.querySelector('.tr-c'); if (!x || !c) return; const n = T.list.length; const s = step(x.id, T.list[i].n); const last = i === n - 1; const { film, play } = await guideKit(); if (T.x !== x || T.i !== i) return; const { sel } = T.list[i]; const big = !sel || (T.miss && !T.el && box().classList.contains('shut') && turned); T.big = big;
  const key = `${x.id}${T.list[i].n}/${n}${big}${T.auto}${T.miss}`; if (c.dataset.key === key) return; const fresh = c.dataset.i !== `${T.list[i].n}`; c.dataset.key = key; c.dataset.i = `${T.list[i].n}`; c.classList.toggle('big', big); const old = c.querySelector('.mv'); const f = big ? film(x.id) : '';
  set(c, html`<nav class="tr-p" aria-label="${i + 1} / ${n}">${T.list.map((_, k) => html`<button type="button" data-tr="${k}" class="${k < i ? 'was' : k === i ? 'on' : ''}" aria-label="${k + 1}" ${k === i ? raw('aria-current="step"') : ''}><i></i></button>`)}</nav>
    <header>${icon(x.ic)}<span>${t(`gd_${x.id}`)}</span><span class="grow"></span><span class="num">${i + 1} / ${n}</span><button type="button" class="x au" data-tr="auto" aria-pressed="${T.auto}" aria-label="${t(T.auto ? 'gd_pause' : 'gd_play')}" title="${t(T.auto ? 'gd_pause' : 'gd_play')}">${raw(T.auto ? PAUSE : PLAY)}</button><button type="button" class="x" data-tr="x" aria-label="${t('gd_end')}" title="${t('gd_end')} (Esc)">✕</button></header>
    ${big ? html`<div class="gd-v">${raw(f)}</div>` : ''}<div class="tr-t ${fresh ? 'in' : ''}" aria-live="polite"><h3>${s.title}</h3><p>${s.text}</p>${T.miss && sel && !T.el ? html`<p class="tr-m">${t('gd_miss')}</p>` : ''}</div>
    <footer>${last ? '' : html`<button type="button" class="btn end" data-tr="x">${t('gd_end')}</button>`}<span class="grow"></span>${last ? html`${T.rest ? html`<button type="button" class="btn" data-tr="rest">${t('gd_rest')}</button>` : html`<button type="button" class="btn" data-tr="more">${t('gd_more')}</button>`}<button type="button" class="btn primary" data-tr="fin">${t('gd_fin')}</button>` : html`${i ? html`<button type="button" class="btn" data-tr="prev">${t('gd_prev')}</button>` : ''}<button type="button" class="btn primary" data-tr="next">${t('gd_nx')}</button>`}</footer>`);
  const v = c.querySelector('.mv'); if (v) play(v, !old); c.querySelector('[data-tr="next"],[data-tr="fin"]')?.focus({ preventScroll: true }); place(true);
}
// by itself: as long as it takes to read
function wait() {
  clearTimeout(T.timer); const c = box()?.querySelector('.tr-c'); if (!c || !T.x) return; const s = step(T.x.id, T.list[T.i].n); const n = [...`${s.title}${s.text}`].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.38), 0); const ms = Math.max(3200, 1700 + n * 125) + (T.big ? 2400 : 0); const bar = c.querySelector('.tr-p .on i'); if (!T.auto) return bar?.getAnimations?.().forEach((a) => a.cancel());
  bar?.animate?.([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, fill: 'forwards' }); if (T.i < T.list.length - 1) T.timer = setTimeout(() => go(T.i + 1), ms); else T.timer = setTimeout(() => { T.auto = false; card(); }, ms);
}
addEventListener('resize', () => { if (T.x) place(true); });
