// The Projects page: a list on the left, a place to work on the right. With
// nothing picked, the right side answers "what should I do now": open to-dos
// across all projects and the things that need a hand, with the button next to them.
// All projects side by side are in board.js, what is inside one of them in inside.js.
import { t } from './i18n.js';
import { folioOf, folioStrip } from './folio.js';
import { secret, whereMap } from './github.js';
import { $, S, html, raw, set, ago, pill, toast, api, dialog, svcState, act, showLogExplain, bytes, PROVIDER_LABEL } from './app.js';
import { handOver } from './agents.js';
import { icon } from './icons.js';
import { shortModel } from './story.js';
import { rig } from './scene.js';
import { hills } from './pictures.js';
import { board, fromBoard, vscode } from './board.js';
import { moving } from './move.js';
import { aboutP, aboutText, coverP, folders, glance, insideAsked, insideClick, insideLoad, madeOf, readme } from './inside.js';

const listText = (l) => l.join(document.documentElement.lang === 'en' ? ', ' : '、');
export const STAGES = ['active', 'maintenance', 'paused', 'done', 'archived']; export const ORDER = ['active', 'maintenance', 'none', 'paused', 'done', 'archived'];
export const W = { sel: null, q: '', detail: {}, busy: null, ways: {}, pv: {}, tab: {}, show: {} }; // what this page remembers
export const repoFor = (p) => S.repo?.byProject?.[p.id];
// What the portfolio site says about a project. Only there when a site is set.
const pfOf = (p) => (S.repo?.site && repoFor(p)?.on ? repoFor(p) : null); const hostOf = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/+$/, ''); } catch { return u; } };
export const siteBad = (p) => (days(S.repo?.siteAt) < 3 ? pfOf(p)?.deployments?.find((d) => d.ok === false) : null); // an old look proves nothing
const pfState = (d) => (d.ok === false ? `${t('pf_down')}${d.status ? ` (${d.status})` : ''}` : t(d.ok ? 'pf_up' : 'pf_unknown'));
const siteDot = (d) => html`<span class="li-d ${d.ok ? 'run' : d.ok === false ? 'warn' : ''}"></span>`;
const out = (url, text) => html`<a href="${url}" target="_blank" rel="noopener">${text} ↗</a>`;
export const days = (at) => (at ? (Date.now() - Date.parse(at)) / 86400000 : Infinity);
export function stageOf(p) { const s = S.groups?.[p.path] || repoFor(p)?.status; if (s === 'none') return s; return STAGES.includes(s) ? s : p.git?.remote && days(p.git.lastCommitAt) < 30 ? 'active' : 'none'; }
export const svcOf = (p) => S.cfg.services.filter((s) => s.project && String(s.project).replace(/[\\/]+$/, '').toLowerCase() === p.path.toLowerCase());
export const homeOf = (name) => { const p = S.projects.find((x) => x.name === name); const s = p && svcOf(p)[0]; return s?.name && s.name.toLowerCase() !== name.toLowerCase() ? s.name : ''; };
const todosOf = (p) => S.todos?.[p.id] || []; export const openTodos = (p) => todosOf(p).filter((x) => !x.doneAt);
// runs right now: one of its services, or a preview of it
export const runs = (p) => svcOf(p).some((s) => S.st.statuses?.[s.id]?.up) || Boolean(pvLive(pvOf(p.id)));
export const siteOf = (p) => svcOf(p).find((s) => s.url && S.st.statuses?.[s.id]?.up)?.url || repoFor(p)?.deployments?.find((x) => x.url)?.url;

// A model name, marked when a newer one exists or it is on its way out.
export function modelTag(m) { const v = S.land?.models?.[m]; const k = v && v.state !== 'current' ? (v.state === 'newer' ? 'old' : 'gone') : ''; return html`<span class="mt-m ${k}" title="${m}${k && v.to ? ` → ${v.to}` : ''}">${shortModel(m)}${k ? html` <b aria-label="${t(`mv_${v.state}`, { x: shortModel(v.to || ''), d: v.date || '' })}">↑</b>` : ''}</span>`; }

// Redraw only when something changed, and never under someone who is typing.
const last = new WeakMap();
export function paint(el, content) {
  if (!el) return false; const s = Array.isArray(content) ? content.map((x) => x?.s ?? x).join('') : content.s;
  const a = document.activeElement; if (el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox') return false;
  if (last.get(el) === s && el.childNodes.length) return false; last.set(el, s); set(el, content); return true;
}

export function spark(weeks, cls = '') {
  if (!weeks?.length) return ''; const max = Math.max(4, ...weeks); const n = weeks.length;
  return raw(`<svg class="spark ${cls}" viewBox="0 0 ${n * 5 - 2} 16" preserveAspectRatio="none" role="img" aria-label="${t('weeks_12', { n: weeks.reduce((a, b) => a + b, 0) })}">${weeks.map((v, i) => { const h = v ? Math.max(2, v / max * 16) : 1; return `<rect x="${i * 5}" y="${(16 - h).toFixed(1)}" width="3" height="${h.toFixed(1)}" rx="1" opacity="${v ? 1 : 0.35}"/>`; }).join('')}</svg>`);
}

// ---------- what needs a hand ----------
export function needs() {
  const out = [];
  for (const p of S.projects) {
    const g = p.git || {}; const stage = stageOf(p); const quiet = ['done', 'archived'].includes(stage); const idle = days(g.lastCommitAt);
    if (g.ahead) out.push({ p, rank: 0, ic: 'up', text: t('need_push', { n: g.ahead }), act: 'push', label: t('do_push') });
    const crash = svcOf(p).map((s) => ({ s, n: S.st.uptime?.[s.id]?.crashes24h || 0 })).filter((x) => x.n); for (const { s, n } of crash) out.push({ p, rank: 1, ic: 'pulse', text: t('need_crash', { x: s.name || s.id, n }), log: s.log ? s.id : null, svc: s.id, label: t('see_log') });
    const bad = stage !== 'archived' && siteBad(p); if (bad) out.push({ p, rank: 1, ic: 'globe', text: t('need_site', { x: hostOf(bad.url), s: bad.status ? ` (${bad.status})` : '' }), url: bad.url, label: t('pf_look') });
    if (g.behind && !quiet) out.push({ p, rank: 2, ic: 'down', text: t('need_pull', { n: g.behind }), act: 'pull', label: t('do_pull') });
    const dirty = (g.changed || 0) + (g.untracked || 0); if (dirty && idle > 3) out.push({ p, rank: 3, ic: 'file', text: t('need_commit', { n: dirty, d: Math.floor(idle) }) });
    if (stage === 'active' && idle > 21 && idle < Infinity) out.push({ p, rank: 4, ic: 'clock', text: t('need_stage', { d: Math.floor(idle) }), stage: 'paused', label: t('to_paused') });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
const needRow = (x, name = true) => html`<div class="need">${icon(x.ic)}<div class="grow">${name ? html`<a class="plainlink" href="#projects/${x.p.id}"><b>${x.p.name}</b></a> ` : ''}${x.text}</div>${x.act ? html`<button class="btn sm" data-do="${x.act}" data-p="${x.p.id}" ${W.busy === x.p.id + x.act ? raw('disabled') : ''}>${W.busy === x.p.id + x.act ? t('working') : x.label}</button>` : x.log ? html`<button class="btn sm" data-aisvc="${x.svc}">${icon('spark')} ${t('to_ai_why')}</button><button class="btn sm" data-log="${x.log}">${x.label}</button>` : x.url ? html`<a class="btn sm" href="${x.url}" target="_blank" rel="noopener">${x.label}</a>` : x.stage ? html`<button class="btn sm" data-stage-to="${x.stage}" data-p="${x.p.id}">${x.label}</button>` : ''}</div>`;
const todoRow = (p, x, tag) => html`<div class="todo ${x.doneAt ? 'past' : ''}"><input type="checkbox" class="cb" data-tdone="${x.id}" data-p="${p.id}" ${x.doneAt ? raw('checked') : ''} aria-label="${x.text}"><span class="grow">${x.text}</span>${tag ? html`<a class="tag plainlink" href="#projects/${p.id}">${p.name}</a>` : ''}${x.doneAt ? '' : html`<button class="x ai" data-aitodo="${x.id}" data-p="${p.id}" title="${t('to_ai')}" aria-label="${t('to_ai')}: ${x.text}">${icon('spark')}</button>`}<button class="x" data-tdel="${x.id}" data-p="${p.id}" title="${t('remove')}" aria-label="${t('remove')}: ${x.text}">✕</button></div>`;

// ---------- the list ----------
function listItem(p) {
  const todo = openTodos(p); const g = p.git || {}; const run = runs(p); const sub = todo[0]?.text || (g.ahead ? t('ahead', { n: g.ahead }) : g.changed || g.untracked ? t('changed', { n: (g.changed || 0) + (g.untracked || 0) }) : aboutP(p) || g.lastCommitSubject || '');
  return html`<a class="li pj ${W.sel === p.id ? 'on' : ''}" href="#projects/${p.id}" title="${sub}" ${W.sel === p.id ? raw('aria-current="true"') : ''}>${coverP(p, 'tiny')}<span class="li-n ellipsis">${p.name}${secret(p) ? html`<i class="pf-g" title="${t('gh_private')}">${icon('lock')}</i>` : ''}${siteBad(p) ? html`<i class="pf-g bad" title="${t('pf_down')}">${icon('globe')}</i>` : ''}</span><span class="li-t">${todo.length ? html`<span class="cnt">${todo.length}</span>` : ''}${run || g.ahead || g.behind ? html`<span class="li-d ${run ? 'run' : 'warn'}" title="${run ? t('running_here') : g.ahead ? t('ahead', { n: g.ahead }) : t('need_pull', { n: g.behind })}"></span>` : ''}</span></a>`;
}
function drawList() {
  const q = W.q.trim().toLowerCase(); const l = S.projects.filter((p) => !q || `${p.name} ${aboutP(p)} ${(p.stack || []).join(' ')} ${homeOf(p.name)}`.toLowerCase().includes(q));
  paint($('#pjItems'), html`<a class="li all ${W.sel ? '' : 'on'}" href="#projects">${icon('check')}<span class="li-n">${t('pj_now')}</span><span></span></a><a class="li all" id="pjToAll" href="#board">${icon('grid')}<span class="li-n">${t('pj_all')}</span><span class="li-t">${S.projects.length}</span></a>${ORDER.map((k) => { const m = l.filter((p) => stageOf(p) === k).sort((a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt)); return m.length ? html`<div class="li-z" data-zone="${k}"><h4>${t(`stg_${k}`)}</h4>${m.map(listItem)}</div>` : ''; })}${l.length ? '' : html`<p class="muted">${t('pj_none')}</p>`}`);
}

// ---------- right side: all projects ----------
const range = () => { const l = S.projects.filter((p) => p.weeks?.some(Boolean)).sort((a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt)).slice(0, 8); return l.length > 1 ? html`<section class="d-s"><h3>${t('pi_weeks')}</h3>${hills(l)}</section>` : ''; };
function portfolio(p) {
  if (!S.repo?.site) return ''; const r = pfOf(p); const head = html`<h3>${t('pf_t')}</h3>`; if (!r) return html`<section class="d-s">${head}<p class="muted">${t(!p.git?.remote ? 'pf_no_remote' : secret(p) ? 'pf_private' : 'pf_off')}</p></section>`; const say = r.about || r.summary;
  return html`<section class="d-s">${head}${say && say !== aboutP(p) ? html`<blockquote class="pf-q">${say}</blockquote>` : ''}<p class="pf-f">${out(r.page, t('pf_page'))} <span class="faint">${t('pf_at', { x: ago(S.repo.siteAt) })}</span></p></section>`;
}
function overview() {
  const nd = needs(); const td = S.projects.flatMap((p) => openTodos(p).map((x) => ({ p, x }))).sort((a, b) => ORDER.indexOf(stageOf(a.p)) - ORDER.indexOf(stageOf(b.p)));
  const recent = S.projects.filter((p) => p.git?.lastCommitAt).sort((a, b) => days(a.git.lastCommitAt) - days(b.git.lastCommitAt)).slice(0, 6); const sorted = [...S.projects].sort((a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt));
  return html`<header class="d-h"><div class="grow"><h1>${t('pj_now')}</h1><p>${t('pj_now_s', { n: S.projects.length, m: S.projects.filter((p) => stageOf(p) === 'active').length })}</p></div><a class="btn sm" href="#board">${icon('grid')} ${t('pj_all')}</a><a class="btn sm" href="#settings">${t('manage_sources')}</a></header>${whereMap()}${runningNow()}${folioStrip()}${rig() ? '' : range()}
    <section class="d-s" id="pjTodos"><h3>${t('todos')}${td.length ? html` <span>${td.length}</span>` : ''}</h3>
      ${td.length ? td.slice(0, 12).map(({ p, x }) => todoRow(p, x, true)) : html`<p class="muted">${t('todos_empty')}</p>`}
      <form class="add" data-tadd=""><select name="p" aria-label="${t('project')}">${sorted.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select><input name="text" maxlength="300" placeholder="${t('todo_ph')}" aria-label="${t('todo_ph')}" autocomplete="off"><button class="btn sm primary">${t('add')}</button></form></section>
    <section class="d-s"><h3>${t('needs_hand')}${nd.length ? html` <span>${nd.length}</span>` : ''}</h3>${nd.length ? html`${nd.slice(0, 8).map((x) => needRow(x))}${nd.length > 8 ? html`<p class="faint">${t('and_more', { n: nd.length - 8 })}</p>` : ''}` : html`<p class="muted">${t('needs_none')}</p>`}</section>
    <section class="d-s"><h3>${t('pj_recent')}</h3><div class="cvrs">${recent.map((p) => html`<a href="#projects/${p.id}" title="${p.git.lastCommitSubject}">${coverP(p)}<b class="ellipsis">${p.name}</b><small>${ago(p.git.lastCommitAt)}</small></a>`)}</div></section>`;
}

// ---------- run it here ----------
const pvOf = (id) => W.pv[id] || S.st.previews?.find((x) => x.id === id) || null; const pvLive = (x) => x && ['installing', 'starting', 'up'].includes(x.state);
const localUrl = (x) => `http://localhost:${x.port}${x.path || '/'}`;
function previewCard(p) {
  const x = pvOf(p.id); if (!x || x.state === 'stopped') return ''; const sec = Math.max(0, Math.round((Date.now() - Date.parse(x.at)) / 1000)); const tail = (x.log || []).slice(-12).join('\n');
  if (x.state === 'up') return html`<div class="pv"><div class="pv-h"><span class="li-d run"></span><b>${t('pv_up')}</b><code>${S.here ? `localhost:${x.port}` : x.label}</code><span class="grow"></span><button class="btn sm primary" data-pv="open" data-p="${p.id}">${icon(S.here ? 'globe' : 'phone')} ${t(S.here ? 'pv_open' : 'pv_open_far')}</button><button class="btn sm" data-pv="stop" data-p="${p.id}">${t('stop')}</button></div></div>`;
  if (x.state === 'failed') return html`<div class="pv"><div class="pv-h"><b>${t(x.message === 'timeout' ? 'pv_timeout' : x.message === 'install' ? 'pv_install_bad' : 'pv_failed')}</b><span class="grow"></span><button class="btn sm" data-pv="ask" data-p="${p.id}">${t('pv_again')}</button></div>${tail ? html`<div class="log">${tail}</div>` : ''}</div>`;
  return html`<div class="pv"><div class="pv-h"><span class="spin"></span><b>${t(x.state === 'installing' ? 'pv_installing' : 'pv_starting')}</b><span class="faint num">${t('n_sec', { n: sec })}</span><span class="grow"></span><button class="btn sm" data-pv="stop" data-p="${p.id}">${t('cancel')}</button></div>${tail ? html`<div class="log">${tail}</div>` : ''}</div>`;
}
function previewButton(p, served) {
  const w = W.ways[p.id]; if (!w?.length || pvLive(pvOf(p.id))) return ''; const usable = w.some((x) => !x.missing); if (!usable) return '';
  return html`<button class="btn ${served ? '' : 'primary'}" data-pv="ask" data-p="${p.id}">${icon('play')} ${t('pv_here')}</button>`;
}
async function askWay(p) {
  const w = (W.ways[p.id] || []).filter((x) => !x.missing); if (!w.length) return; let last = null; try { last = localStorage.getItem(`ld-way-${p.id}`); } catch { /* private window */ }
  const first = w.find((x) => x.id === last) || w[0]; const note = (x) => [x.sub && x.kind !== 'static' ? `${x.sub}/` : '', x.built ? t('pv_built') : x.kind === 'static' ? t('pv_static') : t('pv_dev'), x.install ? t('pv_needs_install') : ''].filter(Boolean).join(' · ');
  const choice = dialog(html`<h3>${t('pv_title', { x: p.name })}</h3><p class="muted">${t('pv_hint')}</p><div id="pvWays">${w.map((x) => html`<label class="way"><input type="radio" name="way" value="${x.id}" ${x === first ? raw('checked') : ''}><span class="grow"><code>${x.label}</code> <span class="faint">${note(x)}</span></span></label>`)}</div>`, [{ label: t('cancel'), value: false }, { label: t('pv_go'), value: true, cls: 'primary' }]);
  let id = first.id; $('#pvWays').onchange = (e) => { id = e.target.value; };
  // a tab may only be opened during the click itself: open it now, send it to the page when that is ready
  const go = [...document.querySelectorAll('#dlg [data-i]')].at(-1); go.addEventListener('click', () => { W.tab[p.id] = window.open('', '_blank'); try { W.tab[p.id].document.body.textContent = t('pv_starting'); } catch { /* blocked: the button stays */ } }, { capture: true });
  if (!await choice) return; const x = w.find((y) => y.id === id); try { localStorage.setItem(`ld-way-${p.id}`, id); } catch { /* private window */ }
  const r = await api('/api/projects/preview', { method: 'POST', body: { id: p.id, way: id, install: Boolean(x.install) } }); if (!r.ok) { W.tab[p.id]?.close(); return toast(`✕ ${r.data.message || r.data.error}`, 6000); } watch(p.id);
}
async function watch(id) {
  clearTimeout(W.t); const r = await api(`/api/projects/ways?id=${encodeURIComponent(id)}`); if (!r.ok) return; W.ways[id] = r.data.ways; const was = W.pv[id]?.state; W.pv[id] = r.data.preview; projects(); const x = r.data.preview; if (!x) return;
  if (x.state === 'up' && W.tab[id]) { const tab = W.tab[id]; W.tab[id] = null; openPreview(id, tab); } else if (x.state === 'failed' && W.tab[id]) { W.tab[id].close(); W.tab[id] = null; }
  if (['installing', 'starting'].includes(x.state) || (x.state === 'up' && was !== 'up')) W.t = setTimeout(() => watch(id), 1000);
}
// On this computer that is localhost; elsewhere a door that only this preview has.
async function openPreview(id, tab = window.open('', '_blank')) {
  const x = pvOf(id); if (S.here) { if (tab) tab.location.replace(localUrl(x)); else location.assign(localUrl(x)); return; }
  const r = await api('/api/projects/preview', { method: 'POST', body: { id, op: 'share' } }); if (!r.ok) { tab?.close(); return toast(`✕ ${t(r.data.code === 'no-tailscale' ? 'pv_no_tail' : 'pv_share_bad')} ${r.data.message || ''}`, 7000); } if (tab) tab.location.replace(r.data.url); else location.assign(r.data.url);
}
async function stopPreview(id) { await api('/api/projects/preview', { method: 'POST', body: { id, op: 'stop' } }); W.tab[id]?.close(); W.tab[id] = null; delete W.pv[id]; if (S.st.previews) S.st.previews = S.st.previews.filter((x) => x.id !== id); watch(id); projects(); }
const runningNow = () => { const l = S.projects.filter((p) => pvLive(pvOf(p.id))); return l.length ? html`<section class="d-s"><h3>${t('pv_now')}</h3>${l.map((p) => { const x = pvOf(p.id); return html`<div class="need">${icon('play')}<div class="grow"><a class="plainlink" href="#projects/${p.id}"><b>${p.name}</b></a> <span class="muted">${x.state === 'up' ? `localhost:${x.port}` : t('pv_starting')}</span></div>${x.state === 'up' ? html`<button class="btn sm" data-pv="open" data-p="${p.id}">${t('open')}</button>` : ''}<button class="btn sm" data-pv="stop" data-p="${p.id}">${t('stop')}</button></div>`; })}</section>` : ''; };

// ---------- right side: one project ----------
const FILE_KIND = { new: '+', changed: '±', deleted: '−', moved: '→', conflict: '!' };
function one(p) {
  const d = W.detail[p.id]; const g = p.git || {}; const sv = svcOf(p); const td = openTodos(p); const past = todosOf(p).filter((x) => x.doneAt); const full = (g.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1]; const site = siteOf(p);
  const ai = S.aiProjects?.find((x) => x.id === p.id)?.providers || []; const mine = (S.models?.groups || []).filter((m) => m.uses?.some((u) => u.project === p.name)); const s = p.size; const cats = s ? Object.entries(s.totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]) : []; const top = cats.slice(0, 3); const gh = d?.github; const nd = needs().filter((x) => x.p.id === p.id && x.act);
  const files = d?.files || []; const w = folioOf(p); const live = pfOf(p)?.deployments?.[0]; const dk = (ic, text, attr, href) => (href ? html`<a class="dk" href="${href}" ${raw(attr)}><i>${icon(ic)}</i>${text}</a>` : html`<button type="button" class="dk" ${raw(attr)}><i>${icon(ic)}</i>${text}</button>`); const id = `data-p="${p.id}"`; const blank = 'target="_blank" rel="noopener"';
  const about = readme(p); const tabs = [['files', 'folder', t('in_folders')], ...(about ? [['read', 'file', t('in_readme')]] : []), ...(g.isRepo ? [['past', 'clock', t('in_past')]] : []), ['made', 'chip', t('in_made_t')]]; const cur = tabs.some(([k]) => k === W.show[p.id]) ? W.show[p.id] : 'files';
  const TAB = {
    files: () => folders(p, files), read: () => about,
    past: () => html`<section class="d-s">${p.weeks?.some(Boolean) ? html`<div class="ph-w">${spark(p.weeks, 'wide')}<div class="ends"><span>${t('weeks_ago', { n: p.weeks.length })}</span><span>${t('this_week')}</span></div></div>` : ''}${!d ? html`<div class="load" style="min-height:8rem"></div>` : html`<ol class="tl">${d.commits.map((c) => html`<li class="${c.waiting ? 'wait' : ''}"><span class="grow">${c.subject}${c.waiting ? html` <em>${t('not_pushed')}</em>` : ''}</span><time>${ago(c.at)}</time></li>`)}</ol>`}</section>`,
    made: () => html`<div class="ph-m">${madeOf(p)}
      ${ai.length || mine.length ? html`<section class="d-s"><h3>AI</h3>${ai.map((x) => html`<div class="aiu"><b>${x.id === 'local' ? t('local_models') : PROVIDER_LABEL[x.id] || x.id}</b> ${(x.models || []).slice(0, 4).map((m) => modelTag(m))}${x.where?.[0] ? html`<div class="faint ellipsis">${x.where[0].file}</div>` : ''}</div>`)}${mine.slice(0, 6).map((m) => html`<a class="ml plainlink" href="#models/${encodeURIComponent(m.name)}"><span class="ellipsis">${m.name}</span><span class="faint">${m.role ? t(`role_${m.role}`) : ''}</span></a>`)}</section>` : ''}
      ${s ? html`<section class="d-s"><h3>${t('size')} <span>${bytes(s.total)}</span></h3><div class="mono">${top.map(([, v], i) => html`<i class="t${i}" style="flex:${v}"></i>`)}<i class="tr" style="flex:${Math.max(0, s.total - top.reduce((a, [, v]) => a + v, 0))}"></i></div><p class="muted">${listText(top.map(([k, v]) => `${t(`cat_${k}`)} ${bytes(v)}`))}</p></section>` : ''}
      ${portfolio(p)}<section class="d-s"><h3>${t('in_where')}</h3><p class="faint path">${p.path}</p><button type="button" class="linkbtn faint" data-phide="${p.id}">${t('hide_this')}</button></section></div>`,
  };
  return html`<a class="backlink ${W.from ? 'on' : ''}" href="${W.from ? '#board' : '#projects'}">${icon('back')} ${t(W.from ? 'pj_all' : 'pj_now')}</a>
    <header class="ph"><div class="ph-c">${w ? html`<a href="#folio/${encodeURIComponent(w.id)}" aria-label="${t('pf_t')}: ${w.name}">${coverP(p, 'big')}</a>` : coverP(p, 'big')}${live ? html`<p class="ph-s" title="${pfState(live)}">${siteDot(live)}${out(live.url, hostOf(live.url))}${live.ok === false ? html` <b>${pfState(live)}</b>` : ''}</p>` : ''}</div>
      <div class="ph-t"><div class="ph-n"><h1>${p.name}</h1><select class="stage" data-stage="${p.id}" aria-label="${t('move_to')}">${ORDER.filter((k) => k !== 'none' || stageOf(p) === 'none').map((k) => html`<option value="${k}" ${k === stageOf(p) ? raw('selected') : ''}>${t(`stg_${k}`)}</option>`)}</select></div><p class="ph-d">${aboutText(p)} <button type="button" class="in-e" data-about="${p.id}" title="${t('in_say')}" aria-label="${t('in_say')}">${icon('edit')}</button></p>
        <div class="d-a">${previewButton(p, Boolean(site))}${dk('spark', t('to_ai'), `data-ai="${p.id}"`)}${S.here ? html`${dk('code', 'VS Code', '', vscode(p))}${dk('folder', t('open_folder'), `data-open="folder" ${id}`)}${dk('terminal', t('open_terminal'), `data-open="terminal" ${id}`)}` : ''}${site ? dk('globe', t('open_site'), blank, site) : ''}${full ? dk(secret(p) ? 'lock' : 'branch', 'GitHub', blank, `https://github.com/${full}`) : ''}</div>${glance(p)}</div></header>${previewCard(p)}
    <div class="d-c in"><section class="d-s" id="pjTodo"><h3>${t('todos')}</h3>${td.map((x) => todoRow(p, x))}
        <form class="add" data-tadd="${p.id}"><input name="text" maxlength="300" placeholder="${t('todo_ph')}" aria-label="${t('todo_ph')}" autocomplete="off"><button class="btn sm primary">${t('add')}</button></form>${past.length ? html`<div class="mt-xs">${past.slice(-5).map((x) => todoRow(p, x))}</div>` : ''}</section>
    <div><nav class="ph-tabs" aria-label="${p.name}">${tabs.map(([k, ic, text]) => html`<button type="button" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}" data-show="${k}" data-p="${p.id}">${icon(ic)}${text}</button>`)}</nav>${TAB[cur]()}</div>
    <aside>
      ${g.isRepo ? html`<section class="d-s"><h3>${t('sync')}</h3>${nd.length ? nd.map((x) => needRow(x, false)) : ''}${files.length ? html`<p>${t('unfinished', { n: files.length + (d.more || 0) })}</p><ul class="files">${files.slice(0, 7).map((f) => html`<li class="${f.kind}"><i>${FILE_KIND[f.kind]}</i><span class="ellipsis" title="${f.path}">${f.path}</span></li>`)}</ul>${files.length > 7 ? html`<p class="faint">${t('and_more', { n: files.length - 7 + (d.more || 0) })}</p>` : ''}` : !nd.length ? html`<p class="okline">${icon('check')} ${g.remote ? t('all_synced') : t('only_here')}</p>` : ''}
        ${gh ? html`<p class="ghl">${gh.checks ? html`<span class="${['failure', 'error'].includes(gh.checks) ? 'bad' : 'fine'}">${t(`checks_${['failure', 'error'].includes(gh.checks) ? 'bad' : gh.checks === 'success' ? 'ok' : 'run'}`)}</span>` : ''}<a href="https://github.com/${full}/issues" target="_blank" rel="noopener">${t('n_issues', { n: gh.issues })}</a><a href="https://github.com/${full}/pulls" target="_blank" rel="noopener">${t('n_prs', { n: gh.prs })}</a></p>` : ''}</section>` : ''}
      ${sv.length ? html`<section class="d-s"><h3>${t('services')}</h3>${sv.map((x) => { const k = svcState(x); const up = S.st.statuses?.[x.id]?.up; return html`<div class="svl"><span class="li-d ${up ? 'run' : ''}"></span><div class="grow"><b>${x.name || x.id}</b><div class="faint">${k.label}${x.ports?.length ? ` · ${x.ports.join(', ')}` : ''}</div></div>${x.self ? '' : html`<button class="btn sm" data-act="${up ? 'restart' : 'start'}" data-id="${x.id}">${t(up ? 'restart' : 'start')}</button>`}</div>`; })}</section>` : ''}</aside></div>`;
}

// ---------- draw and bind ----------
export const projectsSkeleton = () => html`<div class="split" id="pjSplit"><aside class="glass side"><label class="find">${icon('search')}<input id="pjFind" type="search" placeholder="${t('pj_find')}" aria-label="${t('pj_find')}" autocomplete="off"></label><nav id="pjItems" class="load" aria-label="${t('projects')}"></nav></aside><section class="glass detail load" id="pjMain"></section></div>`;
const hands = (el) => { el.onclick = click; el.onsubmit = submit; el.onchange = change; };
export function projectsBind() {
  const f = $('#pjFind'); f.value = W.q; f.oninput = () => { W.q = f.value; last.delete($('#pjItems')); drawList(); };
  f.onkeydown = (e) => { if (e.key === 'Enter') { const a = $('#pjItems h4 + .li'); if (a) location.hash = a.getAttribute('href'); } }; hands($('#pjSplit')); W.from = fromBoard(); more(); projectsPick();
}
export function more() {
  api('/api/projects/todos').then((r) => { if (r.ok) { S.todos = r.data.todos; S.here = r.data.local; projects(); } });
  if (!S.land) api('/api/ai/landscape').then((r) => { if (r.ok) { S.land = r.data; projects(); } });
  if (!S.models) api('/api/models').then((r) => { if (r.ok) { S.models = r.data; projects(); } });
}
export function projectsPick() {
  const id = decodeURIComponent((location.hash.split('/')[1] || '')); const p = S.projects.find((x) => x.id === id); W.sel = id && (p || !S.projects.length) ? id : null; if (!W.sel) W.from = false;
  $('#pjSplit')?.classList.toggle('open', Boolean(W.sel)); last.delete($('#pjMain')); if (W.sel) load(W.sel); projects(); if (W.sel && (W.from || innerWidth < 760)) scrollTo(0, 0);
}
async function load(id) { watch(id); const p = find(id); if (p) insideLoad(p); const r = await api(`/api/projects/detail?id=${encodeURIComponent(id)}`); if (r.ok) { W.detail[id] = r.data; if (W.sel === id) projects(); } }
export function projects() {
  if (!S.st || moving()) return; // drawn as soon as the first state is here
  if ($('#pjBoard')) return board(); if (!$('#pjMain') || !S.projects.length) return; drawList();
  const p = W.sel && S.projects.find((x) => x.id === W.sel); if (p && !insideAsked(p)) insideLoad(p); paint($('#pjMain'), p ? one(p) : overview());
}
const find = (id) => S.projects.find((x) => x.id === id);
async function change(e) {
  const c = e.target;
  if (c.dataset.tdone) return tick(c.dataset.p, { op: 'done', item: c.dataset.tdone });
  if (c.dataset.stage) { const p = find(c.dataset.stage); c.blur(); return stage(p, c.value); }
}
export async function tick(pid, { op, item, text }) {
  const r = await api('/api/projects/todo', { method: 'POST', body: { id: pid, op, item, text } }); if (!r.ok) { toast(`✕ ${r.data.message || r.data.error}`, 5000); return false; }
  S.todos = { ...S.todos, [pid]: r.data.todos }; projects(); return true;
}
// k: a group, or '' for "as before anyone chose one", which is what undoing the first move means
export async function stage(p, k, undone = false) {
  const was = S.groups?.[p.path] || ''; const r = await api('/api/projects/group', { method: 'POST', body: { path: p.path, group: k } }); if (!r.ok) { projects(); return toast(`✕ ${r.data.error}`, 5000); }
  S.groups = r.data.groups; projects(); toast(t('moved_to', { x: p.name, y: t(`stg_${stageOf(p)}`) }), undone ? 3500 : 8000, undone ? null : { label: t('taken_undo'), run: () => stage(p, was, true) });
}
async function submit(e) {
  const f = e.target; if (!('tadd' in f.dataset)) return; e.preventDefault(); const inp = f.elements.text; if (!inp.value.trim()) return inp.focus();
  const pid = f.dataset.tadd || f.elements.p.value; const text = inp.value; inp.value = ''; inp.blur(); if (await tick(pid, { op: 'add', text })) $(`[data-tadd="${f.dataset.tadd}"] [name=text]`)?.focus(); // ready for the next one
}
export { click as projectsClick };
async function click(e) {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset; const p = d.p && find(d.p);
  if (d.show) { W.show[d.p] = d.show; projects(); return $(`.ph-tabs [data-show="${d.show}"]`)?.focus({ preventScroll: true }); } if (insideClick(d)) return; if (d.tdel) return tick(d.p, { op: 'remove', item: d.tdel });
  if (d.ai) return handOver({ kind: 'ask', project: d.ai }); if (d.aitodo) return handOver({ kind: 'todo', project: d.p, item: d.aitodo }); if (d.aisvc) return handOver({ kind: 'service', service: d.aisvc });
  if (d.act) return act(d.id, d.act);
  if (d.log) return showLogExplain(d.log);
  if (d.stageTo) return stage(p, d.stageTo);
  if (d.pv === 'ask') return askWay(p); if (d.pv === 'open') return openPreview(p.id); if (d.pv === 'stop') return stopPreview(p.id);
  if (d.open) { const r = await api('/api/projects/do', { method: 'POST', body: { id: p.id, what: d.open } }); if (!r.ok) toast(`✕ ${r.data.error}`, 5000); return; }
  if (d.do) return sync(p, d.do);
  if (d.phide) {
    const x = find(d.phide); if (!await dialog(html`<h3>${t('confirm_hide', { x: x.name })}</h3><p class="muted">${t('hide_hint')}</p>`, [{ label: t('cancel'), value: false }, { label: t('hide'), value: true }])) return;
    const r = await api('/api/projects/hide', { method: 'POST', body: { path: x.path } }); if (!r.ok) return toast(`✕ ${r.data.error}`, 5000); S.projects = S.projects.filter((y) => y.id !== x.id); toast(t('saved')); location.hash = '#projects';
  }
}
// Pushing makes work public to whoever can see the repository: show what goes out first.
export async function sync(p, what) {
  if (what === 'push') {
    if (!W.detail[p.id]) await load(p.id); const l = (W.detail[p.id]?.commits || []).filter((c) => c.waiting);
    if (!await dialog(html`<h3>${t('push_title', { x: p.name })}</h3><p class="muted">${t('push_hint')}</p><ol class="tl">${l.map((c) => html`<li class="wait"><span class="grow">${c.subject}</span><time>${ago(c.at)}</time></li>`)}</ol>`, [{ label: t('cancel'), value: false }, { label: t('do_push'), value: true, cls: 'primary' }])) return;
  }
  W.busy = p.id + what; projects(); const r = await api('/api/projects/do', { method: 'POST', body: { id: p.id, what } }); W.busy = null;
  toast(r.ok ? `✓ ${t(what === 'push' ? 'pushed' : 'pulled', { x: p.name })}` : `✕ ${r.data.message || r.data.error}`, 7000);
  const l = await api('/api/projects'); if (l.ok) S.projects = l.data; delete W.detail[p.id]; if (W.sel === p.id) load(p.id); projects();
}

// ---------- overview card: what to do next ----------
export function nextBox() {
  const el = $('#nextBox'); if (!el) return; if (!S.projects.length) return;
  const td = S.projects.flatMap((p) => openTodos(p).slice(0, 2).map((x) => ({ p, x }))).sort((a, b) => ORDER.indexOf(stageOf(a.p)) - ORDER.indexOf(stageOf(b.p))).slice(0, 5); const nd = needs().slice(0, td.length ? 3 : 5);
  if (!paint(el, html`${td.map(({ p, x }) => todoRow(p, x, true))}${nd.map((x) => needRow(x))}${td.length || nd.length ? '' : html`<p class="okline">${icon('check')} ${t('needs_none')}</p>`}${td.length ? '' : html`<p class="faint">${t('next_hint')}</p>`}`)) return;
  el.onclick = click; el.onchange = (e) => change(e).then(() => nextBox());
}
