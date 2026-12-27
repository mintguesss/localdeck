// How to use it: a gallery of small films, one per feature, and a tour that
// leads through it on the real screen (tour.js). Opened from the search box, the
// settings, or a "how does this work?" next to the thing itself; offered once.
import { $, S, html, raw, set } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { AT, ROOT } from './base.js';
import { rig } from './scene.js';
import { GROUPS, TOPICS, onTab, shows, tabOf, topicOf, topicOn } from './topics.js';

const SEEN = 'ld-guide'; const DONE = 'ld-guide-done'; const NEXT = 'ld-tour'; // NEXT: a tour that goes on at another address
const get = (k, no) => { try { return localStorage.getItem(k); } catch { return no; } }; const put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const mark = () => { put(SEEN, '1'); $('#gdHi')?.remove(); }; const done = () => { try { return new Set(JSON.parse(get(DONE)) || []); } catch { return new Set(); } };
export const learned = (id) => { put(DONE, JSON.stringify([...done().add(id)])); howMark(); };
export const guideFind = () => TOPICS.map((x) => ({ k: 'guide', n: `${t('gd_t')} · ${t(`gd_${x.id}`)}`, h: x.id, w: t(`gd_${x.id}_w`), c: '' }));
export const howBtn = (id) => html`<button type="button" class="linkbtn gd-how" data-guide="${id}">${t('gd_how')}</button>`;
// the steps that can be shown here and now, each with the number its words go by
const WHEN = { rig: () => rig(), glass: () => !rig(), repo: () => Boolean(S.repo?.site), project: () => S.projects.length > 0, tab: () => false };
const all = (x) => x.tour.map(([page = '', sel = '', panel = '', when = ''], n) => ({ page, sel, panel, when, n }));
export const stepsOf = (x) => all(x).filter((s) => !WHEN[s.when] || WHEN[s.when]());
export function stepsHere(x, at) { const tab = tabOf(x, at); const l = tab ? all(x).filter((s) => onTab(s.page, tab) && (s.when === 'tab' || !WHEN[s.when] || WHEN[s.when]())) : []; return l.some((s) => s.sel) ? l : stepsOf(x); }
const at = () => location.hash.slice(1) || 'overview'; const now = () => topicOn(S.view, at()); export const partOf = (x) => `${x.id}@${tabOf(x, at())}`;
export const step = (id, i) => { const [a, ...b] = t(`gd_${id}_${i + 1}`).split('|'); return { title: a, text: b.join('|') }; };

// the films, the tour and what they look like are fetched when somebody wants to see them
let kit = null; const css = () => new Promise((ok) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'guide.css'; l.onload = l.onerror = ok; document.head.append(l); });
export const guideKit = () => (kit ||= Promise.all([import('./movies.js'), import('./tour.js'), css()]).then(([m, r]) => ({ ...m, ...r })).catch((e) => { kit = null; throw e; }));
const can = (x) => Boolean(S.cfg && shows(x) && (!x.linked || S.cfg.linked || AT));

export async function openGuide(id = '') {
  mark(); await guideKit(); let d = $('#guide'); if (!d) {
    d = document.createElement('dialog'); d.id = 'guide'; d.className = 'gd'; d.setAttribute('aria-label', t('gd_t')); document.body.append(d); d.onclose = () => d.remove();
    d.onclick = (e) => { if (e.target === d || e.target.closest('[data-gdx]')) return d.close(); const go = e.target.closest('[data-tour]'); if (go) { d.close(); return startTour(go.dataset.tour); } const a = e.target.closest('[data-gdt]'); if (a) draw(d, a.dataset.gdt, true); };
    // a film plays while it is pointed at, or has the keyboard; the big one plays by itself
    const run = (e, on) => { const c = e.target.closest?.('.gd-i'); if (c && !(on ? false : c.contains(e.relatedTarget))) guideKit().then((k) => (on ? k.play(c.querySelector('.mv'), !c.dataset.on) : k.still(c.querySelector('.mv')))).then(() => { if (on) c.dataset.on = '1'; else delete c.dataset.on; }); };
    d.addEventListener('pointerover', (e) => run(e, true)); d.addEventListener('pointerout', (e) => run(e, false)); d.addEventListener('focusin', (e) => run(e, true)); d.addEventListener('focusout', (e) => run(e, false)); d.showModal();
  }
  return draw(d, TOPICS.some((x) => x.id === id) ? id : '');
}
async function draw(d, id, focus = false) {
  const { film, still, play } = await guideKit(); const seen = done(); const x = id && topicOf(id); const i = TOPICS.indexOf(x); const turn = (y, dir) => (y ? html`<button type="button" class="gd-t ${dir}" data-gdt="${y.id}"><span>${dir === 'l' ? '‹' : '›'}</span><b>${t(`gd_${y.id}`)}</b></button>` : html`<span></span>`);
  const n = TOPICS.filter((y) => seen.has(y.id)).length; const card = (y) => html`<button type="button" class="gd-i" data-gdt="${y.id}"><span class="gd-v">${raw(film(y.id))}</span><b>${t(`gd_${y.id}`)}</b><span class="gd-w">${t(`gd_${y.id}_w`)}</span><small>${seen.has(y.id) ? html`<i>${icon('check')}${t('gd_done')}</i>` : t('gd_n', { n: stepsOf(y).length })}</small></button>`;
  set(d, html`<header class="gd-h">${x ? html`<button type="button" class="btn sm" data-gdt="">‹ ${t('gd_all')}</button>` : html`<h2>${t('gd_t')}</h2><span class="muted">${t('gd_s')}</span>`}<span class="grow"></span>${x ? '' : html`<span class="gd-k" title="${t('gd_seen', { n, m: TOPICS.length })}">${t('gd_seen', { n, m: TOPICS.length })}</span>`}<button type="button" class="btn sm" data-gdx aria-label="${t('close')}">✕</button></header>
    <div class="gd-b">${x ? html`<article class="gd-a"><div class="gd-l"><div class="gd-v">${raw(film(id))}</div>${can(x) ? html`<button type="button" class="btn primary gd-go" data-tour="${id}">${raw(PLAY)}${t('gd_tour')}</button>` : x.linked && S.cfg ? html`<p class="gd-n">${t('gd_alone')} <button type="button" class="linkbtn" data-gdt="link">${t('gd_link')}</button></p>` : ''}</div>
        <div class="gd-r"><h3 tabindex="-1">${t(`gd_${id}`)}</h3><p class="muted">${t(`gd_${id}_w`)}</p><ol>${stepsOf(x).map((y) => { const s = step(id, y.n); return html`<li><div><b>${s.title}</b><span>${s.text}</span></div></li>`; })}</ol>${x.more ? html`<details><summary>${t('gd_stuck')}</summary><ul>${Array.from({ length: x.more }, (_, n) => html`<li>${t(`gd_${id}_x${n + 1}`)}</li>`)}</ul></details>` : ''}</div></article><footer class="gd-f">${turn(TOPICS[i - 1], 'l')}${turn(TOPICS[i + 1], 'r')}</footer>`
      : html`${S.cfg && !seen.has('start') ? html`<button type="button" class="gd-s" data-tour="start"><i>${raw(PLAY)}</i><span><b>${t('gd_walk')}</b><small>${t('gd_walk_s')}</small></span></button>` : ''}${GROUPS.map((g, n) => html`<section><h3>${t(`gd_g_${g}`)}</h3><div class="gd-g">${TOPICS.filter((y) => y.g === n).map(card)}</div></section>`)}`}</div>`);
  d.querySelectorAll('.mv').forEach((v) => (x ? play(v, true) : still(v))); d.querySelector('.gd-b').scrollTop = 0; if (x) learned(id); if (focus) (d.querySelector('.gd-r h3') || d.querySelector('.gd-i')).focus({ preventScroll: true });
}
export const PLAY = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.500-6.500z" fill="currentColor" stroke-linejoin="round"/></svg>';

export async function startTour(id, here = false) {
  mark(); const x = topicOf(id); if (AT && x.linked) { try { sessionStorage.setItem(NEXT, id); } catch { /* it only opens the page */ } location.href = `/#${x.tour.find((s) => s[0])[0]}`; return; }
  (await guideKit()).tour(x, here);
}
// How the page that is open works: a quiet button on the page itself, never in the
// menu, and a row at its foot. In the rig style it is one of the model's own
// buttons (stage.js); without a model it is at the right end of the page's first line.
const known = (x, seen = done()) => !x || seen.has(x.id) || seen.has(partOf(x));
export const pageHow = (cls) => { const x = now(); return x ? html`<button type="button" class="pg-q ${cls} ${known(x) ? '' : 'new'}" data-how="${x.id}" title="${t('gd_page')}"><i aria-hidden="true">?</i>${t('gd_how')}</button>` : ''; };
function howPut() {
  const view = $('#view'); if (!view || view.querySelector('.pg-q.own')) return; const at = view.querySelector(':scope > .subtabs') ? view : view.querySelector('.hero-card, #svcTools'); if (!at) return;
  const b = document.createElement('div'); b.className = 'pg-qa'; set(b, pageHow('own')); if (b.childElementCount) at.prepend(b);
}
export function howMark() { const old = known(now()); document.querySelectorAll('.pg-q').forEach((b) => b.classList.toggle('new', !old)); }
export function howRow() {
  const el = $('#pgHow'); if (!el) return; const x = now(); el.hidden = !x; if (x) set(el, html`<span>${t('gd_page')}</span><button type="button" class="btn sm" data-how="${x.id}">${raw(PLAY)}${t('gd_lead')}</button><button type="button" class="linkbtn" data-guide="all">${t('gd_all')}</button>`); howPut(); howMark();
}
// once per browser, small and out of the way; or a tour that was begun at another address
export function guideHi() {
  let next = ''; try { next = sessionStorage.getItem(NEXT) || ''; sessionStorage.removeItem(NEXT); } catch { /* none */ } if (next) return startTour(next);
  if (get(SEEN, '1') || AT || ROOT || $('#gdHi') || S.view === 'setup') return; const b = document.createElement('aside'); b.id = 'gdHi'; b.className = 'gd-hi'; b.setAttribute('role', 'status'); document.body.append(b);
  set(b, html`<i>${icon('spark')}</i><div><b>${t('gd_hi')}</b><span>${t('gd_hi_s')}</span></div><button type="button" class="btn sm primary" data-tour="start">${t('gd_walk')}</button><button type="button" class="btn sm" data-gdno>${t('gd_hi_no')}</button>`);
}
document.addEventListener('click', (e) => { const g = e.target.closest?.('[data-guide]'); if (g) { e.preventDefault(); return openGuide(g.dataset.guide === 'all' ? '' : g.dataset.guide); } const r = e.target.closest?.('#gdHi [data-tour]'); const h = e.target.closest?.('[data-how]'); if (h) return void startTour(now()?.id || h.dataset.how, true); if (r) startTour(r.dataset.tour); else if (e.target.closest?.('[data-gdno]')) mark(); });
