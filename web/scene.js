// The rig style brings its own pictures. They are only fetched when it is chosen.
import { S } from './app.js';

let mod = null; let coming = null; const on = () => document.documentElement.dataset.style === 'rig'; export const rig = on;
export async function scenePlace() {
  if (!on()) return mod?.leave(); if (!mod) { coming ||= Promise.all([import('./rig/stage.js'), new Promise((ok) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'rig/rig.css'; l.onload = l.onerror = ok; document.head.append(l); })]).then(([m]) => { mod = m; }).catch(() => {}); await coming; }
  const view = document.querySelector('#view'); if (mod && view && on()) safe(() => mod.place(view, S.view));
}
// a picture that fails must never take the page with it
function safe(fn) { try { fn(); } catch (e) { console.warn('rig:', e); try { mod.leave(); } catch { /* not there */ } } }
export const sceneUpdate = () => { if (mod && on()) safe(() => mod.update()); };
// chosen, left, or in another colour
let was = null; export function sceneLook() { const now = on(); if (was !== null && now !== was && S.cfg) S.redraw?.(); else if (now) mod?.relook(); was = now; }
