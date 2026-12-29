// One box that finds everything with a name, on every linked computer: pages,
// projects, services, conversations, to-dos and models. Ctrl+K, or "/".
import { $, S, html, set } from './app.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { AT } from './base.js';
import { asksSomething, search } from './compare.js';
import { openAsk } from './ask.js';
import { guideFind, openGuide } from './guide.js';

const W = { list: [], at: 0, hits: [], i: 0 }; const IC = { page: 'list', project: 'folder', service: 'server', talk: 'chat', todo: 'check', model: 'part', ask: 'spark', guide: 'eye' };
const PAGES = () => ['overview', 'computer', 'services', 'gpu', 'ai', 'projects', 'board', 'github', 'folio', 'models', 'maint', 'assistant', 'settings'].map((v) => ({ k: 'page', n: v === 'github' ? 'GitHub' : t({ folio: 'pf_t', board: 'pj_all' }[v] || v), h: v, w: { folio: 'portfolio repofolio', github: 'repo private 私有' }[v] || v, c: '' })).filter((x) => x.h !== 'assistant').concat(S.cfg?.linked ? [{ k: 'page', n: t('all_t'), h: 'all', w: 'all', c: '' }] : [], [['jobs', 'ai/jobs'], ['use', 'ai/use'], ['keys', 'ai/keys']].map(([k, h]) => ({ k: 'page', n: `${t('ai')} · ${t(`ai_tab_${k}`)}`, h, w: k, c: '' })), S.cfg?.linked ? ['batch', 'files'].map((k) => ({ k: 'page', n: `${t('all_t')} · ${t(`al_tab_${k}`)}`, h: `all/${k}`, w: t(`gd_${k}_w`), c: '' })) : [], guideFind());
const here = () => $('#findBox');

export async function openFind() {
  if (here()) return; const d = document.createElement('dialog'); d.id = 'findBox'; d.className = 'finder'; d.setAttribute('aria-label', t('fd_t')); document.body.append(d);
  set(d, html`<div class="fd-h">${icon('search')}<input id="fdIn" type="text" role="combobox" aria-expanded="true" aria-controls="fdList" placeholder="${t('fd_ph')}" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="button" class="btn sm" id="fdX">${t('close')}</button></div><div id="fdList" role="listbox"></div>`);
  d.onclose = () => d.remove(); d.onclick = (e) => { if (e.target === d || e.target.closest('#fdX')) d.close(); const a = e.target.closest('[data-i]'); if (a) go(Number(a.dataset.i)); };
  const i = $('#fdIn'); i.oninput = () => { W.i = 0; draw(); }; i.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); W.i = (W.i + (e.key === 'ArrowDown' ? 1 : -1) + W.hits.length) % Math.max(1, W.hits.length); draw(); } else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(W.i); } };
  d.showModal(); i.focus(); draw();
  // asked at this address itself, so everything is found also while it shows another computer
  if (Date.now() - W.at > 15000) { const r = await fetch('/api/all/find', { credentials: 'same-origin' }).then((x) => (x.ok ? x.json() : null)).catch(() => null); if (r) { W.list = r.list; W.here = r.here; W.at = Date.now(); if (here()) draw(); } }
}
function draw() {
  const q = $('#fdIn').value.trim(); W.hits = search([...PAGES(), ...W.list], q); if (q.length > 1) { const ask = { k: 'ask', n: q, c: '' }; W.hits = asksSomething(q) ? [ask, ...W.hits] : [...W.hits, ask]; } W.i = Math.min(W.i, Math.max(0, W.hits.length - 1)); const many = new Set(W.list.map((x) => x.c)).size > 1;
  set($('#fdList'), !q ? html`<p class="muted">${t('fd_hint')}</p>` : W.hits.length ? W.hits.map((x, i) => html`<button type="button" class="fd-i ${i === W.i ? 'on' : ''}" role="option" aria-selected="${i === W.i}" data-i="${i}">${icon(IC[x.k] || 'part')}<span class="grow"><b class="ellipsis">${x.n}</b><small class="ellipsis">${[t(`fd_${x.k}`), x.s].filter(Boolean).join(' · ')}</small></span>${many && !['page', 'ask'].includes(x.k) ? html`<span class="tag al-t">${x.c || W.here}</span>` : ''}</button>`) : html`<p class="muted">${t('fd_none')}</p>`);
  $('#fdList .on')?.scrollIntoView({ block: 'nearest' });
}
function go(i) {
  const x = W.hits[i]; if (!x) return; here().close(); if (x.k === 'ask') return openAsk(x.n); if (x.k === 'guide') return openGuide(x.h); const page = x.k === 'page' && AT && x.h !== 'all'; const base = page ? '' : x.c ? `/at/${encodeURIComponent(x.c)}/` : '/';
  if (page || base === (AT ? `/at/${encodeURIComponent(AT)}/` : '/')) location.hash = `#${x.h}`; else location.href = `${base}#${x.h}`;
}
document.addEventListener('keydown', (e) => { if (!S.cfg) return; const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable; if ((e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); openFind(); } });
