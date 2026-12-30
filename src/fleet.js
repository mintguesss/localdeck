// Several linked computers seen as one. Every LocalDeck can say in a few
// kilobytes how it is (brief) and what can be found on it (index); the one that
// is asked puts its own next to those of the linked ones. What a computer said
// last is kept, so one that is off is still listed, with how old that is.
import fs from 'node:fs';

export const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// The same repository, however its address is written.
export function repoKey(remote) {
  const s = String(remote || '').trim().replace(/^[a-z+]+:\/\//i, '').replace(/^[^@/]+@/, '').replace(/^([^/:]+):(?!\d+\/)/, '$1/').replace(/^([^/:]+):\d+\//, '$1/').replace(/\/+$/, '').replace(/\.git$/i, '');
  return /^\.|^[a-z]:[\\/]/i.test(String(remote || '')) || !/^[^/]+\/.+/.test(s) ? null : s.toLowerCase();
}

export function brief(hub) {
  hub.toolbox?.look?.({})?.catch?.(() => {}); // which AI tools are here; kept for ten minutes, so the next one who asks knows
  const st = hub.state || {}; const g = st.gpu; const must = (hub.services || []).filter((s) => !s.optional); const isUp = (s) => Boolean(st.statuses?.[s.id]?.up); const names = new Map((hub.projects || []).map((p) => [p.id, p.name]));
  const todos = Object.entries(hub.todos?.all(hub.projects || []) || {}).flatMap(([pid, l]) => l.filter((x) => !x.doneAt).map((x) => ({ pid, project: names.get(pid) || '', id: x.id, text: x.text, at: x.at })));
  return {
    v: 1, version: VERSION, name: hub.links?.name() || st.host || '', platform: st.platform || '', at: st.at || null, battery: hub.battery ?? null,
    gpu: g ? { name: g.name, usedMB: g.usedMB, totalMB: g.totalMB, utilPct: g.utilPct ?? null } : null, cpuPct: st.cpuPct ?? null, mem: st.mem || null, disks: st.disks || [], mode: st.mode?.name || null,
    alerts: (st.alerts || []).map(({ key, level, title, body, tk, bk, v, since }) => ({ key, level, title, body, tk, bk, v, since })),
    services: st.at ? { up: must.filter(isUp).length, total: must.length, down: must.filter((s) => !isUp(s)).map((s) => ({ id: s.id, name: s.name || s.id })) } : { up: 0, total: 0, down: [] }, // not measured yet is not "stopped"
    ai: (hub.aiSessionList?.() || []).filter((s) => !s.job).map(({ key, ai, title, state, needs, where, since, project, folder, own, hand }) => ({ key, ai, title, state, needs, where, since, project, folder, own, hand })),
    tools: (hub.toolbox?.list || []).filter((x) => hub.toolbox.usable(x.id)).map((x) => x.id), quota: hub.aiQuota?.all?.() || {}, outbox: hub.outbox?.list?.() || [], todos,
    projects: (hub.projects || []).filter((p) => p.git?.isRepo).map((p) => ({ id: p.id, name: p.name, key: repoKey(p.git.remote), branch: p.git.branch || '', head: p.git.head || '', upstream: Boolean(p.git.upstream), ahead: p.git.ahead || 0, behind: p.git.behind || 0, dirty: (p.git.changed || 0) + (p.git.untracked || 0), work: p.git.work || null, lastCommitAt: p.git.lastCommitAt || null, lastCommitSubject: p.git.lastCommitSubject || '' })),
    update: hub.updater?.last || null, self: hub.autoUp?.info() || null, carried: hub.carried?.list?.() || [], guests: hub.guests?.list() || [],
  };
}

// Everything with a name that a search should find, with the page it is on.
export function index(hub) {
  const out = []; const add = (k, n, h, s = '') => { if (n) out.push({ k, n: String(n).slice(0, 120), h, ...(s ? { s: String(s).slice(0, 120) } : {}) }); };
  for (const p of hub.projects || []) add('project', p.name, `projects/${p.id}`, p.git?.lastCommitSubject);
  for (const s of hub.services || []) add('service', s.name || s.id, 'services', (s.ports || []).join(', '));
  const seen = new Set(); for (const s of [...(hub.aiSessionList?.() || []), ...(hub.aiRecent?.() || [])]) if (!s.job && !seen.has(s.key)) { seen.add(s.key); add('talk', s.title || s.folder, 'ai', s.project || s.folder); }
  const names = new Map((hub.projects || []).map((p) => [p.id, p.name])); for (const [pid, l] of Object.entries(hub.todos?.all(hub.projects || []) || {})) for (const x of l) if (!x.doneAt) add('todo', x.text, `projects/${pid}`, names.get(pid));
  const g = hub.models?.groups; for (const m of (g?.length ? g : hub.models?.items || []).slice(0, 400)) add('model', m.name, g?.length ? `models/${encodeURIComponent(m.id || m.name)}` : 'models');
  return out;
}

export class Fleet {
  // which projects each linked computer had when it was last heard from
  known() { return [...this.kept].filter(([k, v]) => k.endsWith(' /api/brief') && v.data?.projects).map(([k, v]) => ({ name: k.slice(0, -11), keys: v.data.projects.map((p) => p.key).filter(Boolean) })); }
  constructor({ hub, via, now = () => Date.now() }) { this.hub = hub; this.via = via; this.now = now; this.kept = new Map(); this.flight = new Map(); }
  get version() { return VERSION; }
  get linked() { return (this.hub.config.peers || []).filter((p) => p.linkKey); }

  // One question to all of them. A computer known to be off is not waited for.
  async ask(path, own, { maxAge = 8000 } = {}) {
    const rows = await Promise.all(this.linked.map(async (p) => {
      const id = `${p.name} ${path}`; const c = this.kept.get(id); if (c && c.ok && this.now() - c.at < maxAge) return { name: p.name, ok: true, at: c.at, data: c.data };
      if (this.hub.peers?.[p.name]?.ok === false && c) return { name: p.name, ok: false, code: this.hub.peers[p.name].code || 'silent', at: c.at, data: c.data };
      if (!this.flight.has(id)) this.flight.set(id, this.via.call(p, path).finally(() => this.flight.delete(id)));
      const r = await this.flight.get(id);
      if (r.data) { this.kept.set(id, { ok: true, at: this.now(), data: r.data }); return { name: p.name, ok: true, at: this.now(), data: r.data }; }
      if (c) c.ok = false; return { name: p.name, ok: false, code: r.status === 404 ? 'old' : String(r.code || 'silent').replace(/^peer_/, ''), at: c?.at || null, data: c?.data || null };
    }));
    return [{ name: this.hub.links.name(), here: true, ok: true, at: this.now(), data: own }, ...rows];
  }
  async all(o) { return (await this.ask('/api/brief', brief(this.hub), o)).map(({ data, ...r }) => ({ ...(data || {}), ...r })); }
  async find() { return (await this.ask('/api/find', index(this.hub), { maxAge: 20000 })).flatMap((r) => (Array.isArray(r.data) ? r.data.map((x) => ({ ...x, c: r.here ? '' : r.name })) : [])); }
}

// ---------- watching each other ----------
// A computer that drops off cannot say so itself, so the others write it down:
// from when to when, and as far as it can be told, why.
const LONG = 45000; // shorter gaps are a hiccup, not an outage
export class PeerLog {
  constructor({ load = () => null, save = () => {}, now = () => Date.now(), look = async () => ({}) } = {}) { const d = load() || {}; this.log = d.log || []; this.open = d.open || {}; this.save = () => save({ log: this.log, open: this.open }); this.now = now; this.look = look; this.last = {}; this.seen = 0; }
  async see(results, everyMs = 15000) {
    const now = this.now(); const slept = this.seen && now - this.seen > everyMs * 3 + 30000; this.seen = now; let changed = false;
    for (const r of results) {
      const n = r.name; if (r.ok || !['silent', 'http'].includes(r.code)) { // it answers
        const o = this.open[n]; if (o) { delete this.open[n]; this.log.unshift({ name: n, from: o.from, to: now, why: o.why }); this.log.length = Math.min(this.log.length, 200); changed = true; }
        this.last[n] = now; continue;
      }
      if (slept || !this.last[n]) { if (!this.open[n]) this.last[n] = now; continue; } // this computer was asleep or has just started: nothing is known
      const o = this.open[n]; if (!o && now - this.last[n] < LONG) continue;
      if (!o) { this.open[n] = { from: this.last[n], why: 'gone' }; changed = true; }
      if (!o || now - (o.asked || 0) > 60000) { // why can become clear later
        const s = await this.look(r.url).catch(() => ({})); const w = s.self === false ? 'here' : s.peer === true ? 'app' : 'gone'; const e = this.open[n]; if (e) { e.asked = now; if (e.why !== w && e.why !== 'here') { e.why = w; changed = true; } }
      }
    }
    for (const n of Object.keys(this.open)) if (!results.some((r) => r.name === n)) { delete this.open[n]; changed = true; }
    if (changed) this.save();
  }
  list() { return { log: this.log.slice(0, 60), open: Object.entries(this.open).map(([name, o]) => ({ name, from: o.from, why: o.why })) }; }
  // Laptops come and go; the others should not, so only those raise an alert by default.
  alerts(peers, battery = () => null) { return peers.filter((p) => this.open[p.name] && this.open[p.name].why !== 'here' && (p.watch ?? !battery(p.name))).map((p) => ({ key: `peer-${p.name}`, level: 'warn', title: `${p.name} does not answer`, body: this.open[p.name].why === 'app' ? 'It is on, but LocalDeck there does not answer.' : 'It is off, asleep or without a network.', tk: 'al_peer', bk: `al_peer_${this.open[p.name].why}`, v: { x: p.name } })); }
}
