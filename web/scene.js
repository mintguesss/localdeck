// The rig style brings its own pictures. They are only fetched when it is on.
import { S } from './app.js';

let mod = null; let coming = null; let gone = false; const on = () => document.documentElement.dataset.style === 'rig'; export const rig = on;
export async function scenePlace() {
  if (!on()) return mod?.leave(); if (!mod) { if (!coming) for (const f of ['gl', 'kit', 'panels', 'scenes', 'things']) import(`./rig/${f}.js`).catch(() => {}); coming ||= import('./rig/stage.js').then((m) => { mod = m; }).catch(() => { gone = true; }); await coming; }
  const view = document.querySelector('#view'); if (mod && view && on()) safe(() => mod.place(view, S.view));
}
// a picture that fails must never take the page with it
function safe(fn) { try { fn(); } catch (e) { console.warn('rig:', e); try { mod.leave(); } catch { /* not there */ } } }
// is there something to look at yet: the first picture, or a page or a computer that has none
export const sceneDrawn = () => !on() || gone || Boolean(mod?.drawn());
export const sceneUpdate = () => { if (mod && on()) safe(() => mod.update()); };
// chosen, left, or in another colour
let was = null; export function sceneLook() { const now = on(); if (was !== null && now !== was && S.cfg) S.redraw?.(); else if (now) mod?.relook(); was = now; }
