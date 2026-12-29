// Sending files to a computer. Drag them into the window from anywhere and drop
// them on one of the computers, or pick them on the "Files" tab: they land on
// its desktop (or in the folder it uses). They go up in pieces, so a break in
// the connection only pauses them, and sending carries on while you look at
// other pages. The computer this page is open on is never offered: what is
// dragged from there is there already.
import { $, S, html, raw, ago, bytes, dialog, set, toast } from './app.js';
import { AT } from './base.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { howBtn } from './guide.js';
import { paint } from './projects.js';
import { kindOf } from './compare.js';
import { rowsNow } from './all.js';
import { PC_ICON } from './shared.js';

const W = { d: {}, came: [], hide: 0, root: '', you: null, here: false }; const Q = []; let seq = 0; const TOUCH = matchMedia('(hover: none)').matches;
const word = (c, v = {}) => { const k = `sf_e_${String(c || 'failed').replace(/^peer_/, '').replace(/-/g, '_')}`; const s = t(k, v); return s === k ? t('sf_e_failed') : s.includes('{n}') ? s.replace(/[，,].*(?=[。.]$)/, '') : s; };
// root: the computer whose address this is; the others are reached through it
const root = () => W.root || (AT ? '' : S.cfg?.ui?.name || S.st?.host || ''); const baseOf = (name) => (name === root() || (!AT && !(S.cfg.linkedTo || []).includes(name)) ? '' : `/at/${encodeURIComponent(name)}`);
const spotOf = (x) => (x === 'desktop' || x === 'downloads' ? t(`sf_spot_${x}`) : t('sf_spot_x', { x: x || '' }));
const device = () => { const u = navigator.userAgent; return W.you || (/iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'Linux'); };
const ask = async (base, path, body) => { try { const r = await fetch(`${base}/api/share${path}`, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: { 'x-localdeck': '1', ...(body instanceof ArrayBuffer ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {}) }, body: body instanceof ArrayBuffer ? body : body ? JSON.stringify(body) : undefined }); const d = await r.json().catch(() => ({})); return r.ok ? { ok: true, ...d } : { ...d, ok: false, code: r.status === 404 && !d.code ? 'old' : r.status === 401 ? 'login' : d.code || 'failed' }; } catch { return { ok: false, code: 'silent' }; } };
// which computer this page is open on
let learning = null; const learn = () => (W.you !== null ? null : (learning ||= ask('', '').then((d) => { if (d.ok) know(d); learning = null; })));
function know(d) { W.you = d.you || ''; W.here = Boolean(d.here); W.root = d.name || W.root; if (W.root) W.d[W.root] = d; }

// ---------- going up ----------
const targets = () => { const row = (name) => { const p = (S.st?.peers || []).find((x) => x.name === name) || {}; const me = !AT && name === root(); return { name, ok: me || AT || p.ok !== false, spot: W.d[name]?.spot, kind: me ? kindOf({ gpu: S.st?.gpu, battery: S.cfg?.battery, mem: S.st?.mem, disks: S.st?.disks }) : kindOf(rowsNow().find((r) => r.name === name) || p) }; }; return [...new Set(AT ? [AT, W.root] : [root(), ...(S.cfg.linkedTo || [])])].filter((n) => n && n !== W.you).map(row); };
export function sendFiles(files, to) { for (const file of files) Q.push({ id: ++seq, file, name: file.name, size: file.size, to, base: baseOf(to), at: 0, state: 'wait', rate: 0 }); dock(); pump(); }
function pump() { for (const to of new Set(Q.map((x) => x.to))) { if (Q.some((x) => x.to === to && x.state === 'going')) continue; const x = Q.find((y) => y.to === to && y.state === 'wait'); if (x) { x.state = 'going'; awake(); dock(); go(x).catch(() => ({ code: 'failed' })).then((r) => { x.state = r.ok ? 'done' : r.code === 'stopped' ? 'stopped' : 'failed'; x.code = r.code; x.spot = r.spot; x.v = r.max || r.left ? { n: bytes(r.max || r.left) } : {}; dock(); pump(); if (r.ok && $('#sfBox')) filesLoad(x.to); }); } } }
const LOST = ['silent', 'peer_silent', 'failed', 'busy', 'place'];
async function go(x) {
  await learn(); const f = x.file; const me = { name: f.name, size: f.size, mark: `${f.name}|${f.size}|${f.lastModified}`, from: device() }; let n = 1048576; let bad = 0; let r = null; let id = null;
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

// The small panel in the corner, on every page: what is on its way, and what just came.
function dock() {
  let el = $('#ship'); clearTimeout(W.hide); if (!Q.length && !W.came.length) { el?.remove(); return; }
  if (!el) { el = document.createElement('aside'); el.id = 'ship'; el.className = 'ship'; el.setAttribute('aria-label', t('sf_t')); document.body.append(el); el.onclick = dockClick; } const live = Q.filter((x) => ['wait', 'going'].includes(x.state)); if (!live.length) { lock?.release?.(); lock = null; }
  const line = (x) => { const p = x.size ? Math.min(100, x.at / x.size * 100) : x.state === 'done' ? 100 : 0; const say = x.state === 'going' ? (x.slow ? t('sf_again') : `${Math.floor(p)}%${x.rate ? ` · ${bytes(x.rate * 1000)}/s` : ''}`) : x.state === 'wait' ? t('sf_wait') : x.state === 'done' ? (x.spot ? t('sf_landed', { p: spotOf(x.spot) }) : t('sf_done')) : x.state === 'stopped' ? t('sf_stopped') : word(x.code, x.v); return html`<div class="shp-r ${x.state}">${x.state === 'done' ? html`<i class="shp-ok">${icon('check')}</i>` : ''}<div class="grow"><b class="ellipsis" title="${x.name}">${x.name}</b><span>→ ${x.to} · ${say}</span>${x.state === 'going' ? html`<i class="shp-b"><i style="width:${p.toFixed(1)}%"></i></i>` : ''}</div>${x.state === 'failed' ? html`<button type="button" class="btn sm" data-spagain="${x.id}">${t('sf_retry')}</button>` : ''}<button type="button" class="x" data-spstop="${x.id}" aria-label="${t(live.includes(x) ? 'cancel' : 'close')}">✕</button></div>`; };
  const come = (f) => html`<div class="shp-r got"><i class="shp-ok">${icon('down')}</i><div class="grow"><b class="ellipsis" title="${f.name}">${f.name}</b><span>${t(f.from ? 'sf_came_from' : 'sf_came', { a: f.from, p: spotOf(f.spot) })}</span><div class="row">${opens(f)}</div></div><button type="button" class="x" data-spseen="${f.id}" aria-label="${t('close')}">✕</button></div>`;
  set(el, html`${W.came.length ? html`<header><b>${t('sf_got_n', { n: W.came.length })}</b></header><div class="shp-l">${W.came.slice(0, 6).map(come)}</div>` : ''}${Q.length ? html`<header><b>${live.length ? t('sf_going', { n: live.length }) : t('sf_t')}</b></header><div class="shp-l">${Q.slice(0, 30).map(line)}</div>` : ''}`);
  if (!live.length && !Q.some((x) => x.state === 'failed')) W.hide = setTimeout(() => { Q.length = 0; dock(); }, 9000);
}
const opens = (f) => html`${f.runs ? '' : html`<button type="button" class="btn sm" data-sfrun="file" data-id="${f.id}">${t('sf_openf')}</button>`}<button type="button" class="btn sm" data-sfrun="show" data-id="${f.id}">${t('sf_show')}</button>`;
async function run(d) { if (S.demo) return toast(t('link_demo')); const x = await ask('', '/open', { id: d.id, how: d.sfrun }); if (!x.ok) toast(`✕ ${word(x.code)}`, 6000); }
async function dockClick(e) {
  const b = e.target.closest('[data-spstop],[data-spagain],[data-spseen],[data-sfrun]'); if (!b) return; const d = b.dataset; if (d.sfrun) { await run(d); W.came = W.came.filter((x) => x.id !== d.id); return dock(); } if (d.spseen) { W.came = W.came.filter((x) => x.id !== d.spseen); return dock(); }
  if (d.spagain) { const x = Q.find((y) => y.id === Number(d.spagain)); if (x) { x.state = 'wait'; x.off = false; } dock(); return pump(); } const i = Q.findIndex((y) => y.id === Number(d.spstop)); const x = Q[i]; if (!x) return; if (x.state === 'going') x.off = true; else Q.splice(i, 1); dock();
}

// ---------- dragging into the window ----------
const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
function overlay(on) {
  let el = $('#dropTo'); if (!on) { el?.remove(); return; } const l = targets(); const key = JSON.stringify([l, W.you]); if (el?.dataset.key === key) return;
  if (!el) { el = document.createElement('div'); el.id = 'dropTo'; el.className = 'dropto'; document.body.append(el); el.addEventListener('dragenter', () => {}); Promise.all([learn(), ...l.filter((x) => x.ok && !x.spot).map((x) => ask(baseOf(x.name), '').then((d) => { if (d.ok) W.d[x.name] = d; }))]).then(() => { if ($('#dropTo')) overlay(true); }); } el.dataset.key = key;
  set(el, l.length ? html`<b>${l.length > 1 ? t('sf_drop') : t('sf_drop_one', { x: l[0].name })}</b><div class="dt-l">${l.map((x) => html`<div class="dt-c ${x.ok ? '' : 'off'}" data-dropto="${x.name}">${icon(PC_ICON[x.kind] || 'screen')}<b>${x.name}</b><span>${x.ok ? (x.spot ? t('sf_lands', { p: spotOf(x.spot) }) : t('sf_drop_here')) : t('sf_e_silent')}</span></div>`)}</div><p>${t('sf_drop_off')}</p>` : html`<b>${t('sf_drop_none')}</b><p>${t('sf_drop_none_s')}</p>`);
}
// letting go is quickly done by mistake, and what has arrived cannot be called back
function sure(files, to) {
  const spot = W.d[to]?.spot; const more = files.length - 6; const all = files.reduce((n, f) => n + f.size, 0);
  const said = dialog(html`<h3>${t(files.length > 1 ? 'sf_sure_n' : 'sf_sure', { n: files.length, x: to })}</h3><ul class="sf-l">${files.slice(0, 6).map((f) => html`<li><b class="ellipsis">${f.name}</b><span>${bytes(f.size)}</span></li>`)}${more > 0 ? html`<li><span>${t('sf_sure_more', { n: more, s: bytes(all) })}</span></li>` : ''}</ul>${spot ? html`<p class="muted">${t('sf_lands', { p: spotOf(spot) })}</p>` : ''}`, [{ label: t('cancel'), value: false }, { label: t('sf_send'), value: true, cls: 'primary' }]);
  $('#dlg .primary')?.focus(); return said;
}
export function dropBind() {
  // a picture of the page itself is not a file to send: those are not dragged at all
  let ours = false; if (W.bound) return; W.bound = true; addEventListener('dragstart', (e) => { const el = e.target; ours = true; if (isFiles(e) || el.matches?.('img') || el.querySelector?.('img, .cvr')) { e.preventDefault(); ours = false; } }); for (const k of ['dragend', 'pointerdown', 'pointermove']) addEventListener(k, () => { ours = false; }, { passive: true });
  if (S.cfg?.linked || AT) setTimeout(learn, 2500); /* so the first drag already leaves out the one you sit at */ const near = (e) => e.target.closest?.('[data-dropto]') || null; const own = (e) => ours || e.target.closest?.('input[type=file]:not([data-sfpick])'); const asking = () => document.querySelector('dialog[open]'); /* a file let go on a question goes nowhere */ const light = (c) => document.querySelectorAll('.dt-c').forEach((x) => x.classList.toggle('on', x === c));
  addEventListener('dragenter', (e) => { if (!isFiles(e) || own(e) || !S.cfg) return; e.preventDefault(); if (asking()) return; overlay(true); light(near(e)); });
  addEventListener('dragover', (e) => { if (!isFiles(e) || own(e)) return; e.preventDefault(); const c = near(e); e.dataTransfer.dropEffect = c && !c.classList.contains('off') ? 'copy' : 'none'; light(c); });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) overlay(false); });
  addEventListener('drop', async (e) => {
    if (!isFiles(e) || own(e)) return; e.preventDefault(); const c = near(e); const items = [...(e.dataTransfer.items || [])].map((x) => x.webkitGetAsEntry?.()); const files = [...e.dataTransfer.files].filter((f, i) => !items[i]?.isDirectory); const to = c && !c.classList.contains('off') ? c.dataset.dropto : ''; overlay(false); if (!to) return;
    if (S.demo) return toast(t('link_demo')); if (items.some((x) => x?.isDirectory)) toast(t('sf_no_dir'), 7000); if (files.length && await sure(files, to)) sendFiles(files, to);
  });
}
// told by the server: a file came
export async function sharePush(x) { if (!x.got) return; await learn(); if (!AT && W.here) { W.came = [x.got, ...W.came.filter((f) => f.id !== x.got.id)]; dock(); } else toast(`${t('sf_got', { x: x.got.name })}${x.got.from ? ` · ${x.got.from}` : ''}`, 6000); if ($('#sfBox')) filesLoad(AT || root()); }

// ---------- the tab ----------
export const filesSkeleton = () => html`<section class="glass card calm"><p class="muted fbx-i">${t('sf_s')} ${howBtn('files')}</p><div class="load" id="sfBox"></div></section>`;
export async function filesLoad(only = '') {
  if (!$('#sfBox')) return; await Promise.all(rowsNow().filter((r) => !only || r.name === only).map(async (r) => { const d = r.ok || r.here ? (S.demo ? await ask('', r.here ? '' : `?of=${encodeURIComponent(r.name)}`) : await ask(r.here ? '' : `/at/${encodeURIComponent(r.name)}`, '')) : { ok: false, code: r.code === 'old' ? 'old' : 'silent' }; if (d.ok && r.here) know({ ...d, name: r.name }); if (d.ok || !W.d[r.name]?.ok || d.code !== 'silent') W.d[r.name] = d; })); filesView();
}
const ext = (n) => { const m = /\.([a-z0-9]{1,5})$/i.exec(n); return m ? m[1].toUpperCase() : '·'; }; const tint = (n) => { const e = ext(n).toLowerCase(); return /^(jpe?g|png|gif|webp|svg|heic|mp4|mov|mkv|webm|mp3|wav|flac)$/.test(e) ? 'm' : /^(zip|7z|rar|gz|tar|iso|exe|msi|dmg)$/.test(e) ? 'z' : /^(pdf|docx?|pptx?|xlsx?|md|txt|csv)$/.test(e) ? 'd' : ''; };
export function filesView() {
  const el = $('#sfBox'); if (!el) return; const rows = rowsNow(); if (!rows.length || W.you === null) return; const place = (r, k) => html`<p class="fbx-p">${icon('folder')}<span>${t(k, { x: r.name, p: spotOf(W.d[r.name].spot) })}</span><button type="button" class="linkbtn" data-sfwhere="${r.name}">${t('sf_where')}</button></p>`;
  const tile = (r) => { const d = W.d[r.name]; const can = d?.ok && d.on !== false; return html`<div class="fbx-t ${can || !d ? '' : 'off'}"><label class="fbx-d">${can ? html`<input type="file" multiple data-sfpick="${r.name}" aria-label="${t('sf_pick', { x: r.name })}">` : ''}${icon(PC_ICON[kindOf(r)])}<b>${r.name}</b><small>${!d ? '…' : can ? t(TOUCH ? 'sf_tap' : 'sf_drop_col') : d.ok ? t('sf_e_off') : word(d.code)}</small></label>${can && d.spot ? place(r, 'sf_lands') : ''}</div>`; };
  const mine = rows.find((r) => r.name === W.you); const l = rows.flatMap((r) => (W.d[r.name]?.got || []).map((f) => ({ ...f, r }))).sort((a, b) => b.at - a.at); const half = rows.flatMap((r) => (W.d[r.name]?.coming || []).filter((c) => c.size && !Q.some((q) => q.state === 'going' && q.name === c.name)).map((c) => ({ ...c, r })));
  const line = (f) => { const at = f.r.name === W.you; return html`<div class="fbx-f ${f.there ? '' : 'gone'}"><i class="${tint(f.name)}">${ext(f.name)}</i><div class="grow"><b>${f.name}</b><small>${f.from ? `${f.from} → ` : '→ '}${f.r.name} · ${f.there ? spotOf(f.spot) : t('sf_moved')} · ${bytes(f.size)} · ${ago(f.at)}</small></div>${!f.there ? '' : at ? (W.d[f.r.name].here ? opens(f) : '') : html`<a class="btn sm" href="${f.r.here ? '' : `/at/${encodeURIComponent(f.r.name)}`}/api/share/file?id=${f.id}" download>${icon('down')} ${t('sf_get')}</a>`}<button type="button" class="x" data-sfforget="${f.id}" data-c="${f.r.name}" title="${t('sf_forget')}" aria-label="${t('sf_forget')}">✕</button></div>`; };
  paint(el, html`<div class="fbx-a"><div class="fbx-s">${rows.filter((r) => r.name !== W.you).map(tile)}</div>${mine && W.d[mine.name]?.ok && W.d[mine.name].spot ? place(mine, 'sf_mine') : ''}</div>
    <div class="fbx-b"><h3 class="fbx-h">${t('sf_log')}</h3><div class="fbx-l">${half.map((c) => html`<div class="fbx-f half"><i>${ext(c.name)}</i><div class="grow"><b>${c.name}</b><small>${c.from ? `${c.from} → ` : '→ '}${c.r.name} · ${t('sf_half', { n: Math.floor(c.at / c.size * 100) })}</small></div><button type="button" class="x" data-sfdrop="${c.id}" data-c="${c.r.name}" title="${t('sf_give_up')}" aria-label="${t('sf_give_up')}">✕</button></div>`)}${l.slice(0, W.all ? 200 : 10).map(line)}${!l.length && !half.length ? html`<p class="muted">${t('sf_log_none')}</p>` : ''}${l.length > 10 && !W.all ? html`<button type="button" class="btn sm mt" data-sfall>${t('and_more', { n: l.length - 10 })}</button>` : ''}</div></div>`);
}
export const SHARE = '[data-sfrun],[data-sfdrop],[data-sfforget],[data-sfwhere],[data-sfall],a[download]';
export async function shareClick(b, e) {
  const d = b.dataset; if ('sfall' in d) { W.all = true; return filesView(); } if (S.demo) { e.preventDefault(); return toast(t('link_demo')); } if (b.matches('a')) return; if (d.sfrun) return run(d);
  const r = rowsNow().find((x) => x.name === (d.c || d.sfwhere)); if (!r) return; const base = r.here ? '' : `/at/${encodeURIComponent(r.name)}`; if (d.sfdrop) { await ask(base, '/drop', { id: d.sfdrop }); return filesLoad(r.name); } if (d.sfforget) { await ask(base, '/forget', { id: d.sfforget }); return filesLoad(r.name); } return where(r, base);
}
// Where one computer puts what it is sent.
async function where(r, base) {
  const d = W.d[r.name]; let pick = ['desktop', 'downloads'].includes(d.spot) ? d.spot : 'other'; let dir = pick === 'other' ? d.dir : ''; const l = ['desktop', 'downloads'].filter((k) => d.usual?.[k]);
  const yes = dialog(html`<h3>${t('sf_where_t', { x: r.name })}</h3><p class="muted">${t('sf_where_s')}</p><div class="fbx-o">${[...l, 'other'].map((k) => html`<label class="fbx-r"><input type="radio" name="sfSpot" value="${k}" ${k === pick ? raw('checked') : ''}><span>${k === 'other' ? t('sf_spot_other') : t(`sf_spot_${k}`)}</span></label>`)}</div><label class="fld" id="sfDirF" ${pick === 'other' ? '' : raw('hidden')}><input id="sfDir" value="${dir}" placeholder="${d.dir}" spellcheck="false" autocomplete="off" aria-label="${t('sf_spot_other')}"></label>`, [{ label: t('cancel'), value: false }, { label: t('save'), value: true, cls: 'primary' }]);
  document.querySelectorAll('[name=sfSpot]').forEach((i) => { i.onchange = () => { pick = i.value; $('#sfDirF').hidden = pick !== 'other'; if (pick === 'other') $('#sfDir').focus(); }; }); $('#sfDir').oninput = (ev) => { dir = ev.target.value; };
  if (!await yes) return; const x = await ask(base, '/folder', { dir: pick === 'other' ? dir.trim() || d.dir : pick }); toast(x.ok ? `✓ ${t('saved')}` : `✕ ${word(x.code)}`, 7000); filesLoad(r.name);
}
export function filesBind() { const el = $('#sfBox'); if (!el) return; el.onchange = (e) => { const i = e.target; if (!i.dataset.sfpick || !i.files.length) return; if (S.demo) toast(t('link_demo')); else sendFiles([...i.files], i.dataset.sfpick); i.value = ''; }; filesView(); filesLoad(); }
