// What opens beside a part when you go up to it on the overview: who uses it,
// how it went, and what can be done about it. The address says which part is
// open (#overview/gpu), so going back closes it.
import { $, S, html, raw, act, api, areaChart, big, curGpu, gb, gpuList, one, seriesColor, toast } from '../app.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import { FOLDER } from '../pages.js';
import { openAsk, partName } from '../ask.js';

const LIST = 6; const share = (v) => Math.max(1, Math.min(100, v * 100)).toFixed(1);
const row = (name, value, part, { ink = '', side = '' } = {}) => html`<li>${ink ? html`<i class="cl-dot" style="background:${ink}"></i>` : ''}<span class="ellipsis" title="${name}">${name}</span><b class="num">${value}</b>${side}<div class="pn-m"><i style="width:${share(part)}%${ink ? `;background:${ink}` : ''}"></i></div></li>`;
const top = (value, unit, full, sub = '') => html`<p class="cl-v num">${value}<small>${unit}</small></p>${full == null ? '' : html`<div class="cl-r" role="img" aria-label="${Math.round(full * 100)}%"><i style="width:${Math.min(100, full * 100).toFixed(1)}%"></i></div>`}${sub ? html`<p class="cl-s">${sub}</p>` : ''}`;
const ask = (id) => html`<button type="button" class="btn sm" data-pn-ask="${id}">${icon('spark')} ${t('pn_ask')}</button>`; const go = (href, text) => html`<a class="btn sm" href="${href}">${text}</a>`;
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
    return { title: 'CPU', sub: '', head: top(Math.round(v ?? 0), '%', (v || 0) / 100), body: list([...l.map((x) => row(x.name, `${x.pct < 1 ? '<1' : Math.round(x.pct)}%`, x.pct / 100)), ...(l.length && rest >= 2 ? [row(t('dn_other'), `${rest}%`, rest / 100, { ink: 'var(--s-other)' })] : [])], t('pn_calm')), foot: html`<span class="grow"></span>${ask('cpu')}${go('#computer', t('pn_slow'))}` };
  },
  ram() {
    const m = S.st.mem; if (!m) return null; const used = m.totalMB - m.freeMB; const l = (S.st.memBy || []).slice(0, LIST); const rest = used - l.reduce((a, x) => a + x.mb, 0);
    return { title: t('ram'), sub: '', head: top(big((S.pulse?.usedMB || used) / 1024), `/ ${Math.round(m.totalMB / 1024)} GB`, used / m.totalMB, `${t('free')} ${gb(m.freeMB)}`), body: list([...l.map((x) => row(x.name, gb(x.mb), x.mb / m.totalMB)), ...(l.length && rest > 200 ? [row(t('dn_other'), gb(rest), rest / m.totalMB, { ink: 'var(--s-other)' })] : [])], t('pn_calm')), foot: html`<span class="grow"></span>${ask('ram')}${go('#computer/memory', t('pn_end'))}` };
  },
  disk(i) {
    const d = S.st.disks?.[i]; if (!d) return null; const all = d.usedGB + d.freeGB || 1; const n = (v) => `${v >= 10 ? Math.round(v) : one(v)} GB`; let left = d.usedGB; const l = [];
    for (const p of (S.st.diskBy?.[d.name]?.parts || []).slice(0, LIST)) { const v = Math.min(p.gb, left); if (v < all * 0.004) continue; left -= v; const k = FOLDER[p.name.toLowerCase()]; l.push(row(k ? t(k) : p.name, n(v), v / all)); } if (l.length && left > all * 0.004) l.push(row(t('dn_other'), n(left), left / all, { ink: 'var(--s-other)' }));
    return { title: `${t('disk')} ${d.name}`, sub: '', head: top(Math.round(d.freeGB), `GB ${t('free')}`, d.usedGB / all, `${n(d.usedGB)} / ${n(all)}`), body: list(l, t('pn_scan')), foot: html`<span class="grow"></span>${ask(`disk${i}`)}${go('#computer/space', t('pn_space'))}` };
  },
};
const split = (id) => /^(cpu|gpu|ram)$|^(disk)(\d)$/.exec(id || '');
export const panelOf = (id) => { const m = split(id); return m ? PANEL[m[1] || m[2]](Number(m[3] || 0)) : null; };
// which part the address asks for, if this computer has it
export const focusNow = () => { const id = location.hash.split('/')[1] || ''; return S.view === 'overview' && split(id) && S.st?.at && panelOf(id) ? id : ''; };

export async function panelClick(e, redraw) {
  const b = e.target.closest('[data-pn-act],[data-pn-ask],[data-pn-gpu],[data-pn-enforce]'); if (!b) return false; const d = b.dataset;
  if (d.pnAct) act(d.id, d.pnAct); else if (d.pnAsk) openAsk(t(`pn_q_${d.pnAsk.replace(/\d$/, '')}`, { x: partName(d.pnAsk) })); else if (d.pnGpu) { S.gpuSel = Number(d.pnGpu); redraw(); }
  else { const r = await api('/api/gpu/settings', { method: 'POST', body: { enforce: b.checked } }); if (r.ok && S.gpu) S.gpu.enforce = b.checked; toast(r.ok ? t('saved') : `✕ ${r.data.error}`); }
  return true;
}
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented || !focusNow() || $('dialog[open]') || $('.drawer:not([hidden])') || document.documentElement.dataset.style !== 'rig') return; location.hash = '#overview'; });
