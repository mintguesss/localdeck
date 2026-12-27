// Signing in (by token or by a pairing code), the "sign in another device"
// card in Settings, and alert texts in the page's language.
import { $, html, raw, set, api, dialog } from './app.js';
import { t } from './i18n.js';
import { qrSvg } from './qr.js';
import { howBtn } from './guide.js';

// What a copied token can pick up on the way: spaces, line breaks, full-width
// letters from an input method, or a dash that was "improved".
export const cleanToken = (s) => String(s || '').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-');

// ---------- sign-in page ----------
export function loginForm(error) {
  set($('#app'), html`<div class="login glass">
    <div class="brand"><img class="lg-r" src="icon.svg" alt=""><img class="lg-g" src="icon-glass.svg" alt=""> LocalDeck</div>
    <h2 style="margin:0">${t('login_title')}</h2>
    <form id="pairForm" class="signin"><label for="pairCode">${t('pair_code')}</label>
      <div class="row"><input id="pairCode" class="grow code-in" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="24" placeholder="XXXX-XXXX" required><button class="btn primary" type="submit">${t('login')}</button></div>
      <div class="faint small">${t('pair_code_hint')} ${howBtn('phone')}</div></form>
    <div class="or">${t('or')}</div>
    <form id="loginForm" class="signin"><label for="tok">${t('login_token')}</label>
      <div class="row"><input type="password" id="tok" class="grow" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" required><button type="button" class="btn" id="tokShow" aria-pressed="false">${t('show')}</button><button class="btn primary" type="submit">${t('login')}</button></div>
      <div class="faint small">${t('login_hint')}</div></form>
    <div id="loginErr" class="small" role="alert">${error ? t(error) : ''}</div></div>`);
  const fail = (r, vars) => set($('#loginErr'), r.data.code ? t(r.data.code, vars) : r.data.error || t('wrong_token'));
  $('#tokShow').onclick = () => { const i = $('#tok'); const on = i.type === 'password'; i.type = on ? 'text' : 'password'; $('#tokShow').textContent = t(on ? 'hide_text' : 'show'); $('#tokShow').setAttribute('aria-pressed', String(on)); };
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); const token = cleanToken($('#tok').value);
    const r = await api('/api/login', { method: 'POST', body: { token } });
    if (r.ok) location.reload(); else fail(r.data.code === 'login_wrong' && token.length === 32 ? { data: { code: 'login_other' } } : r, { n: token.length });
  };
  $('#pairForm').onsubmit = async (e) => {
    e.preventDefault(); const r = await api('/api/pair/claim', { method: 'POST', body: { code: $('#pairCode').value } });
    if (r.ok) location.reload(); else fail(r.data.code === 'pair_wrong' ? { data: { code: 'pair_wrong_in' } } : r);
  };
}

// The QR code opens /#pair=<key>. A fragment never reaches a server or its
// logs, and it is taken out of the address bar and history at once.
export function pairFromLink() {
  const m = location.hash.match(/^#pair=([\w-]{10,64})$/); if (!m) return null;
  history.replaceState(null, '', location.pathname);
  return m[1];
}

// ---------- settings: sign in another device ----------
export function pairCard() {
  const el = $('#setPair'); if (!el) return;
  set(el, html`<div class="row" style="gap:14px;flex-wrap:wrap"><div class="grow muted small">${t('pair_intro')} ${howBtn('phone')}</div><button class="btn primary" id="pairGo">${t('pair_go')}</button></div>`);
  $('#pairGo').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; await pairDialog(); b.disabled = false; }; // a second code would end the first
}

async function pairDialog() {
  const r = await api('/api/pair', { method: 'POST' }); if (!r.ok) return;
  const { id, code, key, url, expiresAt } = r.data; const until = Date.parse(expiresAt);
  const closed = dialog(html`<h3>${t('pair_title')}</h3><div class="pair">
    ${url ? html`<div class="pair-way"><b>${t('pair_phone')}</b>${raw(qrSvg(`${url}/#pair=${key}`, { label: t('pair_phone') }))}</div>` : ''}
    <div class="pair-way"><b>${t('pair_computer')}</b><ol><li>${url ? html`${t('pair_open')}<br><code>${url}</code>` : t('pair_no_url')}</li><li>${t('pair_type')}<div class="pair-code">${code}</div></li></ol><div class="small muted">${t('pair_link')}</div></div></div>
    <div class="small muted" id="pairState" role="status"></div>`, [{ label: t('close'), value: null }]);
  let open = true; closed.then(() => { open = false; clearInterval(tick); api(`/api/pair/${id}`, { method: 'DELETE' }); });
  const show = async () => {
    const el = $('#pairState'); if (!open || !el) return;
    const s = await api(`/api/pair/${id}`); if (!open || !s.ok) return;
    if (s.data.state === 'waiting') { const left = Math.max(0, Math.round((until - Date.now()) / 1000)); set(el, t('pair_waiting', { t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` })); return; }
    clearInterval(tick); set(el, t(s.data.state === 'used' ? 'pair_used' : 'pair_expired')); $('.pair')?.classList.add('done');
  };
  const tick = setInterval(show, 1000); show();
}

// ---------- alerts ----------
// The server sends English texts plus, for its own alerts, a key and values.
export function alertText(a) {
  const say = (key, plain) => { if (!key) return plain; const s = t(key, a.v || {}); return s === key ? plain : s; };
  return { title: say(a.tk, a.title), body: say(a.bk, a.body) };
}
