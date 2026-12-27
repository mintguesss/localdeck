// How far an update of LocalDeck has come. A step is over when that is known
// (the files are in place, it answers again, it has looked the computer over
// once). Inside a step the bar goes by how long the step took here last time,
// and never fills up by itself.
import { html } from './app.js';
import { t } from './i18n.js';
import { howFar } from './draw.js';

const RUN = new Map(); const USUAL = [5, 36, 12]; const LONG = 120; let timer = 0; // seconds; the longest one is Windows waiting half a minute before it starts a task's program again
const kept = () => { try { return JSON.parse(localStorage.getItem('ld-up-took') || '{}'); } catch { return {}; } };
const planOf = (name) => { const l = kept()[name]; return Array.isArray(l) && l.length === 3 && l.every((v) => v > 0) ? l.map((v) => Math.min(90, v)) : USUAL; };
const state = (x) => { const now = performance.now(); const s = Math.round((now - x.from) / 1000); return { pct: howFar(x.plan, x.n, (now - x.at) / 1000) * 100, s, u: Math.max(5, Math.round(x.plan.reduce((a, v) => a + v, 0) / 5) * 5) }; };
const words = (x, s) => (x.n > 3 ? ['', ''] : [t('ub_now', { n: x.n }), t(s.s > LONG ? 'ub_long' : 'ub_s', s)]);

export const upOn = (name) => RUN.has(name);
export function upStep(name, n) {
  const now = performance.now(); const x = RUN.get(name); if (!x) RUN.set(name, { n, from: now, at: now, took: [], plan: planOf(name) }); else if (n > x.n) { x.took[x.n - 1] = Math.max(1, Math.round((now - x.at) / 1000)); x.n = n; x.at = now; }
  timer ||= setInterval(draw, 250); draw();
}
// full for a moment, so that one sees it arrive
export async function upEnd(name, ok) {
  const x = RUN.get(name); if (!x) return; if (ok) { upStep(name, 4); if (x.took.filter(Boolean).length === 3) try { localStorage.setItem('ld-up-took', JSON.stringify({ ...kept(), [name]: x.took })); } catch { /* private window */ } await new Promise((r) => setTimeout(r, 900)); }
  RUN.delete(name); if (!RUN.size) { clearInterval(timer); timer = 0; }
}
export function upBar(name) {
  const x = RUN.get(name); if (!x) return ''; const s = state(x); const [a, b] = words(x, s);
  return html`<div class="ub ${x.n > 3 ? 'ok' : ''}" data-ub="${name}"><p><b>${t(x.n > 3 ? 'ub_ok' : `ub_${x.n}`)}</b><span>${a}</span></p><div class="ub-b" role="progressbar" aria-label="${t('ub_t', { x: name })}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(s.pct)}"><i style="width:${s.pct.toFixed(1)}%"></i></div><small class="num">${b}</small></div>`;
}
function draw() {
  for (const el of document.querySelectorAll('[data-ub]')) { const x = RUN.get(el.dataset.ub); if (!x) continue; const s = state(x); const [a, b] = words(x, s); const put = (q, v) => { const e = el.querySelector(q); if (e && e.textContent !== v) e.textContent = v; }; el.classList.toggle('ok', x.n > 3); put('b', t(x.n > 3 ? 'ub_ok' : `ub_${x.n}`)); put('span', a); put('small', b); el.querySelector('i').style.width = `${s.pct.toFixed(1)}%`; el.querySelector('.ub-b').setAttribute('aria-valuenow', Math.round(s.pct)); }
}
