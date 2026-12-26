// The picture on each page of the usual style (the home page keeps its own).
// Every page has a kind of its own; where things go is worked out in draw.js.
// They are flat drawings on purpose: models belong to the rig style.
import { S, html, raw, gb } from './app.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';
import { bubbles, cells, hill, treemap } from './draw.js';

export const wide = () => Math.max(280, (document.querySelector('#view')?.clientWidth || 1000) - (innerWidth < 760 ? 34 : 50)); const small = () => innerWidth < 760;
const p1 = (v) => `${v.toFixed(2)}%`; const hm = (d) => new Date(d).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// ---------- this computer: how full, as liquid in glass ----------
const WAVE = () => raw(`<svg viewBox="0 0 400 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6${Array.from({ length: 8 }, (_, i) => `Q${i * 50 + 25} ${i % 2 ? 12 : 0} ${i * 50 + 50} 6`).join('')}V12H0Z"/></svg>`);
export function tanks(l) {
  return html`<div class="tk-g">${l.map((x) => html`<a class="tk ${x.state || ''}" href="${x.href}" title="${x.name}: ${x.value} ${x.unit}"><div class="tk-l" style="height:${p1(Math.max(4, Math.min(100, x.used * 100)))}">${WAVE()}${WAVE()}</div><div class="tk-t"><span>${x.name}</span><b class="num">${x.value}<small>${x.unit}</small></b></div></a>`)}</div>`;
}

// ---------- space: what takes how much, as an area ----------
export function tiles(items, rest, say) {
  const W = wide(); const H = small() ? 460 : 400; const l = treemap([...items, ...(rest > 0 ? [{ n: rest, rest: true, kind: 'rest', name: t('pi_rest') }] : [])], W, H); const kinds = [...new Set(items.map((x) => x.kind))];
  return html`<div class="tm" style="aspect-ratio:${W}/${H}">${l.map((x) => { const st = `left:${p1(x.x / W * 100)};top:${p1(x.y / H * 100)};width:${p1(x.w / W * 100)};height:${p1(x.h / H * 100)}`; const words = x.w > 66 && x.h > 38 ? html`<b>${x.name}</b>${x.h > 62 ? html`<span class="num">${say(x.n)}</span>` : ''}` : ''; const cls = `tm-i ${x.kind}${x.w > 190 && x.h > 120 ? ' big' : ''}`; const tip = `${x.name}: ${say(x.n)}`; return x.dir ? html`<button type="button" class="${cls}" style="${st}" data-open="${x.path}" title="${tip}"><i>${words}</i></button>` : html`<div class="${cls}" style="${st}" title="${tip}"><i>${words}</i></div>`; })}</div>
    <div class="legend tm-k">${['yours', 'clean', 'app', 'keep', 'system'].filter((k) => kinds.includes(k)).map((k) => html`<span><i class="sw ${k}"></i>${t(`sg_${k}`)}</span>`)}</div>`;
}

// ---------- memory: who holds how much, as bubbles ----------
export function pool(items, colorOf) {
  const W = wide(); const H = small() ? 420 : 380; const l = bubbles(items.slice(0, small() ? 14 : 22), W, H);
  return html`<div class="bb" style="aspect-ratio:${W}/${H}">${l.map((x, i) => { const st = `left:${p1((x.x - x.r) / W * 100)};top:${p1((x.y - x.r) / H * 100)};width:${p1(x.r * 2 / W * 100)};--c:${colorOf(x)};animation-delay:-${(i * 1.7 % 9).toFixed(1)}s`; const words = x.r > 30 ? html`<b style="font-size:${Math.max(13, Math.min(22, x.r / 4)).toFixed(0)}px">${x.name}</b><span class="num">${gb(x.n)}</span>` : ''; const tip = `${x.name}: ${gb(x.n)}${x.can ? ` · ${t('end_app')}` : ''}`; return x.can ? html`<button type="button" class="bb-i can" style="${st}" data-end="${x.key}" title="${tip}">${words}</button>` : html`<div class="bb-i" style="${st}" title="${tip}">${words}</div>`; })}</div>`;
}

// ---------- network: who can reach what, as a radar ----------
export function radar(ports, nameOf) {
  const near = ports.filter((p) => p.scope === 'tailnet'); const far = ports.filter((p) => ['all', 'lan'].includes(p.scope)); const many = far.length > 15;
  const put = (l, r, turn) => l.map((p, i) => { const a = ((i + 0.5) / l.length - 0.5) * turn * Math.PI * 2 - Math.PI / 2; const k = r - (many && i % 2 ? 7.5 : 0); const st = `left:${p1(50 + Math.cos(a) * k)};top:${p1(50 + Math.sin(a) * k)}`; const cls = p.risky ? 'bad' : p.ok ? '' : 'new'; return p.dynamic ? html`<i class="rd-d ${cls}" style="${st}" title="${nameOf(p)}"></i>` : html`<span class="rd-p ${cls}" style="${st}" title="${p.port} ${nameOf(p)}">${p.port}</span>`; });
  return html`<div class="rd" role="img" aria-label="${t('net_all')}: ${far.map((p) => p.port).join(', ')}. ${t('net_tail')}: ${near.map((p) => p.port).join(', ')}"><i class="rd-r a"></i><i class="rd-r b"></i><i class="rd-r c"></i><i class="rd-s"></i><b class="rd-z a">${t('pi_far')}</b><b class="rd-z b">${t('pi_near')}</b><span class="rd-me">${icon('screen')}</span>${put(far, 43, 0.78)}${put(near, 22.5, 0.7)}</div>`;
}

// ---------- startup: what it all takes, as blocks on a shelf ----------
export function shelf(l) {
  const all = l.reduce((a, x) => a + x.nowMB, 0); if (!all) return ''; return html`<p class="sf-t">${t('pi_boot', { n: l.length, x: gb(all) })}</p><div class="sf">${l.sort((a, b) => b.nowMB - a.nowMB).map((x) => html`<div class="sf-i" style="flex:${x.nowMB}" title="${x.title}: ${gb(x.nowMB)}"><b class="ellipsis">${x.title}</b><span class="num">${gb(x.nowMB)}</span></div>`)}</div>`;
}

// ---------- services: the last two days, two hours to a cell ----------
const when = (h) => new Date(Date.now() - h * 3600000);
export function bits({ hours, h24 }, off = false) {
  const l = Array.from({ length: 24 }, (_, i) => { const v = hours.slice(i * 2, i * 2 + 2).filter((x) => x != null).map((x) => x / 100); return v.length ? (off ? Math.max(...v) : Math.min(...v)) : null; }); const kind = (v) => (v == null ? 'none' : v >= 0.98 ? 'up' : off ? (v > 0.02 ? 'up' : 'none') : v <= 0.02 ? 'down' : 'part');
  return html`<span class="tw-l">${t('pi_two')}</span><span class="tw" role="img" aria-label="${t('pi_two')}${h24 == null ? '' : `: ${Math.round(h24)}%`}">${l.map((v, i) => html`<i class="${kind(v)}" title="${when(48 - i * 2).toLocaleDateString(getLang(), { weekday: 'short' })} ${hm(when(48 - i * 2))} · ${t(`tw_${kind(v)}`)}"></i>`)}</span>`;
}
// when it was away, in words: hours next to each other are one break
export function gaps(hours) {
  const out = []; hours.forEach((v, i) => { if (v == null || v >= 98) return; const last = out.at(-1); if (last && last.to === i) { last.to = i + 1; last.min += (100 - v) * 0.6; } else out.push({ i, to: i + 1, min: (100 - v) * 0.6 }); });
  return out.map((g) => { const d = when(hours.length - g.i); const x = `${d.toLocaleDateString(getLang(), { weekday: 'short' })} ${hm(new Date(d).setMinutes(0))}`; return { min: g.min, say: g.min >= 90 ? t('sv_gone_h', { x, n: Math.round(g.min / 60) }) : t('sv_gone_m', { x, n: Math.max(1, Math.round(g.min)) }) }; });
}

// ---------- the graphics card: its memory as a board of cells ----------
export function board(parts, totalMB, colorOf, nameOf) {
  const l = cells(parts.map((x) => ({ id: x.id, n: x.mb })), totalMB, 120);
  return html`<div class="bd" role="img" aria-label="${parts.map((x) => `${nameOf(x.id)} ${gb(x.mb)}`).join(', ')}">${l.map((x, i) => (x ? html`<i style="--c:${colorOf(x.id)};--d:${i % 24}" title="${nameOf(x.id)}: ${gb(x.n)}"></i>` : html`<i class="no"></i>`))}</div><p class="bd-k">${t('pi_cell', { x: gb(totalMB / 120) })}</p>`;
}

// ---------- AI: conversations over the day, what is queued and when the limit opens ----------
export function days(sessions, recent, queue, resetAt, titleOf) {
  const now = Date.now(); const H = 3600000; const from = now - 12 * H; const to = Math.max(now + 3 * H, Math.min(now + 6 * H, (resetAt || 0) + H)); const x = (v) => p1((Math.max(from, Math.min(to, v)) - from) / (to - from) * 100); const w = (a, b) => p1((Math.max(from, Math.min(to, b)) - Math.max(from, Math.min(to, a))) / (to - from) * 100);
  const l = [...sessions, ...recent.filter((s) => s.since > from)].slice(0, 9); if (!l.length) return ''; const marks = []; for (let h = new Date(from).setMinutes(0, 0, 0) + H; h < to; h += H) if (new Date(h).getHours() % (small() ? 6 : 3) === 0) marks.push(h);
  return html`<div class="dy"><div class="dy-a"><b></b><div>${marks.map((m) => html`<span style="left:${x(m)}">${hm(m)}</span>`)}</div></div>${l.map((s) => { const n = queue.filter((q) => q.key === s.key).length; const start = s.startedAt || s.since - 0.4 * H; const end = s.state === 'busy' ? now : s.since; return html`<div class="dy-r ${s.state}"><b class="ellipsis">${titleOf(s)}</b><div><i class="dy-b ${end < from ? 'old' : ''}" style="left:${x(start)};width:${w(start, Math.max(end, from))}"></i>${s.state === 'waiting' ? html`<i class="dy-w" style="left:${x(end)};width:${w(end, now)}"></i>` : ''}${n ? html`<span class="dy-q" style="left:${x(resetAt && resetAt > now ? resetAt : now + 0.6 * H)}" title="${t('pi_queue', { n })}">${n}</span>` : ''}</div></div>`; })}
    <div class="dy-o"><b></b><div><i class="dy-now" style="left:${x(now)}"><span>${t('pi_now')}</span></i>${resetAt && resetAt > now && resetAt < to ? html`<i class="dy-z" style="left:${x(resetAt)}"><span>${t('pi_reset', { x: hm(resetAt) })}</span></i>` : ''}</div></div></div>`;
}

// ---------- projects: twelve weeks of work, as hills ----------
export function hills(l) {
  const max = Math.max(3, ...l.flatMap((p) => p.weeks)); const h = 62;
  return html`<div class="hl"><div class="hl-g">${l.map((p, i) => html`<a class="hl-r" href="#projects/${p.id}" style="z-index:${i + 1}"><b class="ellipsis">${p.name}</b><svg viewBox="0 -4 600 ${h + 4}" preserveAspectRatio="none" role="img" aria-label="${t('weeks_12', { n: p.weeks.reduce((a, b) => a + b, 0) })}">${raw(`<path class="f" d="${hill(p.weeks, 600, h, max)}"/><path class="l" d="${hill(p.weeks, 600, h, max).replace(/^M0 \d+L/, 'M').replace(/L600 \d+Z$/, '')}"/>`)}</svg><span class="num">${p.weeks.at(-1) || ''}</span></a>`)}</div><div class="hl-x" aria-hidden="true"><b></b><span><i>${t('pi_w12')}</i><i>${t('pi_w6')}</i><i>${t('pi_w0')}</i></span><span></span></div></div>`;
}

// ---------- models: how much each needs against the card, as a skyline ----------
export function skyline(l, freeMB, totalMB, sel) {
  const max = Math.max(totalMB * 1.12, ...l.map((x) => Math.min(x.mb, totalMB * 1.6))); const y = (v) => p1(Math.min(100, v / max * 100));
  return html`<div class="sk"><div class="sk-b"><div class="sk-c"><i class="sk-l all" style="bottom:${y(totalMB)}"><span>${t('fit_card')} ${gb(totalMB)}</span></i><i class="sk-l now" style="bottom:${y(freeMB)}"><span>${t('pi_free')} ${gb(freeMB)}</span></i>${l.map((x) => html`<a class="sk-i ${x.state} ${x.mb > totalMB * 1.6 ? 'cut' : ''}" href="${x.href}" title="${x.name}: ${gb(x.mb)}"><i style="height:${y(x.mb)}"></i><span><b class="num">${gb(x.mb)}</b>${x.name}</span></a>`)}</div></div></div>
    <div class="legend"><span><i class="sw sk-1"></i>${t('pi_fits')}</span><span><i class="sw sk-2"></i>${t('pi_wait')}</span><span><i class="sw sk-3"></i>${t('pi_big')}</span></div>`;
}
