// Several computers: the switcher at the top left, the card on the overview and
// the list in Settings. Switching shows the other LocalDeck whole, on the same
// page and at the same address: /at/<name>/ here leads to it (server/via.js).
// The menu always lists what the computer at this address knows, so the way
// back is there too.
import { $, S, html, set, api, gb, pill, toast, dialog, loadSettings } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { howBtn } from './guide.js';
import { AT } from './base.js';

const why = (p) => (p.code ? t(p.code === 'rejected' && p.linked ? 'peer_ended' : `peer_${p.code}`, { x: p.error }) : p.error || t('peer_wait'));
const facts = (p) => [p.gpu ? `${t('vram')} ${gb(p.gpu.usedMB)} / ${gb(p.gpu.totalMB)}` : '', `CPU ${p.cpuPct ?? '–'}%`, p.services.total ? `${t('services')} ${p.services.up}/${p.services.total}` : '', p.services.down.length ? `${t('down')}: ${p.services.down.join(', ')}` : ''].filter(Boolean).join(' · ');
const mood = (p) => (p.ok == null ? 'idle' : !p.ok ? 'critical' : p.services.down.length || p.alerts ? 'warning' : 'good');
const hereName = () => AT || S.cfg?.ui?.name || S.st?.host || '';
// Asked at this address itself, also while it shows another computer.
const root = async (path, body) => { const r = await fetch(path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'x-localdeck': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) }; };
// Which page to open over there: the one about all of them is only here.
const pageThere = () => (S.view === 'all' ? 'overview' : S.view);
const trim = (u) => String(u || '').replace(/\/+$/, '');

let going = false;
// `name` as this page's list has it. Shown through another computer, the list
// there may use other names, so the address decides.
export async function goTo(name) {
  if (going) return; if (S.demo) return toast(t('link_demo'));
  going = true; toast(t('sw_going', { x: name }), 8000); const page = pageThere(); const p = (S.st?.peers || []).find((x) => x.name === name);
  try {
    let to = name;
    if (AT) { const h = (await root('/api/peers/here')).data; const same = h.peers?.find((x) => trim(x.url) === trim(p?.url)); if ((p && h.url && trim(p.url) === trim(h.url)) || (!same && name === h.name)) { location.href = `/#${page}`; return; } if (same) to = same.name; }
    const r = await root('/api/peers/go', { name: to, page });
    if (r.ok) { location.href = r.data.url; return; }
    going = false; if (r.status === 401) { location.href = '/'; return; } if (r.data.code === 'link_first') return first(p || { name }); toast(`✕ ${t(r.data.code || 'peer_silent')}`, 7000);
  } catch { toast(`✕ ${t('peer_silent')}`, 6000); } finally { setTimeout(() => { going = false; }, 3000); }
}
async function first(p) {
  const x = await dialog(html`<h3>${t('link_first', { x: p.name })}</h3><p class="muted">${t('link_note')}</p>`, [{ label: t('cancel'), value: null }, ...(p.url ? [{ label: t('sw_tab'), value: 'tab' }] : []), { label: t('link_do'), value: 'link', cls: 'primary' }]);
  if (x === 'tab') window.open(p.url, '_blank', 'noopener'); if (x === 'link') joinKnown({ ...p, state: { full: p.full } });
}
// Sent back here because the other one could not be shown.
export function cameBack() { const m = location.search.match(/[?&]away=([a-z_]{3,20})/); if (!m) return; history.replaceState(null, '', location.pathname + location.hash); const s = t(m[1]); toast(`✕ ${s === m[1] ? t('peer_silent') : s}`, 8000); }

// ---------- top left ----------
export function hostBox() {
  const b = $('#hostBtn'); if (!b) return; const many = Boolean(AT || S.st?.peers?.length);
  b.closest('.brand').classList.toggle('many', many); if (hereName()) set($('#hostName'), hereName());
}
export function hostBind() {
  const b = $('#hostBtn'); const m = $('#hostMenu'); if (!b) return;
  const row = (o) => (o.on ? html`<div class="hm-i on" aria-current="true"><i class="hm-d good"></i><span class="grow"><b>${o.name}</b><small>${t('sw_now')}</small></span>${icon('check')}</div>`
    : html`<button type="button" class="hm-i" data-to="${o.to}"><i class="hm-d ${o.mood}"></i><span class="grow"><b>${o.name}</b><small>${o.note}</small></span><span aria-hidden="true">→</span></button>`);
  const draw = (h) => {
    const list = h.peers || []; set(m, html`<div class="hm-h">${t('sw_title')}</div>${S.cfg?.linked ? html`<a class="hm-i" href="${AT ? '/' : ''}#all" data-all>${icon('list')}<span class="grow"><b>${t('all_t')}</b><small>${t('all_note')}</small></span></a>` : ''}
      ${row(AT ? { name: h.name, to: '', mood: 'good', note: t('sw_home') } : { on: true, name: hereName() })}
      ${list.map((p) => row(p.name === AT ? { on: true, name: p.name } : { name: p.name, to: p.name, mood: mood(p), note: p.ok ? facts(p) : why(p) }))}
      ${AT ? '' : html`<a class="hm-i hm-a" href="#settings" data-machines>＋ ${t('sw_add')}</a>`}`);
  };
  const show = async (on) => {
    m.hidden = !on; b.setAttribute('aria-expanded', String(on)); if (!on) return;
    draw(AT ? { name: '…', peers: [{ name: AT }] } : { peers: S.st?.peers }); if (AT) { const r = await root('/api/peers/here').catch(() => null); if (r?.status === 401) location.href = '/'; if (r?.ok) draw(r.data); }
    m.querySelector('[data-all], [data-to], [data-machines]')?.focus({ preventScroll: true });
  };
  const leave = (to) => { if (!to) location.href = `/#${pageThere()}`; else if (!AT) goTo(to); else root('/api/peers/go', { name: to, page: pageThere() }).then((r) => { if (r.ok) location.href = r.data.url; else toast(`✕ ${t(r.data.code || 'peer_silent')}`, 7000); }); };
  b.onclick = (e) => { e.stopPropagation(); show(m.hidden); };
  m.onclick = (e) => { const g = e.target.closest('[data-to]'); const a = e.target.closest('[data-machines]'); if (g || a || e.target.closest('[data-all]')) show(false); if (g) leave(g.dataset.to); if (a) openMachines(); };
  m.onkeydown = (e) => { const all = [...m.querySelectorAll('[data-all], [data-to], [data-machines]')]; const i = all.indexOf(document.activeElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); } };
  shut = () => { if (!m.hidden) show(false); };
}
let shut = () => {};
document.addEventListener('click', (e) => { if (!e.target.closest?.('#hostMenu')) shut(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#hostMenu')?.hidden === false) { shut(); $('#hostBtn')?.focus(); } });
function openMachines() { setTimeout(() => { const d = document.querySelector('[data-fold="set-peers"]'); if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, 350); }

// ---------- overview ----------
export function machines() {
  const el = $('#peersBox'); if (!el) return; const peers = S.st.peers || [];
  $('#peersCard')?.toggleAttribute('hidden', !peers.length); if ($('#allLink')) $('#allLink').hidden = !S.cfg.linked || Boolean(AT); if (!peers.length) return;
  set(el, peers.map((p) => html`<div class="it"><div class="grow"><div class="name">${p.name}</div><div class="faint small num">${p.ok ? facts(p) : why(p)}</div></div>
    ${p.ok ? pill(mood(p), t(p.services.down.length ? 'needs_look' : 'up')) : pill(mood(p), t(p.ok == null ? 'peer_wait' : 'unreachable'))}<button class="btn sm" data-go="${p.name}">${t('sw_go')}</button></div>`));
  el.onclick = (e) => { const g = e.target.closest('[data-go]'); if (g) goTo(g.dataset.go); };
}

// ---------- settings ----------
const how = (p) => (!p.state ? t('peer_wait') : !p.state.ok ? why({ ...p.state, linked: p.linked }) : p.linked ? t(p.back ? 'peer_both' : 'peer_half', { x: p.name }) : t(p.state.full ? 'peer_full' : 'peer_read', { x: p.name }));
export function machinesView(s, save) {
  const box = $('#setPeers'); if (!box) return; const peers = s.peers; const input = (i, f, v, ph, type = 'text') => html`<input data-p="${i}" data-f="${f}" value="${v}" placeholder="${ph}" aria-label="${ph}" type="${type}" autocomplete="off">`;
  set(box, html`<div class="form">
    <label class="fld"><span>${t('my_name')}</span><span class="row"><input id="myName" class="grow" value="${s.ui.name}" placeholder="${s.ui.host}" maxlength="40" autocomplete="off"><button type="button" class="btn sm" id="myNameSave">${t('save')}</button></span></label>
    <div class="ms">${peers.map((p, i) => html`<div class="mc"><div class="row"><b class="mc-n">${p.name}</b>${!p.state ? pill('idle', t('peer_wait')) : p.state.ok ? pill('good', t('peer_ok')) : pill('critical', t('unreachable'))}<span class="grow"></span>
        ${p.linked ? '' : html`<button class="btn sm primary" data-link="${i}">${t('link_do')}</button>`}<button class="btn sm" data-go="${p.name}">${t('sw_go')}</button></div>
      <div class="small muted">${how(p)}</div>
      <details class="mc-e"><summary>${t('peer_edit')}</summary><div class="chrow">${input(i, 'name', p.name, t('name'))}${input(i, 'url', p.url, 'https://other-pc.tailnet.ts.net:8800')}${p.linked ? '' : input(i, 'token', p.token, t('read_token'), 'password')}</div>
        <div class="row mt"><button class="btn sm danger" data-pdel="${i}">${t('remove')}</button><span class="grow"></span><button class="btn sm" data-psave>${t('save')}</button></div></details></div>`)}</div>
    <form class="ma" id="linkForm"><h4>${t('link_title')} ${howBtn('link')}</h4><ol class="small muted"><li>${t('link_1')}</li><li>${t('link_2')}</li></ol>
      <div class="chrow"><input id="lkUrl" placeholder="other-pc.tailnet.ts.net" aria-label="${t('link_addr')}" autocomplete="off" autocapitalize="off" spellcheck="false" required><input id="lkCode" class="code-in" placeholder="XXXX-XXXX" aria-label="${t('pair_code')}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" required><button class="btn primary" type="submit">${t('link_do')}</button></div>
      <div class="small faint">${t('link_note')}</div></form>
    <details class="mc-e"><summary>${t('peer_only')}</summary><div class="small muted mt">${t('peers_note')}</div><form id="readForm" class="chrow"><input id="rdName" placeholder="${t('name')}" aria-label="${t('name')}" autocomplete="off" required><input id="rdUrl" placeholder="other-pc.tailnet.ts.net" aria-label="URL" autocomplete="off" required><input id="rdTok" type="password" placeholder="${t('read_token')}" aria-label="${t('read_token')}" autocomplete="off" required><button class="btn sm" type="submit">${t('add')}</button></form></details></div>`);
  box.querySelectorAll('[data-p]').forEach((x) => { x.onchange = () => { peers[+x.dataset.p][x.dataset.f] = x.value; }; });
  box.querySelectorAll('[data-psave]').forEach((b) => { b.onclick = () => save({ peers }); });
  box.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => goTo(b.dataset.go); });
  box.querySelectorAll('[data-link]').forEach((b) => { b.onclick = () => joinKnown(peers[+b.dataset.link], b); });
  box.querySelectorAll('[data-pdel]').forEach((b) => { b.onclick = () => drop(peers[+b.dataset.pdel]); });
  $('#myNameSave').onclick = async () => { await save({ ui: { name: $('#myName').value } }); S.cfg.ui = { ...S.cfg.ui, name: $('#myName').value.trim() }; hostBox(); };
  $('#linkForm').onsubmit = (e) => { e.preventDefault(); join({ url: $('#lkUrl').value, code: $('#lkCode').value }, e.target.querySelector('button')); };
  $('#readForm').onsubmit = (e) => { e.preventDefault(); const u = $('#rdUrl').value.trim(); save({ peers: [...peers, { name: $('#rdName').value, url: /^https?:/i.test(u) ? u : `${/\.ts\.net/i.test(u) ? 'https' : 'http'}://${u}${/:\d+$/.test(u) ? '' : ':8800'}`, token: $('#rdTok').value }] }); };
}
// The menu shows a change at once, not at the next reading.
const reread = async () => { const r = await api('/api/peers').catch(() => null); if (r?.ok && S.st) { S.st.peers = r.data; hostBox(); } };
async function join(body, b) {
  if (b) { b.disabled = true; b.textContent = t('link_busy'); }
  const r = await api('/api/peers/link', { method: 'POST', body }).catch(() => null); if (!r) return;
  if (!r.ok) { if (b) { b.disabled = false; b.textContent = t('link_do'); } return dialog(html`<h3>${t('link_failed')}</h3><p class="muted">${t(r.data.code || 'link_silent')}</p>`, [{ label: t('ok'), value: true }]); }
  loadSettings(); reread(); S.cfg.linked = true;
  if (await dialog(html`<h3>${t('link_done', { x: r.data.name })}</h3><p class="muted">${t(r.data.back ? 'link_done_both' : 'link_done_half', { x: r.data.name })}</p>`, [{ label: t('close'), value: false }, { label: t('sw_go'), value: true, cls: 'primary' }])) goTo(r.data.name);
}
// Already on the list. With its login token here one click is enough; otherwise a code from over there.
async function joinKnown(p, b) {
  const yes = p.state?.full; const said = dialog(html`<h3>${t('link_ask', { x: p.name })}</h3><p class="muted">${t('link_note')}</p>${yes ? '' : html`<label class="fld"><span>${t('link_code_from', { x: p.name })}</span><input id="lkCode2" class="code-in" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24"></label>`}`, [{ label: t('cancel'), value: false }, { label: t('link_do'), value: true, cls: 'primary' }]);
  let code = ''; const c = $('#lkCode2'); if (c) { c.oninput = () => { code = c.value; }; c.focus(); }
  if (await said && (yes || code.trim())) join({ name: p.name, code }, b);
}
async function drop(p) {
  if (!await dialog(html`<h3>${t('peer_drop', { x: p.name })}</h3><p class="muted">${t(p.linked ? 'peer_drop_both' : 'peer_drop_one', { x: p.name })}</p>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }])) return;
  const r = await api('/api/peers/remove', { method: 'POST', body: { name: p.name } }); toast(r.ok ? t('saved') : `✕ ${r.data.error}`); loadSettings(); reread();
}
