import { t, setLang, getLang } from './i18n.js';
import { loadReport, reportView, loadOom, oomView, loadModes, modeCard, modeBar, editModes, loadBackups, loadPlugins, setupStart, setupTick } from './features.js';
import { loginForm, pairFromLink, pairCard } from './signin.js';
import { tipsBox } from './tips.js';
import { aboutSvc, leadBox, linesAhead, nowBox, pulse, svcTiles, svcCards, svcLine, fold } from './pages.js';
import { nextBox, projects, projectsBind, projectsPick, projectsSkeleton } from './projects.js';
import { board as allCards, boardBind, boardSkeleton } from './board.js';
import { folio, folioBind, folioPick, folioSkeleton, works } from './folio.js';
import { AI_NAME, loadAgents, agentsBind, agentsPush, agentsSkeleton, aiBar, aiTabs, handOver, jobSkeleton, toolsBind, toolsSkeleton } from './agents.js';
import { modelsView, modelsBind, modelsPick, modelsSkeleton, aiView, aiKeys, aiKeysSkeleton, aiSkeleton, maint } from './library.js';
import { icon } from './icons.js';
import { AT, ROOT, partAt } from './base.js';
import { LOOK, PRESETS, START, applyLook, kept, store, stored } from './look.js';
import { click as lookClick, openLook, presetRow, startLook, styleRow } from './look-panel.js';
import { copy } from './agent-tools.js';
import { orderBind, orderBusy, orderView, placeIn, placeOfNum, usingIds, whenView } from './order.js';
import { askPush, askTick, closeAsk, openAsk, toggleAsk } from './ask.js';
import { rig, sceneDrawn, sceneLook, scenePlace, sceneUpdate } from './scene.js';
import { board } from './pictures.js';
import { cameBack, hostBind, hostBox, machines, machinesView } from './machines.js';
import { allAhead, allBind, allPick, allSkeleton, allStay, allView } from './all.js';
import { openFind } from './find.js';
import { foldOpen } from './fold.js';
import { dropBind, sharePush } from './share.js';
import { batchPush } from './batch.js';
import { guideHi, howRow } from './guide.js';
import { openCold, openData, openLeave, openLost, openStep, opening } from './opening.js';
import { computerAhead, computerSkeleton, computerBind, computerUpdate } from './computer.js';
import { ahead } from './ahead.js';
import { selfNews, selfSettings } from './selfup.js';
import { ghBind, ghLoad, ghSkeleton, ghView, hereName, repos } from './github.js';
// features.js imports these back; both sides only use them once everything is loaded.
export { $, S, html, raw, set, gb, one, big, ago, pill, toast, api, dialog, svcName, seriesColor, areaChart, curGpu, gpuList, reloadCfg, loadSettings, resetUnloadPresets, svcState, uptimeLine, act, showLogExplain, editService, bytes, PROVIDER_LABEL, bindKeys, keyButtons, keyState, loadModels, schedule };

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

// 12 GB, not 12.0 GB; and in large print the decimals are smaller, so 12.4 never looks like 124
const one = (n) => n.toFixed(1).replace(/\.0$/, '');
const big = (n) => { const [a, b] = n.toFixed(1).split('.'); return html`${a}<span class="dec">.${b}</span>`; };
const gb = (mb) => (mb == null ? '–' : mb >= 1024 ? `${one(mb / 1024)} GB` : `${Math.round(mb)} MB`);
const bytes = (b) => (b == null ? '–' : b >= 1e9 ? `${one(b / 1e9)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`);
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

// also: a button in the notice, to take back what was just done
function toast(msg, ms = 3500, also = null) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  if (also) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm'; b.textContent = also.label; b.onclick = () => { el.classList.remove('show'); also.run(); }; el.append(b); }
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(ROOT + path, { method, credentials: 'same-origin', headers: { 'x-localdeck': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && path !== '/api/login' && path !== '/api/pair/claim') { showLogin(); throw new Error('login required'); }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

// ---------- theme ----------
// every size in the stylesheet is relative to this one
// a theme picked before looks existed
if (localStorage.getItem('ld-theme') === 'graphite' && !stored()) store({ ...LOOK, ...PRESETS.graphite }); localStorage.removeItem('ld-theme');
if (stored() || !kept()) applyLook(stored() || START); // before the first paint, the sign-in page included; early.js has put on what was kept from last time
const SIZES = { normal: 14.5, large: 16, larger: 18 };
const textSize = () => (SIZES[localStorage.getItem('ld-size')] ? localStorage.getItem('ld-size') : 'normal');
function applySize() { document.documentElement.style.fontSize = `${SIZES[textSize()]}px`; }
applySize(); document.documentElement.addEventListener('ld-look', () => sceneLook());

// ---------- app state ----------
const S = { cfg: null, st: null, projects: [], gpu: null, maint: null, audit: [], chat: [], ai: null, view: 'overview', live: false, es: null, calls: null, keys: null, aiProjects: null, settings: null, repo: null, demo: false };
const VIEWS = ['all', 'overview', 'computer', 'services', 'gpu', 'ai', 'projects', 'board', 'github', 'folio', 'models', 'settings', 'setup'];
// The menu: six places, and a seventh once computers are linked. Pages that belong together share one, with tabs of their own.
const NAV = [['home', 'home'], ['computer', 'screen'], ['services', 'server'], ['gpu', 'chip'], ['ai', 'chat'], ['projects', 'folder'], ['all', 'link']]; const PLACE = { overview: 'home', board: 'projects', models: 'projects', github: 'projects', folio: 'projects' }; const placeOf = (v) => PLACE[v] || v;
const navName = (k) => t({ home: 'nav_home', gpu: 'nav_gpu', all: 'nav_all' }[k] || k); const together = () => Boolean(S.cfg.linked || AT);
const tabsOf = (label, list) => html`<nav class="subtabs glass" aria-label="${label}">${list.map(([href, text, on]) => html`<a href="${href}" class="${on ? 'on' : ''}" ${on ? raw('aria-current="page"') : ''}>${text}</a>`)}</nav>`;
let tabsAs = ''; const tabSig = () => [S.view, S.projects.length, repos()?.length, works().length, S.repo?.site].join(); const place = (ic, name, n) => html`${icon(ic)}${name}${n ? html` <span class="n">${n}</span>` : ''}`; // the three places a project can be in
const projectTabs = (cur) => { tabsAs = tabSig(); return tabsOf(t('projects'), [['#projects', place('screen', hereName(), S.projects.length), ['projects', 'board'].includes(cur)], ['#github', place('branch', 'GitHub', repos()?.length), cur === 'github'], ...(S.repo?.site || cur === 'folio' ? [['#folio', place('globe', t('pf_t'), works().length), cur === 'folio']] : []), ['#models', t('models'), cur === 'models']]); };
// whether there is a portfolio is known a moment after the page: its tab is put in without drawing the page again
function tabsLate() { const el = S.view === 'projects' || PLACE[S.view] === 'projects' ? $('#view > .subtabs') : null; if (!el || tabsAs === tabSig()) return; const box = document.createElement('div'); box.innerHTML = projectTabs(S.view).s; el.replaceWith(box.firstElementChild); }

function seriesColor(id) {
  const gpuIds = (S.cfg?.services || []).filter((s) => s.gpu).map((s) => s.id);
  const i = gpuIds.indexOf(id);
  return i >= 0 && i < 7 ? `var(--s${i + 1})` : 'var(--s-other)';
}
const svcName = (id) => (id === '_other' ? t('other') : S.cfg?.services.find((s) => s.id === id)?.name || id);

// ---------- boot ----------
async function boot() {
  setLang('auto'); openStep(0, t('op_0'));
  const link = pairFromLink();
  // no answer at all: it may be starting again, so ask until there is one
  const cfg = async () => { for (;;) { try { return await fetch(`${ROOT}/api/config`, { credentials: 'same-origin' }); } catch { openLost(); await new Promise((r) => setTimeout(r, 2000)); } } }; let r = await cfg(); if (AT && r.status >= 500) { location.href = '/'; return; }
  if (r.status === 401 && link) { const p = await api('/api/pair/claim', { method: 'POST', body: { key: link } }); if (!p.ok) return showLogin(p.data.code); r = await cfg(); }
  if (r.status === 401) return showLogin();
  S.cfg = await r.json();
  S.demo = Boolean(S.cfg.demo);
  setLang(S.cfg.ui?.lang || 'auto'); openStep(1, t('op_1'));
  startLook(S.cfg.ui?.look || (S.cfg.ui?.theme === 'graphite' ? PRESETS.graphite : null));
  document.title = AT ? `LocalDeck · ${AT}` : S.cfg.ui?.title || 'LocalDeck';
  shell(); cameBack(); dropBind();
  if (S.demo) loadAgents(); // the made-up jobs come in the language of the page
  connect();
  setInterval(loadSide, 15000);
  window.addEventListener('hashchange', route);
  if (!S.demo && !S.cfg.setupDone && !S.cfg.services.length && !location.hash) location.hash = '#setup';
  route(); setTimeout(soon, 2500); if (!S.demo && !AT) setTimeout(guideHi, 3500);
}
// what the other pages will ask for, while nobody waits for it
function soon() {
  const keep = (k, q) => async () => { if (S[k]) return; const r = await api(q); if (r.ok) S[k] ||= r.data; };
  return ahead([linesAhead, keep('models', '/api/models'), keep('repo', '/api/repofolio'), () => ghLoad(), () => S.ag || loadAgents(), ...(S.cfg.linked && !AT ? [allAhead] : []), ...computerAhead().slice(0, -2), keep('keys', '/api/ai/keys'), keep('calls', '/api/ai/calls?days=30'), keep('aiProjects', '/api/ai/projects'), keep('land', '/api/ai/landscape'), ...computerAhead().slice(-2)]);
}

function showLogin(error) {
  if (AT) { location.href = '/'; return; } // signed out of the computer that shows this one
  if (S.es) { S.es.close(); S.es = null; }
  openLeave(true); loginForm(error);
}

function shell() {
  const nav = (cls) => NAV.filter(([k]) => k !== 'all' || together()).map(([k, pic]) => { const a = html`<a href="${k === 'home' ? '#overview' : k === 'all' && AT ? '/#all' : `#${k}`}" data-v="${k}" class="${cls}">${cls === 'bn' ? icon(pic) : ''}${navName(k)}</a>`; return a; });
  set($('#app'), html`<div class="shell">
    <header class="top glass">
      <div class="brand"><img class="lg-r" src="icon.svg" alt=""><img class="lg-g" src="icon-glass.svg" alt=""><span class="word">LocalDeck</span><button type="button" class="hostb" id="hostBtn" title="${t('sw_title')}" aria-haspopup="true" aria-expanded="false"><span id="hostName"></span><i aria-hidden="true"></i></button></div>
      <div class="hmenu" id="hostMenu" hidden></div>
      <nav class="tabs" aria-label="${t('nav_l')}">${nav('tb')}</nav>
      <div class="top-right"><span class="live off" id="live"><i></i><span>${t('disconnected')}</span></span>
        <button class="btn sm" id="findBtn" title="${t('fd_t')} (Ctrl+K)" aria-label="${t('fd_t')}">${icon('search')}</button>
        <button class="btn sm" id="askBtn" title="${t('assistant')} (Ctrl+J)" aria-label="${t('assistant')}" aria-expanded="false">${icon('spark')}</button>
        <button class="btn sm" id="lookBtn" title="${t('lk_title')}" aria-label="${t('lk_title')}">${icon('palette')}</button>
        <a class="btn sm" href="#settings" data-v="settings" title="${t('settings')}" aria-label="${t('settings')}">${icon('gear')}</a></div>
    </header>
    <div class="demo-bar glass" id="demoBar" hidden>${t('demo_banner')}</div>
    <main id="view"></main>
    <footer class="pg-how" id="pgHow" hidden></footer>
    <nav class="bottomnav glass" aria-label="${t('nav_l')}">${nav('bn')}</nav></div>`);
  $('#lookBtn').onclick = openLook; $('#findBtn').onclick = openFind; $('#askBtn').onclick = toggleAsk; hostBind(); hostBox();
  setLive(S.live); // redrawing the shell (language switch) doesn't change the connection
}
const speak = (l) => { setLang(l); shell(); closeAsk(); route(true); if (S.demo) loadAgents(); };
const signOut = async () => { await fetch('/api/logout', { method: 'POST', headers: { 'x-localdeck': '1' } }); if (AT) location.href = '/'; else location.reload(); };

function connect() {
  if (S.es) S.es.close();
  const es = new EventSource(`${ROOT}/api/events`);
  S.es = es;
  // just after it was started it knows nothing yet: what is on the page stays, and a page being opened says so
  es.addEventListener('state', (e) => { const x = JSON.parse(e.data); setLive(true); if (!x.at) { if (!S.st?.at) S.st = x; openCold(x.starting, x.startedAt); return; } S.st = x; openData(); selfNews(x); schedule(); if (opening()) ready(); });
  es.addEventListener('starting', (e) => openCold(JSON.parse(e.data), S.st?.startedAt));
  es.addEventListener('pulse', (e) => { S.pulse = JSON.parse(e.data); pulse(); });
  es.addEventListener('share', (e) => sharePush(JSON.parse(e.data)));
  es.addEventListener('ai', (e) => { const x = JSON.parse(e.data); agentsPush(x); askPush(x); batchPush(); });
  es.addEventListener('projects', (e) => { S.projects = JSON.parse(e.data); if (['projects', 'board'].includes(S.view)) schedule(); });
  es.onerror = () => { setLive(false); if (es.readyState === 2 && S.es === es) setTimeout(() => { if (S.es === es && !document.hidden) connect(); }, 5000); }; // refused for good: ask again ourselves
}
// A browser allows six connections per address, and each open page holds one for
// live updates: let go of it when the page is left or stays in the background.
let away = 0;
function hangUp() { clearTimeout(away); if (S.es) { S.es.close(); S.es = null; } }
addEventListener('pagehide', hangUp);
addEventListener('pageshow', (e) => { if (e.persisted && S.cfg) connect(); });
document.addEventListener('visibilitychange', () => { clearTimeout(away); if (!S.cfg) return; if (document.hidden) away = setTimeout(hangUp, 60000); else if (!S.es) { connect(); loadSide(); } });
function setLive(on) {
  S.live = on; const el = $('#live'); if (!el) return;
  el.classList.toggle('off', !on); el.querySelector('span').textContent = on ? t('connected') : t('disconnected');
}

async function loadSide() {
  const jobs = [api('/api/gpu').then((r) => { if (r.ok) S.gpu = r.data; })];
  const checks = Boolean($('#upChecks')); if (['projects', 'board', 'github'].includes(S.view) || checks || !S.projects.length) jobs.push(api('/api/projects').then((r) => { if (r.ok) { S.projects = r.data; S.gotProjects = true; } }));
  if (S.view === 'overview') jobs.push(api('/api/projects/todos').then((r) => { if (r.ok) { S.todos = r.data.todos; S.here = r.data.local; } }));
  if (PLACE[S.view] === 'projects' || S.view === 'projects') ghLoad(() => { tabsLate(); schedule(); });
  if (['github', 'folio', 'models'].includes(S.view)) jobs.push(api('/api/repofolio').then((r) => { if (r.ok) S.repo = r.data; }));
  if (['projects', 'board'].includes(S.view) || (S.view === 'overview' && !S.repo)) jobs.push(api('/api/ai/projects').then((r) => { if (r.ok) S.aiProjects = r.data; }), api('/api/repofolio').then((r) => { if (r.ok) S.repo = r.data; }), api('/api/projects/groups').then((r) => { if (r.ok) S.groups = r.data; }));
  if (checks) jobs.push(api('/api/maintenance').then((r) => { if (r.ok) S.maint = r.data; }), api('/api/audit').then((r) => { if (r.ok) S.audit = r.data; }));
  await Promise.allSettled(jobs); S.sided = true; tabsLate();
  schedule();
}

// The opening leaves once the page behind it is drawn, and with the numbers there it never waits long for that.
let seen = 0; function ready() { if (seen) return; seen = performance.now(); const look = () => { if (!opening()) return; if ((S.sided && sceneDrawn()) || performance.now() - seen > 4000) return openLeave(); setTimeout(look, 60); }; look(); }

S.redraw = () => { if ($('#view')) route(true); };
let raf = 0;
function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); }

const PICK = { projects: () => projectsPick(), folio: () => folioPick(), models: () => modelsPick(), all: () => allPick() }; // pages where the address also says which item is open
function route(anew = false) {
  const before = S.view; let v = (location.hash || '#overview').slice(1).split('/')[0]; if (v === 'all' && AT) { window.history.replaceState(null, '', '#overview'); v = 'overview'; } // working together is shown at the address itself, never through another computer
  // addresses from before these moved: upkeep is on the computer's first tab, the assistant opens over any page
  if (v === 'maint') { window.history.replaceState(null, '', '#computer'); v = 'computer'; } if (v === 'assistant') { const back = $('#view')?.childElementCount && before ? before : 'overview'; window.history.replaceState(null, '', `#${back}`); openAsk(); if ($('#view')?.childElementCount) return; v = back; }
  S.view = VIEWS.includes(v) ? v : 'overview';
  document.querySelectorAll('.shell a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === placeOf(S.view)));
  if (anew !== true && S.view === before && ((PICK[S.view] && ($('#view .split, #foPage') || (S.view === 'all' && allStay()))) || (rig() && partAt().page === S.page && $('#view').childElementCount))) { PICK[S.view]?.(); askTick(); return sceneUpdate(); }
  const view = $('#view'); view.onclick = null; S.page = partAt().page;
  set(view, SKELETON[S.view]()); view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter');
  BIND[S.view]?.();
  loadSide();
  update(); scenePlace().then(foldOpen); askTick(); howRow(); foldOpen();
}

function update() {
  if (!S.st || !$('#view')) return;
  hostBox();
  const demo = $('#demoBar'); if (demo) demo.hidden = !S.demo;
  if (!S.st.at) return; // nothing is known yet, so nothing is said: empty boxes shimmer
  UPDATE[S.view]?.(); sceneUpdate();
}

// ================= views =================
const SKELETON = {
  all: () => allSkeleton(),
  overview: () => html`<div class="stack">
    <section class="glass card slim load" id="leadBox"></section>
    <section class="glass card slim" id="aiBar" hidden></section>
    <section class="glass card slim" id="modeBar" hidden></section>
    <div class="grid home">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card now" id="nowBox"></section>
    </div>
    <section class="glass card"><h2>${t('services')}<span class="spacer"></span><a class="h-a" href="#services">${t('manage')} →</a></h2><div class="stiles" id="svcList"></div></section>
    <div class="grid two">
      <section class="glass card"><h2>${t('scheduler')}<span class="spacer"></span><span id="modePill"></span></h2><div id="schedBox"></div></section>
      <section class="glass card"><h2>${t('next_t')}<span class="spacer"></span><a class="h-a" href="#projects">${t('nx_all')} →</a></h2><div class="load" id="nextBox"></div></section>
      <section class="glass card" id="peersCard" hidden><h2>${t('machines')}<span class="spacer"></span><a class="btn sm" id="allLink" href="#all">${t('all_t')}</a></h2><div class="list" id="peersBox"></div></section>
      <section class="glass card" id="digestCard" hidden><h2>${t('digest')}</h2><div id="digestBox"></div></section>
    </div></div>`,
  services: () => html`<div class="stack"><section class="glass card slim" id="svcTools"></section><section class="glass card calm" id="svcTips" hidden></section><section class="glass card calm" id="svcLine" hidden></section><div class="stack" id="svcCards"></div><section class="glass card"><h2>${t('modes')}<span class="spacer"></span><button class="btn sm" id="modeEdit">${t('edit_modes')}</button></h2><div id="modeBox"></div></section></div>`,
  gpu: () => html`<div class="stack">
    <div class="grid g-hero">
      <section class="glass card hero-card"><div id="vramHero"></div><div class="hero-chart"><h2>${t('vram_history')}<span class="spacer"></span><button class="btn sm" data-toggle-table="hist">${t('table_view')}</button></h2><div id="histBox"></div></div></section>
      <section class="glass card"><h2>${t('od_title')}</h2><div id="orderBox"></div></section>
    </div>
    <div class="grid g-2"><section class="glass card"><h2>${t('scheduler')}</h2><div id="schedBox"></div></section>
      <section class="glass card"><h2>${t('od_when')}<span class="spacer"></span><label class="row small"><span>${t('mode_enforce')}</span><span class="switch"><input type="checkbox" id="enforceSw"><i></i></span></label></h2><div id="whenBox"></div></section></div>
    <section class="glass card"><h2>${t('report')}<span class="spacer"></span><span class="seg" id="repSeg"></span></h2><div id="repBox"></div></section>
    <section class="glass card"><h2>${t('oom_title')}</h2><div id="oomBox"></div></section>
    <section class="glass card"><h2>${t('windows')}</h2><div id="weekBox"></div><div id="nlBox" class="mt"></div><div id="winEditor" class="mt"></div><div id="sugBox" class="mt"></div></section>
    <section class="glass card">${fold('g-wl', t('workloads'), html`<div class="scroll-x" id="wlBox"></div>`)}${fold('g-proc', t('per_process'), html`<div class="scroll-x" id="procBox"></div>`)}${fold('g-lease', t('leases'), html`<div id="leaseBox"></div>`)}${fold('g-log', t('sched_log'), html`<div class="list" id="logBox"></div>`)}</section></div>`,
  projects: () => html`${projectTabs('projects')}${projectsSkeleton()}`,
  board: () => html`${projectTabs('board')}${boardSkeleton()}`,
  github: () => html`${projectTabs('github')}${ghSkeleton()}`,
  ai: () => { const [, a, b] = location.hash.split('/'); if (a === 'job' && b) return html`${aiTabs('jobs')}<div class="stack aip">${jobSkeleton()}</div>`; const tab = ['jobs', 'use', 'keys'].includes(a) ? a : 'talk'; return html`${aiTabs(tab)}<div class="stack aip">${tab === 'use' ? aiSkeleton() : tab === 'keys' ? html`${toolsSkeleton()}${aiKeysSkeleton()}` : agentsSkeleton(tab)}</div>`; },
  folio: () => html`${projectTabs('folio')}${folioSkeleton()}`,
  models: () => html`${projectTabs('models')}${modelsSkeleton()}`,
  settings: () => {
    const f = (id, title, box, extra = '') => fold(`set-${id}`, title, html`<div id="${box}"></div>`, { note: extra });
    return html`<div class="stack">
    <div class="grid g-2"><section class="glass card gd-set"><div class="grow"><b>${t('gd_t')}</b><p class="muted">${t('gd_set')}</p></div><button type="button" class="btn" data-guide="all">${t('gd_open')}</button></section><section class="glass card gd-set" id="setUp"></section></div>
    <div class="grid g-2"><section class="glass card"><h2>${t('appearance')}</h2><div id="setLook"></div></section><section class="glass card" id="pairing"><h2>${t('pair_title')}<span class="spacer"></span><button type="button" class="btn sm" id="outBtn">${t('logout')}</button></h2><div id="setPair"></div></section></div>
    <section class="glass card"><h2>${t('set_g_data')}</h2>${f('src', t('project_sources'), 'setSources', t('set_n_src'))}${f('mdir', t('model_dirs'), 'setModelDirs', t('set_n_mdir'))}${f('refresh', t('refresh_rates'), 'setRefresh', t('set_n_refresh'))}</section>
    <section class="glass card"><h2>${t('set_g_talk')}</h2>${f('notify', t('notifications'), 'setNotify', t('set_n_notify'))}${f('digest', t('digest'), 'setDigest', t('set_n_digest'))}${f('ai', t('assistant'), 'setAi', t('set_n_ai'))}</section>
    <section class="glass card"><h2>${t('set_g_link')}</h2>${f('peers', t('machines'), 'setPeers', t('set_n_peers'))}${f('connect', t('connect'), 'setConnect', t('set_n_connect'))}${f('proxy', t('model_proxies'), 'setProxy', t('set_n_proxy'))}${f('export', 'repofolio', 'setExport', t('set_n_export'))}${f('backups', t('backups'), 'setBackups', t('set_n_backups'))}${f('plugins', t('plugins'), 'setPlugins', t('set_n_plugins'))}</section></div>`;
  },
  computer: () => computerSkeleton(),
  setup: () => html`<section class="glass card setup" id="setupBox"></section>`,
};

const UPDATE = {
  all() { allView(); },
  overview() { leadBox(); aiBar(); modeBar(); nowBox(); vramHero(); schedBox(); history(); svcTiles(); machines(); nextBox(); },
  services() { modeCard(); tipsBox(); svcLine(); svcCards(); },
  setup() { setupTick(); },
  computer() { computerUpdate(); maint(); },
  gpu() { vramHero(); schedBox(); orderBox(); history(); workloads(); procs(); week(); leases(); schedLog(); const sw = $('#enforceSw'); if (sw && S.gpu) sw.checked = Boolean(S.gpu.enforce); },
  projects() { projects(); tabsLate(); },
  board() { allCards(); tabsLate(); },
  github() { ghView(); },
  folio() { folio(); },
  ai() {},
  models() { modelsView(); },
  settings() {},
};

const BIND = {
  all() { allBind(); },
  overview() { bindTableToggle(); digestCard(); loadModes(); },
  services() { svcToolbar(); loadModes(); $('#modeEdit').onclick = () => editModes(); },
  setup() { setupStart(); },
  computer() { computerBind(); },
  ai() { const [, a, b] = location.hash.split('/'); if (!['use', 'keys'].includes(a)) return agentsBind(a === 'job' ? b : null); if (a === 'keys') toolsBind(); loadAi(); if ($('#aiProjRescan')) $('#aiProjRescan').onclick = async () => { await api('/api/ai/projects/rescan', { method: 'POST' }); toast(t('scanning')); setTimeout(loadAi, 15000); }; },
  settings() { loadSettings(); selfSettings(); },
  models() { modelsBind(); loadModels(); },
  projects() { projectsBind(); },
  board() { boardBind(); },
  github() { ghBind(); },
  folio() { folioBind(); },
  gpu() {
    bindTableToggle(); loadReport(); loadOom(); orderBind($('#orderBox'), orderBox); orderBind($('#whenBox'), orderBox);
    $('#enforceSw').onchange = async (e) => {
      const r = await api('/api/gpu/settings', { method: 'POST', body: { enforce: e.target.checked } });
      toast(r.ok ? t('saved') : r.data.error); loadSide();
    };
    api('/api/gpu').then((r) => { if (r.ok) { S.gpu = r.data; winEditor(); suggestions(); nlWindow(); orderBox(); } });
  },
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
    <div class="hero-num num">${big(g.usedMB / 1024)}<small>/ ${one(g.totalMB / 1024)} GB</small></div>
    <div class="muted small num">${t('free')} ${gb(g.totalMB - g.usedMB)} · ${t('gpu_util')} ${g.utilPct ?? '–'}%${g.utilPeakPct != null && g.utilPeakPct !== g.utilPct ? ` (${t('util_peak')} ${g.utilPeakPct}%)` : ''} · ${t('temp')} ${g.tempC ?? '–'}°C · ${t('power')} ${g.powerW != null ? Math.round(g.powerW) : '–'} W</div>
    ${S.view === 'gpu' && !rig() ? board([...parts, ...(sys > 64 ? [{ id: '_sys', mb: sys }] : [])], g.totalMB, (id) => (id === '_sys' ? 'var(--s-other)' : seriesColor(id === '_other' ? '' : id)), (id) => (id === '_sys' ? 'system' : svcName(id))) : html`<div class="segbar mt" role="img" aria-label="${t('vram')}">${segs}</div>`}
    <div class="legend">${parts.map((x) => html`<span><i class="sw" style="background:${seriesColor(x.id === '_other' ? '' : x.id)}"></i>${svcName(x.id)} <b class="num">${gb(x.mb)}</b></span>`)}${sys > 64 ? html`<span><i class="sw" style="background:var(--s-other);opacity:.5"></i>system <b class="num">${gb(sys)}</b></span>` : ''}</div>`);
  bindGpuPick(el);
}

// On the graphics card page the order can be changed, and it says what makes room by itself.
function orderBox() {
  const el = $('#orderBox'); const g = curGpu(); if (!el || !g?.totalMB || orderBusy()) return; const at = document.activeElement?.closest?.('.od-g')?.closest('.od-r')?.dataset.id;
  set(el, orderView((s) => onGpu(S.st.statuses?.[s.id], g), g.totalMB)); set($('#whenBox'), whenView()); if (at) $(`#orderBox [data-id="${at}"] .od-g`)?.focus();
}

// Priority ladder: who holds VRAM now vs. what each may need at peak, highest priority first.
function ladder() {
  const g = curGpu(); const total = g?.totalMB; if (!total) return '';
  const rows = S.cfg.services.filter((s) => s.gpu).sort((a, b) => b.gpu.priority - a.gpu.priority);
  return html`<div class="mt small muted">${t('workloads')}</div><div class="ladder">${rows.map((s) => {
    const used = onGpu(S.st.statuses?.[s.id], g); const c = seriesColor(s.id);
    return html`<div class="rung"><span class="prio num">${placeIn(s)}</span><span class="nm ellipsis">${s.name || s.id}</span>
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
    ${S.view === 'gpu' ? '' : ladder()}
    <div class="mt small muted">${t('demands')}</div>
    <div class="list">${demands.length ? demands.map((d) => html`<div class="it"><i class="sw" style="background:${seriesColor(d.owner)}"></i><div class="grow ellipsis">${svcName(d.owner)} <span class="faint">${d.reason}</span></div><span class="num">${gb(d.mb)}</span></div>`) : html`<div class="it faint">${t('none')}</div>`}</div>
    ${Object.keys(S.gpu?.preempted || {}).length ? html`<div class="mt small">${pill('warning', `${t('preempted')}: ${Object.keys(S.gpu.preempted).map(svcName).join(', ')}`)}</div>` : ''}
    <div class="mt small muted">${t('last_actions')}</div>
    <div class="list">${actions.length ? actions.map((a) => html`<div class="it small"><span class="faint">${ago(a.at)}</span><div class="grow ellipsis">${a.type} ${a.id || a.client || ''} ${a.reason ? `— ${a.reason}` : ''}</div>${a.ok === false ? pill('critical', t('failed')) : ''}</div>`) : html`<div class="it faint small">${t('none')}</div>`}</div>`);
}

// ---------- stacked area chart with crosshair ----------
// On the overview the chart grows until its card is as tall as the one beside it.
function besideHeight() {
  const n = rig() && !$('#nowBox')?.offsetParent ? ($('#orderBox') || $('#schedBox'))?.closest('section') : $('#nowBox'); const c = $('.hero-card'); const h = $('#histBox'); if (!n?.children.length || !c || !h || Math.abs(n.offsetTop - c.offsetTop) > 4) return 0;
  const cs = getComputedStyle(n); const need = [...n.children].reduce((a, x) => a + x.offsetHeight, 0) + (parseFloat(cs.rowGap) || 0) * (n.children.length - 1) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const legend = h.querySelector('.legend')?.offsetHeight || 20; return Math.min(380, need - (h.getBoundingClientRect().top - c.getBoundingClientRect().top) - legend - 10 - parseFloat(getComputedStyle(c).paddingBottom));
}
function history() {
  if (!$('#histBox')?.offsetParent) return; // the rig style shows it beside the graphics card
  const g = curGpu();
  areaChart($('#histBox'), (S.gpu?.histories && g ? S.gpu.histories[g.index] : S.gpu?.history) || [], { table: showHistTable, label: t('vram_history'), tall: besideHeight() });
}
// h: [{ t, used, total, owners, peak? }]. A long pause between points is drawn as a gap.
// low: a chart of exactly this height · bare: without the row of names above it
function areaChart(el, h, { low = 0, bare = false, table = false, label = '', gap = 5 * 60000, long = false, tall = 0, nameOf = svcName, colorOf = (id) => seriesColor(id === '_other' ? '' : id) } = {}) {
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
  const W = Math.max(320, el.clientWidth || 800); const H = low || Math.max(210, tall); const L = 46; const R = 6; const T = 8; const B = 26;
  const total = h[h.length - 1].total || Math.max(...h.map((p) => p.used));
  const t0 = h[0].t; const t1 = h[h.length - 1].t;
  const x = (tt) => L + (W - L - R) * ((tt - t0) / Math.max(1, t1 - t0));
  const y = (mb) => T + (H - T - B) * (1 - mb / total);
  const stacks = h.map((p) => { let acc = 0; return ids.map((id) => { const lo = acc; acc = Math.max(lo, Math.min(p.used ?? total, acc + (p.owners?.[id] || 0))); return [lo, acc]; }); }); // never above what was in use
  const runs = []; h.forEach((p, i) => { if (!i || p.t - h[i - 1].t > gap) runs.push([]); runs.at(-1).push(i); });
  for (let i = runs.length - 1; i >= 0; i--) if (runs[i].length < 2 && runs.length > 1) runs.splice(i, 1); // one lone point has no area to draw
  const uid = el.id || 'c';
  const areas = ids.map((id, k) => runs.map((run, ri) => {
    const top = run.map((i) => `${x(h[i].t).toFixed(1)},${y(stacks[i][k][1]).toFixed(1)}`);
    const bot = run.map((i) => `${x(h[i].t).toFixed(1)},${y(stacks[i][k][0]).toFixed(1)}`).reverse();
    const c = colorOf(id); const a = id === '_other' ? 0.5 : 1;
    // glassy fill: stronger at the top edge, fading down; a crisp 1.5px edge carries the series colour
    return (ri ? '' : `<linearGradient id="${uid}hg${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${0.62 * a}"/><stop offset="1" stop-color="${c}" stop-opacity="${0.22 * a}"/></linearGradient>`)
      + `<path d="M${top.join('L')}L${bot.join('L')}Z" fill="url(#${uid}hg${k})" stroke="var(--surface)" stroke-opacity=".6" stroke-width="1" stroke-linejoin="round"/>`
      + `<path d="M${top.join('L')}" fill="none" stroke="${c}" stroke-opacity="${a}" stroke-width="1.5" stroke-linejoin="round"/>`;
  }).join('')).join('');
  const totalLine = runs.map((run) => `<path class="total-line" d="M${run.map((i) => `${x(h[i].t).toFixed(1)},${y(h[i].used).toFixed(1)}`).join('L')}"/>`).join('');
  const ticks = (low ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(total * f)}" y2="${y(total * f)}"/><text class="axis-text" x="${L - 6}" y="${y(total * f) + 5}" text-anchor="end">${(total * f / 1024).toFixed(0)}G</text>`).join('');
  const tl = [t0, (t0 + t1) / 2, t1].map((tt, i) => `<text class="axis-text" x="${x(tt)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${esc(long ? new Date(tt).toLocaleString(getLang(), { month: 'numeric', day: 'numeric', hour: '2-digit' }) : new Date(tt).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' }))}</text>`).join('');
  set(el, html`${bare ? '' : html`<div class="legend" style="margin:0 0 10px">${ids.map((id) => html`<span><i class="sw" style="background:${colorOf(id)}"></i>${nameOf(id)}</span>`)}<span><i class="sw" style="background:var(--text);height:2px"></i>${t('used')}</span></div>`}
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
const DOING = { start: 'ac_start', stop: 'ac_stop', restart: 'ac_restart', deploy: 'ac_deploy' };
export const doing = (id) => { const k = DOING[S.acting?.get(id) || S.st.acting?.[id]]; return k ? t(k) : ''; };
function svcState(s) {
  const st = S.st.statuses?.[s.id]; if (doing(s.id)) return { kind: 'idle', label: doing(s.id) };
  if (!st) return { kind: 'idle', label: '–' };
  if (st.up && st.health && !st.health.ok) return { kind: 'warning', label: t('unhealthy') };
  if (st.up) return { kind: 'good', label: t('up') };
  if (st.partial) return { kind: 'serious', label: t('partial') };
  if (s.optional) return { kind: 'idle', label: t('optional_down') };
  return { kind: 'critical', label: t('down') };
}
function dialog(content, buttons) {
  const d = $('#dlg');
  return new Promise((resolve) => {
    set(d, html`${content}<div class="row mt" style="justify-content:flex-end">${buttons.map((b, i) => html`<button class="btn ${b.cls || ''}" data-i="${i}">${b.label}</button>`)}</div>`);
    d.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { d.close(); resolve(buttons[+b.dataset.i].value); }; });
    d.onclose = () => { if (!d.open) resolve(null); };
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
  S.acting ||= new Map(); S.acting.set(id, action); schedule(); let r; try { r = await api(`/api/services/${id}/${action}`, { method: 'POST', body: { force } }); } finally { S.acting.delete(id); schedule(); }
  if (r.data?.busy) return toast(t('ac_busy', { x: name }), 4000);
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
    ${rows.map((s) => { const k = svcState(s); return html`<tr><td><i class="sw" style="background:${seriesColor(s.id)}"></i></td><td>${s.name || s.id}</td><td class="r num">${placeIn(s)}</td><td class="r num">${gb(S.st.statuses?.[s.id]?.vramMB || 0)}</td><td class="r num">${gb(s.gpu.peakMB)}</td><td>${t(`preempt_${s.gpu.preempt || 'none'}`)}</td><td>${pill(k.kind, k.label)}</td></tr>`; })}</tbody></table>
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
  set(el, l.length ? html`<table><thead><tr><th>client</th><th class="r">MB</th><th class="r">${t('priority')}</th><th></th></tr></thead><tbody>${l.map((x) => html`<tr><td>${x.client}</td><td class="r num">${x.mb}</td><td class="r num">${placeOfNum(x.priority)}</td><td class="faint small">${ago(x.grantedAt)}</td></tr>`)}</tbody></table>` : html`<div class="faint">${t('no_leases')}</div>`);
}
function schedLog() {
  const el = $('#logBox'); if (!el || !S.gpu) return;
  const l = (S.gpu.log || []).slice(0, 30);
  set(el, l.length ? l.map((a) => html`<div class="it small"><span class="faint num" style="width:90px">${new Date(a.at).toLocaleString(getLang(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><div class="grow">${a.type} <b>${a.id || a.client || ''}</b> ${a.mb ? `${a.mb} MB` : ''} <span class="faint">${a.reason || a.message || ''}</span></div>${a.ok === false ? pill('critical', t('failed')) : ''}</div>`) : html`<div class="faint">${t('none')}</div>`);
}

// ================= added views & widgets =================
const PROVIDER_LABEL = { anthropic: 'Claude', openai: 'GPT (OpenAI)', google: 'Gemini', xai: 'Grok', ollama: 'Ollama', openrouter: 'OpenRouter', groq: 'Groq', deepseek: 'DeepSeek', mistral: 'Mistral', local: '', langchain: 'LangChain' };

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
  const had = id && S.cfg.services.find((x) => x.id === id)?.gpu; const places = usingIds().length + (had ? 0 : 1); const place = had ? placeIn(s) : places;
  set(d, html`<form id="svcForm" class="form">
    <h3>${id ? t('edit_service') : t('add_service')}</h3>
    <div class="grid2">${field('ID', 'id', s.id, 'required pattern="[a-z0-9][a-z0-9\\-]*"')}${field(t('name'), 'name', s.name)}
      <label class="fld wide"><span>${t('sv_about')}</span><input name="about" maxlength="160" value="${s.about || ''}" placeholder="${aboutSvc({ ...S.cfg.services.find((x) => x.id === id), ...(s.about ? { about: null } : {}) }) || t('sv_about_ph')}"></label>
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
      ${field(t('priority'), 'prio', place, `type="number" min="1" max="${places}" title="${t('od_place_s')}"`)}${field(t('peak') + ' (MB)', 'peak', s.gpu?.peakMB ?? 2000, 'type="number" min="0"')}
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
    const body = { ...s, id: f.id.trim(), name: f.name.trim() || f.id.trim(), about: f.about.trim() || undefined, ports: f.ports.split(/[,\s]+/).map(Number).filter(Boolean), project: f.project || undefined, log: f.log || undefined, url: f.url || undefined, optional: chk('optional'), dependsOn: fd.getAll('dep'), startup,
      health: f.health ? { url: f.health } : undefined, match: f.project ? (s.match?.length ? s.match : [f.project]) : s.match,
      gpu: chk('gpuOn') ? { ...(s.gpu || {}), priority: s.gpu?.priority ?? 30, peakMB: Number(f.peak), preempt: f.preempt, unload: f.preempt === 'unload' && f.unload ? f.unload : undefined, idleUnloadMin: Number(f.idleMin) >= 1 ? Number(f.idleMin) : undefined, device: 'gdev' in f ? (f.gdev === '' ? undefined : f.gdev === 'auto' ? 'auto' : Number(f.gdev)) : s.gpu?.device } : undefined,
      restart: chk('rOn') ? { onCrash: true, maxPerHour: Number(f.rMax) || 3 } : undefined,
      deploy: f.deploy.trim() ? { steps: f.deploy.trim().split(/\r?\n/).map(splitArgs).filter((x) => x.length) } : undefined };
    const r = await api(id ? `/api/services/${id}` : '/api/services', { method: id ? 'PUT' : 'POST', body });
    if (!r.ok) return set($('#svcErr'), html`${pill('critical', r.data.message || r.data.error || 'error')}`);
    d.close(); toast(t('saved')); await reloadCfg();
    if (body.gpu && (!had || Number(f.prio) !== place)) { const l = usingIds().filter((x) => x !== body.id); l.splice(Math.max(0, (Number(f.prio) || places) - 1), 0, body.id); const o = await api('/api/gpu/plan', { method: 'POST', body: { order: l } }); if (!o.ok) toast(`✕ ${o.data.message || o.data.error || ''}`); await reloadCfg(); }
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
    <div class="row mt" style="justify-content:flex-end"><button class="btn" id="handBtn">${icon('spark')} ${t('to_ai_why')}</button><button class="btn" id="explainBtn">${t('explain')}</button><button class="btn primary" id="logClose">${t('ok')}</button></div>`);
  d.showModal();
  const pre = d.querySelector('pre.log'); pre.scrollTop = pre.scrollHeight;
  $('#logClose').onclick = () => d.close(); $('#handBtn').onclick = () => { d.close(); handOver({ kind: 'service', service: id }); };
  $('#explainBtn').onclick = async () => {
    $('#explainBtn').disabled = true; set($('#explainBox'), html`<div class="faint small mt">${t('thinking')}</div>`);
    const x = await api(`/api/services/${id}/explain`, { method: 'POST' });
    set($('#explainBox'), x.ok ? html`<div class="explain mt">${x.data.text}</div>` : html`<div class="mt">${pill('warning', x.data.error || 'error')}</div>`);
  };
}

// ---------- overview: digest ----------
async function digestCard() {
  const el = $('#digestBox'); if (!el) return;
  const r = await api('/api/digest'); if (!el.isConnected) return;
  const d = r.data; $('#digestCard')?.toggleAttribute('hidden', !d);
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
// ================= AI & API view =================
async function loadAi() {
  if (S.calls && S.keys && S.aiProjects) { aiView(); aiKeys(); }
  const [c, k, p] = await Promise.all([api('/api/ai/calls?days=30'), api('/api/ai/keys'), api('/api/ai/projects')]);
  if (c.ok) S.calls = c.data; if (k.ok) S.keys = k.data; if (p.ok) S.aiProjects = p.data;
  if (!S.models) { const m = await api('/api/models'); if (m.ok) S.models = m.data; }
  if (!S.land) api('/api/ai/landscape').then((x) => { if (x.ok) { S.land = x.data; aiView(); } });
  aiView(); aiKeys();
}
const keyState = (k) => (k.present ? (k.check ? (k.check.ok ? pill('good', `${t('key_ok')}${k.check.detail ? ` · ${k.check.detail}` : ''}`) : pill('critical', k.check.message || t('failed'))) : pill('good', `${t('key_set')} ${k.hint}`)) : pill('idle', t('key_none')));
const keyButtons = (k) => html`${k.present ? html`<button class="btn sm" data-ktest="${k.id}">${t('test')}</button>` : ''}${k.source !== 'env' ? html`<button class="btn sm" data-kset="${k.id}">${k.present ? t('replace') : t('set_key')}</button>` : ''}${k.source === 'localdeck' ? html`<button class="btn sm danger" data-kdel="${k.id}">${t('remove')}</button>` : ''}<a class="btn sm" href="${k.console}" target="_blank" rel="noopener">${t('get_key')} ↗</a>`;
function bindKeys(el) {
  el.querySelectorAll('[data-ktest]').forEach((b) => { b.onclick = async () => { b.disabled = true; await api(`/api/ai/keys/${b.dataset.ktest}/test`, { method: 'POST' }); S.keys = (await api('/api/ai/keys')).data; aiView(); }; });
  el.querySelectorAll('[data-kdel]').forEach((b) => { b.onclick = async () => { const ok = await dialog(html`<h3>${t('confirm_key_remove')}</h3>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }]); if (!ok) return; await api(`/api/ai/keys/${b.dataset.kdel}`, { method: 'DELETE' }); S.keys = (await api('/api/ai/keys')).data; aiView(); }; });
  el.querySelectorAll('[data-kset]').forEach((b) => { b.onclick = async () => {
    const k = S.keys.find((x) => x.id === b.dataset.kset); const d = $('#dlg');
    set(d, html`<form id="keyForm" class="form"><h3>${k.label}</h3><p class="muted small">${t('key_paste_hint')}</p><input type="password" name="v" autocomplete="off" required aria-label="API key"><div id="keyErr" class="small"></div><div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" id="kCancel">${t('cancel')}</button><button class="btn primary">${t('save')}</button></div></form>`);
    d.showModal(); $('#kCancel').onclick = () => d.close();
    $('#keyForm').onsubmit = async (e) => { e.preventDefault(); const r = await api(`/api/ai/keys/${k.id}`, { method: 'PUT', body: { value: e.target.elements.v.value } }); if (!r.ok) return set($('#keyErr'), pill('critical', r.data.message)); d.close(); await api(`/api/ai/keys/${k.id}/test`, { method: 'POST' }); S.keys = (await api('/api/ai/keys')).data; aiView(); toast(t('saved')); };
  }; });
}
// ================= model library =================
async function loadModels() { const r = await api('/api/models'); if (r.ok) S.models = r.data; modelsView(); }

// ================= settings view =================
function siteForm() {
  const f = $('#foSite'); if (!f) return; if (!S.repo) api('/api/repofolio').then((r) => { if (r.ok) { S.repo = r.data; const i = $('#foAddr'); if (i && !i.value) { i.value = S.repo.own || ''; if (S.repo.from) i.placeholder = t('fo_from', { x: S.repo.from }); } } });
  f.onsubmit = async (e) => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true; const r = await api('/api/settings', { method: 'POST', body: { repofolio: { site: f.site.value } } }); if (r.ok) { const n = await api('/api/repofolio'); if (n.ok) S.repo = n.data; } b.disabled = false; toast(r.ok ? t('saved') : `✕ ${t(r.data.code || 'failed')}`); if (r.ok && works().length) location.hash = '#folio'; };
}
async function loadSettings() {
  const [r, src, rf, m] = await Promise.all([api('/api/settings'), api('/api/projects/sources'), api('/api/refresh'), S.models ? null : api('/api/models')]);
  if (r.ok) S.settings = r.data; if (src.ok) S.sources = src.data; if (rf.ok) S.refresh = rf.data; if (m?.ok) S.models = m.data;
  settingsView(); siteForm(); sourcesView(); refreshView(); modelDirsView(); loadBackups(); loadPlugins();
}

// ---------- settings: project sources ----------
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
    <label class="fld"><span>${t('ai_provider')}</span><select name="provider">${['auto', ...Object.keys(AI_NAME).map((x) => `tool:${x}`), 'anthropic', 'openai', 'google', 'xai', 'ollama', 'off'].map((v) => opt(v, s.ai.provider, v.startsWith('tool:') ? t('prov_tool', { x: { claude: 'Claude Code', codex: 'Codex', grok: 'Grok Build', antigravity: 'Antigravity CLI', gemini: 'Gemini CLI' }[v.slice(5)] }) : t(`prov_${v}`)))}</select></label>
    <label class="fld"><span>${t('set_tool_model')}</span><select name="tmodel">${opt('', s.ai.toolModel, t('model_default'))}${['opus', 'sonnet', 'haiku'].map((v) => opt(v, s.ai.toolModel, v[0].toUpperCase() + v.slice(1)))}</select></label>
    <label class="fld"><span>Claude ${t('model')}</span><select name="amodel">${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'].map((v) => opt(v, s.ai.anthropic.model))}</select></label>
    <label class="fld"><span>Claude effort</span><select name="effort">${['low', 'medium', 'high', 'xhigh', 'max'].map((v) => opt(v, s.ai.anthropic.effort))}</select></label>
    <label class="fld"><span>Ollama ${t('model')}</span><input name="omodel" value="${s.ai.ollama.model || ''}" placeholder="${t('set_ollama_auto')}"></label>
    <label class="fld"><span>${t('set_gemini_model')}</span><input name="gmodel" value="${s.ai.google?.model || ''}"></label>
    <label class="fld"><span>${t('set_grok_model')}</span><input name="kmodel" value="${s.ai.xai?.model || ''}"></label>
    <label class="fld"><span>OpenAI-compatible ${t('model')}</span><input name="xmodel" value="${s.ai.openai.model || ''}" placeholder="gpt-6-luna"></label>
    <label class="fld"><span>OpenAI-compatible base URL</span><input name="xbase" value="${s.ai.openai.baseUrl || ''}"></label></div>
    <div class="row mt"><span class="faint small grow">${t('ai_keys_where')}</span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fAi').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await saveSettings({ ai: { provider: f.provider, anthropic: { model: f.amodel, effort: f.effort }, ollama: { model: f.omodel, vramMB: s.ai.ollama.vramMB }, openai: { model: f.xmodel, baseUrl: f.xbase }, google: { model: f.gmodel }, xai: { model: f.kmodel }, toolModel: f.tmodel } }); };

  const chs = s.notify.channels;
  set($('#setNotify'), html`<div class="form"><label class="row"><span class="switch"><input type="checkbox" id="nPort" ${s.portAlerts ? raw('checked') : ''}><i></i></span><b>${t('np_on')}</b></label><div class="faint small">${t('np_note')}</div><label class="fld"><span>${t('min_level')}</span><select id="nLevel">${['info', 'warn', 'error'].map((v) => opt(v, s.notify.minLevel, t(`lvl_${v}`)))}</select></label>
    <div id="chList">${chs.map((c, i) => html`<div class="chrow"><span class="switch"><input type="checkbox" data-ch="${i}" data-f="enabled" ${c.enabled !== false ? raw('checked') : ''}><i></i></span><b>${c.type}</b>${(CH_FIELDS[c.type] || s.notify.fields?.[c.type] || ['url']).map((f) => html`<input data-ch="${i}" data-f="${f}" value="${c[f] || ''}" placeholder="${f}" aria-label="${f}">`)}<button class="btn sm" data-chdel="${i}">✕</button></div>`)}</div>
    <div class="row mt"><select id="chType">${s.notify.types.map((x) => opt(x, ''))}</select><button class="btn sm" id="chAdd">＋ ${t('add')}</button><span class="grow"></span><button class="btn sm" id="nTest">${t('send_test')}</button><button class="btn primary sm" id="nSave">${t('save')}</button></div>
    <div class="faint small">${t('notify_note')}</div></div>`);
  $('#setNotify').querySelectorAll('[data-ch]').forEach((inp) => { inp.onchange = () => { const c = chs[+inp.dataset.ch]; c[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value; }; });
  $('#setNotify').querySelectorAll('[data-chdel]').forEach((b) => { b.onclick = () => { chs.splice(+b.dataset.chdel, 1); settingsView(); }; });
  $('#chAdd').onclick = () => { chs.push({ type: $('#chType').value, enabled: true }); settingsView(); };
  $('#nPort').onchange = async (e) => { const r = await api('/api/computer/settings', { method: 'PUT', body: { portAlerts: e.target.checked } }); if (r.ok) s.portAlerts = e.target.checked; else e.target.checked = !e.target.checked; toast(r.ok ? t('saved') : `✕ ${r.data.error}`, 5000); };
  $('#nSave').onclick = () => saveSettings({ notify: { minLevel: $('#nLevel').value, channels: chs } });
  $('#nTest').onclick = async () => { const r = await api('/api/notify/test', { method: 'POST' }); toast(r.ok ? t('sent') : '✕'); };

  set($('#setDigest'), html`<form id="fDg" class="form"><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="en" ${s.digest.enabled ? raw('checked') : ''}><i></i></span></label>
    <label class="fld"><span>${t('send_at')}</span><input type="time" name="at" value="${s.digest.at}"></label>
    <label class="fld"><span>${t('digest_ai')}</span><span class="switch"><input type="checkbox" name="ai" ${s.digest.useAi ? raw('checked') : ''}><i></i></span></label></div>
    <div class="row mt"><span class="grow faint small">${t('digest_note')}</span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fDg').onsubmit = (e) => { e.preventDefault(); const el = e.target.elements; saveSettings({ digest: { enabled: el.en.checked, at: el.at.value, useAi: el.ai.checked } }); };


  machinesView(s, saveSettings);

  const px = s.proxy.ollama; const ls = s.proxy.llamaswap || {};
  set($('#setProxy'), html`<form id="fPx" class="form">
    <h4>Ollama</h4><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="en" ${px.enabled ? raw('checked') : ''}><i></i></span></label><label class="fld"><span>${t('port')}</span><input type="number" name="port" value="${px.port}"></label></div>
    <div class="faint small mt">${t('proxy_note', { port: px.port, up: px.upstream })}</div><pre class="code">OLLAMA_HOST=http://127.0.0.1:${px.port}</pre>
    ${S.cfg.linked ? html`<label class="row"><input type="checkbox" class="cb" name="borrow" ${px.borrow ? raw('checked') : ''}> <span>${t('px_borrow')}</span></label><label class="row"><input type="checkbox" class="cb" name="lend" ${px.lend ? raw('checked') : ''}> <span>${t('px_lend')}</span></label>` : ''}
    <h4>llama-swap</h4><div class="grid2"><label class="fld"><span>${t('enabled')}</span><span class="switch"><input type="checkbox" name="lsEn" ${ls.enabled ? raw('checked') : ''}><i></i></span></label><label class="fld"><span>${t('port')}</span><input type="number" name="lsPort" value="${ls.port}"></label>
      <label class="fld"><span>${t('upstream')}</span><input name="lsUp" value="${ls.upstream || ''}"></label><label class="fld"><span>${t('default_mb')}</span><input type="number" name="lsMb" value="${ls.defaultMB || 6000}"></label></div>
    <div class="faint small mt">${t('llamaswap_note', { port: ls.port, up: ls.upstream })}</div><pre class="code">OPENAI_BASE_URL=http://127.0.0.1:${ls.port}/v1</pre>
    <div class="row"><span class="grow"></span><button class="btn primary sm">${t('save')}</button></div></form>`);
  $('#fPx').onsubmit = (e) => { e.preventDefault(); const el = e.target.elements; saveSettings({ proxy: { ollama: { enabled: el.en.checked, port: Number(el.port.value), borrow: el.borrow ? el.borrow.checked : px.borrow, lend: el.lend ? el.lend.checked : px.lend }, llamaswap: { enabled: el.lsEn.checked, port: Number(el.lsPort.value), upstream: el.lsUp.value.trim(), defaultMB: Number(el.lsMb.value) } } }); };

  set($('#setLook'), html`<div class="form"><div class="row"><h4 class="grow">${t('lang_t')}</h4><div class="seg" id="langSeg">${[['zh-TW', '繁體中文'], ['en', 'English']].map(([k, n]) => html`<button type="button" class="${(getLang() === 'en') === (k === 'en') ? 'on' : ''}" data-lang="${k}">${n}</button>`)}</div></div><div data-presets>${styleRow()}${presetRow()}</div><div class="row"><button type="button" class="btn primary" id="lookOpen">${icon('palette')} ${t('lk_open')}</button><span class="muted">${t('lk_open_s')}</span></div>
    <h4>${t('text_size')}</h4><div class="seg" id="sizeSeg">${Object.keys(SIZES).map((k) => html`<button type="button" class="${k === textSize() ? 'on' : ''}" data-size="${k}">${t(`size_${k}`)}</button>`)}</div><div class="row mt"><a class="btn sm" href="#setup">${t('setup_again')}</a></div></div>`);
  $('#langSeg').onclick = (e) => { const l = e.target.closest('[data-lang]')?.dataset.lang; if (l) speak(l); }; if ($('#outBtn')) $('#outBtn').onclick = signOut;
  $('#setLook [data-presets]').onclick = lookClick; $('#lookOpen').onclick = openLook;
  $('#sizeSeg').querySelectorAll('[data-size]').forEach((b) => { b.onclick = () => { localStorage.setItem('ld-size', b.dataset.size); applySize(); settingsView(); }; });

  pairCard();
  const base = AT ? s.read?.url || location.origin : location.origin; const key = s.read?.token || '';
  const wurl = `${base}/widget?key=${key}`; const jurl = `${base}/api/widget?key=${key}`;
  set($('#setConnect'), html`<div class="form small">
    <div class="muted">${t('connect_note')}</div>
    <label class="fld"><span>${t('read_token')}</span><span class="row"><input id="rtok" type="password" value="${key}" readonly class="grow" aria-label="${t('read_token')}"><button type="button" class="btn sm" id="rtokShow">${t('show')}</button><button type="button" class="btn sm" id="rtokCopy">${t('lk_copy1')}</button></span></label>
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
  static_configs: [{ targets: ['${new URL(base).host}'] }]</pre></details>
    <details><summary>Uptime Kuma</summary><pre class="code">${t('kuma_note')}
${base}/api/widget?key=&lt;read token&gt;
json query: status   ==   ok</pre></details>
    <details><summary>${t('tray')}</summary><pre class="code">node bin/localdeck.js tray</pre><div class="faint">${t('tray_note')}</div></details></div>`);
  $('#rtokCopy').onclick = () => copy(key);
  $('#rtokShow').onclick = () => { const i = $('#rtok'); i.type = i.type === 'password' ? 'text' : 'password'; };

  set($('#setExport'), html`<form id="foSite"><label for="foAddr"><b>${t('fo_addr')}</b></label><div class="row mt-xs"><input id="foAddr" name="site" type="text" inputmode="url" class="grow" value="${S.repo?.own || ''}" placeholder="${S.repo?.from ? t('fo_from', { x: S.repo.from }) : 'https://you.github.io/hub/'}" autocomplete="off" spellcheck="false"><button class="btn sm primary">${t('save')}</button></div><p class="small muted">${t('fo_addr_s')}</p></form><div class="small muted mt">${t('export_note')}</div><div class="row mt"><a class="btn sm" href="${ROOT}/api/export/localdeck.json" target="_blank" rel="noopener" style="text-decoration:none;color:inherit">localdeck.json ↗</a><code class="small faint">localdeck export --out localdeck.json</code></div>`);
}
async function saveSettings(patch) {
  const r = await api('/api/settings', { method: 'POST', body: patch });
  toast(r.ok ? (r.data.restartNeeded ? t('saved_restart') : t('saved')) : `✕ ${r.data.error}`, 5000);
  if (r.ok) loadSettings();
}

window.addEventListener('resize', () => { if (S.view === 'overview' || S.view === 'gpu') history(); if (S.view === 'gpu') reportView(); });
boot();
