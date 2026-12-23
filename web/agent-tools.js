// The AI tools on this computer: signed in or not, connected to LocalDeck or
// not, and how to get the ones that are missing. LocalDeck shows the vendor's
// own install and sign-in commands; it never runs them.
import { t, getLang } from './i18n.js';
import { $, S, html, toast, api, dialog } from './app.js';
import { fold } from './pages.js';
import { paint } from './projects.js';
import { icon } from './icons.js';
import { loadAgents } from './agents.js';

export const copy = async (x) => { try { await navigator.clipboard.writeText(x); toast(t('copied')); } catch { toast(t('copy_by_hand'), 5000); } };
export const cmdBox = (x) => html`<div class="cmd"><code>${x}</code><button type="button" class="btn sm" data-copy>${t('lk_copy1')}</button></div>`;
export const installBox = (x) => html`<p class="muted">${t('ins_1')}</p>${cmdBox(x.install)}<p class="muted">${t('ins_2')}</p>${cmdBox(x.login)}`;
const both = (x) => Boolean(x.linked?.mcp && x.linked.hooks !== false);

export function tools() {
  const g = S.ag; const here = g.tools.filter((x) => x.found); const not = g.tools.filter((x) => !x.found);
  const tick = (on, k) => html`<li class="${on ? 'on' : ''}">${icon(on ? 'check' : 'plus')} ${t(k)}</li>`;
  const one = (x) => html`<div class="con"><div><b>${x.name}</b> <span class="faint">${x.by}${x.version ? ` · ${x.version}` : ''}</span></div>
    <p class="${x.signedIn === false ? 'warnline' : 'muted'}">${t(x.signedIn === false ? 'con_out' : x.signedIn ? 'con_in' : 'con_maybe')}${x.from === 'editor' ? ` ${t('con_editor')}` : ''}</p>
    <ul>${tick(true, 'con_jobs')}${tick(x.linked?.hooks !== false, 'con_ses')}${tick(x.linked?.mcp, 'con_mcp')}${x.id === 'claude' ? tick(x.linked?.mcp, 'con_box') : ''}</ul>${x.signedIn === false ? cmdBox(x.login) : ''}<button class="btn sm ${both(x) ? '' : 'primary'}" data-link="${x.id}">${t(both(x) ? 'con_undo' : 'con_do')}</button></div>`;
  const missing = (x) => html`<div class="con-n"><b>${x.name}</b> <span class="faint">${x.by}</span>${x.note ? html`<p class="muted">${t(x.note)}</p>` : ''}${installBox(x)}<a class="faint" href="${x.docs}" target="_blank" rel="noopener">${t('con_docs')} ↗</a></div>`;
  const limits = html`<p class="muted">${t('lim_s')}</p><div class="grid2 lims">${['minutes', 'perDay', 'turns', 'parallel'].map((k) => html`<label class="fld"><span>${t(`lim_${k}`)}</span><input type="number" data-lim="${k}" min="${g.ranges[k].min}" max="${g.ranges[k].max}" value="${g.limits[k]}"></label>`)}</div>`;
  paint($('#agTools'), html`<p class="muted">${t(here.length ? 'con_s' : 'con_none')}</p><div class="cons">${here.map(one)}</div>
    ${not.length ? fold('ag-not', t('con_more'), not.map(missing), { note: not.map((x) => x.name).join(getLang() === 'en' ? ', ' : '、'), start: !here.length }) : ''}${fold('ag-lim', t('lim_t'), limits, { note: t('lim_n', { m: g.limits.minutes, d: g.limits.perDay }) })}`);
  $('#agTools').onchange = async (e) => { const k = e.target.dataset.lim; if (!k) return; const r = await api('/api/agents/limits', { method: 'POST', body: { [k]: Number(e.target.value) } }); if (r.ok) { S.ag.limits = r.data.limits; e.target.value = r.data.limits[k]; toast(t('saved')); } };
}

export async function toolClick(e) {
  const b = e.target.closest('button'); if (!b) return; if ('copy' in b.dataset) return copy(b.parentElement.querySelector('code').textContent);
  const id = b.dataset.link; if (!id) return; const x = S.ag.tools.find((y) => y.id === id); const off = both(x); const parts = (await api(`/api/agents/link/${id}`)).data.parts || [];
  const part = (y) => html`<div class="con-p"><b>${t(y.what === 'mcp' ? 'con_mcp' : 'con_ses')}</b>${y.has ? html` <span class="faint">${t('con_has')}</span>` : ''}<div class="faint">${y.file}</div>${y.bad ? html`<p class="warnline">${t('con_bad')}</p>` : html`<pre class="log">${y.add}</pre>`}</div>`;
  const ok = await dialog(off ? html`<h3>${t('con_undo_q', { x: x.name })}</h3><p class="muted">${t('con_undo_s')}</p><ul class="files">${parts.filter((y) => y.has).map((y) => html`<li>${y.file}</li>`)}</ul>`
    : html`<h3>${t('con_do_q', { x: x.name })}</h3><p class="muted">${t('con_do_s')}</p>${parts.map(part)}`, [{ label: t('cancel'), value: false }, { label: t(off ? 'con_undo' : 'con_do'), value: true, cls: off ? 'danger' : 'primary' }]);
  if (!ok) return; b.disabled = true; const r = await api(`/api/agents/link/${id}`, { method: 'POST', body: { op: off ? 'unlink' : 'link' } });
  toast(r.ok ? `✓ ${t(off ? 'con_undone' : 'con_done', { x: x.name })}` : `✕ ${r.data.message || r.data.error}`, 7000); await loadAgents(true);
}
