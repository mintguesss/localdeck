import { t, setLang, getLang } from './i18n.js';

// ---------- tiny helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
class Raw { constructor(s) { this.s = s; } }
const raw = (s) => new Raw(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) {
      const v = vals[i];
      if (v instanceof Raw) out += v.s;
      else if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
      else if (v === false || v == null) out += '';
      else out += esc(v);
    }
  });
  return raw(out);
}
const set = (el, r) => {
  if (!el) return;
  el.innerHTML = Array.isArray(r) ? r.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : r instanceof Raw ? r.s : esc(r);
};

const gb = (mb) => (mb == null ? '–' : mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
const bytes = (b) => (b == null ? '–' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`);
function ago(ts) {
  if (!ts) return '–';
  const s = Math.max(0, (Date.now() - (typeof ts === 'number' ? ts : Date.parse(ts))) / 1000);
  if (s < 60) return t('ago_s', { n: Math.round(s) });
  if (s < 3600) return t('ago_m', { n: Math.round(s / 60) });
  if (s < 86400) return t('ago_h', { n: Math.round(s / 3600) });
  return t('ago_d', { n: Math.round(s / 86400) });
}
const ICON = { good: '●', warning: '▲', serious: '◆', critical: '✕', idle: '○' };
const pill = (kind, label) => html`<span class="pill ${kind}"><span class="ic" aria-hidden="true">${ICON[kind]}</span>${label}</span>`;
const levelKind = (l) => (l === 'error' ? 'critical' : l === 'warn' ? 'warning' : 'idle');

function toast(msg, ms = 3500) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: { 'x-localdeck': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw new Error('login required'); }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

// ---------- app state ----------
const S = { cfg: null, st: null, projects: [], gpu: null, maint: null, audit: [], chat: [], ai: null, view: 'overview', live: false, es: null };
const VIEWS = ['overview', 'services', 'gpu', 'projects', 'maint', 'assistant'];
const NAV_ICON = { overview: '◎', services: '▤', gpu: '▦', projects: '◫', maint: '✓', assistant: '✦' };

function seriesColor(id) {
  const gpuIds = (S.cfg?.services || []).filter((s) => s.gpu).map((s) => s.id);
  const i = gpuIds.indexOf(id);
  return i >= 0 && i < 7 ? `var(--s${i + 1})` : 'var(--s-other)';
}
const svcName = (id) => (id === '_other' ? t('other') : S.cfg?.services.find((s) => s.id === id)?.name || id);

// ---------- boot ----------
async function boot() {
  setLang('auto');
  const r = await fetch('/api/config', { credentials: 'same-origin' });
  if (r.status === 401) return showLogin();
  S.cfg = await r.json();
  setLang(S.cfg.ui?.lang || 'auto');
  document.title = S.cfg.ui?.title || 'LocalDeck';
  shell();
  connect();
  loadSide();
  setInterval(loadSide, 15000);
  window.addEventListener('hashchange', route);
  route();
}

function showLogin() {
  if (S.es) { S.es.close(); S.es = null; }
  set($('#app'), html`<form class="login glass" id="loginForm">
    <div class="brand"><img src="icon.svg" alt=""> LocalDeck</div>
    <h2 style="margin:0">${t('login_title')}</h2>
    <div class="muted small">${t('login_hint')}</div>
    <input type="password" id="tok" autocomplete="current-password" required aria-label="token">
    <button class="btn primary" type="submit">${t('login')}</button>
    <div id="loginErr" class="small" role="alert"></div></form>`);
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api('/api/login', { method: 'POST', body: { token: $('#tok').value.trim() } });
    if (r.ok) location.reload(); else set($('#loginErr'), r.data.error || t('wrong_token'));
  });
}

function shell() {
  const nav = (cls) => VIEWS.map((v) => html`<a href="#${v}" data-v="${v}" class="${cls}">${cls === 'bn' ? html`<div aria-hidden="true">${NAV_ICON[v]}</div>` : ''}${t(v)}</a>`);
  set($('#app'), html`<div class="shell">
    <header class="top glass">
      <div class="brand"><img src="icon.svg" alt=""><span>LocalDeck</span> <small id="hostName"></small></div>
      <nav class="tabs" aria-label="views">${nav('tb')}</nav>
      <div class="top-right"><span class="live off" id="live"><i></i><span>${t('disconnected')}</span></span>
        <button class="btn sm" id="langBtn" title="language">${getLang() === 'en' ? '中' : 'EN'}</button>
        <button class="btn sm" id="logoutBtn">${t('logout')}</button></div>
    </header>
    <main id="view"></main>
    <nav class="bottomnav glass" aria-label="views">${nav('bn')}</nav></div>`);
  $('#langBtn').onclick = () => { setLang(getLang() === 'en' ? 'zh-TW' : 'en'); shell(); route(); };
  $('#logoutBtn').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.reload(); };
}

function connect() {
  if (S.es) S.es.close();
  const es = new EventSource('/api/events');
  S.es = es;
  es.addEventListener('state', (e) => { S.st = JSON.parse(e.data); setLive(true); schedule(); });
  es.addEventListener('projects', (e) => { S.projects = JSON.parse(e.data); if (S.view === 'projects') schedule(); });
  es.onerror = () => { setLive(false); };
}
function setLive(on) {
  S.live = on; const el = $('#live'); if (!el) return;
  el.classList.toggle('off', !on); el.querySelector('span').textContent = on ? t('connected') : t('disconnected');
}

async function loadSide() {
  const jobs = [api('/api/gpu').then((r) => { if (r.ok) S.gpu = r.data; })];
  if (S.view === 'projects' || !S.projects.length) jobs.push(api('/api/projects').then((r) => { if (r.ok) S.projects = r.data; }));
  if (S.view === 'maint') jobs.push(api('/api/maintenance').then((r) => { if (r.ok) S.maint = r.data; }), api('/api/audit').then((r) => { if (r.ok) S.audit = r.data; }));
  await Promise.allSettled(jobs);
  schedule();
}

let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); }

function route() {
  const v = (location.hash || '#overview').slice(1);
  S.view = VIEWS.includes(v) ? v : 'overview';
  document.querySelectorAll('[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === S.view));
  const view = $('#view');
  set(view, SKELETON[S.view]());
  BIND[S.view]?.();
  loadSide();
  update();
}

function update() {
  if (!S.st || !$('#view')) return;
  set($('#hostName'), S.st.host || '');
  UPDATE[S.view]?.();
}

// ================= views =================
const SKELETON = {
  overview: () => html`<div class="stack">
    <div class="grid g-hero">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card"><h2>${t('scheduler')}<span class="spacer"></span><span id="modePill"></span></h2><div id="schedBox"></div></section>
    </div>
    <section class="glass card" id="tilesBox"></section>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('services')}</h2><div class="list" id="svcList"></div></section>
      <section class="glass card"><h2>${t('alerts')}</h2><div class="list" id="alertList"></div></section>
    </div></div>`,
  services: () => html`<div class="grid g-cards" id="svcCards"></div>`,
  gpu: () => html`<div class="stack">
    <div class="grid g-hero">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card"><h2>${t('scheduler')}<span class="spacer"></span><label class="row small"><span>${t('mode_enforce')}</span><span class="switch"><input type="checkbox" id="enforceSw"><i></i></span></label></h2><div id="schedBox"></div></section>
    </div>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('workloads')}</h2><div class="scroll-x" id="wlBox"></div></section>
      <section class="glass card"><h2>${t('per_process')}</h2><div class="scroll-x" id="procBox"></div></section>
    </div>
    <section class="glass card"><h2>${t('windows')}</h2><div id="weekBox"></div><div id="winEditor" class="mt"></div><div id="sugBox" class="mt"></div></section>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('leases')}</h2><div id="leaseBox"></div></section>
      <section class="glass card"><h2>${t('sched_log')}</h2><div class="list" id="logBox"></div></section>
    </div></div>`,
  projects: () => html`<section class="glass card"><h2>${t('projects')}<span class="spacer"></span><span id="projTotal" class="muted"></span></h2><div id="projLegend"></div><div class="scroll-x mt" id="projTable"></div></section>`,
  maint: () => html`<div class="stack">
    <div class="grid g-2">
      <section class="glass card"><h2>${t('rules')}</h2><div class="list" id="rulesBox"></div></section>
      <section class="glass card"><h2>${t('drift')}</h2><div class="list" id="driftBox"></div><h2 class="mt">${t('free_ports')}</h2><div id="portsBox"></div></section>
    </div>
    <section class="glass card"><h2>${t('cleanup')}</h2><div class="scroll-x" id="cleanBox"></div></section>
    <section class="glass card"><h2>${t('findings')}</h2><div class="list" id="findBox"></div></section>
    <section class="glass card"><h2>${t('audit')}</h2><div class="scroll-x" id="auditBox"></div></section></div>`,
  assistant: () => html`<section class="glass card"><h2>${t('assistant')}<span class="spacer"></span><span id="aiInfo" class="faint"></span></h2>
    <div class="chat" id="chatBox"></div>
    <form class="composer mt" id="chatForm"><textarea id="chatIn" rows="2" placeholder="${t('ask_placeholder')}"></textarea><button class="btn primary" type="submit">${t('send')}</button></form></section>`,
};

const UPDATE = {
  overview() { vramHero(); schedBox(); tiles(); history(); svcList(); alertList(); },
  services() { svcCards(); },
  gpu() { vramHero(); schedBox(); history(); workloads(); procs(); week(); leases(); schedLog(); const sw = $('#enforceSw'); if (sw && S.gpu) sw.checked = Boolean(S.gpu.enforce); },
  projects() { projects(); },
  maint() { maint(); },
  assistant() {},
};

const BIND = {
  overview: bindTableToggle,
  gpu() {
    bindTableToggle();
    $('#enforceSw').onchange = async (e) => {
      const r = await api('/api/gpu/settings', { method: 'POST', body: { enforce: e.target.checked } });
      toast(r.ok ? t('saved') : r.data.error); loadSide();
    };
    api('/api/gpu').then((r) => { if (r.ok) { S.gpu = r.data; winEditor(); suggestions(); } });
  },
  assistant() { chatInit(); },
};

let showHistTable = false;
function bindTableToggle() {
  document.querySelectorAll('[data-toggle-table]').forEach((b) => { b.onclick = () => { showHistTable = !showHistTable; b.textContent = showHistTable ? t('chart_view') : t('table_view'); history(); }; });
}

// ---------- VRAM hero ----------
function vramParts() {
  const st = S.st; const g = st.gpu; if (!g) return null;
  const parts = [];
  for (const s of S.cfg.services) { const v = st.statuses?.[s.id]?.vramMB; if (v) parts.push({ id: s.id, mb: v }); }
  if (st.unclaimedVramMB) parts.push({ id: '_other', mb: st.unclaimedVramMB });
  const counted = parts.reduce((a, p) => a + p.mb, 0);
  const sys = Math.max(0, g.usedMB - counted); // driver / desktop memory not attributed to a process
  return { g, parts, sys };
}
function vramHero() {
  const el = $('#vramHero'); const p = vramParts(); if (!el) return;
  if (!p) return set(el, html`<div class="hero-label">${t('vram')}</div><div class="muted mt">nvidia-smi ✕</div>`);
  const { g, parts, sys } = p;
  const pct = (mb) => `${(mb / g.totalMB * 100).toFixed(2)}%`;
  const segs = parts.map((x) => html`<i style="width:${pct(x.mb)};background:${seriesColor(x.id === '_other' ? '' : x.id)}" title="${svcName(x.id)}: ${gb(x.mb)}"></i>`);
  if (sys > 64) segs.push(html`<i style="width:${pct(sys)};background:var(--s-other);opacity:.5" title="system: ${gb(sys)}"></i>`);
  set(el, html`<div class="row"><div class="hero-label">${t('vram')} · ${g.name}</div></div>
    <div class="hero-num num">${(g.usedMB / 1024).toFixed(1)}<small>/ ${(g.totalMB / 1024).toFixed(1)} GB</small></div>
    <div class="muted small num">${t('free')} ${gb(g.totalMB - g.usedMB)} · ${t('gpu_util')} ${g.utilPct ?? '–'}% · ${t('temp')} ${g.tempC ?? '–'}°C · ${t('power')} ${g.powerW != null ? Math.round(g.powerW) : '–'} W</div>
    <div class="segbar mt" role="img" aria-label="${t('vram')}">${segs}</div>
    <div class="legend">${parts.map((x) => html`<span><i class="sw" style="background:${seriesColor(x.id === '_other' ? '' : x.id)}"></i>${svcName(x.id)} <b class="num">${gb(x.mb)}</b></span>`)}${sys > 64 ? html`<span><i class="sw" style="background:var(--s-other);opacity:.5"></i>system <b class="num">${gb(sys)}</b></span>` : ''}</div>`);
}

// Priority ladder: who holds VRAM now vs. what each may need at peak, highest priority first.
function ladder() {
  const total = S.st?.gpu?.totalMB; if (!total) return '';
  const rows = S.cfg.services.filter((s) => s.gpu).sort((a, b) => b.gpu.priority - a.gpu.priority);
  return html`<div class="mt small muted">${t('workloads')}</div><div class="ladder">${rows.map((s) => {
    const used = S.st.statuses?.[s.id]?.vramMB || 0; const c = seriesColor(s.id);
    return html`<div class="rung"><span class="prio num">${s.gpu.priority}</span><span class="nm ellipsis">${s.name || s.id}</span>
      <span class="track"><i class="peak" style="width:${(s.gpu.peakMB / total * 100).toFixed(1)}%;color:${c}"></i><i class="cur" style="width:${(used / total * 100).toFixed(1)}%;background:${c}"></i></span>
      <span class="num small">${gb(used)}<span class="faint"> / ${gb(s.gpu.peakMB)}</span></span></div>`;
  })}</div>`;
}
function schedBox() {
  const el = $('#schedBox'); const sc = S.st?.scheduler; if (!el) return;
  const mp = $('#modePill'); if (mp && sc) set(mp, pill(sc.enforce ? 'good' : 'idle', sc.enforce ? t('mode_enforce') : t('mode_advise')));
  if (!sc || !sc.ok) return set(el, html`<div class="muted">${sc?.reason || '–'}</div>`);
  const demands = sc.demands || [];
  const actions = (S.gpu?.log || []).slice(0, 4);
  set(el, html`<div class="stats3">
      <div><div class="k">${t('free_mb')}</div><div class="v num">${gb(Math.max(0, sc.free))}</div></div>
      <div><div class="k">${t('needed')}</div><div class="v num">${gb(sc.needed)}</div></div>
      <div><div class="k">${t('deficit')}</div><div class="v num">${sc.deficit > 0 ? gb(sc.deficit) : '0'}</div></div></div>
    ${ladder()}
    <div class="mt small muted">${t('demands')}</div>
    <div class="list">${demands.length ? demands.map((d) => html`<div class="it"><i class="sw" style="background:${seriesColor(d.owner)}"></i><div class="grow ellipsis">${svcName(d.owner)} <span class="faint">${d.reason}</span></div><span class="num">${gb(d.mb)}</span></div>`) : html`<div class="it faint">${t('none')}</div>`}</div>
    ${Object.keys(S.gpu?.preempted || {}).length ? html`<div class="mt small">${pill('warning', `${t('preempted')}: ${Object.keys(S.gpu.preempted).map(svcName).join(', ')}`)}</div>` : ''}
    <div class="mt small muted">${t('last_actions')}</div>
    <div class="list">${actions.length ? actions.map((a) => html`<div class="it small"><span class="faint">${ago(a.at)}</span><div class="grow ellipsis">${a.type} ${a.id || a.client || ''} ${a.reason ? `— ${a.reason}` : ''}</div>${a.ok === false ? pill('critical', t('failed')) : ''}</div>`) : html`<div class="it faint small">${t('none')}</div>`}</div>`);
}

function tiles() {
  const el = $('#tilesBox'); const st = S.st; if (!el) return;
  const svcs = S.cfg.services.filter((s) => !s.optional);
  const up = svcs.filter((s) => st.statuses?.[s.id]?.up).length;
  const memUsed = st.mem ? st.mem.totalMB - st.mem.freeMB : 0;
  const meter = (v, max, color = 'var(--s1)') => html`<div class="meter"><i style="width:${Math.min(100, v / max * 100).toFixed(1)}%;background:${color}"></i></div>`;
  set(el, html`<div class="tiles">
    <div class="tile"><div class="k">${t('services_up')}</div><div class="v num">${up}<small>/ ${svcs.length}</small></div>${meter(up, svcs.length || 1, 'var(--good)')}</div>
    <div class="tile"><div class="k">${t('alerts')}</div><div class="v num">${(st.alerts || []).length}</div></div>
    <div class="tile"><div class="k">${t('cpu')}</div><div class="v num">${st.cpuPct ?? '–'}<small>%</small></div>${meter(st.cpuPct || 0, 100)}</div>
    <div class="tile"><div class="k">${t('ram')}</div><div class="v num">${(memUsed / 1024).toFixed(1)}<small>/ ${(st.mem?.totalMB / 1024).toFixed(0)} GB</small></div>${meter(memUsed, st.mem?.totalMB || 1)}</div>
    ${(st.disks || []).map((d) => html`<div class="tile"><div class="k">${t('disk')} ${d.name}:</div><div class="v num">${Math.round(d.freeGB)}<small>GB ${t('free')}</small></div>${meter(d.usedGB, d.usedGB + d.freeGB, d.freeGB / (d.usedGB + d.freeGB) < 0.1 ? 'var(--warning)' : 'var(--s1)')}</div>`)}
    <div class="tile"><div class="k">${t('tailnet')}</div><div class="v small ellipsis">${st.tailscale?.self?.dnsName || '–'}</div><div class="faint small">${(st.tailscale?.serve || []).length} ${t('serve')}</div></div></div>`);
}

// ---------- stacked area chart with crosshair ----------
function history() {
  const el = $('#histBox'); const h = S.gpu?.history || []; if (!el) return;
  if (h.length < 2) return set(el, html`<div class="faint">–</div>`);
  const ids = [];
  for (const p of h) for (const k of Object.keys(p.owners || {})) if (!ids.includes(k)) ids.push(k);
  const order = S.cfg.services.filter((s) => s.gpu).map((s) => s.id);
  ids.sort((a, b) => (a === '_other') - (b === '_other') || (order.indexOf(a) >>> 0) - (order.indexOf(b) >>> 0));
  if (showHistTable) {
    const step = Math.max(1, Math.floor(h.length / 12));
    const rows = h.filter((_, i) => i % step === 0 || i === h.length - 1);
    return set(el, html`<div class="scroll-x"><table><thead><tr><th>${t('time')}</th>${ids.map((id) => html`<th class="r">${svcName(id)}</th>`)}<th class="r">${t('total')}</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr><td class="num">${new Date(p.t).toLocaleTimeString()}</td>${ids.map((id) => html`<td class="r num">${gb(p.owners?.[id] || 0)}</td>`)}<td class="r num">${gb(p.used)}</td></tr>`)}</tbody></table></div>`);
  }
  const W = Math.max(320, el.clientWidth || 800); const H = 220; const L = 44; const R = 8; const T = 10; const B = 24;
  const total = h[h.length - 1].total || Math.max(...h.map((p) => p.used));
  const t0 = h[0].t; const t1 = h[h.length - 1].t;
  const x = (tt) => L + (W - L - R) * ((tt - t0) / Math.max(1, t1 - t0));
  const y = (mb) => T + (H - T - B) * (1 - mb / total);
  const stacks = h.map((p) => { let acc = 0; return ids.map((id) => { const lo = acc; acc += p.owners?.[id] || 0; return [lo, acc]; }); });
  const areas = ids.map((id, k) => {
    const top = h.map((p, i) => `${x(p.t).toFixed(1)},${y(stacks[i][k][1]).toFixed(1)}`);
    const bot = h.map((p, i) => `${x(p.t).toFixed(1)},${y(stacks[i][k][0]).toFixed(1)}`).reverse();
    const c = seriesColor(id === '_other' ? '' : id); const a = id === '_other' ? 0.5 : 1;
    // glassy fill: stronger at the top edge, fading down; a crisp 1.5px edge carries the series colour
    return `<linearGradient id="hg${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${0.62 * a}"/><stop offset="1" stop-color="${c}" stop-opacity="${0.22 * a}"/></linearGradient>`
      + `<path d="M${top.join('L')}L${bot.join('L')}Z" fill="url(#hg${k})" stroke="rgba(4,8,18,.55)" stroke-width="1" stroke-linejoin="round"/>`
      + `<path d="M${top.join('L')}" fill="none" stroke="${c}" stroke-opacity="${a}" stroke-width="1.5" stroke-linejoin="round"/>`;
  }).join('');
  const totalLine = `<path class="total-line" d="M${h.map((p) => `${x(p.t).toFixed(1)},${y(p.used).toFixed(1)}`).join('L')}"/>`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(total * f)}" y2="${y(total * f)}"/><text class="axis-text" x="${L - 6}" y="${y(total * f) + 4}" text-anchor="end">${(total * f / 1024).toFixed(0)}G</text>`).join('');
  const tl = [t0, (t0 + t1) / 2, t1].map((tt, i) => `<text class="axis-text" x="${x(tt)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(new Date(tt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</text>`).join('');
  set(el, html`<div class="legend" style="margin:0 0 10px">${ids.map((id) => html`<span><i class="sw" style="background:${seriesColor(id === '_other' ? '' : id)}"></i>${svcName(id)}</span>`)}<span><i class="sw" style="background:#fff;height:2px"></i>${t('used')}</span></div>
    <div class="chart" id="histChart">${raw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('vram_history'))}">${ticks}${areas}${totalLine}${tl}<line class="cross" id="cross" y1="${T}" y2="${H - B}" visibility="hidden"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hitbox"/></svg>`)}<div class="tip" id="tip" hidden></div></div>`);
  const svg = el.querySelector('svg'); const tip = el.querySelector('#tip'); const cross = el.querySelector('#cross');
  const move = (ev) => {
    const r = svg.getBoundingClientRect(); const px = (ev.clientX - r.left) * (W / r.width);
    const tt = t0 + (px - L) / (W - L - R) * (t1 - t0);
    let i = 0; let best = Infinity; h.forEach((p, k) => { const d = Math.abs(p.t - tt); if (d < best) { best = d; i = k; } });
    const p = h[i];
    cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t)); cross.setAttribute('visibility', 'visible');
    set(tip, html`<div class="faint small">${new Date(p.t).toLocaleTimeString()}</div>${ids.slice().reverse().map((id) => html`<div class="r"><span><i class="sw" style="background:${seriesColor(id === '_other' ? '' : id)}"></i>${svcName(id)}</span><b class="num">${gb(p.owners?.[id] || 0)}</b></div>`)}<div class="r"><span>${t('used')}</span><b class="num">${gb(p.used)} / ${gb(p.total)}</b></div>`);
    tip.hidden = false;
    const left = (x(p.t) / W) * r.width; tip.style.left = `${Math.min(r.width - 170, left + 12)}px`; tip.style.top = '8px';
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
}

// ---------- services ----------
function svcState(s) {
  const st = S.st.statuses?.[s.id];
  if (!st) return { kind: 'idle', label: '–' };
  if (st.up && st.health && !st.health.ok) return { kind: 'warning', label: t('unhealthy') };
  if (st.up) return { kind: 'good', label: t('up') };
  if (st.partial) return { kind: 'serious', label: t('partial') };
  if (s.optional) return { kind: 'idle', label: t('optional_down') };
  return { kind: 'critical', label: t('down') };
}
function svcList() {
  const el = $('#svcList'); if (!el) return;
  set(el, S.cfg.services.map((s) => { const k = svcState(s); const st = S.st.statuses?.[s.id] || {}; return html`<div class="it"><div class="grow"><div class="name ellipsis">${s.name || s.id}</div><div class="faint small">${(s.ports || []).join(', ')}${st.vramMB ? ` · ${gb(st.vramMB)} VRAM` : ''}</div></div>${pill(k.kind, k.label)}</div>`; }));
}
function alertList() {
  const el = $('#alertList'); if (!el) return;
  const a = S.st.alerts || [];
  set(el, a.length ? a.map((x) => html`<div class="it"><div class="grow"><div class="name">${x.title}</div><div class="faint small">${x.body} · ${ago(x.since)}</div></div>${pill(levelKind(x.level), x.level)}</div>`) : html`<div class="it">${pill('good', t('no_alerts'))}</div>`);
}

function svcCards() {
  const el = $('#svcCards'); if (!el) return;
  set(el, S.cfg.services.map((s) => {
    const st = S.st.statuses?.[s.id] || {}; const k = svcState(s); const a = st.autostart || {};
    const auto = a.toggle ? html`<label class="row small" title="${a.type}"><span class="switch"><input type="checkbox" data-auto="${s.id}" ${a.enabled ? raw('checked') : ''}><i></i></span>${t('autostart')}</label>`
      : html`<span class="faint small">${t('autostart')}: ${t('autostart_managed', { x: a.detail || a.type || '–' })}</span>`;
    return html`<article class="glass card svc">
      <div class="head"><div class="grow"><div class="title">${s.name || s.id}</div><div class="faint small ellipsis">${s.startup?.type || ''} ${s.startup?.task || s.startup?.file || s.startup?.name || ''}</div></div>${pill(k.kind, k.label)}</div>
      <div class="meta">
        <div><div class="k">${t('ports')}</div><div class="num small">${(st.ports || []).map((p) => `${p.port}${p.up ? '' : '✕'}`).join(' ') || '–'}</div></div>
        <div><div class="k">${t('vram_short')}</div><div class="num small">${st.vramMB ? gb(st.vramMB) : '–'}</div></div>
        <div><div class="k">${t('mem_short')}</div><div class="num small">${st.memMB ? gb(st.memMB) : '–'}</div></div></div>
      ${s.gpu ? html`<div class="faint small">${t('priority')} ${s.gpu.priority} · ${t('peak')} ${gb(s.gpu.peakMB)} · ${t(`preempt_${s.gpu.preempt || 'none'}`)}</div>` : ''}
      ${st.health && !st.health.ok ? html`<div class="small">${pill('warning', st.health.error || `HTTP ${st.health.status}`)}</div>` : ''}
      <div class="actions">
        ${s.self ? '' : html`<button class="btn sm" data-act="start" data-id="${s.id}" ${st.up ? raw('disabled') : ''}>${t('start')}</button>
        <button class="btn sm danger" data-act="stop" data-id="${s.id}" ${!st.up ? raw('disabled') : ''}>${t('stop')}</button>
        <button class="btn sm" data-act="restart" data-id="${s.id}">${t('restart')}</button>`}
        ${s.log ? html`<button class="btn sm" data-log="${s.id}">${t('log')}</button>` : ''}
        ${s.url ? html`<a class="btn sm" href="${s.url}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">${t('open')} ↗</a>` : ''}
        <span class="spacer" style="flex:1"></span>${auto}</div></article>`;
  }));
  el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.id, b.dataset.act); });
  el.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => showLog(b.dataset.log); });
  el.querySelectorAll('[data-auto]').forEach((c) => { c.onchange = () => act(c.dataset.auto, c.checked ? 'autostart-on' : 'autostart-off'); });
}

function dialog(content, buttons) {
  const d = $('#dlg');
  return new Promise((resolve) => {
    set(d, html`${content}<div class="row mt" style="justify-content:flex-end">${buttons.map((b, i) => html`<button class="btn ${b.cls || ''}" data-i="${i}">${b.label}</button>`)}</div>`);
    d.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { d.close(); resolve(buttons[+b.dataset.i].value); }; });
    d.onclose = () => resolve(null);
    d.showModal();
  });
}

async function act(id, action, force = false) {
  const name = svcName(id);
  if (!force && (action === 'stop' || action === 'restart')) {
    const ok = await dialog(html`<h3>${t(action === 'stop' ? 'confirm_stop' : 'confirm_restart', { x: name })}</h3>`, [{ label: t('cancel'), value: false }, { label: t(action), value: true, cls: 'danger' }]);
    if (!ok) { schedule(); return; }
  }
  toast(`${t(action === 'autostart-on' || action === 'autostart-off' ? 'autostart' : action)} ${name}…`);
  const r = await api(`/api/services/${id}/${action}`, { method: 'POST', body: { force } });
  if (r.status === 409) {
    const go = await dialog(html`<h3>${t('blocked_title')}</h3><p class="muted">${r.data.message}</p>`, [{ label: t('cancel'), value: false }, { label: t('force_start'), value: true, cls: 'danger' }]);
    if (go) return act(id, action, true);
    return;
  }
  toast(`${r.ok ? '✓' : '✕'} ${name}: ${r.data.message || r.data.error || ''}`, 6000);
}

async function showLog(id) {
  const r = await api(`/api/services/${id}/log?lines=300`);
  const body = r.ok && r.data.ok ? r.data.lines.join('\n') : (r.data.message || r.data.error);
  await dialog(html`<h3>${svcName(id)} · ${t('log')}</h3><div class="faint small">${r.data.path || ''}</div><pre class="log">${body}</pre>`, [{ label: t('ok'), value: true }]);
}

// ---------- GPU view ----------
function workloads() {
  const el = $('#wlBox'); if (!el) return;
  const rows = S.cfg.services.filter((s) => s.gpu).sort((a, b) => b.gpu.priority - a.gpu.priority);
  set(el, html`<table><thead><tr><th></th><th>${t('owner')}</th><th class="r">${t('priority')}</th><th class="r">${t('vram_short')}</th><th class="r">${t('peak')}</th><th>${t('preempt')}</th><th>${t('status')}</th></tr></thead><tbody>
    ${rows.map((s) => { const k = svcState(s); return html`<tr><td><i class="sw" style="background:${seriesColor(s.id)}"></i></td><td>${s.name || s.id}</td><td class="r num">${s.gpu.priority}</td><td class="r num">${gb(S.st.statuses?.[s.id]?.vramMB || 0)}</td><td class="r num">${gb(s.gpu.peakMB)}</td><td>${t(`preempt_${s.gpu.preempt || 'none'}`)}</td><td>${pill(k.kind, k.label)}</td></tr>`; })}</tbody></table>
    ${S.st.ollama?.models?.length ? html`<div class="mt small muted">Ollama: ${S.st.ollama.models.map((m) => `${m.name} (${gb(m.vramMB)})`).join(', ')}</div>` : ''}`);
}
function procs() {
  const el = $('#procBox'); if (!el) return;
  const rows = [];
  for (const s of S.cfg.services) { const st = S.st.statuses?.[s.id]; if (st?.vramMB || st?.sharedMB > 256) rows.push({ name: s.name || s.id, owner: s.id, ded: st.vramMB, sh: st.sharedMB }); }
  for (const p of S.st.otherGpuProcesses || []) rows.push({ name: `${p.name} (${p.pid})`, owner: '_other', ded: p.dedicatedMB, sh: p.sharedMB });
  rows.sort((a, b) => b.ded - a.ded);
  set(el, html`<table><thead><tr><th>${t('process')}</th><th class="r">${t('dedicated')}</th><th class="r">${t('shared')}</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><td><span class="row"><i class="sw" style="background:${seriesColor(r.owner === '_other' ? '' : r.owner)}"></i>${r.name}</span></td><td class="r num">${gb(r.ded)}</td><td class="r num">${r.sh > 256 ? pill(r.sh > 1500 ? 'warning' : 'idle', gb(r.sh)) : gb(r.sh || 0)}</td></tr>`)}</tbody></table>`);
}

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAYIDX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const toMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
function week() {
  const el = $('#weekBox'); if (!el || !S.gpu) return;
  const wins = S.gpu.windows || []; const sug = S.gpu.suggested || [];
  const now = new Date(); const nowDay = DAYS[(now.getDay() + 6) % 7]; const nowPct = (now.getHours() * 60 + now.getMinutes()) / 1440 * 100;
  const blocks = (list, d, cls) => list.filter((w) => w.enabled !== false && (w.days || DAYS).some((x) => String(x).slice(0, 3).toLowerCase() === d || DAYIDX[d] === x)).map((w) => {
    const a = toMin(w.start) / 1440 * 100; let b = toMin(w.end) / 1440 * 100; if (b <= a) b = 100;
    return html`<i class="${cls}" style="left:${a}%;width:${b - a}%;${cls ? '' : `background:${seriesColor(w.for)}`}" title="${svcName(w.for)} ${w.label || ''} ${w.start}–${w.end}"></i>`;
  });
  set(el, html`<div class="week">${DAYS.map((d) => html`<div class="muted">${t(d)}</div><div class="lane">${blocks(wins, d, '')}${blocks(sug, d, 'sug')}${d === nowDay ? html`<span class="now" style="left:${nowPct}%"></span>` : ''}</div>`)}
    <div class="hours">${[0, 6, 12, 18, 24].map((h) => html`<span>${h}</span>`)}</div></div>
    <div class="legend"><span><i class="sw" style="background:var(--s1)"></i>${t('windows')}</span><span><i class="sw" style="border:1px dashed var(--s3)"></i>${t('suggestions')}</span><span><i class="sw" style="background:var(--warning);width:2px"></i>now</span></div>`);
}

let draft = null;
function winEditor() {
  const el = $('#winEditor'); if (!el || !S.gpu) return;
  if (!draft) draft = JSON.parse(JSON.stringify(S.gpu.windows || []));
  const gpuSvcs = S.cfg.services.filter((s) => s.gpu);
  const row = (w, i) => html`<tr>
    <td><span class="switch"><input type="checkbox" data-w="${i}" data-k="enabled" ${w.enabled !== false ? raw('checked') : ''}><i></i></span></td>
    <td><select data-w="${i}" data-k="for">${gpuSvcs.map((s) => html`<option value="${s.id}" ${s.id === w.for ? raw('selected') : ''}>${s.name || s.id}</option>`)}</select></td>
    <td><input type="text" data-w="${i}" data-k="label" value="${w.label || ''}" size="10"></td>
    <td><div class="row" style="gap:4px">${DAYS.map((d) => html`<label class="chip" style="cursor:pointer"><input type="checkbox" data-w="${i}" data-day="${d}" ${(w.days || []).map((x) => String(x).slice(0, 3).toLowerCase()).includes(d) ? raw('checked') : ''}> ${t(d)}</label>`)}</div></td>
    <td><input type="time" data-w="${i}" data-k="start" value="${w.start}"></td><td><input type="time" data-w="${i}" data-k="end" value="${w.end}"></td>
    <td><button class="btn sm" data-del="${i}">${t('remove')}</button></td></tr>`;
  set(el, html`<div class="scroll-x"><table><thead><tr><th>${t('enabled')}</th><th>${t('window_for')}</th><th>${t('label')}</th><th>${t('days')}</th><th>${t('start_time')}</th><th>${t('end_time')}</th><th></th></tr></thead>
    <tbody>${draft.map(row)}</tbody></table></div>
    <div class="row mt"><button class="btn sm" id="winAdd">+ ${t('add')}</button><span style="flex:1"></span><button class="btn primary sm" id="winSave">${t('save')}</button></div>`);
  el.querySelectorAll('[data-k]').forEach((inp) => { inp.onchange = () => { const w = draft[+inp.dataset.w]; w[inp.dataset.k] = inp.type === 'checkbox' ? inp.checked : inp.value; week(); }; });
  el.querySelectorAll('[data-day]').forEach((inp) => { inp.onchange = () => { const w = draft[+inp.dataset.w]; const set2 = new Set((w.days || []).map((x) => String(x).slice(0, 3).toLowerCase())); if (inp.checked) set2.add(inp.dataset.day); else set2.delete(inp.dataset.day); w.days = DAYS.filter((d) => set2.has(d)); }; });
  el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { draft.splice(+b.dataset.del, 1); winEditor(); }; });
  $('#winAdd').onclick = () => { draft.push({ for: gpuSvcs[0]?.id, days: ['mon'], start: '09:00', end: '12:00', label: '', enabled: true, leadMin: 10 }); winEditor(); };
  $('#winSave').onclick = saveWindows;
}
async function saveWindows() {
  const r = await api('/api/gpu/settings', { method: 'POST', body: { windows: draft } });
  toast(r.ok ? t('saved') : `✕ ${r.data.error}`, 5000);
  if (r.ok) { S.gpu.windows = r.data.gpu.windows; draft = null; winEditor(); week(); }
}
function suggestions() {
  const el = $('#sugBox'); if (!el || !S.gpu) return;
  const sug = S.gpu.suggested || [];
  if (!sug.length) return set(el, '');
  set(el, html`<div class="small muted">${t('suggestions')}</div><div class="list">${sug.map((w, i) => html`<div class="it small"><div class="grow">${svcName(w.for)} · ${w.label} · ${(w.days || []).map((d) => t(d)).join(' ')} ${w.start}–${w.end} <span class="faint">${t('seen_times', { n: w.seen })}</span></div><button class="btn sm" data-sug="${i}">${t('add')}</button></div>`)}</div>`);
  el.querySelectorAll('[data-sug]').forEach((b) => { b.onclick = () => { const w = sug[+b.dataset.sug]; draft = draft || JSON.parse(JSON.stringify(S.gpu.windows || [])); draft.push({ for: w.for, days: w.days, start: w.start, end: w.end, label: w.label, enabled: true, leadMin: w.leadMin ?? 10 }); winEditor(); }; });
}
function leases() {
  const el = $('#leaseBox'); if (!el || !S.gpu) return;
  const l = S.gpu.leases || [];
  set(el, l.length ? html`<table><thead><tr><th>client</th><th class="r">MB</th><th class="r">${t('priority')}</th><th></th></tr></thead><tbody>${l.map((x) => html`<tr><td>${x.client}</td><td class="r num">${x.mb}</td><td class="r num">${x.priority}</td><td class="faint small">${ago(x.grantedAt)}</td></tr>`)}</tbody></table>` : html`<div class="faint">${t('no_leases')}</div>`);
}
function schedLog() {
  const el = $('#logBox'); if (!el || !S.gpu) return;
  const l = (S.gpu.log || []).slice(0, 30);
  set(el, l.length ? l.map((a) => html`<div class="it small"><span class="faint num" style="width:90px">${new Date(a.at).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><div class="grow">${a.type} <b>${a.id || a.client || ''}</b> ${a.mb ? `${a.mb} MB` : ''} <span class="faint">${a.reason || a.message || ''}</span></div>${a.ok === false ? pill('critical', t('failed')) : ''}</div>`) : html`<div class="faint">${t('none')}</div>`);
}

// ---------- projects ----------
const CATS = ['models', 'venv', 'node_modules', 'data', 'git', 'build', 'cache', 'other'];
const CAT_COLOR = { models: 'var(--s1)', venv: 'var(--s2)', node_modules: 'var(--s3)', data: 'var(--s4)', git: 'var(--s5)', build: 'var(--s6)', cache: 'var(--s7)', other: 'var(--s-other)' };
function projects() {
  const el = $('#projTable'); if (!el) return;
  const list = [...S.projects].sort((a, b) => (b.size?.total || 0) - (a.size?.total || 0));
  const max = Math.max(1, ...list.map((p) => p.size?.total || 0));
  const sum = list.reduce((a, p) => a + (p.size?.total || 0), 0);
  set($('#projTotal'), `${list.length} · ${bytes(sum)}`);
  set($('#projLegend'), html`<div class="legend" style="margin:0">${CATS.map((c) => html`<span><i class="sw" style="background:${CAT_COLOR[c]}"></i>${t(`cat_${c}`)}</span>`)}</div>`);
  const gitCell = (g) => {
    if (!g?.isRepo) return pill('idle', t('no_git'));
    const bits = [];
    if (g.changed || g.untracked) bits.push(pill('warning', t('changed', { n: g.changed + g.untracked })));
    if (g.ahead) bits.push(pill('serious', t('ahead', { n: g.ahead })));
    if (g.behind) bits.push(pill('idle', t('behind', { n: g.behind })));
    if (!bits.length) bits.push(pill('good', t('clean')));
    return html`<span class="row" style="gap:4px">${bits}</span>`;
  };
  set(el, html`<table><thead><tr><th>${t('projects')}</th><th style="min-width:220px">${t('size')}</th><th class="r"></th><th>${t('status')}</th><th>${t('last_commit')}</th><th>${t('remote')}</th></tr></thead><tbody>
    ${list.map((p) => { const s = p.size; return html`<tr>
      <td><div class="name">${p.name}</div><div class="faint small">${p.group ? `${p.group} / ` : ''}${p.path}</div></td>
      <td>${s ? html`<div class="segbar thin" style="width:${Math.max(4, s.total / max * 100)}%">${CATS.filter((c) => s.totals[c] > 0).map((c) => html`<i style="flex:${s.totals[c]};background:${CAT_COLOR[c]}" title="${t(`cat_${c}`)}: ${bytes(s.totals[c])}"></i>`)}</div>` : html`<span class="faint small">${t('scanning')}</span>`}</td>
      <td class="r num">${s ? bytes(s.total) : ''}</td>
      <td>${gitCell(p.git)}</td>
      <td class="small"><div class="ellipsis" style="max-width:260px">${p.git?.lastCommitSubject || ''}</div><div class="faint">${p.git?.lastCommitAt ? ago(p.git.lastCommitAt) : ''}</div></td>
      <td class="small faint ellipsis" style="max-width:220px">${(p.git?.remote || '').replace(/^https:\/\/github.com\//, '')}</td></tr>`; })}</tbody></table>`);
}

// ---------- maintenance ----------
function maint() {
  const m = S.maint; if (!m) return;
  const lst = (arr, empty) => (arr.length ? arr.map((e) => html`<div class="it"><div class="grow small">${e.text}</div>${pill(levelKind(e.level), e.level)}</div>`) : html`<div class="it">${pill('good', empty)}</div>`);
  set($('#rulesBox'), lst(m.exposure, t('rules_ok')));
  set($('#driftBox'), lst(m.drift, t('rules_ok')));
  set($('#portsBox'), html`<div class="row">${m.freePorts.map((p) => html`<span class="chip num">${p}</span>`)}</div>`);
  set($('#cleanBox'), m.cleanup.length ? html`<table><thead><tr><th>${t('projects')}</th><th>path</th><th>kind</th><th class="r">${t('size')}</th><th></th></tr></thead><tbody>${m.cleanup.map((c) => html`<tr><td>${c.project}</td><td class="small ellipsis" style="max-width:420px">${c.path}</td><td>${t(`cat_${c.kind}`) === `cat_${c.kind}` ? c.kind : t(`cat_${c.kind}`)}</td><td class="r num">${bytes(c.bytes)}</td><td class="faint small">${c.why}</td></tr>`)}</tbody></table>` : html`<div class="faint">${t('nothing')}</div>`);
  set($('#findBox'), m.findings.length ? m.findings.map((f) => html`<div class="it"><div class="grow small">${f.text}</div><span class="chip">${f.kind}</span></div>`) : html`<div class="faint">${t('nothing')}</div>`);
  set($('#auditBox'), S.audit.length ? html`<table><tbody>${S.audit.slice(0, 60).map((a) => html`<tr><td class="faint small num">${new Date(a.at).toLocaleString()}</td><td>${a.actor}</td><td>${a.action}</td><td>${a.service || a.client || ''}</td><td>${a.ok === false ? pill('critical', t('failed')) : a.ok ? pill('good', t('done')) : ''}</td><td class="small faint ellipsis" style="max-width:360px">${a.message || a.decision || ''}</td></tr>`)}</tbody></table>` : html`<div class="faint">${t('nothing')}</div>`);
}

// ---------- assistant ----------
async function chatInit() {
  try { S.chat = JSON.parse(sessionStorage.getItem('ld-chat') || '[]'); } catch { S.chat = []; }
  const info = await api('/api/assistant/info');
  S.ai = info.data;
  set($('#aiInfo'), S.ai?.available ? `${S.ai.provider} · ${S.ai.model}` : '');
  renderChat();
  const form = $('#chatForm'); const input = $('#chatIn');
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    input.value = '';
    S.chat.push({ role: 'user', content: text });
    S.chat.push({ role: 'assistant', content: t('thinking'), pending: true });
    renderChat();
    const r = await api('/api/assistant', { method: 'POST', body: { messages: S.chat.filter((m) => !m.pending).map(({ role, content }) => ({ role, content })) } });
    S.chat.pop();
    S.chat.push({ role: 'assistant', content: r.ok && !r.data.error ? (r.data.reply || '') : `✕ ${r.data.error || r.status}`, tools: r.data.steps?.map((s) => s.tool) || [], proposals: r.data.proposals || [] });
    sessionStorage.setItem('ld-chat', JSON.stringify(S.chat.slice(-40)));
    renderChat();
  };
}
function renderChat() {
  const el = $('#chatBox'); if (!el) return;
  if (!S.ai?.available) return set(el, html`<div class="faint">${t('assistant_off')}</div>`);
  set(el, S.chat.map((m, i) => html`<div class="msg ${m.role}">${m.tools?.length ? html`<div class="tool">⚙ ${m.tools.join(' · ')}</div>` : ''}${m.content}
    ${m.proposals?.length ? html`<div class="mt small muted">${t('proposed')}</div><div class="row mt">${m.proposals.map((p, k) => html`<button class="btn sm danger" data-prop="${i}:${k}">${t('run_action')}: ${p.action} ${svcName(p.service)}</button>`)}</div>` : ''}</div>`));
  el.querySelectorAll('[data-prop]').forEach((b) => { b.onclick = () => { const [i, k] = b.dataset.prop.split(':').map(Number); const p = S.chat[i].proposals[k]; act(p.service, p.action); }; });
  el.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

window.addEventListener('resize', () => { if (S.view === 'overview' || S.view === 'gpu') history(); });
boot();
