// Several computers: the switcher at the top left, the card on the overview and
// the list in Settings. Switching opens the other LocalDeck itself, on the same
// page; linked computers sign the browser in on the way.
import { $, S, html, set, api, gb, pill, toast, dialog, loadSettings } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';

const why = (p) => (p.code ? t(p.code === 'rejected' && p.linked ? 'peer_ended' : `peer_${p.code}`, { x: p.error }) : p.error || t('peer_wait'));
const facts = (p) => [p.gpu ? `${t('vram')} ${gb(p.gpu.usedMB)} / ${gb(p.gpu.totalMB)}` : '', `CPU ${p.cpuPct ?? '–'}%`, p.services.total ? `${t('services')} ${p.services.up}/${p.services.total}` : '', p.services.down.length ? `${t('down')}: ${p.services.down.join(', ')}` : ''].filter(Boolean).join(' · ');
const mood = (p) => (p.ok == null ? 'idle' : !p.ok ? 'critical' : p.services.down.length || p.alerts ? 'warning' : 'good');
export const hereName = () => S.cfg?.ui?.name || S.st?.host || '';

let going = false;
export async function goTo(name) {
  if (going) return; if (S.demo) return toast(t('link_demo'));
  going = true; toast(t('sw_going', { x: name }), 8000);
  try {
    const r = await api('/api/peers/go', { method: 'POST', body: { name, page: S.view } });
    if (r.ok) { location.href = r.data.url; setTimeout(() => { going = false; }, 6000); return; }
    toast(`✕ ${t(r.data.code || 'peer_silent')}`, 6000);
  } catch { /* the sign-in page is showing */ }
  going = false;
}

// ---------- top left ----------
export function hostBox() {
  const b = $('#hostBtn'); if (!b) return; const many = Boolean(S.st?.peers?.length);
  b.closest('.brand').classList.toggle('many', many); if (S.st) set($('#hostName'), hereName());
}
export function hostBind() {
  const b = $('#hostBtn'); const m = $('#hostMenu'); if (!b) return;
  const show = (on) => {
    if (on) set(m, html`<div class="hm-h">${t('sw_title')}</div>
      <div class="hm-i on" aria-current="true"><i class="hm-d good"></i><span class="grow"><b>${hereName()}</b><small>${t('sw_now')}</small></span>${icon('check')}</div>
      ${(S.st?.peers || []).map((p) => html`<button type="button" class="hm-i" data-go="${p.name}"><i class="hm-d ${mood(p)}"></i><span class="grow"><b>${p.name}</b><small>${p.ok ? facts(p) : why(p)}</small></span><span aria-hidden="true">→</span></button>`)}
      <a class="hm-i hm-a" href="#settings" data-machines>＋ ${t('sw_add')}</a>`);
    m.hidden = !on; b.setAttribute('aria-expanded', String(on)); if (on) m.querySelector('[data-go], [data-machines]')?.focus({ preventScroll: true });
  };
  b.onclick = (e) => { e.stopPropagation(); show(m.hidden); };
  m.onclick = (e) => { const g = e.target.closest('[data-go]'); const a = e.target.closest('[data-machines]'); if (g || a) show(false); if (g) goTo(g.dataset.go); if (a) openMachines(); };
  m.onkeydown = (e) => { const all = [...m.querySelectorAll('[data-go], [data-machines]')]; const i = all.indexOf(document.activeElement); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); } };
  shut = () => { if (!m.hidden) show(false); };
}
let shut = () => {};
document.addEventListener('click', (e) => { if (!e.target.closest?.('#hostMenu')) shut(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#hostMenu')?.hidden === false) { shut(); $('#hostBtn')?.focus(); } });
function openMachines() { setTimeout(() => { const d = document.querySelector('[data-fold="set-peers"]'); if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, 350); }

// ---------- overview ----------
export function machines() {
  const el = $('#peersBox'); if (!el) return; const peers = S.st.peers || [];
  $('#peersCard')?.toggleAttribute('hidden', !peers.length); if (!peers.length) return;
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
    <form class="ma" id="linkForm"><h4>${t('link_title')}</h4><ol class="small muted"><li>${t('link_1')}</li><li>${t('link_2')}</li></ol>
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
  loadSettings(); reread();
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
