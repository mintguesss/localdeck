// The order on the graphics card page: who goes first when VRAM runs short.
// Drag a row by its handle, press the arrow keys on that handle, or type its
// place (1 is first); all three save the same thing. The numbers behind the
// places stay out of sight: only which one is higher ever counts.
// Below it: when room is really made.
import { t, getLang } from './i18n.js';
import { $, S, api, editService, gb, html, pill, raw, reloadCfg, schedule, seriesColor, set, svcName, toast } from './app.js';
import { icon } from './icons.js';

const D = { id: '', from: 0, to: 0, y: 0, h: 0, rows: [], saving: false };
const using = () => S.cfg.services.filter((s) => s.gpu).sort((a, b) => b.gpu.priority - a.gpu.priority);
// first, second, third...; those with the same number behind them share a place
export const placeOfNum = (n) => 1 + using().filter((s) => s.gpu.priority > n).length;
export const placeIn = (s) => placeOfNum(s.gpu.priority);
export const usingIds = () => using().map((s) => s.id);
const names = (l) => l.join(getLang() === 'en' ? ', ' : '、');
// a redraw every few seconds must not take the row out of the hand, or the number from under the cursor
export const orderBusy = () => Boolean(D.id || D.saving || document.activeElement?.closest?.('#orderBox input'));

const row = (s, used, total, same, count) => {
  const c = seriesColor(s.id); const seen = S.gpu?.seen?.[s.id]; const set0 = s.gpu.peakMB || 0;
  const off = seen && Math.abs(seen.fitMB - set0) > Math.max(200, set0 * 0.1); const w = (mb) => Math.min(100, mb / total * 100).toFixed(1);
  return html`<li class="od-r" data-id="${s.id}">
    <button type="button" class="od-g" aria-label="${t('od_move', { x: svcName(s.id) })}" title="${t('od_grip')}"><i></i></button>
    <button type="button" class="od-n ellipsis" data-edit title="${t('od_edit')}">${svcName(s.id)}</button>
    <label class="od-p"><span>${t('priority')}</span><input type="number" min="1" max="${count}" step="1" inputmode="numeric" value="${placeIn(s)}" aria-label="${t('od_num', { x: svcName(s.id), n: count })}"></label>
    <span class="track"><i class="peak" style="width:${w(set0)}%;color:${c}"></i><i class="cur" style="width:${w(used)}%;background:${c}"></i></span>
    <label class="od-u num" title="${t('od_peak_s')}"><span>${gb(used)}</span><span>/ ${t('peak')}</span><input type="number" data-peak min="0.1" max="${(total / 1024).toFixed(1)}" step="0.1" inputmode="decimal" value="${(set0 / 1024).toFixed(1)}" aria-label="${t('od_peak_l', { x: svcName(s.id) })}"><span>GB</span></label>
    ${off || same.length || (s.gpu.preempt || 'none') === 'none' ? html`<div class="od-x">${(s.gpu.preempt || 'none') === 'none' ? html`<span>${t('od_never')}</span>` : ''}${same.length ? html`<span>${t('od_same', { x: names(same.map(svcName)) })}</span>` : ''}${off ? html`<span>${t('od_seen', { x: gb(seen.mb) })}</span><button type="button" class="btn sm" data-fit="${seen.fitMB}">${t('od_fit', { x: gb(seen.fitMB) })}</button>` : ''}</div>` : ''}</li>`;
};

export function orderView(usedOf, total) {
  const l = using(); if (!l.length) return html`<p class="muted">${t('od_none')}</p>`;
  return html`<p class="muted od-s">${t('od_how')}</p><ol class="od">${l.map((s) => row(s, usedOf(s), total, l.filter((x) => x !== s && x.gpu.priority === s.gpu.priority).map((x) => x.id), l.length))}</ol><p class="muted small od-s od-pk">${t('od_peak_how')}</p>`;
}

// What makes LocalDeck act, and whether each of them is on here.
export function whenView() {
  const g = S.gpu; if (!g) return ''; const n = (g.windows || []).filter((w) => w.enabled !== false).length; const px = g.proxies || {}; const tells = S.cfg.services.filter((s) => s.gpu?.activeProbe).map((s) => svcName(s.id));
  const line = (on, name, text, act = '') => html`<li><span class="od-st">${pill(on ? 'good' : 'idle', t(on ? 'od_on' : 'od_off'))}</span><div class="grow"><b>${name}</b><p class="muted small">${text}</p></div>${act}</li>`;
  return html`${g.enforce ? '' : html`<p class="od-w">${pill('warning', t('od_adv'))}</p>`}
    <ul class="od-l">${line(n, t('od_w1'), n ? t('od_w1_n', { n }) : t('od_w1_0'), html`<button type="button" class="btn sm" data-to="#weekBox">${t('od_set')}</button>`)}
      ${line(px.ollama || px.llamaswap, t('od_w2'), t('od_w2_s'), html`<button type="button" class="btn sm" data-to="proxy">${t('od_set')}</button>`)}
      ${tells.length ? line(true, t('od_w3'), t('od_w3_s', { x: names(tells) })) : ''}</ul>
    <p class="muted small od-s">${t('od_not')}</p>`;
}

export async function save(body, focus) {
  D.saving = true; const r = await api('/api/gpu/plan', { method: 'POST', body }).catch(() => ({ ok: false, data: {} })); D.saving = false;
  if (r.ok) for (const c of r.data.changed || []) { const s = S.cfg.services.find((x) => x.id === c.id); if (s) s.gpu = { ...s.gpu, ...(c.priority != null ? { priority: c.priority } : {}), ...(c.peakMB != null ? { peakMB: c.peakMB } : {}) }; }
  if (r.ok ? r.data.changed?.length : true) toast(r.ok ? `✓ ${t(body.peakMB != null ? 'od_saved_peak' : 'od_saved')}` : `✕ ${r.data.message || r.data.error || ''}`);
  if (!r.ok) reloadCfg(); D.redraw?.(); if (focus) $(`#orderBox [data-id="${focus}"] .od-g`)?.focus();
}
const ids = () => [...document.querySelectorAll('#orderBox .od-r')].map((x) => x.dataset.id);
const moved = (l, from, to) => { const out = l.slice(); out.splice(to, 0, ...out.splice(from, 1)); return out; };

function shift(y) {
  const me = D.rows[D.from]; const lo = D.rows[0]; const hi = D.rows.at(-1); const dy = Math.max(lo.top - me.top, Math.min(hi.top + hi.h - me.top - me.h, y - D.y)); me.el.style.transform = `translateY(${dy}px)`;
  // a neighbour gives way once the edge in front is past its middle
  const up = me.top + dy; const low = up + me.h; let to = 0; D.rows.forEach((r, i) => { const mid = r.top + r.h / 2; if (i < D.from ? up > mid : i > D.from && low > mid) to++; }); D.to = to;
  D.rows.forEach((r, i) => { if (i === D.from) return; const by = i > D.from && i <= to ? -1 : i < D.from && i >= to ? 1 : 0; r.el.style.transform = by ? `translateY(${by * (me.h + D.gap)}px)` : ''; });
}
function drop(keep) {
  if (!D.id) return; const l = ids(); const { id, from, to } = D; D.id = ''; for (const r of D.rows) { r.el.style.transform = ''; r.el.classList.remove('hold'); } $('#orderBox .od')?.classList.remove('moving');
  if (keep && from !== to) { const ol = $('#orderBox .od'); const el = D.rows[from].el; const rest = D.rows.filter((r) => r.el !== el); ol.insertBefore(el, rest[to]?.el || null); save({ order: moved(l, from, to) }, id); }
}

// the settings page takes a moment to be drawn
function toProxy() {
  location.hash = '#settings'; let n = 0;
  const look = () => { const f = $('[data-fold="set-proxy"]'); if (f && $('#fPx')) { f.open = true; f.scrollIntoView({ block: 'center' }); } else if (n++ < 40) setTimeout(look, 100); }; look();
}

// one set of listeners on the card; the rows inside are drawn anew all the time
export function orderBind(box, redraw) {
  D.redraw = redraw; if (!box || box.dataset.od) return; box.dataset.od = '1';
  box.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.od-g'); if (!g || e.button || D.saving) return; e.preventDefault(); g.focus();
    const el = g.closest('.od-r'); D.rows = [...el.parentElement.children].map((x) => { const r = x.getBoundingClientRect(); return { el: x, top: r.top + scrollY, h: r.height }; });
    D.from = D.to = D.rows.findIndex((r) => r.el === el); D.gap = D.rows.length > 1 ? D.rows[1].top - D.rows[0].top - D.rows[0].h : 0; D.y = e.clientY + scrollY; D.id = el.dataset.id;
    el.classList.add('hold'); el.parentElement.classList.add('moving'); g.setPointerCapture(e.pointerId);
  });
  const aside = (e) => { const r = $('#orderBox .od')?.getBoundingClientRect(); return !r || e.clientX < r.left - 60 || e.clientX > r.right + 60; }; // let go beside the list: it stays as it was
  box.addEventListener('pointermove', (e) => { if (D.id) shift(aside(e) ? D.y : e.clientY + scrollY); });
  box.addEventListener('pointerup', (e) => drop(!aside(e))); box.addEventListener('pointercancel', () => drop(false));
  if (!D.out) { D.out = true; addEventListener('keydown', (e) => { if (e.key === 'Escape' && D.id) { e.preventDefault(); drop(false); } }, true); addEventListener('blur', () => drop(false)); }
  box.addEventListener('keydown', (e) => {
    const inp = e.target.closest('.od-r input');
    if (inp) { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = inp.defaultValue; inp.blur(); } return; }
    if (!e.target.closest('.od-g') || !['ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); if (D.saving || D.id) return;
    const l = ids(); const id = e.target.closest('.od-r').dataset.id; const i = l.indexOf(id); const to = i + (e.key === 'ArrowUp' ? -1 : 1); if (to >= 0 && to < l.length) save({ order: moved(l, i, to) }, id);
  });
  box.addEventListener('change', (e) => {
    const inp = e.target.closest('.od-r input'); if (!inp) return; const v = inp.value.trim(); const id = inp.closest('.od-r').dataset.id; const n = Number(v); if (v === inp.defaultValue) return;
    if ('peak' in inp.dataset) { const most = Number(inp.max) || 4096; if (!(n > 0 && n <= most)) { inp.value = inp.defaultValue; return toast(t('od_range_peak', { n: most })); } inp.defaultValue = v; return save({ id, peakMB: Math.round(n * 1024) }); }
    const l = ids(); if (!Number.isInteger(n) || n < 1 || n > l.length) { inp.value = inp.defaultValue; return toast(t('od_range', { n: l.length })); }
    inp.defaultValue = v; save({ order: moved(l, l.indexOf(id), n - 1) });
  });
  // the rows are not redrawn while a number is being typed; afterwards they go to their new places
  box.addEventListener('focusout', (e) => { if (e.target.closest('.od-r input')) setTimeout(() => D.redraw?.()); });
  box.addEventListener('click', (e) => {
    const id = e.target.closest('.od-r')?.dataset.id; if (id && e.target.closest('[data-edit]')) return editService(id);
    const fit = e.target.closest('[data-fit]'); if (fit) { fit.disabled = true; return save({ id, peakMB: Number(fit.dataset.fit) }); }
    const to = e.target.closest('[data-to]')?.dataset.to; if (to === 'proxy') toProxy(); else if (to) $(to)?.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}
