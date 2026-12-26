// Projects that sit on more than one computer. On top all of them on one map:
// a line for each project, a stop on it for every computer. Below it the one
// that is picked: where each copy stands on the line of commits, what is
// unfinished where, and the buttons that bring them together.
import { $, S, html, raw, ago, pill, toast } from './app.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { paint } from './projects.js';
import { kindOf, sameProjects } from './compare.js';
import { stops } from './draw.js';
import { at, link, load, post, pullBtn, rowsNow, tag } from './all.js';
import { carryCell, handBtn, writeFor } from './across.js';

const W = { det: new Map(), on: '' }; const sep = () => (getLang() === 'en' ? ', ' : '、'); const names = (l) => [...new Set(l.map((x) => x.c))].join(sep());
export const PC_ICON = { laptop: 'laptop', nas: 'server', tower: 'tower' };
const picked = () => decodeURIComponent(location.hash.split('/').slice(2).join('/')); const TONE = { both: 'critical', dirty: 'warning', twin: 'good', push: 'warning', pull: 'warning', differ: 'idle', same: 'good' };

export const sharedSkeleton = () => html`<section class="glass card calm load" id="shMap"></section><section class="glass detail calm load" id="shOne"></section>`;
export const sharedStay = () => Boolean($('#shOne') && location.hash.startsWith('#all/projects'));
export function sharedView(rows = rowsNow()) {
  if (!$('#shMap') || !rows.length) return; const l = sameProjects(rows); const p = l.find((x) => x.key === picked()) || l[0]; const n = l.filter((x) => !['same', 'twin'].includes(x.state)).length;
  if (!l.length) { $('#shOne').hidden = true; return void paint($('#shMap'), html`<div class="sh-0">${icon('link')}<div><b>${t('sh_none')}</b><p>${t('sh_none_s')}</p></div></div>`); }
  $('#shOne').hidden = false; paint($('#shMap'), html`<header class="sh-h"><h1>${n ? t('sh_t', { n }) : t('sh_ok')}</h1><p>${t('sh_s', { n: l.length, m: new Set(l.flatMap((x) => x.on.map((o) => o.c))).size })}</p></header>${map(l, rows, p)}`); paint($('#shOne'), one(p, rows)); fetchAll(p);
}

// ---------- the map ----------
const mark = (o) => [o.behind && html`<em>↓${o.behind}</em>`, o.ahead && html`<em>↑${o.ahead}</em>`, o.dirty && html`<em>${icon('edit')}${o.dirty}</em>`].filter(Boolean);
const said = (o) => [o.dirty && t('al_dirty', { n: o.dirty }), o.behind && t('al_behind', { n: o.behind }), o.ahead && t('al_ahead', { n: o.ahead })].filter(Boolean).join(sep()) || t('sh_clean');
export function map(l, rows, on = null, max = 99) {
  const cols = rows.filter((r) => l.some((p) => p.on.some((o) => o.c === r.name))); const hub = l.every((p) => /^github\.com\//.test(p.key)) ? 'GitHub' : t('sh_hub');
  const stop = (p, r, i) => { const xs = p.on.filter((o) => o.c === r.name); const more = cols.slice(i + 1).some((c) => p.on.some((o) => o.c === c.name)); if (!xs.length) return html`<span class="mp-c ${more ? 'thru' : 'end'}"></span>`; const m = xs.flatMap(mark); const o = xs[0]; return html`<span class="mp-c ${more ? '' : 'last'} ${o.ok ? '' : 'off'}" title="${r.name}: ${said(o)}"><i class="mp-s ${m.length ? (xs.some((x) => x.dirty) ? 'edit' : 'move') : 'ok'}">${m.length ? m : icon('check')}</i></span>`; };
  return html`<div class="mp" style="--n:${cols.length}"><div class="mp-r mp-h"><span></span><span class="mp-c">${icon('branch')}<b>${hub}</b></span>${cols.map((r) => html`<span class="mp-c ${r.ok ? '' : 'off'}">${icon(PC_ICON[kindOf(r)])}<b class="ellipsis">${r.name}</b></span>`)}</div>
    ${l.slice(0, max).map((p) => html`<a class="mp-r ${p.state} ${on && p.key === on.key ? 'on' : ''}" href="#all/projects/${encodeURIComponent(p.key)}" ${on && p.key === on.key ? raw('aria-current="true"') : ''}><span class="mp-n"><b class="ellipsis">${p.name}</b><small>${t(`al_st_${p.state}`)}</small></span><span class="mp-c hub"><i class="mp-g"></i></span>${cols.map((r, i) => stop(p, r, i))}</a>`)}</div>`;
}

// ---------- one project ----------
function advice(p) {
  const of = (f) => names(p.on.filter(f)); const old = p.on.filter((o) => o.behind);
  return { both: t('sh_a_both', { x: of((o) => o.dirty) }), twin: t('sh_a_twin', { x: of((o) => o.dirty) }), dirty: t('sh_a_dirty', { x: of((o) => o.dirty) }), push: t('sh_a_push', { x: of((o) => o.ahead) }), pull: t('sh_a_pull', { x: names(old) }), differ: t('sh_a_differ'), same: t('sh_a_same') }[p.state];
}
function line(p) {
  const { stops: l, gaps } = stops(p.on); const dots = (n) => (n <= 8 ? Array.from({ length: n - 1 }, () => html`<i></i>`) : [1, 2, 3].map(() => html`<i></i>`));
  return html`<div class="gl" role="img" aria-label="${p.on.map((o) => `${o.c}: ${said(o)}`).join('; ')}">${l.map((s, i) => html`<div class="gl-s ${s.hub ? 'hub' : s.at < 0 ? 'old' : 'new'}"><div class="gl-n"><i>${s.hub ? icon('branch') : s.at < 0 ? '↓' : '↑'}</i></div><b>${s.hub ? 'GitHub' : t(s.at < 0 ? 'sh_old' : 'sh_new', { n: Math.abs(s.at) })}</b><div class="gl-c">${s.on.map((o) => html`<span class="${o.dirty ? 'edit' : ''} ${o.ok ? '' : 'off'}">${icon(PC_ICON[kindOf(rowsNow().find((r) => r.name === o.c) || {})])}${o.c}${o.dirty ? html`<em>${icon('edit')}${o.dirty}</em>` : ''}</span>`)}</div></div>${i < gaps.length ? html`<div class="gl-g ${s.at < 0 ? 'old' : 'new'}">${dots(gaps[i])}</div>` : ''}`)}</div>`;
}
const FILE = { new: '+', changed: '±', deleted: '−', moved: '→', conflict: '!' };
function copy(p, o) {
  const d = W.det.get(`${o.c}|${o.id}`)?.d; const r = rowsNow().find((x) => x.name === o.c); const pr = r?.projects?.find((x) => x.id === o.id) || {}; const wait = (d?.commits || []).filter((c) => c.waiting);
  return html`<article class="cy ${o.dirty ? 'edit' : ''} ${o.ok ? '' : 'off'}"><header>${icon(PC_ICON[kindOf(r || {})])}<b class="grow ellipsis">${o.c}</b><a class="btn sm" href="${link(o, `projects/${o.id}`)}">${t('open')}</a></header>
    ${o.ok ? '' : html`<p class="small muted">${t('al_off', { x: o.c })}${r?.at ? html` · ${t('al_old', { x: ago(r.at) })}` : ''}</p>`}
    <p class="cy-l"><b>${pr.lastCommitSubject || d?.commits?.[0]?.subject || '–'}</b><span>${o.branch ? html`${icon('branch')}${o.branch} · ` : ''}${o.at ? ago(o.at) : ''}</span></p>
    ${o.dirty ? html`<div class="cy-f"><h4>${t('al_dirty', { n: o.dirty })}</h4>${d?.files?.length ? html`<ul class="files">${d.files.slice(0, 6).map((f) => html`<li class="${f.kind}"><i>${FILE[f.kind] || '±'}</i><span class="ellipsis" title="${f.path}">${f.path}</span></li>`)}</ul>` : ''}${o.dirty > 6 ? html`<p class="faint">${t('and_more', { n: o.dirty - 6 })}</p>` : ''}</div>` : ''}
    ${wait.length ? html`<div class="cy-f"><h4>${t('al_ahead', { n: o.ahead })}</h4><ul class="files">${wait.slice(0, 5).map((c) => html`<li class="new"><i>↑</i><span class="ellipsis" title="${c.subject}">${c.subject}</span></li>`)}</ul></div>` : ''}
    ${o.dirty || wait.length || o.behind || o.ahead ? '' : html`<p class="okline">${icon('check')} ${t('sh_clean')}</p>`}
    <footer class="row">${pullBtn(o)}${carryCell({ ...o, all: p })}</footer></article>`;
}
function one(p, rows) {
  const here = p.on.find((o) => o.here); const gh = here && W.det.get(`${here.c}|${here.id}`)?.d?.github; const full = /^github\.com\//.test(p.key) ? p.key.slice(11) : '';
  const of = (f) => p.on.flatMap((o) => { const r = rows.find((x) => x.name === o.c); return r?.ok ? f(r, o) : []; }); const mine = (o) => (s) => s.project === o.id || s.project === o.name; const todos = of((r, o) => (r.todos || []).filter((x) => x.pid === o.id).map((x) => ({ o, x }))); const talks = of((r, o) => (r.ai || []).filter(mine(o)).map((s) => ({ c: r.name, here: r.here, s }))); const live = p.on.filter((o) => o.ok); if (!live.some((o) => o.c === W.on)) W.on = (here || live[0])?.c || '';
  return html`<header class="d-h"><div class="grow"><h1>${p.name}</h1><p>${advice(p)}</p></div>${pill(TONE[p.state], t(`al_st_${p.state}`))}</header>${line(p)}
    <div class="cy-g">${p.on.map((o) => copy(p, o))}</div>
    <div class="d-c sh-c"><section class="d-s"><h3>${t('todos')}${todos.length ? html` <span>${todos.length}</span>` : ''}</h3>${todos.map(({ o, x }) => html`<div class="todo"><input type="checkbox" class="cb" data-tick="${x.id}" data-pid="${o.id}" data-c="${o.c}" aria-label="${x.text}"><span class="grow">${x.text}</span>${tag(o)}</div>`)}
        ${live.length ? html`<form class="add" id="shAdd">${live.length > 1 ? html`<select name="on" aria-label="${t('sh_todo_on')}">${live.map((o) => html`<option ${o.c === W.on ? raw('selected') : ''}>${o.c}</option>`)}</select>` : ''}<input name="text" maxlength="300" placeholder="${t('todo_ph')}" aria-label="${t('todo_ph')}" autocomplete="off"><button class="btn sm primary">${t('add')}</button></form>` : ''}</section>
      <section class="d-s"><h3>${t('al_talk')}</h3>${talks.length ? talks.map((x) => html`<div class="need"><i class="hm-d ${x.s.state === 'waiting' ? 'warning' : x.s.state === 'busy' ? 'good' : ''}"></i><a class="grow plainlink" href="${link(x, 'ai')}"><b>${x.s.title || x.s.folder}</b></a>${tag(x)}${handBtn(x)}</div>`) : html`<p class="muted">${t('sh_no_talk')}</p>`}<div class="row mt"><button type="button" class="btn sm" data-shai="${p.key}">${icon('spark')} ${t('sh_ai')}</button>${full ? html`<a class="btn sm" href="https://github.com/${full}" target="_blank" rel="noopener">${icon('branch')} GitHub${gh ? ` · ${t('n_issues', { n: gh.issues })} · ${t('n_prs', { n: gh.prs })}` : ''}</a>` : ''}</div></section></div>`;
}
// what only the computer itself knows: which files, which commits
async function fetchAll(p) {
  await Promise.all(p.on.map(async (o) => { const id = `${o.c}|${o.id}`; const was = W.det.get(id); const mark = `${o.head}${o.dirty}${o.ahead}`; if (!o.ok || (was && was.mark === mark && Date.now() - was.at < 60000)) return; W.det.set(id, { ...was, mark, at: Date.now() }); const d = await fetch(`${S.demo ? '' : at({ here: o.here, name: o.c })}/api/projects/detail?id=${encodeURIComponent(o.id)}`, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null); if (d) { W.det.set(id, { mark, at: Date.now(), d }); sharedView(); } }));
}

// ---------- clicks ----------
export function sharedBind() {
  const el = $('#shOne'); if (!el) return; el.onchange = (e) => { if (e.target.name === 'on') { W.on = e.target.value; e.target.blur(); } };
  el.onsubmit = async (e) => { e.preventDefault(); const f = e.target.elements; const text = f.text.value.trim(); if (!text) return f.text.focus(); const p = sameProjects(rowsNow()).find((x) => x.key === picked()) || sameProjects(rowsNow())[0]; const o = p.on.find((x) => x.c === W.on && x.ok); if (!o) return; const r = await post(at(o), '/api/projects/todo', { id: o.id, op: 'add', text }); if (!r.ok) return toast(`✕ ${r.data.message || r.data.error}`, 6000); f.text.value = ''; f.text.blur(); load(true, true); };
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-shai]'); if (b) { writeFor(b.dataset.shai); location.hash = '#all/work'; } });
}
