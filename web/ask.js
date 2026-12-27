// The assistant. It has no page of its own: a panel slides in from the side, on
// whichever page you are, knows what you are looking at, and stays while you go
// on to other pages. Closed, it leaves nothing behind but the icon at the top.
// Ctrl+J opens and closes it; the search box (Ctrl+K) hands questions over to it.
import { $, S, html, raw, set, api, act, gb, svcName, toast } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { md } from './md.js';
import { AI_NAME, isReady } from './agents.js';

const A = { info: null, chat: null, busy: false, news: false, skip: '' };
const has = (k) => t(k) !== k; const panel = () => $('#askPanel'); const isOpen = () => Boolean(panel() && !panel().hidden);
const load = () => { if (A.chat) return; try { A.chat = JSON.parse(sessionStorage.getItem('ld-chat') || '[]'); } catch { A.chat = []; } if (!Array.isArray(A.chat)) A.chat = []; };
const keep = () => { try { sessionStorage.setItem('ld-chat', JSON.stringify(A.chat.slice(-40))); } catch { /* private window */ } };

// ---------- what the person is looking at, in words ----------
const HOME = ['all', 'overview'];
export function whereNow(hash = location.hash, view = S.view) {
  const [, a] = hash.split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); const page = t(HOME.includes(view) ? (view === 'all' ? 'all_t' : 'nav_home') : view === 'gpu' ? 'nav_gpu' : view); let at = '';
  if (view === 'projects' && a) at = S.projects.find((p) => p.id === a)?.name || a; else if (view === 'models' && a) at = hash.split('/').slice(1).map(decodeURIComponent).join('/'); else if (view === 'computer' && a && has(`pc_${a}`)) at = t(`pc_${a}`); else if (view === 'overview' && a) at = partName(a); else if (['services', 'gpu'].includes(view) && a) at = S.cfg.services.find((s) => s.id === a)?.name || (a === '_other' ? t('other') : a); else if (view === 'ai' && a && has(`ai_tab_${a}`)) at = t(`ai_tab_${a}`);
  return at ? `${page} › ${at}` : page;
}
export const partName = (id) => (/^disk\d$/.test(id) ? `${t('disk')} ${S.st?.disks?.[Number(id.slice(4))]?.name || ''}`.trim() : id === 'cpu' ? 'CPU' : id === 'gpu' ? t('nav_gpu') : id === 'ram' ? t('ram') : id);
const START = { gpu: 'gpu', models: 'gpu', services: 'svc', projects: 'pj', computer: 'pc' };

// ---------- drawing ----------
function draw() {
  const el = panel(); if (!el || el.hidden) return; const on = A.info?.available; const where = whereNow(); const box = el.querySelector('.ak-b');
  set(el.querySelector('.ak-w'), where === A.skip ? '' : html`<span class="ak-c">${icon('eye')}${where}<button type="button" class="x" data-ak="skip" title="${t('ak_skip')}" aria-label="${t('ak_skip')}">✕</button></span>`);
  el.querySelector('.ak-m').textContent = on ? (A.info.provider === 'ollama' ? A.info.model : A.info.provider) || '' : ''; el.querySelector('[data-ak="new"]').hidden = !A.chat.length;
  // who answers: the AI tools one is signed in to, the local model, or a key, which is set up in the settings
  if (A.info && (!on || A.who)) { const now = A.info.provider; const l = [...(A.tools || []).map((x) => [`tool:${x.id}`, x.name || AI_NAME[x.id], t('ak_plan'), x.name === now]), ...(A.info.local || now === 'ollama' ? [['ollama', A.info.local || A.info.model || 'Ollama', t('ak_local'), now === 'ollama']] : [])];
    return set(box, html`<div class="ak-0"><b>${t(on ? 'ak_who' : 'ak_off')}</b><p>${!on && A.info.why && has(`ak_e_${A.info.why}`) ? `${t(`ak_e_${A.info.why}`, { x: A.info.provider === 'ollama' ? 'Ollama' : A.info.provider })} ` : ''}${t(on || l.length ? 'ak_who_s' : 'ak_off_s')}</p><div class="ak-q">${l.map(([id, name, note, cur]) => html`<button type="button" data-ak="use" data-with="${id}" class="${cur ? 'on' : ''}" aria-pressed="${cur ? 'true' : 'false'}"><b>${name}</b><span>${note}</span></button>`)}<a href="#settings"><b>${t('ak_key')}</b><span>${t('ak_key_s')}</span></a></div>${on ? html`<button type="button" class="btn mt" data-ak="who">${t('ak_back')}</button>` : ''}</div>`); }
  if (!A.chat.length) { const k = START[S.view] || 'home'; return set(box, html`<div class="ak-0"><b>${t('ak_hi')}</b><p>${t('ak_hi_s')}</p><div class="ak-q">${[1, 2, 3].map((i) => html`<button type="button" data-ask="${t(`ak_${k}${i}`)}">${t(`ak_${k}${i}`)}</button>`)}</div></div>`); }
  set(box, A.chat.map((m, i) => (m.role === 'user' ? html`<div class="ak-u">${m.content}</div>` : html`<div class="ak-a ${m.bad ? 'bad' : ''}">${m.bad ? html`<p>${m.content}</p>${m.more ? html`<small>${m.more}</small>` : ''}<div class="row"><button type="button" class="btn sm" data-ak="again">${t('ak_again')}</button><button type="button" class="btn sm" data-ak="who">${t('ak_other')}</button></div>` : html`<div class="md">${raw(md(m.content))}</div>`}
    ${m.proposals?.length ? html`<div class="ak-p"><p>${t('proposed')}</p>${m.proposals.map((p, k) => html`<div><button type="button" class="btn sm" data-prop="${i}:${k}">${has(p.action) ? t(p.action) : p.action} ${svcName(p.service)}</button>${p.why ? html`<span>${p.why}</span>` : ''}</div>`)}</div>` : ''}</div>`)).concat(A.busy ? [html`<div class="ak-a wait"><span class="spin"></span> ${t('ak_wait')}</div>`] : []));
  box.scrollTop = box.scrollHeight;
}
const dot = () => { document.documentElement.classList.toggle('asking', isOpen()); const b = $('#askBtn'); if (b) { b.classList.toggle('busy', A.busy && !isOpen()); b.classList.toggle('news', A.news); b.setAttribute('aria-expanded', String(isOpen())); } };
export const askTick = () => { if (isOpen()) { const w = panel().querySelector('.ak-w'); const now = whereNow(); if (now !== w.dataset.now) { w.dataset.now = now; A.skip = ''; draw(); } } dot(); };

// ---------- open, close, ask ----------
export async function openAsk(question = '') {
  load(); let el = panel(); if ($('#lookPanel')) $('#lookPanel').hidden = true;
  if (!el) {
    el = document.createElement('aside'); el.id = 'askPanel'; el.className = 'drawer ask'; document.body.append(el); el.onclick = click;
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAsk(); } });
  }
  if (el.hidden || !el.childElementCount || el.dataset.lang !== t('assistant')) {
    el.dataset.lang = t('assistant'); el.setAttribute('aria-label', t('assistant')); set(el, html`<header><b>${icon('spark')}${t('assistant')}</b><button type="button" class="ak-m" data-ak="who" title="${t('ak_who')}"></button><button type="button" class="btn sm" data-ak="new" title="${t('ak_new')}" aria-label="${t('ak_new')}">${icon('plus')}</button><button type="button" class="btn sm" data-ak="close" title="${t('close')} (Esc)" aria-label="${t('close')}">✕</button></header><div class="ak-b" aria-live="polite"></div><form class="ak-f"><div class="ak-w"></div><div class="ak-i"><textarea rows="1" placeholder="${t('ak_ph')}" aria-label="${t('ak_ph')}"></textarea><button class="btn primary" aria-label="${t('send')}">${icon('up')}</button></div></form>`);
    const f = el.querySelector('form'); const i = f.querySelector('textarea'); const grow = () => { i.style.height = 'auto'; i.style.height = `${Math.min(160, i.scrollHeight + 2)}px`; }; i.oninput = grow;
    i.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } }; f.onsubmit = (e) => { e.preventDefault(); const q = i.value.trim(); if (!q || A.busy) return; i.value = ''; grow(); send(q); };
  }
  el.hidden = false; A.news = false; draw(); dot(); if (!matchMedia('(pointer: coarse)').matches || question) el.querySelector('textarea').focus({ preventScroll: true });
  if (!A.info || !A.info.available) { const r = await api('/api/assistant/info').catch(() => null); A.info = r?.ok ? r.data : { available: false }; draw(); if (!A.info.available) await choices(); }
  if (question && A.info.available && !A.busy) send(question); else if (question) el.querySelector('textarea').value = question;
}
export function closeAsk() { const el = panel(); if (!el || el.hidden) return; el.hidden = true; dot(); $('#askBtn')?.focus({ preventScroll: true }); }
export const toggleAsk = () => (isOpen() ? closeAsk() : openAsk());
async function send(q) {
  const where = whereNow(); A.who = false; A.chat = A.chat.filter((m) => !m.bad); if (q) A.chat.push({ role: 'user', content: q }); A.busy = true; draw(); dot();
  const r = await api('/api/assistant', { method: 'POST', body: { messages: A.chat.map(({ role, content }) => ({ role, content })), where: where === A.skip ? '' : where } }).catch((e) => ({ ok: false, data: { error: e.message } })); A.busy = false;
  const bad = !r.ok || r.data.error; const why = r.data.code || (r.status === 503 ? 'none' : ''); const f = r.data.more || {}; const said = has(`ak_e_${why}`) ? t(`ak_e_${why}`, { x: A.info?.provider === 'ollama' ? 'Ollama' : A.info?.provider || '', m: f.model || '', a: gb(f.needMB), b: gb(f.freeMB) }) : ''; A.chat.push(bad ? { role: 'assistant', bad: true, content: said || t('ak_e_failed'), more: why === 'gpu_short' ? '' : String(r.data.error || r.status || '').slice(0, 260) } : { role: 'assistant', content: r.data.reply || t('ak_empty'), proposals: r.data.proposals || [] }); keep(); if (!isOpen()) A.news = true; draw(); dot();
}
async function choices() { if (!A.tools) { const a = await api('/api/agents').catch(() => null); A.tools = a?.ok ? a.data.tools.filter(isReady) : []; } draw(); }
// another one answers from now on; only ever on this click, because it may count towards a plan
async function use(b) {
  b.disabled = true; const r = await api('/api/settings', { method: 'POST', body: { ai: { provider: b.dataset.with } } }); if (!r.ok) { b.disabled = false; return toast(`✕ ${r.data.error}`, 6000); }
  const x = await api('/api/assistant/info').catch(() => null); A.info = x?.ok ? x.data : { available: false }; A.who = false; draw(); const i = panel().querySelector('textarea'); if (A.info.available && i.value.trim()) panel().querySelector('form').requestSubmit(); else i.focus();
}
function click(e) {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.ask) return send(d.ask); if (d.prop) { const [i, k] = d.prop.split(':').map(Number); const p = A.chat[i]?.proposals?.[k]; return p && act(p.service, p.action); }
  if (d.ak === 'use') return use(b); if (d.ak === 'who') { A.who = !A.who; draw(); return A.who && choices(); } if (d.ak === 'close') closeAsk(); else if (d.ak === 'new') { A.chat = []; keep(); draw(); panel().querySelector('textarea').focus(); } else if (d.ak === 'skip') { A.skip = whereNow(); draw(); } else if (d.ak === 'again') send('');
}
document.addEventListener('keydown', (e) => { if (S.cfg && e.key.toLowerCase() === 'j' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) { e.preventDefault(); toggleAsk(); } });
