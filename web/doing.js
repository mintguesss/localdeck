// The time between a click and the answer. The same dialog that will ask
// "shall I?" is there at once and says how far the looking has come; after the
// yes it stays and says how far the work has come. So a button never seems dead,
// and nobody presses it twice.
import { t } from './i18n.js';
import { $, html, raw, set, api } from './app.js';

// 1 GB = 1024³ here, so the numbers match what Windows Explorer shows
export const bytes = (b) => (b == null ? '–' : b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1048576 ? `${Math.round(b / 1048576)} MB` : `${Math.max(0, Math.ceil(b / 1024))} KB`);

export const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const has = (k) => t(k) !== k;
const word = (k, or, v) => (has(k) ? t(k, v) : t(or, v));
const what = (kind, doing) => (!doing ? '' : kind === 'clean' && has(`cl_${doing}`) ? t(`cl_${doing}`) : doing);
export const bar = (pct, label = '') => html`<div class="ub-b ${pct == null ? 'open' : ''}" role="progressbar" aria-label="${label}" ${pct == null ? '' : raw(`aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"`)}><i style="${pct == null ? '' : `width:${Math.max(2, pct)}%`}"></i></div>`;

function waitBox(title, buttons, ask) {
  const d = $('#dlg'); let out; let on = true; const left = new Promise((ok) => { out = ok; });
  set(d, html`<div class="confirm doing"><h3>${title}</h3><div class="ub"><div id="dgB">${bar(null, title)}</div><p class="dg-l"><span id="dgW"></span><b class="num" id="dgN"></b></p></div><div class="row mt" style="justify-content:flex-end">${buttons.map(([k, w]) => html`<button type="button" class="btn" data-dg="${k}">${w}</button>`)}</div></div>`);
  // the browser tells of a closing one picture later: by then this box may be open already in place of the one that closed
  d.onclose = () => { if (!d.open) out('away'); }; d.querySelectorAll('[data-dg]').forEach((b) => { b.onclick = () => out(b.dataset.dg); }); if (!d.open) d.showModal();
  (async () => { while (on) { const x = await ask().catch(() => null); if (!on) return; if (x && $('#dgB')) { set($('#dgB'), bar(x.pct ?? null, title)); set($('#dgW'), x.text || ''); set($('#dgN'), x.pct == null ? '' : `${x.pct}%`); } await nap(400); } })();
  return { left, off: () => { on = false; d.onclose = null; } };
}
const shut = () => { const d = $('#dlg'); d.onclose = null; if (d.open) d.close(); };

// What would happen: the answer, or null when the person did not want to wait.
export async function lookFirst(kind, params) {
  let p = null; const call = api('/api/computer/prepare', { method: 'POST', body: { kind, ...params } }).then((r) => { p = r.data || { error: 'failed' }; return 'got'; }, () => { p = { error: t('failed') }; return 'got'; });
  if (await Promise.race([call, nap(200)]) === 'got') return p;
  const w = waitBox(word(`lk_${kind}`, 'lk_any'), [['no', t('cancel')]], async () => { const x = (await api('/api/computer/looking')).data?.find?.((y) => y.kind === kind); return x && { pct: x.pct, text: what(kind, x.doing) }; });
  const how = await Promise.race([call, w.left]); w.off(); if (how === 'got') return p; shut(); return null;
}

// The work itself. true once it is over and was shown here, false when it goes on behind the page.
export async function follow(kind, id, jobResult) {
  let job = null; let lost = 0; let over; const ended = new Promise((ok) => { over = ok; });
  const ask = async () => {
    const l = (await api('/api/computer/jobs')).data; job = Array.isArray(l) ? l.find((x) => x.id === id) || null : job; if (!job && ++lost > 4) over('lost'); if (!job) return null; lost = 0; if (job.status !== 'running') over('over');
    return { pct: job.pct ?? null, text: [job.freed ? t('dg_freed', { x: bytes(job.freed) }) : '', what(kind, job.doing)].filter(Boolean).join(' · ') };
  };
  const w = waitBox(word(`rn_${kind}`, 'rn_any'), [...(kind === 'clean' ? [['stop', t('stop')]] : []), ['bg', t('dg_behind')]], ask);
  let how = await Promise.race([ended, w.left]);
  if (how === 'stop') { document.querySelectorAll('[data-dg="stop"]').forEach((b) => { b.disabled = true; }); await api('/api/computer/cancel', { method: 'POST', body: { job: id } }); how = await Promise.race([ended, nap(8000)]); }
  w.off(); if (how !== 'over' && how !== 'lost') { shut(); return false; }
  const d = $('#dlg'); const ok = job?.status === 'done'; const r = job?.result || {};
  set(d, html`<div class="confirm doing"><h3>${how === 'lost' ? t('dg_lost') : !ok ? t('failed') : r.stopped ? t('dg_stopped') : r.freed != null ? t('dg_got', { x: bytes(r.freed) }) : t('done')}</h3><div class="ub ${ok ? 'ok' : ''}">${ok && !r.stopped ? bar(100) : ''}</div>${how === 'lost' ? '' : html`<p class="muted">${ok && r.freed != null && !r.failed?.length ? (r.stopped ? t('freed', { x: bytes(r.freed) }) : r.skipped ? t('dg_left', { n: r.skipped }) : '') : jobResult(job)}</p>`}<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn primary" id="dgOk">${t('ok')}</button></div></div>`);
  $('#dgOk').onclick = () => d.close(); $('#dgOk').focus(); return true;
}
