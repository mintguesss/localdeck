// The Projects page: a list on the left, a place to work on the right. With
// nothing picked, the right side answers "what should I do now": open to-dos
// across all projects and the things that need a hand, with the button next to them.
import { t } from './i18n.js';
import { $, S, html, raw, set, ago, pill, toast, api, dialog, svcState, act, showLogExplain, bytes, PROVIDER_LABEL } from './app.js';
import { icon } from './icons.js';

const listText = (l) => l.join(document.documentElement.lang === 'en' ? ', ' : '、');
export const STAGES = ['active', 'maintenance', 'paused', 'done', 'archived']; const ORDER = ['active', 'maintenance', 'none', 'paused', 'done', 'archived'];
const W = { sel: null, q: '', detail: {}, busy: null }; // what this page remembers
const repoFor = (p) => S.repo?.byProject?.[p.id];
const days = (at) => (at ? (Date.now() - Date.parse(at)) / 86400000 : Infinity);
export function stageOf(p) { const s = S.groups?.[p.path] || repoFor(p)?.status; return STAGES.includes(s) ? s : p.git?.remote && days(p.git.lastCommitAt) < 30 ? 'active' : 'none'; }
export const svcOf = (p) => S.cfg.services.filter((s) => s.project && String(s.project).replace(/[\\/]+$/, '').toLowerCase() === p.path.toLowerCase());
export const homeOf = (name) => { const p = S.projects.find((x) => x.name === name); const s = p && svcOf(p)[0]; return s?.name && s.name.toLowerCase() !== name.toLowerCase() ? s.name : ''; };
const todosOf = (p) => S.todos?.[p.id] || []; const openTodos = (p) => todosOf(p).filter((x) => !x.doneAt);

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
    const crash = svcOf(p).map((s) => ({ s, n: S.st.uptime?.[s.id]?.crashes24h || 0 })).filter((x) => x.n); for (const { s, n } of crash) out.push({ p, rank: 1, ic: 'pulse', text: t('need_crash', { x: s.name || s.id, n }), log: s.log ? s.id : null, label: t('see_log') });
    if (g.behind && !quiet) out.push({ p, rank: 2, ic: 'down', text: t('need_pull', { n: g.behind }), act: 'pull', label: t('do_pull') });
    const dirty = (g.changed || 0) + (g.untracked || 0); if (dirty && idle > 3) out.push({ p, rank: 3, ic: 'file', text: t('need_commit', { n: dirty, d: Math.floor(idle) }) });
    if (stage === 'active' && idle > 21 && idle < Infinity) out.push({ p, rank: 4, ic: 'clock', text: t('need_stage', { d: Math.floor(idle) }), stage: 'paused', label: t('to_paused') });
  }
  return out.sort((a, b) => a.rank - b.rank);
}
const needRow = (x, name = true) => html`<div class="need">${icon(x.ic)}<div class="grow">${name ? html`<a class="plainlink" href="#projects/${x.p.id}"><b>${x.p.name}</b></a> ` : ''}${x.text}</div>${x.act ? html`<button class="btn sm" data-do="${x.act}" data-p="${x.p.id}" ${W.busy === x.p.id + x.act ? raw('disabled') : ''}>${W.busy === x.p.id + x.act ? t('working') : x.label}</button>` : x.log ? html`<button class="btn sm" data-log="${x.log}">${x.label}</button>` : x.stage ? html`<button class="btn sm" data-stage-to="${x.stage}" data-p="${x.p.id}">${x.label}</button>` : ''}</div>`;
const todoRow = (p, x, tag) => html`<div class="todo ${x.doneAt ? 'past' : ''}"><input type="checkbox" class="cb" data-tdone="${x.id}" data-p="${p.id}" ${x.doneAt ? raw('checked') : ''} aria-label="${x.text}"><span class="grow">${x.text}</span>${tag ? html`<a class="tag plainlink" href="#projects/${p.id}">${p.name}</a>` : ''}<button class="x" data-tdel="${x.id}" data-p="${p.id}" title="${t('remove')}" aria-label="${t('remove')}: ${x.text}">✕</button></div>`;

// ---------- the list ----------
function listItem(p) {
  const todo = openTodos(p); const g = p.git || {}; const run = svcOf(p).some((s) => S.st.statuses?.[s.id]?.up);
  const sub = todo[0] ? todo[0].text : g.ahead ? t('ahead', { n: g.ahead }) : g.changed || g.untracked ? t('changed', { n: (g.changed || 0) + (g.untracked || 0) }) : repoFor(p)?.summary || g.lastCommitSubject || t('no_git');
  return html`<a class="li ${W.sel === p.id ? 'on' : ''}" href="#projects/${p.id}" ${W.sel === p.id ? raw('aria-current="true"') : ''}><span class="li-d ${run ? 'run' : g.ahead ? 'warn' : ''}" title="${run ? t('running_here') : ''}"></span><span class="li-n ellipsis">${p.name}</span><span class="li-t">${todo.length ? html`<span class="cnt">${todo.length}</span>` : g.lastCommitAt ? ago(g.lastCommitAt) : ''}</span><span class="li-s ellipsis">${todo[0] ? '→ ' : ''}${sub}</span>${spark(p.weeks)}</a>`;
}
function drawList() {
  const q = W.q.trim().toLowerCase(); const l = S.projects.filter((p) => !q || `${p.name} ${repoFor(p)?.summary || ''} ${(p.stack || []).join(' ')} ${homeOf(p.name)}`.toLowerCase().includes(q));
  paint($('#pjItems'), html`<a class="li all ${W.sel ? '' : 'on'}" href="#projects">${icon('list')}<span class="li-n">${t('pj_all')}</span><span class="li-t">${S.projects.length}</span></a>${ORDER.map((k) => { const m = l.filter((p) => stageOf(p) === k).sort((a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt)); return m.length ? html`<h4>${t(`stg_${k}`)}</h4>${m.map(listItem)}` : ''; })}${l.length ? '' : html`<p class="muted">${t('pj_none')}</p>`}`);
}

// ---------- right side: all projects ----------
function overview() {
  const nd = needs(); const td = S.projects.flatMap((p) => openTodos(p).map((x) => ({ p, x }))).sort((a, b) => ORDER.indexOf(stageOf(a.p)) - ORDER.indexOf(stageOf(b.p)));
  const recent = S.projects.filter((p) => p.git?.lastCommitAt).sort((a, b) => days(a.git.lastCommitAt) - days(b.git.lastCommitAt)).slice(0, 6); const sorted = [...S.projects].sort((a, b) => days(a.git?.lastCommitAt) - days(b.git?.lastCommitAt));
  return html`<header class="d-h"><div class="grow"><h1>${t('pj_now')}</h1><p>${t('pj_now_s', { n: S.projects.length, m: S.projects.filter((p) => stageOf(p) === 'active').length })}</p></div><a class="btn sm" href="#settings">${t('manage_sources')}</a></header>
    <section class="d-s"><h3>${t('todos')}${td.length ? html` <span>${td.length}</span>` : ''}</h3>
      ${td.length ? td.slice(0, 12).map(({ p, x }) => todoRow(p, x, true)) : html`<p class="muted">${t('todos_empty')}</p>`}
      <form class="add" data-tadd=""><select name="p" aria-label="${t('project')}">${sorted.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select><input name="text" maxlength="300" placeholder="${t('todo_ph')}" aria-label="${t('todo_ph')}" autocomplete="off"><button class="btn sm primary">${t('add')}</button></form></section>
    <section class="d-s"><h3>${t('needs_hand')}${nd.length ? html` <span>${nd.length}</span>` : ''}</h3>${nd.length ? html`${nd.slice(0, 8).map((x) => needRow(x))}${nd.length > 8 ? html`<p class="faint">${t('and_more', { n: nd.length - 8 })}</p>` : ''}` : html`<p class="muted">${t('needs_none')}</p>`}</section>
    <section class="d-s"><h3>${t('pj_recent')}</h3>${recent.map((p) => html`<a class="rec plainlink" href="#projects/${p.id}"><b class="ellipsis">${p.name}</b><span class="ellipsis muted">${p.git.lastCommitSubject}</span>${spark(p.weeks)}<span class="faint">${ago(p.git.lastCommitAt)}</span></a>`)}</section>`;
}

// ---------- right side: one project ----------
const FILE_KIND = { new: '+', changed: '±', deleted: '−', moved: '→', conflict: '!' };
function one(p) {
  const d = W.detail[p.id]; const g = p.git || {}; const r = repoFor(p); const sv = svcOf(p); const td = openTodos(p); const past = todosOf(p).filter((x) => x.doneAt); const full = (g.remote || '').match(/github\.com[:/]+([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1]; const site = sv.find((s) => s.url && S.st.statuses?.[s.id]?.up)?.url || r?.deployments?.find((x) => x.url)?.url;
  const ai = S.aiProjects?.find((x) => x.id === p.id)?.providers || []; const mine = (S.models?.groups || []).filter((m) => m.uses?.some((u) => u.project === p.name)); const s = p.size; const cats = s ? Object.entries(s.totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]) : []; const top = cats.slice(0, 3); const gh = d?.github; const nd = needs().filter((x) => x.p.id === p.id && x.act);
  const files = d?.files || []; const vs = `vscode://file/${p.path.replace(/\\/g, '/').replace(/^\//, '')}`;
  return html`<a class="backlink" href="#projects">${icon('back')} ${t('pj_all')}</a>
    <header class="d-h"><div class="grow"><h1>${p.name}</h1><p>${r?.summary || (homeOf(p.name) ? homeOf(p.name) : t('no_summary'))}</p></div><select class="stage" data-stage="${p.id}" aria-label="${t('move_to')}">${ORDER.filter((k) => k !== 'none' || stageOf(p) === 'none').map((k) => html`<option value="${k}" ${k === stageOf(p) ? raw('selected') : ''}>${t(`stg_${k}`)}</option>`)}</select></header>
    <div class="d-a">${S.here ? html`<a class="btn" href="${encodeURI(vs)}">${icon('code')} VS Code</a><button class="btn" data-open="folder" data-p="${p.id}">${icon('folder')} ${t('open_folder')}</button><button class="btn" data-open="terminal" data-p="${p.id}">${icon('terminal')} ${t('open_terminal')}</button>` : ''}${site ? html`<a class="btn" href="${site}" target="_blank" rel="noopener">${icon('globe')} ${t('open_site')}</a>` : ''}${full ? html`<a class="btn" href="https://github.com/${full}" target="_blank" rel="noopener">${icon('branch')} GitHub</a>` : ''}</div>
    <div class="d-c"><div>
      <section class="d-s"><h3>${t('todos')}</h3>${td.map((x) => todoRow(p, x))}
        <form class="add" data-tadd="${p.id}"><input name="text" maxlength="300" placeholder="${t('todo_ph')}" aria-label="${t('todo_ph')}" autocomplete="off"><button class="btn sm primary">${t('add')}</button></form>${past.length ? html`<div class="mt-xs">${past.slice(-5).map((x) => todoRow(p, x))}</div>` : ''}</section>
      <section class="d-s"><h3>${t('commits')}</h3>${!g.isRepo ? html`<p class="muted">${t('fd_no_git')}</p>` : !d ? html`<div class="load" style="min-height:8rem"></div>` : html`<ol class="tl">${d.commits.map((c) => html`<li class="${c.waiting ? 'wait' : ''}"><span class="grow">${c.subject}${c.waiting ? html` <em>${t('not_pushed')}</em>` : ''}</span><time>${ago(c.at)}</time></li>`)}</ol>`}</section></div>
    <aside>
      ${g.isRepo ? html`<section class="d-s"><h3>${t('sync')}</h3>${nd.length ? nd.map((x) => needRow(x, false)) : ''}${files.length ? html`<p>${t('unfinished', { n: files.length + (d.more || 0) })}</p><ul class="files">${files.slice(0, 7).map((f) => html`<li class="${f.kind}"><i>${FILE_KIND[f.kind]}</i><span class="ellipsis" title="${f.path}">${f.path}</span></li>`)}</ul>${files.length > 7 ? html`<p class="faint">${t('and_more', { n: files.length - 7 + (d.more || 0) })}</p>` : ''}` : !nd.length ? html`<p class="okline">${icon('check')} ${g.remote ? t('all_synced') : t('only_here')}</p>` : ''}
        ${gh ? html`<p class="ghl">${gh.checks ? html`<span class="${['failure', 'error'].includes(gh.checks) ? 'bad' : 'fine'}">${t(`checks_${['failure', 'error'].includes(gh.checks) ? 'bad' : gh.checks === 'success' ? 'ok' : 'run'}`)}</span>` : ''}<a href="https://github.com/${full}/issues" target="_blank" rel="noopener">${t('n_issues', { n: gh.issues })}</a><a href="https://github.com/${full}/pulls" target="_blank" rel="noopener">${t('n_prs', { n: gh.prs })}</a></p>` : ''}</section>` : ''}
      ${sv.length ? html`<section class="d-s"><h3>${t('services')}</h3>${sv.map((x) => { const k = svcState(x); const up = S.st.statuses?.[x.id]?.up; return html`<div class="svl"><span class="li-d ${up ? 'run' : ''}"></span><div class="grow"><b>${x.name || x.id}</b><div class="faint">${k.label}${x.ports?.length ? ` · ${x.ports.join(', ')}` : ''}</div></div>${x.self ? '' : html`<button class="btn sm" data-act="${up ? 'restart' : 'start'}" data-id="${x.id}">${t(up ? 'restart' : 'start')}</button>`}</div>`; })}</section>` : ''}
      ${p.weeks?.some(Boolean) ? html`<section class="d-s"><h3>${t('activity')}</h3>${spark(p.weeks, 'wide')}<div class="ends"><span>${t('weeks_ago', { n: p.weeks.length })}</span><span>${t('this_week')}</span></div></section>` : ''}
      ${s ? html`<section class="d-s"><h3>${t('size')} <span>${bytes(s.total)}</span></h3><div class="mono">${top.map(([, v], i) => html`<i class="t${i}" style="flex:${v}"></i>`)}<i class="tr" style="flex:${Math.max(0, s.total - top.reduce((a, [, v]) => a + v, 0))}"></i></div><p class="muted">${listText(top.map(([k, v]) => `${t(`cat_${k}`)} ${bytes(v)}`))}</p></section>` : ''}
      ${ai.length || mine.length ? html`<section class="d-s"><h3>AI</h3>${ai.length ? html`<p>${listText(ai.map((x) => (x.id === 'local' ? t('local_models') : PROVIDER_LABEL[x.id] || x.id)))}</p>` : ''}${mine.slice(0, 6).map((m) => html`<a class="ml plainlink" href="#models/${encodeURIComponent(m.name)}"><span class="ellipsis">${m.name}</span><span class="faint">${m.role ? t(`role_${m.role}`) : ''}</span></a>`)}</section>` : ''}
      <section class="d-s"><p class="faint path">${p.path}</p><button class="linkbtn faint" data-phide="${p.id}">${t('hide_this')}</button></section></aside></div>`;
}

// ---------- draw and bind ----------
export const projectsSkeleton = () => html`<div class="split" id="pjSplit"><aside class="glass side"><label class="find">${icon('search')}<input id="pjFind" type="search" placeholder="${t('pj_find')}" aria-label="${t('pj_find')}" autocomplete="off"></label><nav id="pjItems" class="load" aria-label="${t('projects')}"></nav></aside><section class="glass detail load" id="pjMain"></section></div>`;
export function projectsBind() {
  const f = $('#pjFind'); f.value = W.q; f.oninput = () => { W.q = f.value; last.delete($('#pjItems')); drawList(); };
  f.onkeydown = (e) => { if (e.key === 'Enter') { const a = $('#pjItems h4 + .li'); if (a) location.hash = a.getAttribute('href'); } };
  api('/api/projects/todos').then((r) => { if (r.ok) { S.todos = r.data.todos; S.here = r.data.local; projects(); } });
  if (!S.models) api('/api/models').then((r) => { if (r.ok) { S.models = r.data; projects(); } });
  const main = $('#pjSplit'); main.onclick = click; main.onsubmit = submit; main.onchange = change; projectsPick();
}
export function projectsPick() {
  const id = decodeURIComponent((location.hash.split('/')[1] || '')); const p = S.projects.find((x) => x.id === id); W.sel = id && (p || !S.projects.length) ? id : null;
  $('#pjSplit')?.classList.toggle('open', Boolean(W.sel)); last.delete($('#pjMain')); if (W.sel) load(W.sel); projects(); if (W.sel && innerWidth < 760) scrollTo(0, 0);
}
async function load(id) { const r = await api(`/api/projects/detail?id=${encodeURIComponent(id)}`); if (r.ok) { W.detail[id] = r.data; if (W.sel === id) projects(); } }
export function projects() {
  if (!$('#pjMain') || !S.projects.length) return; drawList();
  const p = W.sel && S.projects.find((x) => x.id === W.sel); paint($('#pjMain'), p ? one(p) : overview());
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
async function stage(p, k) { const r = await api('/api/projects/group', { method: 'POST', body: { path: p.path, group: k === 'none' ? '' : k } }); if (!r.ok) return toast(`✕ ${r.data.error}`, 5000); S.groups = r.data.groups; toast(t('moved_to', { x: p.name, y: t(`stg_${k}`) })); projects(); }
async function submit(e) {
  const f = e.target; if (!('tadd' in f.dataset)) return; e.preventDefault(); const inp = f.elements.text; if (!inp.value.trim()) return inp.focus();
  const pid = f.dataset.tadd || f.elements.p.value; const text = inp.value; inp.value = ''; inp.blur(); if (await tick(pid, { op: 'add', text })) $(`[data-tadd="${f.dataset.tadd}"] [name=text]`)?.focus(); // ready for the next one
}
async function click(e) {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset; const p = d.p && find(d.p);
  if (d.tdel) return tick(d.p, { op: 'remove', item: d.tdel });
  if (d.act) return act(d.id, d.act);
  if (d.log) return showLogExplain(d.log);
  if (d.stageTo) return stage(p, d.stageTo);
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
