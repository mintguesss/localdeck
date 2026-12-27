// LocalDeck keeping itself up to date, as the page shows it: the switch on
// every computer's card and in the settings, what it is waiting for, and the
// word that a new version is there. The rules are the server's (src/auto-update.js).
import { $, S, html, raw, set, ago, toast, api, dialog } from './app.js';
import { t } from './i18n.js';
import { post, updateOne, why } from './all.js';
import { upBar, upOn } from './upbar.js';

const key = (s) => String(s).replace(/-/g, '_');
// what it did last, or what it waits for
export function selfText(x) {
  if (!x) return ''; if (x.last?.back && Date.now() - Date.parse(x.last.at) < 7 * 86400000) return t('au_went_back'); if (!x.on) return '';
  if (x.state === 'cannot') return x.why === 'by-hand' ? t('au_by_hand') : why({ why: x.why }); if (x.state === 'checks' || x.state === 'busy') return t(`au_${x.state}_${key(x.why)}`); if (x.state === 'restart') return t('up_doing');
  if (x.last?.auto) return t('au_last', { x: ago(x.last.at), v: x.last.version }); return x.at ? t('au_ok', { x: ago(x.at) }) : t('au_soon');
}
export const selfRow = (x, name) => html`<div class="au"><label class="au-s"><span class="switch"><input type="checkbox" data-au="${name}" ${x.on ? raw('checked') : ''}><i></i></span><span>${t('au')}</span></label><span class="small muted">${selfText(x)}</span></div>`;
// switching it on says first what will happen; off is off
export async function selfTurn(name, on, base = '') {
  if (on && !await dialog(html`<h3>${t('au_ask', { x: name })}</h3><ul class="lead-l au-l">${[1, 2, 3, 4, 5].map((i) => html`<li>${t(`au_ask_${i}`)}</li>`)}</ul>`, [{ label: t('cancel'), value: false }, { label: t('au_on'), value: true, cls: 'primary' }])) return null;
  const r = await post(base, '/api/update/self', { on }); toast(r.ok ? t(on ? 'au_is_on' : 'au_is_off', { x: name }) : `✕ ${r.data.message || t(r.data.code || 'failed')}`); return r.ok ? r.data : null;
}

// ---------- settings: this computer ----------
let U = null;
function draw() {
  const at = $('#setUp'); if (!at || !U) return; const name = S.st?.host || ''; if (upOn(name)) return set(at, html`<div class="grow"><b>LocalDeck ${U.version || ''}</b>${upBar(name)}</div>`);
  set(at, html`<div class="grow"><b>LocalDeck ${U.version || ''}</b><p class="muted">${U.wait ? t('up_looking') : U.can ? t('up_n', { n: U.behind }) : U.fresh || U.why ? why(U) : ''}</p>${U.self ? selfRow(U.self, name) : ''}</div>${U.can ? html`<button type="button" class="btn primary" id="suGo">${t('up_go')}</button>` : html`<button type="button" class="btn" id="suLook" ${U.wait ? raw('disabled') : ''}>${t('up_look')}</button>`}`);
  at.querySelector('[data-au]')?.addEventListener('click', async (e) => { e.preventDefault(); const x = await selfTurn(name, !U.self.on); if (x) { U.self = x; draw(); } });
  if ($('#suLook')) $('#suLook').onclick = async () => { U.wait = true; draw(); const r = await api('/api/update?fresh=1'); U = r.ok ? { ...r.data, fresh: true } : { ...U, wait: false, why: 'offline' }; draw(); };
  if ($('#suGo')) $('#suGo').onclick = async () => {
    if (!await dialog(html`<h3>${t('up_ask')}</h3><p class="muted">${t('au_one')}</p><details><summary>${t('up_what', { n: U.behind })}</summary><ul class="lead-l">${(U.commits || []).slice(0, 12).map((c) => html`<li>${c}</li>`)}</ul></details>`, [{ label: t('cancel'), value: false }, { label: t('up_go'), value: true, cls: 'primary' }])) return;
    if (S.demo) return toast(t('up_demo')); const run = updateOne({ name, here: true, ok: true, version: U.version }, draw); await run; U.can = false; draw();
  };
}
export async function selfSettings() { const r = await api('/api/update'); if (r.ok) { U = r.data; draw(); } }

// ---------- a page that is older than the program behind it ----------
let mine = null; let said = false;
export function selfNews(st) {
  if (st.build) { mine ||= st.build; if (st.build !== mine && !$('#newHi')) { const b = document.createElement('aside'); b.id = 'newHi'; b.className = 'gd-hi'; b.setAttribute('role', 'status'); set(b, html`<div><b>${t('au_new', { v: st.version })}</b><p class="muted">${t('au_new_s')}</p></div><button type="button" class="btn sm primary">${t('au_reload')}</button>`); document.body.append(b); b.querySelector('button').onclick = () => location.reload(); } }
  const l = st.updated; if (said || !l?.auto || l.back || Date.now() - Date.parse(l.at) > 3 * 86400000) return; said = true;
  try { if (localStorage.getItem('ld-up') === l.at) return; localStorage.setItem('ld-up', l.at); } catch { return; } toast(t('au_done', { v: l.version, x: ago(l.at) }), 8000);
}
