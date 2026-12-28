// Models, AI and Upkeep. Models: a list by owner, and one model at a time on the
// right with a picture of whether it fits. AI: a table of projects by provider.
// Upkeep: a short list of checks next to a readable history.
import { t, getLang } from './i18n.js';
import { $, S, html, raw, gb, ago, pill, toast, api, dialog, svcName, curGpu, bytes, PROVIDER_LABEL, bindKeys, keyButtons, keyState, loadModels } from './app.js';
import { fold } from './pages.js';
import { fitCell } from './features.js';
import { icon, ROLE_ICON } from './icons.js';
import { handOver } from './agents.js';
import { homeOf, modelTag, paint } from './projects.js';
import { shortModel, story } from './story.js';
import { rig } from './scene.js';
import { skyline } from './pictures.js';

const listText = (l) => l.join(getLang() === 'en' ? ', ' : '、');
const has = (k) => t(k) !== k; const tx = (k, v, or = '') => (has(k) ? t(k, v) : or);

// ================= models =================
const M = { sel: null, q: '', fit: false };
export const okNow = (x) => ['loaded', 'now', 'after'].includes(x.fit?.verdict);
const groups = () => { const m = S.models; const by = new Map((m?.items || []).map((x) => [x.id, x])); return (m?.groups || []).map((g) => ({ ...g, items: g.ids.map((i) => by.get(i)).filter(Boolean) })).filter((g) => g.items.length); };
const nice = (n) => String(n).split('/').pop().replace(/[-_](onnx|gguf|ct2)$/i, '');
const ownerOf = (g) => g.uses?.[0]?.project || ''; const mainOf = (g) => g.items.find((x) => x.fit) || g.items[0];
const roleText = (g) => t(g.role ? `role_${g.role}` : 'role_unknown');

export const modelsSkeleton = () => html`<div class="split" id="moSplit"><aside class="glass side"><label class="find">${icon('search')}<input id="moFind" type="search" placeholder="${t('mo_find')}" aria-label="${t('mo_find')}" autocomplete="off"></label><nav id="moItems" class="load" aria-label="${t('models')}"></nav></aside><section class="glass detail load" id="moMain"></section></div>`;
export function modelsBind() {
  const f = $('#moFind'); f.value = M.q; f.oninput = () => { M.q = f.value; modelsView(); };
  $('#moSplit').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'moScan') { b.disabled = true; toast(t('scanning')); const r = await api('/api/models/rescan', { method: 'POST' }); if (r.ok) S.models = r.data; return modelsView(); }
    if (b.dataset.fit != null) { M.fit = !M.fit; return modelsView(); } if (b.dataset.mdel) remove(b.dataset.mdel);
  };
  modelsPick();
}
export function modelsPick() { const n = decodeURIComponent(location.hash.split('/').slice(1).join('/')); M.sel = n || null; $('#moSplit')?.classList.toggle('open', Boolean(n)); modelsView(); if (n && innerWidth < 760) scrollTo(0, 0); }
export function modelsView() {
  if (!$('#moMain') || !S.models) return; const all = groups(); const q = M.q.trim().toLowerCase(); const shown = all.filter((g) => (!M.fit || g.items.some(okNow)) && (!q || `${g.name} ${roleText(g)} ${(g.uses || []).map((u) => u.project).join(' ')}`.toLowerCase().includes(q)));
  const homes = new Map(); for (const g of shown) { const k = ownerOf(g); if (!homes.has(k)) homes.set(k, []); homes.get(k).push(g); } const sum = (l) => l.reduce((a, g) => a + g.bytes, 0);
  const order = [...homes.entries()].sort((a, b) => (a[0] === '') - (b[0] === '') || sum(b[1]) - sum(a[1]));
  paint($('#moItems'), html`<a class="li all ${M.sel ? '' : 'on'}" href="#models">${icon('disk')}<span class="li-n">${t('mo_all')}</span><span class="li-t">${bytes(sum(all))}</span></a>${order.map(([k, l]) => html`<h4>${k ? `${k}${homeOf(k) ? ` · ${homeOf(k)}` : ''}` : t('unused_models')}</h4>${l.map((g) => html`<a class="li mo ${M.sel === g.name ? 'on' : ''}" href="#models/${encodeURIComponent(g.name)}">${icon(ROLE_ICON[g.role] || 'part')}<span class="li-n ellipsis">${nice(g.name)}</span><span class="li-t">${bytes(g.bytes)}</span><span class="li-s ellipsis">${roleText(g)}</span></a>`)}`)}${shown.length ? '' : html`<p class="muted">${t('nothing')}</p>`}`);
  const g = M.sel && all.find((x) => x.name === M.sel); paint($('#moMain'), g ? oneModel(g) : allModels(all, sum));
}
// what each model needs, against what the card has
function city(all) {
  const g = curGpu(); if (!g?.totalMB) return ''; const l = all.map((x) => ({ g: x, m: mainOf(x) })).filter((x) => x.m?.fit?.mb).sort((a, b) => b.m.fit.mb - a.m.fit.mb).slice(0, 16); if (l.length < 2) return '';
  return html`<section class="d-s"><h3>${t('pi_city')}</h3>${skyline(l.map(({ g: x, m }) => ({ name: nice(x.name), mb: m.fit.mb, href: `#models/${encodeURIComponent(x.name)}`, state: okNow(m) ? 'k1' : m.fit.mb > g.totalMB ? 'k3' : 'k2' })), Math.max(0, g.totalMB - g.usedMB), g.totalMB)}</section>`;
}
function allModels(all, sum) {
  const m = S.models; const homes = new Map(); for (const g of all) homes.set(ownerOf(g), (homes.get(ownerOf(g)) || 0) + g.bytes); const list = [...homes.entries()].sort((a, b) => b[1] - a[1]); const total = sum(all) || 1; const loose = all.filter((g) => !g.uses?.length); const side = all.filter((g) => g.uses?.length && g.uses.every((u) => u.how === 'scripts')); const loaded = m.items.filter((x) => x.loaded);
  return html`<header class="d-h"><div class="grow"><h1>${t('model_lead', { n: all.length, x: bytes(total) })}</h1><p>${loaded.length ? t('model_now', { x: listText(loaded.map((x) => x.name)) }) : t('model_now_none')}</p></div><button class="btn sm" id="moScan">${icon('refresh')} ${t('rescan')}</button></header>
    ${rig() ? '' : city(all)}<section class="d-s"><h3>${t('mo_where')}</h3><div class="homes">${list.map(([k, v]) => html`<div class="home"><div class="home-h"><b>${k ? homeOf(k) || k : t('unused_models')}</b><span class="num">${bytes(v)}</span></div><div class="mono"><i class="t0" style="flex:${v}"></i><i class="tr" style="flex:${Math.max(0, list[0][1] - v)}"></i></div><p class="muted">${t('mo_count', { n: all.filter((g) => ownerOf(g) === k).length })}${homeOf(k) ? ` · ${k}` : ''}</p></div>`)}</div></section>
    <section class="d-s"><h3>${t('mo_fit')}</h3><p>${t('mo_fit_s', { n: all.filter((g) => g.items.some(okNow)).length, m: all.filter((g) => g.items.some((x) => x.fit)).length })} <button class="linkbtn" data-fit>${t(M.fit ? 'mo_show_all' : 'mo_show_fit')}</button></p></section>
    ${loose.length || side.length ? html`<section class="d-s"><h3>${t('mo_maybe')}</h3><p class="muted">${t('mo_maybe_s')}</p>${[...loose, ...side].map((g) => html`<a class="rec three plainlink" href="#models/${encodeURIComponent(g.name)}"><b class="ellipsis">${nice(g.name)}</b><span class="muted ellipsis">${g.uses?.length ? t('mo_only_scripts') : t('use_none')}</span><span class="num">${bytes(g.bytes)}</span></a>`)}</section>` : ''}
    <p class="faint">${t('scanned')} ${ago(m.at)}。${t('use_note')}</p>`;
}
// The card's memory as a line: what is taken now, what this model would add, and the end of the card.
function fitBar(x) {
  const g = curGpu(); const f = x.fit; if (!g?.totalMB || !f?.mb) return ''; const used = x.loaded ? Math.max(0, g.usedMB - f.mb) : g.usedMB; const end = used + f.mb; const max = Math.max(g.totalMB, end); const over = end > g.totalMB; const w = (n) => `${(n / max * 100).toFixed(1)}%`;
  return html`<div class="fit ${over ? 'over' : ''}"><div class="fit-b"><i class="now" style="width:${w(used)}"></i><i class="add" style="width:${w(f.mb)}"></i><s style="left:${w(g.totalMB)}"></s></div><div class="fit-l"><span><i class="now"></i>${t('fit_used')} <b class="num">${gb(used)}</b></span><span><i class="add"></i>${t('fit_this')} <b class="num">${gb(f.mb)}</b></span><span class="end">${t('fit_card')} <b class="num">${gb(g.totalMB)}</b></span></div></div>`;
}
function oneModel(g) {
  const x = mainOf(g); const at = g.items.map((i) => i.lastCalledAt).filter(Boolean).sort().pop(); const info = [x.params, x.quant, x.source === 'hf' ? 'Hugging Face' : x.source === 'ollama' ? 'Ollama' : ''].filter(Boolean).join(' · ');
  return html`<a class="backlink" href="#models">${icon('back')} ${t('mo_all')}</a><header class="d-h"><span class="tile-i">${icon(ROLE_ICON[g.role] || 'part')}</span><div class="grow"><h1>${nice(g.name)}</h1><p>${roleText(g)}${info ? ` · ${info}` : ''}</p></div><b class="d-n num">${bytes(g.bytes)}</b></header>
    <section class="d-s"><h3>${t('use_where')}</h3>${g.uses?.length ? g.uses.map((u) => html`<div class="useat"><div><a class="plainlink" href="${S.projects.some((p) => p.name === u.project) ? `#projects/${S.projects.find((p) => p.name === u.project).id}` : '#models'}"><b>${homeOf(u.project) || u.project}</b></a>${homeOf(u.project) ? html` <span class="faint">${u.project}</span>` : ''}<span class="muted"> ${u.how === 'calls' ? t('use_calls', { x: ago(u.at) }) : t(`uh_${u.how}`)}</span></div>${u.files?.length ? html`<ul class="files">${u.files.map((f) => html`<li><i>${icon('file')}</i><span class="ellipsis" title="${f}">${f}</span></li>`)}</ul>${u.more ? html`<p class="faint">${t('and_more', { n: u.more })}</p>` : ''}` : ''}</div>`) : html`<p class="muted">${t('use_none')}。${t('use_note')}</p>`}</section>
    ${x.fit ? html`<section class="d-s"><h3>${t('fits')}</h3>${fitCell(x)}${fitBar(x)}</section>` : ''}
    <section class="d-s"><h3>${t('mo_files')} <span>${g.items.length}</span></h3>${g.items.map((i) => html`<div class="mf"><div class="grow"><div class="ellipsis" title="${i.path || i.name}">${i.path ? i.path.split(/[\\/]/).slice(-2).join(' / ') : i.name}</div><div class="faint">${i.lastCalledAt ? `${t('called')} ${ago(i.lastCalledAt)}` : `${t('added')} ${ago(i.modifiedAt)}`}</div></div><span class="num">${bytes(i.bytes)}</span><button class="btn sm danger" data-mdel="${i.id}" ${i.loaded ? raw('disabled') : ''} title="${i.loaded ? t('unload_first') : ''}">${t('remove')}</button></div>`)}${at ? '' : html`<p class="faint">${t('mo_no_calls')}</p>`}</section>`;
}
async function remove(id) {
  const all = groups(); const g = all.find((y) => y.ids.includes(id)); const x = g?.items.find((i) => i.id === id); if (!x) return; const used = (g.uses || []).filter((u) => u.how !== 'folder'); const src = x.source === 'file' ? t('model_files') : x.source === 'hf' ? 'Hugging Face' : 'Ollama';
  if (!await dialog(html`<h3>${t('confirm_model_delete', { x: x.name })}</h3>${used.length ? html`<p>${pill('warning', t('model_in_use', { x: listText(used.map((u) => u.project)) }))}</p>` : ''}<p class="muted">${t('model_delete_hint', { size: bytes(x.bytes), src })}</p>`, [{ label: t('cancel'), value: false }, { label: t('remove'), value: true, cls: 'danger' }])) return;
  const r = await api('/api/models/delete', { method: 'POST', body: { id } }); toast(r.ok ? `✓ ${r.data.message}` : `✕ ${r.data.message || r.data.error}`, 5000); if (r.ok) { if (g.items.length < 2) location.hash = '#models'; loadModels(); }
}

// ================= AI =================
const T = { a: '', b: null, q: '', out: {}, busy: false }; // the try-it box
const names = (id) => (id === 'local' ? t('local_models') : PROVIDER_LABEL[id] || id);
export const aiSkeleton = () => html`<section class="glass card slim calm load" id="aiTop"></section>
  <section class="glass card calm"><h2>${t('ai_news')}</h2><div class="load" id="aiNews"></div></section>
  <section class="glass card calm"><h2>${t('ai_projects')}<span class="spacer"></span><button class="btn sm" id="aiProjRescan">${icon('refresh')} ${t('rescan')}</button></h2><div class="load" id="aiProj"></div></section>
  <section class="glass card calm"><h2>${t('ai_try')}</h2><div class="load" id="aiTry"></div></section>`;
export const aiKeysSkeleton = () => html`<div class="grid two"><section class="glass card calm"><h2>${t('keys_t')}</h2><div class="load" id="aiKeys"></div></section><section class="glass card calm"><h2>${t('ai_calls_t')}</h2><div class="load" id="aiCalls"></div></section></div>`;
export function aiView() {
  if (!$('#aiProj') || !S.aiProjects) return; const rows = S.aiProjects.filter((p) => !p.self && p.providers.length); const own = (p) => (S.models?.groups || []).filter((g) => g.uses?.some((u) => u.project === p.name && u.how !== 'scripts')); const land = S.land;
  // is everyone up, and what is in memory here
  const oll = S.st.ollama; paint($('#aiTop'), html`<div class="ai-top">${(land?.status || []).filter((x) => ['anthropic', 'openai', 'google', 'xai'].includes(x.id) || rows.some((p) => p.providers.some((y) => y.id === x.id)) || S.keys?.some((k) => k.id === x.id && k.present)).map((x) => html`<a class="st ${x.level}" href="${x.url}" target="_blank" rel="noopener" title="${x.text}"><i></i>${names(x.id)} <span class="muted">${t(x.level === 'none' ? 'sv_ok' : x.level === 'minor' ? 'sv_minor' : x.level === 'maintenance' ? 'sv_maint' : 'sv_major')}</span></a>`)}<span class="st ${oll?.ok ? '' : 'off'}"><i></i>Ollama <span class="muted">${oll?.ok ? (oll.models?.length ? t('ol_loaded', { x: listText(oll.models.map((m) => m.name)) }) : t('ol_idle')) : t('ol_off')}</span></span></div>`);
  const bare = rows.filter((p) => !p.guides?.length);
  // one line per project; open it for files, key and instructions
  rows.sort((a, b) => b.providers.reduce((n, x) => n + (x.models?.length || 0), 0) - a.providers.reduce((n, x) => n + (x.models?.length || 0), 0) || a.name.localeCompare(b.name)); const open = new Set([...document.querySelectorAll('#aiProj details[open]')].map((d) => d.dataset.p));
  const cloud = (p) => p.providers.filter((x) => x.id !== 'local').map((x) => (x.where ? { ...x, models: (x.models || []).filter((m) => x.where.some((w) => w.models.includes(m))) } : x)).flatMap((x) => (x.models?.length ? x.models.slice(0, 4).map(modelTag) : [html`<span class="mt-m">${names(x.id)}</span>`]));
  paint($('#aiProj'), rows.length ? html`<div class="ap-h"><span></span><span>${t('project')}</span><span>${t('ap_cloud')}</span><span>${t('ap_models')}</span><span>${t('ap_guides')}</span></div>${rows.map((p) => { const mine = own(p); const none = html`<span class="faint">–</span>`; const up = cloud(p); return html`<details class="ap" data-p="${p.id}" ${open.has(p.id) ? raw('open') : ''}><summary><b class="ellipsis">${p.name}</b><span class="ap-t ${up.length ? '' : 'none'}">${up.length ? up : none}</span><span class="ap-t ${mine.length ? '' : 'none'}">${mine.length ? html`${mine.slice(0, 2).map((g) => html`<span class="mt-m">${nice(g.name)}</span>`)}${mine.length > 2 ? html`<span class="faint">+${mine.length - 2}</span>` : ''}` : none}</span><span class="ap-g ${p.guides?.length ? '' : 'none'}">${p.guides?.length ? html`${icon('check')} ${p.guides[0].file}` : html`<span class="faint">${t('ap_guide_no')}</span>`}</span></summary>
    <div class="ap-b">${p.providers.map((x) => html`<div><h4>${names(x.id)}</h4>${x.where?.length ? html`<ul class="files">${x.where.slice(0, 5).map((w) => html`<li><i>${icon('file')}</i><span class="ellipsis" title="${w.file}">${w.file}</span>${w.models.length ? html`<span class="faint ellipsis">${listText(w.models.map(shortModel))}</span>` : ''}</li>`)}</ul>` : ''}${x.env ? html`<p class="muted">${t(p.envFile ? 'ap_key_file' : 'ap_key', { x: x.env })}</p>` : ''}</div>`)}
      ${mine.length ? html`<div><h4>${t('ap_models')}</h4>${mine.map((g) => html`<a class="ml plainlink" href="#models/${encodeURIComponent(g.name)}"><span class="ellipsis">${nice(g.name)}</span><span class="faint">${roleText(g)}</span></a>`)}</div>` : ''}
      <div><h4>${t('ap_guides')}</h4><p class="muted">${p.guides?.length ? listText(p.guides.map((g) => t('ap_guide', { x: g.file, k: Math.max(1, Math.round(g.bytes / 1024)), d: ago(g.at) }))) : t('ap_no_guide')}</p></div><div><a class="btn sm" href="#projects/${p.id}">${t('ap_open')}</a></div></div></details>`; })}${bare.length ? html`<div class="ap-f">${icon('text')}<p class="grow"><b>${t('nw_guide')}</b> ${t('nw_guide_s', { x: listText(bare.slice(0, 5).map((p) => p.name)) })}</p><button class="btn sm" data-guide>${icon('spark')} ${t('to_ai_write')}</button></div>` : ''}` : html`<p class="muted">${t('scanning')}</p>`);
  // models to move away from, most urgent first
  const at = new Map(); for (const p of rows) for (const x of p.providers) for (const m of x.models || []) { const v = land?.models?.[m]; if (!v || v.state === 'current' || (x.where && !x.where.some((w) => w.models.includes(m)))) continue; // named in a test or a document only: nothing to switch
    const o = at.get(m) || { m, v, in: new Set(), at: [] }; o.in.add(p.name); o.at.push(p); at.set(m, o); }
  const rank = { retired: 0, deprecated: 1, newer: 2 }; const news = [...at.values()].sort((a, b) => rank[a.v.state] - rank[b.v.state]);
  if (land) paint($('#aiNews'), news.length ? html`<p class="muted">${t('nw_lead')}</p>${news.slice(0, 8).map((x) => html`<div class="nw ${x.v.state}"><div class="nw-m"><b>${shortModel(x.m)}</b>${x.v.to ? html`<i>→</i><b>${shortModel(x.v.to)}</b>` : ''}</div><div class="nw-w">${x.v.state === 'newer' ? '' : html`<strong>${t(x.v.redirect ? 'nw_redirect' : `nw_${x.v.state}`, { d: x.v.date || '' })}</strong> `}${listText([...x.in])}</div>${x.v.to ? html`<button class="btn sm" data-swap="${x.m}">${icon('spark')} ${t('to_ai_swap')}</button>` : html`<span></span>`}</div>`)}<p class="faint">${t('nw_src', { d: ago(land.modelsAt) })}</p>` : html`<p class="okline">${icon('check')} ${t('nw_none')}</p><p class="faint">${t('nw_src', { d: ago(land.modelsAt) })}</p>`);
  const give = (p, more = {}) => ({ id: p.id, name: p.name, ...more });
  $('#aiProj').onclick = (e) => { if (e.target.closest('[data-guide]')) handOver({ kind: 'guide', projects: bare.map((p) => give(p)) }); };
  if ($('#aiNews')) $('#aiNews').onclick = (e) => { const x = at.get(e.target.closest('[data-swap]')?.dataset.swap); if (x) handOver({ kind: 'model', projects: x.at.map((p) => give(p, { models: [{ from: x.m, to: x.v.to }] })) }); };
  tryBox();
}
export function aiKeys() {
  if (!$('#aiKeys') || !S.aiProjects) return; const rows = S.aiProjects.filter((p) => !p.self && p.providers.length);
  const Q = S.calls?.recent || []; const week = Q.filter((x) => Date.now() - new Date(x.at) < 7 * 86400000); const failed = week.filter((x) => !x.ok).length; const by = new Map(); for (const x of week) { const k = `${x.project || x.source}|${x.model}`; const o = by.get(k) || { who: x.project || x.source, model: x.model, n: 0 }; o.n++; by.set(k, o); }
  paint($('#aiCalls'), week.length ? html`<p>${t('ai_calls', { n: week.length })}${failed ? html` ${pill('serious', t('failed_n', { n: failed }))}` : ''}</p>${[...by.values()].sort((a, b) => b.n - a.n).slice(0, 7).map((o) => html`<div class="rec three"><b class="ellipsis">${o.who}</b><span class="muted ellipsis">${shortModel(o.model)}</span><span class="num">${t('times_n', { n: o.n })}</span></div>`)}` : html`<p class="muted">${t('ai_calls_how')}</p><a class="btn sm" href="#settings">${t('ai_calls_set')}</a>`);
  const count = new Set(rows.flatMap((p) => p.providers.map((x) => x.id))); const keys = S.keys || []; const mine = keys.filter((k) => k.present || count.has(k.id)); const rest = keys.filter((k) => !mine.includes(k)); const kr = (k) => html`<div class="kr"><div class="grow"><b>${k.label}</b> ${k.present ? keyState(k) : html`<span class="faint">${t('key_none')}</span>`}</div><span class="row">${keyButtons(k)}</span></div>`;
  if (paint($('#aiKeys'), html`<p class="muted">${t('keys_why')}</p>${mine.map(kr)}${rest.length ? fold('ai-rest', t('ai_rest'), rest.map(kr), { note: String(rest.length) }) : ''}`)) bindKeys($('#aiKeys'));
}
// The same question to one or two local models, side by side.
function tryBox() {
  const el = $('#aiTry'); const l = (S.models?.items || []).filter((x) => x.source === 'ollama' && !/embed|bge|rerank/i.test(x.name)).sort((a, b) => b.loaded - a.loaded || a.bytes - b.bytes); if (!el || !S.models) return; if (!l.length) return void paint(el, html`<p class="muted">${t('try_none')}</p>`);
  T.a ||= l[0].name; if (T.b === null && l.length > 1) T.b = l.find((x) => x.name !== T.a).name; const col = (k) => { const o = T.out[k]; return html`<div><select data-try="${k}" aria-label="${t('model')}">${k === 'b' ? html`<option value="">${t('try_one')}</option>` : ''}${l.map((x) => html`<option value="${x.name}" ${T[k] === x.name ? raw('selected') : ''}>${x.name} · ${bytes(x.bytes)}</option>`)}</select>${o ? (o.wait ? html`<p class="muted"><span class="spin"></span> ${t('try_wait')}</p>` : o.ok ? html`${o.text ? html`<div class="ans">${o.text}</div>` : ''}${o.cut ? html`<p>${pill('warning', t(o.text ? 'try_cut' : 'try_only_thought'))}</p>` : ''}<p class="faint">${t('try_took', { n: (o.ms / 1000).toFixed(1) })}${o.loadMs > 800 ? ` ${t('try_load', { n: (o.loadMs / 1000).toFixed(1) })}` : ''}</p>` : html`<p>${pill('warning', o.busy ? t('try_busy') : t('failed'))}</p><p class="faint">${o.busy && /~(\d+) MB/.test(o.message) ? t('try_short', { x: gb(Number(o.message.match(/~(\d+) MB/)[1])) }) : o.message || ''}</p>`) : html`<p class="faint">${t('try_empty')}</p>`}</div>`; };
  if (!paint(el, html`<p class="muted">${t('try_s')}</p><form class="add" id="tryForm"><input name="q" maxlength="2000" placeholder="${t('try_ph')}" aria-label="${t('try_ph')}" value="${T.q}" autocomplete="off"><button class="btn primary" ${T.busy ? raw('disabled') : ''}>${t('try_go')}</button></form><div class="try">${col('a')}${l.length > 1 ? col('b') : ''}</div>`)) return;
  el.onchange = (e) => { const k = e.target.dataset.try; if (k) { T[k] = e.target.value; delete T.out[k]; e.target.blur(); tryBox(); } };
  $('#tryForm').onsubmit = async (e) => {
    e.preventDefault(); T.q = e.target.elements.q.value.trim(); if (!T.q || T.busy) return; e.target.elements.q.blur(); T.busy = true; const go = ['a', 'b'].filter((k) => T[k]); for (const k of go) T.out[k] = { wait: true }; tryBox();
    for (const k of go) { const r = await api('/api/ai/try', { method: 'POST', body: { model: T[k], prompt: T.q } }); T.out[k] = r.data; tryBox(); } T.busy = false; const c = await api('/api/ai/calls?days=30'); if (c.ok) S.calls = c.data; aiView(); // one after the other: two at once would fight over VRAM
  };
}

// ================= upkeep =================
export const maintSkeleton = () => html`<div class="grid up"><section class="glass card load" id="upChecks"></section><section class="glass card"><h2>${t('history_t')}</h2><div class="load" id="upLog"></div></section></div>`;
export function maintBind() { $('#upChecks').onclick = (e) => { const to = e.target.closest('[data-to]')?.dataset.to; if (to) $(`#${to}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }; api('/api/backups').then((r) => { if (r.ok) { S.backups = r.data; maint(); } }); api('/api/computer/overview').then((r) => { if (r.ok) { S.pc = r.data; maint(); } }); if (!S.groups) api('/api/projects/groups').then((r) => { if (r.ok) S.groups = r.data; }); }
export function maint() {
  const m = S.maint; if (!m || !$('#upChecks')) return; const nm = (id) => S.projects.find((p) => p.id === id)?.name || id; const of = (k) => m.findings.filter((f) => f.kind === k).map((f) => nm(f.project));
  const push = of('unpushed'); const alone = [...of('no-remote'), ...of('no-git')]; const space = m.cleanup.reduce((a, c) => a + c.bytes, 0); const crashes = m.crashes || []; const pc = (S.pc?.health?.findings || []).filter((f) => f.level !== 'info'); const bk = Array.isArray(S.backups) ? S.backups : S.backups?.items || []; const newest = bk.map((b) => b.at).sort().pop();
  const C = [
    { ic: 'pulse', n: t('ck_n_stable'), ok: !crashes.length, t: t('ck_stable'), s: crashes.length ? `${listText(crashes.sort((a, b) => b.n - a.n).slice(0, 3).map((c) => t('ck_crash', { x: svcName(c.id), n: c.n })))}${getLang() === 'en' ? '. ' : '。'}${t('ck_stable_dev')}` : t('ck_stable_ok'), a: crashes.length ? ['#services', t('ck_see_services')] : null },
    { ic: 'branch', n: t('ck_n_copy'), ok: !push.length && !alone.length, t: t('ck_copy'), s: [push.length ? t('ck_push', { x: listText(push) }) : '', alone.length ? t('ck_alone', { x: listText(alone) }) : ''].filter(Boolean).join(' ') || t('ck_copy_ok'), a: push.length ? [push.length === 1 ? `#projects/${m.findings.find((f) => f.kind === 'unpushed').project}` : '#projects', t('ck_go_push')] : null },
    { ic: 'server', n: t('ck_n_pc'), ok: !pc.length, t: t('ck_pc'), s: pc.length ? listText(pc.map((f) => t(`hl_${f.code.replace(/-/g, '_')}`, f))) : t('ck_pc_ok'), a: ['pcHealth', t('ck_go_pc')], hide: !S.pc },
    { ic: 'shield', n: t('ck_n_ports'), ok: !m.exposure.length, t: t('ck_ports'), s: m.exposure.length ? m.exposure.map((e) => e.text).join('；') : t('ck_ports_ok', { x: listText((m.freePorts || []).slice(0, 3)) }), a: ['#computer/network', t('ck_go_net')] },
    { ic: 'list', n: t('ck_n_reg'), ok: !m.drift.length, t: t('ck_reg'), s: m.drift.length ? m.drift.map((e) => e.text).join('；') : t('ck_reg_ok'), hide: !m.registry },
    { ic: 'trash', n: t('ck_n_space'), ok: !space, t: t('ck_space'), s: space ? t('ck_space_s', { x: bytes(space), y: listText([...new Set(m.cleanup.map((c) => nm(c.project)))]) }) : t('ck_space_ok'), a: ['#computer/space', t('ck_go_space')] },
    { ic: 'gear', n: t('ck_n_backup'), ok: Boolean(bk.length), t: t('ck_backup'), s: bk.length ? t('ck_backup_s', { x: ago(newest), n: bk.length }) : t('ck_backup_no'), a: ['#settings', t('ck_go_set')], hide: !S.backups },
  ].filter((c) => !c.hide).sort((a, b) => a.ok - b.ok); const bad = C.filter((c) => !c.ok).length; S.checks = C;
  paint($('#upChecks'), html`<div class="ck-h"><div class="ck-n num">${C.length - bad}<small>/ ${C.length}</small></div><div><b>${bad ? t('ck_some', { n: bad }) : t('ck_all')}</b><div class="ck-d">${C.map((c) => html`<i class="${c.ok ? 'ok' : 'no'}"></i>`)}</div></div></div>${C.map((c) => html`<div class="ck ${c.ok ? 'ok' : 'no'}"><span class="ck-i">${icon(c.ic)}</span><div class="grow"><b>${c.t}</b><p>${c.s}</p></div>${!c.a ? '' : c.a[0][0] === '#' ? html`<a class="btn sm" href="${c.a[0]}">${c.a[1]}</a>` : html`<button type="button" class="btn sm" data-to="${c.a[0]}">${c.a[1]}</button>`}</div>`)}`);
  timeline();
}
const HI = { lease: 'chip', chat: 'chat', login: 'key', pair: 'key', settings: 'gear', config: 'gear', 'gpu-settings': 'gear', start: 'up', stop: 'down', restart: 'refresh', deploy: 'up', oom: 'alert', 'git-push': 'up', 'git-pull': 'down', 'model-delete': 'trash', mode: 'list', 'mode-end': 'list', preview: 'play', 'preview-stop': 'stop', 'preview-share': 'phone', 'ai-look': 'spark', 'ai-change': 'spark', 'ai-take': 'down', 'ai-undo': 'back', 'ai-drop': 'stop', 'ai-link': 'spark', 'ai-unlink': 'spark', 'ai-queue': 'clock', 'ai-send': 'up', 'ai-sent': 'check', update: 'up', 'update-back': 'back' };
function sentence(x) {
  if (x.type === 'lease') return t(x.got ? 'hs_lease' : 'hs_lease_no', { x: x.who, mb: gb(x.mb) }); const a = x.a; const who = a.service ? svcName(a.service) : ''; const key = `hs_${x.type.replace(/-/g, '_')}`;
  if (x.type === 'login') return t(a.ok ? 'hs_login' : 'hs_login_no', { x: String(a.message || '').replace(/, from .*$/, '') });
  if (x.type === 'settings') return t('hs_settings', { x: listText([...new Set((a.keys || []).map((k) => tx(`hk_${k}`, {}, k)))]) });
  if (x.type === 'update' && a.actor === 'auto') return t('hs_update_auto'); if (has(key)) return t(key, { x: who || a.what || a.model || '', y: a.what || '' }); if (x.type.startsWith('computer-')) return t('hs_computer', { x: tx(`job_${x.type.slice(9)}`, {}, x.type.slice(9)) });
  return `${x.type} ${who}`.trim();
}
function timeline() {
  const l = story(S.audit || []).slice(0, 40); const day = (d) => { const x = new Date(d); const n = new Date(); const diff = Math.round((new Date(n.toDateString()) - new Date(x.toDateString())) / 86400000); return diff === 0 ? t('today') : diff === 1 ? t('yesterday') : x.toLocaleDateString(getLang(), { month: 'long', day: 'numeric' }); }; let cur = '';
  paint($('#upLog'), l.length ? html`<div class="hist">${l.map((x) => { const d = day(x.end); const head = d !== cur ? html`<h4>${d}</h4>` : ''; cur = d; return html`${head}<div class="hi ${x.ok === false ? 'bad' : ''}"><time>${new Date(x.end).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit', hour12: false })}</time><span class="hi-i">${icon(HI[x.type] || 'clock')}</span><span class="grow">${sentence(x)}${x.n > 1 ? html` <span class="faint">${t('times_n', { n: x.n })}</span>` : ''}${x.ok === false && x.a?.message && x.type !== 'login' ? html`<div class="faint">${x.a.message}</div>` : ''}</span></div>`; })}</div>` : html`<p class="muted">${t('hist_none')}</p>`);
}
