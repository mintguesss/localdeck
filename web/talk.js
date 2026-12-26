// Conversations: which ones are open, one click to get back to one, and work
// written down for them that goes out once the subscription has room again.
// Left: the conversations. Right: what is waiting for them. On top: whether
// anything can be sent right now.
import { t, getLang } from './i18n.js';
import { $, S, html, raw, ago, toast, api, dialog } from './app.js';
import { fold } from './pages.js';
import { homeOf, paint } from './projects.js';
import { icon } from './icons.js';
import { md } from './md.js';
import { cmdBox } from './agent-tools.js';
import { rig } from './scene.js';
import { days } from './pictures.js';
import { AI_NAME, aiBar, codeWord, isReady, lasted, loadAgents, stepWord } from './agents.js';

const W = { to: '', text: '', can: '', auto: true, edit: null, wide: new Set(), read: new Set() }; // what this page remembers
const get = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }; const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const LOOK = { desktop: 'chat', 'VS Code': 'code', terminal: 'terminal', background: 'server', script: 'part' };
const zhJoin = (l) => l.filter(Boolean).join(' · ');

// ---------- names and times ----------
export const placeName = (s) => { const p = S.projects.find((x) => x.id === s.project); return p ? homeOf(p.name) || p.name : s.folder; };
export const titleOf = (s) => s.title || placeName(s);
const near = (s) => { const p = placeName(s); return !s.title || p === s.title || /^scratch-\d{4}-\d\d-\d\d-/.test(p) ? '' : p; }; // the desktop app's own folders say nothing
const at = (w) => (w ? t(`at_${w.replace(/ /g, '_').toLowerCase()}`) : '');
const clock = (ms) => { const d = new Date(ms); const o = { hour: '2-digit', minute: '2-digit', hour12: false }; return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(getLang(), o) : d.toLocaleString(getLang(), { weekday: 'short', ...o }); };
const span = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? t('d_min', { n: m }) : m < 2880 ? `${t('d_hour', { n: Math.floor(m / 60) })}${m % 60 ? ` ${t('d_min', { n: m % 60 })}` : ''}` : t('d_day', { n: Math.round(m / 1440) }); };
const mixed = () => new Set((S.ag?.sessions || []).map((s) => s.ai)).size > 1;

// ---------- going there ----------
// On this computer the app itself opens; from another device, claude.ai does.
export async function goTo(id, item = false) {
  if (!S.ag) await loadAgents(); const o = item ? (S.ag.outbox || []).find((x) => x.id === id) : [...S.ag.sessions, ...(S.ag.recent || [])].find((x) => x.key === id); const go = o?.go; if (!go) return;
  if (!S.ag.here) { if (go.web) return void window.open(go.web, '_blank', 'noopener'); return dialog(html`<h3>${t('far_t')}</h3><p class="muted">${t('far_s')}</p>`, [{ label: t('ok'), value: true, cls: 'primary' }]); }
  if (go.how === 'link' && !S.demo) { location.href = go.app; return; }
  const r = await api('/api/agents/open', { method: 'POST', body: item ? { item: id } : { key: id } }); if (r.data.code === 'demo') return toast(t('open_demo'), 5000);
  if (r.ok && r.data.url) location.href = r.data.url; else if (r.ok) toast(`✓ ${t('open_front')}`); else if (r.data.cmd || go.cmd) dialog(html`<h3>${t('open_cmd')}</h3><p class="muted">${t('open_cmd_s')}</p>${cmdBox(r.data.cmd || go.cmd)}`, [{ label: t('ok'), value: true, cls: 'primary' }]); else toast(`✕ ${codeWord(r.data)}`, 6000);
}
document.addEventListener('click', (e) => { const a = e.target.closest?.('[data-goto]'); if (!a) return; e.preventDefault(); goTo(a.dataset.goto, 'item' in a.dataset); });

// ---------- the page ----------
export const talkSkeleton = () => html`<section class="glass card calm load" id="tkQuota"></section>${rig() ? '' : html`<section class="glass card calm" id="tkDay" hidden></section>`}
  <div class="grid talk"><section class="glass card calm"><h2>${t('tk_t')}</h2><div class="load" id="tkList"></div></section>
    <section class="glass card calm"><h2>${t('wt_t')}<span class="spacer"></span><button class="btn sm" id="wtClear" hidden>${t('wt_clear')}</button></h2><form id="wtNew" class="load"></form><div id="wtList"></div></section></div>`;
let again = null; // while someone looks, the limit is read again now and then
export function talkBind() {
  W.can ||= get('ld-can') || 'edit'; loadAgents(); clearInterval(again); again = setInterval(() => { if (!$('#tkList')) return clearInterval(again); if (!document.hidden) loadAgents(); }, 200000); $('#tkList').onclick = (e) => { const b = e.target.closest('[data-write]'); if (b) writeTo(b.dataset.write); };
  const f = $('#wtNew'); f.onsubmit = add; f.oninput = (e) => { if (e.target.name === 'text') W.text = e.target.value; }; f.onchange = (e) => { const c = e.target; if (c.name === 'to') W.to = c.value; else if (c.name === 'can') { W.can = c.value; keep('ld-can', c.value); } else if (c.name === 'auto') W.auto = c.checked; else return; c.blur(); write(); };
  f.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.name === 'text') { e.preventDefault(); f.requestSubmit(); } };
  $('#wtList').onclick = act; $('#wtList').addEventListener('toggle', (e) => { const id = e.target.dataset?.said; if (id) W.read[e.target.open ? 'add' : 'delete'](id); }, true); $('#wtClear').onclick = () => op({ op: 'clear' });
  $('#tkQuota').onchange = async (e) => { if (e.target.name !== 'stopAt') return; const v = Number(e.target.value); e.target.blur(); const r = await api('/api/agents/limits', { method: 'POST', body: { stopAt: v } }); if (r.ok) { S.ag.limits = r.data.limits; toast(t('saved')); talkView(); } };
}
export function talkView() { if (!S.ag || !$('#tkList')) return; quota(); day(); talks(); write(); waits(); }
function day() {
  const el = $('#tkDay'); if (!el) return; const v = Object.values(S.ag.quota || {}).find((x) => x?.windows?.length); const until = v?.until || v?.windows?.find((x) => x.id !== 'week')?.resetsAt; const l = S.ag.sessions.filter((s) => !s.job); const pic = days(l, S.ag.recent || [], (S.ag.outbox || []).filter((x) => x.state === 'waiting'), until ? new Date(until).getTime() : 0, titleOf); el.hidden = !pic; if (pic) paint(el, html`<h2>${t('pi_day')}</h2>${pic}`);
}

// ---------- is there room ----------
function quota() {
  const q = S.ag.quota || {}; const n = (S.ag.outbox || []).filter((x) => x.state === 'waiting' && x.auto).length; const ids = Object.keys(q).filter((k) => q[k]?.windows?.length || q[k]?.state === 'wait'); const el = $('#tkQuota');
  if (!ids.length) return void paint(el, html`<div class="qt"><div class="qt-w"><b>${t('q_none')}</b><p>${t(S.ag.tools.some(isReady) ? 'q_none_s' : 'hand_none_s')}</p></div></div>`);
  const stop = S.ag.limits.stopAt; const now = Date.now();
  const one = (id) => {
    const v = q[id]; const ok = v.state === 'ok'; const left = v.until && v.until > now ? span(v.until - now) : '';
    const say = ok ? t('q_ok') : v.until ? t('q_wait', { x: clock(v.until) }) : t('q_wait_any'); const under = ok ? (n ? t('q_ok_n', { n }) : t('q_ok_s')) : [left && t('q_left', { x: left }), n ? t('q_n', { n }) : ''].filter(Boolean).join(getLang() === 'en' ? ', ' : '，');
    return html`<div class="qt ${ok ? 'ok' : 'no'}"><div class="qt-w"><b><i></i>${ids.length > 1 ? `${AI_NAME[id]} ` : ''}${say}</b><p>${under}</p></div>
      <div class="qt-m">${(v.windows || []).map((w) => { const line = w.id === 'week' ? 97 : stop; return html`<div class="qm ${w.used >= line ? 'full' : ''}"><span>${t(w.id === 'week' ? 'q_week' : 'q_5h')}</span><div class="qm-b" role="img" aria-label="${Math.round(w.used)}%"><i style="width:${Math.min(100, Math.max(1, w.used))}%"></i>${w.id === 'week' || line >= 100 ? '' : html`<em style="left:${line}%" title="${t('q_line', { n: line })}"></em>`}</div><b class="num">${Math.round(w.used)}%</b><span class="qm-r">${w.resetsAt ? t('q_resets', { x: clock(w.resetsAt) }) : ''}</span></div>`; })}</div></div>`;
  };
  paint(el, html`${ids.map(one)}<label class="qt-s">${t('q_stop')} <select name="stopAt" aria-label="${t('q_stop')}">${[...new Set([50, 60, 70, 80, 90, 100, stop])].sort((a, b) => a - b).map((x) => html`<option value="${x}" ${x === stop ? raw('selected') : ''}>${x === 100 ? t('q_stop_no') : `${x}%`}</option>`)}</select></label>`);
}

// ---------- the conversations ----------
export const stateWord = (s) => (s.own ? t('ses_own') : s.state === 'waiting' ? t(s.needs === 'ok' ? 'ses_ok' : 'ses_answer') : s.state === 'closed' ? t('ses_closed', { x: ago(s.since) }) : t(s.state === 'busy' ? 'ses_busy_for' : 'ses_idle_for', { x: lasted(s.since) }));
export const talkAt = (w) => at(w); export function writeTo(key) { W.to = key; write(true); }
function row(s) {
  const n = (S.ag.outbox || []).filter((x) => x.key === s.key && x.state === 'waiting').length; const wait = s.state === 'waiting'; const word = stateWord(s);
  const can = S.ag.here ? s.go?.how : s.go?.web || s.go?.how; const main = html`<span class="cv-i">${icon(LOOK[s.where] || 'spark')}<i></i></span><span class="cv-m"><b class="ellipsis">${titleOf(s)}</b><span class="cv-s ellipsis">${html`<em>${word}</em>`} · ${zhJoin([mixed() ? AI_NAME[s.ai] : '', at(s.where), near(s)])}</span></span>`;
  return html`<div class="cv ${s.state}">${can ? html`<a class="cv-a" href="${S.ag.here && s.go.how === 'link' ? s.go.app : s.go.web || '#ai'}" data-goto="${s.key}" title="${t('open_it')}">${main}<span class="cv-go">${wait ? t('ses_reply') : t('open_it')} ${icon('up', 'out')}</span></a>` : html`<div class="cv-a off">${main}</div>`}<button type="button" class="cv-w ${n ? 'has' : ''}" data-write="${s.key}" title="${t('wt_write')}" aria-label="${t('wt_write')}">${n ? html`<span class="num">${n}</span>` : icon('plus')}</button></div>`;
}
function talks() {
  const l = S.ag.sessions.filter((s) => !s.job); const of = (k) => l.filter((s) => s.state === k); const g = (k, x) => (x.length ? html`<h3 class="cv-h">${t(k)}</h3>${x.map(row)}` : ''); const idle = of('idle'); const old = S.ag.recent || [];
  paint($('#tkList'), html`${l.length ? html`${g('ses_g_wait', of('waiting'))}${g('ses_g_busy', of('busy'))}${g('ses_g_idle', idle.slice(0, 6))}${idle.length > 6 ? fold('tk-idle', t('and_more', { n: idle.length - 6 }), idle.slice(6).map(row)) : ''}` : html`<p class="muted">${t('ses_none')}</p>`}${old.length ? fold('tk-old', t('ses_g_closed'), old.map(row), { note: String(old.length), start: !l.length }) : ''}`);
}

// ---------- writing something down ----------
const find = (key) => S.ag.sessions.find((s) => s.key === key) || (S.ag.recent || []).find((s) => s.key === key);
const wayOf = (to) => { if (to.startsWith('p:')) return 'new'; const s = find(to); return !s || s.state === 'closed' ? 'resume' : s.linked ? 'live' : s.ai === 'claude' ? 'copy' : 'close-first'; };
function write(focus = false) {
  const open = S.ag.sessions.filter((s) => !s.job && s.where !== 'script' && s.where !== 'background'); const old = S.ag.recent || []; if (!W.to || !(W.to.startsWith('p:') ? S.projects.some((p) => `p:${p.id}` === W.to) : find(W.to))) W.to = (open.find((s) => s.state !== 'waiting') || open[0] || old[0])?.key || (S.projects[0] ? `p:${S.projects[0].id}` : '');
  const el = $('#wtNew'); if (!W.to) return void paint(el, html`<p class="muted">${t('ses_none')}</p>`); if (focus && el.contains(document.activeElement)) document.activeElement.blur();
  const opt = (v, x) => html`<option value="${v}" ${v === W.to ? raw('selected') : ''}>${x}</option>`; const name = (s) => { const x = titleOf(s); const p = near(s); return p ? `${x.slice(0, 40)}${getLang() === 'en' ? ` (${p})` : `（${p}）`}` : x.slice(0, 50); }; const way = wayOf(W.to); const unlinked = way === 'copy' && S.ag.tools.find((x) => x.id === 'claude')?.linked?.mcp === false;
  paint(el, html`<label class="wt-to"><span>${t('wt_to')}</span><select name="to">${open.length ? html`<optgroup label="${t('ses_g_open')}">${open.map((s) => opt(s.key, name(s)))}</optgroup>` : ''}${old.length ? html`<optgroup label="${t('ses_g_closed')}">${old.map((s) => opt(s.key, name(s)))}</optgroup>` : ''}<optgroup label="${t('wt_new')}">${[...S.projects].sort((a, b) => a.name.localeCompare(b.name)).map((p) => opt(`p:${p.id}`, p.name))}</optgroup></select></label>
    <textarea name="text" rows="3" maxlength="8000" placeholder="${t('wt_ph')}" aria-label="${t('wt_t')}">${W.text}</textarea>
    <p class="wt-how">${t(`way_${way.replace('-', '_')}`)}${unlinked ? html` <a href="#ai/keys">${t('way_link')}</a>` : ''}</p>
    <div class="hand-b">${way === 'live' ? '' : html`<select name="can" aria-label="${t('can_t')}">${['edit', 'auto', 'look'].map((k) => html`<option value="${k}" ${k === W.can ? raw('selected') : ''}>${t(`can_${k}`)}</option>`)}</select>`}<label class="row"><input type="checkbox" class="cb" name="auto" ${W.auto ? raw('checked') : ''}> ${t('wt_auto')}</label><span class="grow"></span><button class="btn primary">${t(W.auto && way !== 'close-first' && S.ag.quota?.[find(W.to)?.ai || S.ag.tools.find(isReady)?.id]?.state === 'ok' ? 'send' : 'wt_add')}</button></div>`);
  const x = el.querySelector('textarea'); if (x && document.activeElement !== x && x.value !== W.text) x.value = W.text; // typed over since it was drawn
  if (focus) { x?.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
async function op(b) { const r = await api('/api/agents/outbox', { method: 'POST', body: { lang: getLang(), ...b } }); if (!r.ok) toast(`✕ ${codeWord(r.data)}`, 6000); await loadAgents(); return r.ok; }
async function add(e) {
  e.preventDefault(); const x = e.target.querySelector('textarea'); if (W.text.trim().length < 2) return x?.focus(); const b = e.target.querySelector('button.primary'); b.disabled = true; x?.blur();
  const to = W.to.startsWith('p:') ? { project: W.to.slice(2), ai: S.ag.tools.find(isReady)?.id || 'claude' } : { key: W.to }; const text = W.text; W.text = ''; if (!await op({ op: 'add', ...to, text, auto: W.auto, can: W.can })) { W.text = text; write(); } else b.disabled = false;
}

// ---------- what waits, what runs, what came of it ----------
function status(x) {
  const v = S.ag.quota?.[x.ai]; if (x.state !== 'waiting') return ''; if (!x.auto) return t('st_hold'); if (v?.state === 'wait') return v.until ? t('st_quota_at', { x: clock(v.until) }) : t('st_quota');
  if (x.why) return t(`why_${x.why.replace(/-/g, '_')}`); const before = (S.ag.outbox || []).find((y) => y.ai === x.ai && y !== x && ['sending', 'sent', 'running'].includes(y.state)); return t(before ? 'st_after' : 'st_soon');
}
function item(x, i) {
  const run = ['sending', 'sent', 'running'].includes(x.state); const long = x.text.length > 160 || x.text.split('\n').length > 3; const wide = W.wide.has(x.id); const words = html`<p class="wi-t ${long && !wide ? 'cut' : ''}" ${long ? raw(`data-wide="${x.id}"`) : ''}>${x.text}</p>`; const b = (k, label, cls = '') => html`<button type="button" class="btn sm ${cls}" data-do="${k}" data-id="${x.id}">${label}</button>`;
  if (W.edit === x.id && x.state === 'waiting') return html`<li class="wi"><textarea rows="4" maxlength="8000" data-edit="${x.id}" aria-label="${t('wt_edit')}">${x.text}</textarea><div class="hand-b"><label class="row"><input type="checkbox" class="cb" data-auto ${x.auto ? raw('checked') : ''}> ${t('wt_auto')}</label><span class="grow"></span>${b('noedit', t('cancel'))}${b('save', t('save'), 'primary')}</div></li>`;
  if (run) return html`<li class="wi run">${words}<div class="wi-f"><span class="spin"></span><span class="grow ellipsis">${x.needs ? t(x.needs === 'ok' ? 'run_ok' : 'run_answer') : x.state === 'sending' ? t('run_sending') : x.step ? stepWord(x.step) : t(x.way === 'live' ? 'run_live' : 'run_back')}</span>${x.go && x.way === 'live' ? html`<a class="btn sm" href="#ai" data-goto="${x.id}" data-item>${t('open_it')}</a>` : ''}${x.way === 'live' ? '' : b('stop', t('stop'))}</div></li>`;
  if (x.state === 'waiting') return html`<li class="wi">${words}<div class="wi-f">${icon(x.auto ? 'clock' : 'text')}<span class="grow">${status(x)}${x.plan === 'copy' ? html` <span class="faint">${t('st_copy')}</span>` : ''}</span>${b('send', t('wt_now'))}${b('edit', t('wt_edit'))}${i ? html`<button type="button" class="x" data-do="up" data-id="${x.id}" title="${t('wt_up')}" aria-label="${t('wt_up')}">${icon('up')}</button>` : ''}<button type="button" class="x" data-do="remove" data-id="${x.id}" title="${t('remove')}" aria-label="${t('remove')}">${icon('trash')}</button></div></li>`;
  const ok = x.state === 'done'; const bad = ok ? '' : has(`wx_${(x.code || '').replace(/-/g, '_')}`) ? t(`wx_${x.code.replace(/-/g, '_')}`) : x.error || t('ph_failed');
  return html`<li class="wi ${ok ? 'done' : 'bad'}">${words}<div class="wi-f">${icon(ok ? 'check' : 'alert')}<span class="grow">${ok ? t(x.way === 'copy' ? 'did_copy' : 'did_it', { x: Date.now() - x.endedAt < 60000 ? t('d_now') : ago(x.endedAt) }) : bad}</span>${x.go ? html`<a class="btn sm" href="#ai" data-goto="${x.id}" data-item>${t('open_it')}</a>` : ''}${ok ? '' : b('again', t('job_again'))}<button type="button" class="x" data-do="remove" data-id="${x.id}" title="${t('remove')}" aria-label="${t('remove')}">${icon('trash')}</button></div>${x.answer ? html`<details class="said" data-said="${x.id}" ${W.read.has(x.id) ? raw('open') : ''}><summary>${t('said_t')}</summary><div class="md">${raw(md(x.answer))}</div></details>` : ''}</li>`;
}
const has = (k) => t(k) !== k;
function waits() {
  const l = S.ag.outbox || []; $('#wtClear').hidden = !l.some((x) => x.state === 'done'); const groups = new Map(); for (const x of l) { const k = x.key || (x.fresh ? `p:${x.title}` : x.id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const live = (g) => g.some((x) => ['sending', 'sent', 'running'].includes(x.state)) ? 0 : g.some((x) => x.state === 'failed') ? 1 : g.some((x) => x.state === 'waiting') ? 2 : 3;
  paint($('#wtList'), l.length ? html`${[...groups.values()].sort((a, b) => live(a) - live(b)).map((g) => { const s = find(g[0].key); let n = 0; return html`<section class="wg"><h3>${icon(g[0].fresh ? 'plus' : LOOK[s?.where] || 'chat')}<span class="ellipsis">${s ? titleOf(s) : g[0].fresh ? t('wt_new_in', { x: g[0].title }) : g[0].title || g[0].folder}</span></h3><ul>${g.map((x) => item(x, x.state === 'waiting' ? n++ : 0))}</ul></section>`; })}` : html`<div class="wt-none">${icon('clock')}<p>${t('wt_none')}</p></div>`);
}
async function act(e) {
  const w = e.target.closest('[data-wide]'); if (w && !String(getSelection())) { const id = w.dataset.wide; W.wide[W.wide.has(id) ? 'delete' : 'add'](id); return waits(); }
  const b = e.target.closest('[data-do]'); if (!b) return; const { do: k, id } = b.dataset; const x = S.ag.outbox.find((y) => y.id === id); if (!x) return;
  if (k === 'edit' || k === 'noedit') { W.edit = k === 'edit' ? id : null; document.activeElement?.blur?.(); waits(); return $('[data-edit]')?.focus(); }
  if (k === 'save') { const li = b.closest('li'); const text = li.querySelector('textarea').value; const auto = li.querySelector('[data-auto]').checked; W.edit = null; document.activeElement?.blur?.(); return op({ op: 'edit', id, text, auto }); }
  if (k === 'remove' && x.state === 'waiting' && !await dialog(html`<h3>${t('wt_del_q')}</h3><p class="muted">${x.text.slice(0, 200)}</p>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }])) return;
  if (k === 'send') { const v = S.ag.quota?.[x.ai]; if (v?.state === 'wait' && !await dialog(html`<h3>${t('now_q')}</h3><p class="muted">${t('now_s')}</p>`, [{ label: t('cancel'), value: false }, { label: t('wt_now'), value: true, cls: 'primary' }])) return; }
  b.disabled = true; await op(k === 'up' ? { op: 'move', id, by: -1 } : { op: k, id }); aiBar();
}
