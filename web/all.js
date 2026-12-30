// Working together: what the linked computers do as one. Four parts: how they
// are, the projects that sit on several of them, the work that is going on, and
// how they are set up. Everything comes from every computer; a button acts on
// the one it belongs to. Any number of computers, not only two.
import { $, S, html, raw, ago, gb, toast, api, dialog } from './app.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { paint } from './projects.js';
import { alertText } from './signin.js';
import { older, guestsOf, kindOf, needsOf, sameProjects } from './compare.js';
import { goTo } from './machines.js';
import { rig, sceneUpdate } from './scene.js';
import { ACROSS, acrossClick, handBtn, setupBind, waitBind, waitList } from './across.js';
import { BATCH, batchBind, batchClick, batchSkeleton, batchView } from './batch.js';
import { SHARE, filesBind, filesLoad, filesSkeleton, filesView, shareClick } from './share.js';
import { selfRow, selfTurn } from './selfup.js';
import { upBar, upEnd, upStep } from './upbar.js';
import { PC_ICON, map, sharedBind, sharedSkeleton, sharedStay, sharedView } from './shared.js';

const W = { rows: null, open: [], log: [], up: {}, busy: new Set(), pull: '', t: null };
export const at = (r) => (r.here ? '' : `/at/${encodeURIComponent(r.name ?? r.c)}`); // where that computer's API and pages are, from here
export const link = (r, hash) => (r.here ? `#${hash}` : `${at(r)}/#${hash}`);
export const post = async (base, path, body) => { if (S.demo && (base || path === '/api/all/watch')) return { ok: false, status: 409, data: { message: t('link_demo') } }; const r = await fetch(base + path, { method: 'POST', credentials: 'same-origin', headers: { 'x-localdeck': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }; };
export const rowsNow = () => W.rows || [];
const sep = () => (getLang() === 'en' ? ', ' : '、');

const TABS = ['', 'batch', 'projects', 'files', 'work', 'setup']; export const allTab = () => { const x = location.hash.split('/')[1] || ''; return location.hash.startsWith('#all') && TABS.includes(x) ? x : ''; };
const BODY = {
  '': () => html`<section class="glass card slim load" id="alLead"></section>${rig() ? html`<div class="grid al-c" id="alCards"></div>` : html`<section class="glass card calm" id="alChain"><div class="ln load" id="alCards"></div></section>`}
    <div class="grid talk"><section class="glass card calm"><h2>${t('al_need')}</h2><div class="load" id="alNeed"></div></section><section class="glass card calm"><h2>${t('al_tab_projects')}<span class="spacer"></span><a class="h-a" href="#all/projects">${t('sh_more')} →</a></h2><div class="load" id="alMini"></div></section></div>`,
  projects: () => sharedSkeleton(),
  files: () => filesSkeleton(),
  batch: () => batchSkeleton(),
  work: () => html`<section class="glass card calm"><h2>${t('al_talk')}</h2><div class="load wk" id="alTalk"></div></section><div class="grid talk"><section class="glass card calm"><h2>${t('wt_t')}</h2><div class="load" id="alWait"></div><form id="alWrite" class="al-w"></form></section><section class="glass card calm"><h2>${t('todos')}</h2><div class="load" id="alTodo"></div></section></div>`,
  setup: () => html`<section class="glass card calm"><h2>${t('su_t')}</h2><div class="load" id="alSetupB"></div></section><section class="glass card calm" id="alLog"></section>`,
};
export const allSkeleton = () => { const cur = allTab(); return html`<nav class="subtabs glass" aria-label="${t('nav_all')}">${TABS.map((x) => html`<a href="#all${x ? `/${x}` : ''}" class="${x === cur ? 'on' : ''}" ${x === cur ? raw('aria-current="page"') : ''}>${t(`al_tab_${x || 'home'}`)}</a>`)}</nav><div class="stack aip">${BODY[cur]()}</div>`; };
export const allStay = sharedStay; export const allPick = () => { sharedView(); if (innerWidth < 760) $('#shOne')?.scrollIntoView({ block: 'start' }); };
export function allBind() {
  clearTimeout(W.t); $('#view').onclick = click; allView(); sharedBind(); if (W.rows) bindWork(); load().then(bindWork);
}
const bindWork = () => { if ($('#sfBox')) filesBind(); if ($('#bqForm') && !$('#bqForm').onsubmit) batchBind(); if ($('#alWrite') && !$('#alWrite').onsubmit) waitBind(); if ($('#alSetupB')) setupBind(); };
export const allAhead = () => (W.rows ? null : load(true));
export async function load(once = false, fresh = false) {
  const r = await api(`/api/all${fresh ? '?fresh=1' : ''}`).catch(() => null); if (r?.ok) { W.rows = r.data.rows; W.open = r.data.open; W.log = r.data.log; allView(); sceneUpdate(); if (!once && $('#sfBox')) filesLoad(); } if (once) return; clearTimeout(W.t); W.t = setTimeout(() => { if (S.view === 'all' && !document.hidden) load(); else if (S.view === 'all') W.t = setTimeout(load, 10000); }, 10000);
}

export function allView() {
  if (!W.rows || S.view !== 'all') return; const rows = W.rows; if ($('#alLead')) front(rows); else if ($('#shMap')) sharedView(rows); else if ($('#sfBox')) filesView(); else if ($('#bqList')) batchView(); else if ($('#alTalk')) { talks(rows); waitList(rows); todo(rows); } else if ($('#alLog')) outages();
}
function front(rows) {
  const nd = needsOf(rows); const off = rows.filter((r) => !r.ok && r.code !== 'old'); const old = rows.filter((r) => r.code === 'old'); const names = (l) => l.map((r) => r.name).join(sep()); const bad = nd.some((x) => x.rank < 3 && x.kind !== 'ai');
  const kind = bad ? 'critical' : nd.length || off.length || old.length ? 'warning' : 'good';
  paint($('#alLead'), html`<div class="status ${kind}"><span class="status-i" aria-hidden="true">${kind === 'good' ? '✓' : '!'}</span><b>${nd.length ? t('al_n', { n: nd.length }) : off.length ? t('al_off', { x: names(off) }) : old.length ? t('al_oldv', { x: names(old) }) : t('al_ok')}</b><span class="muted">${nd.length && off.length ? t('al_off', { x: names(off) }) : t('al_on', { n: rows.length - off.length })}</span></div>`);
  const l = sameProjects(rows); paint($('#alCards'), rows.map(rig() ? plate : (r) => node(r, l))); paint($('#alNeed'), nd.length ? nd.slice(0, 14).map(needRow) : html`<p class="okline">${icon('check')}${t('al_need_none')}</p>`);
  const open = l.filter((x) => x.state !== 'same'); const show = [...open, ...l.filter((x) => x.state === 'same')].slice(0, 6); paint($('#alMini'), l.length ? html`${map(show, rows)}${l.length > show.length ? html`<p class="faint">${t('and_more', { n: l.length - show.length })}</p>` : ''}` : html`<p class="muted">${t('sh_none')}</p>`);
}

// ---------- the computers, side by side on one line ----------
// Each one hangs on the line that joins them; its meters are columns of lights.
const lights = (name, v, title, warn = 0.9, bad = 0.96) => html`<div class="lt ${v >= bad ? 'bad' : v >= warn ? 'warn' : ''}" title="${title}"><div class="lt-c" role="img" aria-label="${name} ${Math.round(v * 100)}%"><i style="height:${(Math.max(1, Math.min(12, Math.round(v * 12))) / 12 * 100).toFixed(2)}%"></i></div><b class="num">${Math.round(v * 100)}<small>%</small></b><span>${name}</span></div>`;
function node(r, shared) {
  const m = r.mem; const g = r.gpu; const known = Boolean(r.version); const talk = (r.ai || []).length; const wait = (r.ai || []).filter((x) => x.state === 'waiting').length; const u = W.up[r.name]; const kind = r.ok ? (r.alerts?.length || r.services?.down.length ? 'warning' : 'good') : r.code === 'old' ? 'warning' : 'critical'; const n = shared.filter((p) => p.on.some((o) => o.c === r.name)).length; const low = (r.disks || []).filter((d) => d.freeGB / (d.usedGB + d.freeGB || 1) < 0.1);
  return html`<section class="ln-n ${kind} ${r.ok ? '' : 'off'}"><div class="ln-w"><span class="ln-d">${icon(PC_ICON[kindOf(r)])}<i></i></span></div><h3>${r.name}</h3><p class="ln-s">${r.here ? t('al_here') : r.ok ? t('ln_on') : t(`peer_${r.code}`, { x: '' })}${!r.ok && r.at ? html`<br>${t('al_old', { x: ago(r.at) })}` : ''}</p>
    ${known ? html`<div class="lts">${g ? lights(t('vram'), g.usedMB / g.totalMB, `${gb(g.usedMB)} / ${gb(g.totalMB)}`, 0.92, 0.97) : ''}${m ? lights(t('ram'), 1 - m.freeMB / m.totalMB, `${gb(m.totalMB - m.freeMB)} / ${gb(m.totalMB)}`) : ''}${r.cpuPct != null ? lights('CPU', r.cpuPct / 100, `${r.cpuPct}%`) : ''}${(r.disks || []).slice(0, 3).map((d) => lights(`${t('disk')} ${d.name}`, d.usedGB / (d.usedGB + d.freeGB || 1), `${t('free')} ${Math.round(d.freeGB)} GB`))}</div>
      <ul class="ln-l">${low.map((d) => html`<li class="warn">${t('ln_low', { d: d.name, n: Math.round(d.freeGB) })}</li>`)}${r.services?.total ? html`<li class="${r.services.up < r.services.total ? 'warn' : ''}">${t('ln_sv', { n: r.services.up, m: r.services.total })}</li>` : ''}${talk ? html`<li class="${wait ? 'warn' : ''}">${t('al_talks', { n: talk })}${wait ? ` · ${t('rg_wait', { n: wait })}` : ''}</li>` : ''}${n ? html`<li>${t('ln_sh', { n })}</li>` : ''}${guestLine(r).map((x) => html`<li>${x}</li>`)}</ul>` : ''}
    <footer class="row">${r.here ? '' : html`<button class="btn sm primary" data-go="${r.name}">${t('sw_go')}</button>`}${upd(r, u)}</footer>${auto(r)}</section>`;
}

// the phones and tablets it is open on, by name
const guestLine = (r) => guestsOf([r]).map((g) => html`<span class="al-g ${g.now ? 'on' : ''}">${icon(g.kind)}<b>${g.name || t(`gs_${g.kind}`)}</b> ${g.now ? t('gs_now') : t('gs_was', { x: ago(g.at) })}</span>`);

// the same as a plate of gauges, for the rig style: what its model does not show already
const cells = (n, on, bad = 0) => html`<div class="rg-dots" aria-hidden="true">${Array.from({ length: Math.min(n, 24) }, (_, i) => html`<i class="${i < on ? 'on' : i < on + bad ? 'no' : ''}"></i>`)}</div>`;
function plate(r) {
  const known = Boolean(r.version); const u = W.up[r.name]; const s = r.services; const ai = r.ai || []; const wait = ai.filter((x) => x.state === 'waiting').length; const busy = ai.filter((x) => x.state === 'busy').length; const p = known ? null : (S.st?.peers || []).find((x) => x.name === r.name && x.ok); const sv = s || p?.services; const kind = r.ok ? (r.alerts?.length || s?.down.length ? 'warning' : 'good') : r.code === 'old' ? 'warning' : 'critical'; const m = r.mem;
  return html`<section class="glass card al-k rg-pc ${kind} ${r.ok ? '' : 'off'}"><header class="row"><i class="hm-d ${kind}"></i><b class="mc-n">${r.name}</b><span class="faint small">${r.here ? t('al_here') : ''}</span><span class="grow"></span>${r.here ? '' : html`<button class="btn sm" data-go="${r.name}">${t('sw_go')}</button>`}</header>
    ${r.ok ? '' : html`<p class="small muted">${t(`peer_${r.code}`, { x: '' })}${r.at ? html` ${t('al_old', { x: ago(r.at) })}` : ''}</p>`}
    <div class="rg-g">${m ? html`<div class="rg-c rg-n"><span>${t('ram')}</span><b class="num">${Math.round((m.totalMB - m.freeMB) / 1024)}<small>/ ${Math.round(m.totalMB / 1024)} GB</small></b></div>` : ''}${(r.disks || []).map((d) => { const v = d.usedGB / (d.usedGB + d.freeGB || 1); return html`<div class="rg-c ${v > 0.96 ? 'bad' : v > 0.9 ? 'warn' : ''}"><span>${t('disk')} ${d.name}</span><b class="num">${Math.round(d.usedGB)}<small>/ ${Math.round(d.usedGB + d.freeGB)} GB</small></b><div class="rg-m" role="img" aria-label="${Math.round(v * 100)}%"><i style="width:${(v * 100).toFixed(1)}%"></i></div></div>`; })}
      ${sv?.total ? html`<div class="rg-c"><span>${t('services')}</span><b class="num">${sv.up}<small>/ ${sv.total}</small></b>${cells(sv.total, sv.up, sv.total - sv.up)}</div>` : ''}${ai.length ? html`<div class="rg-c"><span>${t('cl_talks')}</span><b class="num">${ai.length}<small>${wait ? t('rg_wait', { n: wait }) : busy ? t('rg_busy', { n: busy }) : t('rg_idle')}</small></b><div class="rg-dots" aria-hidden="true">${ai.slice(0, 24).map((x) => html`<i class="${x.state === 'waiting' ? 'ask' : x.state === 'busy' ? 'on' : ''}"></i>`)}</div></div>` : ''}${r.guests?.length ? html`<div class="rg-c al-gs"><span>${t('gs_t')}</span>${guestLine(r)}</div>` : ''}</div>
    <footer class="row al-v"><span class="faint small">LocalDeck ${r.version || '–'}</span><span class="grow"></span>${upd(r, u)}</footer>${auto(r)}</section>`;
}

// ---------- keeping them up to date ----------
// One look covers all of them, and one yes can too. The others go first: this
// one takes the page and the way to them along when it restarts.
function upd(r, u) {
  if (W.busy.has(r.name)) return upBar(r.name) || html`<span class="small"><span class="spin"></span> ${t('up_doing')}</span>`; if (!r.ok || r.code === 'old') return ''; const top = W.rows.reduce((v, x) => (older(v, x.version) ? x.version : v), r.version);
  if (!u) return older(r.version, top) ? html`<button class="btn sm primary" data-up="do" data-c="${r.name}">${t('up_to', { v: top })}</button>` : html`<button class="btn sm" data-up="look" data-c="${r.name}">${t('up_look')}</button>`; if (u.wait) return html`<span class="small muted"><span class="spin"></span> ${t('up_looking')}</span>`;
  if (u.can) return html`<button class="btn sm primary" data-up="do" data-c="${r.name}">${t('up_do', { n: u.behind })}</button>`; return html`<span class="small muted">${why(u)}</span>`;
}
// by itself: a switch for each computer; one that is too old for it says so
const auto = (r) => (!r.ok || r.code === 'old' || !r.version ? '' : r.self ? selfRow(r.self, r.name) : html`<p class="au small muted">${t('au_old')}</p>`);
export const why = (u) => (u.why ? t(`up_${u.why.replace(/-/g, '_')}`) : t('up_ok'));
const upRows = () => (W.rows || []).filter((r) => (r.ok || r.here) && r.code !== 'old');
async function look() {
  if (S.demo) { for (const r of upRows()) W.up[r.name] = r.name === 'nas' ? {} : { can: true, behind: 2, commits: ['Demo: a faster overview', 'Demo: fixes'], auto: r.here }; return allView(); }
  for (const r of upRows()) W.up[r.name] = { wait: true }; allView(); await Promise.all(upRows().map(async (r) => { const x = await fetch(`${at(r)}/api/update?fresh=1`, { credentials: 'same-origin' }).then((y) => y.json()).catch(() => null); W.up[r.name] = x && !x.error ? x : { why: 'offline' }; allView(); }));
}
async function update(first) {
  if (!W.up[first.name]?.can) await look(); const l = upRows(); const can = l.filter((r) => W.up[r.name]?.can && !W.busy.has(r.name)); if (!can.length) return toast(`${first.name}：${why(W.up[first.name] || {})}`, 6000); const on = new Set(can.map((r) => r.name)); const most = can.map((r) => W.up[r.name]).sort((x, y) => y.behind - x.behind)[0];
  const yes = dialog(html`<h3>${t('up_ask')}</h3><div class="fbx-o" id="upPick">${l.map((r) => { const u = W.up[r.name] || {}; return html`<label class="fbx-r ${u.can ? '' : 'off'}"><input type="checkbox" value="${r.name}" ${u.can ? raw('checked') : raw('disabled')}><span class="grow"><b>${r.name}</b><small>${u.can ? `${t('up_n', { n: u.behind })}${u.auto ? '' : ` · ${t('up_hand')}`}` : why(u)}</small></span></label>`; })}</div>
    <p class="muted">${t('up_ask_s')}</p><details><summary>${t('up_what', { n: most.behind })}</summary><ul class="lead-l">${most.commits.slice(0, 12).map((c) => html`<li>${c}</li>`)}</ul></details>`, [{ label: t('cancel'), value: false }, { label: t('up_go'), value: true, cls: 'primary' }]);
  $('#upPick').onchange = (e) => { if (e.target.checked) on.add(e.target.value); else on.delete(e.target.value); }; if (!await yes) return; const pick = can.filter((r) => on.has(r.name)); if (S.demo) return toast(t('up_demo'));
  for (const r of pick) W.busy.add(r.name); allView(); await Promise.all(pick.filter((r) => !r.here).map(updateOne)); const me = pick.find((r) => r.here); if (me) await updateOne(me); else load(true, true);
}
const health = (r) => fetch(`${at(r)}/api/health`, { credentials: 'same-origin', signal: AbortSignal.timeout(8000) }).then((y) => (y.ok ? y.json() : null)).then((h) => (h?.name === 'localdeck' ? h : null)).catch(() => null);
export async function updateOne(r, shown = () => {}) {
  const over = () => { upEnd(r.name, false); W.busy.delete(r.name); delete W.up[r.name]; allView(); }; const was = (await health(r))?.tick || 0; upStep(r.name, 1); allView(); shown(); let x = await post(at(r), '/api/update', {}); if (x.data.code === 'working') { if (!await dialog(html`<h3>${t('up_working', { x: r.name })}</h3><p class="muted">${t('up_working_s')}</p>`, [{ label: t('cancel'), value: false }, { label: t('up_go'), value: true, cls: 'danger' }])) return over(); x = await post(at(r), '/api/update', { force: true }); }
  if (!x.ok) { over(); return toast(`✕ ${r.name}：${x.data.message || t(`up_${String(x.data.code || 'failed').replace('-', '_')}`)}`, 7000); }
  if (!x.data.restarts) { over(); return dialog(html`<h3>${t('up_done', { x: r.name })}</h3><p class="muted">${t('up_by_hand')}</p>`, [{ label: t('ok'), value: true }]); }
  // It ends and is started again. It is back when it answers after a silence, or counts from the start again;
  // it is ready when it has looked over that computer once.
  upStep(r.name, 2); allView(); const old = r.version; let gone = false; let back = false; const until = Date.now() + 180000;
  for (let i = 0; Date.now() < until; i++) {
    await new Promise((ok) => setTimeout(ok, 1500)); const h = await health(r); if (!back) { if (!h) { gone = true; continue; } if (!gone && !(h.tick < was) && i < 25) continue; back = true; upStep(r.name, 3); }
    if (!h?.tick) continue; const v = await fetch(`${at(r)}/api/update`, { credentials: 'same-origin' }).then((y) => (y.ok ? y.json() : null)).catch(() => null); if (!v) continue;
    await upEnd(r.name, true); over(); W.up[r.name] = v; allView(); toast(v.version === old && !gone ? `✓ ${t('up_done', { x: r.name })}` : `✓ ${t('up_now', { x: r.name, v: v.version })}`, 6000); if (r.here) setTimeout(() => location.reload(), 600); return;
  }
  over(); toast(`✕ ${t('up_silent', { x: r.name })}`, 9000);
}

// ---------- what needs a hand ----------
export const tag = (x) => html`<span class="tag al-t">${x.c}</span>`;
function needRow(x) {
  if (x.kind === 'ai') return html`<div class="need">${icon('chat')}<div class="grow"><b>${x.s.title || x.s.folder}</b> ${t(x.s.needs === 'ok' ? 'ses_ok' : 'ses_answer')}</div>${tag(x)}<a class="btn sm" href="${link(x, 'ai')}">${t('ses_reply')}</a></div>`;
  if (x.kind === 'down') return html`<div class="need">${icon('server')}<div class="grow"><b>${x.s.name}</b> ${t('al_stopped')}</div>${tag(x)}<button class="btn sm" data-start="${x.s.id}" data-c="${x.c}">${t('start')}</button></div>`;
  const a = alertText(x.a); return html`<div class="need">${icon('alert')}<div class="grow"><b>${a.title}</b>${a.body ? html` <span class="muted">${a.body}</span>` : ''}</div>${tag(x)}<a class="btn sm" href="${link(x, 'overview')}">${t('al_see')}</a></div>`;
}
// conversations by computer: one column each, the ones that wait for an answer first
function talks(rows) {
  const rank = { waiting: 0, busy: 1, idle: 2 }; const word = (s) => (s.state === 'waiting' ? t(s.needs === 'ok' ? 'ses_ok' : 'ses_answer') : t(s.state === 'busy' ? 'al_busy' : 'al_idle', { x: ago(s.since) }));
  paint($('#alTalk'), rows.map((r) => { const l = (r.ok && r.ai ? [...r.ai] : []).sort((a, b) => rank[a.state] - rank[b.state] || (b.since || 0) - (a.since || 0)); return html`<section class="wk-c ${r.ok ? '' : 'off'}"><h3>${icon(PC_ICON[kindOf(r)])}<b class="ellipsis">${r.name}</b><span>${l.length || ''}</span></h3>${l.length ? l.slice(0, 8).map((s) => { const x = { c: r.name, here: r.here, s }; return html`<div class="wk-t ${s.state}"><i></i><a class="grow plainlink" href="${link(x, 'ai')}"><b>${s.title || s.folder || s.ai}</b><small>${word(s)}</small></a>${handBtn(x)}</div>`; }) : html`<p class="muted">${r.ok ? t('ses_none') : t('al_off', { x: r.name })}</p>`}</section>`; }));
}
function todo(rows) {
  const l = rows.filter((r) => r.ok).flatMap((r) => (r.todos || []).map((x) => ({ c: r.name, here: r.here, x })));
  paint($('#alTodo'), l.length ? l.slice(0, 20).map(({ c, here, x }) => html`<div class="todo"><input type="checkbox" class="cb" data-tick="${x.id}" data-pid="${x.pid}" data-c="${c}" aria-label="${x.text}"><a class="grow plainlink" href="${link({ here, name: c }, `projects/${x.pid}`)}">${x.text} <span class="faint">${x.project}</span></a>${tag({ c })}</div>`) : html`<p class="muted">${t('todos_empty')}</p>`);
}
export const pullBtn = (o) => (o.ok && o.behind && !o.dirty ? html`<button class="btn sm primary" data-pull="${o.id}" data-c="${o.c}">${W.pull === o.c + o.id ? html`<span class="spin"></span>` : t('do_pull')}</button>` : '');

// ---------- when one was gone ----------
const span = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? t('n_min', { n: m }) : m < 2880 ? t('n_hour', { n: (m / 60).toFixed(m < 600 ? 1 : 0).replace(/\.0$/, '') }) : t('n_day', { n: Math.round(m / 1440) }); };
const clock = (x) => new Date(x).toLocaleString(getLang(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
// a week of each computer as a line, broken where it was gone
function outages() {
  const el = $('#alLog'); const l = [...W.open.map((o) => ({ ...o, to: null })), ...W.log]; const peers = W.rows.filter((r) => !r.here); const now = Date.now(); const week = 7 * 86400000; const from = now - week; const pos = (x) => ((Math.max(from, Math.min(now, x)) - from) / week * 100).toFixed(2);
  paint(el, html`<h2>${t('al_log')}</h2><div class="ol">${peers.map((r) => { const p = (S.st?.peers || []).find((x) => x.name === r.name); const on = p?.watch ?? !r.battery; const gone = l.filter((o) => o.name === r.name && (o.to || now) > from); return html`<div class="ol-r"><b>${icon(PC_ICON[kindOf(r)])}<span class="ellipsis">${r.name}</span></b><div class="ol-b">${gone.map((o) => html`<i class="${o.to ? '' : 'now'}" style="left:${pos(o.from)}%;width:${(pos(o.to || now) - pos(o.from)).toFixed(2)}%" title="${clock(o.from)} · ${t(`out_${o.why}`)} · ${span((o.to || now) - o.from)}"></i>`)}</div><label class="row small"><input type="checkbox" class="cb" data-watch="${r.name}" ${on ? raw('checked') : ''}>${t('al_watch')}</label></div>`; })}<div class="ol-r ol-x"><b></b><div>${Array.from({ length: 7 }, (_, i) => html`<span>${new Date(from + (i + 0.5) * 86400000).toLocaleDateString(getLang(), { weekday: 'short' })}</span>`)}</div><span></span></div></div>
    ${l.length ? l.slice(0, 8).map((o) => html`<div class="rec three"><b>${o.name}</b><span class="muted">${t(`out_${o.why}`)}</span><span class="${o.to ? 'faint' : ''}">${clock(o.from)} · ${o.to ? span(o.to - o.from) : t('out_still', { x: span(now - o.from) })}</span></div>`) : html`<p class="muted">${t('al_log_none')}</p>`}`);
}

// ---------- clicks ----------
async function click(e) {
  const a = e.target.closest(ACROSS); if (a) return acrossClick(a, allView); const sf = e.target.closest(SHARE); if (sf) return shareClick(sf, e); const bq = e.target.closest(BATCH); if (bq) return batchClick(bq); const b = e.target.closest('[data-go],[data-up],[data-au],[data-start],[data-pull],[data-watch],[data-tick]'); if (!b) return; const d = b.dataset; const r = W.rows.find((x) => x.name === d.c);
  if (d.au) { e.preventDefault(); const y = W.rows.find((x) => x.name === d.au); const x = await selfTurn(d.au, !y.self.on, at(y)); if (x) { y.self = x; allView(); } return; }
  if (d.go) return goTo(d.go); if (d.up === 'look') return look(r); if (d.up === 'do') return update(r);
  if (d.watch) { const x = await post('', '/api/all/watch', { name: d.watch, on: b.checked }); const p = (S.st?.peers || []).find((y) => y.name === d.watch); if (p) p.watch = b.checked; return toast(x.ok ? t('saved') : `✕ ${x.data.error}`); }
  if (d.tick) { await post(at(r), '/api/projects/todo', { id: d.pid, item: d.tick, op: 'done' }); return load(true, true); }
  if (d.start) { b.disabled = true; const x = await post(at(r), `/api/services/${encodeURIComponent(d.start)}/start`, {}); toast(x.ok ? t('al_started') : `✕ ${x.data.message || x.data.error}`, 6000); return setTimeout(() => load(true, true), 2500); }
  if (d.pull) { W.pull = d.c + d.pull; allView(); const x = await post(at(r), '/api/projects/do', { id: d.pull, what: 'pull' }); W.pull = ''; toast(x.ok ? `✓ ${x.data.message}` : `✕ ${x.data.message || x.data.error}`, 6000); return load(true, true); }
}
