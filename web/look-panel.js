// The panel for changing the look. It sits beside the page, so every change can
// be seen on the real dashboard at once. Kept on this device right away and
// saved as the default for the others a moment later.
import { t } from './i18n.js';
import { $, html, raw, set, api, toast } from './app.js';
import { icon } from './icons.js';
import { ROOT } from './base.js';
import { RIG, LOOK, START, applyLook, presetsOf, pack, shrink, store, stored, swatch, unpack } from './look.js';

const COLOURS = ['#a996f5', '#7fa8f0', '#5fc9c4', '#8ccf8f', '#f0b45e', '#f28f6b', '#f29bb5', '#c9c4d6'];
let look = { ...LOOK }; let saving = 0;
export const current = () => look;
export function startLook(fromServer) { const x = stored() || fromServer; look = x ? { ...LOOK, ...x } : { ...START }; applyLook(look); }
function save() { store(look); clearTimeout(saving); saving = setTimeout(async () => { const r = await api('/api/settings', { method: 'POST', body: { ui: { look } } }); if (!r.ok) toast(`✕ ${r.data.error}`, 5000); }, 700); }
function change(patch, redraw = true) { look = { ...look, ...patch }; applyLook(look); save(); if (redraw) draw(); else marks(); }
const same = (p) => { const o = { ...LOOK, ...p }; return Object.keys(LOOK).every((k) => k === 'v' || o[k] === look[k]); };

const slider = (k, min, max, unit = '') => html`<label class="lk-s"><span>${t(`lk_${k}`)}</span><input type="range" min="${min}" max="${max}" value="${look[k]}" data-lk="${k}"><output>${look[k]}${unit}</output></label>`;
const seg = (k, list, pre = `lk_${k}_`) => html`<div class="seg">${list.map((v) => html`<button type="button" class="${look[k] === v ? 'on' : ''}" data-pick="${k}" data-v="${v}">${t(pre + v)}</button>`)}</div>`;
// two styles; each remembers how it was last set up
const mine = (k) => `ld-look-${k}`; function styleTo(k) { if (k === look.style) return; try { localStorage.setItem(mine(look.style), JSON.stringify(look)); } catch { /* private window */ } let was = null; try { was = JSON.parse(localStorage.getItem(mine(k))); } catch { /* none */ } look = { ...LOOK, ...(k === 'rig' ? RIG : {}), ...(was || {}), style: k, v: look.v }; change({}); }
const PIC = { glass: '<svg viewBox="0 0 96 56" aria-hidden="true"><rect width="96" height="56" fill="#3a3158"/><path d="M0 44 96 8v20L0 56z" fill="#8f7fd0" opacity=".55"/><rect x="16" y="13" width="64" height="30" rx="6" fill="#fff" opacity=".17"/><rect x="16.5" y="13.5" width="63" height="29" rx="5.5" fill="none" stroke="#fff" opacity=".4"/></svg>', rig: '<svg viewBox="0 0 96 56" aria-hidden="true"><defs><linearGradient id="lkr" x1="0" x2="1"><stop stop-color="#a98bff"/><stop offset=".5" stop-color="#ff6fce"/><stop offset="1" stop-color="#4fe3d2"/></linearGradient></defs><rect width="96" height="56" fill="#0e0b14"/><rect x="28" y="7" width="40" height="38" rx="3" fill="#1c1826" stroke="#3a3350"/><g fill="none" stroke="url(#lkr)" stroke-width="2.200"><circle cx="58" cy="14.500" r="4.600"/><circle cx="58" cy="26" r="4.600"/><circle cx="58" cy="37.500" r="4.600"/></g><rect x="32" y="29" width="19" height="9" rx="1.500" fill="#2b2538"/><rect x="32" y="28" width="13" height="1.800" fill="url(#lkr)"/><path d="M34 12v11M37 12v11M40 15v8M43 18v5" stroke="url(#lkr)" stroke-width="1.700"/><rect x="28" y="46.500" width="40" height="1.600" fill="url(#lkr)"/><ellipse cx="48" cy="51" rx="30" ry="3" fill="#ff6fce" opacity=".18"/></svg>' };
export const styleRow = () => html`<div class="lk-st" role="radiogroup" aria-label="${t('lk_style')}">${['rig', 'glass'].map((k) => html`<button type="button" role="radio" aria-checked="${look.style === k ? 'true' : 'false'}" class="${look.style === k ? 'on' : ''}" data-style-to="${k}">${raw(PIC[k])}<b>${t(`lk_style_${k}`)}</b><span>${t(`lk_style_${k}_s`)}</span></button>`)}</div>`;
export const presetRow = () => html`<div class="lk-p">${Object.entries(presetsOf(look)).map(([k, p]) => html`<button type="button" class="${same(p) ? 'on' : ''}" data-preset="${k}"><span class="lk-t" style="${swatch(p)}"><i></i></span>${t(`lk_p_${k}`)}</button>`)}</div>`;

function marks() { const el = $('#lookPanel'); el?.querySelectorAll('[data-lk]').forEach((i) => { i.nextElementSibling.textContent = `${look[i.dataset.lk]}${['blur', 'frost', 'corners'].includes(i.dataset.lk) ? 'px' : '%'}`; }); document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', same(presetsOf(look)[b.dataset.preset]))); }
function draw() {
  const el = $('#lookPanel'); if (el && !el.hidden) set(el.querySelector('.lk-b'), html`
    <section><h3>${t('lk_style')}</h3>${styleRow()}</section>
    <section><h3>${t('lk_presets')}</h3>${presetRow()}</section>
    <section><h3>${t('lk_colour_t')}</h3>${seg('mode', ['dark', 'light'])}<div class="lk-c">${COLOURS.map((c) => html`<button type="button" class="${look.accent === c ? 'on' : ''}" style="background:${c}" data-accent="${c}" aria-label="${c}"></button>`)}<label class="lk-any" title="${t('lk_any')}">${icon('plus')}<input type="color" value="${look.accent}" data-colour="accent" aria-label="${t('lk_any')}"></label></div>
      <div class="lk-r"><span>${t('lk_tone')}</span><span class="grow"></span>${look.tone ? html`<button type="button" class="btn sm" data-tone-off>${t('lk_tone_same')}</button>` : ''}<label class="lk-chip" style="background:${look.tone || look.accent}"><input type="color" value="${look.tone || look.accent}" data-colour="tone" aria-label="${t('lk_tone')}"></label></div>${slider('colour', 0, 100, '%')}</section>
    <section><h3>${t('lk_bg_t')}</h3>${seg('background', [look.style === 'rig' ? 'studio' : 'ribbons', 'glow', 'mesh', 'dots', 'plain'])}<div class="lk-r"><label class="btn sm filebtn ${look.background === 'image' ? 'primary' : ''}">${icon('image')} ${t(look.background === 'image' ? 'lk_image_other' : 'lk_image')}<input type="file" accept="image/*" id="lkFile" aria-label="${t('lk_image')}"></label>${look.v && look.background !== 'image' ? html`<button type="button" class="btn sm" data-pick="background" data-v="image">${t('lk_image_again')}</button>` : ''}${look.v ? html`<button type="button" class="btn sm" data-image-off>${t('remove')}</button>` : ''}</div>
      ${slider('dim', 0, 80, '%')}${slider('blur', 0, 40, 'px')}<label class="lk-r"><span class="grow">${t(look.style === 'rig' ? 'lk_motion_rig' : 'lk_motion')}</span><span class="switch"><input type="checkbox" id="lkMotion" ${look.motion ? raw('checked') : ''}><i></i></span></label></section>
    <section><h3>${t('lk_glass_t')}</h3>${look.style === 'rig' ? '' : html`${slider('glass', 10, 95, '%')}${slider('frost', 0, 60, 'px')}`}${slider('corners', 4, 32, 'px')}</section>
    <section><h3>${t('lk_font')}</h3>${seg('font', ['system', 'serif', 'kai', 'mono'])}</section>
    <section class="lk-r"><button type="button" class="btn sm" data-reset>${t('lk_reset')}</button><button type="button" class="btn sm" data-copy>${t('lk_copy')}</button><button type="button" class="btn sm" data-paste>${t('lk_paste')}</button></section><form id="lkPaste" class="add" hidden><input name="code" placeholder="${t('lk_code')}" aria-label="${t('lk_code')}" autocomplete="off"><button class="btn sm primary">${t('apply')}</button></form><p class="faint">${t('lk_note')}</p>`);
  document.querySelectorAll('[data-presets]').forEach((x) => set(x, html`${styleRow()}${presetRow()}`));
}
export function openLook() {
  let el = $('#lookPanel'); if (!el) {
    el = document.createElement('aside'); el.id = 'lookPanel'; el.className = 'drawer'; el.setAttribute('aria-label', t('lk_title')); document.body.append(el); el.onclick = click;
    el.oninput = (e) => { const i = e.target; if (i.dataset.lk) change({ [i.dataset.lk]: Number(i.value) }, false); else if (i.dataset.colour) { change({ [i.dataset.colour]: i.value }, false); if (i.dataset.colour === 'tone') i.parentElement.style.background = i.value; } };
    el.onchange = async (e) => { const i = e.target; if (i.id === 'lkMotion') change({ motion: i.checked }, false); else if (i.dataset.colour) draw(); else if (i.id === 'lkFile' && i.files[0]) await picture(i.files[0]); };
    el.onsubmit = (e) => { e.preventDefault(); const x = unpack(e.target.elements.code.value); if (!x) return toast(`✕ ${t('lk_bad')}`, 5000); look = { ...LOOK, ...x, v: look.v }; change({}); };
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden) el.hidden = true; });
  }
  set(el, html`<header><b>${t('lk_title')}</b><button type="button" class="btn sm" data-close>${t('close')}</button></header><div class="lk-b"></div>`); el.hidden = false; draw();
}
async function picture(file) {
  let b; try { b = await shrink(file); } catch { return toast(`✕ ${t('lk_image_bad')}`, 5000); }
  const put = (to) => fetch(`${to}/api/look/image`, { method: 'POST', credentials: 'same-origin', headers: { 'x-localdeck': '1', 'content-type': b.type }, body: b }); const r = await put(''); if (ROOT && r.ok) await put(ROOT).catch(() => {}); // the look is kept per address, so both need the picture
  const d = await r.json().catch(() => ({})); if (!r.ok) return toast(`✕ ${d.message || d.error || r.status}`, 6000); change({ background: 'image', v: d.v });
}
export async function click(e) {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('close' in d) $('#lookPanel').hidden = true; else if (d.styleTo) styleTo(d.styleTo); else if (d.preset) { look = { ...LOOK, ...presetsOf(look)[d.preset], v: look.v }; change({}); } else if (d.pick) change({ [d.pick]: d.v }); else if (d.accent) change({ accent: d.accent }); else if ('toneOff' in d) change({ tone: null }); else if ('reset' in d) { look = { ...LOOK, ...(look.style === 'rig' ? RIG : {}), v: look.v }; change({}); } else if ('imageOff' in d) { await api('/api/look/image', { method: 'DELETE' }); if (ROOT) await fetch('/api/look/image', { method: 'DELETE', headers: { 'x-localdeck': '1' } }).catch(() => {}); change({ v: '', ...(look.background === 'image' ? { background: look.style === 'rig' ? 'studio' : 'ribbons' } : {}) }); } else if ('copy' in d) { try { await navigator.clipboard.writeText(pack(look)); toast(t('lk_copied')); } catch { toast(pack(look), 9000); } } else if ('paste' in d) { const f = $('#lkPaste'); f.hidden = !f.hidden; f.elements.code.focus(); }
}
