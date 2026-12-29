// All projects of this computer as a wall of covers. The ones being worked on are
// large, the others small. What needs a hand has its button on the cover; everything
// else one can do with a project is behind the ⋯, so nothing has to be opened first.
import { $, S, ago, bytes, html, raw, set } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { secret } from './github.js';
import { aboutP, aboutText, coverP } from './inside.js';
import { moving } from './move.js';
import { ORDER, days, homeOf, needs, openTodos, paint, more, projectsClick, runs, siteBad, siteOf, stageOf, W } from './projects.js';

const SORTS = ['stage', 'recent', 'size', 'name']; const QUIET = ['paused', 'done', 'archived'];
const B = { q: '', kind: '', sort: 'stage', y: 0, open: '' }; try { const s = localStorage.getItem('ld-pj-sort'); if (SORTS.includes(s)) B.sort = s; } catch { /* private window */ }
// from a card to its project and back: the board is where it was
let left = false; export const fromBoard = () => left;
addEventListener('hashchange', (e) => { if (/#board$/.test(e.oldURL)) { left = /#projects\/./.test(e.newURL); B.y = left ? scrollY : 0; } });

const byRecent = (a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt);
const SORT = { stage: byRecent, recent: byRecent, size: (a, b) => (b.size?.total || 0) - (a.size?.total || 0), name: (a, b) => a.name.localeCompare(b.name) };
const github = (p) => (p.git?.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1];
export const vscode = (p) => encodeURI(`vscode://file/${p.path.replace(/\\/g, '/').replace(/^\//, '')}`);

// on the cover: the one thing to do, or that it runs, or how many to-dos wait
const PIC = { push: 'up', pull: 'down' };
function hand(x, more) {
  const busy = x.act && W.busy === x.p.id + x.act; const say = html`${icon(PIC[x.act] || x.ic)}${busy ? t('working') : x.label || t('pb_look')}${more ? html` <small>+${more}</small>` : ''}`; const why = raw(`title="${html`${x.text}`.s}"`);
  if (x.act) return html`<button type="button" class="pb-h2" ${why} data-do="${x.act}" data-p="${x.p.id}" ${busy ? raw('disabled') : ''}>${say}</button>`; if (x.log) return html`<button type="button" class="pb-h2" ${why} data-log="${x.log}">${say}</button>`;
  if (x.url) return html`<a class="pb-h2" ${why} href="${x.url}" target="_blank" rel="noopener">${say}</a>`; return x.stage ? html`<button type="button" class="pb-h2" ${why} data-stage-to="${x.stage}" data-p="${x.p.id}">${say}</button>` : html`<a class="pb-h2" ${why} href="#projects/${x.p.id}">${say}</a>`;
}
function card(p, nd) {
  const g = p.git || {}; const td = openTodos(p); const n = nd[0]; const when = B.sort === 'size' ? (p.size ? bytes(p.size.total) : '') : B.sort === 'recent' && g.lastCommitAt ? ago(g.lastCommitAt) : '';
  return html`<article class="pb"><a class="pb-n" href="#projects/${p.id}" title="${homeOf(p.name) || p.path}">${coverP(p)}<b><span class="ellipsis">${p.name}</span>${secret(p) ? html`<i title="${t('gh_private')}">${icon('lock')}</i>` : ''}${when ? html`<small>${when}</small>` : ''}</b></a><p class="pb-d" title="${aboutText(p)}">${aboutText(p)}</p><div class="pb-x">${runs(p) ? html`<span class="pb-r"><i class="li-d run"></i>${t('running_here')}</span>` : ''}${n ? hand(n, nd.length - 1) : ''}${td.length ? html`<a class="pb-c2" href="#projects/${p.id}" title="${td[0].text}">${icon('check')}${td.length}</a>` : ''}</div><button type="button" class="pb-m" data-pmenu="${p.id}" aria-haspopup="menu" aria-expanded="${B.open === p.id}" title="${t('pb_more')}" aria-label="${t('pb_more_x', { x: p.name })}"><i aria-hidden="true"></i></button></article>`;
}

export const boardSkeleton = () => html`<div class="pbs" id="pjAll"><header class="pb-bar" id="pjBar"><a class="pb-g2" href="#projects" title="${t('pj_now')}" aria-label="${t('pj_now')}">${icon('back')}</a><h1>${t('pj_all')}</h1><label class="find">${icon('search')}<input id="pjFind" type="search" placeholder="${t('pj_find')}" aria-label="${t('pj_find')}" autocomplete="off"></label><nav class="fo-f" id="pjKinds" aria-label="${t('fo_kinds')}"></nav><span class="grow"></span><label class="pb-o"><span>${t('pb_sort')}</span><select id="pjSort">${SORTS.map((k) => html`<option value="${k}" ${k === B.sort ? raw('selected') : ''}>${t(`pb_by_${k}`)}</option>`)}</select></label><a class="pb-g2" href="#settings" title="${t('manage_sources')}" aria-label="${t('manage_sources')}">${icon('gear')}</a></header><div id="pjBoard" class="load"></div></div>`;
export function boardBind() {
  const f = $('#pjFind'); f.value = B.q; f.oninput = () => { B.q = f.value; board(); };
  f.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { const a = $('#pjBoard .pb-n'); if (a) location.hash = a.getAttribute('href'); } else if (e.key === 'Escape' && f.value) { e.preventDefault(); f.value = B.q = ''; board(); } };
  $('#pjSort').onchange = (e) => { B.sort = e.target.value; try { localStorage.setItem('ld-pj-sort', B.sort); } catch { /* private window */ } e.target.blur(); board(); };
  $('#pjAll').onclick = (e) => { const k = e.target.closest('[data-pk]'); if (k) { B.kind = k.dataset.pk; return board(); } const m = e.target.closest('[data-pmenu]'); if (m) return B.open === m.dataset.pmenu ? shut(true) : menu(m); return projectsClick(e); }; more(); board(); if (left) scrollTo(0, B.y); left = false;
}
export function board() {
  const el = $('#pjBoard'); if (!el || moving()) return; if (!S.projects.length) { if (S.gotProjects) paint(el, html`<div class="glass detail"><h1>${t('pb_empty')}</h1><p class="muted">${t('pb_empty_s')}</p><p><a class="btn primary" href="#settings">${t('manage_sources')}</a></p></div>`); return; }
  const by = new Map(); for (const x of needs()) by.set(x.p.id, [...(by.get(x.p.id) || []), x]); const nd = (p) => by.get(p.id) || [];
  const kinds = { '': () => true, need: (p) => by.has(p.id), todo: (p) => openTodos(p).length > 0, run: runs }; const count = Object.fromEntries(Object.entries(kinds).map(([k, f]) => [k, S.projects.filter(f).length])); if (B.kind && !count[B.kind]) B.kind = '';
  paint($('#pjKinds'), html`${Object.keys(kinds).map((k) => (count[k] || !k ? html`<button type="button" class="${B.kind === k ? 'on' : ''}" data-pk="${k}" aria-pressed="${B.kind === k}">${t(k ? `pb_k_${k}` : 'pb_k_all')} <span>${count[k]}</span></button>` : ''))}`);
  const q = B.q.trim().toLowerCase(); const l = S.projects.filter((p) => kinds[B.kind](p) && (!q || `${p.name} ${p.group || ''} ${aboutP(p)} ${(p.stack || []).join(' ')} ${homeOf(p.name)}`.toLowerCase().includes(q))).sort(SORT[B.sort]);
  const grid = (m) => html`<div class="pb-g">${m.map((p) => card(p, nd(p)))}</div>`; const big = (p) => (nd(p).length ? 0 : openTodos(p).length || runs(p) ? 1 : 2); const part = (k) => { const m = l.filter((p) => stageOf(p) === k); if (QUIET.includes(k)) m.sort((a, b) => big(a) - big(b)); return m.length ? html`<section class="pb-c ${k === 'active' ? 'big' : ''}" data-zone="${k}" style="--n:${m.length}"><h2>${t(`stg_${k}`)} <span class="num">${m.length}</span></h2>${grid(m)}</section>` : ''; };
  if (!l.length) return void paint(el, html`<p class="muted">${t('pj_none')}</p>`);
  // the ones being worked on large, the other groups small and next to each other
  paint(el, B.sort !== 'stage' ? html`<section class="pb-c big">${grid(l)}</section>` : html`${part('active')}<div class="pb-q">${ORDER.filter((k) => k !== 'active').map(part)}</div>`);
}

// ---------- what one can do with a project, right from its card ----------
function menu(btn) {
  shut(); const p = S.projects.find((x) => x.id === btn.dataset.pmenu); if (!p) return; const now = stageOf(p); const full = github(p); const site = siteOf(p); const m = document.createElement('div'); m.id = 'pjMenu'; m.className = 'pb-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', p.name);
  const it = (ic, text, attr) => html`<button type="button" role="menuitem" ${raw(attr)}>${icon(ic)}${text}</button>`; const id = `data-p="${p.id}"`; const to = (href, ic, text, out = true) => html`<a role="menuitem" href="${href}" ${out ? raw('target="_blank" rel="noopener"') : ''}>${icon(ic)}${text}</a>`;
  set(m, html`<b class="pb-t ellipsis">${p.name}</b><div class="pb-i">${to(`#projects/${p.id}`, 'list', t('pb_open'), false)}${it('spark', t('to_ai'), `data-ai="${p.id}"`)}${S.here ? html`${to(vscode(p), 'code', 'VS Code', false)}${it('folder', t('open_folder'), `data-open="folder" ${id}`)}${it('terminal', t('open_terminal'), `data-open="terminal" ${id}`)}` : ''}${site ? to(site, 'globe', t('open_site')) : ''}${full ? to(`https://github.com/${full}`, 'branch', 'GitHub') : ''}</div><div class="pb-p" role="group" aria-label="${t('move_to')}"><span>${t('move_to')}</span>${ORDER.map((k) => html`<button type="button" role="menuitemradio" aria-checked="${k === now}" class="${k === now ? 'on' : ''}" data-stage-to="${k}" data-p="${p.id}">${t(`stg_${k}`)}</button>`)}</div><button type="button" role="menuitem" class="pb-h" data-phide="${p.id}">${t('hide_this')}</button>`);
  document.body.append(m); B.open = p.id; btn.setAttribute('aria-expanded', 'true'); const r = btn.getBoundingClientRect(); const { offsetWidth: w, offsetHeight: h } = m; const down = r.bottom + h + 12 < innerHeight || r.top < h + 12;
  m.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w))}px`; m.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, down ? r.bottom + 6 : r.top - h - 6))}px`; m.querySelector('a, button').focus({ preventScroll: true });
  m.onclick = (e) => { const x = e.target.closest('a, button'); if (!x) return; projectsClick(e); shut(); };
  m.onkeydown = (e) => { const l = [...m.querySelectorAll('a, button')]; const i = l.indexOf(document.activeElement); const go = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (go) { e.preventDefault(); l[(i + go + l.length) % l.length].focus(); } else if (e.key === 'Tab') shut(true); };
}
function shut(back = false) { const m = $('#pjMenu'); if (!m) return; m.remove(); const b = [...document.querySelectorAll('[data-pmenu]')].find((x) => x.dataset.pmenu === B.open); B.open = ''; b?.setAttribute('aria-expanded', 'false'); if (back) b?.focus(); }
document.addEventListener('pointerdown', (e) => { if ($('#pjMenu') && !e.target.closest?.('#pjMenu, [data-pmenu]')) shut(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#pjMenu')) { e.preventDefault(); shut(true); } });
addEventListener('hashchange', () => shut()); addEventListener('resize', () => shut()); addEventListener('scroll', () => shut(), { passive: true });
