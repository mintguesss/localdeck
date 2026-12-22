import { t, setLang, getLang } from './i18n.js';
import { loadReport, reportView, loadOom, oomView, fitCell, loadModes, modeCard, modeBar, editModes, loadBackups, loadPlugins, setupStart, setupTick } from './features.js';
import { computerSkeleton, computerBind, computerUpdate } from './computer.js';
// features.js imports these back; both sides only use them once everything is loaded.
export { $, S, html, raw, set, gb, ago, pill, toast, api, dialog, svcName, seriesColor, areaChart, curGpu, gpuList, reloadCfg, loadSettings, resetUnloadPresets };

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

// ---------- theme ----------
const THEMES = { violet: '#241f3a', graphite: '#0c0d10' };
function applyTheme(name) {
  const th = THEMES[name] ? name : 'violet';
  document.documentElement.dataset.theme = th;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEMES[th]);
  return th;
}
applyTheme(localStorage.getItem('ld-theme'));

// ---------- app state ----------
const S = { cfg: null, st: null, projects: [], gpu: null, maint: null, audit: [], chat: [], ai: null, view: 'overview', live: false, es: null, calls: null, keys: null, aiProjects: null, settings: null, repo: null, demo: false };
const VIEWS = ['overview', 'computer', 'services', 'gpu', 'ai', 'models', 'projects', 'maint', 'assistant', 'settings'];
const HIDDEN_VIEWS = ['setup']; // reachable by link, not in the menu
const NAV_ICON = { overview: '◎', computer: '▣', services: '▤', gpu: '▦', ai: '◇', models: '◈', projects: '◫', maint: '✓', assistant: '✦', settings: '⚙' };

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
  S.demo = Boolean(S.cfg.demo);
  setLang(S.cfg.ui?.lang || 'auto');
  applyTheme(localStorage.getItem('ld-theme') || S.cfg.ui?.theme);
  document.title = S.cfg.ui?.title || 'LocalDeck';
  shell();
  connect();
  loadSide();
  setInterval(loadSide, 15000);
  window.addEventListener('hashchange', route);
  if (!S.demo && !S.cfg.setupDone && !S.cfg.services.length && !location.hash) location.hash = '#setup';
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
    <div class="demo-bar glass" id="demoBar" hidden>${t('demo_banner')}</div>
    <main id="view"></main>
    <nav class="bottomnav glass" aria-label="views">${nav('bn')}</nav></div>`);
  $('#langBtn').onclick = () => { setLang(getLang() === 'en' ? 'zh-TW' : 'en'); shell(); route(); };
  setLive(S.live); // redrawing the shell (language switch) doesn't change the connection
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
  if (S.view === 'projects') jobs.push(api('/api/ai/projects').then((r) => { if (r.ok) S.aiProjects = r.data; }), api('/api/repofolio').then((r) => { if (r.ok) S.repo = r.data; }));
  if (S.view === 'maint') jobs.push(api('/api/maintenance').then((r) => { if (r.ok) S.maint = r.data; }), api('/api/audit').then((r) => { if (r.ok) S.audit = r.data; }));
  await Promise.allSettled(jobs);
  schedule();
}

let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); }

function route() {
  const v = (location.hash || '#overview').slice(1).split('/')[0];
  S.view = VIEWS.includes(v) || HIDDEN_VIEWS.includes(v) ? v : 'overview';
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
  const demo = $('#demoBar'); if (demo) demo.hidden = !S.demo;
  UPDATE[S.view]?.();
}

// ================= views =================
const SKELETON = {
  overview: () => html`<div class="stack">
    <section class="glass card slim" id="modeBar" hidden></section>
    <div class="grid g-hero">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card"><h2>${t('scheduler')}<span class="spacer"></span><span id="modePill"></span></h2><div id="schedBox"></div></section>
    </div>
    <section class="glass card" id="tilesBox"></section>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('services')}</h2><div class="list" id="svcList"></div></section>
      <section class="glass card"><h2>${t('alerts')}</h2><div class="list" id="alertList"></div></section>
    </div>
    <div class="grid g-2">
      <section class="glass card" id="peersCard" hidden><h2>${t('machines')}</h2><div class="list" id="peersBox"></div></section>
      <section class="glass card"><h2>${t('digest')}</h2><div id="digestBox"></div></section>
    </div></div>`,
  services: () => html`<div class="stack"><section class="glass card"><h2>${t('modes')}<span class="spacer"></span><button class="btn sm" id="modeEdit">${t('edit_modes')}</button></h2><div id="modeBox"></div></section><section class="glass card" id="svcTools"></section><div class="grid g-cards" id="svcCards"></div></div>`,
  gpu: () => html`<div class="stack">
    <div class="grid g-hero">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card"><h2>${t('scheduler')}<span class="spacer"></span><label class="row small"><span>${t('mode_enforce')}</span><span class="switch"><input type="checkbox" id="enforceSw"><i></i></span></label></h2><div id="schedBox"></div></section>
    </div>
    <section class="glass card"><h2>${t('report')}<span class="spacer"></span><span class="seg" id="repSeg"></span></h2><div id="repBox"></div></section>
    <section class="glass card"><h2>${t('oom_title')}</h2><div id="oomBox"></div></section>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('workloads')}</h2><div class="scroll-x" id="wlBox"></div></section>
      <section class="glass card"><h2>${t('per_process')}</h2><div class="scroll-x" id="procBox"></div></section>
    </div>
    <section class="glass card"><h2>${t('windows')}</h2><div id="weekBox"></div><div id="nlBox" class="mt"></div><div id="winEditor" class="mt"></div><div id="sugBox" class="mt"></div></section>
    <div class="grid g-2">
      <section class="glass card"><h2>${t('leases')}</h2><div id="leaseBox"></div></section>
      <section class="glass card"><h2>${t('sched_log')}</h2><div class="list" id="logBox"></div></section>
    </div></div>`,
  projects: () => html`<section class="glass card"><h2>${t('projects')}<span class="spacer"></span><span id="projTotal" class="muted"></span><a class="btn sm" href="#settings" style="text-decoration:none;color:inherit">${t('manage_sources')}</a></h2><div id="projLegend"></div><div class="scroll-x mt" id="projTable"></div></section>`,
  maint: () => html`<div class="stack">
    <div class="grid g-2">
      <section class="glass card"><h2>${t('rules')}</h2><div class="list" id="rulesBox"></div></section>
      <section class="glass card"><h2>${t('drift')}</h2><div class="list" id="driftBox"></div><h2 class="mt">${t('free_ports')}</h2><div id="portsBox"></div></section>
    </div>
    <section class="glass card"><h2>${t('cleanup')}</h2><div class="scroll-x" id="cleanBox"></div></section>
    <section class="glass card"><h2>${t('findings')}</h2><div class="list" id="findBox"></div></section>
    <section class="glass card"><h2>${t('audit')}</h2><div class="scroll-x" id="auditBox"></div></section></div>`,
  ai: () => html`<div class="stack">
    <section class="glass card" id="aiHero"></section>
    <section class="glass card"><h2>${t('api_keys')}</h2><div class="scroll-x" id="keysBox"></div></section>
    <section class="glass card"><h2>${t('ai_per_project')}<span class="spacer"></span><button class="btn sm" id="aiProjRescan">${t('rescan')}</button></h2><div class="scroll-x" id="aiProjBox"></div></section>
    <section class="glass card"><h2>${t('call_log')}</h2><div class="scroll-x" id="recentBox"></div></section></div>`,
  models: () => html`<div class="stack">
    <section class="glass card" id="modelHero"></section>
    <section class="glass card"><h2>${t('model_library')}<span class="spacer"></span><label class="row small plain"><span class="switch"><input type="checkbox" id="fitOnly"><i></i></span>${t('fit_only')}</label><span class="seg" id="modelFilter"></span><button class="btn sm" id="modelRescan">${t('rescan')}</button></h2><div class="scroll-x" id="modelTable"></div></section></div>`,
  settings: () => html`<div class="stack">
    <div class="grid g-2"><section class="glass card"><h2>${t('appearance')}</h2><div id="setLook"></div></section><section class="glass card"><h2>${t('connect')}</h2><div id="setConnect"></div></section></div>
    <section class="glass card" id="sources"><h2>${t('project_sources')}</h2><div id="setSources"></div></section>
    <section class="glass card"><h2>${t('refresh_rates')}</h2><div id="setRefresh"></div></section>
    <div class="grid g-2"><section class="glass card"><h2>${t('assistant')}</h2><div id="setAi"></div></section><section class="glass card"><h2>${t('notifications')}</h2><div id="setNotify"></div></section></div>
    <div class="grid g-2"><section class="glass card"><h2>${t('digest')}</h2><div id="setDigest"></div></section><section class="glass card"><h2>${t('model_proxies')}</h2><div id="setProxy"></div></section></div>
    <section class="glass card"><h2>${t('machines')}</h2><div id="setPeers"></div></section>
    <div class="grid g-2"><section class="glass card"><h2>${t('backups')}</h2><div id="setBackups"></div></section><section class="glass card"><h2>${t('plugins')}</h2><div id="setPlugins"></div></section></div>
    <div class="grid g-2"><section class="glass card"><h2>${t('model_dirs')}</h2><div id="setModelDirs"></div></section><section class="glass card"><h2>repofolio</h2><div id="setExport"></div></section></div></div>`,
  computer: () => computerSkeleton(),
  setup: () => html`<section class="glass card setup" id="setupBox"></section>`,
  assistant: () => html`<section class="glass card"><h2>${t('assistant')}<span class="spacer"></span><span id="aiInfo" class="faint"></span></h2>
    <div class="chat" id="chatBox"></div>
    <form class="composer mt" id="chatForm"><textarea id="chatIn" rows="2" placeholder="${t('ask_placeholder')}"></textarea><button class="btn primary" type="submit">${t('send')}</button></form></section>`,
};

const UPDATE = {
  overview() { modeBar(); vramHero(); schedBox(); tiles(); history(); svcList(); alertList(); machines(); },
  services() { modeCard(); svcCards(); },
  setup() { setupTick(); },
  computer() { computerUpdate(); },
  gpu() { vramHero(); schedBox(); history(); workloads(); procs(); week(); leases(); schedLog(); const sw = $('#enforceSw'); if (sw && S.gpu) sw.checked = Boolean(S.gpu.enforce); },
  projects() { projects(); },
  maint() { maint(); },
  assistant() {},
  ai() {},
  models() { modelsView(); },
  settings() {},
};

const BIND = {
  overview() { bindTableToggle(); digestCard(); loadModes(); },
  services() { svcToolbar(); loadModes(); $('#modeEdit').onclick = () => editModes(); },
  setup() { setupStart(); },
  computer() { computerBind(); },
  ai() { loadAi(); $('#aiProjRescan').onclick = async () => { await api('/api/ai/projects/rescan', { method: 'POST' }); toast(t('scanning')); setTimeout(loadAi, 15000); }; },
  settings() { loadSettings(); },
  models() { loadModels(); $('#modelRescan').onclick = async () => { $('#modelRescan').disabled = true; toast(t('scanning')); const r = await api('/api/models/rescan', { method: 'POST' }); if (r.ok) S.models = r.data; $('#modelRescan').disabled = false; modelsView(); }; },
  gpu() {
    bindTableToggle(); loadReport(); loadOom();
    $('#enforceSw').onchange = async (e) => {
      const r = await api('/api/gpu/settings', { method: 'POST', body: { enforce: e.target.checked } });
      toast(r.ok ? t('saved') : r.data.error); loadSide();
    };
    api('/api/gpu').then((r) => { if (r.ok) { S.gpu = r.data; winEditor(); suggestions(); nlWindow(); } });
  },
  assistant() { chatInit(); },
};

let showHistTable = false;
function bindTableToggle() {
  document.querySelectorAll('[data-toggle-table]').forEach((b) => { b.onclick = () => { showHistTable = !showHistTable; b.textContent = showHistTable ? t('chart_view') : t('table_view'); history(); }; });
}

// ---------- which GPU is on screen (several GPUs) ----------
function gpuList() { return S.st?.gpus || []; }
function curGpu() { return gpuList().find((g) => g.index === S.gpuSel) || S.st?.gpu || null; }
const onGpu = (st, g) => (!st ? 0 : st.vramByGpu ? st.vramByGpu[g.index] || 0 : g.index === S.st.gpu?.index ? st.vramMB || 0 : 0);
function schedFor(g) {
  const sc = S.st?.scheduler; if (!sc?.devices || !g) return sc;
  return { ...sc, ...(sc.devices.find((d) => d.gpu === g.index) || { free: 0, needed: 0, deficit: 0 }), demands: (sc.demands || []).filter((d) => d.gpu === g.index) };
}
function gpuPicker() {
  const l = gpuList(); if (l.length < 2) return '';
  const cur = curGpu();
  return html`<div class="gpus" role="group" aria-label="GPU">${l.map((g) => html`<button type="button" class="gpu-pick ${g.index === cur?.index ? 'on' : ''}" data-gpu="${g.index}" aria-pressed="${g.index === cur?.index}"><span class="row small"><b>GPU ${g.index}</b><span class="faint ellipsis grow">${g.name}</span><span class="num">${g.utilPct ?? '–'}%</span></span><span class="meter"><i style="width:${g.totalMB ? Math.min(100, (g.usedMB || 0) / g.totalMB * 100).toFixed(1) : 0}%;background:var(--s7)"></i></span><span class="faint small num">${gb(g.usedMB)} / ${gb(g.totalMB)}</span></button>`)}</div>`;
}
function bindGpuPick(el) {
  el.querySelectorAll('[data-gpu]').forEach((b) => { b.onclick = () => { S.gpuSel = Number(b.dataset.gpu); update(); if (S.view === 'gpu') loadReport(); }; });
}

// ---------- VRAM hero ----------
function vramParts() {
  const st = S.st; const g = curGpu(); if (!g?.totalMB) return null;
  const parts = [];
  for (const s of S.cfg.services) { const v = onGpu(st.statuses?.[s.id], g); if (v) parts.push({ id: s.id, mb: v }); }
  const other = st.unclaimedByGpu ? st.unclaimedByGpu[g.index] : g.index === st.gpu?.index ? st.unclaimedVramMB : 0;
  if (other) parts.push({ id: '_other', mb: other });
  const counted = parts.reduce((a, p) => a + p.mb, 0);
  const sys = Math.max(0, g.usedMB - counted); // driver / desktop memory not attributed to a process
  return { g, parts, sys };
}
function vramHero() {
  const el = $('#vramHero'); const p = vramParts(); if (!el) return;
  if (!p) { set(el, html`${gpuPicker()}<div class="hero-label">${t('vram')}</div><div class="muted mt">${t('no_gpu')}</div>`); return bindGpuPick(el); }
  const { g, parts, sys } = p;
  const pct = (mb) => `${(mb / g.totalMB * 100).toFixed(2)}%`;
  const segs = parts.map((x) => html`<i style="width:${pct(x.mb)};background:${seriesColor(x.id === '_other' ? '' : x.id)}" title="${svcName(x.id)}: ${gb(x.mb)}"></i>`);
  if (sys > 64) segs.push(html`<i style="width:${pct(sys)};background:var(--s-other);opacity:.5" title="system: ${gb(sys)}"></i>`);
  set(el, html`${gpuPicker()}<div class="row"><div class="hero-label">${t('vram')} · ${g.name}</div></div>
    <div class="hero-num num">${(g.usedMB / 1024).toFixed(1)}<small>/ ${(g.totalMB / 1024).toFixed(1)} GB</small></div>
    <div class="muted small num">${t('free')} ${gb(g.totalMB - g.usedMB)} · ${t('gpu_util')} ${g.utilPct ?? '–'}%${g.utilPeakPct != null && g.utilPeakPct !== g.utilPct ? ` (${t('util_peak')} ${g.utilPeakPct}%)` : ''} · ${t('temp')} ${g.tempC ?? '–'}°C · ${t('power')} ${g.powerW != null ? Math.round(g.powerW) : '–'} W</div>
    <div class="segbar mt" role="img" aria-label="${t('vram')}">${segs}</div>
    <div class="legend">${parts.map((x) => html`<span><i class="sw" style="background:${seriesColor(x.id === '_other' ? '' : x.id)}"></i>${svcName(x.id)} <b class="num">${gb(x.mb)}</b></span>`)}${sys > 64 ? html`<span><i class="sw" style="background:var(--s-other);opacity:.5"></i>system <b class="num">${gb(sys)}</b></span>` : ''}</div>`);
  bindGpuPick(el);
}

// Priority ladder: who holds VRAM now vs. what each may need at peak, highest priority first.
function ladder() {
  const g = curGpu(); const total = g?.totalMB; if (!total) return '';
  const rows = S.cfg.services.filter((s) => s.gpu).sort((a, b) => b.gpu.priority - a.gpu.priority);
  return html`<div class="mt small muted">${t('workloads')}</div><div class="ladder">${rows.map((s) => {
    const used = onGpu(S.st.statuses?.[s.id], g); const c = seriesColor(s.id);
    return html`<div class="rung"><span class="prio num">${s.gpu.priority}</span><span class="nm ellipsis">${s.name || s.id}</span>
      <span class="track"><i class="peak" style="width:${Math.min(100, s.gpu.peakMB / total * 100).toFixed(1)}%;color:${c}"></i><i class="cur" style="width:${(used / total * 100).toFixed(1)}%;background:${c}"></i></span>
      <span class="num small">${gb(used)}<span class="faint"> / ${gb(s.gpu.peakMB)}</span></span></div>`;
  })}</div>`;
}
function schedBox() {
  const el = $('#schedBox'); const sc = schedFor(curGpu()); if (!el) return;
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
  const g = curGpu();
  areaChart($('#histBox'), (S.gpu?.histories && g ? S.gpu.histories[g.index] : S.gpu?.history) || [], { table: showHistTable, label: t('vram_history') });
}
// h: [{ t, used, total, owners, peak? }]. A long pause between points is drawn as a gap.
function areaChart(el, h, { table = false, label = '', gap = 5 * 60000, long = false, nameOf = svcName, colorOf = (id) => seriesColor(id === '_other' ? '' : id) } = {}) {
  if (!el) return;
  const when = (ts) => new Date(ts).toLocaleString(getLang(), long ? { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (h.length < 2) return set(el, html`<div class="faint">–</div>`);
  const ids = [];
  for (const p of h) for (const k of Object.keys(p.owners || {})) if (!ids.includes(k)) ids.push(k);
  const order = S.cfg.services.filter((s) => s.gpu).map((s) => s.id);
  ids.sort((a, b) => (a === '_other') - (b === '_other') || (order.indexOf(a) >>> 0) - (order.indexOf(b) >>> 0));
  if (table) {
    const step = Math.max(1, Math.floor(h.length / 12));
    const rows = h.filter((_, i) => i % step === 0 || i === h.length - 1);
    return set(el, html`<div class="scroll-x"><table><thead><tr><th>${t('time')}</th>${ids.map((id) => html`<th class="r">${nameOf(id)}</th>`)}<th class="r">${t('total')}</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr><td class="num">${when(p.t)}</td>${ids.map((id) => html`<td class="r num">${gb(p.owners?.[id] || 0)}</td>`)}<td class="r num">${gb(p.used)}</td></tr>`)}</tbody></table></div>`);
  }
  const W = Math.max(320, el.clientWidth || 800); const H = 220; const L = 44; const R = 8; const T = 10; const B = 24;
  const total = h[h.length - 1].total || Math.max(...h.map((p) => p.used));
  const t0 = h[0].t; const t1 = h[h.length - 1].t;
  const x = (tt) => L + (W - L - R) * ((tt - t0) / Math.max(1, t1 - t0));
  const y = (mb) => T + (H - T - B) * (1 - mb / total);
  const stacks = h.map((p) => { let acc = 0; return ids.map((id) => { const lo = acc; acc += p.owners?.[id] || 0; return [lo, acc]; }); });
  const runs = []; h.forEach((p, i) => { if (!i || p.t - h[i - 1].t > gap) runs.push([]); runs.at(-1).push(i); });
  for (let i = runs.length - 1; i >= 0; i--) if (runs[i].length < 2 && runs.length > 1) runs.splice(i, 1); // one lone point has no area to draw
  const uid = el.id || 'c';
  const areas = ids.map((id, k) => runs.map((run, ri) => {
    const top = run.map((i) => `${x(h[i].t).toFixed(1)},${y(stacks[i][k][1]).toFixed(1)}`);
    const bot = run.map((i) => `${x(h[i].t).toFixed(1)},${y(stacks[i][k][0]).toFixed(1)}`).reverse();
    const c = colorOf(id); const a = id === '_other' ? 0.5 : 1;
    // glassy fill: stronger at the top edge, fading down; a crisp 1.5px edge carries the series colour
    return (ri ? '' : `<linearGradient id="${uid}hg${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${0.62 * a}"/><stop offset="1" stop-color="${c}" stop-opacity="${0.22 * a}"/></linearGradient>`)
      + `<path d="M${top.join('L')}L${bot.join('L')}Z" fill="url(#${uid}hg${k})" stroke="rgba(6,3,12,.55)" stroke-width="1" stroke-linejoin="round"/>`
      + `<path d="M${top.join('L')}" fill="none" stroke="${c}" stroke-opacity="${a}" stroke-width="1.5" stroke-linejoin="round"/>`;
  }).join('')).join('');
  const totalLine = runs.map((run) => `<path class="total-line" d="M${run.map((i) => `${x(h[i].t).toFixed(1)},${y(h[i].used).toFixed(1)}`).join('L')}"/>`).join('');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(total * f)}" y2="${y(total * f)}"/><text class="axis-text" x="${L - 6}" y="${y(total * f) + 4}" text-anchor="end">${(total * f / 1024).toFixed(0)}G</text>`).join('');
  const tl = [t0, (t0 + t1) / 2, t1].map((tt, i) => `<text class="axis-text" x="${x(tt)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(long ? new Date(tt).toLocaleString(getLang(), { month: 'numeric', day: 'numeric', hour: '2-digit' }) : new Date(tt).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' }))}</text>`).join('');
  set(el, html`<div class="legend" style="margin:0 0 10px">${ids.map((id) => html`<span><i class="sw" style="background:${colorOf(id)}"></i>${nameOf(id)}</span>`)}<span><i class="sw" style="background:#fff;height:2px"></i>${t('used')}</span></div>
    <div class="chart">${raw(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${ticks}${areas}${totalLine}${tl}<line class="cross" y1="${T}" y2="${H - B}" visibility="hidden"/><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/></svg>`)}<div class="tip" hidden></div></div>`);
  const svg = el.querySelector('svg'); const tip = el.querySelector('.tip'); const cross = el.querySelector('.cross');
  const move = (ev) => {
    const r = svg.getBoundingClientRect(); const px = (ev.clientX - r.left) * (W / r.width);
    const tt = t0 + (px - L) / (W - L - R) * (t1 - t0);
    let i = 0; let best = Infinity; h.forEach((p, k) => { const d = Math.abs(p.t - tt); if (d < best) { best = d; i = k; } });
    const p = h[i];
    cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t)); cross.setAttribute('visibility', 'visible');
    set(tip, html`<div class="faint small">${when(p.t)}</div>${ids.slice().reverse().map((id) => html`<div class="r"><span><i class="sw" style="background:${colorOf(id)}"></i>${nameOf(id)}</span><b class="num">${gb(p.owners?.[id] || 0)}</b></div>`)}<div class="r"><span>${t('used')}</span><b class="num">${gb(p.used)} / ${gb(p.total)}</b></div>${p.peak && p.peak > p.used ? html`<div class="r"><span>${t('util_peak')}</span><b class="num">${gb(p.peak)}</b></div>` : ''}`);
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
      ${s.gpu ? html`<div class="faint small">${t('priority')} ${s.gpu.priority} · ${t('peak')} ${gb(s.gpu.peakMB)} · ${t(`preempt_${s.gpu.preempt || 'none'}`)}${gpuList().length > 1 && s.gpu.device != null ? ` · GPU ${s.gpu.device}` : ''}</div>` : ''}
      ${s.dependsOn?.length ? html`<div class="faint small">${t('needs')} ${s.dependsOn.map(svcName).join(', ')}</div>` : ''}
      ${st.health && !st.health.ok ? html`<div class="small">${pill('warning', st.health.error || `HTTP ${st.health.status}`)}</div>` : ''}
      ${uptimeLine(s)}
      <div class="actions">
        ${s.self ? '' : html`<button class="btn sm" data-act="start" data-id="${s.id}" ${st.up ? raw('disabled') : ''}>${t('start')}</button>
        <button class="btn sm danger" data-act="stop" data-id="${s.id}" ${!st.up ? raw('disabled') : ''}>${t('stop')}</button>
        <button class="btn sm" data-act="restart" data-id="${s.id}">${t('restart')}</button>`}
        ${s.log ? html`<button class="btn sm" data-log="${s.id}">${t('log')}</button>` : ''}
        ${!s.self && (s.deploy || s.project) ? html`<button class="btn sm" data-act="deploy" data-id="${s.id}" title="${t('deploy_hint')}">${t('deploy')}</button>` : ''}
        <button class="btn sm" data-edit="${s.id}" title="${t('edit_service')}" aria-label="${t('edit_service')}">⚙</button>
        ${s.url ? html`<a class="btn sm" href="${s.url}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">${t('open')} ↗</a>` : ''}
        <span class="spacer" style="flex:1"></span>${auto}</div></article>`;
  }));
  el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.id, b.dataset.act); });
  el.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => showLogExplain(b.dataset.log); });
  el.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editService(b.dataset.edit); });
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
  if (!force && (action === 'stop' || action === 'restart' || action === 'deploy')) {
    const ok = await dialog(html`<h3>${t({ stop: 'confirm_stop', restart: 'confirm_restart', deploy: 'confirm_deploy' }[action], { x: name })}</h3>${action === 'deploy' ? html`<p class="muted small">${t('deploy_hint')}</p>` : ''}`, [{ label: t('cancel'), value: false }, { label: t(action), value: true, cls: 'danger' }]);
    if (!ok) { schedule(); return; }
  }
  toast(`${t(action === 'autostart-on' || action === 'autostart-off' ? 'autostart' : action)} ${name}…`, action === 'deploy' ? 60000 : 3500);
  const r = await api(`/api/services/${id}/${action}`, { method: 'POST', body: { force } });
  if (r.status === 409) {
    const go = await dialog(html`<h3>${t(action === 'stop' ? 'needed_title' : 'blocked_title')}</h3><p class="muted">${r.data.message}</p>`, [{ label: t('cancel'), value: false }, { label: t(action === 'stop' ? 'force_stop' : 'force_start'), value: true, cls: 'danger' }]);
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
  set(el, l.length ? l.map((a) => html`<div class="it small"><span class="faint num" style="width:90px">${new Date(a.at).toLocaleString(getLang(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><div class="grow">${a.type} <b>${a.id || a.client || ''}</b> ${a.mb ? `${a.mb} MB` : ''} <span class="faint">${a.reason || a.message || ''}</span></div>${a.ok === false ? pill('critical', t('failed')) : ''}</div>`) : html`<div class="faint">${t('none')}</div>`);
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
  set(el, html`<table><thead><tr><th style="min-width:260px">${t('projects')}</th><th style="min-width:220px">${t('size')}</th><th class="r"></th><th>${t('status')}</th><th>${t('last_commit')}</th><th>AI</th><th>repofolio</th><th></th></tr></thead><tbody>
    ${list.map((p) => { const s = p.size; return html`<tr>
      <td><div class="name">${p.name}</div><div class="faint small">${p.group ? `${p.group} / ` : ''}${p.path}</div>${projMeta(p)}</td>
      <td>${s ? html`<div class="segbar thin" style="width:${Math.max(4, s.total / max * 100)}%">${CATS.filter((c) => s.totals[c] > 0).map((c) => html`<i style="flex:${s.totals[c]};background:${CAT_COLOR[c]}" title="${t(`cat_${c}`)}: ${bytes(s.totals[c])}"></i>`)}</div>` : html`<span class="faint small">${t('scanning')}</span>`}</td>
      <td class="r num">${s ? bytes(s.total) : ''}</td>
      <td>${gitCell(p.git)}</td>
      <td class="small"><div class="ellipsis" style="max-width:260px">${p.git?.lastCommitSubject || ''}</div><div class="faint">${p.git?.lastCommitAt ? ago(p.git.lastCommitAt) : ''}</div></td>
      <td>${aiChips(S.aiProjects?.find((x) => x.id === p.id)?.providers)}</td>
      <td>${repoCell(S.repo?.byProject?.[p.id])}<div class="small faint ellipsis" style="max-width:200px">${(p.git?.remote || '').replace(/^https:\/\/github.com\//, '')}</div></td><td class="r"><button class="btn sm" data-phide="${p.id}" title="${t('hide')}">${t('hide')}</button></td></tr>`; })}</tbody></table>`);
  el.querySelectorAll('[data-phide]').forEach((b) => { b.onclick = async () => {
    const p = S.projects.find((x) => x.id === b.dataset.phide); if (!p) return;
    const ok = await dialog(html`<h3>${t('confirm_hide', { x: p.name })}</h3><p class="muted small">${t('hide_hint')}</p>`, [{ label: t('cancel'), value: false }, { label: t('hide'), value: true }]);
    if (!ok) return;
    const r = await api('/api/projects/hide', { method: 'POST', body: { path: p.path } });
    if (r.ok) { S.projects = S.projects.filter((x) => x.id !== p.id); projects(); toast(t('saved')); } else toast(`✕ ${r.data.error}`, 5000);
  }; });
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
  set($('#auditBox'), S.audit.length ? html`<table><tbody>${S.audit.slice(0, 60).map((a) => html`<tr><td class="faint small num">${new Date(a.at).toLocaleString(getLang())}</td><td>${a.actor}</td><td>${a.action}</td><td>${a.service || a.client || ''}</td><td>${a.ok === false ? pill('critical', t('failed')) : a.ok ? pill('good', t('done')) : ''}</td><td class="small faint ellipsis" style="max-width:360px">${a.message || a.decision || ''}</td></tr>`)}</tbody></table>` : html`<div class="faint">${t('nothing')}</div>`);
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

// ================= added views & widgets =================
const SOURCES = ['localdeck-assistant', 'ollama-proxy', 'api'];
const srcColor = (s) => { const i = SOURCES.indexOf(s); return i >= 0 ? `var(--s${i + 1})` : 'var(--s-other)'; };
const srcName = (s) => t(`src_${s}`) === `src_${s}` ? s : t(`src_${s}`);
const PROVIDER_LABEL = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Gemini', ollama: 'Ollama', openrouter: 'OpenRouter', groq: 'Groq', deepseek: 'DeepSeek', mistral: 'Mistral', local: '', langchain: 'LangChain' };

// ---------- uptime strip on service cards ----------
function uptimeLine(s) {
  const u = S.st.uptime?.[s.id]; if (!u || u.h24 == null) return '';
  const kind = s.optional ? 'idle' : u.h24 >= 99.5 ? 'good' : u.h24 >= 95 ? 'warning' : 'critical';
  return html`<div class="uprow small"><span class="faint">${t('uptime')}</span> ${pill(kind, `24h ${u.h24}%`)} <span class="faint num">7d ${u.d7 ?? '–'}%</span>${u.crashes24h ? html` ${pill('serious', t('crashes_n', { n: u.crashes24h }))}` : ''}${s.restart?.onCrash ? html` <span class="chip">${t('auto_restart')}</span>` : ''}</div>`;
}

// ---------- services toolbar: add / discover ----------
function svcToolbar() {
  const el = $('#svcTools'); if (!el) return;
  set(el, html`<div class="row"><button class="btn sm primary" id="svcAdd">＋ ${t('add_service')}</button><button class="btn sm" id="svcDiscover">⌕ ${t('discover')}</button><span class="faint small">${t('discover_hint')}</span></div><div id="discoverBox"></div>`);
  $('#svcAdd').onclick = () => editService(null);
  $('#svcDiscover').onclick = runDiscover;
}
async function runDiscover() {
  const box = $('#discoverBox'); set(box, html`<div class="faint small mt">${t('scanning')}</div>`);
  const r = await api('/api/discover');
  const list = r.ok ? r.data : [];
  if (!list.length) return set(box, html`<div class="mt">${pill('good', t('discover_none'))}</div>`);
  set(box, html`<div class="list mt">${list.map((c, i) => html`<div class="it"><div class="grow"><div class="name">${c.service.name} <span class="chip">${c.source}</span></div><div class="faint small">${c.reason} · ${c.service.startup?.type || ''}${c.service.gpu ? ` · GPU ${gb(c.service.gpu.peakMB)}` : ''}</div></div><button class="btn sm" data-cand="${i}">${t('review_add')}</button></div>`)}</div>`);
  box.querySelectorAll('[data-cand]').forEach((b) => { b.onclick = () => editService(null, list[+b.dataset.cand].service); });
}

// ---------- service editor ----------
const STARTUP_TYPES = ['scheduled-task', 'startup-folder', 'pm2', 'docker', 'command', 'systemd-user', 'launchd', 'on-demand', 'none'];
const STARTUP_FIELD = { 'scheduled-task': 'task', 'startup-folder': 'file', pm2: 'name', docker: 'container', 'systemd-user': 'unit', launchd: 'label', 'on-demand': 'by' };
let unloadPresets = null;
function resetUnloadPresets() { unloadPresets = null; }
async function editService(id, preset) {
  if (!unloadPresets) unloadPresets = (await api('/api/unload-presets')).data || [];
  const s = preset ? JSON.parse(JSON.stringify(preset)) : id ? (await api(`/api/services/${id}`)).data : { id: '', name: '', ports: [], startup: { type: 'none' } };
  const st = s.startup || { type: 'none' };
  const d = $('#dlg');
  const field = (label, name, value, extra = '') => html`<label class="fld"><span>${label}</span><input name="${name}" value="${value ?? ''}" ${raw(extra)}></label>`;
  set(d, html`<form id="svcForm" class="form">
    <h3>${id ? t('edit_service') : t('add_service')}</h3>
    <div class="grid2">${field('ID', 'id', s.id, 'required pattern="[a-z0-9][a-z0-9-]*"')}${field(t('name'), 'name', s.name)}
      ${field(t('ports'), 'ports', (s.ports || []).join(', '), 'placeholder="8000, 8001"')}${field(t('health_url'), 'health', typeof s.health === 'string' ? s.health : s.health?.url, 'placeholder="http://127.0.0.1:8000/healthz"')}
      ${field(t('project_dir'), 'project', s.project)}${field(t('log_file'), 'log', s.log)}
      ${field(t('open_url'), 'url', s.url)}<label class="fld"><span>${t('optional')}</span><span class="row"><span class="switch"><input type="checkbox" name="optional" ${s.optional ? raw('checked') : ''}><i></i></span><span class="faint small">${t('optional_hint')}</span></span></label></div>
    <h4>${t('how_started')}</h4>
    <div class="grid2"><label class="fld"><span>${t('startup_type')}</span><select name="stype">${STARTUP_TYPES.map((x) => html`<option value="${x}" ${x === st.type ? raw('selected') : ''}>${t(`st_${x}`)}</option>`)}</select></label>
      ${field(t('startup_ref'), 'sref', st[STARTUP_FIELD[st.type]] || '')}
      <label class="fld wide"><span>${t('command')}</span><input name="argv" value="${(st.argv || []).map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}" placeholder='node server.js --port 8000'></label>
      ${field(t('workdir'), 'scwd', st.cwd)}</div>
    <div class="fld"><span>${t('depends_on')}</span><div class="row checks">${S.cfg.services.filter((x) => x.id !== id && !x.self).map((x) => html`<label class="chip"><input type="checkbox" name="dep" value="${x.id}" ${(s.dependsOn || []).includes(x.id) ? raw('checked') : ''}> ${x.name || x.id}</label>`)}</div></div>
    <h4>GPU</h4>
    <div class="grid2"><label class="fld"><span>${t('uses_gpu')}</span><span class="switch"><input type="checkbox" name="gpuOn" ${s.gpu ? raw('checked') : ''}><i></i></span></label>
      ${field(t('priority'), 'prio', s.gpu?.priority ?? 30, 'type="number" min="0" max="1000"')}${field(t('peak') + ' (MB)', 'peak', s.gpu?.peakMB ?? 2000, 'type="number" min="0"')}
      <label class="fld"><span>${t('preempt')}</span><select name="preempt">${['none', 'unload', 'ollama-unload', 'stop-service'].map((x) => html`<option value="${x}" ${x === (s.gpu?.preempt || 'none') ? raw('selected') : ''}>${t(`preempt_${x}`)}</option>`)}</select></label>
      <label class="fld"><span>${t('unload_how')}</span><select name="unload"><option value="">–</option>${unloadPresets.map((p) => html`<option value="${p.id}" ${p.id === (typeof s.gpu?.unload === 'string' ? s.gpu.unload : s.gpu?.unload?.preset) ? raw('selected') : ''}>${p.label}</option>`)}</select></label>
      ${field(t('idle_unload_min'), 'idleMin', s.gpu?.idleUnloadMin ?? '', `type="number" min="1" max="1440" placeholder="${t('off')}"`)}
      ${gpuList().length > 1 ? html`<label class="fld"><span>${t('which_gpu')}</span><select name="gdev"><option value="">${t('gpu_default')}</option><option value="auto" ${s.gpu?.device === 'auto' ? raw('selected') : ''}>${t('gpu_auto')}</option>${gpuList().map((g) => html`<option value="${g.index}" ${s.gpu?.device === g.index ? raw('selected') : ''}>${g.index}: ${g.name}</option>`)}</select></label>` : ''}</div>
    <div class="faint small">${t('idle_unload_hint')}</div>
    <h4>${t('reliability')}</h4>
    <div class="grid2"><label class="fld"><span>${t('auto_restart')}</span><span class="switch"><input type="checkbox" name="rOn" ${s.restart?.onCrash ? raw('checked') : ''}><i></i></span></label>${field(t('max_per_hour'), 'rMax', s.restart?.maxPerHour ?? 3, 'type="number" min="1" max="20"')}
      <label class="fld wide"><span>${t('deploy_steps')}</span><textarea name="deploy" rows="2" placeholder="npm ci&#10;npm run build">${(s.deploy?.steps || []).map((x) => (typeof x === 'string' ? x : x.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' '))).join('\n')}</textarea></label></div>
    <div id="svcErr" class="small" role="alert"></div>
    <div class="row mt" style="justify-content:flex-end">${id && !s.self ? html`<button type="button" class="btn danger" id="svcDel">${t('remove')}</button><span style="flex:1"></span>` : ''}<button type="button" class="btn" id="svcCancel">${t('cancel')}</button><button class="btn primary" type="submit">${t('save')}</button></div></form>`);
  d.showModal();
  $('#svcCancel').onclick = () => d.close();
  if ($('#svcDel')) $('#svcDel').onclick = async () => { d.close(); const ok = await dialog(html`<h3>${t('confirm_remove', { x: s.name || s.id })}</h3><p class="muted small">${t('remove_hint')}</p>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }]); if (!ok) return; const r = await api(`/api/services/${id}`, { method: 'DELETE' }); toast(r.ok ? t('saved') : `✕ ${r.data.message}`); if (r.ok) await reloadCfg(); };
  $('#svcForm').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target); const f = Object.fromEntries(fd.entries()); const chk = (n) => e.target.elements[n].checked;
    const type = f.stype; const startup = { type };
    if (STARTUP_FIELD[type]) startup[STARTUP_FIELD[type]] = f.sref;
    if (type === 'command') { startup.argv = splitArgs(f.argv); if (f.scwd) startup.cwd = f.scwd; }
    const body = { ...s, id: f.id.trim(), name: f.name.trim() || f.id.trim(), ports: f.ports.split(/[,\s]+/).map(Number).filter(Boolean), project: f.project || undefined, log: f.log || undefined, url: f.url || undefined, optional: chk('optional'), dependsOn: fd.getAll('dep'), startup,
      health: f.health ? { url: f.health } : undefined, match: f.project ? (s.match?.length ? s.match : [f.project]) : s.match,
      gpu: chk('gpuOn') ? { ...(s.gpu || {}), priority: Number(f.prio), peakMB: Number(f.peak), preempt: f.preempt, unload: f.preempt === 'unload' && f.unload ? f.unload : undefined, idleUnloadMin: Number(f.idleMin) >= 1 ? Number(f.idleMin) : undefined, device: 'gdev' in f ? (f.gdev === '' ? undefined : f.gdev === 'auto' ? 'auto' : Number(f.gdev)) : s.gpu?.device } : undefined,
      restart: chk('rOn') ? { onCrash: true, maxPerHour: Number(f.rMax) || 3 } : undefined,
      deploy: f.deploy.trim() ? { steps: f.deploy.trim().split(/\r?\n/).map(splitArgs).filter((x) => x.length) } : undefined };
    const r = await api(id ? `/api/services/${id}` : '/api/services', { method: id ? 'PUT' : 'POST', body });
    if (!r.ok) return set($('#svcErr'), html`${pill('critical', r.data.message || r.data.error || 'error')}`);
    d.close(); toast(t('saved')); await reloadCfg();
  };
}
function splitArgs(s) { const out = []; let cur = ''; let q = false; let any = false; for (const c of String(s || '')) { if (c === '"') { q = !q; any = true; continue; } if (/\s/.test(c) && !q) { if (cur || any) out.push(cur); cur = ''; any = false; continue; } cur += c; } if (cur || any) out.push(cur); return out; }
async function reloadCfg() { const r = await api('/api/config'); if (r.ok) S.cfg = r.data; schedule(); }

// ---------- log dialog with "explain" ----------
async function showLogExplain(id) {
  const r = await api(`/api/services/${id}/log?lines=300`);
  const body = r.ok && r.data.ok ? r.data.lines.join('\n') : (r.data.message || r.data.error);
  const d = $('#dlg');
  set(d, html`<h3>${svcName(id)} · ${t('log')}</h3><div class="faint small">${r.data.path || ''}</div><pre class="log">${body}</pre><div id="explainBox"></div>
    <div class="row mt" style="justify-content:flex-end"><button class="btn" id="explainBtn">✦ ${t('explain')}</button><button class="btn primary" id="logClose">${t('ok')}</button></div>`);
  d.showModal();
  const pre = d.querySelector('pre.log'); pre.scrollTop = pre.scrollHeight;
  $('#logClose').onclick = () => d.close();
  $('#explainBtn').onclick = async () => {
    $('#explainBtn').disabled = true; set($('#explainBox'), html`<div class="faint small mt">${t('thinking')}</div>`);
    const x = await api(`/api/services/${id}/explain`, { method: 'POST' });
    set($('#explainBox'), x.ok ? html`<div class="explain mt">${x.data.text}</div>` : html`<div class="mt">${pill('warning', x.data.error || 'error')}</div>`);
  };
}

// ---------- overview: machines + digest ----------
function machines() {
  const el = $('#peersBox'); if (!el) return;
  const peers = S.st.peers || [];
  $('#peersCard')?.toggleAttribute('hidden', !peers.length);
  if (!peers.length) return;
  set(el, peers.map((p) => html`<div class="it"><div class="grow"><div class="name">${p.name} <span class="faint small">${p.platform || ''}</span></div>
    <div class="faint small num">${p.ok ? html`${p.gpu ? `${gb(p.gpu.usedMB)} / ${gb(p.gpu.totalMB)} VRAM · ` : ''}CPU ${p.cpuPct ?? '–'}% · ${t('services_up')} ${p.services.up}/${p.services.total}${p.services.down.length ? ` · ${t('down')}: ${p.services.down.join(', ')}` : ''}` : p.error}</div></div>
    ${p.ok ? pill(p.services.down.length || p.alerts ? 'warning' : 'good', p.services.down.length ? t('needs_look') : t('up')) : pill('critical', t('unreachable'))}<a class="btn sm" href="${p.url}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">↗</a></div>`));
}
async function digestCard() {
  const el = $('#digestBox'); if (!el) return;
  const r = await api('/api/digest');
  const d = r.data;
  set(el, html`${d ? html`<pre class="digest">${d.text}</pre><div class="faint small">${ago(d.at)}${d.viaAi ? ' · AI' : ''}</div>` : html`<div class="faint small">${t('digest_none')}</div>`}
    <div class="row mt"><button class="btn sm" id="digestNow">${t('digest_send')}</button><a class="small" href="#settings">${t('digest_settings')}</a></div>`);
  $('#digestNow').onclick = async () => { $('#digestNow').disabled = true; const x = await api('/api/digest/send', { method: 'POST' }); toast(x.ok ? t('sent') : `✕ ${x.data.error}`); digestCard(); };
}

// ---------- GPU: a window from one sentence ----------
function nlWindow() {
  const el = $('#nlBox'); if (!el) return;
  set(el, html`<form class="row" id="nlForm"><input id="nlIn" class="grow" placeholder="${t('nl_placeholder')}" aria-label="${t('nl_placeholder')}"><button class="btn sm" type="submit">${t('add')}</button></form>`);
  $('#nlForm').onsubmit = async (e) => {
    e.preventDefault(); const text = $('#nlIn').value.trim(); if (!text) return;
    const r = await api('/api/gpu/windows/parse', { method: 'POST', body: { text } });
    if (!r.data?.ok) return toast(`✕ ${t('nl_missing')}: ${(r.data?.missing || []).map((m) => t(`miss_${m}`) === `miss_${m}` ? m : t(`miss_${m}`)).join(', ')}`, 6000);
    draft = draft || JSON.parse(JSON.stringify(S.gpu.windows || [])); draft.push(r.data.window); winEditor(); week();
    toast(`${t('nl_added')}${r.data.viaAi ? ' (AI)' : ''}`); $('#nlIn').value = '';
  };
}

// ---------- projects: AI + repofolio columns ----------
function aiChips(list) {
  if (!list?.length) return html`<span class="faint small">–</span>`;
  return html`<span class="row" style="gap:4px;flex-wrap:wrap">${list.map((p) => html`<span class="chip" title="${(p.models || []).join(', ') || p.kinds.join(', ')}">${p.id === 'local' ? t('local_models') : PROVIDER_LABEL[p.id] || p.id}</span>`)}</span>`;
}
function repoCell(r) {
  if (!r) return html`<span class="faint small">–</span>`;
  const dep = (r.deployments || []);
  return html`<div class="small"><span class="row" style="gap:4px">${pill(r.status === 'active' ? 'good' : r.status === 'archived' ? 'idle' : 'idle', r.status || '–')}<span class="num faint">★ ${r.stars ?? 0}</span>${r.release ? html`<span class="chip">${r.release}</span>` : ''}</span>
    ${dep.length ? html`<div class="mt-xs">${dep.map((x) => pill(x.ok === false ? 'critical' : x.ok ? 'good' : 'idle', `${x.name}${x.ok === false ? ` ${t('down')}` : ''}`))}</div>` : ''}${(r.health || []).length ? html`<div class="faint">${r.health.map((h) => h.message).join(' · ')}</div>` : ''}</div>`;
}

// ================= AI & API view =================
async function loadAi() {
  const [c, k, p] = await Promise.all([api('/api/ai/calls?days=30'), api('/api/ai/keys'), api('/api/ai/projects')]);
  if (c.ok) S.calls = c.data; if (k.ok) S.keys = k.data; if (p.ok) S.aiProjects = p.data;
  aiView();
}
function aiView() {
  if (!$('#aiHero')) return;
  const keys = S.keys || []; const projs = (S.aiProjects || []).filter((p) => p.providers.length);
  const week = (S.calls?.recent || []).filter((c) => Date.now() - new Date(c.at) < 7 * 86400000);
  const failed = week.filter((c) => !c.ok).length;
  const loaded = S.st?.ollama?.models || [];
  set($('#aiHero'), html`<h2>${t('ai')}</h2>
    <div class="stats4"><div><div class="k">${t('keys_ready')}</div><div class="v num">${keys.filter((k) => k.present).length}<span class="faint small"> / ${keys.length}</span></div></div>
      <div><div class="k">${t('projects_with_ai')}</div><div class="v num">${projs.length}</div></div>
      <div><div class="k">${t('calls_7d')}</div><div class="v num">${week.length}${failed ? html`<span class="small"> ${pill('serious', t('failed_n', { n: failed }))}</span>` : ''}</div></div>
      <div><div class="k">${t('local_models_loaded')}</div><div class="v small">${loaded.length ? loaded.map((m) => html`<span class="chip">${m.name}</span>`) : html`<span class="faint">${t('none')}</span>`}</div></div></div>
    <div class="faint small mt">${t('calls_note')}</div>`);
  keysTable(); aiProjects();
  const R = S.calls?.recent || [];
  set($('#recentBox'), R.length ? html`<table><thead><tr><th>${t('time')}</th><th>${t('source')}</th><th>${t('provider')}</th><th>${t('model')}</th><th>${t('project')}</th><th>${t('status')}</th><th class="r">${t('duration')}</th></tr></thead><tbody>${R.slice(0, 40).map((e) => html`<tr><td class="faint small num">${ago(e.at)}</td><td><span class="row"><i class="sw" style="background:${srcColor(e.source)}"></i>${srcName(e.source)}</span></td><td>${provChip(e.provider)}</td><td class="small">${e.model}</td><td class="small">${e.project || '–'}</td><td>${e.ok ? pill('good', t('call_ok')) : pill('critical', e.error || t('failed'))}</td><td class="r num small faint">${e.ms != null ? (e.ms >= 1000 ? `${(e.ms / 1000).toFixed(1)} s` : `${e.ms} ms`) : '–'}</td></tr>`)}</tbody></table>` : html`<div class="faint small">${t('calls_none')}</div>`);
}
const provChip = (id) => html`<span class="chip">${id === 'local' ? t('local_models') : PROVIDER_LABEL[id] || id}</span>`;
function keysTable() {
  const el = $('#keysBox'); if (!el || !S.keys) return;
  set(el, html`<table><thead><tr><th>${t('provider')}</th><th>${t('status')}</th><th>${t('key_source')}</th><th></th></tr></thead><tbody>${S.keys.map((k) => html`<tr>
    <td><div class="name">${k.label}</div><div class="faint small"><code>${k.env}</code></div></td>
    <td>${k.present ? (k.check ? (k.check.ok ? pill('good', `${t('key_ok')}${k.check.detail ? ` · ${k.check.detail}` : ''}`) : pill('critical', k.check.message || t('failed'))) : pill('idle', `${t('key_set')} ${k.hint}`)) : pill('idle', t('key_none'))}</td>
    <td class="small faint">${k.source === 'env' ? t('from_env') : k.source === 'localdeck' ? t('from_localdeck') : '–'}</td>
    <td><span class="row" style="gap:4px;justify-content:flex-end">${k.present ? html`<button class="btn sm" data-ktest="${k.id}">${t('test')}</button>` : ''}${k.source !== 'env' ? html`<button class="btn sm" data-kset="${k.id}">${k.present ? t('replace') : t('set_key')}</button>` : ''}${k.source === 'localdeck' ? html`<button class="btn sm danger" data-kdel="${k.id}">${t('remove')}</button>` : ''}<a class="btn sm" href="${k.console}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">${t('get_key')} ↗</a></span></td></tr>`)}</tbody></table>
    <div class="faint small mt">${t('keys_note')}</div>`);
  el.querySelectorAll('[data-ktest]').forEach((b) => { b.onclick = async () => { b.disabled = true; await api(`/api/ai/keys/${b.dataset.ktest}/test`, { method: 'POST' }); S.keys = (await api('/api/ai/keys')).data; keysTable(); }; });
  el.querySelectorAll('[data-kdel]').forEach((b) => { b.onclick = async () => { const ok = await dialog(html`<h3>${t('confirm_key_remove')}</h3>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }]); if (!ok) return; await api(`/api/ai/keys/${b.dataset.kdel}`, { method: 'DELETE' }); S.keys = (await api('/api/ai/keys')).data; keysTable(); }; });
  el.querySelectorAll('[data-kset]').forEach((b) => { b.onclick = async () => {
    const k = S.keys.find((x) => x.id === b.dataset.kset); const d = $('#dlg');
    set(d, html`<form id="keyForm" class="form"><h3>${k.label}</h3><p class="muted small">${t('key_paste_hint')}</p><input type="password" name="v" autocomplete="off" required aria-label="API key"><div id="keyErr" class="small"></div><div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" id="kCancel">${t('cancel')}</button><button class="btn primary">${t('save')}</button></div></form>`);
    d.showModal(); $('#kCancel').onclick = () => d.close();
    $('#keyForm').onsubmit = async (e) => { e.preventDefault(); const r = await api(`/api/ai/keys/${k.id}`, { method: 'PUT', body: { value: e.target.elements.v.value } }); if (!r.ok) return set($('#keyErr'), pill('critical', r.data.message)); d.close(); await api(`/api/ai/keys/${k.id}/test`, { method: 'POST' }); S.keys = (await api('/api/ai/keys')).data; keysTable(); toast(t('saved')); };
  }; });
}
function aiProjects() {
  const el = $('#aiProjBox'); if (!el || !S.aiProjects) return;
  const rows = S.aiProjects.filter((p) => p.providers.length).sort((a, b) => b.providers.length - a.providers.length);
  const none = S.aiProjects.length - rows.length;
  const called = (id, name) => (S.calls?.projects || []).find((c) => c.project && (c.project === id || c.project === name));
  set(el, rows.length ? html`<table><thead><tr><th>${t('project')}</th><th>${t('ai_used')}</th><th>${t('models_seen')}</th><th>${t('called_recently')}</th></tr></thead><tbody>${rows.map((p) => { const c = called(p.id, p.name); return html`<tr><td>${p.name}</td><td>${aiChips(p.providers)}</td><td class="small faint">${p.providers.flatMap((x) => x.models).slice(0, 5).join(', ')}</td><td class="small">${c ? html`${c.models.slice(0, 3).join(', ')} <span class="faint">· ${ago(c.last)}</span>` : html`<span class="faint">–</span>`}</td></tr>`; })}</tbody></table><div class="faint small mt">${t('no_ai_n', { n: none })}</div>` : html`<div class="faint">${t('scanning')}</div>`);
}

// ================= model library =================
let modelSrc = 'all'; let fitOnly = false;
const MSRC = ['ollama', 'hf', 'file'];
const msrcColor = (k) => `var(--s${MSRC.indexOf(k) + 1})`;
const msrcName = (k) => (k === 'file' ? t('model_files') : k === 'hf' ? 'Hugging Face' : 'Ollama');
async function loadModels() { const r = await api('/api/models'); if (r.ok) S.models = r.data; modelsView(); }
function modelsView() {
  const m = S.models; if (!$('#modelHero')) return;
  if (!m) return set($('#modelHero'), html`<div class="faint">${t('scanning')}</div>`);
  const lastUse = (x) => Date.parse(x.lastCalledAt || x.modifiedAt || 0) || 0;
  const loaded = m.items.filter((x) => x.loaded);
  const stale = m.items.filter((x) => !x.loaded && Date.now() - lastUse(x) > 90 * 86400000);
  const staleBytes = stale.reduce((a, x) => a + x.bytes, 0);
  const srcs = MSRC.filter((k) => m.bySource?.[k]);
  set($('#modelHero'), html`<h2>${t('models')}<span class="spacer"></span><span class="faint small">${t('scanned')} ${ago(m.at)}</span></h2>
    <div class="stats4"><div><div class="k">${t('model_disk')}</div><div class="v num">${bytes(m.totalBytes)}</div></div>
      <div><div class="k">${t('model_count')}</div><div class="v num">${m.items.length}</div></div>
      <div><div class="k">${t('model_loaded')}</div><div class="v small">${loaded.length ? loaded.map((x) => html`<span class="chip">${x.name} · ${gb(x.vramMB)}</span>`) : html`<span class="faint">${t('none')}</span>`}</div></div>
      <div><div class="k">${t('model_stale')}</div><div class="v num">${bytes(staleBytes)}<small>${t('model_stale_n', { n: stale.length })}</small></div></div></div>
    <div class="segbar mt" role="img" aria-label="${t('model_disk')}">${srcs.map((k) => html`<i style="flex:${m.bySource[k].bytes};background:${msrcColor(k)}" title="${msrcName(k)}: ${bytes(m.bySource[k].bytes)}"></i>`)}</div>
    <div class="legend">${srcs.map((k) => html`<span><i class="sw" style="background:${msrcColor(k)}"></i>${msrcName(k)} <b class="num">${bytes(m.bySource[k].bytes)}</b> <span class="faint">· ${m.bySource[k].count}</span></span>`)}</div>
    ${m.sources?.ollama && !m.sources.ollama.ok ? html`<div class="faint small mt">Ollama: ${m.sources.ollama.error || '–'}</div>` : ''}`);
  set($('#modelFilter'), ['all', ...srcs].map((k) => html`<button class="${k === modelSrc ? 'on' : ''}" data-msrc="${k}">${k === 'all' ? t('all') : msrcName(k)}</button>`));
  $('#modelFilter').querySelectorAll('[data-msrc]').forEach((b) => { b.onclick = () => { modelSrc = b.dataset.msrc; modelsView(); }; });
  const okNow = (x) => ['loaded', 'now', 'after'].includes(x.fit?.verdict);
  const rows = m.items.filter((x) => (modelSrc === 'all' || x.source === modelSrc) && (!fitOnly || okNow(x)));
  const fo = $('#fitOnly'); if (fo) { fo.checked = fitOnly; fo.onchange = () => { fitOnly = fo.checked; modelsView(); }; }
  const max = Math.max(1, ...rows.map((x) => x.bytes));
  set($('#modelTable'), rows.length ? html`<table><thead><tr><th>${t('model')}</th><th>${t('source')}</th><th style="min-width:160px">${t('size')}</th><th class="r"></th><th>${t('fits')}</th><th>${t('last_used')}</th><th></th></tr></thead><tbody>${rows.map((x) => html`<tr>
      <td><div class="name ellipsis" style="max-width:320px" title="${x.name}">${x.name}</div><div class="faint small">${[x.params, x.quant, x.root, x.folder].filter(Boolean).join(' · ')}</div></td>
      <td><span class="row"><i class="sw" style="background:${msrcColor(x.source)}"></i>${msrcName(x.source)}</span></td>
      <td><div class="segbar thin" style="width:${Math.max(3, x.bytes / max * 100)}%"><i style="flex:1;background:${msrcColor(x.source)}"></i></div></td>
      <td class="r num">${bytes(x.bytes)}</td>
      <td>${fitCell(x)}</td>
      <td class="small">${x.lastCalledAt ? html`${t('called')} ${ago(x.lastCalledAt)}` : html`<span class="faint">${t('added')} ${ago(x.modifiedAt)}</span>`}${!x.loaded && Date.now() - lastUse(x) > 90 * 86400000 ? html`<div>${pill('idle', t('model_unused'))}</div>` : ''}</td>
      <td class="r"><button class="btn sm danger" data-mdel="${x.id}" ${x.loaded ? raw('disabled') : ''} title="${x.loaded ? t('unload_first') : t('remove')}">${t('remove')}</button></td></tr>`)}</tbody></table>
    <div class="faint small mt">${t('fit_note')} ${t('models_note')}</div>` : html`<div class="faint">${t('nothing')}</div>`);
  $('#modelTable').querySelectorAll('[data-mdel]').forEach((b) => { b.onclick = async () => {
    const x = m.items.find((i) => i.id === b.dataset.mdel); if (!x) return;
    const ok = await dialog(html`<h3>${t('confirm_model_delete', { x: x.name })}</h3><p class="muted small">${t('model_delete_hint', { size: bytes(x.bytes), src: msrcName(x.source) })}</p>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }]);
    if (!ok) return;
    const r = await api('/api/models/delete', { method: 'POST', body: { id: x.id } });
    toast(r.ok ? `✓ ${r.data.message}` : `✕ ${r.data.message || r.data.error}`, 5000);
    if (r.ok) loadModels();
  }; });
}

// ================= settings view =================
async function loadSettings() {
  const [r, src, rf, m] = await Promise.all([api('/api/settings'), api('/api/projects/sources'), api('/api/refresh'), S.models ? null : api('/api/models')]);
  if (r.ok) S.settings = r.data; if (src.ok) S.sources = src.data; if (rf.ok) S.refresh = rf.data; if (m?.ok) S.models = m.data;
  settingsView(); sourcesView(); refreshView(); modelDirsView(); loadBackups(); loadPlugins();
}

// ---------- settings: project sources ----------
const projMeta = (p) => {
  const src = p.source?.startsWith('editor:') ? p.source.slice(7) : t(`src_${p.source || 'folder'}`);
  return html`<div class="row mt-xs" style="gap:4px;flex-wrap:wrap">${(p.stack || []).map((x) => html`<span class="chip">${x}</span>`)}${p.monorepo ? html`<span class="chip">${t('monorepo')}</span>` : ''}<span class="faint small">· ${src}</span></div>`;
};
async function saveSources(patch) {
  const cur = S.sources;
  const body = { roots: cur.roots.map((r) => ({ path: r.path, depth: r.depth, enabled: r.enabled })), sources: cur.sources, manual: cur.manual, hidden: cur.hidden, ...patch };
  const r = await api('/api/projects/sources', { method: 'POST', body });
  if (!r.ok) return toast(`✕ ${r.data.error}`, 6000);
  S.sources = r.data; sourcesView(); toast(t('saved'));
  const pr = await api('/api/projects'); if (pr.ok) S.projects = pr.data;
}
function sourcesView() {
  const el = $('#setSources'); const s = S.sources; if (!el || !s) return;
  const why = (w) => t(`why_${w}`);
  const depthSel = (i, v) => html`<select data-rdepth="${i}" aria-label="${t('depth')}">${[1, 2, 3, 4, 5, 6].map((d) => html`<option value="${d}" ${d === v ? raw('selected') : ''}>${d}</option>`)}</select>`;
  const tools = Object.entries(s.tools || {});
  set(el, html`<div class="form">
    <h4>${t('scan_folders')}</h4>
    ${s.roots.length ? html`<table><thead><tr><th>${t('path')}</th><th>${t('depth')}</th><th class="r"></th><th>${t('enabled')}</th><th></th></tr></thead><tbody>${s.roots.map((r, i) => html`<tr>
      <td class="small">${r.path}${r.exists ? '' : html` ${pill('serious', t('missing'))}`}</td><td>${depthSel(i, r.depth)}</td>
      <td class="r small faint">${t('found_n', { n: r.count })}</td>
      <td><span class="switch"><input type="checkbox" data-ren="${i}" ${r.enabled !== false ? raw('checked') : ''} aria-label="${t('enabled')}"><i></i></span></td>
      <td class="r"><button class="btn sm" data-rdel="${i}">✕</button></td></tr>`)}</tbody></table>`
      : html`<div class="faint small">${s.auto.length ? html`${t('auto_scanning')} <b>${s.auto.join('、')}</b>` : t('nothing')}</div>`}
    <div class="row mt"><input id="rootIn" class="grow" placeholder="${t('add_folder_ph')}" aria-label="${t('add_folder_ph')}"><button class="btn sm" id="rootAdd">＋ ${t('add')}</button></div>
    <h4>${t('suggested_folders')}</h4>
    ${s.suggested.length ? html`<div class="list">${s.suggested.map((x, i) => html`<div class="it"><div class="grow small"><b>${x.path}</b> <span class="faint">· ${t('n_projects', { n: x.count })} · ${why(x.why)}</span></div><button class="btn sm" data-sugg="${i}">＋ ${t('add')}</button></div>`)}</div>` : html`<div class="faint small">${t('no_suggestions')}</div>`}
    <h4>${t('other_sources')}</h4>
    <div class="list">
      <div class="it"><span class="switch"><input type="checkbox" data-src="editors" ${s.sources.editors ? raw('checked') : ''}><i></i></span><div class="grow small">${t('src_editors')} <span class="faint">· ${t('found_n', { n: s.found.editor })}</span><div class="row mt-xs" style="gap:4px;flex-wrap:wrap">${tools.map(([k, n]) => html`<span class="chip">${k} ${n}</span>`)}</div></div></div>
      <div class="it"><span class="switch"><input type="checkbox" data-src="services" ${s.sources.services ? raw('checked') : ''}><i></i></span><div class="grow small">${t('src_services')} <span class="faint">· ${t('found_n', { n: s.found.service })}</span></div></div>
      <div class="it"><span class="switch"><input type="checkbox" data-src="autoRoots" ${s.sources.autoRoots ? raw('checked') : ''}><i></i></span><div class="grow small">${t('src_autoRoots')}</div></div>
    </div>
    <h4>${t('manual_projects')}</h4>
    ${s.manual.length ? html`<div class="list">${s.manual.map((x, i) => html`<div class="it"><div class="grow small">${x}</div><button class="btn sm" data-mdel2="${i}">✕</button></div>`)}</div>` : ''}
    <div class="row mt"><input id="projIn" class="grow" placeholder="${t('add_project_ph')}" aria-label="${t('add_project_ph')}"><button class="btn sm" id="projAdd">＋ ${t('add')}</button></div>
    <h4>${t('hidden_projects')}</h4>
    ${s.hidden.length ? html`<div class="list">${s.hidden.map((x, i) => html`<div class="it"><div class="grow small">${x}</div><button class="btn sm" data-unhide="${i}">${t('restore')}</button></div>`)}</div>` : html`<div class="faint small">${t('none')}</div>`}
    <div class="faint small mt">${t('sources_note')}</div></div>`);
  const roots = () => s.roots.map((r) => ({ path: r.path, depth: r.depth, enabled: r.enabled }));
  el.querySelectorAll('[data-rdepth]').forEach((x) => { x.onchange = () => { const rs = roots(); rs[+x.dataset.rdepth].depth = Number(x.value); saveSources({ roots: rs }); }; });
  el.querySelectorAll('[data-ren]').forEach((x) => { x.onchange = () => { const rs = roots(); rs[+x.dataset.ren].enabled = x.checked; saveSources({ roots: rs }); }; });
  el.querySelectorAll('[data-rdel]').forEach((x) => { x.onclick = () => { const rs = roots(); rs.splice(+x.dataset.rdel, 1); saveSources({ roots: rs }); }; });
  el.querySelectorAll('[data-sugg]').forEach((x) => { x.onclick = () => saveSources({ roots: [...roots(), { path: s.suggested[+x.dataset.sugg].path, depth: s.depth }] }); });
  el.querySelectorAll('[data-src]').forEach((x) => { x.onchange = () => saveSources({ sources: { ...s.sources, [x.dataset.src]: x.checked } }); });
  el.querySelectorAll('[data-mdel2]').forEach((x) => { x.onclick = () => saveSources({ manual: s.manual.filter((_, i) => i !== +x.dataset.mdel2) }); });
  el.querySelectorAll('[data-unhide]').forEach((x) => { x.onclick = () => saveSources({ hidden: s.hidden.filter((_, i) => i !== +x.dataset.unhide) }); });
  $('#rootAdd').onclick = () => { const v = $('#rootIn').value.trim(); if (v) saveSources({ roots: [...roots(), { path: v, depth: s.depth }] }); };
  $('#projAdd').onclick = () => { const v = $('#projIn').value.trim(); if (v) saveSources({ manual: [...s.manual, v] }); };
}

// ---------- settings: refresh rates ----------
const RF_KEYS = ['tickSec', 'gpuSampleMs', 'tailscaleSec', 'peersSec', 'projectsMin', 'repofolioMin', 'inferMin', 'aiScanHours', 'modelsHours', 'sizesHours', 'healthMin', 'updatesHours', 'diskHours'];
const RF_JOB = { projectsMin: 'projects', repofolioMin: 'repofolio', inferMin: 'infer', aiScanHours: 'aiScan', modelsHours: 'models', sizesHours: 'sizes', peersSec: 'peers', healthMin: 'health' };
const RF_LAST = { tickSec: 'tick', tailscaleSec: 'tailscale', updatesHours: 'updates', diskHours: 'disk', ...RF_JOB };
const RF_DEF = { tickSec: 8, gpuSampleMs: 1000, tailscaleSec: 64, peersSec: 15, projectsMin: 5, repofolioMin: 10, inferMin: 60, aiScanHours: 12, modelsHours: 12, sizesHours: 24 };
const unitOf = (k) => t(k.endsWith('Ms') ? 'unit_ms' : k.endsWith('Sec') ? 'unit_sec' : k.endsWith('Min') ? 'unit_min' : 'unit_hours');
function refreshView() {
  const el = $('#setRefresh'); const r = S.refresh; if (!el || !r) return;
  const gpus = S.st?.gpus || [];
  set(el, html`<form id="fRf" class="form"><table><tbody>${RF_KEYS.map((k) => { const last = r.lastRun?.[RF_LAST[k]]; return html`<tr>
      <td class="small">${t(`rf_${k}`)}${k === 'tickSec' && r.tickMs >= 100 ? html`<div class="faint">${t('tick_took', { s: (r.tickMs / 1000).toFixed(1) })}</div>` : ''}${k === 'gpuSampleMs' && r.gpuSampler === 'off' ? html`<div class="faint">${t('sampler_off')}</div>` : ''}</td>
      <td style="white-space:nowrap"><input type="number" min="0" step="any" name="${k}" value="${r.configured?.[k] ?? ''}" placeholder="${r.values[k]}" style="width:80px" aria-label="${t(`rf_${k}`)}"> <span class="faint small">${unitOf(k)}</span></td>
      <td class="faint small">${RF_LAST[k] && k !== 'gpuSampleMs' ? (last ? `${t('last_run')} ${ago(last)}` : t('not_yet')) : ''}</td>
      <td class="r">${RF_JOB[k] ? html`<button type="button" class="btn sm" style="white-space:nowrap" data-run="${RF_JOB[k]}">${t('run_now')}</button>` : ''}</td></tr>`; })}</tbody></table>
    ${gpus.length > 1 ? html`<label class="fld mt"><span>${t('gpu_device')}</span><select name="dev">${gpus.map((g) => html`<option value="${g.index}" ${g.index === S.st?.gpu?.index ? raw('selected') : ''}>${g.index}: ${g.name}</option>`)}</select></label>` : ''}
    <div class="row mt"><span class="grow faint small">${t('refresh_note')}</span><button class="btn primary sm">${t('save')}</button></div></form>`);
  el.querySelectorAll('[data-run]').forEach((b) => { b.onclick = async () => { b.disabled = true; const x = await api('/api/refresh/run', { method: 'POST', body: { job: b.dataset.run } }); if (x.ok) { S.refresh = x.data; refreshView(); toast(t('done')); } else { b.disabled = false; toast(`✕ ${x.data.error}`); } }; });
  $('#fRf').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target.elements; const values = {};
    for (const k of RF_KEYS) values[k] = f[k].value;
    const x = await api('/api/refresh', { method: 'POST', body: { values, ...(f.dev ? { gpuDevice: Number(f.dev.value) } : {}) } });
    if (x.ok) { S.refresh = x.data; refreshView(); toast(t('saved')); } else toast(`✕ ${x.data.error}`, 5000);
  };
}

// ---------- settings: model folders ----------
function modelDirsView() {
  const el = $('#setModelDirs'); if (!el) return;
  const roots = S.models?.sources?.roots || [];
  const mine = (S.settings?.models?.dirs || roots.filter((r) => r.auto === false).map((r) => r.dir)).map((d) => (typeof d === 'string' ? d : d.dir));
  const auto = roots.filter((r) => r.auto !== false);
  const projDirs = S.settings?.models?.projectDirs !== false;
  set(el, html`<div class="form">
    <h4>${t('model_dirs_mine')}</h4>
    ${mine.length ? html`<div class="list">${mine.map((d, i) => html`<div class="it"><div class="grow small">${d}</div><button class="btn sm" data-ddel="${i}">✕</button></div>`)}</div>` : html`<div class="faint small">${t('none')}</div>`}
    <div class="row mt"><input id="dirIn" class="grow" placeholder="${t('add_folder_ph')}" aria-label="${t('add_folder_ph')}"><button class="btn sm" id="dirAdd">＋ ${t('add')}</button></div>
    <h4>${t('model_dirs_auto')}</h4>
    ${auto.length ? html`<div class="list">${auto.map((r) => html`<div class="it small"><span class="chip">${r.label}</span><div class="grow ellipsis faint" title="${r.dir}">${r.dir}</div></div>`)}</div>` : html`<div class="faint small">${t('none')}</div>`}
    <div class="it mt"><span class="switch"><input type="checkbox" id="projDirs" ${projDirs ? raw('checked') : ''}><i></i></span><div class="grow small">${t('model_project_dirs')}</div></div>
    <div class="faint small mt">${t('model_dirs_note')}</div></div>`);
  const save = async (dirs, extra = {}) => {
    const x = await api('/api/models/dirs', { method: 'POST', body: { dirs, ...extra } });
    if (!x.ok) return toast(`✕ ${x.data.error}`, 6000);
    toast(t('saved')); const [s2, m] = await Promise.all([api('/api/settings'), api('/api/models')]); if (s2.ok) S.settings = s2.data; if (m.ok) S.models = m.data; modelDirsView();
  };
  el.querySelectorAll('[data-ddel]').forEach((b) => { b.onclick = () => save(mine.filter((_, i) => i !== +b.dataset.ddel)); });
  $('#dirAdd').onclick = () => { const v = $('#dirIn').value.trim(); if (v) save([...mine, v]); };
  $('#projDirs').onchange = (e) => save(mine, { projectDirs: e.target.checked });
}
const CH_FIELDS = { ntfy: ['url', 'topic', 'token'], telegram: ['botToken', 'chatId'], discord: ['url'], webhook: ['url'] };
function settingsView() {
  const s = S.settings; if (!s || !$('#setAi')) return;
  const opt = (v, cur, label) => html`<option value="${v}" ${v === cur ? raw('selected') : ''}>${label || v}</option>`;
  set($('#setAi'), html`<form id="fAi" class="form"><div class="grid2">
    <label class="fld"><span>${t('ai_provider')}</span><select name="provider">${['auto', 'anthropic', 'openai', 'ollama', 'off'].map((v) => opt(v, s.ai.provider, t(`prov_${v}`)))}</select></label>
    <label class="fld"><span>Claude ${t('model')}</span><select name="amodel">${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'].map((v) => opt(v, s.ai.anthropic.model))}</select></label>
    <label class="fld"><span>Claude effort</span><select name="effort">${['low', 'medium', 'high', 'xhigh', 'max'].map((v) => opt(v, s.ai.anthropic.effort))}</select></label>
    <label class="fld"><span>Ollama ${t('model')}</span><input name="omodel" value="${s.ai.ollama.model || ''}"></label>
    <label class="fld"><span>OpenAI-compatible ${t('model')}</span><input name="xmodel" value="${s.ai.openai.model || ''}" placeholder="gpt-5-mini"></label>
    <label class="fld"><span>OpenAI-compatible base URL</span><input name="xbase" value="${s.ai.openai.baseUrl || ''}"></label></div>
    <div class="row mt"><span class="faint small grow">${t('ai_keys_where')}</span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fAi').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await saveSettings({ ai: { provider: f.provider, anthropic: { model: f.amodel, effort: f.effort }, ollama: { model: f.omodel, vramMB: s.ai.ollama.vramMB }, openai: { model: f.xmodel, baseUrl: f.xbase } } }); };

  const chs = s.notify.channels;
  set($('#setNotify'), html`<div class="form"><label class="fld"><span>${t('min_level')}</span><select id="nLevel">${['info', 'warn', 'error'].map((v) => opt(v, s.notify.minLevel, t(`lvl_${v}`)))}</select></label>
    <div id="chList">${chs.map((c, i) => html`<div class="chrow"><span class="switch"><input type="checkbox" data-ch="${i}" data-f="enabled" ${c.enabled !== false ? raw('checked') : ''}><i></i></span><b>${c.type}</b>${(CH_FIELDS[c.type] || s.notify.fields?.[c.type] || ['url']).map((f) => html`<input data-ch="${i}" data-f="${f}" value="${c[f] || ''}" placeholder="${f}" aria-label="${f}">`)}<button class="btn sm" data-chdel="${i}">✕</button></div>`)}</div>
    <div class="row mt"><select id="chType">${s.notify.types.map((x) => opt(x, ''))}</select><button class="btn sm" id="chAdd">＋ ${t('add')}</button><span class="grow"></span><button class="btn sm" id="nTest">${t('send_test')}</button><button class="btn primary sm" id="nSave">${t('save')}</button></div>
    <div class="faint small">${t('notify_note')}</div></div>`);
  $('#setNotify').querySelectorAll('[data-ch]').forEach((inp) => { inp.onchange = () => { const c = chs[+inp.dataset.ch]; c[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value; }; });
  $('#setNotify').querySelectorAll('[data-chdel]').forEach((b) => { b.onclick = () => { chs.splice(+b.dataset.chdel, 1); settingsView(); }; });
  $('#chAdd').onclick = () => { chs.push({ type: $('#chType').value, enabled: true }); settingsView(); };
  $('#nSave').onclick = () => saveSettings({ notify: { minLevel: $('#nLevel').value, channels: chs } });
  $('#nTest').onclick = async () => { const r = await api('/api/notify/test', { method: 'POST' }); toast(r.ok ? t('sent') : '✕'); };

  set($('#setDigest'), html`<form id="fDg" class="form"><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="en" ${s.digest.enabled ? raw('checked') : ''}><i></i></span></label>
    <label class="fld"><span>${t('send_at')}</span><input type="time" name="at" value="${s.digest.at}"></label>
    <label class="fld"><span>${t('digest_ai')}</span><span class="switch"><input type="checkbox" name="ai" ${s.digest.useAi ? raw('checked') : ''}><i></i></span></label></div>
    <div class="row mt"><span class="grow faint small">${t('digest_note')}</span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fDg').onsubmit = (e) => { e.preventDefault(); const el = e.target.elements; saveSettings({ digest: { enabled: el.en.checked, at: el.at.value, useAi: el.ai.checked } }); };


  const peers = s.peers;
  set($('#setPeers'), html`<div class="form"><div id="peerList">${peers.map((p, i) => html`<div class="chrow"><input data-p="${i}" data-f="name" value="${p.name}" placeholder="${t('name')}" aria-label="${t('name')}" size="8"><input data-p="${i}" data-f="url" value="${p.url}" placeholder="https://other-pc.tailnet.ts.net:8800" aria-label="URL"><input data-p="${i}" data-f="token" value="${p.token}" placeholder="token" aria-label="token" type="password"><button class="btn sm" data-pdel="${i}">✕</button></div>`)}</div>
    <div class="row mt"><button class="btn sm" id="pAdd">＋ ${t('add')}</button><span class="grow"></span><button class="btn primary sm" id="pSave">${t('save')}</button></div><div class="faint small">${t('peers_note')}</div></div>`);
  $('#setPeers').querySelectorAll('[data-p]').forEach((inp) => { inp.onchange = () => { peers[+inp.dataset.p][inp.dataset.f] = inp.value; }; });
  $('#setPeers').querySelectorAll('[data-pdel]').forEach((b) => { b.onclick = () => { peers.splice(+b.dataset.pdel, 1); settingsView(); }; });
  $('#pAdd').onclick = () => { peers.push({ name: '', url: '', token: '' }); settingsView(); };
  $('#pSave').onclick = () => saveSettings({ peers });

  const px = s.proxy.ollama; const ls = s.proxy.llamaswap || {};
  set($('#setProxy'), html`<form id="fPx" class="form">
    <h4>Ollama</h4><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="en" ${px.enabled ? raw('checked') : ''}><i></i></span></label><label class="fld"><span>${t('port')}</span><input type="number" name="port" value="${px.port}"></label></div>
    <div class="faint small mt">${t('proxy_note', { port: px.port, up: px.upstream })}</div><pre class="code">OLLAMA_HOST=http://127.0.0.1:${px.port}</pre>
    <h4>llama-swap</h4><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="lsEn" ${ls.enabled ? raw('checked') : ''}><i></i></span></label><label class="fld"><span>${t('port')}</span><input type="number" name="lsPort" value="${ls.port}"></label>
      <label class="fld"><span>${t('upstream')}</span><input name="lsUp" value="${ls.upstream || ''}"></label><label class="fld"><span>${t('default_mb')}</span><input type="number" name="lsMb" value="${ls.defaultMB || 6000}"></label></div>
    <div class="faint small mt">${t('llamaswap_note', { port: ls.port, up: ls.upstream })}</div><pre class="code">OPENAI_BASE_URL=http://127.0.0.1:${ls.port}/v1</pre>
    <div class="row"><span class="grow"></span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fPx').onsubmit = (e) => { e.preventDefault(); const el = e.target.elements; saveSettings({ proxy: { ollama: { enabled: el.en.checked, port: Number(el.port.value) }, llamaswap: { enabled: el.lsEn.checked, port: Number(el.lsPort.value), upstream: el.lsUp.value.trim(), defaultMB: Number(el.lsMb.value) } } }); };

  const cur = document.documentElement.dataset.theme;
  set($('#setLook'), html`<div class="form"><div class="theme-pick">${Object.keys(THEMES).map((th) => html`<button type="button" class="theme-sw ${th === cur ? 'on' : ''}" data-theme-pick="${th}"><i class="prev ${th}"></i><span>${t(`theme_${th}`)}</span></button>`)}</div>
    <div class="faint small">${t('theme_note')}</div><div class="row mt"><a class="btn sm" href="#setup" style="text-decoration:none;color:inherit">${t('setup_again')}</a></div></div>`);
  $('#setLook').querySelectorAll('[data-theme-pick]').forEach((b) => { b.onclick = async () => { const th = applyTheme(b.dataset.themePick); localStorage.setItem('ld-theme', th); await api('/api/settings', { method: 'POST', body: { ui: { theme: th } } }); settingsView(); }; });

  const base = `${location.origin}`; const key = s.read?.token || '';
  const wurl = `${base}/widget?key=${key}`; const jurl = `${base}/api/widget?key=${key}`;
  set($('#setConnect'), html`<div class="form small">
    <div class="muted">${t('connect_note')}</div>
    <label class="fld"><span>${t('read_token')}</span><span class="row"><input id="rtok" type="password" value="${key}" readonly class="grow" aria-label="${t('read_token')}"><button type="button" class="btn sm" id="rtokShow">${t('show')}</button></span></label>
    <div><b>${t('phone_widget')}</b> · <a href="${wurl}" target="_blank" rel="noopener">/widget ↗</a></div>
    <details><summary>Homepage (customapi)</summary><pre class="code">- LocalDeck:
    href: ${base}
    widget:
      type: customapi
      url: ${base}/api/widget?key=&lt;read token&gt;
      mappings:
        - { field: vram, label: VRAM }
        - { field: services, label: ${t('services')} }
        - { field: alerts, label: ${t('alerts')} }</pre></details>
    <details><summary>Homarr / iframe</summary><pre class="code">${base}/widget?key=&lt;read token&gt;&amp;bg=1</pre></details>
    <details><summary>Prometheus / Grafana</summary><pre class="code">- job_name: localdeck
  metrics_path: /metrics
  authorization: { credentials: &lt;read token&gt; }
  static_configs: [{ targets: ['${location.host}'] }]</pre></details>
    <details><summary>Uptime Kuma</summary><pre class="code">${t('kuma_note')}
${base}/api/widget?key=&lt;read token&gt;
json query: status   ==   ok</pre></details>
    <details><summary>${t('tray')}</summary><pre class="code">node bin/localdeck.js tray</pre><div class="faint">${t('tray_note')}</div></details></div>`);
  $('#rtokShow').onclick = () => { const i = $('#rtok'); i.type = i.type === 'password' ? 'text' : 'password'; };

  set($('#setExport'), html`<div class="small muted">${t('export_note')}</div><div class="row mt"><a class="btn sm" href="/api/export/localdeck.json" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">localdeck.json ↗</a><code class="small faint">localdeck export --out localdeck.json</code></div>`);
}
async function saveSettings(patch) {
  const r = await api('/api/settings', { method: 'POST', body: patch });
  toast(r.ok ? (r.data.restartNeeded ? t('saved_restart') : t('saved')) : `✕ ${r.data.error}`, 5000);
  if (r.ok) loadSettings();
}

window.addEventListener('resize', () => { if (S.view === 'overview' || S.view === 'gpu') history(); if (S.view === 'gpu') reportView(); });
boot();
