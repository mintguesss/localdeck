// Who uses a service: every program on this computer that was seen connected to
// its port, when it last was, and which projects have it in their code. Looked at
// once per round, so a request that is over within a few seconds can be missed.
import path from 'node:path';
import { baseName, label, ownTree, scriptOf } from './computer/apps.js';

const DAY = 86400000; const NOW = 90000; const KEEP = 30 * DAY;
const isOllama = (s) => s.gpu?.preempt === 'ollama-unload' || (s.ports || []).includes(11434);
const norm = (p) => (p ? path.resolve(p).toLowerCase() : ''); const SELF = norm(path.join(import.meta.dirname, '..'));

export class Users {
  constructor({ load = () => null, save = () => {}, now = Date.now } = {}) { Object.assign(this, { save, now }); const d = load(); this.d = { since: d?.since || now(), by: d?.by || {} }; this.savedAt = now(); }

  // talks: { pid, port } for a program here, { port, away } for another device
  heard(talks, { services = [], statuses = {}, processes = [] } = {}) {
    const at = new Map(services.filter((s) => !s.self).flatMap((s) => (s.ports || []).map((p) => [p, s]))); const hits = (talks || []).filter((t) => at.has(t.port)); if (!hits.length) return;
    const owner = new Map(services.flatMap((s) => (statuses[s.id]?.pids || []).map((pid) => [pid, s]))); const procs = new Map(processes.map((p) => [p.pid, p])); let own = null; let news = false;
    for (const t of hits) {
      const to = at.get(t.port); let who = null;
      if (t.away) who = { key: 'away', kind: 'away' };
      else {
        const s = owner.get(t.pid); const p = procs.get(t.pid); if (s?.self || s?.id === to.id) continue;
        if (s) who = { key: `svc:${s.id}`, service: s.id };
        else if (!p || (own ||= ownTree(processes)).has(t.pid) || scriptOf(p.cmd) === 'localdeck.js') continue; // LocalDeck asks every service how it is; that is not use, whichever copy of it
        else if (/^tailscaled?$/i.test(baseName(p.name))) who = { key: 'away', kind: 'away' };
        else { const l = label(p); who = { key: l.key, name: l.name }; }
      }
      const { key, ...x } = who; const l = (this.d.by[to.id] ||= {}); if (!l[key]) news = true; l[key] = { ...x, at: this.now() };
    }
    this.keep(news);
  }
  keep(soon = false) {
    if (!soon && this.now() - this.savedAt < 10 * 60000) return; this.savedAt = this.now();
    for (const l of Object.values(this.d.by)) for (const [k, v] of Object.entries(l)) if (this.now() - v.at > KEEP) delete l[k];
    this.save(this.d);
  }

  // { service id: { since, list: [{ name | kind | service, at, now }], code: [project names] } }
  brief({ services = [], projects = [], scan = {}, calls = [] } = {}) {
    const out = {}; const name = (id) => services.find((s) => s.id === id)?.name || id;
    for (const s of services) {
      if (s.self || !(s.ports || []).length) continue;
      const l = Object.values(this.d.by[s.id] || {}).filter((x) => this.now() - x.at < KEEP && (!x.service || services.some((y) => y.id === x.service))).map((x) => ({ ...x, ...(x.service ? { name: name(x.service) } : {}) })); let code = [];
      if (isOllama(s)) {
        const last = calls.find((c) => /^localdeck-/.test(c.source) && ['local', 'ollama'].includes(c.provider)); if (last) l.push({ kind: 'assistant', at: Date.parse(last.at) });
        // what came through LocalDeck's own Ollama address looks like LocalDeck from outside; the log knows who asked
        for (const c of calls) { if (!['ollama-proxy', 'lent'].includes(c.source) || this.now() - Date.parse(c.at) > KEEP) continue; const x = c.source === 'lent' ? { kind: 'away' } : { name: c.project || '?' }; if (!l.some((y) => (x.kind ? y.kind === x.kind : y.name === x.name))) l.push({ ...x, at: Date.parse(c.at) }); }
        code = projects.filter((p) => norm(p.path) !== SELF && (scan[p.path]?.providers || []).some((x) => x.id === 'ollama')).map((p) => services.find((y) => [y.project, y.cwd].some((d) => d && norm(d) === norm(p.path)))?.name || p.name).filter((n) => !l.some((x) => x.name === n));
      }
      out[s.id] = { since: this.d.since, list: l.map((x) => ({ ...x, now: this.now() - x.at < NOW })).sort((a, b) => b.at - a.at).slice(0, 8), code: [...new Set(code)].slice(0, 8) };
    }
    return out;
  }
}
