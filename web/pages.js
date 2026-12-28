// How the pages present things, since 0.7: one sentence first, then groups by
// what they are for, and details folded away until asked for. Rings only for
// numbers that move all the time; "who is using it" is a labelled bar.
import { t, getLang } from './i18n.js';
import { $, S, html, raw, set, gb, one, big, ago, pill, svcName, gpuList, svcState, uptimeLine, act, doing, api, showLogExplain, editService } from './app.js';
import { handOver } from './agents.js';
import { icon } from './icons.js';
import { alertText } from './signin.js';
import { paint } from './projects.js';
import { placeIn } from './order.js';
import { bits, gaps } from './pictures.js';
import { sceneUpdate } from './scene.js';

const listText = (l) => l.join(getLang() === 'en' ? ', ' : '、');

// ---------- shared pieces ----------
// Folded details. Which ones are open is remembered, and survives the redraw every few seconds.
let open = {}; try { open = JSON.parse(localStorage.getItem('ld-open') || '{}'); } catch { /* fresh start */ }
export const fold = (id, title, content, { note = '', cls = '', start = false } = {}) => html`<details class="fold ${cls}" data-fold="${id}" ${(open[id] ?? start) ? raw('open') : ''}><summary><span class="fold-t">${title}</span>${note ? html`<span class="fold-n">${note}</span>` : ''}</summary><div class="fold-b">${content}</div></details>`;
document.addEventListener('toggle', (e) => {
  const id = e.target.dataset?.fold; if (!id || open[id] === e.target.open) return;
  open[id] = e.target.open; try { localStorage.setItem('ld-open', JSON.stringify(open)); } catch { /* private window */ }
}, true);

const LEAD_ICON = { good: '✓', warning: '!', critical: '!' };
export const lead = (kind, title, sub = '', more = '') => html`<div class="lead ${kind}"><span class="lead-i" aria-hidden="true">${LEAD_ICON[kind]}</span><div class="grow"><div class="lead-t">${title}</div>${sub ? html`<div class="lead-s">${sub}</div>` : ''}${more}</div></div>`;

// A bar in one colour, cut where one user ends and the next begins. The names
// under it are in the same order; everything small is lumped together.
function useBar({ title, value, unit, note, parts, total, fmt }) {
  const cls = (p, i) => (p.rest ? 'tr' : `t${i}`);
  return html`<div class="use"><div class="use-h"><span class="use-k">${title}</span><span class="use-v num">${value}<small>${unit}</small></span></div>
    <div class="mono" role="img" aria-label="${title}">${parts.map((p, i) => html`<i class="${cls(p, i)}" style="width:${Math.max(0.6, p.n / total * 100).toFixed(2)}%" title="${p.name} ${fmt(p.n)}"></i>`)}</div>
    <div class="use-l">${parts.map((p, i) => html`<span><i class="${cls(p, i)}"></i>${p.name} <b class="num">${fmt(p.n)}</b></span>`)}</div>${note || ''}</div>`;
}

// ---------- overview: the sentence on top ----------
export function leadBox() {
  const el = $('#leadBox'); if (!el) return; const st = S.st;
  const must = S.cfg.services.filter((s) => !s.optional); const up = must.filter((s) => st.statuses?.[s.id]?.up).length;
  const a = (st.alerts || []).map((x) => ({ ...x, ...alertText(x) }));
  const bad = a.some((x) => x.level === 'error') || up < must.length;
  const net = st.tailscale?.self?.dnsName || '';
  const kind = !a.length && up === must.length ? 'good' : bad ? 'critical' : 'warning';
  set(el, html`<div class="status ${kind}"><span class="status-i" aria-hidden="true">${LEAD_ICON[kind]}</span><b>${kind === 'good' ? t('lead_ok') : a.length ? t('lead_n', { n: a.length }) : t('lead_down', { n: must.length - up })}</b><span class="muted">${t('lead_up', { n: up, m: must.length })}</span><span class="grow"></span><span class="faint net">${net}</span></div>
    ${a.length ? html`<ul class="lead-l">${a.slice(0, 6).map((x) => html`<li><b>${x.title}</b>${x.body ? html` <span class="muted">${x.body}</span>` : ''} <span class="faint">${ago(x.since)}</span></li>`)}</ul>` : ''}`);
}

// ---------- overview: live rings and who uses what ----------
const R = 50;
const ringShell = (id, name) => html`<div class="ring-w" data-ring="${id}"><div class="ring">${raw(`<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="rt" cx="60" cy="60" r="${R}"/><circle class="rv" cx="60" cy="60" r="${R}" pathLength="100" stroke-dasharray="0 100"/><g class="rd"><circle cx="60" cy="${60 - R}" r="5"/></g><circle class="rc" cx="60" cy="60" r="39" pathLength="100" stroke-dasharray="16 84"/></svg>`)}<div class="ring-n num"><b>0</b><small>%</small></div></div><div class="ring-x"><div class="ring-k">${name}</div><div class="ring-s"></div><div class="ring-d"></div></div><div class="ring-by"></div></div>`;
const loadWord = (p) => (p >= 90 ? ['critical', 'load_full'] : p >= 65 ? ['warning', 'load_busy'] : p >= 25 ? ['good', 'load_some'] : ['good', 'load_idle']);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function setRing(id, pct, detail) {
  const w = document.querySelector(`[data-ring="${id}"]`); if (!w) return;
  w.hidden = pct == null; if (pct == null) return; const p = Math.max(0, Math.min(100, Math.round(pct)));
  const [kind, word] = loadWord(p); w.dataset.kind = kind;
  w.querySelector('.rv').setAttribute('stroke-dasharray', `${p} 100`); w.querySelector('.rd').style.transform = `rotate(${p * 3.6}deg)`;
  const spin = w.querySelector('.rc').getAnimations?.()[0]; if (spin) spin.playbackRate = 0.35 + p / 100 * 3; // turns faster under load
  const s = t(word); const sx = w.querySelector('.ring-s'); if (sx.textContent !== s) sx.textContent = s;
  if (detail != null) set(w.querySelector('.ring-d'), detail);
  const b = w.querySelector('.ring-n b'); const from = Number(b.textContent) || 0; clearInterval(w.count);
  if (calm.matches || from === p || document.hidden) { b.textContent = p; return; }
  let i = 0; w.count = setInterval(() => { i++; b.textContent = Math.round(from + (p - from) * (1 - (1 - i / 12) ** 3)); if (i >= 12) clearInterval(w.count); }, 50);
}
// Windows does not tell ordinary programs how hot the processor is; this is how to get it anyway.
export const cpuTempSteps = () => html`<p class="muted">${t('vt_no_win')}</p><ol class="ct-steps"><li>${t('ct_1')} <a href="https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases" target="_blank" rel="noopener">LibreHardwareMonitor ↗</a></li><li>${t('ct_2')}</li><li>${t('ct_3')}</li></ol><p class="muted">${t('ct_4')}</p>`;
// Under each ring: which programs, and how much each. What is left over is
// said too, in its own words: "other" for the processor, "unclear" for the
// graphics card, whose driver counts work it does not put a name to.
function ringBy(id, list, total, restKey, title) {
  const el = document.querySelector(`[data-ring="${id}"] .ring-by`); if (!el) return; const l = list.slice(0, 4); const rest = Math.round((total ?? 0) - l.reduce((a, x) => a + x.pct, 0)); const top = Math.max(10, ...l.map((x) => x.pct), rest);
  const row = (name, n, cls = '') => html`<li class="${cls}"><span class="ellipsis" title="${name}">${name}</span><b class="num">${n < 1 ? '<1' : Math.round(n)}%</b><i style="width:${(n / top * 100).toFixed(0)}%"></i></li>`;
  set(el, l.length ? html`<ul title="${title}">${l.map((x) => row(x.name, x.pct))}${rest >= 2 ? row(t(restKey), rest, 'rest') : ''}</ul>` : '');
}
export function nowBox() {
  const el = $('#nowBox'); const st = S.st; if (!el) return;
  if (!el.querySelector('[data-ring]')) set(el, html`<div class="rings">${ringShell('cpu', t('cpu'))}${ringShell('gpu', 'GPU')}</div><div class="uses" id="usesBox"></div>`);
  const g = st.gpu; const by = st.cpuBy || [];
  setRing('cpu', S.pulse?.cpuPct ?? st.cpuPct, st.cpuC != null ? `${st.cpuC}°C` : ''); ringBy('cpu', by, st.cpuPct, 'dn_other', t('by_cpu'));
  if (g) ringBy('gpu', st.gpuBy?.[g.index] || [], g.utilPct, 'by_unknown', t('by_gpu'));
  setRing('gpu', g ? S.pulse?.gpuPct ?? g.utilPct : null, st.cpuC != null && g?.tempC != null ? `${g.tempC}°C` : ''); // both rings say it or neither, so the lists below start level
  usesBox();
}
export function pulse() { if (S.view !== 'overview' || !S.pulse) return; setRing('cpu', S.pulse.cpuPct); if (S.st?.gpu) setRing('gpu', S.pulse.gpuPct); const v = $('#memNow'); if (v && S.pulse.usedMB) set(v, big(S.pulse.usedMB / 1024)); }

export const FOLDER = { users: 'dn_users', programdata: 'dn_programdata', 'program files': 'dn_programs', 'program files (x86)': 'dn_programs86', 'hiberfil.sys': 'dn_hiber', 'pagefile.sys': 'dn_page', '$recycle.bin': 'dn_bin', windows: 'dn_windows' };
function usesBox() {
  const el = $('#usesBox'); const st = S.st; if (!el) return; const m = st.mem; const out = [];
  if (m) {
    const used = m.totalMB - m.freeMB; let left = used; const parts = [];
    for (const a of (st.memBy || []).slice(0, 3)) { const n = Math.min(a.mb, left); if (n <= 0) break; left -= n; parts.push({ name: a.name, n }); }
    if (left > 200) parts.push({ name: t('dn_other'), n: left, rest: true });
    out.push(useBar({ title: t('ram'), value: html`<span id="memNow">${big((S.pulse?.usedMB || used) / 1024)}</span>`, unit: `/ ${(m.totalMB / 1024).toFixed(0)} GB`, parts, total: m.totalMB, fmt: (n) => `${one(n / 1024)} GB` }));
  }
  for (const d of st.disks || []) {
    const total = d.usedGB + d.freeGB; if (!total) continue; const known = st.diskBy?.[d.name]; let left = d.usedGB; const parts = [];
    for (const p of (known?.parts || []).slice(0, 3)) { const n = Math.min(p.gb, left); if (n < total * 0.01) continue; left -= n; const nice = FOLDER[p.name.toLowerCase()]; parts.push({ name: nice ? t(nice) : p.name, n }); }
    if (left > total * 0.005) parts.push({ name: parts.length ? t('dn_other') : t('used'), n: left, rest: parts.length > 0 });
    out.push(useBar({ title: `${t('disk')} ${d.name}`, value: Math.round(d.usedGB), unit: `/ ${Math.round(total)} GB`, parts, total, fmt: (n) => `${n >= 10 ? Math.round(n) : one(n)} GB`, note: d.freeGB / total < 0.1 ? html`<div class="use-n">${pill('warning', t('al_disk', { x: d.name }))}</div>` : '' }));
  }
  set(el, out);
}

// ---------- services ----------
const ORDER = { critical: 0, serious: 1, warning: 2, good: 3, idle: 4 };
const byNeed = (a, b) => ORDER[svcState(a).kind] - ORDER[svcState(b).kind];
const DOT = { good: '●', warning: '▲', serious: '◆', critical: '✕', idle: '○' };
export const aboutSvc = (s) => s?.about?.[getLang() === 'en' ? 'en' : 'zh'] || '';
export function svcTiles() {
  const el = $('#svcList'); if (!el) return;
  set(el, [...S.cfg.services].sort(byNeed).map((s) => {
    const k = svcState(s); const st = S.st.statuses?.[s.id] || {}; const uses = [st.vramMB ? `${t('vram')} ${gb(st.vramMB)}` : '', st.memMB >= 1000 ? `${t('ram')} ${gb(st.memMB)}` : ''].filter(Boolean);
    return html`<a class="stile ${k.kind}" href="#services" title="${[aboutSvc(s), k.label, ...uses].filter(Boolean).join(' · ')}"><span class="dot" aria-hidden="true">${DOT[k.kind]}</span><span class="grow"><b class="ellipsis">${s.name || s.id}</b><span class="stile-s">${k.kind === 'good' || k.kind === 'idle' ? aboutSvc(s) || uses[0] || k.label : k.label}</span></span></a>`;
  }));
}

// Who uses it: programs seen connected to its port, and for Ollama the projects that have it in their code.
const USER = { away: 'us_away', assistant: 'us_assist' };
export function usersOf(s) {
  const u = S.st.users?.[s.id]; if (!u) return ''; const l = u.list.slice(0, 4); const none = s.gpu?.preempt === 'ollama-unload' && S.st.ollama?.ok && !S.st.ollama.models.length && !l.some((x) => x.now);
  return html`<div class="us" title="${t('us_hint')}"><span class="tw-l">${t('us_who')}</span>${l.length ? l.map((x) => html`<span class="us-i ${x.now ? 'us-on' : ''}"><b>${USER[x.kind] ? t(USER[x.kind]) : x.name}</b> <small>${x.now ? t('us_now') : ago(x.at)}</small></span>`) : html`<span class="muted">${t('us_none', { x: new Date(u.since).toLocaleDateString(getLang(), { month: 'numeric', day: 'numeric' }) })}</span>`}${u.list.length > 4 ? html`<span class="muted">${t('us_more', { n: u.list.length - 4 })}</span>` : ''}${u.code.length ? html`<p>${t('us_code', { x: u.code.join(getLang() === 'en' ? ', ' : '、') })}</p>` : ''}${none ? html`<p>${t('us_idle')}</p>` : ''}</div>`;
}
// two days of every service; read again every five minutes
const line = { at: 0, d: new Map() };
export const linesAhead = () => { if (Date.now() - line.at > 300000) return readLines(); };
export function laneOf(id) { if (Date.now() - line.at > 300000) readLines(); const d = line.d.get(id); return d?.hours?.some((v) => v != null) ? d : null; }
function readLines() { line.at = Date.now(); return Promise.all(S.cfg.services.map(async (s) => { const r = await api(`/api/services/${encodeURIComponent(s.id)}/uptime`); if (r.ok) line.d.set(s.id, r.data); })).then(() => { if (S.view === 'services') { svcLine(); sceneUpdate(); } }); }
export function svcLine() {
  const el = $('#svcLine'); if (!el) return; const all = [...S.cfg.services].sort(byNeed); const show = () => { const l = all.filter((s) => line.d.get(s.id)?.hours?.some((v) => v != null)).map((s) => ({ ...line.d.get(s.id), id: s.id, name: s.name || s.id, off: s.optional, up: S.st.statuses?.[s.id]?.up })); for (const s of S.cfg.services) { const b = $(`#two-${CSS.escape(s.id)}`); const d = line.d.get(s.id); if (b) paint(b, d?.hours?.some((v) => v != null) ? bits(d, s.optional) : html``); } const cut = l.filter((x) => !x.off).map((x) => ({ x, g: gaps(x.hours) })).filter((y) => y.g.length); el.hidden = !cut.length; if (cut.length) paint(el, html`<h2>${t('sv_cut')}</h2><ul class="cut">${cut.map(({ x, g }) => html`<li><a href="#services" data-card="${x.id}">${x.name}</a><span class="muted">${g.slice(-3).map((y) => y.say).join(getLang() === 'en' ? ', ' : '、')}</span></li>`)}</ul>`); };
  show(); el.onclick = (e) => { const a = e.target.closest('[data-card]'); if (a) { e.preventDefault(); $(`#card-${CSS.escape(a.dataset.card)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } };
  if (Date.now() - line.at > 300000) readLines();
}
function svcCard(s) {
  const st = S.st.statuses?.[s.id] || {}; const k = svcState(s); const a = st.autostart || {}; const ports = (st.ports || []).map((p) => `${p.port}${p.up ? '' : ' ✕'}`).join(' · ');
  const u = S.st.uptime?.[s.id]; const crash = u?.crashes24h;
  const facts = [st.vramMB ? [t('vram'), gb(st.vramMB)] : null, st.memMB ? [t('ram'), gb(st.memMB)] : null, ports ? [t('ports'), ports] : null].filter(Boolean);
  const auto = a.toggle ? html`<label class="row" title="${a.type}"><span class="switch"><input type="checkbox" data-auto="${s.id}" ${a.enabled ? raw('checked') : ''}><i></i></span>${t('autostart')}</label>` : html`<span class="muted">${t('autostart')}: ${t('autostart_managed', { x: a.detail || a.type || '–' })}</span>`;
  const more = html`<div class="stack-s">${auto}${uptimeLine(s)}
    ${s.gpu ? html`<div class="muted">${t('priority')} ${placeIn(s)} · ${t('peak')} ${gb(s.gpu.peakMB)}<br>${t(`preempt_${s.gpu.preempt || 'none'}`)}${gpuList().length > 1 && s.gpu.device != null ? ` · GPU ${s.gpu.device}` : ''}</div>` : ''}
    ${s.dependsOn?.length ? html`<div class="muted">${t('needs')} ${s.dependsOn.map(svcName).join(', ')}</div>` : ''}
    <div class="faint">${s.startup?.type || ''} ${s.startup?.task || s.startup?.file || s.startup?.name || ''}</div>
    <div class="row"><button class="btn sm" data-aisvc="${s.id}">${icon('spark')} ${t('to_ai_why')}</button>${s.log ? html`<button class="btn sm" data-log="${s.id}">${t('log')}</button>` : ''}${!s.self && (s.deploy || s.project) ? html`<button class="btn sm" data-act="deploy" data-id="${s.id}" title="${t('deploy_hint')}">${t('deploy')}</button>` : ''}<button class="btn sm" data-edit="${s.id}">${t('edit_service')}</button></div></div>`;
  return html`<article class="glass card svc ${k.kind}" id="card-${s.id}">
    <div class="svc-h"><span class="dot" aria-hidden="true">${DOT[k.kind]}</span><div class="grow"><div class="title">${s.name || s.id}</div><div class="svc-s">${k.label}</div></div></div>
    ${aboutSvc(s) ? html`<p class="svc-a">${aboutSvc(s)}</p>` : ''}
    ${st.health && !st.health.ok ? html`<div>${pill('warning', st.health.error || `HTTP ${st.health.status}`)}</div>` : crash ? html`<div>${pill('serious', t('crashes_n', { n: crash }))}</div>` : ''}
    ${facts.length ? html`<dl class="facts">${facts.map(([x, y]) => html`<div><dt>${x}</dt><dd class="num">${y}</dd></div>`)}</dl>` : ''}
    <div class="two" id="two-${s.id}">${laneOf(s.id) ? bits(line.d.get(s.id), s.optional) : ''}</div>
    ${st.up ? usersOf(s) : ''}
    <div class="actions">${s.url && st.up ? html`<a class="btn primary" href="${s.url}" target="_blank" rel="noopener">${t('open')} ↗</a>` : ''}
      ${s.self ? '' : doing(s.id) ? html`<button class="btn" disabled><i class="spin"></i> ${doing(s.id)}</button>` : st.up ? html`<button class="btn" data-act="restart" data-id="${s.id}">${t('restart')}</button><button class="btn danger" data-act="stop" data-id="${s.id}">${t('stop')}</button>` : html`<button class="btn primary" data-act="start" data-id="${s.id}">${t('start')}</button>`}</div>
    ${fold(`svc-${s.id}`, t('more'), more)}</article>`;
}
export function svcCards() {
  const el = $('#svcCards'); if (!el) return; const all = [...S.cfg.services].sort(byNeed); const down = (s) => !S.st.statuses?.[s.id]?.up;
  const off = all.filter((s) => s.optional && down(s)); const gpu = all.filter((s) => s.gpu && !off.includes(s)); const rest = all.filter((s) => !s.gpu && !off.includes(s));
  set(el, [['grp_gpu', gpu], ['grp_rest', rest], ['grp_off', off]].filter(([, l]) => l.length).map(([k, l]) => html`<section><h3 class="grp">${t(k)} <span>${l.length}</span></h3><div class="grid g-svc">${l.map(svcCard)}</div></section>`));
  el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.id, b.dataset.act); });
  el.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => showLogExplain(b.dataset.log); });
  el.querySelectorAll('[data-aisvc]').forEach((b) => { b.onclick = () => handOver({ kind: 'service', service: b.dataset.aisvc }); });
  el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editService(b.dataset.edit); });
  el.querySelectorAll('[data-auto]').forEach((c) => { c.onchange = () => act(c.dataset.auto, c.checked ? 'autostart-on' : 'autostart-off'); });
}

