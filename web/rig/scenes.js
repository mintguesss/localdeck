// What stands on the stage of each page, and which numbers move it. A scene says
// how to build its model (`key` changes when it has to be built anew), sets the
// levels from what the page already knows, and writes its labels.
import { S, html, ago, gb, big, one, bytes, curGpu, svcName, seriesColor, svcState } from '../app.js';
import { t } from '../i18n.js';
import { alertText } from '../signin.js';
import { guestsOf, kindOf, needsOf } from '../compare.js';
import { rowsNow } from '../all.js';
import { FOLDER } from '../pages.js';
import { needs, stageOf } from '../projects.js';
import { AI_NAME } from '../agents.js';
import { okNow } from '../library.js';
import { focusNow, lotsFrom, panelOf, partNow } from './panels.js';
import { partName } from '../ask.js';
import { goTo } from '../machines.js';
import { sceneUpdate } from '../scene.js';
import { bootFace, bootGo, bootList, bootOn, bootSays, bootSum } from '../startup.js';
import { bubble, cabinet, cable, card, cubes, dominoes, laptop, monitor, nas, phone, plugs, shelf, sign, tank, tower, town, tray } from './things.js';

const pct = (v) => Math.round(v ?? 0); const portable = () => S.cfg?.battery ?? /laptop|mobile/i.test(S.st?.gpu?.name || '');
// a level from 0 to 1 on every part with that name; amber and red when it is nearly full
function level(m, id, v, tools, { warn = 0.88, bad = 0.95, ink = null } = {}) { for (const p of m.parts) if (p.id === id || (id.endsWith('*') && p.id.startsWith(id.slice(0, -1)))) { p.level = Math.max(0, Math.min(1, v)); p.fill = ink ? tools.ink(ink) : v >= bad ? tools.tone.critical : v >= warn ? tools.tone.warning : null; } }
// the same for a body that stands as high as it is full
function fluid(m, id, v, tools, warn = 0.88, bad = 0.95) { const p = m.get(id); if (!p) return; p.size = [1, Math.max(0.012, Math.min(1, v)), 1]; p.fill = v >= bad ? tools.tone.critical : v >= warn ? tools.tone.warning : tools.tone.fill; p.glow = tools.tone.liquid; }
// a thin line that glows in one colour; on the white model it is only coloured
function glow(m, id, ink, tone, power = 1.5) { const p = m.get(id); if (p) { p.fill = ink; p.glow = tone.neon ? power : 0; } }
// one amount spread over several parts, one after the other
function spread(m, ids, v, tools, o) { ids.forEach((id, i) => level(m, id, v * ids.length - i, tools, { warn: 9, bad: 9, ink: v >= 0.95 ? 'var(--critical)' : v >= 0.88 ? 'var(--warning)' : null, ...o })); }
const users = (l) => (l.length ? html`<ul>${l.map(([n, v]) => html`<li><span class="ellipsis">${n}</span><b class="num">${v}</b></li>`)}</ul>` : '');
const label = (name, value, unit, { sub = '', by = [], full = null } = {}) => html`<h3>${name}</h3><p class="cl-v num">${value}<small>${unit}</small></p>${full == null ? '' : html`<div class="cl-r" role="img" aria-label="${Math.round(full * 100)}%"><i style="width:${Math.min(100, full * 100).toFixed(1)}%"></i></div>`}${sub ? html`<p class="cl-s">${sub}</p>` : ''}${users(by)}`;

// the few words a part carries itself on a phone
const tiny = (name, v, dot = '', full = parseFloat(v) / 100) => html`<span class="cl-m">${dot ? html`<i class="cl-dot" style="background:${dot}"></i>` : ''}<span>${name}</span><b class="num">${v}</b>${dot || !(full >= 0) ? '' : html`<u style="--v:${Math.min(1, full).toFixed(2)}"></u>`}</span>`; const share = (v) => `${Math.round(v * 100)}%`;

// ---------- this computer, taken apart ----------
const vramBy = () => { const g = curGpu(); const st = S.st; if (!g) return []; const l = S.cfg.services.map((s) => [svcName(s.id), st.vramByGpu?.[g.index] ?? st.statuses?.[s.id]?.vramByGpu?.[g.index] ?? st.statuses?.[s.id]?.vramMB ?? 0, s.id]).filter((x) => x[1] > 0); const o = st.unclaimedByGpu ? st.unclaimedByGpu[g.index] : st.unclaimedVramMB; if (o > 200) l.push([t('other'), o, '']); return l.sort((a, b) => b[1] - a[1]); };
const overview = {
  // a part one goes up to: where to stand, how much room it gets, how soft the rest becomes
  focus: focusNow, panel: panelOf, soft: 0.0075, tip: (p) => (/^(cpu|gpu|ram|disk\d)$/.test(p.pick) ? t('pn_open', { x: partName(p.pick) }) : ''),
  stand(f) { return portable() ? [-0.3, 0.5] : { gpu: [-0.42, 0.16], cpu: [-0.62, 0.2], ram: [-0.5, 0.12] }[f] || [-0.3, 0.1]; },
  close: (f, wide) => (wide ? { gpu: [0.05, 0.2, 0.5, 0.86], cpu: [0.06, 0.14, 0.5, 0.86] }[f] || [0.14, 0.18, 0.44, 0.82] : { gpu: [0.06, 0.14, 0.94, 0.86], cpu: [0.08, 0.1, 0.92, 0.9] }[f] || [0.24, 0.14, 0.76, 0.86]),
  title: 'cl_t_overview', slim: 0.66, axes: ['cooler', 'gpu', 'ram2', 'disk0'], cam: { yaw: -0.72, pitch: 0.3, fov: 0.3 },
  key() { const st = S.st; if (!st?.at) return null; return `${portable()}|${(st.disks || []).length}|${Boolean(st.gpu)}`; },
  build(m) { const st = S.st; const disks = (st.disks || []).map((d) => d.name); if (portable()) { laptop(m, { inside: true, k: 1.25 }); this.cam = { yaw: -0.38, pitch: 0.4, fov: 0.24 }; this.axes = ['main', 'gpu', 'disk0']; } else { tower(m, { disks, gpu: Boolean(st.gpu) }); this.cam = { yaw: -0.72, pitch: 0.3, fov: 0.3 }; } },
  data(m, tools) {
    const st = S.st; const g = st.gpu; if (g?.totalMB) level(m, 'gpu', g.usedMB / g.totalMB, tools); const v = st.mem ? 1 - st.mem.freeMB / st.mem.totalMB : 0; spread(m, m.parts.filter((p) => /^ram\d/.test(p.id)).map((p) => p.id), v, tools); (st.disks || []).forEach((d, i) => level(m, `disk${i}`, d.usedGB / (d.usedGB + d.freeGB || 1), tools, { warn: 0.9, bad: 0.96 }));
  },
  tags() {
    const st = S.st; const g = st.gpu; const cpu = S.pulse?.cpuPct ?? st.cpuPct; const used = st.mem ? st.mem.totalMB - st.mem.freeMB : 0; const lap = portable(); const busy = S.pulse?.gpuPct ?? g?.utilPct;
    return [
      { id: 'cpu', pick: 'cpu', pin: lap ? 'main' : 'cooler', side: 'l', rank: 0, href: '#overview/cpu', tiny: cpu != null && tiny('CPU', `${pct(cpu)}%`), html: label('CPU', pct(cpu), '%', { full: (cpu || 0) / 100, sub: st.cpuC != null ? `${t('temp')} ${st.cpuC}°C` : '', by: (st.cpuBy || []).slice(0, 3).map((x) => [x.name, `${x.pct < 1 ? '<1' : Math.round(x.pct)}%`]) }) },
      g && { id: 'gpu', pick: 'gpu', pin: 'gpu', side: 'l', rank: 1, href: '#overview/gpu', at: lap ? 'up' : 'down', tiny: html`${busy == null ? '' : tiny('GPU', `${pct(busy)}%`)}${tiny(t('vram'), share(g.usedMB / g.totalMB))}`, kind: warn(g.usedMB / g.totalMB), html: html`${busy == null ? '' : label('GPU', pct(busy), '%', { full: busy / 100 })}${label(t('vram'), big(g.usedMB / 1024), `/ ${one(g.totalMB / 1024)} GB`, { full: g.usedMB / g.totalMB, sub: html`${g.name.replace(/^NVIDIA (GeForce )?/, '')}${g.tempC != null ? ` · ${g.tempC}°C` : ''}`, by: vramBy().slice(0, 3).map(([n, v]) => [n, gb(v)]) })}` },
      st.mem && { id: 'ram', pick: 'ram', pin: lap ? 'ram0' : 'ram3', side: 'r', rank: 0, at: lap ? 'down' : 'up', href: '#overview/ram', tiny: tiny(t('ram'), share(used / st.mem.totalMB)), kind: warn(used / st.mem.totalMB), html: label(t('ram'), big(used / 1024), `/ ${Math.round(st.mem.totalMB / 1024)} GB`, { full: used / st.mem.totalMB, by: (st.memBy || []).slice(0, 3).map((x) => [x.name, gb(x.mb)]) }) },
      ...(st.disks || []).slice(0, 3).map((d, i) => ({ id: `disk${i}`, pick: `disk${i}`, pin: `disk${lap ? 0 : i}`, side: 'r', rank: 9 - i, href: `#overview/disk${i}`, at: 'down', tiny: tiny(`${t('disk')} ${d.name}`, share(d.usedGB / (d.usedGB + d.freeGB || 1))), kind: warn(d.usedGB / (d.usedGB + d.freeGB), 0.9, 0.96), html: label(`${t('disk')} ${d.name}`, Math.round(d.usedGB), `/ ${Math.round(d.usedGB + d.freeGB)} GB`, { full: d.usedGB / (d.usedGB + d.freeGB || 1) }) })),
    ];
  },
  room: (w, h, c) => [c, 0.2, 1 - c, 0.97],
  mid() { if (this.focus()) return ''; const st = S.st; const must = S.cfg.services.filter((s) => !s.optional); const up = must.filter((s) => st.statuses?.[s.id]?.up).length; const n = (st.alerts || []).length; const bad = up < must.length || (st.alerts || []).some((x) => x.level === 'error'); return say(n ? t('lead_n', { n }) : up < must.length ? t('lead_down', { n: must.length - up }) : t('lead_ok'), t('lead_up', { n: up, m: must.length }), bad ? 'bad' : n ? 'warn' : ''); },
  screens() { return portable() ? { '': face({ name: S.cfg.ui?.name || S.cfg.ui?.host || '', ok: true, here: true, cpuPct: S.pulse?.cpuPct ?? S.st.cpuPct, mem: S.st.mem, gpu: S.st.gpu, alerts: S.st.alerts }) } : { lcd: lcd(S.pulse?.cpuPct ?? S.st.cpuPct) }; },
};
// the round screen on the pump
const lcd = (v) => (v == null ? '' : html`<div class="cl-lcd"><b class="num">${pct(v)}</b><span>CPU %</span></div>`);
const warn = (v, a = 0.88, b = 0.95) => (v >= b ? 'bad' : v >= a ? 'warn' : '');

// ---------- all computers ----------
// one that runs an older LocalDeck still says the basics, so it is not left blank
const rows = () => rowsNow().map((r) => { if (r.version) return r; const p = (S.st?.peers || []).find((x) => x.name === r.name); return p?.ok ? { ...r, gpu: p.gpu, cpuPct: p.cpuPct, memPct: p.memPct, battery: p.battery, live: true } : r; });
// the phones and tablets it is open on stand beside the computers
const guests = () => guestsOf(rows(), wide() ? 3 : rows().length > 2 ? 1 : 2); const guestAt = (pick) => { const m = /^g(\d+):/.exec(pick || ''); return m ? guests()[Number(m[1])] : null; }; const nameOf = (g) => g.name || t(g.kind === 'tablet' ? 'gs_tablet' : 'gs_phone');
const ramOf = (r) => (r.mem ? 1 - r.mem.freeMB / r.mem.totalMB : r.memPct != null ? r.memPct / 100 : null);
// what a computer shows on its own screen
function face(r) {
  if (!r.ok && !r.live) return html`<div class="cl-face off"><b class="cl-n">${r.name}</b><p>${t(`peer_${r.code}`, { x: '' })}</p></div>`; const bar = (n, v, x) => html`<div class="cl-f ${warn(v, 0.9, 0.96)}"><span>${n}</span><div class="cl-r"><i style="width:${Math.min(100, v * 100).toFixed(1)}%"></i></div><b class="num">${x}</b><em class="num">${share(v)}</em></div>`;
  const g = r.gpu; const m = r.mem; return html`<div class="cl-face"><b class="cl-n">${r.name}</b>${g ? bar(t('vram'), g.usedMB / g.totalMB, `${one(g.usedMB / 1024)} / ${gb(g.totalMB)}`) : ''}${m ? bar(t('ram'), 1 - m.freeMB / m.totalMB, `${one((m.totalMB - m.freeMB) / 1024)} / ${gb(m.totalMB)}`) : r.memPct != null ? bar(t('ram'), r.memPct / 100, `${pct(r.memPct)}%`) : ''}${r.cpuPct != null ? bar('CPU', r.cpuPct / 100, `${pct(r.cpuPct)}%`) : ''}</div>`;
}
const all = {
  // one's own computer opens here, another one is switched to
  tip(p) { const g = guestAt(p.pick); if (g) return `${nameOf(g)} · ${g.now ? t('gs_now') : t('gs_was', { x: ago(g.at) })}`; const r = rows()[Number(p.pick.split(':')[0])]; return r ? (r.here ? t('pn_open', { x: r.name }) : t('pn_switch', { x: r.name })) : ''; }, click(p) { const r = rows()[Number(p.pick.split(':')[0])]; if (r) { if (r.here) location.hash = '#overview'; else goTo(r.name); } },
  title: 'all_t', when: () => !sub(), apart: false, slim: 0.4, sheen: 0.42, tight: true,
  // on a phone the screens are too small for more than a name: what they say stands under each computer
  caps() { const gs = guests().map((g, i) => ({ id: `g${i}`, spot: `g${i}`, kind: g.now ? 'live' : '', html: html`<b>${nameOf(g)}</b><span>${g.now ? t('gs_now') : ago(g.at)}</span>` })); return wide() ? gs : [...rows().map((r, i) => { const g = r.gpu; const mem = ramOf(r); const on = r.ok || r.live; return { id: String(i), spot: `pc${i}`, html: html`<b>${r.name}</b>${on ? '' : html`<span>${t('cl_off')}</span>`}${on && g?.totalMB ? html`<span class="num">${t('vram')} ${share(g.usedMB / g.totalMB)}</span>` : ''}${on && mem != null ? html`<span class="num">${t('ram')} ${share(mem)}</span>` : ''}` }; }), ...gs]; }, room() { return rows().length > 2 ? [0.01, 0.27, 0.99, 0.97] : [0.01, 0.06, 0.99, 0.97]; }, cam: { yaw: 0, pitch: 0.2, fov: 0.24 }, narrow: [0.02, 0.05, 0.98, 0.95],
  key() { const l = rows(); return l.length ? l.map((r) => `${r.name}:${kindOf(r)}:${(r.disks || []).length}`).join('|') + guests().map((g) => `|${g.id}${g.kind}${g.now}`).join('') : null; },
  build(m) {
    const l = rows(); const width = { tower: 9.6, laptop: 4.9, nas: 6.3 }; const gap = l.length === 2 ? 7.4 : 1.6; const gs = guests(); const pair = l.length === 2; const wideOf = (g) => (g.kind === 'tablet' ? 3.4 : 2.1); const extra = pair ? 0 : gs.reduce((a, g) => a + wideOf(g) + 0.7, 0); const total = l.reduce((a, r) => a + width[kindOf(r)], 0) + gap * (l.length - 1) + extra; let x = -total / 2; const feet = []; this.mids = [];
    l.forEach((r, i) => {
      const k = kindOf(r); const w = width[k]; const c = x + w / 2; const p = `${i}:`; const lean = l.length < 3 ? -Math.sign(c) * 0.3 : -c * 0.028; const right = c > 0.1 && l.length === 2;
      if (k === 'tower') { const s = right ? -1 : 1; tower(m, { at: [c - s * 2.75, 0, -0.9], prefix: p, disks: (r.disks || []).map((d) => d.name), gpu: Boolean(r.gpu) }); monitor(m, { at: [c + s * 2.05, 0, 0.7], prefix: p, yaw: lean * 0.7, w: 5.5, h: 3.2 }); feet.push([c + s * 2.6, 0.6]); }
      else if (k === 'laptop') { laptop(m, { at: [c, 0, 0.4], prefix: p, yaw: lean, k: 1.3, open: 1.88 }); feet.push([c - Math.sign(c || 1) * 2.0, 0.3]); } else { nas(m, { at: [c - 1.7, 0, 0], prefix: p, disks: Math.min(4, (r.disks || []).length) }); sign(m, { at: [c + 1.5, 0, 0.9], prefix: p, yaw: lean, w: 3.3, h: 2.0 }); feet.push([c, 0.5]); }
      m.spots[`pc${i}`] = [c, 0, 1.2]; if (!i) this.gap = c + w / 2 + gap / 2; x += w + gap;
    });
    for (let i = 0; i + 1 < feet.length; i++) { const [a, b] = [feet[i], feet[i + 1]]; const mid = (a[0] + b[0]) / 2; cable(m, [[a[0], 0.06, a[1]], [a[0] + (mid - a[0]) * 0.5, 0.06, a[1] + 1.5], [mid, 0.06, 1.35], [b[0] + (mid - b[0]) * 0.5, 0.06, b[1] + 1.2], [b[0], 0.06, b[1]]]); this.mids.push(mid); }
    // two computers leave room between them; otherwise the devices stand at the end of the row
    let gx = pair ? this.gap - gs.reduce((a, g) => a + wideOf(g), 0) / 2 : x - gap + 0.7; gs.forEach((g, i) => { const w = wideOf(g); const c = gx + w / 2; phone(m, { at: [c, 0, pair ? 2.3 : 1.1], prefix: `g${i}:`, tablet: g.kind === 'tablet', on: g.now, yaw: pair ? 0 : -c * 0.02 }); m.spots[`g${i}`] = [c, 0, pair ? 3.1 : 1.9]; gx += w + (pair ? 0 : 0.7); });
  },
  data(m, tools) { rows().forEach((r, i) => { const p = `${i}:`; const g = r.gpu; if (g) level(m, `${p}gpu`, g.usedMB / g.totalMB, tools); const mem = ramOf(r); if (mem != null) spread(m, m.parts.filter((q) => q.id.startsWith(`${p}ram`)).map((q) => q.id), mem, tools); (r.disks || []).forEach((d, k) => level(m, `${p}disk${k}`, d.usedGB / (d.usedGB + d.freeGB || 1), tools, { warn: 0.9, bad: 0.96 })); }); },
  // the middle sits between the two, wherever they are on the screen
  follow(el, at) { const m = el.querySelector('.cl-mid'); const two = rows().length === 2 && el.classList.contains('wide'); m.style.left = two ? `${Math.round(at([this.gap, 2, 0.5])[0])}px` : ''; },
  load() { const l = rows(); return { cpu: (l.find((r) => r.here)?.cpuPct ?? 0) / 100, gpu: (l.find((r) => r.here)?.gpu?.utilPct ?? 0) / 100 }; },
  after(el) { el.classList.toggle('many', rows().length > 2); },
  screens() { return Object.fromEntries(rows().flatMap((r, i) => [[`${i}:`, face(r)], [`${i}:lcd`, r.cpuPct != null ? lcd(r.cpuPct) : null]]).filter((x) => x[1]).concat(guests().map((g, i) => [`g${i}:`, html`<div class="cl-ph ${g.now ? 'on' : ''}"><i></i><i></i><i></i><i></i></div>`]))); },
  mid() {
    const l = rows(); if (!l.length) return ''; const nd = needsOf(l); const off = l.filter((r) => !r.ok && r.code !== 'old'); const old = l.filter((r) => r.code === 'old'); const up = l.reduce((a, r) => a + (r.services?.up || 0), 0); const of = l.reduce((a, r) => a + (r.services?.total || 0), 0); const talk = l.reduce((a, r) => a + (r.ai || []).length, 0); const todo = l.reduce((a, r) => a + (r.todos || []).length, 0); const bad = nd.some((x) => x.rank < 3 && x.kind !== 'ai');
    const word = (x) => (x.kind === 'ai' ? x.s.title || x.s.folder : x.kind === 'down' ? x.s.name : alertText(x.a).title);
    return html`<p class="cl-big ${bad ? 'bad' : nd.length || off.length || old.length ? 'warn' : ''}">${nd.length ? t('al_n', { n: nd.length }) : off.length ? t('al_off', { x: off.map((r) => r.name).join('、') }) : old.length ? t('al_oldv', { x: old.map((r) => r.name).join('、') }) : t('al_ok')}</p><p class="cl-s">${nd.length ? nd.slice(0, 2).map(word).join(' · ') : t('al_on', { n: l.length - off.length })}</p><dl class="cl-k"><div><dt>${t('services')}</dt><dd class="num">${up}<small>/${of}</small></dd></div><div><dt>${t('cl_talks')}</dt><dd class="num">${talk}</dd></div><div><dt>${t('todos')}</dt><dd class="num">${todo}</dd></div></dl>`;
  },
};

const wide = () => innerWidth >= 860; const sub = () => location.hash.split('/')[1] || ''; const say = (big, small, cls = '') => html`<p class="cl-big ${cls}">${big}</p>${small ? html`<p class="cl-s">${small}</p>` : ''}`; const under = (w) => [0.02, 0.24, 0.98, w];
const short = (l, n) => l.slice(0, n);

// ---------- services: a cabinet, and whatever has stopped is pulled out ----------
const cols = (n) => (innerWidth < 860 ? 2 : n > 10 ? 6 : n < 5 ? Math.max(3, n) : 5);
const services = {
  title: 'cl_t_services', slim: 1.02, apart: true, plain: true, focus: () => partNow('services', 'svc:'), panel: panelOf, stand: () => [-0.36, 0.14], close: (f, w) => (w ? [0.07, 0.3, 0.5, 0.74] : [0.08, 0.2, 0.92, 0.8]), way: (p) => (p.pick.startsWith('svc:') ? `#services/${encodeURIComponent(p.pick.slice(4))}` : ''), cam: { yaw: -0.3, pitch: 0.2, fov: 0.24 }, room: () => under(0.97), narrow: [0.02, 0.05, 0.98, 0.96],
  list() { return S.cfg.services.map((s) => ({ id: s.id, name: s.name || s.id, st: S.st.statuses?.[s.id] || {}, k: svcState(s) })); },
  key() { return S.st?.statuses ? `${cols(S.cfg.services.length)}|${this.list().map((s) => s.id + s.k.kind).join('|')}` : null; },
  build(m) { const l = this.list(); cabinet(m, l.map((s) => ({ id: s.id, dim: s.k.kind === 'idle', pull: s.k.kind === 'critical' ? 1.15 : s.k.kind === 'idle' ? 0.7 : s.k.kind === 'good' ? 0 : 0.35 })), cols(l.length)); },
  data(m, { tone, ink: colour }) { const dark = (v) => (tone.neon ? v.map((x) => x ** 1.2 * 0.17) : v.map((x) => 1 - (1 - x) * 0.5)); for (const s of this.list()) { const box = m.get(`svc:${s.id}`); if (box) box.fill = s.k.kind === 'idle' ? tone.grey : dark(S.cfg.services.find((x) => x.id === s.id)?.gpu ? colour(seriesColor(s.id)) : tone.rgb[0]); const p = m.get(`led:${s.id}`); if (p) { p.fill = { good: tone.good, warning: tone.warning, serious: tone.warning, critical: tone.critical }[s.k.kind] || tone.empty; p.glow = s.k.kind === 'idle' ? 0 : tone.neon ? 1.6 : 0.45; } } },
  screens() { return Object.fromEntries(this.list().map((s) => [s.id, html`<div class="cl-plate ${s.k.kind}"><b>${s.name}</b><span>${s.k.kind === 'good' ? (s.st.vramMB ? `${t('vram')} ${gb(s.st.vramMB)}` : s.st.memMB ? `${t('ram')} ${gb(s.st.memMB)}` : s.k.label) : s.k.label}</span></div>`])); },
  mid() { const l = this.list().filter((s) => s.k.kind !== 'idle'); const up = l.filter((s) => s.k.kind === 'good').length; return say(up === l.length ? t('cl_sv_ok', { n: up }) : t('cl_sv', { n: l.length - up }), t('cl_sv_s'), up === l.length ? '' : 'bad'); },
 
};

// ---------- the graphics card: memory blocks in the colour of whoever fills them ----------
const chips = (g) => { const n = Math.round(g.totalMB / 1024); return n <= 16 ? Math.max(4, n) : Math.min(16, Math.round(n / 2)); };
const gpu = {
  focus: () => partNow('gpu', 'own:'), panel: panelOf, stand: () => [-0.34, 0.12], close: (f, w) => (w ? [0.1, 0.24, 0.5, 0.84] : [0.1, 0.14, 0.9, 0.86]), way: (p) => (p.pick.startsWith('own:') ? `#gpu/${encodeURIComponent(p.pick.slice(4))}` : ''),
  title: 'cl_t_gpu', slim: 0.42, cam: { yaw: -0.68, pitch: 0.24, fov: 0.2 },
  key() { const g = curGpu(); return S.st?.at ? `${g?.totalMB ? chips(g) : 0}` : null; },
  build(m) { m.floor = -2.0; card(m, { blocks: chips(curGpu() || { totalMB: 12288 }) }); },
  data(m, tools) {
    const g = curGpu(); if (!g?.totalMB) return; const n = chips(g) * 4; const cell = g.totalMB / n; const l = vramBy(); const sys = g.usedMB - l.reduce((a, x) => a + x[1], 0); if (sys > 64) l.push(['system', sys, null]); let i = 0; let from = 0; this.home = {};
    const cells = m.parts.filter((p) => p.id.startsWith('cell')); for (const c of cells) { c.level = tools.tone.free ? 1 : 0; c.fill = tools.tone.free; c.owner = null; c.pick = 'mem'; } for (const [, mb, id] of l) { const to = Math.min(g.totalMB, from + mb); const mine = []; for (; i < cells.length; i++) { const a = i * cell; const share = Math.min(to, a + cell) - Math.max(from, a); if (share >= cell / 2 || (share > 0 && to - from < cell && a + cell > from && !cells[i].owner)) { cells[i].owner = 1; cells[i].level = 1; cells[i].fill = id ? tools.ink(seriesColor(id)) : tools.tone.other; if (id !== null) cells[i].pick = `own:${id || '_other'}`; mine.push(cells[i].id); } else if (a >= to || share < cell / 2) break; } this.home[id ?? '_sys'] = mine[Math.floor(mine.length / 2)]; from = to; }
    level(m, 'shroud', g.usedMB / g.totalMB, tools);
  },
  tags() {
    const g = curGpu(); if (!g?.totalMB) return []; const l = vramBy(); const top = l.slice(0, 5); const rest = l.slice(5).reduce((a, x) => a + x[1], 0);
    return [{ id: 'use', pick: '', pin: 'blade2', side: 'r', rank: 0, on: /^(shroud|blade)/, tiny: tiny('GPU', `${S.pulse?.gpuPct ?? g.utilPct ?? '–'}%`), html: label(t('gpu_util'), S.pulse?.gpuPct ?? g.utilPct ?? '–', '%', { full: (S.pulse?.gpuPct ?? g.utilPct ?? 0) / 100, sub: [g.tempC != null && `${g.tempC}°C`, g.powerW != null && `${Math.round(g.powerW)} W`].filter(Boolean).join(' · ') }) },
      ...top.map(([n, mb, id], i) => this.home?.[id] && { id: `v${id}`, pick: `own:${id || '_other'}`, href: `#gpu/${encodeURIComponent(id || '_other')}`, pin: this.home[id], side: i < 4 ? 'l' : 'r', rank: i + 1, on: /^pcb$/, at: i ? 'down' : 'up', tiny: i < 2 && tiny(n, gb(mb), seriesColor(id)), html: html`<h3><i class="cl-dot" style="background:${seriesColor(id)}"></i>${n}</h3><p class="cl-v sm num">${gb(mb)}</p>` }), rest > 0 && { id: 'vrest', pin: 'pcb', side: 'r', rank: 9, html: html`<h3>${t('dn_other')}</h3><p class="cl-v sm num">${gb(rest)}</p>` }];
  },
  room: (w, h, c) => [c, 0.26, 1 - c, 0.97], mid() { const g = curGpu(); return g?.totalMB ? say(t('cl_gp', { x: gb(g.totalMB - g.usedMB) }), html`${g.name.replace(/^NVIDIA (GeForce )?/, '')} · ${gb(g.usedMB)} / ${gb(g.totalMB)}`, warn(g.usedMB / g.totalMB, 0.92, 0.97)) : say(t('no_gpu'), ''); },
};

// ---------- models: cubes by volume, beside a box as big as the graphics memory ----------
const models = {
  title: 'cl_t_models', slim: 0.56, apart: false, cam: { yaw: -0.16, pitch: 0.2, fov: 0.1 }, room: () => [0.03, 0.27, 0.97, 0.84], narrow: [0.02, 0.08, 0.98, 0.8], when: () => !sub(),
  list() { const by = new Map((S.models?.items || []).map((x) => [x.id, x])); const l = (S.models?.groups || []).map((g) => ({ ...g, items: g.ids.map((i) => by.get(i)).filter(Boolean) })).filter((g) => g.items.length).sort((a, b) => b.bytes - a.bytes); return short(l, wide() ? 8 : 3).map((g) => ({ id: g.name, name: String(g.name).split('/').pop(), gb: g.bytes / 1024 ** 3, loaded: g.items.some((x) => x.loaded), ok: okNow(g.items.filter((x) => x.fit).sort((a, b) => b.bytes - a.bytes)[0] || {}) })); },
  key() { const l = S.models ? this.list() : null; return l?.length ? `${curGpu()?.totalMB || 0}|${l.map((x) => `${x.id}${x.gb.toFixed(1)}`).join('|')}` : null; },
  build(m) { const g = curGpu(); const l = this.list(); cubes(m, l, g?.totalMB ? { gb: g.totalMB / 1024 } : null, 0.78); },
  data(m, tools) { const g = curGpu(); if (g?.totalMB) fluid(m, 'roomfill', g.usedMB / g.totalMB, tools); for (const x of this.list()) { const p = m.get(`cube:${x.id}`); if (p) p.fill = tools.tone.neon ? (x.loaded ? tools.tone.soft : tools.tone.face) : x.loaded ? tools.tone.fill : x.ok ? tools.tone.soft : tools.tone.grey; glow(m, `line:${x.id}`, x.loaded ? tools.tone.rgb[1] : x.ok ? tools.tone.fill : tools.tone.dim, tools.tone, x.loaded ? 2.4 : x.ok ? 1.5 : 0.25); } },
  caps() { const g = curGpu(); return [g?.totalMB && { id: 'room', spot: 'room', html: html`<b>${t('vram')}</b><span class="num">${one(g.usedMB / 1024)} / ${gb(g.totalMB)}</span>` }, ...this.list().map((x) => ({ id: x.id, spot: `cube:${x.id}`, pick: `cube:${x.id}`, href: `#models/${encodeURIComponent(x.id)}`, html: html`<b>${x.name}</b><span class="num">${bytes(x.gb * 1024 ** 3)}</span><span>${t(x.loaded ? 'cl_mo_in' : x.ok ? 'cl_mo_ok' : 'cl_mo_no')}</span>` }))]; },
  mid() { const g = curGpu(); return say(g?.totalMB ? t('cl_mo', { x: gb(g.totalMB - g.usedMB) }) : t('models'), t('cl_mo_s')); },
};

// ---------- projects: a shelf ----------
const PLACE = ['active', 'maintenance', 'none', 'paused', 'done', 'archived'];
const projects = {
  title: 'cl_t_projects', slim: 0.74, apart: false, cam: { yaw: -0.26, pitch: 0.16, fov: 0.2 }, room: () => [0.02, 0.27, 0.98, 0.86], narrow: [0.02, 0.06, 0.98, 0.84], when: () => !sub(),
  groups() { const most = Math.max(6, ...S.projects.map((p) => (p.weeks || []).reduce((a, b) => a + b, 0))); let room = wide() ? 26 : 9; return PLACE.map((k) => { const all = S.projects.filter((p) => stageOf(p) === k).sort((a, b) => Date.parse(b.git?.lastCommitAt || 0) - Date.parse(a.git?.lastCommitAt || 0)); const books = all.slice(0, Math.max(0, room)).map((p) => { const g = p.git || {}; return { id: p.id, name: p.name, pull: Boolean(g.ahead || g.behind), slip: Boolean((g.changed || 0) + (g.untracked || 0)), busy: Math.sqrt((p.weeks || []).reduce((a, b) => a + b, 0) / most), quiet: ['done', 'archived', 'paused'].includes(k) }; }); room -= books.length; return { id: k, n: all.length, books }; }).filter((g) => g.books.length); },
  key() { return S.projects?.length ? this.groups().map((g) => `${g.id}:${g.books.map((b) => `${b.id}${b.pull ? 1 : 0}${b.slip ? 1 : 0}${b.busy.toFixed(1)}`).join()}`).join('|') : null; },
  build(m) { shelf(m, this.groups()); }, data(m, tools) { let last = -1; for (const p of m.parts) { if (p.id.startsWith('slip:')) p.level = 1; if (p.id.startsWith('book:')) { const id = p.id.slice(5); let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973; const quiet = this.groups().some((g) => g.books.some((b) => b.id === id && b.quiet)); let c = h % 3; if (c === last) c = (c + 1) % 3; last = c; p.fill = quiet ? tools.tone.grey : tools.tone.deep(c, [0.32, 0.38, 0.44][Math.floor(h / 3) % 3]); } } const all = this.groups(); const n = all.reduce((a, g) => a + g.books.length, 0); let i = 0; for (const g of all) for (const b of g.books) { const f = i++ / Math.max(1, n - 1) * 2; const k = Math.min(1, Math.floor(f)); const [a, c] = [tools.tone.rgb[k], tools.tone.rgb[k + 1]]; glow(m, `mark:${b.id}`, b.quiet ? tools.tone.dim : a.map((v, j) => v + (c[j] - v) * (f - k)), tools.tone, b.quiet ? 0.2 : 1.6); } },
  screens() { return Object.fromEntries(this.groups().flatMap((g) => g.books.map((b) => [b.id, html`<div class="cl-spine"><span>${b.name}</span></div>`]))); },
  caps() { return this.groups().map((g) => ({ id: g.id, spot: `g:${g.id}`, html: html`<b>${t(`stg_${g.id}`)}</b><span class="num">${g.n}</span>` })); },
  mid() { const n = new Set(needs().map((x) => x.p.id)).size; return say(n ? t('cl_pj', { n }) : t('cl_pj_ok'), t('cl_pj_s')); }, click(p) { if (p.pick.startsWith('book:')) location.hash = `#projects/${p.pick.slice(5)}`; },
};

// ---------- space: every drive a town ----------
const computer = {
  focus: () => partNow('computer/space', 'lot'), panel: panelOf, stand: () => [-0.3, 0.5], close: (f, w) => (w ? [0.1, 0.26, 0.48, 0.84] : [0.14, 0.14, 0.86, 0.86]), way: (p) => (p.pick.startsWith('lot') ? `#computer/space/${p.pick.slice(3)}` : ''),
  title: 'cl_t_computer', slim: 0.46, apart: false, cam: { yaw: -0.16, pitch: 0.78, fov: 0.16 }, room: () => [0.03, 0.24, 0.97, 0.86], narrow: [0.02, 0.04, 0.98, 0.86], when: () => sub() === 'space',
  drives() { return (S.st.disks || []).filter((d) => d.usedGB + d.freeGB > 0).slice(0, wide() ? 3 : 2).map((d) => { let left = d.usedGB; const l = []; for (const p of (S.st.diskBy?.[d.name]?.parts || []).slice(0, 7)) { const n = Math.min(p.gb, left); if (n < (d.usedGB + d.freeGB) * 0.008) continue; left -= n; const k = FOLDER[p.name.toLowerCase()]; l.push({ name: k ? t(k) : p.name, raw: p.name, n }); } l.sort((a, b) => b.n - a.n); if (left > (d.usedGB + d.freeGB) * 0.004) l.push({ name: l.length ? t('dn_other') : t('used'), n: left, rest: true }); return { ...d, items: [...l, { free: true, n: d.freeGB }] }; }); },
  key() { return S.st?.disks?.length ? `${wide()}|${this.drives().map((d) => d.name + d.items.map((x) => `${x.name || ''}${Math.round(x.n / 5)}`).join()).join('|')}` : null; },
  build(m) { const l = this.drives(); const w = 7.6; const gap = 1.0; l.forEach((d, i) => town(m, i, [(i - (l.length - 1) / 2) * (w + gap), 0, 0], w, 3.1, d.items)); },
  data(m, tools) { const { tone } = tools; for (const p of m.parts) { if (p.id.startsWith('lot')) p.fill = tone.neon ? (p.rest ? tone.grey : p.id.endsWith('.0') ? tone.soft : tone.face) : p.rest ? tone.grey : p.id.endsWith('.0') ? tone.fill : tone.soft; if (p.id.startsWith('rim')) glow(m, p.id, p.rest ? tone.dim : tone.rgb[p.id.endsWith('.0') ? 1 : 2], tone, p.rest ? 0.25 : p.id.endsWith('.0') ? 2 : 1.1); } },
  screens() { return Object.fromEntries(A(this.drives()).map(([i, k, x]) => [`${i}.${k}`, html`<div class="cl-lot ${k === 0 && !x.rest ? 'on' : ''}"><b>${x.name}</b><span class="num">${x.n >= 10 ? Math.round(x.n) : one(x.n)} GB</span></div>`])); },
  caps() { return this.drives().map((d, i) => ({ id: d.name, spot: `plate${i}`, href: '#computer/space', kind: warn(d.usedGB / (d.usedGB + d.freeGB), 0.9, 0.96), html: html`<b>${t('disk')} ${d.name}</b><span class="num">${Math.round(d.usedGB)} / ${Math.round(d.usedGB + d.freeGB)} GB</span>${d.items[0]?.free || d.items[0]?.rest ? '' : html`<span>${t('cl_pc_top', { x: d.items[0].name })}</span>`}` })); },
  tip(p) { return p.name ? `${p.name} · ${p.gb >= 10 ? Math.round(p.gb) : one(p.gb)} GB` : ''; },
  mid() { const l = this.drives(); const d = [...l].sort((a, b) => a.freeGB / (a.usedGB + a.freeGB) - b.freeGB / (b.usedGB + b.freeGB))[0]; return d ? say(t('cl_pc', { d: d.name, x: Math.round(d.freeGB) }), t('cl_pc_s'), warn(d.usedGB / (d.usedGB + d.freeGB), 0.9, 0.96)) : ''; },
};
// the blocks of every drive, in the order the town was built
function A(l) { return l.flatMap((d, i) => d.items.map((x, k) => [i, k, x]).filter((q) => !q[2].free)); }

// ---------- AI: how full the plan is, who is talking, what is waiting ----------
const ai = {
  focus: () => partNow('ai', 'talk:'), panel: panelOf, stand: () => [-0.3, 0.1], close: (f, w) => (w ? [0.07, 0.28, 0.5, 0.76] : [0.08, 0.16, 0.92, 0.84]), way: (p) => (p.pick.startsWith('talk:') ? `#ai/talk/${encodeURIComponent(p.pick.slice(5))}` : ''),
  title: 'cl_t_ai', slim: 0.66, apart: false, cam: { yaw: -0.2, pitch: 0.17, fov: 0.2 }, room: () => [0.03, 0.26, 0.97, 0.86], narrow: [0.02, 0.05, 0.98, 0.84], when: () => !sub() || sub() === 'talk',
  tanks() { const q = S.ag?.quota || {}; const ids = Object.keys(q).filter((k) => q[k]?.windows?.length); return ids.flatMap((id) => q[id].windows.map((w) => ({ id: `${id}.${w.id}`, name: `${ids.length > 1 ? `${AI_NAME[id] || id} · ` : ''}${t(w.id === 'week' ? 'q_week' : 'q_5h')}`, used: w.used, stop: w.id === 'week' ? 97 : S.ag.limits?.stopAt ?? 90, at: w.resetsAt }))).slice(0, wide() ? 4 : 2); },
  talks() { const rank = { waiting: 0, busy: 1, idle: 2 }; return (S.ag?.sessions || []).filter((s) => !s.job && s.state in rank).sort((a, b) => rank[a.state] - rank[b.state] || (b.since || 0) - (a.since || 0)).slice(0, wide() ? 6 : 2); }, waits() { return (S.ag?.outbox || []).filter((x) => x.state === 'waiting').length; },
  key() { return S.ag ? `${wide()}|${this.tanks().map((x) => x.id)}|${this.talks().map((s) => s.key + s.state).join()}|${this.waits()}` : null; },
  build(m) { const a = this.tanks(); const b = this.talks(); const w = this.waits(); const tw = 1.95; const bw = 3.5; const c = wide() ? Math.min(3, Math.ceil(b.length / 2) || 0) : 1; const rows = c ? Math.ceil(b.length / c) : 0; const total = a.length * tw + (c ? c * (bw + 0.35) + 0.9 : 0) + (wide() ? 3.4 : 0); let x = -total / 2; a.forEach((q, i) => { tank(m, q.id, x + tw / 2, i); x += tw; }); if (c) { x += 0.7; b.forEach((s, i) => bubble(m, s.key, [x + bw / 2 + (i % c) * (bw + 0.35), 0.98 + (rows - 1 - Math.floor(i / c)) * 1.62, s.state === 'busy' ? 0.35 : s.state === 'waiting' ? 0.6 : 0], bw, 1.15, s.state)); m.spots.talks = [x + c * (bw + 0.35) / 2, 0, 0.9]; x += c * (bw + 0.35) + 0.2; } if (wide()) tray(m, x + 1.6, w); },
  data(m, tools) { for (const q of this.tanks()) fluid(m, `tank:${q.id}`, q.used / 100, tools, q.stop / 100 * 0.85, q.stop / 100); for (const s of this.talks()) { const p = m.get(`talk:${s.key}`); if (p) p.fill = s.state === 'waiting' ? tools.tone.amber : s.state === 'busy' ? tools.tone.soft : tools.tone.face; glow(m, `line:${s.key}`, s.state === 'waiting' ? tools.tone.warning : s.state === 'busy' ? tools.tone.fill : tools.tone.dim, tools.tone, s.state === 'idle' ? 0.25 : 1.8); for (let i = 0; i < 3; i++) { const d = m.get(`dot:${s.key}.${i}`); if (d) d.level = 1; } } },
  screens() { return Object.fromEntries(this.talks().map((s) => [s.key, html`<div class="cl-talk"><b>${s.title || s.folder || AI_NAME[s.ai]}</b><span>${s.state === 'waiting' ? t(s.needs === 'ok' ? 'ses_ok' : 'ses_answer') : t(s.state === 'busy' ? 'cl_ai_busy' : 'cl_ai_idle')}</span></div>`])); },
  caps() { return [...this.tanks().map((q) => ({ id: q.id, spot: `tank:${q.id}`, kind: warn(q.used / q.stop, 0.85, 1), html: html`<b class="num">${Math.round(q.used)}%</b><span>${q.name}</span>` })), wide() && { id: 'tray', spot: 'tray', html: html`<b class="num">${this.waits()}</b><span>${t('wt_t')}</span>` }]; },
  mid() { const l = this.talks(); const w = l.filter((s) => s.state === 'waiting').length; const b = l.filter((s) => s.state === 'busy').length; return say(w ? t(w === 1 ? 'cl_ai_w1' : 'cl_ai_w', { n: w }) : b ? t('cl_ai_b', { n: b }) : t('cl_ai_none'), this.tanks().length ? t('cl_ai_s') : '', w ? 'warn' : ''); },
};

// ---------- upkeep: dominoes ----------
const maint = {
  focus: () => partNow('computer', 'check:'), panel: panelOf, stand: () => [-0.42, 0.16], close: (f, w) => (w ? [0.12, 0.2, 0.44, 0.86] : [0.2, 0.1, 0.8, 0.9]), way: (p) => (p.pick.startsWith('check:') ? `#computer/home/${p.pick.slice(6)}` : ''),
  title: 'cl_t_maint', slim: 0.44, apart: false, cam: { yaw: -0.36, pitch: 0.2, fov: 0.2 }, room: () => [0.04, 0.27, 0.96, 0.82], narrow: [0.02, 0.06, 0.98, 0.7], key() { return S.checks?.length ? S.checks.map((c) => `${c.ic}${c.ok ? 1 : 0}`).join('|') : null; }, build(m) { dominoes(m, S.checks); },
  data(m, tools) { S.checks?.forEach((c, i) => { const p = m.get(`check:${i}`); if (p) p.fill = c.ok ? tools.tone.face : tools.tone.amber; glow(m, `line:${i}`, c.ok ? tools.tone.good : tools.tone.warning, tools.tone, 1.7); }); }, caps() { return (S.checks || []).map((c, i) => ({ id: String(i), spot: `check:${i}`, pick: `check:${c.ic}`, href: `#computer/home/${c.ic}`, kind: c.ok ? '' : 'warn', html: html`<b>${wide() ? c.t : c.n}</b><span>${c.ok ? '✓' : t('cl_mt_no')}</span>` })); },
  mid() { const l = S.checks || []; const bad = l.filter((c) => !c.ok).length; return l.length ? say(bad ? t('ck_some', { n: bad }) : t('ck_all'), t('cl_mt_s')) : ''; },
};

// ---------- what starts with the computer: plugged into one strip, the taller the more memory it holds ----------
const boot = {
  title: 'cl_t_boot', slim: 0.7, apart: false, plain: true, cam: { yaw: -0.2, pitch: 0.24, fov: 0.2 }, room: () => [0.03, 0.26, 0.97, 0.83], narrow: [0.02, 0.03, 0.98, 0.74],
  list() { const l = bootList(wide() ? 9 : 4); const max = Math.max(1, ...l.map((x) => x.mb || 0)); return l.map((x) => ({ ...x, tall: x.mb ? Math.round((x.mb / max) ** 0.7 * 40) / 40 : 0 })); },
  key() { if (!S.boot) return null; return `${wide()}|${this.list().map((x) => `${x.id}${x.tall}`).join('|')}`; }, build(m) { plugs(m, this.list(), wide()); },
  data(m, tools) { const { tone } = tools; if (m.get('sign')) glow(m, 'sign', tone.rgb[1], tone, 2.4); this.list().forEach((x, i) => { const p = m.get(`boot:${x.id}`); if (p) p.fill = x.mb ? tone.deep(i % 3, 0.42) : tone.grey; glow(m, `line:${x.id}`, x.mb ? tone.rgb[i % 3] : tone.dim, tone, x.mb ? 1.9 : 0.25); }); },
  screens() { return Object.fromEntries(this.list().map((x) => [x.id, html`<div class="cl-app">${bootFace(x.e)}</div>`])); },
  caps() { return this.list().map((x) => ({ id: x.id, spot: `boot:${x.id}`, pick: `boot:${x.id}`, html: html`<b>${x.name}</b>${bootSays(x.mb) ? html`<span class="num">${bootSays(x.mb)}</span>` : ''}` })); },
  tip(p) { const x = p.pick.startsWith('boot:') && this.list().find((y) => `boot:${y.id}` === p.pick); return x ? (x.id === '_rest' ? x.name : t('bt_go', { x: x.name })) : ''; }, click(p) { if (p.pick.startsWith('boot:')) bootGo(p.pick.slice(5)); },
  mid() { const l = bootOn(); const mb = bootSum(l); return l.length ? say(t('cl_bt', { n: l.length }), mb ? t('cl_bt_s', { x: gb(mb) }) : '') : say(t('cl_bt_0'), ''); },
};

lotsFrom(() => computer.drives(), () => sceneUpdate());
export const SCENES = { overview, all, services, gpu, models, projects, computer, ai, maint, boot };
