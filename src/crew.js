// Linked computers helping each other: a piece of AI work goes to the one with
// the most room, a model runs where it fits, and one mode or rule can act on
// several of them. Every computer still decides for itself what it does; this
// only asks, and does without when nobody answers.
import { fitModel } from './gpu/fit.js';
import { createModelProxy } from './gpu/proxy.js';

const no = (code, message = code) => ({ ok: false, code, message }); const LIVE = ['sending', 'sent', 'running'];
export const THERE = ['unload', 'stop', 'start', 'mode'];

// Which computers have this project and an AI tool, the best place first, and
// what speaks against each: mem, gpu, cpu, work, behind, battery, or elsewhere
// (another copy has work in it that is not committed).
export function idlest(rows, key, { ai = 'claude' } = {}) {
  const l = rows.filter((r) => r.ok && r.tools?.includes(ai)).map((r) => ({ r, p: (r.projects || []).find((p) => p.key && p.key === key) })).filter((x) => x.p); const dirty = l.some((x) => x.p.dirty);
  return l.map(({ r, p }) => {
    const why = []; let n = 0; const add = (v, w) => { n += v; if (!why.includes(w)) why.push(w); }; const free = r.mem ? r.mem.freeMB / 1024 : null;
    if (free != null && free < 2.5) add(4, 'mem'); else if (free != null && free < 5) add(2, 'mem'); if (r.gpu?.utilPct > 60) add(3, 'gpu'); if (r.cpuPct > 70) add(2, 'cpu'); else if (r.cpuPct > 45) add(1, 'cpu');
    if ((r.outbox || []).some((x) => LIVE.includes(x.state))) add(2, 'work'); if (p.behind) add(3, 'behind'); if (dirty && !p.dirty) add(5, 'elsewhere'); if (r.battery) add(1, 'battery');
    return { name: r.name, here: Boolean(r.here), project: p.id, label: p.name, n, why, freeGB: free == null ? null : Math.round(free) };
  }).sort((a, b) => a.n - b.n || b.here - a.here || (b.freeGB || 0) - (a.freeGB || 0));
}

export class Crew {
  constructor(hub) { this.hub = hub; this.asked = new Map(); this.models = new Map(); }
  peer(name) { return this.hub.fleet.linked.find((p) => p.name === name) || null; }
  async place(key, ai) { return key ? idlest(await this.hub.fleet.all(), key, { ai }) : []; }

  // A waiting item that may run anywhere: is another computer clearly better off?
  async handOn(x) {
    const now = Date.now(); if (now - (this.asked.get(x.id) || 0) < 30000) return false; this.asked.set(x.id, now); if (this.asked.size > 200) this.asked.clear();
    const l = await this.place(x.any, x.ai); const best = l[0]; const mine = l.find((r) => r.here); if (!best || best.here || (mine && mine.n - best.n < 2)) return false;
    const r = await this.hub.via.call(this.peer(best.name), '/api/agents/outbox', { method: 'POST', body: { op: 'add', project: best.project, ai: x.ai, text: x.text, auto: true, can: x.can, lang: x.lang } }); if (!r.data?.ok) return false;
    this.hub.audit({ actor: 'ai', action: 'ai-moved', what: x.title || x.folder, service: best.name, ok: true }); return true;
  }
  // A question or job in the copy of the project another computer has.
  async job({ on, key, ...b }) {
    const l = await this.place(key, b.ai); const to = on === 'auto' ? l[0] : l.find((x) => x.name === on); if (!to) return no('no-project'); const body = { ...b, kind: 'ask', project: to.project };
    if (to.here) return { here: true, body }; const r = await this.hub.via.call(this.peer(to.name), '/api/agents/jobs', { method: 'POST', body, ms: 20000 }); return r.data?.ok ? { ok: true, id: r.data.id, name: to.name } : no(r.data?.code || r.code || 'failed', r.data?.message || r.error);
  }

  // ---------- modes and rules ----------
  async there(name, what) { const p = this.peer(name); if (!p) return no('gone', `${name} is not linked`); if (!THERE.includes(what.type)) return no('bad', 'unknown action'); const r = await this.hub.via.call(p, '/api/crew/do', { method: 'POST', body: { type: what.type, target: what.target }, ms: 60000 }); return r.data ? { ok: r.data.ok !== false, message: r.data.message || '' } : no(r.code || 'failed', r.error || `${name} does not answer`); }
  async endThere(name) { const p = this.peer(name); if (p) await this.hub.via.call(p, '/api/modes/end', { method: 'POST', body: { restore: true }, ms: 60000 }); }
  // asked by another computer; the same things a rule may do here, nothing else
  async forOther({ type, target }, from) { if (!THERE.includes(type)) return no('bad', 'unknown action'); if (type !== 'mode' && (!this.hub.service(target) || this.hub.service(target).self)) return no('gone', `no service ${target} here`); return this.hub.computer.runRule({ id: 'linked', name: from, do: { type, target } }); }
  async choices() { return Promise.all(this.hub.fleet.linked.map(async (p) => { const r = await this.hub.via.call(p, '/api/crew'); return { name: p.name, ok: Boolean(r.data), modes: r.data?.modes || [], services: r.data?.services || [] }; })); }
  own() { return { modes: (this.hub.config.modes || []).map((m) => ({ id: m.id, name: m.name || m.id })), services: this.hub.services.filter((s) => !s.self).map((s) => ({ id: s.id, name: s.name || s.id, gpu: Boolean(s.gpu) })) }; }

  // ---------- models ----------
  get lends() { return this.hub.config.proxy?.ollama?.lend === true; }
  lender() { return this.lending ||= createModelProxy({ hub: this.hub, config: this.hub.config, kind: 'ollama', lend: true }); }
  // Could a model run here for somebody else, right now and without pushing anything out?
  async can(model) {
    if (!this.lends || !model) return { yes: false }; const { be } = this.lender(); if (await be.isLoaded(model)) return { yes: true, loaded: true }; const size = await be.has(model); if (!size) return { yes: false, why: 'no-model' };
    const f = fitModel({ source: 'ollama', name: model, bytes: size }, { scheduler: this.hub.scheduler, ctx: this.hub.gpuCtx(), measured: this.hub.measured }); return { yes: f?.verdict === 'now', why: f?.verdict || 'no-gpu' };
  }
  async lenderFor(model) {
    const l = await Promise.all(this.hub.fleet.linked.filter((p) => this.hub.peers[p.name]?.ok !== false).map(async (p) => ({ p, r: await this.hub.via.call(p, `/api/borrow?model=${encodeURIComponent(model)}`, { ms: 5000 }) }))); const yes = l.filter((x) => x.r.data?.yes); return (yes.find((x) => x.r.data.loaded) || yes[0])?.p || null;
  }
  // The answer comes back as it is made. -> status, or null when it did not work out.
  async borrow(p, { path, body, res }) {
    const s = await this.hub.via.session(p); if (s.code) return null; let r; try { r = await this.hub.via.open(p, { method: 'POST', path: `/api/borrow/run${path}`, headers: { 'content-type': 'application/json', 'x-localdeck': '1', cookie: s.cookie }, body }); } catch { return null; }
    if ([401, 404, 503].includes(r.statusCode)) { r.resume(); return null; } const { connection, 'transfer-encoding': te, 'set-cookie': sc, ...h } = r.headers; res.writeHead(r.statusCode, { ...h, 'x-localdeck-ran-on': encodeURIComponent(p.name) }); r.pipe(res); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); await new Promise((ok) => { r.on('end', ok); r.on('close', ok); }); return r.statusCode;
  }
}
