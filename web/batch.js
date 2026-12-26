// A list of work in one go (src/batch.js): write it down, LocalDeck splits it
// over the computers, and everything that needs a yes comes back to this page.
// A list lives on the computer it was written on; the lists of all linked ones
// show here, and a button acts where the list is.
import { $, S, html, raw, ago, toast, api, dialog, set } from './app.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { md } from './md.js';
import { paint } from './projects.js';
import { fold } from './pages.js';
import { howBtn } from './guide.js';
import { at, link, post, rowsNow } from './all.js';
import { AI_NAME, PH, codeWord, isReady, loadAgents, stepWord } from './agents.js';

const KEEP = 'ld-batch'; const blank = (o = {}) => ({ text: '', p: '', on: 'auto', ...o }); const MAX = 30;
const W = { list: null, rows: null, ai: '', notes: {}, busy: '', n: 0 };
const store = () => { try { localStorage.setItem(KEEP, JSON.stringify(W.rows.filter((r) => r.text.trim()))); } catch { /* private window */ } };
const rowsKept = () => { try { const l = JSON.parse(localStorage.getItem(KEEP) || '[]'); return Array.isArray(l) ? l.filter((r) => typeof r?.text === 'string').slice(0, MAX) : []; } catch { return []; } };
const has = (k) => t(k) !== k;
const word = (r) => (has(`bq_e_${r?.code}`) ? t(`bq_e_${r.code}`) : codeWord(r || {}));

// every project once: one that sits on several computers can go to any of them
function places() {
  const m = new Map(); for (const r of rowsNow()) for (const p of r.projects || []) { const v = p.key ? `k|${p.key}` : `p|${r.name}|${p.id}`; if (!m.has(v)) m.set(v, { v, name: p.name, on: [] }); m.get(v).on.push(r.name); }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const split = (s) => s.split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-*•]|\d{1,2}[.)、])\s*(?:\[[ x]\]\s*)?/, '').trim()).filter(Boolean);

export const batchSkeleton = () => html`<section class="glass card calm"><h2>${t('bq_t')}<span class="spacer"></span>${howBtn('batch')}</h2><p class="muted bq-s">${t('bq_s')}</p><form id="bqForm" class="load"></form></section><div class="stack" id="bqList"></div>`;
function form(focus = -1) {
  const el = $('#bqForm'); if (!el || !W.rows || !rowsNow().length) return; el.classList.remove('load'); const l = places(); const many = l.filter((p) => p.on.length > 1); const one = l.filter((p) => p.on.length < 2); const names = rowsNow().map((r) => r.name); const tools = (S.ag?.tools || []).filter(isReady); W.ai = tools.some((x) => x.id === W.ai) ? W.ai : tools.find((x) => x.id === 'claude')?.id || tools[0]?.id || 'claude';
  const opt = (p, cur) => html`<option value="${p.v}" ${p.v === cur ? raw('selected') : ''}>${p.name}${p.on.length < 2 ? ` · ${p.on[0]}` : ''}</option>`; const on = (r) => l.find((p) => p.v === r.p)?.on || names;
  set(el, html`${W.rows.map((r, i) => html`<div class="bq-r"><span class="bq-n num" aria-hidden="true">${i + 1}</span><textarea rows="1" maxlength="4000" data-bqt="${i}" placeholder="${t(i ? 'bq_ph_more' : 'bq_ph')}" aria-label="${t('bq_one', { n: i + 1 })}">${r.text}</textarea>
      <select data-bqp="${i}" aria-label="${t('project')}"><option value="">${t('bq_which')}</option>${many.length ? html`<optgroup label="${t('bq_many')}">${many.map((p) => opt(p, r.p))}</optgroup>` : ''}${one.length ? html`<optgroup label="${t('bq_one_pc')}">${one.map((p) => opt(p, r.p))}</optgroup>` : ''}</select>
      <select data-bqo="${i}" aria-label="${t('pl_where')}"><option value="auto">${t('pl_auto')}</option>${on(r).map((n) => html`<option value="${n}" ${n === r.on ? raw('selected') : ''}>${n}</option>`)}</select>
      <button type="button" class="btn sm" data-bqx="${i}" aria-label="${t('bq_x', { n: i + 1 })}">✕</button></div>`)}
    <div class="hand-b"><button type="button" class="btn" data-bqadd>${icon('plus')} ${t('bq_add')}</button><button type="button" class="btn" data-bqtodo>${icon('check')} ${t('bq_todo')}</button><span class="grow"></span>${tools.length ? html`<select name="ai" aria-label="${t('who_does')}">${tools.map((x) => html`<option value="${x.id}" ${x.id === W.ai ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}<button class="btn primary" ${W.busy ? raw('disabled') : ''}>${t('bq_go')}</button></div>
    <p class="muted bq-f">${icon('shield')} ${t('bq_safe')}</p>`);
  el.querySelectorAll('textarea').forEach(grow); if (focus >= 0) el.querySelector(`[data-bqt="${focus}"]`)?.focus();
}
const grow = (x) => { x.style.height = 'auto'; x.style.height = `${Math.min(x.scrollHeight + 2, 220)}px`; };

export function batchBind() {
  const el = $('#bqForm'); if (!el) return; if (!W.rows) { W.rows = rowsKept(); if (!W.rows.length) W.rows = [blank()]; }
  el.oninput = (e) => { const i = e.target.dataset.bqt; if (i === undefined) return; W.rows[i].text = e.target.value; grow(e.target); store(); };
  el.onchange = (e) => { const d = e.target.dataset; if (e.target.name === 'ai') W.ai = e.target.value; else if (d.bqp !== undefined) { const r = W.rows[d.bqp]; r.p = e.target.value; r.on = 'auto'; form(); el.querySelector(`[data-bqp="${d.bqp}"]`)?.focus(); } else if (d.bqo !== undefined) W.rows[d.bqo].on = e.target.value; store(); };
  // one line, one piece: Enter starts the next, a pasted list becomes several
  el.onkeydown = (e) => { const i = Number(e.target.dataset.bqt); if (e.target.dataset.bqt === undefined || e.key !== 'Enter' || e.shiftKey || e.isComposing) return; e.preventDefault(); if (e.ctrlKey || e.metaKey) return el.requestSubmit(); if (W.rows[i].text.trim()) insert(i + 1, [blank({ p: W.rows[i].p, on: W.rows[i].on })]); };
  el.onpaste = (e) => { const i = Number(e.target.dataset.bqt); if (e.target.dataset.bqt === undefined) return; const l = split(e.clipboardData?.getData('text') || ''); if (l.length < 2) return; e.preventDefault(); const r = W.rows[i]; const free = !r.text.trim(); insert(i + (free ? 0 : 1), l.map((text) => blank({ text, p: r.p, on: r.on })), free ? 1 : 0); };
  el.onsubmit = (e) => { e.preventDefault(); give(); }; form(); batchLoad(); if (!S.ag) loadAgents().then(() => { if (!el.contains(document.activeElement)) form(); });
}
function insert(i, l, drop = 0) { W.rows.splice(i, drop, ...l.slice(0, MAX - W.rows.length + drop)); store(); form(Math.min(i + l.length - 1, W.rows.length - 1)); }
async function give() {
  const l = W.rows.filter((r) => r.text.trim()); if (!l.length) return $('#bqForm textarea')?.focus(); const miss = W.rows.findIndex((r) => r.text.trim() && !r.p); if (miss >= 0) { toast(`✕ ${t('bq_no_p', { n: miss + 1 })}`, 6000); return $(`[data-bqp="${miss}"]`)?.focus(); } if (S.demo) return toast(t('link_demo'));
  const names = new Map(places().map((p) => [p.v, p.name])); const items = l.map((r) => { const [k, a, b] = r.p.startsWith('k|') ? ['k', r.p.slice(2)] : r.p.split('|'); return { text: r.text.trim(), name: names.get(r.p) || '', on: r.on, ...(k === 'k' ? { key: a } : { c: a, pid: b }), ...(r.todo ? { todo: r.todo } : {}) }; });
  W.busy = 'give'; form(); const r = await post('', '/api/batch', { items, ai: W.ai, lang: getLang() }); W.busy = ''; if (!r.ok) { form(); return toast(`✕ ${word(r.data)}`, 7000); }
  W.rows = [blank()]; store(); form(); toast(`✓ ${t('bq_given_ok', { n: items.length })}`); await batchLoad(); $('#bqList')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
async function fromTodos() {
  const l = rowsNow().filter((r) => r.ok).flatMap((r) => (r.todos || []).map((x) => ({ r, x }))).filter(({ r, x }) => r.projects?.some((p) => p.id === x.pid) && !W.rows.some((y) => y.todo?.id === x.id)); if (!l.length) return toast(t('bq_todo_none'), 5000);
  const picked = new Set(); const yes = dialog(html`<h3>${t('bq_todo')}</h3><p class="muted">${t('bq_todo_s')}</p><div class="bq-p">${l.map(({ r, x }, i) => html`<label><input type="checkbox" class="cb" data-bqpick="${i}"><span class="grow">${x.text}<small>${x.project} · ${r.name}</small></span></label>`)}</div>`, [{ label: t('cancel'), value: false }, { label: t('bq_todo_go'), value: true, cls: 'primary' }]);
  document.querySelectorAll('[data-bqpick]').forEach((c) => { c.onchange = () => (c.checked ? picked.add(+c.dataset.bqpick) : picked.delete(+c.dataset.bqpick)); }); if (!await yes || !picked.size) return;
  const add = [...picked].sort((a, b) => a - b).map((i) => { const { r, x } = l[i]; const p = r.projects.find((y) => y.id === x.pid); return blank({ text: x.text, p: p.key ? `k|${p.key}` : `p|${r.name}|${p.id}`, todo: { c: r.name, pid: x.pid, id: x.id } }); }); const empty = W.rows.length === 1 && !W.rows[0].text.trim(); insert(empty ? 0 : W.rows.length, add, empty ? 1 : 0);
}

// ---------- the lists ----------
export async function batchLoad() {
  const n = ++W.n; const l = await Promise.all(rowsNow().filter((r) => r.ok && (r.here || !S.demo)).map(async (r) => { const x = r.here ? await api('/api/batch') : await fetch(`${at(r)}/api/batch`, { credentials: 'same-origin' }).then(async (y) => ({ ok: y.ok, data: await y.json() })).catch(() => ({ ok: false })); return x.ok ? (x.data.list || []).map((b) => ({ ...b, c: r.name, here: r.here })) : []; }));
  if (n !== W.n) return; W.list = l.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); batchView();
}
export const batchPush = () => { if ($('#bqList')) batchLoad(); };
const nOf = (b, ...p) => b.items.filter((x) => p.includes(x.phase)).length; const clock = (ms) => new Date(ms).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
export function batchView() {
  if ($('#bqForm.load')) form(); const el = $('#bqList'); if (!el || !W.list) return;
  paint(el, W.list.map((b) => {
    const you = nOf(b, 'plan', 'answer', 'review'); const plans = b.items.filter((x) => x.phase === 'plan' && x.can === true).length; const rev = nOf(b, 'review'); const run = nOf(b, 'waiting', 'looking', 'changing'); const btn = (op, k, n, cls = '') => html`<button class="btn ${cls}" data-bq="${op}" data-b="${b.id}" data-c="${b.c}" ${W.busy ? raw('disabled') : ''}>${t(k, { n })}</button>`;
    return html`<section class="glass card calm bq"><header class="bq-h"><div class="grow"><h2>${t('bq_n', { n: b.items.length })}</h2><p class="muted">${[ago(b.at), b.here ? '' : t('bq_from', { x: b.c }), AI_NAME[b.ai] || b.ai].filter(Boolean).join(' · ')}</p></div><span class="phase ${{ working: 'run', yours: 'you', over: 'done' }[b.stage]}">${t(`bq_st_${b.stage}`, { n: you })}</span></header>
      <div class="bq-bar" role="img" aria-label="${t('bq_bar', { a: b.items.length - run - you, n: b.items.length })}">${b.items.map((x) => html`<i class="${x.phase === 'waiting' ? 'wait' : PH[x.phase] || 'off'}"></i>`)}</div>
      ${b.items.map((x) => item(b, x, x === b.items.find((y) => PH[y.phase] === 'you')))}
      <div class="hand-b">${plans > 1 ? btn('approve', 'bq_all_ok', plans, 'primary') : ''}${rev > 1 ? btn('take', 'bq_all_take', rev, 'primary') : ''}<span class="grow"></span>${run ? btn('stop', 'bq_all_stop', run) : ''}${run ? '' : btn('remove', 'bq_forget', 0)}</div></section>`;
  }));
}
function item(b, x, first = false) {
  const c = x.at?.c || ''; const act = (op, k, cls = '') => html`<button class="btn ${cls}" data-bq="${op}" data-b="${b.id}" data-i="${x.id}" data-c="${b.c}" ${W.busy ? raw('disabled') : ''}>${t(k)}</button>`; const acts = (...l) => html`<div class="hand-b">${l}</div>`; const row = rowsNow().find((r) => r.name === c); const quiet = x.silent && ['looking', 'changing', 'plan', 'answer', 'review'].includes(x.phase);
  const why = x.phase === 'waiting' ? (x.why === 'quota' && x.until ? t('bq_w_quota_at', { x: clock(x.until) }) : t(`bq_w_${x.why || 'soon'}`, { x: x.on === 'auto' ? x.c : x.on })) : quiet ? t('bq_quiet', { x: c }) : x.step && PH[x.phase] === 'run' ? stepWord(x.step) : t(`bq_p_${x.phase}`);
  const plan = x.plan ? html`<div class="md">${raw(md(x.plan))}</div>${x.cut ? html`<p class="warnline">${icon('alert')} ${t('job_cut')}</p>` : ''}` : ''; const did = x.did ? html`<div class="md">${raw(md(x.did))}</div>` : ''; const full = row && x.at ? html`<a class="btn" href="${link(row, `ai/job/${x.at.job}`)}">${t('bq_see', { n: x.files })}</a>` : '';
  const body = { waiting: () => acts(act('stop', 'bq_cancel')), looking: () => acts(act('stop', 'bq_stop')), changing: () => acts(act('stop', 'bq_stop')),
    plan: () => html`${plan}${x.can === true ? html`<textarea rows="2" maxlength="2000" data-bqnote="${x.id}" placeholder="${t('plan_notes')}" aria-label="${t('plan_notes')}">${W.notes[x.id] || ''}</textarea>` : html`<p class="muted">${codeWord({ code: x.can })}</p>`}${acts(act('close', 'bq_close'), html`<span class="grow"></span>`, x.can === true ? act('approve', 'bq_ok', 'primary') : '')}`,
    answer: () => html`${plan}${acts(act('close', 'bq_seen'))}`, review: () => html`${did}${acts(act('drop', 'rev_drop', 'danger'), html`<span class="grow"></span>`, full, act('take', 'rev_take', 'primary'))}`, taken: () => html`${did}${acts(full, act('undo', 'taken_undo'))}`, failed: () => html`<p class="warnline">${icon('alert')} ${x.error === 'gone' ? t('bq_job_gone') : word({ code: x.error, message: x.error })}</p>${acts(act('again', 'job_again'))}` }[x.phase] || (() => html`${did || plan}${acts(act('again', 'job_again'))}`);
  const line = [...(x.moved || []).map((m) => t(m.why === 'you' ? 'bq_moved_you' : 'bq_moved', { x: m.from })), x.phase !== 'waiting' && x.because === 'same' ? t('bq_same') : '', x.message && x.phase !== 'failed' ? x.message : ''].filter(Boolean);
  return fold(`bq-${x.id}`, html`<span class="bq-w">${x.text.length > 160 ? `${x.text.slice(0, 160)}…` : x.text}</span><small>${x.name}${c ? ` · ${c}` : ''} · ${why}</small>`, html`${x.text.length > 160 ? html`<p class="words">${x.text}</p>` : ''}${line.map((l) => html`<p class="muted">${l}</p>`)}${body()}${quiet && x.phase !== 'looking' && x.on === 'auto' ? html`<p class="muted">${t('bq_quiet_s', { x: c })}</p>${acts(act('move', 'bq_move'))}` : ''}`, { cls: `bq-i ${x.phase === 'waiting' ? 'wait' : PH[x.phase] || 'off'}`, start: first });
}

export const BATCH = '[data-bq],[data-bqadd],[data-bqtodo],[data-bqx]';
export async function batchClick(b) {
  const d = b.dataset; if ('bqadd' in d) { const p = W.rows.at(-1); return insert(W.rows.length, [blank(p ? { p: p.p, on: p.on } : {})]); } if ('bqtodo' in d) return fromTodos(); if (d.bqx !== undefined) { W.rows.splice(+d.bqx, 1); if (!W.rows.length) W.rows = [blank()]; store(); return form(); }
  if (S.demo) return toast(t('link_demo')); const l = W.list.find((x) => x.id === d.b); const x = l?.items.find((y) => y.id === d.i); if (!l) return; const op = d.bq; const on = l.items.filter((y) => (op === 'approve' ? y.phase === 'plan' && y.can === true : op === 'take' ? y.phase === 'review' : ['waiting', 'looking', 'changing'].includes(y.phase)));
  // everything at once, and everything that throws work away, asks first
  const q = !d.i ? { approve: ['bq_q_ok', 'bq_q_ok_s', 'primary'], take: ['bq_q_take', 'bq_q_take_s', 'primary'], stop: ['bq_q_stop', 'bq_q_stop_s', 'danger'], remove: ['bq_q_forget', 'bq_q_forget_s', 'danger'] }[op] : op === 'drop' ? ['bq_q_drop', 'bq_q_drop_s', 'danger'] : op === 'move' ? ['bq_q_move', 'bq_q_move_s', 'danger'] : op === 'stop' && x?.phase === 'changing' ? ['bq_q_stop1', 'bq_q_stop_s', 'danger'] : null;
  if (q && !await dialog(html`<h3>${t(q[0], { n: on.length, x: x?.at?.c || '' })}</h3><p class="muted">${t(q[1], { x: x?.at?.c || '' })}</p>${!d.i && op !== 'remove' ? html`<ul class="lead-l">${on.map((y) => html`<li>${y.text.slice(0, 120)} <span class="muted">${y.name}${y.at ? ` · ${y.at.c}` : ''}</span></li>`)}</ul>` : x ? html`<p>${x.text.slice(0, 200)}</p>` : ''}`, [{ label: t('cancel'), value: false }, { label: t(`bq_y_${op}`), value: true, cls: q[2] }])) return;
  const home = rowsNow().find((r) => r.name === d.c); if (!home) return toast(`✕ ${t('bq_e_peer_silent')}`); document.activeElement?.blur(); W.busy = op; batchView(); const r = await post(at(home), `/api/batch/${d.b}${d.i ? `/${d.i}` : ''}`, { op, notes: W.notes[d.i] || '' }); W.busy = ''; const bad = r.ok ? r.data.bad?.[0] : r.data;
  if (bad?.code === 'conflict') dialog(html`<h3>${t('clash_t')}</h3><p class="muted">${t('clash_s', { x: (bad.files || []).map((f) => f.path || f).join(', ') || '–' })}</p>`, [{ label: t('ok'), value: true }]); else if (bad) toast(`✕ ${word(bad)}`, 7000); else toast(`✓ ${t(`bq_d_${op}`)}`); await batchLoad();
}
document.addEventListener('input', (e) => { const k = e.target.dataset?.bqnote; if (k) W.notes[k] = e.target.value; });
