// The computer's own record: processor, temperatures and network over hours or
// weeks, in three lanes that share one time axis. Pointing at a moment reads
// all three at once.
import { $, S, api, html, raw, set } from './app.js';
import { ROOT } from './base.js';
import { t, getLang } from './i18n.js';
import { cpuTempSteps, fold } from './pages.js';

const V = { days: 1, data: null, for: 0 }; const L = 8; const R = 52; const GAP = 30;
const TEMP = ['var(--s2)', 'var(--s4)', 'var(--s5)', 'var(--s7)', 'var(--s1)'];
export const amount = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e11 ? 0 : 1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.round(b / 1e3)} KB`);
const speed = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(b >= 1e7 ? 0 : 1)} MB/s` : `${Math.round(b / 1e3)} KB/s`);
const day = (ts, o = { weekday: 'short' }) => new Date(ts).toLocaleDateString(getLang(), o); const clock = (ts) => new Date(ts).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
const when = (ts) => (V.days <= 1 ? clock(ts) : V.days <= 7 ? `${day(ts)} ${clock(ts)}` : `${day(ts, { month: 'numeric', day: 'numeric' })} ${clock(ts)}`);
const cards = () => S.st?.gpus || []; const nameOf = (id) => (id === 'cpu' ? 'CPU' : cards().length > 1 ? `GPU ${id}` : t('vt_gpu_c'));
// a round number just above the highest, so that the top line can be read
const above = (n) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, n))); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= n); };

const runsOf = (s, has, gap) => { const out = []; let last = null; for (const p of s) { if (!has(p)) { last = null; continue; } if (last == null || p.t - last > gap) out.push([]); out.at(-1).push(p); last = p.t; } return out; };
const path = (l) => `M${l.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}`;
const band = (run, x, top, bot) => `${path([...run.map((p) => [x(p.t), top(p)]), ...run.slice().reverse().map((p) => [x(p.t), bot(p)])])}Z`;

export function lanes(d, W) {
  const s = d.series; const gap = d.stepMs * 1.6; const x = (ts) => L + (W - L - R) * (ts - d.from) / Math.max(1, d.to - d.from); let y0 = 26; const out = []; const read = [];
  const lane = (title, h, draw, names = []) => { const top = y0; out.push(`<text class="vt-t" x="${L}" y="${top - 9}">${title}${names.map(([n, c]) => `<tspan dx="14" fill="${c}">●</tspan><tspan dx="5" class="vt-s">${n}</tspan>`).join('')}</text>`); draw(top, h); y0 += h + GAP + 16; };
  const rule = (y, label) => `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="axis-text" x="${W - R + 7}" y="${y + 5}">${label}</text>`;
  lane(t('cpu'), 110, (top, h) => {
    const y = (v) => top + h * (1 - v / 100); out.push(rule(y(0), '0'), rule(y(50), '50'), rule(y(100), '100%'));
    for (const run of runsOf(s, (p) => p.c != null, gap)) out.push(`<path d="${band(run, x, (p) => y(p.C), (p) => y(p.c))}" fill="var(--s1)" fill-opacity=".2"/>`, `<path d="${band(run, x, (p) => y(p.c), () => y(0))}" fill="var(--s1)" fill-opacity=".42"/>`, `<path d="${path(run.map((p) => [x(p.t), y(p.c)]))}" class="vt-l" stroke="var(--s1)"/>`);
    read.push((p) => (p.c == null ? null : [t('cpu'), 'var(--s1)', `${p.c}%`, p.C > p.c + 4 ? t('vt_peak', { x: `${p.C}%` }) : '']));
  });
  if (d.temp.length) lane(t('vt_temp'), 90, (top, h) => {
    const hi = Math.max(90, ...d.temp.map((z) => z.max + 4)); const lo = 20; const y = (v) => top + h * (1 - (Math.max(lo, v) - lo) / (hi - lo)); out.push(rule(y(40), '40°'), rule(y(60), '60°'), rule(y(80), '80°'));
    d.temp.forEach((z, i) => { const get = (p) => (z.id === 'cpu' ? p.k : p.g?.[z.id]); const c = TEMP[i % TEMP.length]; for (const run of runsOf(s, get, gap)) out.push(`<path d="${band(run, x, (p) => y(get(p)[1]), (p) => y(get(p)[0]))}" fill="${c}" fill-opacity=".16"/>`, `<path d="${path(run.map((p) => [x(p.t), y(get(p)[0])]))}" class="vt-l" stroke="${c}"/>`); read.push((p) => (get(p) ? [nameOf(z.id), c, `${get(p)[0]}°`, get(p)[1] > get(p)[0] + 1 ? t('vt_peak', { x: `${get(p)[1]}°` }) : ''] : null)); });
  }, d.temp.map((z, i) => [nameOf(z.id), TEMP[i % TEMP.length]]));
  if (d.net) lane(t('vt_net'), 120, (top, h) => {
    const most = above(Math.max(1e5, ...s.map((p) => Math.max(p.d || 0, p.u || 0)))); const mid = top + h / 2; const up = (v) => mid + (h / 2 - 2) * Math.sqrt(Math.min(1, v / most)); const down = (v) => mid - (h / 2 - 2) * Math.sqrt(Math.min(1, v / most));
    out.push(rule(down(most), speed(most).replace('/s', '')), rule(mid, '0'), rule(up(most), speed(most).replace('/s', '')));
    for (const run of runsOf(s, (p) => p.d != null, gap)) out.push(`<path d="${band(run, x, (p) => down(p.d), () => mid)}" fill="var(--s3)" fill-opacity=".55"/>`, `<path d="${band(run, x, () => mid, (p) => up(p.u))}" fill="var(--s7)" fill-opacity=".6"/>`);
    read.push((p) => (p.d == null ? null : [t('vt_down'), 'var(--s3)', speed(p.d), '']), (p) => (p.u == null ? null : [t('vt_up'), 'var(--s7)', speed(p.u), '']));
  }, [[t('vt_down'), 'var(--s3)'], [t('vt_up'), 'var(--s7)']]);
  const H = y0 - 8; const ends = [0, 0.25, 0.5, 0.75, 1].filter((f) => W > 560 || f !== 0.25 && f !== 0.75); const times = ends.map((f, i) => { const ts = d.from + (d.to - d.from) * f; return `<text class="axis-text" x="${x(ts)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === ends.length - 1 ? 'end' : 'middle'}">${V.days > 7 ? day(ts, { month: 'numeric', day: 'numeric' }) : V.days > 1 ? day(ts) : clock(ts)}</text>`; }).join('');
  return { svg: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('pc_history')}">${out.join('')}${times}<line class="cross" y1="14" y2="${H - 24}" visibility="hidden"/><rect x="${L}" y="0" width="${W - L - R}" height="${H - 20}" fill="transparent"/></svg>`, read, x, W };
}

function draw(d) {
  const el = $('#vtLanes'); if (!el) return; const pic = lanes(d, Math.max(320, el.clientWidth || 900)); set(el, html`<div class="chart">${raw(pic.svg)}<div class="tip" hidden></div></div>`);
  const svg = el.querySelector('svg'); const tip = el.querySelector('.tip'); const cross = el.querySelector('.cross');
  const move = (e) => {
    const r = svg.getBoundingClientRect(); const ts = d.from + ((e.clientX - r.left) * pic.W / r.width - L) / (pic.W - L - R) * (d.to - d.from); let p = d.series[0]; for (const q of d.series) if (Math.abs(q.t - ts) < Math.abs(p.t - ts)) p = q; const off = Math.abs(p.t - ts) > d.stepMs * 1.6;
    const at = pic.x(off ? ts : p.t); cross.setAttribute('x1', at); cross.setAttribute('x2', at); cross.setAttribute('visibility', 'visible');
    set(tip, html`<div class="faint small">${when(off ? ts : p.t)}</div>${off ? html`<div>${t('vt_off')}</div>` : pic.read.map((f) => f(p)).filter(Boolean).map(([n, c, v, more]) => html`<div class="r"><span><i class="sw" style="background:${c}"></i>${n}</span><b class="num">${v}</b></div>${more ? html`<div class="r faint small"><span></span><span class="num">${more}</span></div>` : ''}`)}`);
    tip.hidden = false; const px = at * r.width / pic.W; tip.style.left = `${px > r.width / 2 ? Math.max(0, px - tip.offsetWidth - 14) : px + 14}px`; tip.style.top = '18px';
  };
  svg.onpointermove = move; svg.onpointerdown = move; svg.onpointerleave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
}

// down and up of each day, back to back
function netDays(n) {
  const l = n.days.slice(-31); const most = Math.max(1, ...l.map((x) => Math.max(x.down, x.up)));
  return html`<div class="vt-days" style="--n:${l.length}">${l.map((x) => html`<div title="${day(x.t, { month: 'numeric', day: 'numeric', weekday: 'short' })} · ${t('vt_down')} ${amount(x.down)} · ${t('vt_up')} ${amount(x.up)}"><i class="d" style="height:${(x.down / most * 100).toFixed(1)}%"></i><i class="u" style="height:${(x.up / most * 100).toFixed(1)}%"></i><span>${l.length > 12 ? new Date(x.t).getDate() % 5 === 0 ? new Date(x.t).getDate() : '' : day(x.t)}</span></div>`)}</div>`;
}
const at = (ts) => `${V.days > 1 ? day(ts, V.days > 7 ? { month: 'numeric', day: 'numeric' } : { weekday: 'long' }) : ''} ${clock(ts)}`.trim();
function facts(d) {
  const c = d.cpu; const hot = [...d.temp].sort((a, b) => b.max - a.max)[0]; const why = { win32: 'vt_no_win', darwin: 'vt_no_mac', linux: 'vt_no_linux' }[d.os];
  return html`<div class="vt-f">
    ${c ? html`<div><h3>${t('vt_busy')}</h3>${c.busy ? html`<b class="num">${c.busy.pct}%</b><p>${t('vt_busy_at', { x: at(c.busy.t) })}${c.busy.who ? html`<br>${t('vt_busy_who', { x: c.busy.who.name, n: c.busy.who.pct })}` : ''}</p>` : html`<b class="num">${c.most.pct}%</b><p>${at(c.most.at)}</p>`}<p class="faint">${t('vt_avg', { x: `${c.avg}%` })}</p></div>` : ''}
    ${hot ? html`<div><h3>${t('vt_hot')}</h3><b class="num">${hot.max}°</b><p>${nameOf(hot.id)}<br>${at(hot.at)}</p><p class="faint">${t('vt_avg', { x: d.temp.map((z) => `${d.temp.length > 1 ? `${nameOf(z.id)} ` : ''}${z.avg}°`).join(getLang() === 'en' ? ', ' : '、') })}</p></div>` : ''}
    ${d.net ? html`<div class="vt-n"><h3>${t('vt_used')}</h3><div class="vt-nn"><span><i class="sw" style="background:var(--s3)"></i>${t('vt_down')} <b class="num">${amount(d.net.down)}</b></span><span><i class="sw" style="background:var(--s7)"></i>${t('vt_up')} <b class="num">${amount(d.net.up)}</b></span></div>${d.net.days.length > 2 ? netDays(d.net) : ''}</div>` : ''}
  </div>${!d.temp.some((z) => z.id === 'cpu') && why ? fold('vt-no', t('vt_no'), d.os === 'win32' ? cpuTempSteps() : html`<p class="muted">${t(why)}</p>`) : ''}`;
}

// ---------- the tab ----------
export async function vitals(body, get) {
  const d = await get(`history?days=${V.days}`); if (!d || !$('#pcTabs a.on[href$="/history"]')) return; V.data = d; const n = d.now;
  body(html`<section class="glass card"><h2>${t('pc_history')}<span class="spacer"></span><span class="seg">${[[0.05, 'last_hour'], [1, 'days_1'], [7, 'days_7'], [30, 'days_30']].map(([x, k]) => html`<button type="button" class="${V.days === x ? 'on' : ''}" data-vt="${x}">${t(k)}</button>`)}</span></h2>
    ${n ? html`<p class="vt-now muted">${t('vt_now')} <span>${t('cpu')} <b class="num">${n.cpu}%${n.cpuC != null ? ` · ${n.cpuC}°` : ''}</b></span>${n.gpus.map((g) => html`<span>${nameOf(g.i)} <b class="num">${g.c}°</b></span>`)}${n.down != null ? html`<span>↓ <b class="num">${speed(n.down)}</b></span><span>↑ <b class="num">${speed(n.up)}</b></span>` : ''}</p>` : ''}
    ${d.series.length > 1 ? html`<div id="vtLanes"></div>` : html`<p class="muted">${t('vt_wait')}</p>`}</section>
    ${d.series.length > 1 ? html`<section class="glass card calm">${facts(d)}</section><p class="faint vt-e">${t('vt_note', { n: d.keepDays })} <a href="${ROOT}/api/computer/history.csv?days=30" download>${t('vt_csv')}</a></p>` : ''}`);
  if (d.series.length > 1) draw(d); document.querySelectorAll('[data-vt]').forEach((b) => { b.onclick = () => { V.days = Number(b.dataset.vt); vitals(body, get); }; });
}
addEventListener('resize', () => { clearTimeout(V.for); V.for = setTimeout(() => { if (V.data?.series.length > 1 && $('#vtLanes')) draw(V.data); }, 150); });
