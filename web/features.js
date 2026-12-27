// Views added in 0.5: VRAM report, out-of-memory post-mortems, modes, backups,
// plugins and the first-run setup. app.js owns the shell and shared helpers.
import { t, getLang } from './i18n.js';
import { ROOT } from './base.js';
import { $, S, html, raw, set, gb, ago, pill, toast, api, dialog, svcName, seriesColor, areaChart, curGpu, gpuList, reloadCfg, loadSettings, resetUnloadPresets } from './app.js';

const linkStyle = 'text-decoration:none;color:inherit';
const color = (id) => seriesColor(id === '_other' ? '' : id);

// ================= VRAM report =================
let repDays = 7; let repTable = false;
export async function loadReport() {
  const g = curGpu();
  const r = await api(`/api/gpu/report?days=${repDays}${gpuList().length > 1 && g ? `&gpu=${g.index}` : ''}`);
  if (r.ok) { S.report = r.data; reportView(); }
}
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const dayName = (d) => t(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d]);

export function reportView() {
  const el = $('#repBox'); const r = S.report; if (!el || !r) return;
  set($('#repSeg'), [1, 7, 30].map((d) => html`<button class="${d === repDays ? 'on' : ''}" data-days="${d}">${t(`days_${d}`)}</button>`));
  $('#repSeg').querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => { repDays = Number(b.dataset.days); loadReport(); }; });
  if (!r.minutes) return set(el, html`<div class="faint">${t('report_empty')}</div>`);
  const pct = (mb) => Math.round(mb / r.totalMB * 100);
  const top = Object.entries(r.peak.owners || {}).sort((a, b) => b[1] - a[1])[0];
  const full = r.nearlyFullMin >= 60;
  set(el, html`<div class="stats4">
      <div><div class="k">${t('rep_avg')}</div><div class="v num">${gb(r.avgMB)}<small>${pct(r.avgMB)}%</small></div></div>
      <div><div class="k">${t('rep_peak')}</div><div class="v num">${gb(r.peak.mb)}<small>${pct(r.peak.mb)}%</small></div>
        <div class="faint small">${new Date(r.peak.at).toLocaleString(getLang(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${top ? ` · ${svcName(top[0])}` : ''}</div></div>
      <div><div class="k">${t('rep_busiest')}</div><div class="v">${r.busiest ? html`${t('on_day', { d: dayName(r.busiest.day) })} <span class="num">${r.busiest.hour}:00</span><small>${t('rep_avg_pct', { n: r.busiest.pct })}</small>` : '–'}</div></div>
      <div><div class="k">${t('rep_full')}</div><div class="v num">${full ? (r.nearlyFullMin / 60).toFixed(1) : r.nearlyFullMin}<small>${t(full ? 'unit_hours' : 'unit_min')}</small></div></div></div>
    ${(r.peakHints || []).map((h) => html`<div class="row mt small hint">${pill('warning', t('peak_hint', { x: svcName(h.id), a: gb(h.setMB), b: gb(h.seenMB) }))}<button class="btn sm" data-peak="${h.id}">${t('peak_hint_go', { x: gb(h.suggestMB) })}</button></div>`)}
    <div class="mt" id="repChart"></div>
    <div class="grid g-2 mt">
      <div><h4 class="sub">${t('rep_who')}</h4><div class="scroll-x"><table><thead><tr><th>${t('owner')}</th><th style="min-width:90px"></th><th class="r">${t('rep_share')}</th><th class="r">${t('rep_gbh')}</th><th class="r">${t('rep_peak')}</th><th class="r">${t('rep_active')}</th></tr></thead><tbody>
        ${r.owners.map((o) => html`<tr><td><span class="row"><i class="sw" style="background:${color(o.id)}"></i>${svcName(o.id)}</span></td>
          <td><div class="meter"><i style="width:${Math.max(1, o.sharePct)}%;background:${color(o.id)}"></i></div></td>
          <td class="r num">${o.sharePct}%</td><td class="r num">${o.gbHours}</td><td class="r num">${gb(o.peakMB)}</td><td class="r num">${o.activeHours} ${t('unit_hours')}</td></tr>`)}</tbody></table></div></div>
      <div><h4 class="sub">${t('rep_heat')}</h4><div class="heat" role="img" aria-label="${t('rep_heat')}">
        ${WEEK.map((d) => html`<span class="faint small">${dayName(d)}</span>${r.heat[d].map((v, h) => html`<i class="${v == null ? 'na' : ''}" style="--v:${v ?? 0}%" title="${dayName(d)} ${h}:00 · ${v == null ? t('rep_nodata') : `${v}%`}"></i>`)}`)}
        <span></span>${Array.from({ length: 24 }, (_, h) => html`<span class="faint hr">${h % 6 === 0 ? h : ''}</span>`)}</div>
        <div class="legend"><span class="faint small">0%</span><i class="ramp"></i><span class="faint small">100%</span><span class="faint small">${t('rep_heat_note')}</span></div></div></div>
    <div class="row mt"><span class="grow faint small">${t('rep_note', { n: r.coveragePct ?? 0 })}</span><button class="btn sm" id="repTbl">${repTable ? t('chart_view') : t('table_view')}</button><a class="btn sm" href="${ROOT}/api/gpu/report.csv?days=${repDays}&gpu=${r.gpu}" download style="${linkStyle}">CSV ↓</a></div>`);
  areaChart($('#repChart'), r.series, { table: repTable, label: t('report'), gap: r.stepMs * 1.5, long: repDays > 1 });
  el.querySelectorAll('[data-peak]').forEach((b) => { b.onclick = async () => { b.disabled = true; const x = await api(`/api/services/${b.dataset.peak}/use-seen-peak`, { method: 'POST' }); toast(x.ok ? `✓ ${x.data.message}` : `✕ ${x.data.message || x.data.error}`, 5000); await reloadCfg(); loadReport(); }; });
  $('#repTbl').onclick = () => { repTable = !repTable; reportView(); };
}

// ================= out of memory =================
export async function loadOom() { const r = await api('/api/gpu/oom'); if (r.ok) { S.oom = r.data; oomView(); } }
const oomTip = (o, a) => t(`oom_${a.code.replace(/-/g, '_')}`, { x: a.id ? svcName(a.id) : o.service ? svcName(o.service) : o.client, mb: gb(a.mb ?? a.needMB ?? a.peakMB), from: gb(a.from), to: gb(a.to), total: gb(a.totalMB) });

function oomRow(o) {
  const hold = Object.entries(o.holders || {}).sort((a, b) => b[1] - a[1]);
  return html`<div class="it oom ${o.dismissed ? 'old' : ''}"><div class="grow">
    <div class="row"><span class="name">${o.service ? svcName(o.service) : o.client}</span><span class="faint small">${ago(o.last || o.at)}${o.count > 1 ? ` · ${t('oom_times', { n: o.count })}` : ''}</span>${o.triedMB ? html`<span class="chip num">+${gb(o.triedMB)}</span>` : ''}<span class="faint small num">${gb(o.usedMB)} / ${gb(o.totalMB)}</span></div>
    ${o.totalMB && hold.length ? html`<div class="segbar thin mt-xs" style="max-width:420px">${hold.map(([id, mb]) => html`<i style="width:${(mb / o.totalMB * 100).toFixed(1)}%;background:${color(id)}" title="${svcName(id)}: ${gb(mb)}"></i>`)}</div>
      <div class="faint small">${hold.map(([id, mb]) => `${svcName(id)} ${gb(mb)}`).join(' · ')}</div>` : ''}
    <ul class="tips small">${o.advice.map((a) => html`<li>${oomTip(o, a)}${a.applied ? html` ${pill('good', t('done'))}` : a.apply && !o.dismissed ? html` <button class="btn sm" data-oomfix="${o.id}">${t('apply')}</button>` : ''}</li>`)}</ul>
    <details class="small"><summary class="faint">${t('log')}</summary><code class="small">${o.line}</code></details></div>
    ${o.dismissed ? '' : html`<button class="btn sm" data-oomx="${o.id}">${t('dismiss')}</button>`}</div>`;
}
export function oomView() {
  const el = $('#oomBox'); const list = (S.oom || []).slice(0, 12); if (!el) return;
  if (!list.length) return set(el, html`${pill('good', t('oom_none'))}<div class="faint small mt">${t('oom_note')}</div>`);
  set(el, html`<div class="list">${list.map(oomRow)}</div><div class="faint small mt">${t('oom_note')}</div>`);
  const go = async (b, id, kind) => {
    b.disabled = true;
    const r = await api(`/api/gpu/oom/${encodeURIComponent(id)}/${kind}`, { method: 'POST' });
    toast(r.ok ? `✓ ${r.data.message || t('done')}` : `✕ ${r.data.message || r.data.error}`, 5000);
    await loadOom(); if (kind === 'apply') reloadCfg();
  };
  el.querySelectorAll('[data-oomfix]').forEach((b) => { b.onclick = () => go(b, b.dataset.oomfix, 'apply'); });
  el.querySelectorAll('[data-oomx]').forEach((b) => { b.onclick = () => go(b, b.dataset.oomx, 'dismiss'); });
}

// ================= models: does it fit =================
export function fitCell(x) {
  const f = x.fit; if (!f) return html`<span class="faint small">${t('fit_part')}</span>`;
  const label = {
    loaded: ['good', t('model_in_vram')], now: ['good', t('fit_now')], after: ['warning', t('fit_after', { x: (f.evict || []).map(svcName).join(', ') })],
    wait: ['serious', t('fit_wait', { mb: gb(f.shortMB) })], partly: ['serious', t('fit_partly')], 'too-big': ['critical', t('fit_too_big')],
  }[f.verdict];
  return html`${pill(label[0], label[1])}<div class="faint small num">${f.how === 'measured' ? '' : '≈ '}${gb(f.mb)} · ${t(`fit_how_${f.how}`)}${f.gpu != null ? ` · GPU ${f.gpu}` : ''}</div>`;
}

// ================= modes =================
export async function loadModes() { const r = await api('/api/modes'); if (r.ok) { S.modes = r.data.modes; modeCard(); modeBar(); } return S.modes || []; }
const STEP_KIND = { done: 'good', running: 'warning', failed: 'critical', skipped: 'idle', pending: 'idle' };
const stepText = (x) => t(`op_${x.op}`, { x: svcName(x.id), n: x.min });
function modeButtons() {
  const on = S.st?.mode;
  return html`<div class="row">${(S.modes || []).map((m) => html`<button class="btn ${on?.id === m.id ? 'primary' : ''}" data-mode="${m.id}" ${on?.running ? raw('disabled') : ''}>${m.name || m.id}</button>`)}${on && !on.running ? html`<button class="btn sm" data-modeend="1">${t('mode_end', { x: on.name })}</button>` : ''}</div>`;
}
function bindModes(el) {
  el.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => runMode(b.dataset.mode); });
  el.querySelectorAll('[data-modeend]').forEach((b) => { b.onclick = endMode; });
}
export function modeCard() {
  const el = $('#modeBox'); if (!el || !S.modes) return; const on = S.st?.mode;
  if (!S.modes.length && !on) return set(el, html`<div class="faint small">${t('modes_none')}</div>`);
  const hold = on?.holdUntil && Date.parse(on.holdUntil) > Date.now() ? ` · ${t('hold_until', { x: new Date(on.holdUntil).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' }) })}` : '';
  set(el, html`${modeButtons()}${on ? html`<div class="mt small muted">${on.name} · ${ago(on.at)}${hold}</div>
    <div class="list">${on.steps.length ? on.steps.map((x) => html`<div class="it small"><div class="grow">${stepText(x)} <span class="faint">${x.status === 'failed' || x.status === 'skipped' ? x.message || '' : ''}</span></div>${pill(STEP_KIND[x.status], t(`step_${x.status}`))}</div>`) : html`<div class="it small faint">${t('mode_nothing')}</div>`}</div>` : ''}`);
  bindModes(el);
}
export function modeBar() {
  const el = $('#modeBar'); if (!el) return; const on = S.st?.mode;
  el.hidden = !(S.modes?.length || on); if (el.hidden) return;
  const bad = on?.steps.filter((x) => x.status === 'failed').length;
  set(el, html`<div class="row"><span class="muted small">${t('modes')}</span>${modeButtons()}${on?.running ? pill('warning', t('mode_running')) : bad ? html`<a href="#services" class="small">${pill('critical', t('mode_failed', { n: bad }))}</a>` : ''}</div>`);
  bindModes(el);
}
async function runMode(id) {
  const m = (await loadModes()).find((x) => x.id === id); if (!m) return;
  const ok = await dialog(html`<h3>${t('mode_confirm', { x: m.name || m.id })}</h3>
    <div class="list">${m.plan.steps.length ? m.plan.steps.map((x) => html`<div class="it small">${stepText(x)}</div>`) : html`<div class="it small faint">${t('mode_nothing')}</div>`}</div>
    ${m.plan.broken.length ? html`<div class="mt small">${pill('warning', t('mode_breaks', { x: m.plan.broken.map(svcName).join(', ') }))}</div>` : ''}`,
  [{ label: t('cancel'), value: false }, { label: t('mode_go'), value: true, cls: 'primary' }]);
  if (!ok) return;
  const r = await api(`/api/modes/${id}/start`, { method: 'POST' });
  toast(r.ok ? `✓ ${r.data.message}` : `✕ ${r.data.message || r.data.error}`, 5000);
}
async function endMode() {
  const on = S.st?.mode; if (!on) return; const back = on.stopped || [];
  const v = await dialog(html`<h3>${t('mode_end', { x: on.name })}</h3><p class="muted small">${back.length ? t('mode_end_hint', { x: back.map(svcName).join(', ') }) : t('mode_end_plain')}</p>`,
    [{ label: t('cancel'), value: null }, ...(back.length ? [{ label: t('mode_end_only'), value: 'only' }] : []), { label: back.length ? t('mode_end_restore') : t('ok'), value: 'restore', cls: 'primary' }]);
  if (!v) return;
  const r = await api('/api/modes/end', { method: 'POST', body: { restore: v === 'restore' } });
  toast(r.ok ? t('done') : `✕ ${r.data.message || r.data.error}`, 6000);
}
const slug = (x) => String(x).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export async function editModes() {
  const list = (await loadModes()).map(({ plan, ...m }) => JSON.parse(JSON.stringify(m))); const far = S.cfg.linked && !S.demo ? ((await api('/api/all/choices').catch(() => null))?.data || []) : [];
  const d = $('#dlg'); const svcs = S.cfg.services.filter((s) => !s.self);
  const pick = (m, i, k) => html`<div class="fld"><span>${t(`mode_${k}`)}</span><div class="row checks">${svcs.filter((s) => k !== 'unload' || s.gpu).map((s) => html`<label class="chip"><input type="checkbox" data-m="${i}" data-k="${k}" value="${s.id}" ${(m[k] || []).includes(s.id) ? raw('checked') : ''}> ${s.name || s.id}</label>`)}</div></div>`;
  const draw = () => {
    set(d, html`<div class="form"><h3>${t('modes')}</h3><p class="muted small">${t('modes_hint')}</p>
      ${list.map((m, i) => html`<div class="mode-edit"><div class="row"><input class="grow" data-m="${i}" data-k="name" value="${m.name || ''}" placeholder="${t('mode_name_ph')}" aria-label="${t('name')}"><button class="btn sm danger" type="button" data-mdrop="${i}">${t('remove')}</button></div>
        ${pick(m, i, 'unload')}${pick(m, i, 'stop')}${pick(m, i, 'start')}
        <div class="grid2"><label class="fld"><span>${t('mode_hold')}</span><select data-m="${i}" data-k="holdFor"><option value="">–</option>${svcs.filter((s) => s.gpu).map((s) => html`<option value="${s.id}" ${s.id === m.holdFor ? raw('selected') : ''}>${s.name || s.id}</option>`)}</select></label>
          <label class="fld"><span>${t('mode_hold_min')}</span><input type="number" min="1" max="1440" data-m="${i}" data-k="holdMin" value="${m.holdMin || 120}"></label>${far.map((r) => html`<label class="fld"><span>${t('mode_there', { x: r.name })}</span><select data-m="${i}" data-k="there" data-far="${r.name}"><option value="">${t(r.ok ? 'mode_there_no' : 'unreachable')}</option>${[...r.modes, ...(m.there?.[r.name] && !r.modes.some((y) => y.id === m.there[r.name]) ? [{ id: m.there[r.name], name: m.there[r.name] }] : [])].map((y) => html`<option value="${y.id}" ${y.id === m.there?.[r.name] ? raw('selected') : ''}>${y.name}</option>`)}</select></label>`)}</div></div>`)}
      <div id="modeErr" class="small" role="alert"></div>
      <div class="row mt"><button class="btn sm" type="button" id="mAdd">＋ ${t('add')}</button><span class="grow"></span><button class="btn" type="button" id="mCancel">${t('cancel')}</button><button class="btn primary" type="button" id="mSave">${t('save')}</button></div></div>`);
    d.querySelectorAll('[data-k]').forEach((x) => { x.onchange = () => {
      const m = list[+x.dataset.m]; const k = x.dataset.k;
      if (k === 'there') { m.there = { ...m.there, [x.dataset.far]: x.value }; if (!x.value) delete m.there[x.dataset.far]; return; }
      if (x.type === 'checkbox') { const on = new Set(m[k] || []); if (x.checked) on.add(x.value); else on.delete(x.value); m[k] = [...on]; } else m[k] = k === 'holdMin' ? Number(x.value) : x.value;
    }; });
    d.querySelectorAll('[data-mdrop]').forEach((x) => { x.onclick = () => { list.splice(+x.dataset.mdrop, 1); draw(); }; });
    $('#mAdd').onclick = () => { list.push({ id: '', name: '', unload: [], stop: [], start: [] }); draw(); };
    $('#mCancel').onclick = () => d.close();
    $('#mSave').onclick = async () => {
      const used = new Set(list.map((m) => m.id).filter(Boolean));
      for (const m of list) {
        if (!m.name?.trim()) return set($('#modeErr'), pill('critical', t('mode_need_name')));
        if (m.id) continue;
        const base = slug(m.name) || 'mode'; let id = base; let n = 2; while (used.has(id)) id = `${base}-${n++}`;
        used.add(id); m.id = id;
      }
      const r = await api('/api/modes', { method: 'PUT', body: { modes: list } });
      if (!r.ok) return set($('#modeErr'), pill('critical', r.data.error));
      S.modes = r.data.modes; d.close(); toast(t('saved')); modeCard();
    };
  };
  if (!list.length) list.push({ id: '', name: '', unload: [], stop: [], start: [] });
  draw(); d.showModal();
}

// ================= settings: backups =================
export async function loadBackups() {
  const el = $('#setBackups'); if (!el) return;
  const r = await api('/api/backups'); if (!el.isConnected) return; const list = r.ok ? r.data : [];
  set(el, html`<div class="form"><div class="faint small">${t('backups_note')}</div>
    ${list.length ? html`<div class="list short">${list.map((b) => html`<div class="it small"><div class="grow num">${new Date(b.at).toLocaleString(getLang())}<span class="faint"> · ${ago(b.at)}</span></div><button class="btn sm" data-bk="${b.id}">${t('compare_restore')}</button></div>`)}</div>` : html`<div class="faint small mt">${t('backups_none')}</div>`}
    <div class="row mt"><a class="btn sm" href="${ROOT}/api/backups/export" download style="${linkStyle}">${t('export_config')} ↓</a><label class="btn sm filebtn">${t('import_config')}<input type="file" id="bkFile" accept=".json,application/json"></label></div></div>`);
  const after = async (x) => { toast(x.ok ? t('restored') : `✕ ${x.data.error}`, 6000); if (x.ok) { await reloadCfg(); loadSettings(); } };
  el.querySelectorAll('[data-bk]').forEach((b) => { b.onclick = async () => {
    const x = await api(`/api/backups/${b.dataset.bk}`); if (!x.ok) return toast(`✕ ${x.data.error}`);
    const c = x.data.changes; const kind = { added: 'good', removed: 'critical', changed: 'warning' };
    const ok = await dialog(html`<h3>${t('restore_title')}</h3><p class="muted small">${c.length ? t('restore_hint') : t('restore_same')}</p><div class="list short">${c.map((y) => html`<div class="it small"><code class="grow">${y.path}</code>${pill(kind[y.change], t(`chg_${y.change}`))}</div>`)}</div>`,
      [{ label: t('cancel'), value: false }, ...(c.length ? [{ label: t('restore'), value: true, cls: 'danger' }] : [])]);
    if (ok) after(await api(`/api/backups/${b.dataset.bk}/restore`, { method: 'POST' }));
  }; });
  $('#bkFile').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    let data; try { data = JSON.parse(await file.text()); } catch { return toast(`✕ ${t('not_json')}`); }
    const ok = await dialog(html`<h3>${t('import_config')}</h3><p class="muted small">${t('import_hint', { x: file.name })}</p>`, [{ label: t('cancel'), value: false }, { label: t('import_go'), value: true, cls: 'danger' }]);
    e.target.value = '';
    if (ok) after(await api('/api/backups/import', { method: 'POST', body: data }));
  };
}

// ================= settings: plugins =================
export async function loadPlugins(data) {
  const el = $('#setPlugins'); if (!el) return;
  const r = data || (await api('/api/plugins')).data; if (!el.isConnected) return; const items = r?.items || [];
  set(el, html`<div class="form"><div class="faint small">${t('plugins_note')}</div><code class="small path">${r?.dir || ''}</code>
    <div class="list">${items.map((p) => html`<div class="it"><span class="switch"><input type="checkbox" data-plug="${p.file}" ${p.enabled ? raw('checked') : ''} aria-label="${p.name}"><i></i></span><div class="grow"><div class="name">${p.name} <span class="faint small">${p.version || ''}</span></div><div class="faint small">${p.error || p.adds.join(' · ') || p.file}</div></div>${!p.enabled ? pill('idle', t('off')) : p.error ? pill('critical', t('failed')) : pill('good', t('plugin_on'))}</div>`)}</div>
    <div class="row mt"><button class="btn sm" id="plugReload">${t('reload')}</button></div></div>`);
  const post = async (body) => {
    const x = await api('/api/plugins', { method: 'POST', body });
    if (!x.ok) return toast(`✕ ${x.data.error}`);
    loadPlugins(x.data); resetUnloadPresets(); toast(t('done'));
  };
  $('#plugReload').onclick = () => post({});
  el.querySelectorAll('[data-plug]').forEach((c) => { c.onchange = () => post({ disabled: items.filter((p) => (p.file === c.dataset.plug ? !c.checked : !p.enabled)).map((p) => p.file) }); });
}

// ================= first-run setup =================
let W = null;
const PRIO = { high: 100, mid: 50, low: 10 };
export async function setupStart() { W = { step: 0, info: null, found: null, roots: null }; setupDraw(); await setupLoad(); }
async function setupLoad() {
  const r = await api('/api/setup'); if (!r.ok || S.view !== 'setup' || !W) return;
  W.info = r.data;
  if (!W.roots) {
    const s = r.data.sources;
    W.roots = [...s.roots.map((x) => ({ path: x.path, depth: x.depth, count: x.count, on: true })), ...s.suggested.map((x) => ({ path: x.path, count: x.count, on: !s.roots.length }))];
  }
  if (W.step === 0) setupDraw();
}
// called on every update: the first page waits for the first look at the machine
export function setupTick() { if (W && !W.info?.ready && !W.busy) { W.busy = true; W.roots = null; setupLoad().finally(() => { if (W) W.busy = false; }); } }

function setupPage() {
  const foot = (next, extra = '') => html`<div id="setupErr" class="small" role="alert"></div><div class="row mt"><button class="btn sm" id="suSkip">${t('setup_skip')}</button><span class="grow"></span>${extra}${W.step ? html`<button class="btn" id="suBack">${t('back')}</button>` : ''}<button class="btn primary" id="suNext" ${W.info?.ready ? '' : raw('disabled')}>${next}</button></div>`;
  if (W.step === 0) {
    const g = W.info?.gpus || [];
    return html`<h2 class="big">${t('setup_hi')}</h2><p class="muted">${t('setup_intro')}</p>
      ${!W.info?.ready ? html`<div class="faint">${t('setup_reading')}</div>` : g.length ? html`<div class="list">${g.map((x) => html`<div class="it"><div class="grow">${x.name}</div><span class="num">${gb(x.totalMB)}</span></div>`)}</div>` : html`<div>${pill('warning', t('setup_nogpu'))}</div>`}${foot(t('next'))}`;
  }
  if (W.step === 1) {
    return html`<h2 class="big">${t('setup_2')}</h2><p class="muted">${t('setup_roots')}</p>
      <div class="list">${W.roots?.length ? W.roots.map((r, k) => html`<label class="it"><input type="checkbox" data-root="${k}" ${r.on ? raw('checked') : ''}><span class="grow">${r.path}</span><span class="faint small">${r.count != null ? t('n_projects', { n: r.count }) : ''}</span></label>`) : html`<div class="it faint">${t('no_suggestions')}</div>`}</div>
      <div class="row mt"><input id="suRoot" class="grow" placeholder="${t('add_folder_ph')}" aria-label="${t('add_folder_ph')}"><button class="btn sm" id="suAdd">＋ ${t('add')}</button></div>${foot(t('next'))}`;
  }
  return html`<h2 class="big">${t('setup_3')}</h2><p class="muted">${t('setup_services')}</p>
    ${!W.found ? html`<div class="faint">${t('scanning')}</div>` : W.found.length ? html`<div class="list">${W.found.map((c, k) => html`<div class="it"><label class="row grow"><input type="checkbox" data-svc="${k}" ${c.on ? raw('checked') : ''}><span class="grow"><span class="name">${c.service.name}</span> <span class="chip">${c.source}</span><span class="faint small block">${c.reason}</span></span></label>
      ${c.service.gpu ? html`<label class="row small">${t('priority')} <select data-prio="${k}">${Object.keys(PRIO).map((p) => html`<option value="${p}" ${p === c.prio ? raw('selected') : ''}>${t(`prio_${p}`)}</option>`)}</select></label>` : ''}</div>`)}</div>` : html`<div class="faint">${t('setup_nosvc')}</div>`}
    ${foot(t('finish'), html`<button class="btn sm" id="suRescan">${t('rescan')}</button>`)}`;
}
function setupDraw() {
  const el = $('#setupBox'); if (!el || !W) return; const i = W.step;
  set(el, html`<ol class="steps">${['setup_1', 'setup_2', 'setup_3'].map((n, k) => html`<li class="${k === i ? 'on' : k < i ? 'past' : ''}" ${k === i ? raw('aria-current="step"') : ''}>${t(n)}</li>`)}</ol>${setupPage()}`);
  const scan = async () => {
    W.found = null; setupDraw();
    const r = await api('/api/discover'); if (!W) return;
    W.found = (r.ok ? r.data : []).map((c) => { const p = c.service.gpu?.priority ?? 0; return { ...c, on: true, prio: p >= 80 ? 'high' : p >= 25 ? 'mid' : 'low' }; });
    if (W.step === 2) setupDraw();
  };
  const go = (n) => { W.step = n; setupDraw(); if (n === 2 && !W.found) scan(); };
  const finish = async (body) => {
    const r = await api('/api/setup', { method: 'POST', body });
    if (!r.ok) return set($('#setupErr'), pill('critical', r.data.error || 'error'));
    W = null; await reloadCfg(); location.hash = '#overview'; toast(t('setup_done'));
  };
  const chosen = () => (W.found || []).filter((c) => c.on).map((c) => ({ ...c.service, ...(c.service.gpu ? { gpu: { ...c.service.gpu, priority: PRIO[c.prio] } } : {}) }));
  $('#suSkip').onclick = () => finish({});
  if ($('#suBack')) $('#suBack').onclick = () => go(i - 1);
  if ($('#suRescan')) $('#suRescan').onclick = scan;
  $('#suNext').onclick = () => (i < 2 ? go(i + 1) : finish({ roots: (W.roots || []).filter((r) => r.on).map(({ path, depth }) => ({ path, depth })), services: chosen() }));
  el.querySelectorAll('[data-root]').forEach((c) => { c.onchange = () => { W.roots[+c.dataset.root].on = c.checked; }; });
  el.querySelectorAll('[data-svc]').forEach((c) => { c.onchange = () => { W.found[+c.dataset.svc].on = c.checked; }; });
  el.querySelectorAll('[data-prio]').forEach((c) => { c.onchange = () => { W.found[+c.dataset.prio].prio = c.value; }; });
  if ($('#suAdd')) $('#suAdd').onclick = () => { const v = $('#suRoot').value.trim(); if (v) { (W.roots ||= []).push({ path: v, on: true }); setupDraw(); } };
}
