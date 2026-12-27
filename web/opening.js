// The opening: it stays until the page can show something true. Each step is a
// thing that is really done (reached the server, read this and that, drew the
// page), and when it takes long it says what it waits for.
import { t } from './i18n.js';

const box = () => { const el = document.querySelector('#splash'); return el && !el.classList.contains('bye') ? el : null; };
const put = (id, text) => { const e = document.querySelector(id); if (e && e.textContent !== text) e.textContent = text; };
const O = { n: 0, since: 0, timer: 0, part: 0, got: false }; const LEAST = 1100; const LONG = 75; // so that it does not only flash by; and when it is unusual

export const opening = () => Boolean(box());
export function openStep(n, text) { const el = box(); if (!el || n < O.n) return; O.n = n; el.dataset.n = n; put('#opSay', text); if (!O.timer) put('#opMore', ''); }
const stop = () => { clearInterval(O.timer); O.timer = 0; put('#opMore', ''); };

// LocalDeck itself has only just started and is still on its first round: part 1 to 3 of it.
export function openCold(part = 1, startedAt = '') {
  if (!box() || O.got) return; O.part = Math.max(O.part, Math.min(3, Number(part) || 1)); O.since ||= Date.parse(startedAt) || Date.now();
  const tick = () => {
    if (!box() || O.got) return stop(); const s = Math.max(0, Math.round((Date.now() - O.since) / 1000)); if (s > 2) put('#opMore', t(s > LONG ? 'op_long' : 'op_cold', { n: s }));
    if (s > LONG && !document.querySelector('#opGo')) { const b = document.createElement('button'); b.id = 'opGo'; b.type = 'button'; b.className = 'btn'; b.textContent = t('op_go'); b.onclick = () => openLeave(true); document.querySelector('.op-t')?.append(b); }
  };
  openStep(O.part, t(`op_c${O.part}`)); tick(); if (!O.timer) O.timer = setInterval(tick, 1000);
}
export function openData() { if (!box() || O.got) return; O.got = true; stop(); document.querySelector('#opGo')?.remove(); openStep(3, t('op_3')); }
// nobody answers: it may be starting again, so whoever calls this goes on asking
export function openLost() { if (!box()) return; put('#opSay', t('op_lost')); put('#opMore', t('op_lost_s')); }

export function openLeave(now = false) {
  const el = box(); if (!el || O.left) return; O.left = true; stop(); openStep(4, now ? '' : t('op_3')); document.querySelector('#opGo')?.remove();
  setTimeout(() => { el.classList.add('bye'); setTimeout(() => el.remove(), 750); }, now ? 0 : Math.max(320, LEAST - performance.now()));
}
