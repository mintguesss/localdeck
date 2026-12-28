// The Computer page: one tab with ten small sections. Nothing here changes the
// machine directly: every action goes through confirmRun(), which first asks the
// server what exactly would happen, shows it, and only then runs that plan.
import { t, getLang } from './i18n.js';
import { $, S, html, raw, set, gb, ago, pill, toast, api, svcName, areaChart } from './app.js';
import { fold } from './pages.js';
import { maintBind, maintSkeleton } from './library.js';
import { pool, radar, tanks, tiles } from './pictures.js';
import { recall, remember } from './ahead.js';
import { rig, sceneUpdate } from './scene.js';
import { bootBody, bootGo } from './startup.js';
import { vitals } from './vitals.js';
import { bar, bytes, follow, lookFirst } from './doing.js';

const TABS = ['home', 'space', 'memory', 'history', 'startup', 'updates', 'network', 'backup', 'power', 'auto'];
const C = { tab: 'home', data: {}, root: null, path: null, pick: new Set(), upd: new Set(), wait: new Set(), again: new Set(), opening: false, turn: 0, memDays: 0 };
const has = (k) => t(k) !== k;
const tx = (k, v, or = '') => (has(k) ? t(k, v) : or);
const LEVEL = { error: 'critical', warn: 'warning', info: 'idle' };
// While a page opens, what is already known is the answer; C.again is what to ask once more behind it.
const SLOW = ['startup', 'cleanup']; // fetched ahead, a list of today will do
const get = async (p, early = false) => { const o = C.opening && p !== 'jobs' ? recall(p) : null; if (o) { C.again.add(p); return o; } const r = await api(`/api/computer/${p}${early && SLOW.includes(p) ? '?ahead=1' : ''}`); if (!r.ok) return null; if (p !== 'jobs') remember(p, r.data); if (r.data?.renewing) C.again.add(p); return r.data; };
export const computerAhead = () => ['overview', 'disk?', 'apps', 'updates', 'network', 'backup', 'power', 'automation', ...SLOW].map((p) => () => (recall(p) ? null : get(p, true)));
const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;
const dir = (p) => String(p).slice(0, Math.max(0, String(p).length - base(p).length));
// same limits as the health findings
const fill = (d) => { const p = d.freeGB / ((d.usedGB + d.freeGB) || 1) * 100; return (p < 5 && d.freeGB < 40) || d.freeGB < 10 ? 'var(--critical)' : (p < 15 && d.freeGB < 80) || d.freeGB < 25 ? 'var(--warning)' : 'var(--s7)'; };
const row = (left, right, cls = '') => html`<div class="it ${cls}"><div class="grow">${left}</div>${right}</div>`;

// ================= shell =================
const tabNow = () => { const x = location.hash.split('/')[1]; return TABS.includes(x) ? x : 'home'; };
export const computerSkeleton = () => html`<nav class="subtabs glass" id="pcTabs" aria-label="${t('computer')}"></nav><div class="stack"><div id="pcJobs"></div>${tabNow() === 'home' ? html`<div id="pcTop"></div>${maintSkeleton()}` : ''}<div id="pcBody" class="stack"></div></div>`;
export function computerBind() {
  C.tab = tabNow(); if (C.tab === 'home') maintBind();
  set($('#pcTabs'), TABS.map((x) => html`<a href="#computer/${x}" class="${x === C.tab ? 'on' : ''}" ${x === C.tab ? raw('aria-current="page"') : ''}>${t(`pc_${x}`)}</a>`));
  $('#pcTabs .on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  set($('#pcBody'), html`<div class="faint">${t('pc_loading')}</div>`); open(); pollJobs();
}
export function computerUpdate() { const p = S.st?.computer?.pending; if (Boolean(p) !== Boolean(C.pending)) { C.pending = p; drawJobs(); } if ((S.st?.computer?.jobs || []).some((j) => j.status === 'running') && !C.poll) pollJobs(); }
// someone who has moved on to another page leaves nothing for a late answer to fill
async function load() { const tab = C.tab; try { await VIEW[tab](); } catch (e) { if (S.view === 'computer' && C.tab === tab) throw e; } }
// Opens with what is known, then asks again and draws once more if something is new. A list the
// other side is still renewing is asked for until it is done.
async function open() {
  const tab = C.tab; const turn = ++C.turn; const here = () => S.view === 'computer' && C.tab === tab && C.turn === turn; const draw = async () => { C.opening = true; try { await load(); } finally { C.opening = false; } };
  const typing = () => $('#dlg').open || ($('#pcBody')?.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
  C.again.clear(); await draw(); let owed = false;
  for (let i = 0; i < 20 && here(); i++) {
    const list = [...C.again]; C.again.clear(); if (!list.length && !owed && i > 1) return;
    for (const [p, r] of await Promise.all(list.map(async (q) => [q, await api(`/api/computer/${q}`).catch(() => null)]))) if (r?.ok) { if (remember(p, r.data)) owed = true; if (r.data?.renewing) C.again.add(p); }
    if (!here()) return; const more = new Set(C.again);
    if (owed && !typing()) { owed = false; const y = scrollY; await draw(); if (Math.abs(scrollY - y) > 2) scrollTo(0, y); C.again = more; }
    await new Promise((ok) => setTimeout(ok, Math.min(6000, 1000 * (i + 1))));
  }
}
const card = (title, body, extra = '', id = '') => html`<section class="glass card" id="${id}">${title ? html`<h2>${title}<span class="spacer"></span>${extra}</h2>` : ''}${body}</section>`;
const body = (...x) => { if (S.view === 'computer') set($('#pcBody'), html`${x}`); };

// ---------- running work ----------
async function pollJobs() {
  clearTimeout(C.poll); C.poll = null; const j = await get('jobs'); if (!Array.isArray(j) || S.view !== 'computer') return;
  for (const x of j) if (x.status === 'running') C.wait.add(x.id);
  C.jobs = j; drawJobs();
  for (const x of j) if (x.status !== 'running' && C.wait.delete(x.id)) { if (C.held !== x.id) toast(`${x.status === 'done' ? '✓' : '✕'} ${jobName(x)}: ${jobResult(x)}`, 7000); load(); }
  if (j.some((x) => x.status === 'running')) C.poll = setTimeout(pollJobs, 1200);
}
const jobName = (j) => `${t(`job_${j.kind}`)}${j.title ? ` · ${j.kind === 'clean' ? j.title.split(', ').map((x) => tx(`cl_${x}`, {}, x)).join(', ') : j.title}` : ''}`;
export function jobResult(j) {
  const r = j.result || {};
  if (r.freed != null) return `${t('freed', { x: bytes(r.freed) })}${r.skipped ? ` · ${t('skipped_n', { n: r.skipped })}` : ''}${r.failed?.length ? ` · ${r.failed[0]}` : ''}`;
  if (j.kind === 'copy' && r.copied != null) return `${t('copied_n', { n: r.copied })}${r.failed ? ` · ${t('copy_failed_n', { n: r.failed })}` : ''}`;
  return r.message || t(j.status === 'done' ? 'done' : 'failed');
}
function drawJobs() {
  const el = $('#pcJobs'); if (!el) return; const p = C.pending; const run = (C.jobs || []).filter((j) => j.status === 'running');
  if (!p && !run.length) { C.cleaning?.(); return set(el, ''); }
  set(el, html`<section class="glass card slim">${p ? html`<div class="row"><b>${t('power_pending', { x: t(`pw_${p.action}`), at: new Date(p.at).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })}</b><span class="grow"></span><button class="btn sm primary" id="pwCancel">${t('power_cancel')}</button></div>` : ''}
    ${run.map((j) => html`<div class="row small"><span class="spin" aria-hidden="true"></span><span class="grow">${jobName(j)} <span class="faint num">${j.progress || ''}</span></span>${j.pct != null ? html`<span class="dg-s">${bar(j.pct, jobName(j))}</span>` : ''}${['scan', 'clean'].includes(j.kind) ? html`<button class="btn sm" data-cancel="${j.id}">${t('cancel')}</button>` : ''}</div>`)}</section>`);
  C.cleaning?.(); if ($('#pwCancel')) $('#pwCancel').onclick = cancelPower;
  el.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => api('/api/computer/cancel', { method: 'POST', body: { job: b.dataset.cancel } }); });
}
async function cancelPower() { const r = await api('/api/computer/power/cancel', { method: 'POST', body: {} }); toast(r.data.ok ? t('power_cancelled') : `✕ ${r.data.message}`); C.pending = null; drawJobs(); if (C.tab === 'power') load(); }

// ================= confirm, then run =================
const why = (b) => tx(`bl_${String(b.code).replace(/-/g, '_')}`, { x: b.by || b.x || '' }, b.code);
const warn = (w) => tx(`wn_${w.code.replace(/-/g, '_')}`, { x: w.x || '' }, w.code);
function modal(content, { go, cls = 'primary', ack = '', extra = null } = {}) {
  const d = $('#dlg');
  return new Promise((resolve) => {
    set(d, html`<div class="confirm">${content}${ack ? html`<label class="ackline"><input type="checkbox" id="ackBox"> <span>${ack}</span></label>` : ''}
      <div class="row mt" style="justify-content:flex-end">${extra ? html`<button class="btn danger" id="mX">${extra}</button><span class="grow"></span>` : ''}<button class="btn" id="mNo" autofocus>${go || extra ? t('cancel') : t('ok')}</button>${go ? html`<button class="btn ${cls}" id="mGo" ${ack ? raw('disabled') : ''}>${go}</button>` : ''}</div></div>`);
    const end = (v) => { d.onclose = null; d.close(); resolve(v); }; d.onclose = () => { if (!d.open) resolve(false); };
    $('#mNo').onclick = () => end(false); if ($('#mGo')) $('#mGo').onclick = () => end(true); if ($('#mX')) $('#mX').onclick = () => end('extra');
    if (ack) $('#ackBox').onchange = (e) => { $('#mGo').disabled = !e.target.checked; };
    if (!d.open) d.showModal(); $('#mNo').focus({ preventScroll: true }); d.scrollTop = 0;
  });
}
const fileList = (l, more = 0) => html`<div class="list short">${l.map((i) => html`<div class="it small"><div class="grow"><b>${base(i.path)}</b> <span class="faint path">${dir(i.path)}</span>${(i.warnings || []).map((w) => html`<div>${pill(w.code === 'project' || w.code === 'recent' ? 'idle' : 'warning', warn(w))}</div>`)}</div><span class="num">${bytes(i.bytes)}</span></div>`)}${more > 0 ? html`<div class="it small faint">${t('and_more', { n: more })}</div>` : ''}</div>`;
const PREVIEW = {
  trash: (p) => ({ title: t(p.irreversible ? 'cf_forever' : 'cf_trash', { x: bytes(p.bytes) }), hint: t(p.irreversible ? 'cf_forever_hint' : 'cf_trash_hint'), body: html`${fileList(p.items)}${p.notes.map((n) => html`<div class="mt small">${pill('warning', t('cf_bin_room', { x: n.x }))}</div>`)}${p.blocked.length ? html`<div class="mt small muted">${t('cf_left_out')}</div>${p.blocked.map((b) => html`<div class="small">${base(b.path)}: ${why(b)}</div>`)}` : ''}`, go: t(p.irreversible ? 'delete_forever' : 'to_trash'), cls: 'danger' }),
  clean: (p) => ({ title: t('cf_clean', { x: bytes(p.bytes) }), hint: t('cf_clean_hint'), body: html`${p.groups.map((g) => html`<div class="mt"><b>${t(`cl_${g.id}`)}</b> <span class="faint small num">${bytes(g.bytes)} · ${t('items_n', { n: g.count })}${g.kept ? ` · ${t('kept_n', { n: g.kept })}` : ''}</span>${fileList(g.items, g.count - g.items.length)}</div>`)}${p.skipped.map((s) => html`<div class="small mt">${pill('idle', t('cl_busy', { x: t(`cl_${s.id}`), y: s.by }))}</div>`)}`, go: t('clean_now'), cls: 'danger' }),
  bin: (p) => ({ title: t('cf_bin', { x: p.drive, y: bytes(p.bytes) }), hint: t('cf_bin_hint', { n: p.files }), body: '', go: t('empty_bin'), cls: 'danger' }),
  end: (p) => ({ title: t(p.force ? 'cf_force' : 'cf_end', { x: p.name }), hint: t(p.force ? 'cf_force_hint' : 'cf_end_hint'), body: html`<div class="small muted">${t('procs_n', { n: p.count })} · ${gb(p.mb)}</div>`, go: t(p.force ? 'force_end' : 'end_app'), cls: 'danger' }),
  startup: (p) => ({ title: t(p.on ? 'cf_startup_on' : 'cf_startup_off', { x: p.name }), hint: t('cf_startup_hint'), body: html`<code class="small path">${p.command}</code>${p.service && !p.on ? html`<div class="mt small">${pill('warning', t('cf_startup_service', { x: svcName(p.service) }))}</div>` : ''}`, go: t(p.on ? 'turn_on' : 'turn_off') }),
  update: (p) => ({ title: t('cf_update', { n: p.items.length }), hint: t('cf_update_hint'), body: html`<div class="list short">${p.items.map((i) => row(html`<b>${i.name}</b>`, html`<span class="small num">${i.from} → ${i.to}</span>`, 'small'))}</div>${p.running.length ? html`<div class="mt small">${pill('warning', t('cf_update_running', { x: p.running.join(', ') }))}</div>` : ''}${p.self ? html`<div class="mt small">${pill('warning', t('cf_update_self'))}</div>` : ''}`, go: t('update_now') }),
  power: (p) => ({ title: t(`cf_${p.action}`, { x: p.name || '' }), hint: p.sec ? t('cf_power_hint', { x: p.sec >= 120 ? `${Math.round(p.sec / 60)} ${t('unit_min')}` : `${p.sec} ${t('unit_sec')}` }) : '', body: html`${p.busy?.length ? html`<div class="small mt">${pill('warning', t('cf_power_busy', { x: p.busy.join(', ') }))}</div>` : ''}${p.unsaved ? html`<div class="small mt">${pill('idle', t('cf_power_git', { n: p.unsaved }))}</div>` : ''}${p.remote ? html`<div class="small mt muted">${t('cf_power_remote')}</div>` : ''}`, go: t(`pw_${p.action}`), cls: p.action === 'lock' || p.action === 'wake' ? 'primary' : 'danger' }),
  copy: (p) => ({ title: t('cf_copy', { x: p.name }), hint: t('cf_copy_hint', { n: p.files, x: bytes(p.bytes) }), body: html`<div class="small path">${p.from}<br>→ ${p.to}</div>${p.sameDisk ? html`<div class="mt small">${pill('warning', t('same_disk'))}</div>` : ''}${p.list.length ? fileList(p.list, p.files - p.list.length) : ''}`, go: t('copy_now') }),
};
// One question at a time: what is pressed while another is being looked into does nothing.
export async function confirmRun(kind, params) { if (C.asking) return null; C.asking = true; try { return await askRun(kind, params); } finally { C.asking = false; } }
async function watch(kind, id) { C.wait.add(id); C.held = id; pollJobs(); if (!(await follow(kind, id, jobResult))) C.held = null; }
async function askRun(kind, params) {
  const p = await lookFirst(kind, params); if (!p) return null; if (p.error === 'already running' && p.job) { await watch(kind, p.job); return null; }
  if (p.error === 'too-big-for-bin') {
    const v = await modal(html`<h3>${t('too_big_title')}</h3><p class="muted">${t('too_big_hint', { x: bytes(p.bytes), y: bytes(p.capacity), d: p.drive })}</p>`, { extra: t('delete_forever') });
    return v === 'extra' ? askRun(kind, { ...params, forever: true }) : null;
  }
  if (p.error) { await modal(html`<h3>${t('cannot_do')}</h3><p class="muted">${p.blocked?.length ? p.blocked.map((b) => html`<div>${base(b.path)}: ${why(b)}</div>`) : tx(`er_${String(p.error).replace(/[^a-z0-9]+/gi, '_')}`, { x: p.by || '' }, p.error)}</p>`); return null; }
  const v = PREVIEW[kind](p.preview);
  const ok = await modal(html`<h3>${v.title}</h3>${v.hint ? html`<p class="muted small">${v.hint}</p>` : ''}${v.body}`, { go: v.go, cls: v.cls, ack: p.needsAck ? t('ack') : '' });
  if (ok !== true) return null;
  const x = await api('/api/computer/run', { method: 'POST', body: { id: p.id, ack: p.needsAck } });
  if (x.data.code === 'already-running') { await watch(kind, x.data.job); return null; }
  if (!x.data.ok) { toast(`✕ ${x.data.message || x.data.error}`, 7000); return null; }
  if (x.data.job) await watch(kind, x.data.job); else { toast(kind === 'startup' ? `✓ ${p.preview.name}: ${t(p.preview.on ? 'ch_ok_startup_on' : 'ch_ok_startup_off')}` : `✓ ${v.go}`); if (kind === 'power') { const w = await get('power'); C.pending = w?.pending; drawJobs(); } load(); }
  return x.data;
}
const bind = (sel, fn) => $('#pcBody').querySelectorAll(sel).forEach((b) => { b.onclick = () => fn(b.dataset, b); });

// ================= home: health and "why is it slow" =================
const cause = (c) => row(html`<div class="name">${t(`sl_${c.code.replace(/-/g, '_')}`, c)}</div><div class="faint small">${(c.list || []).join(' · ')}</div><div class="small muted">${tx(`sf_${c.code.replace(/-/g, '_')}`)}</div>`, c.go ? html`<a class="btn sm plainlink" href="${c.go === 'gpu' ? '#gpu' : `#computer/${{ apps: 'memory', disk: 'space', startup: 'startup' }[c.go]}`}">${t('look')}</a>` : '');
async function home() {
  const d = await get('overview'); if (!d) return; if (d.enabled === false) return body(card(t('computer'), html`<p class="muted">${t('pc_off')}</p>`));
  const h = d.health; const m = d.mem;
  const slow = d.slow; const f = h?.findings || [];
  const need = f.filter((x) => x.level !== 'info'); const note = f.filter((x) => x.level === 'info');
  const hrow = (x) => row(html`<div class="name">${t(`hl_${x.code.replace(/-/g, '_')}`, x)}</div><div class="muted">${tx(`hf_${x.code.replace(/-/g, '_')}`)}</div>${x.list?.length ? html`<div class="faint small">${x.list.join(' · ')}</div>` : ''}`, x.level === 'info' ? '' : pill(LEVEL[x.level], t(`lv_${x.level}`)));
  const tk = [m && { name: t('ram'), used: 1 - m.freeMB / m.totalMB, value: Math.round((m.totalMB - m.freeMB) / 1024), unit: `/ ${Math.round(m.totalMB / 1024)} GB`, state: m.freeMB / m.totalMB < 0.05 ? 'bad' : m.freeMB / m.totalMB < 0.1 ? 'warn' : '', href: '#computer/memory' }, ...(d.disks || []).map((x) => ({ name: `${t('disk')} ${x.name}`, used: x.usedGB / (x.usedGB + x.freeGB || 1), value: Math.round(x.usedGB), unit: `/ ${Math.round(x.usedGB + x.freeGB)} GB`, state: { 'var(--critical)': 'bad', 'var(--warning)': 'warn' }[fill(x)] || '', href: '#computer/space' }))].filter(Boolean);
  set($('#pcTop'), card(t('pc_now'), html`<div class="pc-n">${tanks(tk)}<div class="pc-s">${d.uptimeDays != null ? html`<p class="pc-f">${t('uptime_days', { n: d.uptimeDays })}</p>` : ''}<div class="row">${d.updates ? html`<a class="btn" href="#computer/updates">${t('pc_go_updates', { n: d.updates })}</a>` : ''}${d.atRisk ? html`<a class="btn" href="#computer/backup">${t('pc_go_backup', { n: d.atRisk })}</a>` : ''}<a class="btn" href="#computer/space">${t('pc_go_space')}</a></div></div></div>`));
  body(card(t('slow_title'), html`<p class="muted small" style="margin-top:0">${t('slow_hint')}</p><div class="row"><button class="btn primary" id="slowGo">${t('slow_go')}</button>${slow ? html`<span class="faint small">${ago(slow.at)}</span>` : ''}</div>
      <div id="slowBox">${slow ? html`${slow.causes.some((c) => c.weight >= 30) ? '' : html`<div class="mt">${pill('good', t('slow_none'))}</div>`}${slow.causes.length ? html`<div class="list mt">${slow.causes.map(cause)}</div>` : ''}
        <div class="chips mt small faint num">CPU ${slow.facts.cpuPct}% · ${t('ram')} ${Math.round(100 - slow.facts.memFreeMB / slow.facts.memTotalMB * 100)}%${slow.facts.diskBusyPct != null ? ` · ${t('disk_busy')} ${slow.facts.diskBusyPct}%` : ''} · ${(slow.facts.cpuTop || []).slice(0, 3).map((c) => `${c.name} ${c.pct}%`).join(', ')}</div>` : ''}</div>`),
    card(t('health_title'), html`${!h ? html`<div class="muted">${t('health_wait')}</div>` : html`${need.length ? html`<div class="list">${need.map(hrow)}</div>` : html`<div>${pill('good', t('health_ok'))}</div>`}${note.length ? html`<div class="mt">${fold('pc-notes', t('pc_notes'), html`<div class="list">${note.map(hrow)}</div>`, { note: String(note.length) })}</div>` : ''}`}`, html`<span class="faint plain">${h ? ago(h.at) : ''}</span><button class="btn" id="hlGo">${t('rescan')}</button>`, 'pcHealth'));
  $('#slowGo').onclick = async (e) => { e.target.disabled = true; e.target.textContent = t('slow_measuring'); await api('/api/computer/slow', { method: 'POST', body: {} }); home(); };
  $('#hlGo').onclick = async (e) => { e.target.disabled = true; await api('/api/computer/health', { method: 'POST', body: {} }); home(); };
}

// ================= space =================
const HOW = { clean: 'how_clean', app: 'how_app', uninstall: 'how_uninstall', system: 'how_system', look: 'how_look', trash: 'how_trash' };
const about = (x) => (x.about ? tx(`ab_${x.about.code.replace(/-/g, '_')}`) : '');
function action(x) {
  if (x.can) return html`<button class="btn sm danger" data-del="${x.path}">${t('to_trash')}</button>`;
  if (x.why === 'rest') return '';
  if (x.about?.how === 'clean') return html`<button class="btn sm" data-toclean="1">${t('go_clean')}</button>`;
  if (x.about?.code === 'ollama-models') return html`<a class="btn sm plainlink" href="#models">${t('go_models')}</a>`;
  // the middle column already says what to do with these
  return ['app', 'uninstall', 'system'].includes(x.about?.how) ? '' : html`<span class="faint small">${why({ code: x.why, by: x.by })}</span>`;
}
const sizeRow = (x, max) => html`<div class="srow"><div class="sr-a">${x.dir && !x.rest ? html`<button class="linkbtn name" data-open="${x.path}">${x.name}</button>` : html`<span class="name">${x.name}${x.rest ? html` <span class="faint">${t('rest_of')}</span>` : ''}</span>`}<div class="muted">${about(x) || (x.newest ? `${t('last_change')} ${ago(x.newest)}` : '')}</div><div class="faint small path">${dir(x.path)}</div></div>
  <div class="sr-b"><b class="num">${bytes(x.bytes)}</b><div class="meter"><i style="width:${Math.max(1, x.bytes / max * 100).toFixed(1)}%;background:var(--s7)"></i></div></div><div class="sr-c">${action(x)}</div></div>`;
// yours to decide, safe to clean, handled in its own program, or needed by the system
const groupOf = (x) => ({ clean: 'clean', app: 'app', uninstall: 'app', system: 'system' }[x.about?.how] || (x.can ? 'yours' : 'keep'));
function sizeGroups(list, max) {
  return ['yours', 'clean', 'app', 'keep', 'system'].map((k) => { const l = list.filter((x) => groupOf(x) === k); if (!l.length) return ''; return fold(`sz-${k}`, t(`sg_${k}`), l.map((x) => sizeRow(x, max)), { start: k === 'yours' || k === 'app', note: `${bytes(l.reduce((a, x) => a + x.bytes, 0))} · ${t(`sgd_${k}`)}` }); });
}
const map = (d) => { const l = d.biggest.filter((x) => !x.rest).slice(0, 26); return tiles(l.map((x) => ({ ...x, n: x.bytes, kind: groupOf(x) })), d.scan.total - l.reduce((a, x) => a + x.bytes, 0), bytes); };
const KIND_ORDER = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
export async function browseTo(root, path) { C.root = root; C.path = path; await space(); $('#browse')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
async function space() {
  const q = new URLSearchParams(); if (C.root) q.set('root', C.root); if (C.path) q.set('path', C.path);
  const d = await get(`disk?${q}`); if (!d) return; C.root = d.root; const s = d.scan; const max = d.biggest?.[0]?.bytes || 1; const fmax = d.folder?.children[0]?.bytes || 1;
  const kinds = (d.kinds || []).filter((k) => k.kind !== 'other').slice(0, 6); const ksum = s ? s.total : 1; const krest = s ? s.total - kinds.reduce((a, k) => a + k.bytes, 0) : 0;
  const kindBar = s ? html`<div class="kb"><div class="segbar" role="img" aria-label="${t('by_kind')}">${kinds.map((k, i) => html`<i style="width:${(k.bytes / ksum * 100).toFixed(2)}%;background:${KIND_ORDER[i]}" title="${t(`kd_${k.kind}`)}: ${bytes(k.bytes)}"></i>`)}<i style="width:${(krest / ksum * 100).toFixed(2)}%;background:var(--s-other)" title="${t('kd_other')}: ${bytes(krest)}"></i></div>
        <div class="legend">${kinds.map((k, i) => html`<span><i class="sw" style="background:${KIND_ORDER[i]}"></i>${t(`kd_${k.kind}`)} <b class="num">${bytes(k.bytes)}</b></span>`)}<span><i class="sw" style="background:var(--s-other)"></i>${t('kd_other')} <b class="num">${bytes(krest)}</b></span></div></div>` : ''; const pic = !s ? '' : rig() || !d.biggest.length ? kindBar : map(d);
  body(card(t('pc_space'), html`<div class="gpus dv">${d.drives.map((x) => { const tot = (x.usedGB || 0) + (x.freeGB || 0); return html`<button type="button" class="gpu-pick ${x.root === d.root ? 'on' : ''}" data-root="${x.root}" aria-pressed="${x.root === d.root}"><span class="row small"><b>${x.root}</b><span class="grow"></span><span class="num">${x.freeGB != null ? `${Math.round(x.usedGB)} / ${Math.round(tot)} GB` : ''}</span></span><span class="meter"><i style="width:${tot ? (x.usedGB / tot * 100).toFixed(1) : 0}%;background:${fill(x)}"></i></span><span class="faint small">${x.scannedAt ? `${t('pc_scanned')} ${ago(x.scannedAt)}` : t('not_scanned')}</span></button>`; })}</div>
      ${s ? html`${pic}<div class="faint small mt">${t('scan_note', { n: s.files.toLocaleString(), d: s.denied })}</div>` : html`<p class="muted">${t('scan_first')}</p>`}`, html`<button class="btn sm primary" id="scanGo">${t(s ? 'scan_again' : 'scan_now')}</button>`),
    card(t('pc_cleanup'), html`<div id="clBox" class="load"></div>`),
    s ? card(t('biggest'), html`${pic === kindBar ? '' : kindBar}${sizeGroups(d.biggest, max)}`) : '',
    s ? html`<div class="grid g-2">${card(t('grew'), d.grew.length ? html`<div class="list">${d.grew.map((g) => row(html`<div class="name">${g.name || base(g.path)}</div><div class="faint small path">${dir(g.path)}</div>`, html`<b class="num">+${bytes(g.grew)}</b>`))}</div>` : html`<div class="faint small">${t(s.prevAt ? 'grew_none' : 'grew_first')}</div>`)}${card(t('duplicates'), html`<div id="dupBox" class="faint">${t('pc_loading')}</div>`)}</div>` : '',
    s ? card(t('browse'), html`<div class="row small crumbs">${crumbs(d.folder.path, s ? d.root : '')}<span class="grow"></span><b class="num">${bytes(d.folder.bytes)}</b></div>${d.folder.children.map((x) => sizeRow(x, fmax))}${d.folder.restBytes > 1e6 ? html`<div class="srow faint"><div class="sr-a">${t('small_stuff')}</div><div class="sr-b num">${bytes(d.folder.restBytes)}</div></div>` : ''}`, '', 'browse') : '');
  $('#scanGo').onclick = async () => { const r = await api('/api/computer/scan', { method: 'POST', body: { root: C.root } }); if (r.ok) C.wait.add(r.data.job); else toast(`✕ ${r.data.message}`); pollJobs(); };
  bind('[data-root]', (x) => { C.root = x.root; C.path = null; space(); });
  bind('[data-open]', async (x) => { C.path = x.open; await space(); $('#browse')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  bind('[data-toclean]', () => $('#clBox')?.closest('section').scrollIntoView({ behavior: 'smooth', block: 'center' }));
  bind('[data-del]', (x) => confirmRun('trash', { paths: [x.del] }));
  cleanupBox(); if (s) dupBox();
}
function crumbs(p, root) {
  const sep = p.includes('\\') ? '\\' : '/'; const parts = p.slice(root.length).split(sep).filter(Boolean); let cur = root.replace(/[\\/]$/, '');
  return html`<button class="linkbtn" data-open="${root}">${root}</button>${parts.map((x) => { cur += sep + x; return html`<span class="faint">›</span><button class="linkbtn" data-open="${cur}">${x}</button>`; })}`;
}
async function cleanupBox() {
  const d = await get('cleanup'); const el = $('#clBox'); if (!el || !d) return; const list = d.targets; const bins = d.bins.filter((b) => b.bytes > 0);
  if (!C.picked) { C.picked = true; for (const x of list) if (!x.busy && !['chrome', 'edge'].includes(x.id)) C.pick.add(x.id); }
  const sum = () => list.filter((x) => C.pick.has(x.id) && !x.busy).reduce((a, x) => a + x.bytes, 0); el.classList.remove('faint');
  set(el, html`<p class="muted small" style="margin-top:0">${t('cleanup_hint')}${d.at ? html` <span class="faint">${t(d.renewing ? 'ls_new' : 'ls_at', { x: ago(d.at) })}</span>` : ''}</p>${list.length ? html`<div class="list">${list.map((x) => html`<label class="it"><input type="checkbox" class="cb" data-cl="${x.id}" ${C.pick.has(x.id) && !x.busy ? raw('checked') : ''} ${x.busy ? raw('disabled') : ''}><div class="grow"><div class="name">${t(`cl_${x.id}`)}</div><div class="faint small">${x.busy ? t('cl_busy', { x: '', y: x.busy }) : t(`cd_${x.id}`)}</div></div><span class="num">${bytes(x.bytes)}</span></label>`)}</div><div class="row mt"><span class="grow"></span><button class="btn danger" id="clGo"></button></div>` : html`<div>${pill('good', t('nothing_to_clean'))}</div>`}
    ${bins.length ? html`<div class="list mt">${bins.map((b) => row(html`<div class="name">${t('bin_of', { x: b.drive })}</div><div class="faint small">${t('items_n', { n: b.items })}</div>`, html`<span class="num">${bytes(b.bytes)}</span><button class="btn sm danger" data-bin="${b.drive}">${t('empty_bin')}</button>`))}</div>` : ''}`);
  const go = $('#clGo'); const running = () => (C.jobs || []).find((j) => j.kind === 'clean' && j.status === 'running');
  const draw = () => { if (go) { const j = running(); go.textContent = j ? t('cl_on', { n: j.pct ?? 0 }) : t('clean_sel', { x: bytes(sum()) }); go.disabled = !j && !sum(); } }; C.cleaning = draw; draw();
  el.querySelectorAll('[data-cl]').forEach((c) => { c.onchange = () => { if (c.checked) C.pick.add(c.dataset.cl); else C.pick.delete(c.dataset.cl); draw(); }; });
  if (go) go.onclick = () => (running() ? watch('clean', running().id) : confirmRun('clean', { ids: list.filter((x) => C.pick.has(x.id) && !x.busy).map((x) => x.id) })); el.querySelectorAll('[data-bin]').forEach((b) => { b.onclick = () => confirmRun('bin', { drive: b.dataset.bin }); });
}
async function dupBox() {
  const d = await get(`duplicates?root=${encodeURIComponent(C.root)}`); const el = $('#dupBox'); if (!el || !d) return; el.classList.remove('faint');
  set(el, d.length ? html`<div class="list">${d.map((x) => row(html`<div class="name">${x.name}</div><div class="faint small">${t(`dp_${x.code}`)}</div><div class="faint small path">${t('dp_keep')} ${x.keep}</div>${x.extra.map((e) => html`<div class="small path">${e.path} ${e.can ? html`<button class="btn sm danger" data-dup="${e.path}">${t('to_trash')}</button>` : html`<span class="faint">${why({ code: e.why, by: e.by })}</span>`}</div>`)}`, html`<b class="num">${bytes(x.bytes)}</b>`))}</div>` : html`<div class="faint small">${t('dp_none')}</div>`);
  el.querySelectorAll('[data-dup]').forEach((b) => { b.onclick = () => confirmRun('trash', { paths: [b.dataset.dup] }); });
}

// ================= memory =================
const APP_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)'];
const appColor = new Map(); // a program keeps its colour while the page is open
function foldApps(h) {
  const sum = {}; for (const p of h) for (const [k, v] of Object.entries(p.owners || {})) sum[k] = (sum[k] || 0) + v;
  const top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
  const free = APP_COLORS.filter((c) => ![...appColor.entries()].some(([k, v]) => v === c && top.includes(k))); for (const k of top) if (!appColor.has(k) || top.filter((x) => appColor.get(x) === appColor.get(k)).length > 1) appColor.set(k, free.shift() || 'var(--s-other)');
  return h.map((p) => { const o = {}; let rest = p.used; for (const k of top) { const v = p.owners?.[k] || 0; if (v) o[k] = v; rest -= v; } if (rest > 0) o._other = rest; return { ...p, owners: o }; });
}
const memRow = (a, max) => html`<div class="srow"><div class="sr-a"><span class="name">${a.name}</span>${a.count > 1 ? html`<div class="faint">${t('procs_n', { n: a.count })}</div>` : ''}</div>
  <div class="sr-b"><b class="num">${gb(a.mb)}</b><div class="meter"><i style="width:${(a.mb / max * 100).toFixed(1)}%;background:var(--s7)"></i></div></div>
  <div class="sr-c">${a.end.ok ? html`<button class="btn sm danger" data-end="${a.key}">${t('end_app')}</button> <button class="btn sm" data-force="${a.key}" title="${t('force_end')}">${t('force_short')}</button>` : a.service ? html`<a href="#services">${t('in_services')}</a>` : html`<span class="faint">${why({ code: a.end.code })}</span>`}</div></div>`;
async function memory() {
  const d = await get('apps'); if (!d) return; const max = d.items[0]?.mb || 1; const rep = C.memDays ? await get(`memory?days=${C.memDays}`) : null; const h = foldApps(rep ? rep.series : d.history);
  body(card(t('pc_memory'), html`<div class="hero-num num" style="font-size:38px">${d.mem ? (( d.mem.totalMB - d.mem.freeMB) / 1024).toFixed(1) : '–'}<small>/ ${d.mem ? (d.mem.totalMB / 1024).toFixed(0) : '–'} GB</small></div><div id="memChart" class="mt"></div>`, html`<span class="seg">${[0, 1, 7, 30].map((n) => html`<button class="${C.memDays === n ? 'on' : ''}" data-days="${n}">${n ? t(`days_${n}`) : t('last_hour')}</button>`)}</span>`),
    card(t('who_uses_mem'), html`<p class="muted small" style="margin-top:0">${t('end_hint')}</p>${pool(d.items.map((a) => ({ key: a.key, name: a.name, n: a.mb, can: a.end.ok })), (a) => appColor.get(a.name) || 'var(--s-other)')}${fold('mem-list', t('pi_list'), d.items.slice(0, 40).map((a) => memRow(a, max)), { note: String(d.items.length) })}<div class="faint small mt">${t('mem_note')}</div>`));
  areaChart($('#memChart'), h, { label: t('pc_memory'), gap: rep ? rep.stepMs * 1.5 : 5 * 60000, long: C.memDays > 1, nameOf: (id) => (id === '_other' ? t('other') : id), colorOf: (id) => (id === '_other' ? 'var(--s-other)' : appColor.get(id)) });
  bind('[data-days]', (x) => { C.memDays = Number(x.days); memory(); }); bind('[data-end]', (x) => confirmRun('end', { key: x.end })); bind('[data-force]', (x) => confirmRun('end', { key: x.force, force: true }));
}

// ================= startup, updates, network =================
async function startup() {
  const d = await get('startup'); if (!d) return; const inner = bootBody(d.items); sceneUpdate();
  body(card(t('pc_startup'), inner, html`<span class="faint small plain">${t('on_n', { n: d.items.filter((e) => e.enabled).length, m: d.items.length })}</span>`));
  $('#pcBody').querySelectorAll('[data-st]').forEach((c) => { c.onchange = async () => { const want = c.checked; c.checked = !want; await confirmRun('startup', { id: c.dataset.st, on: want }); }; }); bind('[data-bootgo]', (x) => bootGo(x.bootgo));
}
async function updates() {
  const d = await get('updates'); if (!d) return; const l = d.items || [];
  body(card(t('pc_updates'), html`${d.error ? html`<div>${pill('warning', d.error)}</div>` : !d.at ? html`<p class="muted">${t('updates_never')}</p>` : l.length ? html`<div class="list">${l.map((u) => html`<label class="it">${d.canInstall ? html`<input type="checkbox" class="cb" data-up="${u.id}" ${C.upd.has(u.id) ? raw('checked') : ''}>` : ''}<div class="grow"><div class="name">${u.name}</div><div class="faint small">${u.id}</div></div><span class="small num">${u.from} → <b>${u.to}</b></span></label>`)}</div>${d.canInstall ? html`<div class="row mt"><button class="btn sm" id="upAll">${t('select_all')}</button><span class="grow"></span><button class="btn primary" id="upGo">${t('update_sel')}</button></div>` : html`<div class="mt small muted">${t('update_by_hand')} <code>${d.command || ''}</code></div>`}` : pill('good', t('updates_none'))}<div class="faint small mt">${t('updates_note')}</div>`, html`<span class="faint small plain">${d.at ? ago(d.at) : ''}</span><button class="btn sm" id="upCheck">${t('check_now')}</button>`));
  $('#upCheck').onclick = async (e) => { e.target.disabled = true; e.target.textContent = t('scanning'); await api('/api/computer/updates', { method: 'POST', body: {} }); updates(); };
  $('#pcBody').querySelectorAll('[data-up]').forEach((c) => { c.onchange = () => { if (c.checked) C.upd.add(c.dataset.up); else C.upd.delete(c.dataset.up); }; });
  if ($('#upAll')) $('#upAll').onclick = () => { for (const u of l) C.upd.add(u.id); updates(); }; if ($('#upGo')) $('#upGo').onclick = async () => { if (await confirmRun('update', { ids: [...C.upd] })) C.upd.clear(); };
}
async function network() {
  const d = await get('network'); if (!d) return; const part = (scope) => d.ports.filter((p) => p.scope === scope);
  const list = (l) => (l.length ? html`<div class="list">${l.map((p) => row(html`<div class="name"><span class="num">${p.dynamic ? t('dyn_port') : p.port}</span> ${p.service ? svcName(p.service) : p.name}</div><div class="faint small">${p.known ? t(`pt_${p.known.replace(/-/g, '_')}`) : p.service ? p.name : t('pt_unknown')}</div>`, html`${p.risky ? pill('critical', t('risky')) : ''}${p.ok ? '' : html`${pill('warning', t('new_port'))}<button class="btn sm" data-ok="${p.key}">${t('i_know')}</button>`}`))}</div>` : html`<div class="faint small">${t('none')}</div>`);
  body(html`<section class="glass card calm rd-w">${radar(d.ports, (p) => (p.service ? svcName(p.service) : p.name))}<div><h2>${t('net_all')}</h2><p class="muted small" style="margin-top:0">${t('net_all_hint')}</p>${list([...part('all'), ...part('lan')])}<h2 class="mt">${t('net_tail')}</h2><p class="muted small" style="margin-top:0">${t('net_tail_hint')}</p>${list(part('tailnet'))}</div></section>`);
  bind('[data-ok]', async (x) => { await api('/api/computer/ports/ok', { method: 'POST', body: { key: x.ok } }); network(); });
}

// ================= backup, power, automation =================
const slug = (x, used) => { const b = String(x).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'; let id = b; let n = 2; while (used.has(id)) id = `${b}-${n++}`; return id; };
const saveSettings = async (b) => { const r = await api('/api/computer/settings', { method: 'PUT', body: b }); toast(r.ok ? t('saved') : `✕ ${r.data.error}`, 5000); return r.ok; };
const strip = ({ last, lastResult, sameDisk, overdue, ...b }) => b;
async function backup() {
  const d = await get('backup'); if (!d) return;
  body(card(t('copies'), html`<p class="muted small" style="margin-top:0">${t('copies_hint')}</p>${d.copies.length ? html`<div class="list">${d.copies.map((b, i) => row(html`<div class="name">${b.name} ${b.overdue ? pill('warning', t(b.last ? 'overdue' : 'never_run')) : b.lastResult?.ok === false ? pill('critical', t('failed')) : pill('good', t('up_to_date'))}</div><div class="faint small path">${b.from} → ${b.to}</div><div class="faint small">${b.last ? `${t('last_run')} ${ago(b.last)} · ${t('copied_n', { n: b.lastResult.copied || 0 })}` : ''}${b.everyDays ? ` · ${t('every_days', { n: b.everyDays })}` : ''}${b.lastResult?.message ? ` · ${b.lastResult.message}` : ''}</div>${b.sameDisk ? html`<div class="small">${pill('warning', t('same_disk'))}</div>` : ''}`, html`<button class="btn sm" data-run="${b.id}">${t('copy_now')}</button><button class="btn sm danger" data-drop="${i}">${t('remove')}</button>`))}</div>` : ''}
      <form id="cpForm" class="form mt"><div class="grid2"><label class="fld"><span>${t('name')}</span><input name="name" required placeholder="${t('cp_name_ph')}"></label><label class="fld"><span>${t('cp_every')}</span><select name="every">${[['', t('cp_manual')], [1, t('every_days', { n: 1 })], [7, t('every_days', { n: 7 })], [30, t('every_days', { n: 30 })]].map(([v, l]) => html`<option value="${v}" ${v === 7 ? raw('selected') : ''}>${l}</option>`)}</select></label><label class="fld"><span>${t('cp_from')}</span><input name="from" required placeholder="D:\\photos"></label><label class="fld"><span>${t('cp_to')}</span><input name="to" required placeholder="E:\\backup\\photos"></label></div><div class="row"><span class="grow"></span><button class="btn sm primary" type="submit">＋ ${t('add')}</button></div></form>`),
    card(t('at_risk'), html`<p class="muted small" style="margin-top:0">${t('at_risk_hint')}</p>${d.atRisk.length ? html`<div class="list">${d.atRisk.map((p) => row(html`<div class="name">${p.name}</div><div class="faint small path">${p.path}</div>`, pill(p.code === 'no-git' || p.code === 'no-remote' ? 'warning' : 'idle', t(`ar_${p.code.replace(/-/g, '_')}`, { n: p.n || 0 }))))}</div>` : pill('good', t('at_risk_none'))}`));
  bind('[data-run]', (x) => confirmRun('copy', { id: x.run }));
  bind('[data-drop]', async (x) => { const b = d.copies[+x.drop]; if (await modal(html`<h3>${t('cp_remove', { x: b.name })}</h3><p class="muted small">${t('cp_remove_hint')}</p>`, { go: t('remove'), cls: 'danger' }) === true) { await saveSettings({ backups: d.copies.filter((_, i) => i !== +x.drop).map(strip) }); backup(); } });
  $('#cpForm').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const used = new Set(d.copies.map((b) => b.id)); if (await saveSettings({ backups: [...d.copies.map(strip), { id: slug(f.name, used), name: f.name, from: f.from, to: f.to, everyDays: Number(f.every) || undefined }] })) backup(); };
}
async function power() {
  const d = await get('power'); if (!d) return; const w = [['lock', '🔒'], ['sleep', '☾'], ['restart', '↻'], ['shutdown', '⏻']];
  body(card(t('power_now'), html`<p class="muted small" style="margin-top:0">${t('power_hint')}</p><div class="row"><label class="row small">${t('in')} <select id="pwIn">${[60, 300, 900, 1800, 3600, 7200].map((s) => html`<option value="${s}">${s < 3600 ? `${s / 60} ${t('unit_min')}` : `${s / 3600} ${t('unit_hours')}`}</option>`)}</select></label>${w.map(([a, i]) => html`<button class="btn ${a === 'lock' ? '' : 'danger'}" data-pw="${a}"><span aria-hidden="true">${i}</span> ${t(`pw_${a}`)}</button>`)}</div>
      ${d.wake.length ? html`<div class="mt small muted">${t('wake_title')}</div><div class="row">${d.wake.map((x) => html`<button class="btn sm" data-wake="${x.name}">${t('pw_wake')}: ${x.name}</button>`)}</div>` : html`<div class="faint small mt">${t('wake_none')}</div>`}`),
    card(t('stay_awake'), html`<div class="form">${['off', 'busy', 'always'].map((k) => html`<label class="row" style="flex-wrap:nowrap"><input type="radio" class="cb" name="aw" value="${k}" ${d.keepAwake === k ? raw('checked') : ''}> <span>${t(`aw_${k}`)}</span></label>`)}</div><div class="faint small mt">${d.awake ? t('awake_now') : d.awakeNo != null ? t('awake_no', { x: d.awakeNo || '–' }) : ''}${d.busy.length ? ` ${t('busy_with', { x: d.busy.join(', ') })}` : ''}</div>`),
    card(t('sleep_at'), html`<p class="muted small" style="margin-top:0">${t('sleep_at_hint')}</p><div class="list">${d.sleepAt.map((s, i) => html`<div class="it"><b class="num">${s.at}</b><span class="grow small muted">${s.days?.length ? s.days.map((x) => t(x)).join(' ') : t('every_day')}</span><button class="btn sm" data-sx="${i}">${t('remove')}</button></div>`)}</div><form id="slForm" class="row mt"><input type="time" name="at" required aria-label="${t('time')}" value="02:00"><button class="btn sm" type="submit">＋ ${t('add')}</button></form>`));
  bind('[data-pw]', (x) => confirmRun('power', { action: x.pw, delaySec: Number($('#pwIn').value) })); bind('[data-wake]', (x) => confirmRun('power', { action: 'wake', mac: x.wake }));
  $('#pcBody').querySelectorAll('[name=aw]').forEach((r) => { r.onchange = async () => { await saveSettings({ power: { keepAwake: r.value } }); setTimeout(power, 300); }; });
  bind('[data-sx]', async (x) => { await saveSettings({ power: { sleepAt: d.sleepAt.filter((_, i) => i !== +x.sx) } }); power(); });
  $('#slForm').onsubmit = async (e) => { e.preventDefault(); if (await saveSettings({ power: { sleepAt: [...d.sleepAt, { at: new FormData(e.target).get('at'), days: [], enabled: true }] } })) power(); };
}
const UNIT = { 'disk-below': 'GB', 'ram-below': 'GB', 'vram-below': 'GB', 'gpu-hot': '°C' };
async function auto() {
  const d = await get('automation'); if (!d) return; const svcs = S.cfg.services.filter((s) => !s.self); const modes = (await api('/api/modes')).data?.modes || []; const far = S.cfg.linked && !S.demo ? ((await api('/api/all/choices').catch(() => null))?.data || []).filter((r) => r.ok) : []; const k = (s) => s.replace(/-/g, '_');
  const say = (r) => `${t(`wh_${k(r.when.type)}`, { x: r.when.type === 'service-down' ? svcName(r.when.value) : `${r.when.value}`, d: r.when.drive || 'C' })} → ${r.do.on ? `${r.do.on}: ` : ''}${t(`do_${r.do.type}`, { x: r.do.on ? [...(far.find((y) => y.name === r.do.on)?.[r.do.type === 'mode' ? 'modes' : 'services'] || [])].find((y) => y.id === r.do.target)?.name || r.do.target : r.do.type === 'mode' ? modes.find((m) => m.id === r.do.target)?.name || r.do.target : r.do.type === 'notify' ? r.do.text || '' : svcName(r.do.target) })}`;
  body(card(t('pc_auto'), html`<p class="muted small" style="margin-top:0">${t('auto_hint')}</p><div class="list">${d.rules.map((r, i) => html`<div class="it"><span class="switch"><input type="checkbox" data-ron="${i}" ${r.enabled !== false ? raw('checked') : ''} aria-label="${r.name}"><i></i></span><div class="grow"><div class="name">${r.name || r.id}</div><div class="faint small">${say(r)}</div></div><button class="btn sm" data-rx="${i}">${t('remove')}</button></div>`)}</div>
      <form id="ruForm" class="form mt"><div class="grid2"><label class="fld"><span>${t('name')}</span><input name="name" required placeholder="${t('ru_name_ph')}"></label><label class="fld"><span>${t('ru_when')}</span><select name="when">${d.when.map((w) => html`<option value="${w}">${t(`wt_${k(w)}`)}</option>`)}</select></label><label class="fld" id="ruVal"></label><label class="fld"><span>${t('ru_do')}</span><select name="do">${d.do.map((w) => html`<option value="${w}">${t(`dt_${w}`)}</option>`)}</select></label>${far.length ? html`<label class="fld" id="ruOnF"><span>${t('ru_on')}</span><select name="on"><option value="">${t('ru_here')}</option>${far.map((r) => html`<option>${r.name}</option>`)}</select></label>` : ''}<label class="fld" id="ruTo"></label></div><div class="row"><span class="grow"></span><button class="btn sm primary" type="submit">＋ ${t('add')}</button></div></form>`),
    card(t('ru_log'), d.log.length ? html`<div class="list">${d.log.slice(0, 15).map((l) => row(html`<b>${l.name}</b> <span class="faint small">${l.message}</span>`, html`<span class="faint small">${ago(l.at)}</span>${pill(l.ok ? 'good' : 'critical', t(l.ok ? 'done' : 'failed'))}`, 'small'))}</div>` : html`<div class="faint small">${t('none')}</div>`));
  const f = $('#ruForm'); const opt = (l) => l.map((s) => html`<option value="${s.id}">${s.name || s.id}</option>`);
  const draw = () => {
    const w = f.elements.when.value; const a = f.elements.do.value; const on = a === 'notify' ? null : far.find((r) => r.name === f.elements.on?.value); if ($('#ruOnF')) $('#ruOnF').style.display = a === 'notify' ? 'none' : ''; const svcsOn = on ? on.services : svcs; const modesOn = on ? on.modes : modes;
    set($('#ruVal'), html`<span>${t(`wv_${k(w)}`)}</span>${w === 'service-down' ? html`<select name="value">${opt(svcs)}</select>` : w === 'time' ? html`<input type="time" name="value" value="08:00" required>` : UNIT[w] ? html`<span class="row nowrap"><input type="number" name="value" min="1" max="100000" required value="${w === 'gpu-hot' ? 85 : w === 'disk-below' ? 30 : 4}">${w === 'disk-below' ? html`<select name="drive">${(S.st.disks || []).map((x) => html`<option>${x.name}</option>`)}</select>` : ''} ${UNIT[w]}</span>` : html`<input name="value" required placeholder="HD-Player">`}`);
    set($('#ruTo'), a === 'notify' ? html`<span>${t('ru_text')}</span><input name="target" placeholder="">` : html`<span>${t('ru_target')}</span><select name="target" required>${opt(a === 'mode' ? modesOn : a === 'unload' ? svcsOn.filter((s) => s.gpu) : svcsOn)}</select>`);
  };
  f.elements.when.onchange = draw; f.elements.do.onchange = draw; if (f.elements.on) f.elements.on.onchange = draw; draw(); const save = async (rules) => { if (await saveSettings({ automations: rules })) auto(); };
  $('#pcBody').querySelectorAll('[data-ron]').forEach((c) => { c.onchange = () => save(d.rules.map((r, i) => (i === +c.dataset.ron ? { ...r, enabled: c.checked } : r))); }); bind('[data-rx]', (x) => save(d.rules.filter((_, i) => i !== +x.rx)));
  f.onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); const used = new Set(d.rules.map((r) => r.id)); save([...d.rules, { id: slug(v.name, used), name: v.name, when: { type: v.when, value: UNIT[v.when] ? Number(v.value) : v.value, ...(v.drive ? { drive: v.drive } : {}) }, do: { type: v.do, ...(v.do === 'notify' ? { text: v.target } : { target: v.target, ...(v.on ? { on: v.on } : {}) }) } }]); };
}

const VIEW = { home, space, memory, history: () => vitals(body, get), startup, updates, network, backup, power, auto };

