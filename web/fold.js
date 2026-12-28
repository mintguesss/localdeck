// On a phone the bar at the bottom covers the end of the first screen. A page
// that opens with a block cut in half there looks untidy, so the picture above
// (or the space between the blocks) gives a little until an edge lands on it.
// Only while a page opens: nothing moves once somebody reads or scrolls.
const F = { until: 0, w: 0, seen: null, raf: 0 };
const GAP = 10; // between the block and the bar

// where something is on the page, whatever is still sliding into place
function box(el) { let y = 0; const h = el.offsetHeight; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return { el, a: y, b: y + h }; }

// Which edge to use: how far things have to move for it, plus what that edge is
// worth (a whole block is worth more than a row in it). `rate` is how far an edge
// moves for each step. An edge that runs through something else is no edge.
export function pick(edges, pieces, line, min, max) {
  let best = null;
  for (const { y, cost, rate = 1 } of edges) {
    if (rate <= 0) { if (Math.abs(line - y) > 3) continue; } else if ((line - y) / rate < min || (line - y) / rate > max) continue;
    if (pieces.some((p) => p.a < y - 3 && p.b > y + 3)) continue;
    const c = Math.abs(line - y) + cost + (pieces.some((p) => p.text && p.a >= y - 3 && p.a < y + GAP - 1) ? 70 : 0); // the top of the next line would peep out
    if (!best || c < best.c) best = { c, d: rate > 0 ? (line - y) / rate : 0 };
  }
  return best ? best.d : 0;
}

const own = (view, k) => parseFloat(view.style.getPropertyValue(k)) || 0;
const words = (e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.data.trim());
const boxed = (e, wide) => { if (e.offsetHeight < 34 || e.offsetWidth < wide * 0.36 || e.matches('button, .btn, input, select, a.btn, .seg, .subtabs')) return false; const s = getComputedStyle(e); return s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.backgroundImage !== 'none' || parseFloat(s.borderTopWidth) > 0; };

function fit() {
  const view = document.querySelector('#view'); const nav = document.querySelector('.bottomnav'); if (!view || !nav?.getClientRects().length || innerWidth > 860 || scrollY > 4 || performance.now() > F.until) return;
  const line = nav.getBoundingClientRect().top - GAP; const stage = view.querySelector('.cl-stage:not([hidden], .flat, .near, .wait, .wide)'); const pic = stage?.querySelector('.cl-pic');
  const edges = []; const pieces = [];
  for (const e of view.querySelectorAll('*')) {
    const r = e.getBoundingClientRect(); if (!r.height || Math.abs(r.bottom - line) > 260 || e.closest('.cl-pic, svg')) continue;
    if (words(e) && r.height < 200) { const p = box(e); pieces.push({ ...p, text: true }); edges.push({ el: e, y: p.b, cost: 160 }); } // no line of text may be cut: the end of one will do when nothing better is near
    if (e.matches('.cl-tag, .cl-cap, li, tr') || boxed(e, view.offsetWidth)) { const p = box(e); edges.push({ el: e, y: p.b, cost: e.matches('.glass.card') || e.parentElement === view ? 0 : e.matches('tr') ? 60 : 25 }); if (r.height < 200 && !e.matches('.glass.card')) pieces.push(p); }
  }
  if (pic) { edges.push({ y: box(stage).b, cost: 0 }); const base = pic.offsetHeight - own(view, '--snap'); const was = own(view, '--snap'); return set(view, '--snap', was + pick(edges, pieces, line, -Math.min(110, base * 0.3) - was, Math.min(180, base * 0.8) - was)); }
  const was = own(view, '--spread'); view.style.setProperty('--spread', `${was + 4}px`); for (const q of edges) q.rate = (box(q.el).b - q.y) / 4; view.style.setProperty('--spread', `${was}px`);
  set(view, '--spread', was + pick(edges, pieces, line, -6 - was, 22 - was));
}
const set = (view, k, v) => { const r = Math.round(v * 10) / 10; if (Math.abs(r - own(view, k)) >= 0.4) view.style.setProperty(k, `${r}px`); };
const soon = () => { if (!F.raf && performance.now() < F.until) F.raf = requestAnimationFrame(() => { F.raf = 0; fit(); }); };

// a page is opened: measure anew, and go on measuring while its numbers arrive
export function foldOpen() {
  const view = document.querySelector('#view'); if (!view) return; view.style.removeProperty('--snap'); view.style.removeProperty('--spread'); F.until = performance.now() + 3000; F.w = innerWidth;
  F.seen?.disconnect(); F.seen = new ResizeObserver(soon); F.seen.observe(view); fit(); soon();
}
// turned on its side, or a different window: once more, if nobody has scrolled yet
if (globalThis.addEventListener) {
  addEventListener('resize', () => { if (innerWidth !== F.w && F.seen && scrollY < 5) foldOpen(); });
  // a finger on the page: from now on it stays as it is
  for (const e of ['pointerdown', 'wheel', 'keydown']) addEventListener(e, () => { F.until = 0; }, { passive: true, capture: true });
}
