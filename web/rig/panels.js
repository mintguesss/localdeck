// What opens beside a part when you go up to it: what it is, how it went, and
// what can be done about it. The address says which part is open
// (#overview/gpu, #services/web), so going back closes it.
import { $, S, html, raw, act, api, areaChart, big, bytes, curGpu, gb, gpuList, one, seriesColor, showLogExplain, svcState, toast } from '../app.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import { FOLDER, cpuTempSteps, fold, laneOf, usersOf } from '../pages.js';
import { partAt } from '../base.js';
import { AI_NAME, lasted } from '../agents.js';
import { stateWord, talkAt, titleOf, writeTo } from '../talk.js';
import { bits } from '../pictures.js';
import { aboutSvc } from '../pages.js';
import { browseTo } from '../computer.js';
import { openAsk, partName } from '../ask.js';

const LIST = 6; const share = (v) => Math.max(1, Math.min(100, v * 100)).toFixed(1);
const row = (name, value, part, { ink = '', side = '' } = {}) => html`<li>${ink ? html`<i class="cl-dot" style="background:${ink}"></i>` : ''}<span class="ellipsis" title="${name}">${name}</span><b class="num">${value}</b>${side}<div class="pn-m"><i style="width:${share(part)}%${ink ? `;background:${ink}` : ''}"></i></div></li>`;
const top = (value, unit, full, sub = '') => html`<p class="cl-v num">${value}<small>${unit}</small></p>${full == null ? '' : html`<div class="cl-r" role="img" aria-label="${Math.round(full * 100)}%"><i style="width:${Math.min(100, full * 100).toFixed(1)}%"></i></div>`}${sub ? html`<p class="cl-s">${sub}</p>` : ''}`;
const ask = (id, x = '') => html`<button type="button" class="btn sm" data-pn-ask="${id}" data-x="${x}">${icon('spark')} ${t('pn_ask')}</button>`; const go = (href, text) => html`<a class="btn sm" href="${href}">${text}</a>`;
const list = (rows, none) => (rows.length ? html`<ul class="pn-l">${rows}</ul>` : html`<p class="muted">${none}</p>`);

const PANEL = {
  gpu() {
    const g = curGpu(); if (!g?.totalMB) return null; const st = S.st; const many = gpuList(); const sc = st.scheduler?.devices?.find((d) => d.gpu === g.index) || st.scheduler || {};
    const l = S.cfg.services.map((s) => ({ s, mb: st.vramByGpu?.[g.index] ?? st.statuses?.[s.id]?.vramByGpu?.[g.index] ?? (many.length > 1 ? 0 : st.statuses?.[s.id]?.vramMB) ?? 0 })).filter((x) => x.mb > 0).sort((a, b) => b.mb - a.mb); const other = st.unclaimedByGpu ? st.unclaimedByGpu[g.index] : st.unclaimedVramMB; const util = S.pulse?.gpuPct ?? g.utilPct;
    const btn = ({ s }) => (s.self ? '' : s.gpu?.preempt === 'ollama-unload' ? html`<button type="button" class="btn sm" data-pn-act="unload-ollama" data-id="${s.id}">${t('pn_free')}</button>` : html`<button type="button" class="btn sm" data-pn-act="stop" data-id="${s.id}">${t('stop')}</button>`);
    return {
      title: t('nav_gpu'), sub: g.name.replace(/^NVIDIA (GeForce )?/, ''), head: html`${many.length > 1 ? html`<div class="seg">${many.map((x) => html`<button type="button" class="${x.index === g.index ? 'on' : ''}" data-pn-gpu="${x.index}">GPU ${x.index}</button>`)}</div>` : ''}${top(big(g.usedMB / 1024), `/ ${one(g.totalMB / 1024)} GB`, g.usedMB / g.totalMB, [`${t('gpu_util')} ${util ?? '–'}%`, g.tempC != null && `${g.tempC}°C`, g.powerW != null && `${Math.round(g.powerW)} W`].filter(Boolean).join(' · '))}`,
      body: list([...l.map((x) => row(x.s.name || x.s.id, gb(x.mb), x.mb / g.totalMB, { ink: seriesColor(x.s.id), side: btn(x) })), ...(other > 100 ? [row(t('other'), gb(other), other / g.totalMB, { ink: 'var(--s-other)' })] : [])], t('pn_none')),
      chart: (el) => areaChart(el, (S.gpu?.histories ? S.gpu.histories[g.index] : S.gpu?.history) || [], { label: t('vram_history'), low: 138, bare: true }), chartKey: `${g.index}:${(S.gpu?.history || []).at(-1)?.t || 0}`,
      foot: html`<label class="pn-t"><span class="switch"><input type="checkbox" data-pn-enforce ${S.gpu?.enforce ?? sc.enforce ? raw('checked') : ''}><i></i></span><span>${t('pn_auto')}</span></label><span class="grow"></span>${ask('gpu')}${go('#gpu', t('pn_gpu'))}`,
    };
  },
  cpu() {
    const st = S.st; const v = S.pulse?.cpuPct ?? st.cpuPct; const l = (st.cpuBy || []).slice(0, LIST); const rest = Math.round((v || 0) - l.reduce((a, x) => a + x.pct, 0));
    return { title: 'CPU', sub: '', head: top(Math.round(v ?? 0), '%', (v || 0) / 100, st.cpuC != null ? `${t('temp')} ${st.cpuC}°C` : ''), body: html`${list([...l.map((x) => row(x.name, `${x.pct < 1 ? '<1' : Math.round(x.pct)}%`, x.pct / 100)), ...(l.length && rest >= 2 ? [row(t('dn_other'), `${rest}%`, rest / 100, { ink: 'var(--s-other)' })] : [])], t('pn_calm'))}${st.cpuC == null && st.os === 'win32' ? fold('cpu-temp', t('ct_how'), cpuTempSteps()) : ''}`, foot: html`<span class="grow"></span>${ask('cpu')}${go('#computer', t('pn_slow'))}` };
  },
  ram() {
    const m = S.st.mem; if (!m) return null; const used = m.totalMB - m.freeMB; const l = (S.st.memBy || []).slice(0, LIST); const rest = used - l.reduce((a, x) => a + x.mb, 0);
    return { title: t('ram'), sub: '', head: top(big((S.pulse?.usedMB || used) / 1024), `/ ${Math.round(m.totalMB / 1024)} GB`, used / m.totalMB, `${t('free')} ${gb(m.freeMB)}`), body: list([...l.map((x) => row(x.name, gb(x.mb), x.mb / m.totalMB)), ...(l.length && rest > 200 ? [row(t('dn_other'), gb(rest), rest / m.totalMB, { ink: 'var(--s-other)' })] : [])], t('pn_calm')), foot: html`<span class="grow"></span>${ask('ram')}${go('#computer/memory', t('pn_end'))}` };
  },
  disk(i) {
    const d = S.st.disks?.[i]; if (!d) return null; const all = d.usedGB + d.freeGB || 1; const n = (v) => `${v >= 10 ? Math.round(v) : one(v)} GB`; let left = d.usedGB; const l = [];
    for (const p of (S.st.diskBy?.[d.name]?.parts || []).slice(0, LIST)) { const v = Math.min(p.gb, left); if (v < all * 0.004) continue; left -= v; const k = FOLDER[p.name.toLowerCase()]; l.push(row(k ? t(k) : p.name, n(v), v / all)); } if (l.length && left > all * 0.004) l.push(row(t('dn_other'), n(left), left / all, { ink: 'var(--s-other)' }));
    return { title: `${t('disk')} ${d.name}`, sub: '', head: top(Math.round(d.usedGB), `/ ${Math.round(all)} GB`, d.usedGB / all, `${t('free')} ${n(d.freeGB)}`), body: list(l, t('pn_scan')), foot: html`<span class="grow"></span>${ask(`disk${i}`)}${go('#computer/space', t('pn_space'))}` };
  },
  // one service in the cabinet
  svc(id) {
    const s = S.cfg.services.find((x) => x.id === id); if (!s) return null; const st = S.st.statuses?.[id] || {}; const k = svcState(s); const g = curGpu(); const m = S.st.mem; const lane = laneOf(id); const ports = (st.ports || []).map((x) => x.port).join(' · '); const crash = S.st.uptime?.[id]?.crashes24h; const wrong = [st.health && !st.health.ok ? st.health.error || `HTTP ${st.health.status}` : '', crash ? t('crashes_n', { n: crash }) : ''].filter(Boolean).join(' · ');
    const b = (what, cls = '') => html`<button type="button" class="btn sm ${cls}" data-pn-act="${what}" data-id="${id}">${t(what)}</button>`;
    return {
      title: s.name || id, sub: aboutSvc(s) || (ports ? `${t('ports')} ${ports}` : ''), head: html`<p class="cl-v pn-w ${k.kind}">${k.label}</p>${wrong ? html`<p class="cl-s">${wrong}</p>` : ''}`,
      body: html`${st.vramMB || st.memMB ? html`<ul class="pn-l">${st.vramMB && g?.totalMB ? row(t('vram'), gb(st.vramMB), st.vramMB / g.totalMB, { ink: seriesColor(id) }) : ''}${st.memMB && m ? row(t('ram'), gb(st.memMB), st.memMB / m.totalMB) : ''}</ul>` : ''}${lane ? html`<div class="two">${bits(lane, s.optional)}</div>` : ''}${st.up ? usersOf(s) : ''}`,
      foot: html`${s.url && st.up ? html`<a class="btn sm primary" href="${s.url}" target="_blank" rel="noopener">${t('open')} ↗</a>` : ''}${s.self ? '' : st.up ? html`${b('restart')}${b('stop', 'danger')}` : b('start', 'primary')}<span class="grow"></span>${s.log ? html`<button type="button" class="btn sm" data-pn-log="${id}">${t('log')}</button>` : ''}${ask('svc', s.name || id)}`,
    };
  },
  // the memory blocks of one program
  own(id) {
    const g = curGpu(); if (!g?.totalMB) return null; const st = S.st; const s = S.cfg.services.find((x) => x.id === id); const mb = s ? st.vramByGpu?.[g.index] ?? st.statuses?.[id]?.vramByGpu?.[g.index] ?? st.statuses?.[id]?.vramMB ?? 0 : (st.unclaimedByGpu ? st.unclaimedByGpu[g.index] : st.unclaimedVramMB) || 0; const key = s ? id : '_other'; const name = s ? s.name || id : t('other'); const past = ((S.gpu?.histories ? S.gpu.histories[g.index] : S.gpu?.history) || []).map((h) => ({ ...h, used: h.owners?.[key] || 0, owners: { [key]: h.owners?.[key] || 0 } })); const most = past.reduce((a, h) => Math.max(a, h.used), 0);
    const l = s ? [most ? row(t('pn_most'), gb(most), most / g.totalMB) : '', s.gpu?.peakMB ? row(t('pn_plan'), gb(s.gpu.peakMB), s.gpu.peakMB / g.totalMB) : ''].filter(Boolean) : (st.otherGpuProcesses || []).filter((x) => x.dedicatedMB > 20).sort((a, b) => b.dedicatedMB - a.dedicatedMB).slice(0, LIST).map((x) => row(x.name, gb(x.dedicatedMB), x.dedicatedMB / g.totalMB));
    return {
      title: name, sub: t('vram'), head: top(big(mb / 1024), `/ ${one(g.totalMB / 1024)} GB`, mb / g.totalMB, s?.gpu ? `${t('priority')} ${s.gpu.priority} · ${t(`preempt_${s.gpu.preempt || 'none'}`)}` : ''), body: l.length ? html`<ul class="pn-l">${l}</ul>` : '',
      chart: (el) => areaChart(el, past, { label: t('vram_history'), low: 138, bare: true }), chartKey: `${g.index}:${past.at(-1)?.t || 0}`,
      foot: html`${!s || s.self ? '' : s.gpu?.preempt === 'ollama-unload' ? html`<button type="button" class="btn sm" data-pn-act="unload-ollama" data-id="${id}">${t('pn_free')}</button>` : html`<button type="button" class="btn sm danger" data-pn-act="stop" data-id="${id}">${t('stop')}</button>`}<span class="grow"></span>${ask('own', name)}${s ? go(`#services/${encodeURIComponent(id)}`, t('pn_svc')) : ''}`,
    };
  },
  // one conversation
  talk(key) {
    const s = S.ag?.sessions.find((x) => x.key === key); if (!s) return null; const l = (S.ag.outbox || []).filter((x) => x.key === key && x.state === 'waiting'); const can = S.ag.here ? s.go?.how : s.go?.web || s.go?.how; const p = S.projects.find((x) => x.id === s.project);
    return {
      title: titleOf(s), sub: AI_NAME[s.ai] || '', head: html`<p class="cl-v pn-w ${s.state === 'waiting' ? 'warning' : s.state === 'busy' ? 'good' : ''}">${stateWord(s)}</p><p class="cl-s">${[talkAt(s.where), p?.name || s.folder, s.startedAt ? t('pn_since', { x: lasted(s.startedAt) }) : ''].filter(Boolean).join(' · ')}</p>`,
      body: html`<h3 class="pn-t3">${t('wt_t')}</h3>${l.length ? html`<ul class="pn-q">${l.map((x) => html`<li>${x.text}</li>`)}</ul>` : html`<p class="muted">${t('pn_noq')}</p>`}`,
      foot: html`${can ? html`<a class="btn sm primary" href="#ai" data-goto="${key}">${t(s.state === 'waiting' ? 'ses_reply' : 'open_it')} ↗</a>` : ''}<button type="button" class="btn sm" data-pn-write="${key}">${t('wt_write')}</button><span class="grow"></span>${p ? go(`#projects/${encodeURIComponent(p.id)}`, t('pn_proj')) : ''}`,
    };
  },
  // one check of the upkeep row
  check(ic) {
    const c = S.checks?.find((x) => x.ic === ic); if (!c) return null; const a = c.a;
    return { title: c.t, sub: '', head: html`<p class="cl-v pn-w ${c.ok ? 'good' : 'warning'}">${t(c.ok ? 'pn_ok' : 'cl_mt_no')}</p>`, body: html`<p class="pn-p">${c.s}</p>`, foot: html`${!a ? '' : a[0][0] === '#' ? html`<a class="btn sm primary" href="${a[0]}">${a[1]}</a>` : html`<button type="button" class="btn sm primary" data-pn-to="${a[0]}">${a[1]}</button>`}<span class="grow"></span>${ask('check', c.t)}` };
  },
  // one folder of a drive
  lot(id) {
    const x = lotOf(id); if (!x) return null; const root = /^[a-z]:?$/i.test(x.drive) ? `${x.drive[0]}:\\` : x.drive; const path = root + (/[\\/]$/.test(root) ? '' : '/') + (x.raw || ''); const d = x.raw ? inside(root, path) : null; const l = d?.folder?.path?.toLowerCase() === path.toLowerCase() ? d.folder.children.slice(0, LIST + 2) : [];
    return { title: x.name, sub: `${t('disk')} ${x.drive}`, head: top(x.n >= 10 ? Math.round(x.n) : one(x.n), 'GB', x.n / x.all, t('pn_part', { x: Math.round(x.n / x.all * 100), d: x.drive })), body: l.length ? html`<ul class="pn-l">${l.map((c) => row(c.name, bytes(c.bytes), c.bytes / (x.n * 1024 ** 3)))}</ul>` : html`<p class="muted">${t(x.raw ? (d ? 'pn_file' : 'pc_loading') : 'pn_small')}</p>`, foot: html`${l.length ? html`<button type="button" class="btn sm primary" data-pn-in="${path}" data-root="${root}">${t('pn_in')}</button>` : ''}<span class="grow"></span>${ask('lot', `${x.drive} ${x.name}`)}` };
  },
};
// what is inside a folder is asked for once, when someone goes up to it
const dirs = new Map(); let lots = () => []; let again = () => {}; export const lotsFrom = (fn, redraw) => { lots = fn; again = redraw; };
const lotOf = (id) => { const [i, k] = id.split('.').map(Number); const d = lots()[i]; const x = d?.items[k]; return x && !x.free ? { ...x, drive: d.name, all: d.usedGB + d.freeGB } : null; };
function inside(root, path) { const had = dirs.get(path); if (had) return had.d; const o = { d: null }; dirs.set(path, o); api(`/api/computer/disk?${new URLSearchParams({ root, path })}`).then((r) => { o.d = r.ok ? r.data : {}; again(); setTimeout(() => dirs.delete(path), 600000); }); return null; }
// overview parts go by their plain name, every other one by what it is and which: svc:web
const split = (id) => { const m = /^(cpu|gpu|ram)$|^(disk)(\d)$|^(svc|own|talk|check):(.*)$|^(lot)(\d\.\d+)$/s.exec(id || ''); return m && [m[1] || m[2] || m[4] || m[6], m[2] ? Number(m[3]) : m[5] ?? m[7] ?? 0]; };
export const panelOf = (id) => { const m = split(id); return m ? PANEL[m[0]](m[1]) : null; };
// the part of a page that the address asks for; before is what its kind is called
export const partNow = (page, before) => { const at = partAt(); return at.page === page && at.part && S.st?.at && panelOf(before + at.part) ? before + at.part : ''; };
export const shut = () => { const { page } = partAt(); location.hash = `#${page}`; };
// which part the address asks for, if this computer has it
export const focusNow = () => { const id = location.hash.split('/')[1] || ''; return S.view === 'overview' && split(id) && S.st?.at && panelOf(id) ? id : ''; };

export async function panelClick(e, redraw) {
  const b = e.target.closest('[data-pn-act],[data-pn-ask],[data-pn-gpu],[data-pn-enforce],[data-pn-log],[data-pn-write],[data-pn-to],[data-pn-in]'); if (!b) return false; const d = b.dataset;
  if (d.pnAct) act(d.id, d.pnAct); else if (d.pnAsk) openAsk(t(`pn_q_${d.pnAsk.replace(/\d$/, '')}`, { x: d.x || partName(d.pnAsk) })); else if (d.pnLog) showLogExplain(d.pnLog); else if (d.pnWrite) writeTo(d.pnWrite); else if (d.pnTo) $(`#${d.pnTo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); else if (d.pnIn) browseTo(d.root, d.pnIn); else if (d.pnGpu) { S.gpuSel = Number(d.pnGpu); redraw(); }
  else { const r = await api('/api/gpu/settings', { method: 'POST', body: { enforce: b.checked } }); if (r.ok && S.gpu) S.gpu.enforce = b.checked; toast(r.ok ? t('saved') : `✕ ${r.data.error}`); }
  return true;
}
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented || !$('.cl-stage.near') || $('dialog[open]') || $('.drawer:not([hidden])') || document.documentElement.dataset.style !== 'rig') return; shut(); });
