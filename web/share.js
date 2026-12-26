// Sending files to a computer. Drag them into the window from anywhere and drop
// them on one of the computers, or pick them on the "Files" tab. They go up in
// pieces, so a break in the connection only pauses them, and sending carries on
// while you look at other pages. Each computer has one folder; the tab shows
// what is in all of them.
import { $, S, html, raw, ago, bytes, dialog, set, toast } from './app.js';
import { AT, ROOT } from './base.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { howBtn } from './guide.js';
import { paint } from './projects.js';
import { kindOf } from './compare.js';
import { at, rowsNow } from './all.js';
import { PC_ICON } from './shared.js';

const W = { d: {}, moves: [], drag: null, hide: 0 }; const Q = []; let seq = 0; const TOUCH = matchMedia('(hover: none)').matches; const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const word = (c, v = {}) => { const k = `sf_e_${String(c || 'failed').replace(/^peer_/, '').replace(/-/g, '_')}`; const s = t(k, v); return s === k ? t('sf_e_failed') : s.includes('{n}') ? s.replace(/[，,].*(?=[。.]$)/, '') : s; };
const hereName = () => AT || S.cfg?.ui?.name || S.st?.host || t('al_here'); const baseOf = (name) => (AT ? ROOT : name === hereName() ? '' : `/at/${encodeURIComponent(name)}`);
const device = () => { const u = navigator.userAgent; return LOCAL ? hereName() : /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'Linux'; };
const ask = async (base, path, body) => { try { const r = await fetch(`${base}/api/share${path}`, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: { 'x-localdeck': '1', ...(body instanceof ArrayBuffer ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {}) }, body: body instanceof ArrayBuffer ? body : body ? JSON.stringify(body) : undefined }); const d = await r.json().catch(() => ({})); return r.ok ? { ok: true, ...d } : { ...d, ok: false, code: r.status === 404 && !d.code ? 'old' : r.status === 401 ? 'login' : d.code || 'failed' }; } catch { return { ok: false, code: 'silent' }; } };

// ---------- going up ----------
// Which computers a file can go to: all of them, or the one that is shown here.
const targets = () => { const me = { name: hereName(), here: true, ok: true, kind: kindOf({ gpu: S.st?.gpu, battery: S.cfg?.battery, mem: S.st?.mem, disks: S.st?.disks }) }; if (AT) return [me]; return [me, ...(S.cfg.linkedTo || []).map((name) => { const p = (S.st?.peers || []).find((x) => x.name === name) || {}; return { name, ok: p.ok !== false, kind: kindOf(rowsNow().find((r) => r.name === name) || p) }; })]; };
export function sendFiles(files, to) { for (const file of files) Q.push({ id: ++seq, file, name: file.name, size: file.size, to, base: baseOf(to), at: 0, state: 'wait', rate: 0 }); dock(); pump(); }
function pump() { for (const to of new Set(Q.map((x) => x.to))) { if (Q.some((x) => x.to === to && x.state === 'going')) continue; const x = Q.find((y) => y.to === to && y.state === 'wait'); if (x) { x.state = 'going'; awake(); dock(); go(x).catch(() => ({ code: 'failed' })).then((r) => { x.state = r.ok ? 'done' : r.code === 'stopped' ? 'stopped' : 'failed'; x.code = r.code; x.v = r.max || r.left ? { n: bytes(r.max || r.left) } : {}; dock(); pump(); if (r.ok && S.view === 'all') filesLoad(x.to); }); } } }
const LOST = ['silent', 'peer_silent', 'failed', 'busy', 'place'];
async function go(x) {
  const f = x.file; const me = { name: f.name, size: f.size, mark: `${f.name}|${f.size}|${f.lastModified}`, from: device() }; let n = 1048576; let bad = 0; let r = null; let id = null;
  for (;;) {
    if (x.off) { if (id) await ask(x.base, '/drop', { id }); return { code: 'stopped' }; }
    if (!r) { r = await ask(x.base, '/begin', me); if (!r.ok) { if (!LOST.includes(r.code) || ++bad > 7) return r; r = null; x.slow = true; dock(); await nap(bad); continue; } id = r.id; } x.at = r.at; x.slow = false; dock(); if (r.done) return r;
    let b; try { b = await f.slice(r.at, r.at + Math.min(n, r.piece || 8388608)).arrayBuffer(); } catch { return { code: 'unread' }; } if (!b.byteLength) return { code: 'unread' };
    const from = performance.now(); const y = await ask(x.base, `/add/${id}?at=${r.at}`, b); const ms = performance.now() - from;
    if (y.ok) { bad = 0; x.rate = x.rate ? x.rate * 0.7 + (b.byteLength / ms) * 0.3 : b.byteLength / ms; if (ms < 700) n = Math.min(8388608, n * 2); else if (ms > 4000) n = Math.max(262144, n / 2); r = y; } else if (y.code === 'place') r = { ...r, at: y.at }; else { if (y.code === 'gone') id = null; if (![...LOST, 'gone'].includes(y.code) || ++bad > 7) return y; r = null; x.slow = true; dock(); await nap(bad); }
  }
}
const nap = (n) => new Promise((ok) => setTimeout(ok, Math.min(20000, 600 * 2 ** n))); const busy = () => Q.some((x) => ['wait', 'going'].includes(x.state));
let lock = null; async function awake() { try { lock ||= await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { /* not allowed here */ } }
addEventListener('beforeunload', (e) => { if (busy()) e.preventDefault(); });

// The small panel in the corner, on every page while something is on its way.
function dock() {
  const l = [...Q.map((x) => ({ ...x, mine: true })), ...W.moves.filter((m) => !m.end || Date.now() - m.end < 60000)]; let el = $('#ship'); clearTimeout(W.hide); if (!l.length) { el?.remove(); return; }
  if (!el) { el = document.createElement('aside'); el.id = 'ship'; el.className = 'ship'; el.setAttribute('aria-label', t('sf_t')); document.body.append(el); el.onclick = dockClick; } const live = l.filter((x) => ['wait', 'going'].includes(x.state)); if (!live.length) { lock?.release?.(); lock = null; }
  const line = (x) => { const p = x.size ? Math.min(100, x.at / x.size * 100) : x.state === 'done' ? 100 : 0; const say = x.state === 'going' ? (x.slow ? t('sf_again') : `${Math.floor(p)}%${x.rate ? ` · ${bytes(x.rate * 1000)}/s` : ''}`) : x.state === 'wait' ? t('sf_wait') : x.state === 'done' ? t('sf_done') : x.state === 'stopped' ? t('sf_stopped') : word(x.code, x.v); return html`<div class="shp-r ${x.state}"><div class="grow"><b class="ellipsis" title="${x.name}">${x.name}</b><span>${x.mine ? '' : `${x.from} `}→ ${x.to} · ${say}</span>${x.state === 'going' ? html`<i class="shp-b"><i style="width:${p.toFixed(1)}%"></i></i>` : ''}</div>${x.state === 'failed' && x.mine ? html`<button type="button" class="btn sm" data-spagain="${x.id}">${t('sf_retry')}</button>` : ''}<button type="button" class="x" data-spstop="${x.id}" ${x.mine ? '' : raw('data-move')} aria-label="${t(live.includes(x) ? 'cancel' : 'close')}">✕</button></div>`; };
  set(el, html`<header><b>${live.length ? t('sf_going', { n: live.length }) : t('sf_t')}</b><a class="btn sm" href="${AT ? '/#all/files' : '#all/files'}">${t('sf_see')}</a></header><div class="shp-l">${l.slice(0, 30).map(line)}</div>`);
  if (!live.length && !l.some((x) => x.state === 'failed')) W.hide = setTimeout(() => { Q.length = 0; W.moves = []; dock(); }, 7000);
}
async function dockClick(e) {
  const b = e.target.closest('[data-spstop],[data-spagain]'); if (!b) return; const d = b.dataset; if (d.spagain) { const x = Q.find((y) => y.id === Number(d.spagain)); if (x) { x.state = 'wait'; x.off = false; } dock(); return pump(); }
  if ('move' in d) { await ask('', '/stop', { id: d.spstop }); return movesLoad(); } const i = Q.findIndex((y) => y.id === Number(d.spstop)); const x = Q[i]; if (!x) return; if (x.state === 'going') x.off = true; else Q.splice(i, 1); dock();
}

// ---------- dragging into the window ----------
const kindOfDrag = (e) => { const l = [...(e.dataTransfer?.types || [])]; return W.drag ? 'own' : l.includes('Files') ? 'files' : ''; };
function overlay(on) {
  let el = $('#dropTo'); if (!on) { el?.remove(); return; } if (el) return; const own = W.drag; const l = targets().filter((x) => (own ? x.name !== own.c : !(x.here && LOCAL && targets().length > 1)));
  el = document.createElement('div'); el.id = 'dropTo'; el.className = 'dropto'; set(el, html`<b>${own ? t('sf_drop_own', { x: own.name }) : t(l.length > 1 ? 'sf_drop' : 'sf_drop_one')}</b><div class="dt-l">${l.map((x) => html`<div class="dt-c ${x.ok ? '' : 'off'}" data-dropto="${x.name}">${icon(PC_ICON[x.kind] || 'screen')}<b>${x.name}</b><span>${x.ok ? (x.here ? t('al_here') : t('sf_drop_here')) : t('sf_e_silent')}</span></div>`)}</div>`); document.body.append(el);
}
export function dropBind() {
  if (W.bound) return; W.bound = true; const near = (e) => e.target.closest?.('[data-dropto]'); const own = (e) => e.target.closest?.('input[type=file], dialog');
  addEventListener('dragstart', (e) => { const f = e.target.closest?.('[data-sffile]'); if (!f) return; W.drag = { name: f.dataset.sffile, c: f.dataset.c }; e.dataTransfer.setData('text/plain', f.dataset.sffile); e.dataTransfer.effectAllowed = 'copy'; });
  addEventListener('dragend', () => { W.drag = null; overlay(false); });
  const light = (c) => document.querySelectorAll('.dt-c').forEach((x) => x.classList.toggle('on', x === c));
  addEventListener('dragenter', (e) => { if (!kindOfDrag(e) || own(e) || !S.cfg) return; e.preventDefault(); light(near(e)); setTimeout(() => overlay(true), W.drag ? 60 : 0); });
  addEventListener('dragover', (e) => { if (!kindOfDrag(e) || own(e)) return; e.preventDefault(); const c = near(e); e.dataTransfer.dropEffect = c && !c.classList.contains('off') ? 'copy' : 'none'; light(c); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) overlay(false); });
  addEventListener('drop', async (e) => {
    const k = kindOfDrag(e); if (!k || own(e)) return; e.preventDefault(); const c = near(e); const mine = W.drag; W.drag = null; const items = [...(e.dataTransfer.items || [])].map((x) => x.webkitGetAsEntry?.()); const files = [...e.dataTransfer.files].filter((f, i) => !items[i]?.isDirectory); overlay(false); if (!c || c.classList.contains('off')) return; const to = c.dataset.dropto;
    if (k === 'own') return move(mine.name, mine.c, to); if (items.some((x) => x?.isDirectory)) toast(t('sf_no_dir'), 7000); if (files.length) sendFiles(files, to);
  });
}
async function move(name, from, to) { const r = await ask('', '/send', { name, from, to }); if (!r.ok) return toast(`✕ ${word(r.code)}`, 6000); movesLoad(); }
async function movesLoad() { const r = await ask('', ''); if (!r.ok) return; const was = new Set(W.moves.filter((m) => m.end).map((m) => m.id)); W.moves = r.moves || []; dock(); if ($('#sfBox')) { W.d[hereName()] = r; filesView(); for (const m of W.moves) if (m.end && !was.has(m.id)) filesLoad(m.to); } if (W.moves.some((m) => m.state === 'going')) { clearTimeout(W.mt); W.mt = setTimeout(movesLoad, 1500); } }
// told by the server: something arrived, or a transfer moved on
export function sharePush(x) { if (x.got) { toast(`${t('sf_got', { x: x.got.name })}${x.got.from ? ` · ${x.got.from}` : ''}`, 6000); if ($('#sfBox')) filesLoad(hereName()); } else if (!AT) movesLoad(); }

// ---------- the tab ----------
export const filesSkeleton = () => html`<section class="glass card calm"><p class="muted fbx-i">${t('sf_s')} ${howBtn('files')}</p><div class="wk load" id="sfBox"></div></section>`;
export async function filesLoad(only = '') {
  if (!$('#sfBox')) return; await Promise.all(rowsNow().filter((r) => !only || r.name === only).map(async (r) => { const d = r.ok || r.here ? (S.demo ? await ask('', r.here ? '' : `?of=${encodeURIComponent(r.name)}`) : await ask(at(r), '')) : { ok: false, code: r.code === 'old' ? 'old' : 'silent' }; if (d.ok || !W.d[r.name]?.ok || d.code !== 'silent') W.d[r.name] = d; if (r.here && d.moves) { W.moves = d.moves; if (W.moves.length) dock(); } })); filesView();
}
const ext = (n) => { const m = /\.([a-z0-9]{1,5})$/i.exec(n); return m ? m[1].toUpperCase() : '·'; }; const tint = (n) => { const e = ext(n).toLowerCase(); return /^(jpe?g|png|gif|webp|svg|heic|mp4|mov|mkv|webm|mp3|wav|flac)$/.test(e) ? 'm' : /^(zip|7z|rar|gz|tar|iso|exe|msi|dmg)$/.test(e) ? 'z' : /^(pdf|docx?|pptx?|xlsx?|md|txt|csv)$/.test(e) ? 'd' : ''; };
export function filesView() {
  const el = $('#sfBox'); if (!el) return; const rows = rowsNow(); if (!rows.length) return; paint(el, rows.map((r) => {
    const d = W.d[r.name]; const can = d?.ok && d.on !== false; const others = rows.filter((x) => x.name !== r.name && W.d[x.name]?.ok && W.d[x.name].on !== false); const more = d?.ok ? d.n - 8 : 0;
    return html`<section class="wk-c fbx ${can || !d ? '' : 'off'}"><h3>${icon(PC_ICON[kindOf(r)])}<b class="ellipsis">${r.name}</b><span>${r.here ? t('al_here') : ''}</span></h3>
      ${!d ? '' : !d.ok ? html`<p class="muted">${word(d.code)}</p>` : !can ? html`<p class="muted">${t('sf_e_off')}</p>` : html`<label class="fbx-d"><input type="file" multiple data-sfpick="${r.name}" aria-label="${t('sf_pick', { x: r.name })}">${icon('up')}<b>${t(TOUCH ? 'sf_tap' : 'sf_drop_col')}</b>${TOUCH ? '' : html`<small>${t('sf_or')}</small>`}</label>
      ${d.coming.filter((c) => c.size).map((c) => html`<div class="fbx-f half"><i>${ext(c.name)}</i><div class="grow"><b>${c.name}</b><small>${t('sf_half', { n: Math.floor(c.at / c.size * 100) })}${c.from ? ` · ${c.from}` : ''}</small></div><button type="button" class="x" data-sfdrop="${c.id}" data-c="${r.name}" title="${t('remove')}" aria-label="${t('remove')}">✕</button></div>`)}
      ${d.files.length ? d.files.slice(0, W.all === r.name ? 100 : 8).map((f) => html`<div class="fbx-f" draggable="${others.length ? 'true' : 'false'}" data-sffile="${f.name}" data-c="${r.name}"><i class="${tint(f.name)}">${ext(f.name)}</i><div class="grow"><b>${f.name}</b><small>${bytes(f.size)} · ${f.from ? `${t('sf_from', { x: f.from })} · ` : ''}${ago(f.at)}</small></div><a class="btn sm" href="${at(r)}/api/share/file?name=${encodeURIComponent(f.name)}" download title="${t('sf_get')}" aria-label="${t('sf_get')}">${icon('down')}</a>${others.length ? html`<button type="button" class="btn sm" data-sfsend="${f.name}" data-c="${r.name}">${t('sf_send')}</button>` : ''}<button type="button" class="x" data-sfdel="${f.name}" data-c="${r.name}" title="${t('remove')}" aria-label="${t('remove')}">${icon('trash')}</button></div>`) : html`<p class="muted fbx-n">${t('sf_none')}</p>`}
      ${more > 0 && W.all !== r.name ? html`<button type="button" class="btn sm" data-sfall="${r.name}">${t('and_more', { n: more })}</button>` : ''}
      <footer class="fbx-w"><span title="${d.dir}">${icon('folder')} ${d.dir}</span><span>${t('sf_room', { x: bytes(d.left) })}</span>${r.here && d.local ? html`<button type="button" class="btn sm" data-sfopen>${t('sf_open')}</button>` : ''}<button type="button" class="btn sm" data-sfwhere="${r.name}">${t('sf_where')}</button></footer>`}</section>`; }));
}
export const SHARE = '[data-sfdel],[data-sfsend],[data-sfdrop],[data-sfopen],[data-sfwhere],[data-sfall],a[download]';
export async function shareClick(b, e) {
  const d = b.dataset; const r = rowsNow().find((x) => x.name === (d.c || d.sfwhere)); const base = r ? at(r) : ''; if (b.matches('a')) { if (S.demo) { e.preventDefault(); toast(t('link_demo')); } return; } if (d.sfall) { W.all = d.sfall; return filesView(); } if (S.demo) return toast(t('link_demo'));
  if ('sfopen' in d) { const x = await ask('', '/open', {}); return x.ok ? undefined : toast(`✕ ${word(x.code)}`, 6000); }
  if (d.sfdrop) { await ask(base, '/drop', { id: d.sfdrop }); return filesLoad(r.name); }
  if (d.sfdel) { if (!await dialog(html`<h3>${t('sf_del_q')}</h3><p><b>${d.sfdel}</b></p><p class="muted">${t('sf_del_s', { x: r.name })}</p>`, [{ label: t('cancel'), value: false }, { label: t('sf_del'), value: true, cls: 'danger' }])) return; const x = await ask(base, '/remove', { name: d.sfdel }); toast(x.ok ? `✓ ${t('sf_deled')}` : `✕ ${word(x.code)}`, 6000); return filesLoad(r.name); }
  if (d.sfsend) { const l = rowsNow().filter((x) => x.name !== r.name && W.d[x.name]?.ok && W.d[x.name].on !== false); const to = await dialog(html`<h3>${t('sf_send_q')}</h3><p><b>${d.sfsend}</b></p>`, [{ label: t('cancel'), value: null }, ...l.map((x) => ({ label: x.name, value: x.name, cls: 'primary' }))]); if (to) move(d.sfsend, r.name, to); return; }
  if (d.sfwhere) { let dir = W.d[r.name].dir; const yes = dialog(html`<h3>${t('sf_where_t', { x: r.name })}</h3><p class="muted">${t('sf_where_s')}</p><label class="fld"><input id="sfDir" value="${dir}" spellcheck="false" autocomplete="off" aria-label="${t('sf_where')}"></label>`, [{ label: t('cancel'), value: false }, { label: t('save'), value: true, cls: 'primary' }]); $('#sfDir').oninput = (ev) => { dir = ev.target.value; }; if (!await yes) return; const x = await ask(base, '/folder', { dir }); toast(x.ok ? `✓ ${t('saved')}` : `✕ ${word(x.code)}`, 7000); filesLoad(r.name); }
}
export function filesBind() { const el = $('#sfBox'); if (!el) return; el.onchange = (e) => { const i = e.target; if (!i.dataset.sfpick || !i.files.length) return; if (S.demo) toast(t('link_demo')); else sendFiles([...i.files], i.dataset.sfpick); i.value = ''; }; filesView(); filesLoad(); }
