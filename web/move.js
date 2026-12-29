// Picking a project up and putting it into another group. With the mouse it
// starts as soon as the cover is pulled, with a finger after holding it for a
// moment, so scrolling stays scrolling. While it is held, the groups are at the
// bottom of the window, and those on the page take it too. Let go anywhere else,
// or press Escape, and nothing has happened. (The ⋯ and the project's own page
// do the same without dragging.)
import { S, html, set } from './app.js';
import { t } from './i18n.js';
import { coverP } from './inside.js';
import { ORDER, projects, stage, stageOf } from './projects.js';

const PICK = '#pjBoard .pb-n, #pjItems .li.pj, .cvrs a'; const HOLD = 380; const M = { wait: null, p: null, el: null, to: '' };
export const moving = () => Boolean(M.p); // nothing is redrawn under a project that is being held
const root = document.documentElement;

function lift() {
  const w = M.wait; M.wait = null; clearTimeout(w.timer); const p = S.projects.find((x) => x.id === w.id); if (!p) return; M.p = p; M.to = ''; const now = stageOf(p);
  const el = M.el = document.createElement('div'); el.className = 'mv'; el.setAttribute('aria-hidden', 'true');
  set(el, html`<div class="mv-t"><b>${t('mv_to', { x: p.name })}</b><div class="mv-l">${ORDER.map((k) => html`<div class="mv-z ${k === now ? 'mv-is' : ''}" data-zone="${k}"><b>${t(`stg_${k}`)}</b><span>${k === now ? t('mv_now') : S.projects.filter((x) => stageOf(x) === k).length}</span></div>`)}</div><p>${t(w.touch ? 'mv_off_touch' : 'mv_off')}</p></div><div class="mv-g">${coverP(p)}<b class="ellipsis">${p.name}</b></div>`);
  document.body.append(el); root.classList.add('mv-on'); w.src.classList.add('mv-src'); M.src = w.src; if (w.touch) navigator.vibrate?.(15); follow(w.x, w.y);
}
function follow(x, y) {
  const g = M.el.querySelector('.mv-g'); const low = y > innerHeight * .45; g.style.transform = `translate(${Math.min(x, innerWidth - g.offsetWidth - 20)}px, ${low ? y - g.offsetHeight - 24 : y}px)`; const at = document.elementsFromPoint(x, y).map((e) => e.closest('[data-zone]')).find(Boolean); const to = at?.dataset.zone || '';
  if (to === M.to && M.at === at) return; M.at?.classList.remove('mv-in'); M.at = at; M.to = to === stageOf(M.p) ? '' : to; if (M.to) at.classList.add('mv-in'); root.classList.toggle('mv-ok', Boolean(M.to));
}
function letGo(keep) {
  if (M.wait) { clearTimeout(M.wait.timer); M.wait = null; } if (!M.p) return; const { p, to } = M; M.p = null; M.to = ''; M.at?.classList.remove('mv-in'); M.at = null; M.el.remove(); M.src.classList.remove('mv-src'); root.classList.remove('mv-on', 'mv-ok');
  // the click that ends the pull must not open the project
  const no = (e) => { e.preventDefault(); e.stopPropagation(); }; addEventListener('click', no, { capture: true, once: true }); setTimeout(() => removeEventListener('click', no, true), 80);
  if (keep && to) stage(p, to); else projects();
}

addEventListener('pointerdown', (e) => {
  if (M.p) return letGo(false); // a second finger, or the other button
  const src = e.target.closest?.(PICK); if (!src || e.button || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey) return; const touch = e.pointerType !== 'mouse';
  clearTimeout(M.wait?.timer); M.wait = { src, touch, id: src.getAttribute('href').slice('#projects/'.length), x: e.clientX, y: e.clientY, timer: touch ? setTimeout(lift, HOLD) : 0 };
});
addEventListener('pointermove', (e) => {
  if (M.p) return follow(e.clientX, e.clientY); const w = M.wait; if (!w) return; if (!w.touch && !e.buttons) return letGo(false); const far = Math.hypot(e.clientX - w.x, e.clientY - w.y);
  if (w.touch) { if (far > 10) letGo(false); } else if (far > 6) { lift(); if (M.p) follow(e.clientX, e.clientY); }
});
addEventListener('pointerup', (e) => { if (M.p) follow(e.clientX, e.clientY); letGo(true); });
addEventListener('pointercancel', () => letGo(false)); addEventListener('blur', () => letGo(false)); addEventListener('hashchange', () => letGo(false));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && M.p) { e.preventDefault(); e.stopPropagation(); letGo(false); } }, true);
addEventListener('touchmove', (e) => { if (M.p) e.preventDefault(); }, { passive: false });
addEventListener('contextmenu', (e) => { if (M.p || M.wait?.touch) e.preventDefault(); });
