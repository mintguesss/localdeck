// Settings LocalDeck proposes by itself, from what it has seen: a service that
// keeps falling over, two that belong together, one nobody checks, the same
// handful started by hand again and again. It only proposes; the owner sees
// what would be written into the config and says yes or no. A no is remembered.
const HOUR = 3600000; const DAY = 24 * HOUR; const TOGETHER = 90000; // two that stop within this belong to one event
const STARTABLE = (s) => s.startup?.type && !['none', 'on-demand'].includes(s.startup.type);
const pathTo = (from, to, services, seen = new Set()) => { if (from === to) return true; if (seen.has(from)) return false; seen.add(from); return (services.find((s) => s.id === from)?.dependsOn || []).some((d) => pathTo(d, to, services, seen)); };
const linked = (a, b, services) => pathTo(a, b, services) || pathTo(b, a, services);

// ---------- what the history says (pure) ----------
// Stops of the last two weeks that stayed: one that is back within minutes has
// something else looking after it.
const falls = (crashes, id, now, days = 14) => (crashes[id] || []).filter((c) => now - Date.parse(c.at) < days * DAY && !everyone(crashes, Date.parse(c.at)));
// Four or more at the same moment: that was the computer (or a wrong reading), not this service.
const everyone = (crashes, t) => Object.values(crashes).filter((l) => l.some((c) => Math.abs(Date.parse(c.at) - t) <= 15000)).length >= 4;
const stayed = (l) => l.filter((c) => !(c.back && Date.parse(c.back) - Date.parse(c.at) < 3 * 60000));

export function restartTips({ services, crashes, now }) {
  return services.filter((s) => !s.self && !s.optional && STARTABLE(s) && s.restart?.onCrash == null).map((s) => ({ s, l: stayed(falls(crashes, s.id, now)) })).filter((x) => x.l.length >= 2)
    .map(({ s, l }) => ({ key: `restart:${s.id}`, kind: 'restart', x: s.id, n: l.length, days: l.slice(0, 40).map((c) => Math.floor((now - Date.parse(c.at)) / DAY)), set: [{ id: s.id, restart: { onCrash: true, maxPerHour: 3, delaySec: 5 } }] }));
}

export function needTips({ services, crashes, talks = {}, now }) {
  const out = []; const done = new Set(); const by = new Map(services.filter((s) => !s.self).map((s) => [s.id, s])); const pair = (a, b) => [a, b].sort().join('+');
  const add = (a, b) => ({ id: a, dependsOn: [...(by.get(a).dependsOn || []), b] });
  // one that keeps talking to the other plainly needs it
  for (const [k, v] of Object.entries(talks).sort((x, y) => y[1].n - x[1].n)) {
    const [a, b] = k.split('>'); if (!by.has(a) || !by.has(b) || v.n < 3 || now - v.at > 14 * DAY || done.has(pair(a, b)) || linked(a, b, services)) continue;
    if ((talks[`${b}>${a}`]?.n || 0) >= v.n) continue; // both ways: nobody can say who comes first
    done.add(pair(a, b)); out.push({ key: `needs:${pair(a, b)}`, kind: 'talks', x: a, y: b, n: v.n, set: [add(a, b)] });
  }
  const ids = [...by.keys()];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const [a, b] = [ids[i], ids[j]]; if (done.has(pair(a, b)) || linked(a, b, services)) continue;
    const A = falls(crashes, a, now); const B = falls(crashes, b, now); const n = A.filter((c) => B.some((d) => Math.abs(Date.parse(c.at) - Date.parse(d.at)) <= TOGETHER)).length;
    if (n < 3 || n < Math.min(A.length, B.length) * 0.6) continue;
    // "shop" and "shop-worker": the longer name is the helper
    const [x, y] = b.startsWith(a) || !a.startsWith(b) ? [a, b] : [b, a]; out.push({ key: `needs:${pair(a, b)}`, kind: 'together', x, y, n, set: [add(x, y)], or: [add(y, x)] });
  }
  return out;
}

export function healthTips({ services, health = {} }) {
  const l = services.filter((s) => !s.self && !s.health && health[s.id]?.url && health[s.id].port === s.ports?.[0]); if (!l.length) return [];
  return [{ key: `health:${l.map((s) => s.id).sort().join('+')}`, kind: 'health', ids: l.map((s) => s.id), n: l.length, set: l.map((s) => ({ id: s.id, health: health[s.id].url })) }];
}

// The same services started (and stopped) by hand within ten minutes, on three
// different days: worth a button of its own.
export function modeTips({ services, modes = [], acts = [], now }) {
  const known = new Set(services.filter((s) => !s.self).map((s) => s.id)); const rounds = [];
  for (const a of acts.filter((x) => known.has(x.id) && now - x.t < 30 * DAY)) { const r = rounds.at(-1); if (r && a.t - r.t0 < 10 * 60000) r.l.push(a); else rounds.push({ t0: a.t, l: [a] }); }
  const seen = new Map();
  for (const r of rounds) { const last = new Map(r.l.map((a) => [a.id, a.op])); const pick = (op) => [...last].filter(([, o]) => o === op).map(([id]) => id).sort(); const start = pick('start'); const stop = pick('stop'); if (!start.length || start.length + stop.length < 2) continue; const k = `${start.join('+')}|${stop.join('+')}`; const v = seen.get(k) || { start, stop, days: new Set() }; v.days.add(new Date(r.t0).toDateString()); seen.set(k, v); }
  const same = (a = [], b = []) => [...a].sort().join('+') === [...b].sort().join('+');
  return [...seen].filter(([, v]) => v.days.size >= 3 && !modes.some((m) => same(m.start, v.start) && same(m.stop, v.stop))).sort((a, b) => b[1].days.size - a[1].days.size).slice(0, 2)
    .map(([k, v]) => ({ key: `mode:${k}`, kind: 'mode', start: v.start, stop: v.stop, n: v.days.size, mode: { start: v.start, stop: v.stop } }));
}

export const suggest = (o) => [...restartTips(o), ...needTips(o), ...healthTips(o), ...modeTips(o)];

// Where a service says how it is: its own health address if it has one, or its
// first page. A single-page app answers every address with that page, so an
// address only counts when it does not send one.
export async function findHealth(port, { get = fetch, timeoutMs = 2500 } = {}) {
  const look = async (p) => { try { const r = await get(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' }); const page = /html/i.test(r.headers.get('content-type') || ''); await r.body?.cancel?.(); return { ok: r.status === 200, any: r.status > 0 && r.status < 500, page }; } catch { return null; } };
  const root = await look('/'); if (!root) return null; // not a web address at all: one try is enough
  for (const p of ['/api/health', '/health', '/healthz']) { const r = await look(p); if (r?.ok && !r.page) return `http://127.0.0.1:${port}${p}`; }
  return root.any && root.ok ? `http://127.0.0.1:${port}/` : null;
}

// ---------- what is remembered ----------
export class Advisor {
  constructor({ load = () => null, save = () => {}, now = Date.now, find = findHealth } = {}) { Object.assign(this, { save, now, find }); const d = load() || {}; this.d = { talks: d.talks || {}, acts: d.acts || [], no: d.no || {}, health: d.health || {} }; this.savedAt = now(); this.list = []; }
  keep(soon = false) { if (!soon && this.now() - this.savedAt < 10 * 60000) return; this.savedAt = this.now(); this.save(this.d); }
  // who talks to whom, counted by the hour so that a chatty minute weighs no more than a quiet one
  heard(talks = [], statuses = {}, services = []) {
    if (!talks.length) return; const who = new Map(); for (const s of services) if (!s.self) for (const pid of statuses[s.id]?.pids || []) who.set(pid, s.id); const at = new Map(services.filter((s) => !s.self).flatMap((s) => (s.ports || []).map((p) => [p, s.id])));
    const hour = Math.floor(this.now() / HOUR); let news = false;
    for (const t of talks) { const a = who.get(t.pid); const b = at.get(t.port); if (!a || !b || a === b) continue; const k = `${a}>${b}`; const v = (this.d.talks[k] ||= { n: 0, h: 0, at: 0 }); v.at = this.now(); if (v.h !== hour) { v.h = hour; v.n++; news = true; } }
    if (news) this.keep();
  }
  acted(id, op) { if (!['start', 'stop'].includes(op)) return; this.d.acts.push({ t: this.now(), id, op }); this.d.acts = this.d.acts.slice(-300); this.keep(true); }
  // Services with a port and no check are asked once whether they could be checked, and again a week later if not.
  async look(services, statuses) {
    if (this.busy) return; this.busy = true;
    try {
      for (const s of services) { const port = s.ports?.[0]; const h = this.d.health[s.id]; if (s.self || s.health || !port || !statuses[s.id]?.up || (h?.port === port && (h.url || this.now() - h.at < 7 * DAY))) continue; this.d.health[s.id] = { port, url: await this.find(port), at: this.now() }; this.keep(true); }
    } finally { this.busy = false; }
  }
  refresh(ctx) { this.list = suggest({ ...ctx, talks: this.d.talks, acts: this.d.acts, health: this.d.health, now: this.now() }).filter((x) => !this.d.no[x.key]); return this.list; }
  get(key) { return this.list.find((x) => x.key === key) || null; }
  no(key) { if (!this.get(key)) return false; this.d.no[key] = this.now(); this.list = this.list.filter((x) => x.key !== key); this.keep(true); return true; }
}
