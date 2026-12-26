// How to use it: short steps with the real names of the buttons, and a button
// that goes there and shows the spot. Opened from the search box, the settings,
// or a "how does this work?" next to the thing itself; offered once at first.
import { $, S, html, set } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';

// steps: how many gd_<id>_1…n there are; go: the page, and what to point at there
const LIST = [
  { id: 'start', ic: 'home', pic: ['home', 'screen', 'server', 'chip', 'chat', 'folder'], steps: 6, go: ['overview', ''] },
  { id: 'phone', ic: 'phone', pic: ['screen', 'key', 'phone'], steps: 4, go: ['settings', '#pairing'], more: 3 },
  { id: 'link', ic: 'link', pic: ['laptop', 'link', 'tower'], steps: 4, go: ['settings', '[data-fold="set-peers"]'], more: 2 },
  { id: 'files', ic: 'file', pic: ['file', 'up', 'laptop'], steps: 3, go: ['all/files', '#sfBox'], more: 2, linked: true },
  { id: 'batch', ic: 'list', pic: ['list', 'tower', 'laptop'], steps: 5, go: ['all/batch', '#bqForm'], more: 3, linked: true },
  { id: 'ai', ic: 'chat', pic: ['edit', 'eye', 'check'], steps: 3, go: ['ai', '#view'], more: 1 },
  { id: 'ask', ic: 'shield', pic: ['trash', 'shield', 'check'], steps: 3 },
  { id: 'bar', ic: 'screen', pic: ['down', 'screen'], steps: 3, more: 1 },
  { id: 'look', ic: 'palette', pic: ['palette', 'spark'], steps: 2 },
];
const SEEN = 'ld-guide'; const seen = () => { try { return localStorage.getItem(SEEN); } catch { return '1'; } }; const mark = () => { try { localStorage.setItem(SEEN, '1'); } catch { /* private window */ } $('#gdHi')?.remove(); };
const rows = (id, k, n) => Array.from({ length: n }, (_, i) => t(`gd_${id}_${k}${i + 1}`));

export const guideFind = () => LIST.map((x) => ({ k: 'guide', n: `${t('gd_t')} · ${t(`gd_${x.id}`)}`, h: x.id, w: t(`gd_${x.id}_w`), c: '' }));
export const howBtn = (id) => html`<button type="button" class="linkbtn gd-how" data-guide="${id}">${t('gd_how')}</button>`;

export function openGuide(id = 'start') {
  mark(); let d = $('#guide'); if (!d) { d = document.createElement('dialog'); d.id = 'guide'; d.className = 'gd'; d.setAttribute('aria-label', t('gd_t')); document.body.append(d); d.onclose = () => d.remove(); d.onclick = (e) => { if (e.target === d || e.target.closest('[data-gdx]')) return d.close(); const a = e.target.closest('[data-gdt]'); if (a) return draw(d, a.dataset.gdt, true); const g = e.target.closest('[data-gdgo]'); if (g) { d.close(); point(LIST.find((x) => x.id === g.dataset.gdgo).go); } }; d.showModal(); }
  draw(d, LIST.some((x) => x.id === id) ? id : 'start');
}
function draw(d, id, focus = false) {
  const i = LIST.findIndex((x) => x.id === id); const x = LIST[i]; const next = LIST[i + 1]; const alone = x.linked && !S.cfg?.linked;
  set(d, html`<header class="gd-h"><h2>${t('gd_t')}</h2><button type="button" class="btn sm" data-gdx aria-label="${t('close')}">✕</button></header><div class="gd-c"><nav aria-label="${t('gd_t')}">${LIST.map((y) => html`<button type="button" data-gdt="${y.id}" class="${y.id === id ? 'on' : ''}" aria-current="${y.id === id}">${icon(y.ic)}<span>${t(`gd_${y.id}`)}</span></button>`)}</nav>
    <article><div class="gd-p" aria-hidden="true">${x.pic.map((p) => html`<span>${icon(p)}</span>`)}</div><h3 tabindex="-1">${t(`gd_${id}`)}</h3><p class="muted">${t(`gd_${id}_w`)}</p>${alone ? html`<p class="gd-n">${t('gd_alone')} <button type="button" class="linkbtn" data-gdt="link">${t('gd_link')}</button></p>` : ''}
      <ol>${rows(id, '', x.steps).map((s) => html`<li>${s}</li>`)}</ol>${x.more ? html`<h4>${t('gd_stuck')}</h4><ul>${rows(id, 'x', x.more).map((s) => html`<li>${s}</li>`)}</ul>` : ''}
      <div class="hand-b">${x.go && !alone && S.cfg ? html`<button type="button" class="btn primary" data-gdgo="${id}">${t('gd_go')}</button>` : ''}<span class="grow"></span>${next ? html`<button type="button" class="btn" data-gdt="${next.id}">${t('gd_next', { x: t(`gd_${next.id}`) })}</button>` : html`<button type="button" class="btn" data-gdx>${t('close')}</button>`}</div></article></div>`);
  d.querySelector('article').scrollTop = 0; if (focus) d.querySelector('h3').focus({ preventScroll: true }); d.querySelector('nav .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
// go to the page, open what is folded, and let the spot glow for a moment
function point([hash, sel]) {
  location.hash = `#${hash}`; if (!sel) return scrollTo({ top: 0, behavior: 'smooth' }); let n = 0; const look = setInterval(() => { const el = document.querySelector(sel); if (!el?.offsetHeight && ++n < 40) return; clearInterval(look); if (!el) return; if (el.matches('details')) el.open = true; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('gd-here'); setTimeout(() => el.classList.remove('gd-here'), 4200); }, 150);
}
// once per browser, small and out of the way
export function guideHi() {
  if (seen() || $('#gdHi') || S.view === 'setup') return; const b = document.createElement('aside'); b.id = 'gdHi'; b.className = 'gd-hi'; b.setAttribute('role', 'status'); document.body.append(b); set(b, html`<div><b>${t('gd_hi')}</b><span>${t('gd_hi_s')}</span></div><button type="button" class="btn sm primary" data-guide="start">${t('gd_hi_go')}</button><button type="button" class="btn sm" data-gdno>${t('gd_hi_no')}</button>`);
}
document.addEventListener('click', (e) => { const g = e.target.closest?.('[data-guide]'); if (g) { e.preventDefault(); openGuide(g.dataset.guide); } else if (e.target.closest?.('[data-gdno]')) mark(); });
