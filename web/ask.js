// The assistant. It has no page of its own: a panel slides in from the side, on
// whichever page you are, knows what you are looking at, and stays while you go
// on to other pages. Closed, it leaves nothing behind but the icon at the top.
// Ctrl+J opens and closes it; the search box (Ctrl+K) hands questions over to it.
import { $, S, html, raw, set, api, act, gb, svcName, toast } from './app.js';
import { getLang, t } from './i18n.js';
import { icon } from './icons.js';
import { md, patchFiles } from './md.js';
import { confirmRun, jobResult } from './computer.js';
import { bytes, nap } from './doing.js';
import { AI_NAME, PH, codeWord, diffs, isReady, stepWord, sureOf } from './agents.js';

const A = { info: null, chat: null, busy: false, news: false, skip: '', jobs: new Map() };
const has = (k) => t(k) !== k; const panel = () => $('#askPanel'); const isOpen = () => Boolean(panel() && !panel().hidden);
const load = () => { if (A.chat) return; try { A.chat = JSON.parse(sessionStorage.getItem('ld-chat') || '[]'); } catch { A.chat = []; } if (!Array.isArray(A.chat)) A.chat = []; for (const m of A.chat) for (const p of m.proposals || []) delete p.busy; };
const keep = () => { try { sessionStorage.setItem('ld-chat', JSON.stringify(A.chat.slice(-40))); } catch { /* private window */ } };

// ---------- what the person is looking at, in words ----------
const HOME = ['all', 'overview'];
export function whereNow(hash = location.hash, view = S.view) {
  const [, a] = hash.split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); const page = t(HOME.includes(view) ? (view === 'all' ? 'all_t' : 'nav_home') : view === 'gpu' ? 'nav_gpu' : view); let at = '';
  if (view === 'projects' && a) at = S.projects.find((p) => p.id === a)?.name || a; else if (view === 'models' && a) at = hash.split('/').slice(1).map(decodeURIComponent).join('/'); else if (view === 'computer' && a && has(`pc_${a}`)) at = t(`pc_${a}`); else if (view === 'overview' && a) at = partName(a); else if (['services', 'gpu'].includes(view) && a) at = S.cfg.services.find((s) => s.id === a)?.name || (a === '_other' ? t('other') : a); else if (view === 'ai' && a && has(`ai_tab_${a}`)) at = t(`ai_tab_${a}`);
  return at ? `${page} › ${at}` : page;
}
export const partName = (id) => (/^disk\d$/.test(id) ? `${t('disk')} ${S.st?.disks?.[Number(id.slice(4))]?.name || ''}`.trim() : id === 'cpu' ? 'CPU' : id === 'gpu' ? t('nav_gpu') : id === 'ram' ? t('ram') : id);
// a project that is open: the assistant may read its files to answer
const openProject = () => { const [v, a] = location.hash.replace(/^#/, '').split('/'); return v === 'projects' && a && S.projects.some((p) => p.id === decodeURIComponent(a)) ? decodeURIComponent(a) : ''; };
const START = { gpu: 'gpu', models: 'gpu', services: 'svc', projects: 'pj', computer: 'pc' };

// ---------- drawing ----------
function draw() {
  const el = panel(); if (!el || el.hidden) return; const on = A.info?.available; const where = whereNow(); const box = el.querySelector('.ak-b');
  set(el.querySelector('.ak-w'), where === A.skip ? '' : html`<span class="ak-c">${icon('eye')}${where}<button type="button" class="x" data-ak="skip" title="${t('ak_skip')}" aria-label="${t('ak_skip')}">✕</button></span>`);
  el.querySelector('.ak-m').textContent = on ? (A.info.provider === 'ollama' ? A.info.model : A.info.provider) || '' : ''; el.querySelector('[data-ak="new"]').hidden = !A.chat.length;
  // who answers: the AI tools one is signed in to, the local model, or a key, which is set up in the settings
  if (A.info && (!on || A.who)) { const now = A.info.provider; const l = [...(A.tools || []).map((x) => [`tool:${x.id}`, x.name || AI_NAME[x.id], t('ak_plan'), x.name === now]), ...(A.info.local || now === 'ollama' ? [['ollama', A.info.local || A.info.model || 'Ollama', t('ak_local'), now === 'ollama']] : [])];
    return set(box, html`<div class="ak-0"><b>${t(on ? 'ak_who' : 'ak_off')}</b><p>${!on && A.info.why && has(`ak_e_${A.info.why}`) ? `${t(`ak_e_${A.info.why}`, { x: A.info.provider === 'ollama' ? 'Ollama' : A.info.provider })} ` : ''}${t(on || l.length ? 'ak_who_s' : 'ak_off_s')}</p><div class="ak-q">${l.map(([id, name, note, cur]) => html`<button type="button" data-ak="use" data-with="${id}" class="${cur ? 'on' : ''}" aria-pressed="${cur ? 'true' : 'false'}"><b>${name}</b><span>${note}</span></button>`)}<a href="#settings"><b>${t('ak_key')}</b><span>${t('ak_key_s')}</span></a></div>${on ? html`<button type="button" class="btn mt" data-ak="who">${t('ak_back')}</button>` : ''}</div>`); }
  if (!A.chat.length) { const k = openProject() ? 'one' : START[S.view] || 'home'; return set(box, html`<div class="ak-0"><b>${t('ak_hi')}</b><p>${t('ak_hi_s')}</p><div class="ak-q">${[1, 2, 3].map((i) => html`<button type="button" data-ask="${t(`ak_${k}${i}`)}">${t(`ak_${k}${i}`)}</button>`)}</div></div>`); }
  set(box, A.chat.map((m, i) => (m.role === 'user' ? html`<div class="ak-u">${m.content}</div>` : html`<div class="ak-a ${m.bad ? 'bad' : ''}">${m.bad ? html`<p>${m.content}</p>${m.more ? html`<small>${m.more}</small>` : ''}<div class="row"><button type="button" class="btn sm" data-ak="again">${t('ak_again')}</button><button type="button" class="btn sm" data-ak="who">${t('ak_other')}</button></div>` : html`<div class="md">${raw(md(m.content))}</div>`}
    ${(m.proposals || []).map((p, k) => (p.change ? html`<div class="ak-p ak-f1" data-card="${i}:${k}">${card(p, `${i}:${k}`)}</div>` : ''))}
    ${m.proposals?.some((p) => p.chore) ? html`<div class="ak-p ak-do" data-chores="${i}">${chores(m, i)}</div>` : ''}
    ${m.proposals?.some((p) => !p.change && !p.chore) ? html`<div class="ak-p"><p>${t('proposed')}</p>${m.proposals.map((p, k) => p.change || p.chore ? '' : html`<div><button type="button" class="btn sm" data-prop="${i}:${k}">${has(p.action) ? t(p.action) : p.action} ${svcName(p.service)}</button>${p.why ? html`<span>${p.why}</span>` : ''}</div>`)}</div>` : ''}</div>`)).concat(A.busy ? [html`<div class="ak-a wait"><span class="spin"></span> ${t('ak_wait')}</div>`] : []));
  // an answer is read from its beginning: what was asked stays at the top
  const asked = A.busy || A.chat.at(-1).role === 'user' ? null : [...box.querySelectorAll('.ak-u')].at(-1); box.scrollTop = asked ? box.scrollTop + asked.getBoundingClientRect().top - box.getBoundingClientRect().top - 12 : box.scrollHeight; for (const m of A.chat) for (const p of m.proposals || []) if (p.job && !A.jobs.has(p.job)) follow(p.job);
}

// ---------- things to do about this computer ----------
// One card for everything the assistant suggests, a part for each kind. A button
// opens the same question as on the Computer page, which lists exactly what
// would happen; what came of it is written in place of the button.
const CH = { clean: 'broom', 'empty-bin': 'trash', trash: 'trash', close: 'stop', 'startup-off': 'power', 'startup-on': 'power', update: 'refresh', backup: 'folder', sleep: 'power', restart: 'power', shutdown: 'power' };
const GO = { clean: 'clean_now', 'empty-bin': 'empty_bin', trash: 'to_trash', close: 'end_app', 'startup-off': 'turn_off', 'startup-on': 'turn_on', update: 'update_now', backup: 'copy_now', sleep: 'pw_sleep', restart: 'pw_restart', shutdown: 'pw_shutdown' };
const ck = (c) => c.replace(/-/g, '_'); const left = (p) => (p.items || []).filter((x) => !x.off);
const sized = (p) => (p.items ? left(p).reduce((a, x) => a + (x.bytes || 0), 0) : p.bytes || 0);
function chores(m, i) {
  const by = new Map(); m.proposals.forEach((p, k) => { if (p.chore) by.set(p.chore, [...(by.get(p.chore) || []), { p, at: `${i}:${k}` }]); });
  const go = ({ p, at }, x = '') => (p.res ? html`<span class="ch-ok">${icon('check')}${p.res.freed ? t('freed', { x: bytes(p.res.freed) }) : t(`ch_ok_${ck(p.chore)}`)}</span>` : html`<button type="button" class="btn sm ${p.items ? 'primary' : ''}" data-chore="${at}" ${p.busy || (p.items && !left(p).length) ? raw('disabled') : ''}>${p.busy ? html`<span class="spin"></span>` : ''}${t(GO[p.chore])}${x ? ` ${x}` : ''}</button>`);
  const part = ([c, l]) => { const p0 = l[0].p; const why = [...new Set(l.map(({ p }) => p.why).filter(Boolean))]; const time = p0.minutes ? { n: p0.minutes } : {};
    return html`<section><p class="af-h">${icon(CH[c])}<b>${t(`ch_${ck(c)}`, time)}</b></p>${why.map((w) => html`<small>${w}</small>`)}${p0.items
      ? l.map(({ p, at }) => html`<div class="ch-l">${p.items.map((x, n) => html`<label><input type="checkbox" class="cb" data-item="${at}:${n}" ${x.off ? '' : raw('checked')} ${p.res || p.busy ? raw('disabled') : ''}><span class="ellipsis" title="${x.path || ''}">${x.id ? t(`cl_${x.id}`) : x.name}</span><span class="num">${x.bytes ? bytes(x.bytes) : x.to ? `${x.from} → ${x.to}` : ''}</span></label>`)}</div><div class="ch-g">${go({ p, at }, sized(p) ? bytes(sized(p)) : '')}</div>`)
      : html`<div class="ch-l">${l.map((y) => html`<div class="ch-r"><span class="ellipsis">${y.p.name || ''}</span><span class="num">${y.p.mb ? gb(y.p.mb) : y.p.bytes ? bytes(y.p.bytes) : ''}</span>${go(y)}</div>`)}</div>`}</section>`; };
  return html`${[...by].map(part)}${m.proposals.some((p) => p.chore && !p.res) ? html`<small>${t('ch_s')}</small>` : ''}`;
}
const redrawChores = (at) => { const i = at.split(':')[0]; const el = panel()?.querySelector(`[data-chores="${i}"]`); if (el) set(el, chores(A.chat[i], i)); };
async function doChore(at) {
  const p = cardOf(at); if (!p || p.busy || p.res) return; const params = { ...p.params }; if (p.items) { if (params.ids) params.ids = params.ids.filter((_, n) => !p.items[n].off); else params.paths = params.paths.filter((_, n) => !p.items[n].off); }
  p.busy = true; redrawChores(at); const r = await confirmRun(p.kind, params).catch(() => null); let j = null;
  // it may go on behind the page; the card waits for it
  if (r?.job) for (let n = 0; n < 900; n++) { const l = (await api('/api/computer/jobs').catch(() => null))?.data; j = Array.isArray(l) ? l.find((x) => x.id === r.job) : j; if (!j || j.status !== 'running') break; await nap(1500); }
  delete p.busy; if (r && (!r.job || j?.status === 'done')) p.res = { freed: j?.result?.freed || 0 }; else if (j?.status === 'failed') toast(`✕ ${jobResult(j)}`, 7000); keep(); redrawChores(at);
}

// ---------- files the assistant changes ----------
// One card from the suggestion to the finished change. The work is an ordinary
// job (src/agents/jobs.js): done in a copy, shown here, then put in or thrown away.
function card(p, at) {
  const who = AI_NAME[p.ai] || p.ai; const x = p.job ? A.jobs.get(p.job) : null; const btn = (op, k, cls = '') => html`<button type="button" class="btn sm ${cls}" data-af="${op}" data-at="${at}" ${p.busy ? raw('disabled') : ''}>${t(k)}</button>`;
  const head = (w, ic = 'code') => html`<p class="af-h">${ic === 'spin' ? html`<span class="spin"></span>` : icon(ic)}<b>${w}</b></p>`; const full = p.job ? html`<a class="plainlink" href="#ai/job/${p.job}">${t('af_full')}</a>` : '';
  if (!p.job) return html`${head(t('af_t', { x: p.name }))}<p class="af-w">${p.what}</p><div>${btn('show', 'af_show', 'primary')}${btn('put', 'af_put')}</div><small>${t('af_s', { x: who })}</small>`;
  if (!x) return head(t('af_t', { x: p.name }), 'spin'); if (x.gone) return html`${head(t('af_t', { x: p.name }))}<p>${t('job_gone')}</p>`;
  const j = x.job; const C = j.change; const kind = PH[j.phase]; const clash = (j.message || '').match(/^(undo-)?conflict:(.*)$/);
  if (kind === 'run') { const s = C?.steps?.filter((y) => y.kind !== 'say').slice(-4) || []; return html`${head(t(C?.state === 'queued' ? 'job_queued' : 'af_run', { x: p.name }), 'spin')}<ol class="af-steps">${s.map((y) => html`<li class="ellipsis">${stepWord(y)}</li>`)}</ol><div>${btn('stop', 'stop')}${full}</div>`; }
  const files = x.patch?.length ? diffs(x.patch, C.files, 0) : ''; const said = C?.answer ? html`<div class="md">${raw(md(C.answer))}</div>` : ''; const warn = clash ? html`<p class="warnline">${icon('alert')} ${t(clash[1] ? 'clash_undo' : 'clash_t')} ${t('clash_s', { x: clash[2] || '–' })}</p>` : j.message ? html`<p class="warnline">${icon('alert')} ${j.message}</p>` : '';
  if (j.phase === 'review') return html`${head(t('af_done', { n: C.files.length }), 'eye')}${j.held ? html`<p>${t(`af_held_${j.held}`)}</p>` : ''}${said}${files}${warn}<div>${btn('take', 'rev_take', 'primary')}${btn('drop', 'rev_drop')}${full}</div>`;
  if (j.phase === 'taken') return html`${head(t('taken_t', { x: p.name }), 'check')}${said}${files}${warn}<div>${btn('undo', 'taken_undo')}${full}</div>`;
  return html`${head(t(`ph_${j.phase}`), kind === 'bad' ? 'alert' : kind === 'done' ? 'check' : 'stop')}${kind === 'bad' ? html`<p>${codeWord({ message: C?.error || '' })}</p>` : j.phase === 'nochange' ? said : ''}<div>${btn('anew', 'ak_again')}${full}</div>`;
}
const cardOf = (at) => { const [i, k] = at.split(':').map(Number); return A.chat[i]?.proposals?.[k]; };
function redraw(id) {
  if (!isOpen()) return; const box = panel().querySelector('.ak-b'); const low = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  for (const el of box.querySelectorAll('[data-card]')) { const p = cardOf(el.dataset.card); if (p && (!id || p.job === id)) set(el, card(p, el.dataset.card)); } if (low) box.scrollTop = box.scrollHeight;
}
async function follow(id) {
  if (!A.jobs.has(id)) A.jobs.set(id, null); const r = await api(`/api/agents/jobs/${id}${isOpen() ? '' : '?peek=1'}`).catch(() => null); if (!r) return; if (!r.ok) { A.jobs.set(id, { gone: true }); return redraw(id); }
  const was = A.jobs.get(id); if (was?.job && was.job.rev > r.data.rev) return; const x = { job: r.data, patch: was?.patch || null };
  if (r.data.change?.hasPatch && !x.patch) { const d = await api(`/api/agents/jobs/${id}/patch`).catch(() => null); if (d?.ok) x.patch = patchFiles(d.data.patch); } if (!r.data.change?.hasPatch) x.patch = null;
  A.jobs.set(id, x); redraw(id); if (was?.job && PH[was.job.phase] === 'run' && PH[r.data.phase] !== 'run' && !isOpen()) { A.news = true; dot(); }
}
export function askPush(brief) { load(); for (const b of brief?.jobs || []) if (A.jobs.has(b.id) && b.rev !== A.jobs.get(b.id)?.job?.rev) follow(b.id); }
async function change(op, at) {
  const p = cardOf(at); if (!p || p.busy) return; const j = p.job && A.jobs.get(p.job)?.job; if (op === 'anew') { delete p.job; keep(); return redraw(); }
  if (j && !(op === 'take' && !j.change.files.some((f) => f.kind === 'deleted')) && !await sureOf(j, op)) return; p.busy = true; redraw();
  const start = op === 'show' || op === 'put'; const r = await api(start ? '/api/agents/jobs' : `/api/agents/jobs/${p.job}/${op}`, { method: 'POST', body: start ? { kind: 'ask', text: p.what, project: p.project, ai: p.ai, lang: getLang(), now: true, put: op === 'put' } : {} }).catch((e) => ({ ok: false, data: { message: e.message } })); delete p.busy;
  if (!r.ok && r.data.code !== 'conflict') toast(`✕ ${codeWord(r.data)}`, 7000); if (start && r.ok) p.job = r.data.id; keep(); redraw(); if (p.job) follow(p.job);
}
const dot = () => { document.documentElement.classList.toggle('asking', isOpen()); const b = $('#askBtn'); if (b) { b.classList.toggle('busy', A.busy && !isOpen()); b.classList.toggle('news', A.news); b.setAttribute('aria-expanded', String(isOpen())); } };
export const askTick = () => { if (isOpen()) { const w = panel().querySelector('.ak-w'); const now = whereNow(); if (now !== w.dataset.now) { w.dataset.now = now; A.skip = ''; draw(); } } dot(); };

// ---------- open, close, ask ----------
export async function openAsk(question = '') {
  load(); let el = panel(); if ($('#lookPanel')) $('#lookPanel').hidden = true;
  if (!el) {
    el = document.createElement('aside'); el.id = 'askPanel'; el.className = 'drawer ask'; document.body.append(el); el.onclick = click; el.onchange = (e) => { const v = e.target.dataset?.item; if (!v) return; const [i, k, n] = v.split(':'); A.chat[i].proposals[k].items[n].off = !e.target.checked; keep(); redrawChores(v); panel().querySelector(`[data-item="${v}"]`)?.focus({ preventScroll: true }); };
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAsk(); } });
  }
  if (el.hidden || !el.childElementCount || el.dataset.lang !== t('assistant')) {
    el.dataset.lang = t('assistant'); el.setAttribute('aria-label', t('assistant')); set(el, html`<header><b>${icon('spark')}${t('assistant')}</b><button type="button" class="ak-m" data-ak="who" title="${t('ak_who')}"></button><button type="button" class="btn sm" data-ak="new" title="${t('ak_new')}" aria-label="${t('ak_new')}">${icon('plus')}</button><button type="button" class="btn sm" data-ak="close" title="${t('close')} (Esc)" aria-label="${t('close')}">✕</button></header><div class="ak-b" aria-live="polite"></div><form class="ak-f"><div class="ak-w"></div><div class="ak-i"><textarea rows="1" placeholder="${t('ak_ph')}" aria-label="${t('ak_ph')}"></textarea><button class="btn primary" aria-label="${t('send')}">${icon('up')}</button></div></form>`);
    const f = el.querySelector('form'); const i = f.querySelector('textarea'); const grow = () => { i.style.height = 'auto'; i.style.height = `${Math.min(160, i.scrollHeight + 2)}px`; }; i.oninput = grow;
    i.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } }; f.onsubmit = (e) => { e.preventDefault(); const q = i.value.trim(); if (!q || A.busy) return; i.value = ''; grow(); send(q); };
  }
  el.hidden = false; A.news = false; draw(); dot(); if (!matchMedia('(pointer: coarse)').matches || question) el.querySelector('textarea').focus({ preventScroll: true });
  if (!A.info || !A.info.available) { const r = await api('/api/assistant/info').catch(() => null); A.info = r?.ok ? r.data : { available: false }; draw(); if (!A.info.available) await choices(); }
  if (question && A.info.available && !A.busy) send(question); else if (question) el.querySelector('textarea').value = question;
}
export function closeAsk() { const el = panel(); if (!el || el.hidden) return; el.hidden = true; dot(); $('#askBtn')?.focus({ preventScroll: true }); }
export const toggleAsk = () => (isOpen() ? closeAsk() : openAsk());
async function send(q) {
  const where = whereNow(); A.who = false; A.chat = A.chat.filter((m) => !m.bad); if (q) A.chat.push({ role: 'user', content: q }); A.busy = true; draw(); dot();
  const r = await api('/api/assistant', { method: 'POST', body: { messages: A.chat.map(({ role, content }) => ({ role, content })), where: where === A.skip ? '' : where, project: where === A.skip ? '' : openProject() } }).catch((e) => ({ ok: false, data: { error: e.message } })); A.busy = false;
  const bad = !r.ok || r.data.error; const why = r.data.code || (r.status === 503 ? 'none' : ''); const f = r.data.more || {}; const said = has(`ak_e_${why}`) ? t(`ak_e_${why}`, { x: A.info?.provider === 'ollama' ? 'Ollama' : A.info?.provider || '', m: f.model || '', a: gb(f.needMB), b: gb(f.freeMB) }) : ''; A.chat.push(bad ? { role: 'assistant', bad: true, content: said || t('ak_e_failed'), more: why === 'gpu_short' ? '' : String(r.data.error || r.status || '').slice(0, 260) } : { role: 'assistant', content: r.data.reply || t('ak_empty'), proposals: r.data.proposals || [] }); keep(); if (!isOpen()) A.news = true; draw(); dot();
}
// asked again each time: what could not be reached a moment ago may be there now
async function choices() { const a = await api('/api/agents').catch(() => null); if (a?.ok) A.tools = a.data.tools.filter(isReady); draw(); }
// another one answers from now on; only ever on this click, because it may count towards a plan
async function use(b) {
  b.disabled = true; const r = await api('/api/settings', { method: 'POST', body: { ai: { provider: b.dataset.with } } }); if (!r.ok) { b.disabled = false; return toast(`✕ ${r.data.error}`, 6000); }
  const x = await api('/api/assistant/info').catch(() => null); A.info = x?.ok ? x.data : { available: false }; A.who = false; draw(); const i = panel().querySelector('textarea'); if (A.info.available && i.value.trim()) panel().querySelector('form').requestSubmit(); else i.focus();
}
function click(e) {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.af) return change(d.af, d.at); if (d.chore) return doChore(d.chore); if (d.ask) return send(d.ask); if (d.prop) { const [i, k] = d.prop.split(':').map(Number); const p = A.chat[i]?.proposals?.[k]; return p && act(p.service, p.action); }
  if (d.ak === 'use') return use(b); if (d.ak === 'who') { A.who = !A.who; draw(); return A.who && choices(); } if (d.ak === 'close') closeAsk(); else if (d.ak === 'new') { A.chat = []; keep(); draw(); panel().querySelector('textarea').focus(); } else if (d.ak === 'skip') { A.skip = whereNow(); draw(); } else if (d.ak === 'again') send('');
}
document.addEventListener('keydown', (e) => { if (S.cfg && e.key.toLowerCase() === 'j' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) { e.preventDefault(); toggleAsk(); } });
