// AI helpers: hand a job to an AI tool on this computer, read its plan, let it
// change a copy, and decide what happens with the changes. Beside it: jobs at a
// set time. The conversations and what waits for them are in talk.js, the tools
// and their connection to LocalDeck in agent-tools.js.
import { t, getLang } from './i18n.js';
import { $, S, html, raw, set, ago, toast, api, dialog } from './app.js';
import { fold } from './pages.js';
import { paint } from './projects.js';
import { icon } from './icons.js';
import { AT } from './base.js';
import { md, patchFiles } from './md.js';
import { cmdBox, copy, installBox, toolClick, tools } from './agent-tools.js';
import { placeName, talkBind, talkSkeleton, talkView } from './talk.js';

const has = (k) => t(k) !== k;
const A = { open: null, job: null, patch: null, draft: '', where: '', busy: '', notes: '', tests: false, who: '', model: '' }; // what this page remembers
const saved = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
export const AI_NAME = { claude: 'Claude', codex: 'Codex', grok: 'Grok', antigravity: 'Antigravity', gemini: 'Gemini' };
export const isReady = (x) => x.found && x.signedIn !== false; const ready = isReady;
const usable = () => (S.ag?.tools || []).filter(ready);
const pick = () => { const l = usable(); return l.find((x) => x.id === saved('ld-ai')) || l[0] || null; };
export async function loadAgents(fresh = false) { const r = await api(`/api/agents?lang=${getLang()}${fresh ? '&fresh=1' : ''}`); if (r.ok) { S.ag = r.data; agentsView(); aiBar(); } return S.ag; }

// ---------- words ----------
export const PH = { looking: 'run', plan: 'you', answer: 'done', changing: 'run', review: 'you', nochange: 'done', taken: 'done', dropped: 'off', undone: 'off', failed: 'bad', stopped: 'off' };
const PH_ICON = { you: 'eye', done: 'check', off: 'stop', bad: 'alert' };
const PLAIN = ['health', 'weekly']; // these have no title of their own
const jobTitle = (j) => (j.title && !PLAIN.includes(j.kind) ? j.title : t(j.code));
const kindOf = (j) => (j.title && !PLAIN.includes(j.kind) && j.kind !== 'ask' ? t(j.code) : '');
export const stepWord = (s) => { if (!s) return ''; if (s.kind === 'say') return s.what; if (/^localdeck_/.test(s.tool || '')) return t('as_deck'); if (s.kind === 'other') return t('as_other', { x: s.tool }); return s.what ? t(`as_${s.kind}`, { x: s.what }) : t(`as_${s.kind}_any`); };
const STEP_ICON = { read: 'file', look: 'search', edit: 'code', run: 'terminal', say: 'chat', other: 'part' };
const failWord = (e = '') => (e === 'timeout' ? t('jf_timeout', { n: S.ag?.limits?.minutes || 15 }) : e === 'LocalDeck restarted' ? t('jf_restart') : /not logged in|log ?in|unauthorized|\b401\b|authentication/i.test(e) ? t('jf_login') : /usage limit|rate limit|quota|\b429\b|credit/i.test(e) ? t('jf_quota') : '');
export const codeWord = (r) => { const k = r.code && `jc_${r.code.replace(/-/g, '_')}`; return k && has(k) ? t(k) : r.message || r.error || t('failed'); };
const took = (ms) => (ms < 90000 ? t('n_sec', { n: Math.max(1, Math.round(ms / 1000)) }) : t('n_min', { n: Math.round(ms / 60000) }));

// ---------- the page ----------
const TABS = ['talk', 'jobs', 'use', 'keys'];
export const aiTabs = (cur) => html`<nav class="subtabs glass" aria-label="AI">${TABS.map((x) => html`<a href="#ai${x === 'talk' ? '' : `/${x}`}" class="${x === cur ? 'on' : ''}" ${x === cur ? raw('aria-current="page"') : ''}>${t(`ai_tab_${x}`)}${x === 'jobs' && (S.ag?.jobs || S.st?.ai?.jobs || []).some((j) => PH[j.phase] === 'you' && !j.seen) ? html`<i class="new"></i>` : ''}</a>`)}</nav>`;
export const agentsSkeleton = (tab) => (tab === 'jobs' ? html`<section class="glass card calm load" id="agAsk"></section>
  <div class="grid ai2"><section class="glass card calm"><h2>${t('jobs_t')}</h2><div class="load" id="agJobs"></div></section>
    <section class="glass card calm"><h2>${t('sch_t')}<span class="spacer"></span><button class="btn sm" id="schAdd">${icon('plus')} ${t('add')}</button></h2><div class="load" id="agSch"></div></section></div>` : talkSkeleton());
export const toolsSkeleton = () => html`<section class="glass card calm"><h2>${t('con_t')}<span class="spacer"></span><button class="btn sm" id="agFresh">${icon('refresh')} ${t('con_check')}</button></h2><div class="load" id="agTools"></div></section>`;
export const jobSkeleton = () => html`<section class="glass detail calm load" id="agJob"></section>`;

export function toolsBind() {
  A.open = null; loadAgents(); $('#agTools').onclick = toolClick; $('#agFresh').onclick = async (e) => { e.currentTarget.disabled = true; await loadAgents(true); const b = $('#agFresh'); if (b) b.disabled = false; };
}
export function agentsBind(jobId) {
  A.open = jobId || null;
  if (jobId) {
    if (A.job?.id !== jobId) Object.assign(A, { job: null, patch: null, notes: '', who: '', model: '', tests: false });
    const el = $('#agJob'); el.onclick = jobClick; el.onchange = jobChange; loadJob(); loadAgents(); return;
  }
  if ($('#tkList')) return talkBind(); loadAgents(); $('#schAdd').onclick = () => editSchedule();
  $('#agSch').onclick = schClick; $('#agSch').onchange = schToggle; $('#agAsk').onsubmit = askSubmit;
}

// a message from the server: something moved
export function agentsPush(brief) {
  if (S.st) S.st.ai = brief;
  const gone = S.ag?.sessions.some((s) => !brief.sessions.some((x) => x.key === s.key)); if (gone && $('#tkList')) setTimeout(loadAgents, 400); // it is among the closed ones now
  if (S.ag) Object.assign(S.ag, { sessions: brief.sessions, outbox: brief.outbox, quota: brief.quota, jobs: [...brief.jobs, ...S.ag.jobs.filter((j) => !brief.jobs.some((x) => x.id === j.id))].slice(0, 40) });
  if (A.open && $('#agJob')) { const b = brief.jobs.find((j) => j.id === A.open); if (b && b.rev !== A.job?.rev) loadJob(); }
  agentsView(); aiBar();
}

const aiSelect = (cur, name = 'ai') => { const l = S.ag?.tools || []; return html`<select name="${name}" aria-label="${t('who_does')}">${[...l].sort((a, b) => ready(b) - ready(a)).map((x) => html`<option value="${x.id}" ${x.id === cur ? raw('selected') : ''} ${ready(x) ? '' : raw('disabled')}>${x.name}${ready(x) ? '' : ` · ${t(x.found ? 'to_sign_in' : 'to_install')}`}</option>`)}</select>`; };
const modelsOf = (id) => S.ag?.tools?.find((x) => x.id === id)?.models || [];
const modelSelect = (id, cur = '') => { const m = modelsOf(id); return m.length ? html`<select name="model" aria-label="${t('model')}"><option value="">${t('model_default')}</option>${m.map((x) => html`<option value="${x}" ${x === cur ? raw('selected') : ''}>${x[0].toUpperCase()}${x.slice(1)}</option>`)}</select>` : ''; };
const projectSelect = (cur) => html`<select name="project" aria-label="${t('project')}"><option value="">${t('no_project')}</option>${[...S.projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => html`<option value="${p.id}" ${p.id === cur ? raw('selected') : ''}>${p.name}</option>`)}</select>`;

export function agentsView() {
  if (!S.ag || S.view !== 'ai') return; if ($('#agJob')) return jobView(); if ($('#agTools')) return tools(); if ($('#tkList')) return talkView(); if (!$('#agAsk')) return;
  const g = S.ag; const who = pick();
  paint($('#agAsk'), who
    ? html`<form class="hand"><div class="hand-t"><b>${t('hand_t')}</b><span class="muted">${t('hand_s')}</span></div><textarea name="text" rows="2" maxlength="4000" placeholder="${t('hand_ph')}" aria-label="${t('hand_t')}">${A.draft}</textarea><div class="hand-b">${projectSelect(A.where)}${aiSelect(who.id)}<span class="grow"></span><span class="faint">${t('used_today', { n: g.usedToday, m: g.limits.perDay })}</span><button class="btn primary">${t('hand_go')}</button></div></form>`
    : html`<div class="hand-t"><b>${t('hand_none')}</b><span class="muted">${t('hand_none_s')}</span></div>`);
  const need = g.jobs.filter((j) => PH[j.phase] === 'you'); const run = g.jobs.filter((j) => PH[j.phase] === 'run'); const rest = g.jobs.filter((j) => !need.includes(j) && !run.includes(j));
  const group = (k, l) => (l.length ? html`<h4 class="sub">${t(k)}</h4>${l.map(jobRow)}` : '');
  paint($('#agJobs'), g.jobs.length
    ? html`${group('jobs_you', need)}${group('jobs_run', run)}${group('jobs_past', rest.slice(0, 8))}${rest.length > 8 ? fold('ag-old', t('and_more', { n: rest.length - 8 }), rest.slice(8).map(jobRow)) : ''}`
    : html`<div class="how"><p>${t('jobs_none')}</p><ol>${['jobs_how1', 'jobs_how2', 'jobs_how3'].map((k) => html`<li>${t(k)}</li>`)}</ol></div>`);
  schedules();
}
function jobRow(j) {
  const k = PH[j.phase] || 'off'; const under = k === 'run' && j.step ? stepWord(j.step) : [j.projectName, kindOf(j) || AI_NAME[j.ai]].filter(Boolean).join(' · ');
  return html`<a class="job ${k}" href="#ai/job/${j.id}"><span class="job-i">${k === 'run' ? html`<span class="spin"></span>` : icon(PH_ICON[k])}</span><span class="job-m"><b class="ellipsis">${jobTitle(j)}</b><span class="job-s ellipsis">${under}</span></span><span class="job-p">${t(`ph_${j.phase}`)}<small>${ago(j.last)}</small></span></a>`;
}

// ---------- how long ----------
export const lasted = (since) => { const m = (Date.now() - since) / 60000; return m < 1 ? t('d_now') : m < 60 ? t('d_min', { n: Math.round(m) }) : m < 2880 ? t('d_hour', { n: Math.round(m / 60) }) : t('d_day', { n: Math.round(m / 1440) }); };

// ---------- overview: only when something needs a look ----------
export function aiBar() {
  const el = $('#aiBar'); const a = S.st?.ai; if (!el) return;
  const wait = (a?.sessions || []).filter((s) => s.state === 'waiting' && !s.job); const you = (a?.jobs || []).filter((j) => PH[j.phase] === 'you' && !j.seen); const run = (a?.jobs || []).filter((j) => PH[j.phase] === 'run'); const lists = (a?.batches || []).filter((b) => b.stage === 'yours'); const box = (a?.outbox || []).filter((x) => x.state === 'waiting' && x.auto).length;
  el.hidden = !(wait.length || you.length || run.length || box || lists.length); if (el.hidden) return;
  paint(el, html`<div class="aib">${wait.map((s) => html`<a class="aib-i wait" href="#ai" data-goto="${s.key}"><i></i><span><b>${s.title || placeName(s)}</b> ${t('bar_wait')}</span></a>`)}${lists.slice(0, 2).map((b) => html`<a class="aib-i you" href="#all/batch">${icon('list')}<b>${t('bq_bar_t', { n: b.n })}</b><span>${t('bq_st_yours', { n: b.you })}</span></a>`)}${you.slice(0, 3).map((j) => html`<a class="aib-i you" href="#ai/job/${j.id}">${icon('eye')}<b class="ellipsis">${jobTitle(j)}</b><span>${t(`ph_${j.phase}`)}</span></a>`)}${run.slice(0, 2).map((j) => html`<a class="aib-i" href="#ai/job/${j.id}"><span class="spin"></span><span class="ellipsis">${jobTitle(j)}</span></a>`)}${box ? html`<a class="aib-i" href="#ai">${icon('clock')}<span>${t('bar_box', { n: box })}</span></a>` : ''}</div>`);
}

// ---------- hand something over (from any page) ----------
async function send(b, who, model) {
  keep('ld-ai', who); const r = await api('/api/agents/jobs', { method: 'POST', body: { ...b, ai: who, model, lang: getLang() } });
  if (!r.ok) { toast(`✕ ${codeWord(r.data)}`, 7000); return false; }
  location.hash = `#ai/job/${r.data.id}`; return true;
}
async function askSubmit(e) {
  e.preventDefault(); const f = e.target.elements; const text = f.text.value.trim(); if (!text) return f.text.focus();
  A.draft = text; A.where = f.project.value; const b = e.target.querySelector('button'); b.disabled = true;
  if (await send({ kind: 'ask', text, project: A.where || undefined }, f.ai.value, '')) A.draft = ''; else b.disabled = false;
}
// b: { kind, service | project + item | projects: [{ id, name, models }] }
export async function handOver(b) {
  if (!S.ag) await loadAgents();
  if (!usable().length) { const x = S.ag?.tools?.[0]; if (await dialog(html`<h3>${t('hand_none')}</h3><p class="muted">${t('hand_none_s')}</p>${x ? installBox(x) : ''}`, [{ label: t('cancel'), value: false }, { label: t('hand_see'), value: true, cls: 'primary' }])) location.hash = '#ai/keys'; return; }
  const { projects: many, ...first } = b; let job = many ? { ...first, project: many[0].id, models: many[0].models } : first; let who = pick().id; let model = ''; let text = ''; let on = ''; let spots = null;
  if (job.kind === 'ask' && S.cfg.linked && !S.demo) { const r = await api('/api/all/place', { method: 'POST', body: { project: job.project, ai: who } }).catch(() => null); if (r?.ok && r.data.list.length > 1) spots = r.data; }
  const choice = dialog(html`<h3>${t(`ho_${job.kind}`)}</h3><div class="form" id="hoForm"><p class="muted" id="hoWhat"></p>
    ${job.kind === 'ask' ? html`<textarea name="text" rows="3" maxlength="4000" placeholder="${t('hand_ph')}" aria-label="${t('hand_t')}"></textarea>` : ''}
    <div class="grid2">${many?.length > 1 ? html`<label class="fld"><span>${t('project')}</span><select name="project">${many.map((p) => html`<option value="${p.id}">${p.name}</option>`)}</select></label>` : ''}<label class="fld"><span>${t('who_does')}</span>${aiSelect(who)}</label><label class="fld" id="hoModel"></label>${spots ? html`<label class="fld"><span>${t('pl_where')}</span><select name="on"><option value="">${t('pl_here')}</option><option value="auto">${t('pl_best', { x: spots.list[0].name })}</option>${spots.list.filter((x) => !x.here).map((x) => html`<option value="${x.name}">${x.name}</option>`)}</select></label>` : ''}</div>
    ${job.kind === 'ask' ? '' : html`<details class="fold"><summary><span class="fold-t">${t('ho_sent')}</span></summary><div class="fold-b"><pre class="log words" id="hoText"></pre></div></details>`}<p class="faint">${t('ho_safe')}</p></div>`,
  [{ label: t('cancel'), value: false }, { label: t('hand_go'), value: true, cls: 'primary' }]);
  const form = $('#hoForm'); const go = $('#dlg [data-i="1"]');
  const fill = async () => {
    set($('#hoModel'), modelsOf(who).length ? html`<span>${t('model')}</span>${modelSelect(who, model)}` : ''); if (job.kind === 'ask') { set($('#hoWhat'), S.projects.find((p) => p.id === job.project)?.name || ''); return; }
    const r = await api('/api/agents/task', { method: 'POST', body: { ...job, lang: getLang() } }); if (!$('#hoWhat')) return; go.disabled = !r.ok;
    set($('#hoWhat'), r.ok ? [r.data.title, r.data.project && !r.data.title.includes(r.data.project) ? r.data.project : ''].filter(Boolean).join(' · ') : codeWord(r.data)); if (r.ok) $('#hoText').textContent = r.data.prompt;
  };
  form.oninput = (e) => { if (e.target.name === 'text') text = e.target.value; };
  form.onchange = (e) => { const { name, value } = e.target; if (name === 'text') return; if (name === 'ai') { who = value; model = ''; } if (name === 'model') model = value; if (name === 'on') on = value; if (name === 'project') { const p = many.find((x) => x.id === value); job = { ...job, project: p.id, models: p.models }; } fill(); };
  fill(); form.querySelector('textarea')?.focus();
  if (!await choice) return; if (job.kind === 'ask') { if (text.trim().length < 3) return; job = { ...job, text }; }
  if (on && spots) {
    const r = await api('/api/all/job', { method: 'POST', body: { on, key: spots.key, text, ai: who, model, lang: getLang() } }); if (!r.ok) return toast(`✕ ${codeWord(r.data)}`, 6000);
    if (!r.data.here) { toast(`✓ ${t('pl_given', { x: r.data.name })}`, 5000); if (!AT) location.href = `/at/${encodeURIComponent(r.data.name)}/#ai/job/${r.data.id}`; return; }
  }
  await send(job, who, model);
}

// ---------- one job ----------
async function loadJob() {
  const id = A.open; const r = await api(`/api/agents/jobs/${id}`); if (A.open !== id) return;
  if (!r.ok) { A.job = null; return set($('#agJob'), html`<a class="backlink on" href="#ai/jobs">${icon('back')} ${t('jobs_all')}</a><p class="muted">${t('job_gone')}</p>`); }
  const was = A.job; A.job = r.data;
  if (!r.data.change?.hasPatch) A.patch = null; else if (!A.patch || was?.rev !== r.data.rev) { const p = await api(`/api/agents/jobs/${id}/patch`); if (p.ok) A.patch = patchFiles(p.data.patch); }
  jobView();
}
const live = (r) => ['queued', 'running'].includes(r?.state);
const trail = (steps) => html`<ol class="trail">${steps.slice(-40).map((s) => html`<li class="${s.kind}">${icon(STEP_ICON[s.kind] || 'part')}<span class="${s.kind === 'say' ? '' : 'ellipsis'}" title="${s.what || ''}">${stepWord(s)}</span></li>`)}</ol>`;
const waitBox = (r, k) => html`<div class="working"><div class="pv-h"><span class="spin"></span><b>${t(r.state === 'queued' ? 'job_queued' : k)}</b><span class="faint">${r.aiName}</span><span class="grow"></span><button class="btn sm" data-j="stop">${t('stop')}</button></div>${trail(r.steps)}</div>`;
const note = (kind, ic, title, text, more = '') => html`<div class="note ${kind}">${icon(ic)}<div class="grow">${title ? html`<b>${title}</b>` : ''}${text ? html`<p>${text}</p>` : ''}</div>${more}</div>`;
const failBox = (r) => note(r.state === 'stopped' ? '' : 'bad', r.state === 'stopped' ? 'stop' : 'alert', t(r.state === 'stopped' ? 'ph_stopped' : 'ph_failed'), failWord(r.error) || r.error);
const diffView = (j) => diffs(A.patch, j.change.files);
export function diffs(patch, files = [], open = 3) {
  return html`<div class="diffs">${patch.map((f, i) => {
    const x = files.find((y) => y.path === f.path); const lines = f.lines.map((l) => html`<div class="${{ '+': 'p', '-': 'm', '@': 'at' }[l.c] || ''}">${l.t || ' '}</div>`);
    return html`<details class="diff" ${i < open ? raw('open') : ''}><summary><b class="ellipsis grow">${f.path}</b>${f.kind === 'changed' ? '' : html`<span class="faint">${t(`fk_${f.kind}`)}</span>`}${x?.plus ? html`<span class="plus num">+${x.plus}</span>` : ''}${x?.minus ? html`<span class="minus num">−${x.minus}</span>` : ''}</summary>${f.binary ? html`<p class="faint">${t('fk_binary')}</p>` : html`<div class="code">${lines}${f.more ? html`<div class="at">${t('and_more', { n: f.more })}</div>` : ''}</div>`}</details>`;
  })}</div>`;
}
// what the owner can do now
function nextStep(j) {
  const again = ['dropped', 'undone', 'nochange'].includes(j.phase) || (j.change && ['failed', 'stopped'].includes(j.phase));
  if (j.phase === 'plan' || again) {
    if (j.canChange !== true) return j.canChange ? note('', 'text', t('plan_only'), codeWord({ code: j.canChange })) : '';
    const who = A.who || j.look.ai; const mine = S.ag?.tools?.find((x) => x.id === who);
    return html`<section class="act"><h3>${t(again ? 'plan_again' : 'plan_ok')}</h3><p class="muted">${t('plan_ok_s')}</p><textarea id="jNotes" rows="2" maxlength="2000" placeholder="${t('plan_notes')}" aria-label="${t('plan_notes')}">${A.notes}</textarea><div class="hand-b">${S.ag ? aiSelect(who, 'who') : ''}${modelSelect(who, A.model)}${mine?.tests ? html`<label class="row small"><input type="checkbox" class="cb" id="jTests" ${A.tests ? raw('checked') : ''}> ${t('plan_tests')}</label>` : ''}<span class="grow"></span><button class="btn primary" data-j="approve" ${A.busy ? raw('disabled') : ''}>${t('plan_go')}</button></div></section>`;
  }
  if (j.phase === 'review') return html`${j.held ? note('', 'eye', '', t(`af_held_${j.held}`)) : ''}<section class="act"><h3>${t('rev_t')}</h3><p class="muted">${t('rev_s', { x: j.projectName })}</p><div class="hand-b"><button class="btn danger" data-j="drop">${t('rev_drop')}</button><span class="grow"></span><button class="btn primary" data-j="take" ${A.busy ? raw('disabled') : ''}>${t('rev_take')}</button></div></section>`;
  if (j.phase === 'taken') return note('good', 'check', t('taken_t', { x: j.projectName }), t('taken_s'), html`<button class="btn sm" data-j="undo">${t('taken_undo')}</button>`);
  return '';
}
function jobView() {
  const j = A.job; const el = $('#agJob'); if (!j || !el) return; const L = j.look; const C = j.change; const pr = S.projects.find((p) => p.id === j.project); const clash = (j.message || '').match(/^(undo-)?conflict:(.*)$/);
  const cut = (r) => (r.cut ? html`<p class="warnline">${icon('alert')} ${t('job_cut')}</p>` : ''); const answer = (r) => html`<div class="md">${raw(md(r.answer))}</div>${cut(r)}`;
  const head = [pr ? html`<a class="plainlink" href="#projects/${pr.id}">${pr.name}</a>` : j.projectName, kindOf(j), ago(j.at)].filter(Boolean).map((x, i) => html`${i ? ' · ' : ''}${x}`);
  let main;
  if (C) main = html`${live(C) ? waitBox(C, 'job_changing') : C.state !== 'done' ? failBox(C) : html`<section class="d-s"><h3>${t('done_t')}</h3>${answer(C)}</section>${A.patch?.length ? html`<section class="d-s"><h3>${t('diff_t')} <span>${t('n_files', { n: C.files.length })}</span></h3>${diffView(j)}</section>` : ''}`}${nextStep(j)}${L.skipped ? '' : fold(`plan-${j.id}`, t('plan_t'), html`${answer(L)}${C.notes ? html`<p class="muted">${t('plan_noted', { x: C.notes })}</p>` : ''}`)}`;
  else if (live(L)) main = waitBox(L, 'job_looking');
  else if (L.state !== 'done') main = html`${failBox(L)}<div class="d-a"><button class="btn" data-j="again">${t('job_again')}</button></div>`;
  else main = html`<section class="d-s">${answer(L)}</section>${nextStep(j)}`;
  const by = (r, k) => html`<p><b>${r.aiName}</b> <span class="muted">${t(k)}${r.ms ? ` · ${took(r.ms)}` : ''}</span></p>`; const did = [...L.steps, ...(C && !live(C) ? C.steps : [])].filter((s) => s.kind !== 'say'); const resume = !live(L) && !live(C) && (C?.resume || L.resume);
  paint(el, html`<a class="backlink on" href="#ai/jobs">${icon('back')} ${t('jobs_all')}</a>
    <header class="d-h"><div class="grow"><h1>${jobTitle(j)}</h1><p>${head}</p></div><span class="phase ${PH[j.phase]}">${t(`ph_${j.phase}`)}</span></header>
    ${clash ? note('bad', 'alert', t(clash[1] ? 'clash_undo' : 'clash_t'), t('clash_s', { x: clash[2] || '–' })) : j.message ? note('bad', 'alert', '', j.message) : ''}
    <div class="d-c job-c"><div>${main}</div><aside><section class="d-s"><h3>${t('who_did')}</h3>${L.skipped ? '' : by(L, 'did_look')}${C ? by(C, 'did_change') : ''}</section>
      ${!live(L) && did.length ? html`<section class="d-s"><h3>${t('did_t')} <span>${did.length}</span></h3>${trail(did)}</section>` : ''}
      <section class="d-s">${fold('job-sent', t('ho_sent_past'), html`<pre class="log words">${j.prompt}</pre>`)}${resume ? fold('job-more', t('go_on'), html`<p class="muted">${t('go_on_s')}</p>${cmdBox(resume)}`) : ''}<button class="linkbtn faint" data-j="remove">${t('job_remove')}</button></section></aside></div>`);
}
function jobChange(e) {
  const c = e.target; if (c.id === 'jNotes') A.notes = c.value; if (c.id === 'jTests') A.tests = c.checked; if (c.name === 'model') A.model = c.value;
  if (c.name === 'who') { A.who = c.value; A.model = ''; c.blur(); jobView(); }
}
// the question before a change goes in or away; the assistant asks the same
export async function sureOf(j, op) {
  if (op === 'drop') return sure(t('drop_q'), t('drop_s'), t('rev_drop')); if (op !== 'take') return true;
  const l = j.change.files; const files = html`<ul class="files">${l.slice(0, 12).map((f) => html`<li><span class="ellipsis grow">${f.path}</span>${f.kind === 'deleted' ? html`<span class="minus">${t('fk_deleted')}</span>` : html`${f.plus ? html`<span class="plus">+${f.plus}</span>` : ''}${f.minus ? html`<span class="minus">−${f.minus}</span>` : ''}`}</li>`)}</ul>${l.length > 12 ? html`<p class="faint">${t('and_more', { n: l.length - 12 })}</p>` : ''}`;
  return sure(t('take_q', { x: j.projectName }), t('take_s'), t('rev_take'), 'primary', files);
}
const sure = (title, text, label, cls = 'danger', more = '') => dialog(html`<h3>${title}</h3><p class="muted">${text}</p>${more}`, [{ label: t('cancel'), value: false }, { label, value: true, cls }]);
async function jobClick(e) {
  const b = e.target.closest('button'); const j = A.job; if (!b || !j) return; if ('copy' in b.dataset) return copy(b.parentElement.querySelector('code').textContent);
  const op = b.dataset.j; if (!op) return;
  if (op === 'again') {
    if (j.kind === 'ask' || j.kind === 'model') { A.draft = j.task; A.where = j.project || ''; location.hash = '#ai/jobs'; return; }
    return send({ kind: j.kind, project: j.project || undefined, service: j.ref, item: j.ref, file: j.ref }, j.look.ai, '');
  }
  if (!await sureOf(j, op)) return;
  if (op === 'remove' && !await sure(t('remove_job_q'), t(j.phase === 'review' ? 'remove_job_open' : 'remove_job_s'), t('remove'))) return;
  const body = op === 'approve' ? { ai: A.who || j.look.ai, model: A.model, notes: $('#jNotes')?.value || '', tests: Boolean($('#jTests')?.checked) } : {};
  A.busy = op; b.disabled = true; const r = await api(`/api/agents/jobs/${j.id}/${op}`, { method: 'POST', body }); A.busy = '';
  if (!r.ok && r.data.code !== 'conflict') toast(`✕ ${codeWord(r.data)}`, 7000);
  if (op === 'remove' && r.ok) { if (S.ag) S.ag.jobs = S.ag.jobs.filter((x) => x.id !== j.id); location.hash = '#ai/jobs'; return; }
  if (op === 'approve' && r.ok) { A.notes = ''; document.activeElement?.blur?.(); }
  loadJob();
}

// ---------- jobs at a set time ----------
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function daysText(d) {
  if (d.length === 7) return t('every_day'); if (d.length === 5 && !d.includes('sat') && !d.includes('sun')) return t('weekdays');
  const l = DAYS.filter((x) => d.includes(x)).map((x) => t(x)); return getLang() === 'en' ? l.join(', ') : `週${l.join('、')}`;
}
const lastText = (l) => (!l ? t('sch_never') : l.quiet ? t('sch_quiet', { x: ago(l.at) }) : l.ok ? t('sch_ran', { x: ago(l.at) }) : t('sch_bad', { x: codeWord(l) }));
function schedules() {
  const l = S.ag.schedules; const row = (s) => { const at = s.last?.job && S.ag.jobs.some((j) => j.id === s.last.job); return html`<div class="sch"><span class="switch"><input type="checkbox" data-sch="${s.id}" ${s.enabled !== false ? raw('checked') : ''} aria-label="${t(`sk_${s.kind}`)}"><i></i></span><div class="grow"><b>${s.kind === 'ask' ? s.text : t(`sk_${s.kind}`)}</b><div class="faint">${daysText(s.days)} ${s.at} · ${AI_NAME[s.ai]}</div><div class="faint">${at ? html`<a href="#ai/job/${s.last.job}">${lastText(s.last)}</a>` : lastText(s.last)}</div></div><button class="btn sm" data-srun="${s.id}">${t('sch_now')}</button><button class="btn sm" data-sedit="${s.id}" title="${t('sch_edit')}" aria-label="${t('sch_edit')}">${icon('gear')}</button></div>`; };
  paint($('#agSch'), l.length ? html`${l.map(row)}` : html`<p class="muted">${t('sch_none')}</p>`);
}
async function schSave(b) {
  const r = await api('/api/agents/schedules', { method: 'POST', body: { ...b, lang: getLang() } });
  if (!r.ok) { toast(`✕ ${codeWord(r.data)}`, 6000); return false; }
  if (r.data.tools) S.ag = r.data; agentsView(); return true;
}
async function schToggle(e) { const s = S.ag.schedules.find((x) => x.id === e.target.dataset.sch); if (!s) return; const { last, ...b } = s; await schSave({ ...b, enabled: e.target.checked }); }
async function schClick(e) {
  const b = e.target.closest('button'); if (!b) return; if (b.dataset.sedit) return editSchedule(S.ag.schedules.find((x) => x.id === b.dataset.sedit)); if (!b.dataset.srun) return;
  b.disabled = true; const r = await api('/api/agents/schedules', { method: 'POST', body: { op: 'run', id: b.dataset.srun } });
  if (r.ok && r.data.job) location.hash = `#ai/job/${r.data.job}`; else { toast(`✕ ${codeWord(r.data)}`, 6000); b.disabled = false; }
}
function editSchedule(s = null) {
  const x = s || { kind: 'health', ai: pick()?.id || 'claude', at: '08:00', days: [...DAYS], onlyTrouble: true }; const d = $('#dlg'); const on = (v) => (v ? raw('checked') : '');
  set(d, html`<form class="form" id="schForm"><h3>${t(s ? 'sch_edit' : 'sch_new')}</h3>
    <div id="schKinds">${['health', 'weekly', 'ask'].map((k) => html`<label class="way"><input type="radio" name="kind" value="${k}" ${on(k === x.kind)}><span class="grow">${t(`sk_${k}`)} <span class="faint">${t(`sk_${k}_s`)}</span></span></label>`)}</div>
    <div data-for="ask"><textarea name="text" rows="3" maxlength="4000" placeholder="${t('hand_ph')}" aria-label="${t('hand_t')}">${x.text || ''}</textarea><label class="fld mt"><span>${t('project')}</span>${projectSelect(x.project)}</label></div>
    <label class="row small" data-for="health"><input type="checkbox" class="cb" name="onlyTrouble" ${on(x.onlyTrouble !== false)}> ${t('sch_only')}</label>
    <div class="fld"><span>${t('days')}</span><div class="row checks">${DAYS.map((k) => html`<label class="chip"><input type="checkbox" name="days" value="${k}" ${on(x.days.includes(k))}> ${t(k)}</label>`)}</div></div>
    <div class="grid2"><label class="fld"><span>${t('time')}</span><input type="time" name="at" value="${x.at}" required></label><label class="fld"><span>${t('who_does')}</span>${aiSelect(x.ai)}</label></div><p class="faint">${t('sch_note')}</p>
    <div class="row mt">${s ? html`<button type="button" class="btn danger" id="schDel">${t('remove')}</button>` : ''}<span class="grow"></span><button type="button" class="btn" id="schNo">${t('cancel')}</button><button class="btn primary">${t('save')}</button></div></form>`);
  const f = $('#schForm'); const v = f.elements; const show = () => f.querySelectorAll('[data-for]').forEach((e) => { e.hidden = e.dataset.for !== v.kind.value; });
  $('#schKinds').onchange = () => { if (!s && v.kind.value === 'weekly') f.querySelectorAll('[name=days]').forEach((c) => { c.checked = c.value === 'sun'; }); show(); }; show();
  d.onclose = null; d.showModal(); $('#schNo').onclick = () => d.close();
  if (s) $('#schDel').onclick = async () => { d.close(); if (await sure(t('sch_del_q'), s.kind === 'ask' ? s.text : t(`sk_${s.kind}`), t('remove'))) schSave({ op: 'remove', id: s.id }); };
  f.onsubmit = async (e) => { e.preventDefault(); if (await schSave({ id: s?.id, kind: v.kind.value, at: v.at.value, ai: v.ai.value, days: [...f.querySelectorAll('[name=days]:checked')].map((c) => c.value), enabled: s ? s.enabled !== false : true, onlyTrouble: v.onlyTrouble.checked, text: v.text.value, project: v.project.value || undefined })) d.close(); };
}
