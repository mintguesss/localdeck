// Where a project lives. Three places are easily mixed up: this computer, the
// owner's account on GitHub, and the portfolio, a public website made from the
// public part of it. This page shows the first two over each other; the map on
// the first page of the projects and the line on each project show all three.
import { $, S, api, ago, html, raw } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { paint } from './projects.js';
import { folioOf, works } from './folio.js';
import { AT } from './base.js';

const W = { kind: '', all: {}, at: 0, going: null }; const MANY = 12;
const fullOf = (p) => (String(p.git?.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/i)?.[1] || '').toLowerCase();
export const hereName = () => (AT ? S.st?.host || t('wh_here') : t('wh_here'));
export const repos = () => (S.gh?.ok ? S.gh.repos : null);
export const ghOf = (p) => { const f = fullOf(p); return f ? (repos() || []).find((r) => r.fullName.toLowerCase() === f) || null : null; };
const localOf = (r) => S.projects.find((p) => fullOf(p) === r.fullName.toLowerCase()) || null; const workOf = (r) => works().find((w) => w.fullName.toLowerCase() === r.fullName.toLowerCase()) || null;
// own: on the owner's account; other: somebody else's; else: on another site; here: nowhere but here; maybe: on GitHub, and no list to ask
export function whereOf(p) {
  if (!p.git?.remote) return 'here'; const f = fullOf(p); if (!f) return 'else'; if (ghOf(p) || folioOf(p)) return 'own'; if (!repos()) return 'maybe'; return f.split('/')[0] === S.gh.login.toLowerCase() ? 'maybe' : 'other';
}
export const secret = (p) => Boolean(ghOf(p)?.private);
const seen = (hidden) => html`<span class="vz ${hidden ? 'p' : ''}">${icon(hidden ? 'lock' : 'globe')}${t(hidden ? 'gh_private' : 'gh_public')}</span>`;

// Asked for beside the rest, because GitHub may take a while; the server keeps the answer.
export function ghLoad(then = () => {}, fresh = false) {
  if (!fresh && S.gh && Date.now() - W.at < 60000) return Promise.resolve();
  W.going ||= api(`/api/repos${fresh ? '?fresh=1' : ''}`).catch(() => null).then((r) => { W.at = Date.now(); S.gh = r?.ok ? r.data : S.gh || { ok: false, code: 'offline' }; }).finally(() => { W.going = null; });
  return W.going.then(then); // everybody who asked is told, also those who came while it was on its way
}

// ---------- the map: three places and what they share ----------
const place = (href, ic, name, n, text, on) => html`<a class="wh-n ${on ? 'on' : ''}" href="${href}" ${on ? raw('aria-current="page"') : ''}><span class="wh-i">${icon(ic)}</span><b>${name}</b>${n == null ? '' : html`<span class="num">${n}</span>`}<small>${text}</small></a>`;
export function whereMap() {
  const l = S.projects; const g = repos(); const w = works(); const lone = l.filter((p) => whereOf(p) === 'here').length; const both = g ? g.filter(localOf).length : 0; const hidden = g ? g.filter((r) => r.private).length : 0; const shown = g ? g.filter(workOf).length : w.length; const join = (n, text) => html`<span class="wh-l">${n ? html`<em>${t(text, { n })}</em>` : ''}</span>`;
  return html`<nav class="wh ${S.repo?.site ? '' : 'two'}" aria-label="${t('wh_map')}">${place('#projects', 'screen', hereName(), l.length, lone ? t('wh_here_n', { n: lone }) : t('wh_here_s'), false)}${join(both, 'wh_both')}${place('#github', 'branch', 'GitHub', g ? g.length : null, !S.gh ? t('gh_wait') : g ? (hidden ? t('wh_gh_s', { n: hidden }) : t('wh_gh_0')) : t('wh_gh_no'))}${S.repo?.site ? html`${join(shown, 'wh_shown')}${place('#folio', 'globe', t('pf_t'), w.length || null, t('wh_pf_s'))}` : ''}</nav>`;
}
// the same for one project, in one line
export function trail(p) {
  const k = whereOf(p); const r = ghOf(p); const w = folioOf(p); const f = fullOf(p); const hidden = r?.private; const step = (ic, name, text, on, href) => { const x = html`${icon(ic)}<b>${name}</b><span>${text}</span>`; return href ? html`<a class="tr-n ${on ? 'on' : ''}" href="${href}" ${href[0] === '#' ? '' : raw('target="_blank" rel="noopener"')}>${x}</a>` : html`<span class="tr-n ${on ? 'on' : ''}">${x}</span>`; };
  const gh = { own: () => t(hidden ? 'gh_private' : 'gh_public'), maybe: () => t('tr_yes'), other: () => t('tr_other', { x: f.split('/')[0] }), else: () => t('tr_else'), here: () => t('tr_none') }[k]();
  return html`<div class="wt" aria-label="${t('wh_map')}">${step('screen', hereName(), t('tr_yes'), true)}<i></i>${step(hidden ? 'lock' : 'branch', 'GitHub', gh, ['own', 'maybe', 'other'].includes(k), f ? `https://github.com/${f}` : '')}${S.repo?.site ? html`<i></i>${step('globe', t('pf_t'), t(w ? 'tr_yes' : hidden ? 'tr_hidden' : 'tr_none_pf'), Boolean(w), w ? `#folio/${encodeURIComponent(w.id)}` : '')}` : ''}</div>`;
}

// ---------- the page ----------
export const ghSkeleton = () => html`<div class="gh" id="ghPage"><header class="gh-h" id="ghHead"></header><div class="gh-b load" id="ghBoard"></div></div>`;
export function ghBind() {
  $('#ghPage').onclick = async (e) => {
    const b = e.target.closest('[data-gk],[data-gall],[data-gnew],[data-copy]'); if (!b) return; const d = b.dataset;
    if (d.copy) { await navigator.clipboard?.writeText(d.copy).catch(() => {}); b.textContent = t('copied'); return; }
    if (d.gnew != null) { b.disabled = true; await ghLoad(() => {}, true); b.disabled = false; } else if (d.gall) W.all[d.gall] = !W.all[d.gall]; else W.kind = W.kind === d.gk ? '' : d.gk; ghView();
  }; ghView(); ghLoad(ghView);
}
const meta = (r) => [r.lang, r.archived ? t('stg_archived') : '', r.fork ? t('gh_fork') : '', r.pushedAt ? t('gh_push', { x: ago(r.pushedAt) }) : '', r.on?.length ? t('gh_on', { x: r.on.join(t('gh_and')) }) : ''].filter(Boolean).join(' · ');
const inFolio = (r) => { const w = workOf(r); return w ? html`<a class="gh-f" href="#folio/${encodeURIComponent(w.id)}">${t('pf_t')}</a>` : ''; };
const row = (r, p) => html`<li><a class="gh-n" href="${p ? `#projects/${p.id}` : `https://github.com/${r.fullName}`}" ${p ? '' : raw('target="_blank" rel="noopener"')}>${r.name}${p ? '' : ' ↗'}</a><span class="gh-t">${inFolio(r)}${seen(r.private)}</span>${r.about ? html`<p>${r.about}</p>` : ''}<small>${meta(r)}</small></li>`;
const alone = (p, text = '') => html`<li><a class="gh-n" href="#projects/${p.id}">${p.name}</a><span class="gh-t"></span><small>${text || t(p.git?.isRepo ? 'gh_noup' : 'gh_nogit')}${p.git?.lastCommitAt ? ` · ${t('gh_commit', { x: ago(p.git.lastCommitAt) })}` : ''}</small></li>`;
function column(k, name, text, list) { const all = W.all[k] || list.length <= MANY + 2; return html`<section class="gh-c ${k}"><h2>${name} <span class="num">${list.length}</span></h2><p class="muted">${text}</p>${list.length ? html`<ul>${all ? list : list.slice(0, MANY)}</ul>` : html`<p class="gh-0">${t('gh_empty')}</p>`}${all ? '' : html`<button type="button" class="btn sm" data-gall="${k}">${t('and_more', { n: list.length - MANY })}</button>`}</section>`; }
export function ghView() {
  if (!$('#ghPage')) return; const g = S.gh; const ok = Boolean(repos()); const cmd = (c) => html`<li><code>${c}</code><button type="button" class="btn sm" data-copy="${c}">${t('lk_copy1')}</button></li>`;
  // without a sign-in the public ones are still known, from the portfolio
  const l = ok ? g.repos : works().map((w) => ({ fullName: w.fullName, name: w.name, private: false, pushedAt: w.updated, lang: w.stack[0] || '', about: '' })); const count = (f) => l.filter(f).length; const fits = { p: (r) => r.private, o: (r) => !r.private, f: (r) => Boolean(workOf(r)) }[W.kind] || (() => true);
  const chip = (k, text, n) => (n ? html`<button type="button" class="${W.kind === k ? 'on' : ''}" data-gk="${k}" aria-pressed="${W.kind === k}">${text} <span>${n}</span></button>` : '');
  paint($('#ghHead'), html`<div class="grow"><h1>GitHub${ok ? html` <span>@${g.login}</span>` : ''}</h1><p>${t('gh_s')}</p></div>${ok ? html`<span class="faint small">${g.from ? `${t('gh_from', { x: g.from })} · ` : ''}${t('pf_at', { x: ago(new Date(g.at).toISOString()) })}</span><button type="button" class="btn sm" data-gnew>${icon('refresh')} ${t('gh_again')}</button><a class="btn sm" href="https://github.com/${g.login}?tab=repositories" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
    ${g && !ok ? html`<div class="gh-x"><b>${t(g.code === 'offline' ? 'gh_off' : 'gh_sign')}</b><p>${t(g.code === 'offline' ? 'gh_off_s' : 'gh_sign_s')}</p>${g.code === 'offline' ? '' : html`<ol>${g.code === 'no-gh' ? cmd(S.st?.platform === 'win32' ? 'winget install GitHub.cli' : S.st?.platform === 'darwin' ? 'brew install gh' : 'sudo apt install gh') : ''}${cmd('gh auth login')}</ol>`}<button type="button" class="btn sm" data-gnew>${t('gh_done')}</button></div>` : ''}
    ${ok ? html`<nav class="fo-f" aria-label="${t('fo_kinds')}">${chip('', t('fo_every'), l.length)}${chip('p', t('gh_private'), count((r) => r.private))}${chip('o', t('gh_public'), count((r) => !r.private))}<i></i>${chip('f', t('pf_on'), count((r) => workOf(r)))}</nav>` : ''}`);
  const m = l.filter(fits); const pairs = m.map((r) => [r, localOf(r)]); const lone = W.kind ? [] : S.projects.filter((p) => whereOf(p) === 'here'); const others = S.projects.filter((p) => ['other', 'else'].includes(whereOf(p)));
  if (!g && !l.length) return;
  paint($('#ghBoard'), html`<div class="gh-o a" aria-hidden="true">${icon('screen')}${hereName()}</div><div class="gh-o b" aria-hidden="true">${icon('branch')}GitHub</div>${column('here', t('gh_c_here', { x: hereName() }), t('gh_c_here_s'), lone.map((p) => alone(p)))}${column('both', t('gh_c_both'), t('gh_c_both_s'), [...pairs.filter((x) => x[1]).map(([r, p]) => row(r, p)), ...(W.kind ? [] : S.projects.filter((p) => whereOf(p) === 'maybe').map((p) => alone(p, t(ok ? 'gh_gone' : 'gh_maybe'))))])}${column('there', t('gh_c_there'), t('gh_c_there_s'), pairs.filter((x) => !x[1]).map(([r]) => row(r)))}${others.length ? html`<p class="gh-e muted">${t('gh_others', { n: others.length })} ${others.map((p, i) => html`${i ? t('gh_and') : ''}<a href="#projects/${p.id}">${p.name}</a>`)}</p>` : ''}`);
}
