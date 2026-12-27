// The portfolio as its visitors see it: one work large, with its picture, and
// all of them below. It comes from the owner's repofolio site; the pictures by
// way of this LocalDeck, so the page itself asks nobody else for anything.
import { $, S, ago, html } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { ROOT } from './base.js';
import { paint } from './projects.js';

const W = { id: '', cat: '', gone: new Set() }; // the work on show, the filter, and pictures that did not come
const CATS = ['ai', 'web', 'dev', 'team', 'other']; const catName = (c) => (CATS.includes(c) ? t(`fo_c_${c}`) : c); const days = (at) => (at ? (Date.now() - Date.parse(at)) / 86400000 : Infinity);
export const works = () => S.repo?.works || []; const bare = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/+$/, ''); } catch { return u; } };
const fresh = () => days(S.repo?.siteAt) < 3; // an old look at a website proves nothing
export const downOf = (w) => (fresh() ? w.deployments.find((d) => d.ok === false) : null); const siteOf = (w) => downOf(w) || w.deployments[0] || null;
const say = (d) => (d.ok === false ? (fresh() ? `${t('pf_down')}${d.status ? ` (${d.status})` : ''}` : t('pf_unknown')) : t(d.ok ? 'pf_up' : 'pf_unknown'));
const mark = (w) => { const d = siteOf(w); return d ? html`<span class="fo-s"><i class="li-d ${downOf(w) ? 'warn' : d.ok ? 'run' : ''}"></i>${say(d)}</span>` : html`<span class="fo-s">${w.status && ['active', 'maintenance', 'paused', 'done', 'archived'].includes(w.status) ? t(`stg_${w.status}`) : ''}</span>`; };
const letters = (n) => { const p = String(n).split(/[\s_.-]+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[1][0] : String(n).slice(0, 2)).toUpperCase(); };
// the picture, or its letters where there is none
const picture = (w, cls = '') => html`<span class="fo-p ${cls} ${!w.picture || W.gone.has(w.id) ? 'no' : ''}" data-l="${letters(w.name)}">${w.picture && !W.gone.has(w.id) ? html`<img src="${ROOT}/api/repofolio/picture?id=${encodeURIComponent(w.id)}" data-fo="${w.id}" alt="" decoding="async" ${cls ? '' : 'loading=lazy'}>` : ''}</span>`;
document.addEventListener('error', (e) => { const i = e.target; if (i?.dataset?.fo) { W.gone.add(i.dataset.fo); i.closest('.fo-p')?.classList.add('no'); i.remove(); } }, true);

const card = (w, on = false) => html`<a class="fo-c ${on ? 'on' : ''}" href="#folio/${encodeURIComponent(w.id)}" ${on ? 'aria-current=true' : ''}>${picture(w)}<b class="ellipsis">${w.name}</b><span class="fo-d">${w.about || w.summary}</span><span class="fo-m">${mark(w)}<span class="fo-h">${icon(w.local ? 'screen' : 'branch')}${t(w.local ? 'fo_here' : 'fo_there')}</span></span></a>`;
const byNews = (a, b) => Number(Boolean(downOf(b))) - Number(Boolean(downOf(a))) || String(b.updated || '').localeCompare(String(a.updated || ''));
// on the first page of the projects: the newest ones, and whatever needs a look
export function folioStrip() {
  if (!S.repo?.site) return ''; const l = works(); if (!l.length) return ''; const live = l.filter((w) => w.deployments.length); const bad = l.filter(downOf).length;
  return html`<section class="d-s fo-strip"><header><h2>${t('pf_t')}</h2><span class="muted">${t('fo_strip')} · ${t('fo_n', { n: l.length, m: live.length })}${bad ? html` · <b class="fo-bad">${t('fo_bad', { n: bad })}</b>` : ''}</span><span class="grow"></span><a class="btn sm" href="#folio">${t('fo_all')}</a></header><div class="fo-g">${[...l].sort(byNews).slice(0, 4).map((w) => card(w))}</div></section>`;
}
// beside one project: what the public sees of it
export const folioOf = (p) => works().find((w) => w.local === p.id) || works().find((w) => w.fullName === S.repo?.byProject?.[p.id]?.fullName) || null;
export const folioPicture = (p) => { const w = folioOf(p); return w?.picture && !W.gone.has(w.id) ? html`<a class="fo-one" href="#folio/${encodeURIComponent(w.id)}" aria-label="${t('pf_t')}: ${w.name}">${picture(w, 'big')}</a>` : ''; };

export const folioSkeleton = () => html`<div class="fo" id="foPage"><header class="gh-h fo-lead" id="foLead"></header><section class="glass fo-hero load" id="foHero"></section><nav class="fo-f" id="foBar" aria-label="${t('fo_kinds')}"></nav><div class="fo-g all load" id="foGrid"></div></div>`;
export function folioBind() { $('#foPage').onclick = (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; W.cat = W.cat === b.dataset.cat ? '' : b.dataset.cat; folio(); }; folioPick(); }
export function folioPick() {
  const id = decodeURIComponent(location.hash.split('/').slice(1).join('/')); const l = works(); if (id !== W.id && id && $('#foHero')?.getBoundingClientRect().top < 0) scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  W.id = l.some((w) => w.id === id) || !l.length ? id : ''; folio();
}
const KINDS = { live: (w) => w.deployments.length, here: (w) => w.local, down: (w) => downOf(w) };
export function folio() {
  const box = $('#foPage'); if (!box || !S.repo) return; const l = works();
  if (!l.length) { box.querySelectorAll('.load').forEach((x) => x.classList.remove('load')); $('#foBar').hidden = $('#foGrid').hidden = true; paint($('#foLead'), ''); paint($('#foHero'), html`<div class="fo-none"><h1>${t('pf_t')}</h1><p>${t(S.repo.site ? 'fo_empty' : 'fo_setup')}</p>${S.repo.site ? '' : html`<a class="btn primary" href="#settings">${t('fo_set')}</a>`}</div>`); return; }
  $('#foBar').hidden = $('#foGrid').hidden = false; const first = [...l].sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || ''))).find((w) => w.picture && w.deployments.length && !downOf(w)) || l[0]; const w = l.find((x) => x.id === W.id) || first; const i = l.indexOf(w); const go = (k, s, x) => html`<a class="btn sm" href="#folio/${encodeURIComponent(l[(i + k + l.length) % l.length].id)}" aria-label="${t(x)}" title="${t(x)}">${s}</a>`; const d = siteOf(w);
  const out = (url, text, cls = '') => html`<a class="btn ${cls}" href="${url}" target="_blank" rel="noopener">${text} ↗</a>`; const shot = picture(w, 'big');
  paint($('#foLead'), html`<div class="grow"><p><b>${t('fo_is')}</b> ${t('fo_is_s')} <a href="#github">${t('fo_is_gh')}</a></p></div><a class="btn sm" href="${S.repo.site}" target="_blank" rel="noopener">${t('pf_open')} ↗</a>`);
  paint($('#foHero'), html`<div class="fo-a" aria-hidden="true">${w.picture && !W.gone.has(w.id) ? html`<img src="${ROOT}/api/repofolio/picture?id=${encodeURIComponent(w.id)}" alt="">` : ''}</div>
    ${d || w.page ? html`<a class="fo-v" href="${d?.url || w.page}" target="_blank" rel="noopener" aria-label="${t(d ? 'fo_visit' : 'pf_page')}: ${w.name}">${shot}</a>` : html`<div class="fo-v">${shot}</div>`}
    <div class="fo-t"><p class="fo-k">${[w.category && catName(w.category), w.stars ? `★ ${w.stars}` : '', w.release].filter(Boolean).join(' · ')}<span class="grow"></span><span class="num">${i + 1} / ${l.length}</span>${go(-1, '‹', 'fo_prev')}${go(1, '›', 'fo_next')}</p><h1>${w.name}</h1><p class="fo-w">${w.about || w.summary}</p>
      ${w.features.length ? html`<ul>${w.features.slice(0, 4).map((x) => html`<li>${x}</li>`)}</ul>` : ''}${w.stack.length ? html`<div class="fo-x">${w.stack.map((x) => html`<span class="chip">${x}</span>`)}</div>` : ''}
      ${d ? html`<p class="fo-u">${mark(w)} <span class="faint ellipsis">${bare(d.url)}</span></p>` : ''}
      <div class="d-a">${d ? out(d.url, t('fo_visit'), 'primary') : ''}${w.page ? out(w.page, t('pf_page')) : ''}${w.code ? out(w.code, 'GitHub') : ''}${w.local ? html`<a class="btn" href="#projects/${w.local}">${icon('folder')} ${t('fo_local')}</a>` : ''}</div></div>`);
  const kinds = [...new Set(l.map((x) => x.category).filter(Boolean))].sort((a, b) => (CATS.indexOf(a) + 99) % 99 - (CATS.indexOf(b) + 99) % 99); const test = KINDS[W.cat] || ((x) => !W.cat || x.category === W.cat); const chip = (k, text, n) => (n ? html`<button type="button" class="${W.cat === k ? 'on' : ''}" data-cat="${k}" aria-pressed="${W.cat === k}">${text} <span>${n}</span></button>` : '');
  paint($('#foBar'), html`${chip('', t('fo_every'), l.length)}${kinds.map((k) => chip(k, catName(k), l.filter((x) => x.category === k).length))}<i></i>${chip('live', t('fo_live'), l.filter(KINDS.live).length)}${chip('here', t('fo_here'), l.filter(KINDS.here).length)}${chip('down', t('pf_down'), l.filter(KINDS.down).length)}<span class="grow"></span><span class="faint">${S.repo.from ? `${t('fo_from', { x: S.repo.from })} · ` : ''}${t('pf_at', { x: ago(S.repo.siteAt) })}</span>`);
  const m = l.filter(test); paint($('#foGrid'), m.map((x) => card(x, x === w)));
}
