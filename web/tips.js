// Settings LocalDeck proposes from what it has seen, on the services page: what
// it saw, drawn small, and one question. Nothing is written before the owner
// has read what would change.
import { $, S, api, dialog, html, set, svcName, toast } from './app.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';

const names = (l) => l.map(svcName).join(getLang() === 'en' ? ', ' : '、'); const V = { all: false, sig: '' };
const chip = (id, cls = '') => html`<span class="tp-c ${cls}">${svcName(id)}</span>`;
// two weeks, one mark for each time it stopped
const weeks = (days) => html`<span class="tp-d" role="img" title="${t('tp_days', { n: days.length })}" aria-label="${t('tp_days', { n: days.length })}">${Array.from({ length: 14 }, (_, i) => { const n = days.filter((d) => d === 13 - i).length; return html`<i class="${n ? 'hit' : ''}" style="--n:${Math.min(3, n)}"></i>`; })}</span>`;
const FACE = {
  restart: (x) => ({ h: t('tp_restart', { x: svcName(x.x), n: x.n }), pic: weeks(x.days), q: t('tp_restart_q'), go: [t('tp_restart_go')] }),
  talks: (x) => ({ h: t('tp_talks', { x: svcName(x.x), y: svcName(x.y) }), pic: html`${chip(x.x)}<b class="tp-a">→</b>${chip(x.y, 'to')}`, q: t('tp_needs_q'), go: [t('tp_note')] }),
  together: (x) => ({ h: t('tp_together', { n: x.n }), pic: html`${chip(x.x)}<b class="tp-a">＋</b>${chip(x.y)}`, q: t('tp_together_q'), go: [t('tp_needs', { x: svcName(x.x), y: svcName(x.y) }), t('tp_needs', { x: svcName(x.y), y: svcName(x.x) })] }),
  health: (x) => ({ h: t('tp_health', { n: x.n }), pic: html`${x.ids.slice(0, 4).map((id) => chip(id))}${x.ids.length > 4 ? html`<span class="faint">+${x.ids.length - 4}</span>` : ''}`, q: t('tp_health_q'), go: [t('tp_health_go')] }),
  mode: (x) => ({ h: t('tp_mode', { n: x.n }), pic: html`${x.start.map((id) => chip(id, 'to'))}${x.stop.map((id) => chip(id, 'off'))}`, q: t('tp_mode_q'), go: [t('tp_mode_go')] }),
};
const ICON = { restart: 'refresh', talks: 'link', together: 'link', health: 'check', mode: 'spark' };

export function tipsBox() {
  const el = $('#svcTips'); if (!el) return; const l = S.st?.tips || []; el.hidden = !l.length; if (el.hidden) { V.sig = ''; return; }
  const sig = JSON.stringify([l, V.all, getLang()]); if (sig === V.sig && el.firstChild) return; V.sig = sig; const show = V.all ? l : l.slice(0, 3);
  set(el, html`<h2>${t('tp_t')}<span class="spacer"></span>${l.length > 3 ? html`<button type="button" class="linkbtn plain" id="tpAll">${V.all ? t('tp_less') : t('tp_all', { n: l.length })}</button>` : ''}</h2>
    <div class="tp-l">${show.map((x) => { const f = FACE[x.kind](x); return html`<article class="tp-i"><h3>${icon(ICON[x.kind])}<span>${f.h}</span></h3><div class="tp-p">${f.pic}</div><p class="muted">${f.q}</p><div class="row">${f.go.map((w, i) => html`<button type="button" class="btn sm ${i ? '' : 'primary'}" data-tip="${x.key}" data-other="${i}">${w}</button>`)}<button type="button" class="linkbtn faint" data-notip="${x.key}">${t('tp_no')}</button></div></article>`; })}</div>`);
  if ($('#tpAll')) $('#tpAll').onclick = () => { V.all = !V.all; tipsBox(); };
  el.querySelectorAll('[data-tip]').forEach((b) => { b.onclick = () => take(l.find((x) => x.key === b.dataset.tip), b.dataset.other === '1'); });
  el.querySelectorAll('[data-notip]').forEach((b) => { b.onclick = async () => { b.disabled = true; const r = await api('/api/tips', { method: 'POST', body: { key: b.dataset.notip, no: true } }); if (r.ok) { S.st.tips = l.filter((x) => x.key !== b.dataset.notip); tipsBox(); } }; });
}
// what would be written, in words
const line = (c) => (c.restart ? t('tp_w_restart', { x: svcName(c.id), n: c.restart.maxPerHour }) : c.dependsOn ? t('tp_w_needs', { x: svcName(c.id), y: names(c.dependsOn) }) : html`${t('tp_w_health', { x: svcName(c.id) })} <code>${c.health}</code>`);
async function take(x, other) {
  let name = x.mode ? names(x.start) : ''; const list = x.mode ? [x.start.length ? t('tp_w_start', { x: names(x.start) }) : '', x.stop.length ? t('tp_w_stop', { x: names(x.stop) }) : ''].filter(Boolean) : (other ? x.or : x.set).map(line);
  const said = dialog(html`<h3>${t(x.mode ? 'tp_ask_mode' : 'tp_ask')}</h3><ul class="lead-l">${list.map((w) => html`<li>${w}</li>`)}</ul>${x.mode ? html`<div class="form"><label class="fld"><span>${t('name')}</span><input id="tpName" maxlength="40" value="${name}"></label></div>` : ''}<p class="faint">${t(x.mode ? 'tp_later_mode' : 'tp_later')}</p>`, [{ label: t('cancel'), value: false }, { label: t('tp_do'), value: true, cls: 'primary' }]);
  if ($('#tpName')) $('#tpName').oninput = (e) => { name = e.target.value; }; if (!await said) return;
  const r = await api('/api/tips', { method: 'POST', body: { key: x.key, other, name } }); toast(r.ok ? `✓ ${t('tp_done')}` : `✕ ${r.data.message || r.data.error}`, 6000); if (r.ok) { S.st.tips = (S.st.tips || []).filter((y) => y.key !== x.key); tipsBox(); }
}
