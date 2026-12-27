// VRAM scheduler.
//
// A consumer GPU can't give each process a hard memory cap, so the scheduler
// works one level up: it knows each workload's priority and how much it needs
// at peak, keeps track of who needs memory right now (a reservation window, a
// workload that reports it's busy, or a client that asked for a lease) and,
// when the free memory can't cover that, asks lower-priority workloads to give
// memory back: unload Ollama models first, stop services marked as stoppable
// next. Stopped services are started again once the demand is over.
//
// Two refinements: a program that says it is busy (ComfyUI with a job queued)
// is not unloaded mid-job; the scheduler waits up to gpu.busyMaxWaitSec. And a
// service with gpu.idleUnloadMin gives its memory back after sitting idle that
// long, even when nobody is asking for it.
//
// With several GPUs each one is planned on its own: a service belongs to the GPU
// in gpu.device, else the one it already sits on, else the config's default.
// "auto" (services LocalDeck starts, and leases that ask for it) picks the GPU
// that fits with the least disruption.
//
// plan() and decideLease() are pure; GpuScheduler wires them to the machine.

export function plan({ totalMB, usedMB, safetyMB = 0, workloads, demands }) {
  const byId = new Map(workloads.map((w) => [w.id, w]));
  const perOwner = new Map();
  for (const d of demands) {
    const prev = perOwner.get(d.owner);
    if (!prev || d.mb > prev.mb) perOwner.set(d.owner, d);
  }
  let needed = 0;
  for (const d of perOwner.values()) {
    const use = byId.get(d.owner)?.usageMB ?? 0;
    needed += Math.max(0, d.mb - use);
  }
  const free = totalMB - usedMB - safetyMB;
  const deficit = Math.round(needed - free);
  const topPriority = Math.max(-Infinity, ...[...perOwner.values()].map((d) => d.priority ?? byId.get(d.owner)?.priority ?? 0));
  const actions = [];
  if (deficit > 0) {
    const owners = new Set(perOwner.keys());
    const victims = workloads
      .filter((w) => !owners.has(w.id) && (w.priority ?? 0) < topPriority && w.preempt && w.preempt !== 'none' && (w.usageMB || 0) > 0)
      .sort((a, b) => (a.priority - b.priority) || (b.usageMB - a.usageMB));
    let freed = 0;
    for (const v of victims) {
      if (freed >= deficit) break;
      actions.push({ type: v.preempt, id: v.id, freesMB: v.usageMB, reason: `needs ${deficit} MB for ${[...owners].join(', ')}` });
      freed += v.usageMB;
    }
  }
  return { needed: Math.round(needed), free: Math.round(free), deficit, topPriority: Number.isFinite(topPriority) ? topPriority : null, actions };
}

export function decideLease({ totalMB, usedMB, safetyMB = 0, outstandingMB = 0, workloads, request }) {
  const free = totalMB - usedMB - safetyMB - outstandingMB;
  // someone who needs nothing on top of what it holds is not turned away, however full the card is
  if (request.mb <= 0 || free >= request.mb) return { decision: 'grant', actions: [], free: Math.round(free) };
  const short = request.mb - free;
  const victims = workloads
    .filter((w) => w.id !== request.owner && (w.priority ?? 0) < request.priority && w.preempt && w.preempt !== 'none' && (w.usageMB || 0) > 0)
    .sort((a, b) => (a.priority - b.priority) || (b.usageMB - a.usageMB));
  const actions = []; let freed = 0;
  for (const v of victims) {
    if (freed >= short) break;
    actions.push({ type: v.preempt, id: v.id, freesMB: v.usageMB, reason: `lease for ${request.client} (${request.mb} MB)` });
    freed += v.usageMB;
  }
  if (freed >= short) return { decision: 'grant-after-preempt', actions, free: Math.round(free) };
  return { decision: 'wait', actions: [], free: Math.round(free), shortMB: Math.round(short - freed) };
}

let leaseSeq = 0;

export class GpuScheduler {
  constructor({ config, executors, notify = () => {}, now = () => new Date() }) {
    this.config = config; this.exec = executors; this.notify = notify; this.now = now;
    this.leases = new Map();
    this.preempted = new Map(); // service id -> { at, reason }
    this.cooldown = new Map(); // service id -> ms timestamp
    this.lastDemandAt = new Map(); // owner id -> ms
    this.busySince = new Map(); // service id -> ms when an unload was first put off because it was busy
    this.idle = new Map(); // service id -> { lastActive, lastMB }
    this.log = [];
    this.last = null;
  }

  get settings() { return this.config.gpu; }

  record(entry) {
    this.log.unshift({ at: this.now().toISOString(), ...entry });
    this.log.length = Math.min(this.log.length, 200);
  }

  // GPUs the scheduler plans for, the default one first.
  devices(ctx) {
    const skip = new Set((this.settings.exclude || []).map(Number));
    const all = (ctx.gpus?.length ? ctx.gpus : ctx.gpu ? [ctx.gpu] : []).map((g, i) => ({ ...g, index: g.index ?? i })).filter((g) => g.totalMB && !skip.has(g.index));
    const want = ctx.gpu?.index ?? Number(this.settings.device) ?? 0;
    return all.sort((a, b) => (b.index === want) - (a.index === want) || a.index - b.index);
  }

  usageOn(st, device, devs) {
    if (!st) return 0;
    if (st.vramByGpu) return st.vramByGpu[device] || 0;
    return device === devs[0]?.index ? st.vramMB || 0 : 0;
  }

  // The GPU a service belongs to right now.
  homeOf(svc, statuses, devs) {
    const d = svc?.gpu?.device;
    if (Number.isInteger(d) && devs.some((g) => g.index === d)) return d;
    const used = devs.map((g) => [g.index, this.usageOn(statuses[svc?.id], g.index, devs)]).sort((a, b) => b[1] - a[1])[0];
    return used?.[1] > 0 ? used[0] : devs[0]?.index ?? 0;
  }

  // Only GPUs of the default one's make: an iGPU is not a place to put a CUDA model.
  peersOf(devs) { const v = devs[0]?.vendor; return devs.filter((g) => g.vendor === v); }

  workloads(services, statuses, device = null, devs = []) {
    return services.filter((s) => s.gpu).map((s) => ({
      id: s.id, name: s.name || s.id, priority: s.gpu.priority ?? 0, peakMB: s.gpu.peakMB ?? 0, idleMB: s.gpu.idleMB ?? 0,
      preempt: s.gpu.preempt || 'none', usageMB: device == null ? statuses[s.id]?.vramMB || 0 : this.usageOn(statuses[s.id], device, devs), running: Boolean(statuses[s.id]?.up),
    }));
  }

  demands({ services, statuses, activeWindows, probes, devs = [] }) {
    const out = [];
    const home = (id) => this.homeOf(services.find((s) => s.id === id), statuses, devs);
    const prio = (id) => services.find((s) => s.id === id)?.gpu?.priority ?? 0;
    const peak = (id) => services.find((s) => s.id === id)?.gpu?.peakMB ?? 0;
    for (const w of activeWindows) out.push({ owner: w.for, mb: w.mb || peak(w.for), priority: prio(w.for), reason: `window ${w.label || ''} ${w.start}-${w.end}`.replace(/\s+/g, ' '), gpu: home(w.for) });
    for (const s of services) {
      if (!s.gpu?.activeProbe || !statuses[s.id]?.up) continue;
      if (isActive(s.gpu.activeProbe, probes[s.id])) out.push({ owner: s.id, mb: s.gpu.peakMB || 0, priority: s.gpu.priority ?? 0, reason: 'reports active', gpu: home(s.id) });
    }
    const t = this.now().getTime();
    for (const l of this.leases.values()) {
      if (l.expiresAt < t) { this.leases.delete(l.id); this.record({ type: 'lease-expired', id: l.id, client: l.client }); continue; }
      if (l.state === 'granted') out.push({ owner: l.owner || `lease:${l.id}`, mb: l.owner ? l.mb : (t - l.grantedAt < 90000 ? l.mb : 0), priority: l.priority, reason: `lease ${l.client}`, gpu: l.gpu ?? (l.owner ? home(l.owner) : devs[0]?.index ?? 0) });
    }
    return out;
  }

  async tick({ gpu, gpus, services, statuses, activeWindows, probes }) {
    this.lastServices = services;
    const devs = this.devices({ gpu, gpus });
    if (!devs.length) { this.last = { ok: false, reason: 'no GPU data' }; return this.last; }
    const demands = this.demands({ services, statuses, activeWindows, probes, devs });
    const t = this.now().getTime();
    for (const d of demands) this.lastDemandAt.set(`${d.gpu}|${d.owner}`, t);
    const executed = []; const plans = [];
    for (const g of devs) {
      const workloads = this.workloads(services, statuses, g.index, devs);
      const p = plan({ totalMB: g.totalMB, usedMB: g.usedMB, safetyMB: this.settings.safetyMB, workloads, demands: demands.filter((d) => d.gpu === g.index) });
      plans.push({ gpu: g.index, name: g.name, totalMB: g.totalMB, usedMB: g.usedMB, ...p, workloads });
      for (const a of p.actions) {
        if ((this.cooldown.get(a.id) || 0) > t) continue;
        if (!this.settings.enforce) { executed.push({ ...a, dryRun: true }); continue; }
        const svc = services.find((s) => s.id === a.id);
        const r = await this.run(a, svc);
        if (r.deferred) { executed.push({ ...a, deferred: true, message: r.message }); continue; }
        executed.push({ ...a, ok: r.ok, message: r.message });
        this.cooldown.set(a.id, t + 60000);
      }
    }
    if (executed.some((e) => !e.deferred)) this.notify({ level: this.settings.enforce ? 'warn' : 'info', key: 'gpu-preempt', title: this.settings.enforce ? 'VRAM: freed memory' : 'VRAM: would free memory', body: executed.filter((e) => !e.deferred).map((e) => `${e.type} ${e.id} (~${e.freesMB} MB): ${e.reason}`).join('\n') });
    const idled = await this.idleCheck({ devs, services, statuses, demands, t });
    // Restore services this scheduler stopped once nothing above them needs memory.
    const restoreAfter = (this.settings.restoreAfterSec ?? 180) * 1000;
    for (const [id, info] of this.preempted) {
      const svc = services.find((s) => s.id === id); if (!svc) { this.preempted.delete(id); continue; }
      if (info.idle) continue; // stopped for being idle: stays down until someone starts it
      const myPrio = svc.gpu?.priority ?? 0;
      const home = this.homeOf(svc, statuses, devs); const g = devs.find((x) => x.index === home);
      const blocking = demands.some((d) => d.gpu === home && (d.priority ?? 0) > myPrio);
      const lastBlock = Math.max(0, ...[...this.lastDemandAt.entries()].filter(([k]) => k.startsWith(`${home}|`) && (services.find((s) => s.id === k.slice(k.indexOf('|') + 1))?.gpu?.priority ?? 100) > myPrio).map(([, v]) => v));
      const freeNow = g.totalMB - g.usedMB - this.settings.safetyMB;
      if (blocking || t - Math.max(lastBlock, Date.parse(info.at)) < restoreAfter || freeNow < (svc.gpu?.peakMB || 0) * 0.8) continue;
      if (statuses[id]?.up) { this.preempted.delete(id); continue; }
      const r = await this.exec.startService(svc);
      this.record({ type: 'restore', id, ok: r.ok, message: r.message });
      this.notify({ level: 'info', key: `gpu-restore-${id}`, title: `VRAM: restarted ${svc.name || id}`, body: r.message });
      this.preempted.delete(id);
    }
    // top level: the default GPU; devices: every GPU, when there is more than one
    this.last = { ok: true, at: this.now().toISOString(), ...plans[0], demands, executed, idled, enforce: this.settings.enforce, ...(plans.length > 1 ? { devices: plans } : {}) };
    return this.last;
  }

  async run(action, svc, { idle = false } = {}) {
    // Don't pull the rug out from under a running job; give it busyMaxWaitSec to finish.
    if (!idle && (action.type === 'unload' || action.type === 'stop-service') && this.exec.isBusy && svc) {
      const t = this.now().getTime();
      if (await this.exec.isBusy(svc)) {
        const first = !this.busySince.has(action.id);
        const since = this.busySince.get(action.id) ?? t; this.busySince.set(action.id, since);
        if (t - since < (this.settings.busyMaxWaitSec ?? 300) * 1000) {
          if (first) this.record({ type: 'deferred', id: action.id, reason: `${svc.name || action.id} is busy; waiting for its job to finish` });
          return { ok: false, deferred: true, message: `${svc.name || action.id} is busy` };
        }
      }
      this.busySince.delete(action.id);
    }
    let r;
    if (action.type === 'ollama-unload') r = await this.exec.unloadOllama(svc);
    else if (action.type === 'stop-service') { r = await this.exec.stopService(svc); if (r.ok) this.preempted.set(action.id, { at: this.now().toISOString(), reason: action.reason, idle }); }
    else if (action.type === 'unload' && this.exec.unload) r = await this.exec.unload(svc);
    else r = { ok: false, message: `unknown action ${action.type}` };
    this.record({ type: action.type, id: action.id, freesMB: action.freesMB, reason: action.reason, ok: r.ok, message: r.message });
    return r;
  }

  // ---- leases (local clients ask before loading a model) ----
  // gpu: a GPU number, or "auto" to let the scheduler choose; the answer's lease.gpu says which.
  async requestLease({ client, mb, priority, owner, ttlSec = 600, gpu: wantGpu }, ctx) {
    const devs = this.devices(ctx); if (!devs.length) return { decision: 'wait', reason: 'no GPU data yet' };
    const t = this.now().getTime();
    const { gpu, d, prio } = this.look({ client, mb, priority, owner, gpu: wantGpu }, ctx, devs);
    if (!d) return { decision: 'wait', actions: [], reason: `no GPU ${wantGpu}`, retryAfterSec: 60 };
    if (d.decision === 'wait') { this.record({ type: 'lease-wait', client, mb, shortMB: d.shortMB }); return { ...d, gpu, reason: `short ~${d.shortMB} MB that lower-priority work cannot free`, retryAfterSec: 15 }; }
    const busy = [];
    for (const a of d.actions) { const s = ctx.services.find((x) => x.id === a.id); if (this.settings.enforce) { const r = await this.run(a, s); if (r.deferred) busy.push(a.id); } }
    if (busy.length) { this.record({ type: 'lease-wait', client, mb, reason: `${busy.join(', ')} busy` }); return { decision: 'wait', actions: d.actions, reason: `${busy.join(', ')} is finishing a job`, retryAfterSec: 10 }; }
    const id = `L${Date.now().toString(36)}${(++leaseSeq).toString(36)}`;
    const lease = { id, client: String(client).slice(0, 60), mb, priority: prio, owner: owner || null, state: 'granted', gpu, grantedAt: t, expiresAt: t + ttlSec * 1000 };
    this.leases.set(id, lease);
    this.record({ type: 'lease-grant', id, client: lease.client, mb, priority: prio, preempted: d.actions.map((a) => a.id) });
    return { decision: 'grant', lease, preempted: d.actions.map((a) => a.id) };
  }

  // What a lease would get right now. Nothing is unloaded and nothing written down.
  look({ client, mb, priority, owner, gpu: want }, ctx, devs = this.devices(ctx)) {
    const svc = owner ? ctx.services.find((s) => s.id === owner) : null;
    const prio = priority ?? svc?.gpu?.priority ?? this.settings.defaultLeasePriority ?? 30;
    return { ...this.place({ client, mb, priority: prio, owner, want, svc }, ctx, devs), prio };
  }

  // Try each candidate GPU: one with room, else the one that needs the least
  // freed, else the one closest to having room.
  place({ client = '', mb, priority, owner, want, svc }, ctx, devs = this.devices(ctx)) {
    const statuses = ctx.statuses || {}; const t = this.now().getTime();
    const running = svc && (statuses[svc.id]?.vramMB || 0) > 0;
    const auto = want === 'auto' || (want == null && svc?.gpu?.device === 'auto' && !running);
    const cands = Number.isInteger(want) ? devs.filter((g) => g.index === want) : auto ? this.peersOf(devs) : devs.filter((g) => g.index === (svc ? this.homeOf(svc, statuses, devs) : devs[0].index));
    const tried = cands.map((g) => {
      const outstanding = [...this.leases.values()].filter((l) => l.state === 'granted' && !l.owner && (l.gpu ?? devs[0].index) === g.index && t - l.grantedAt < 90000).reduce((a, l) => a + l.mb, 0);
      const workloads = this.workloads(ctx.services, statuses, g.index, devs);
      // An owner that already holds memory (e.g. the model is still loaded) only needs the difference.
      const held = owner ? (workloads.find((w) => w.id === owner)?.usageMB || 0) : 0;
      const d = decideLease({ totalMB: g.totalMB, usedMB: g.usedMB, safetyMB: this.settings.safetyMB, outstandingMB: outstanding, workloads, request: { client, mb: Math.max(0, mb - held), priority, owner } });
      return { gpu: g.index, d };
    });
    const rank = { grant: 0, 'grant-after-preempt': 1, wait: 2 };
    const cost = (x) => (x.d.decision === 'grant' ? -x.d.free : x.d.decision === 'wait' ? x.d.shortMB : x.d.actions.reduce((a, b) => a + b.freesMB, 0));
    tried.sort((a, b) => rank[a.d.decision] - rank[b.d.decision] || cost(a) - cost(b));
    return tried[0] || { gpu: null, d: null };
  }

  renewLease(id, ttlSec = 600) {
    const l = this.leases.get(id); if (!l) return null;
    l.expiresAt = this.now().getTime() + ttlSec * 1000; return l;
  }

  releaseLease(id) {
    const l = this.leases.get(id); if (!l) return false;
    this.leases.delete(id); this.record({ type: 'lease-release', id, client: l.client }); return true;
  }

  // ---- idle unloading (gpu.idleUnloadMin) ----
  // Activity: the service's VRAM moved by more than 256 MB, the GPU is busier
  // than gpu.idleUtilPct, it has a demand or a lease, or it says it is busy.
  async idleCheck({ devs, services, statuses, demands, t }) {
    const owners = new Set(demands.map((d) => d.owner));
    for (const l of this.leases.values()) if (l.owner) owners.add(l.owner);
    const out = [];
    for (const s of services) {
      const min = Number(s.gpu?.idleUnloadMin); if (!min) continue;
      const gpuBusy = (devs.find((g) => g.index === this.homeOf(s, statuses, devs))?.utilPct ?? 0) >= (this.settings.idleUtilPct ?? 10);
      const st = statuses[s.id]; const use = st?.vramMB || 0;
      const prev = this.idle.get(s.id) || { lastActive: t, lastMB: use };
      const holdsLittle = use <= (s.gpu.idleMB || 0) + 256;
      const active = !st?.up || holdsLittle || gpuBusy || owners.has(s.id) || Math.abs(use - prev.lastMB) > 256;
      const rec = { lastActive: active ? t : prev.lastActive, lastMB: use };
      this.idle.set(s.id, rec);
      if (active || t - rec.lastActive < min * 60000) continue;
      const type = s.gpu.idleAction === 'stop' ? 'stop-service' : ['unload', 'ollama-unload'].includes(s.gpu.preempt) ? s.gpu.preempt : null;
      if (!type) continue;
      if (this.exec.isBusy && await this.exec.isBusy(s)) { rec.lastActive = t; continue; }
      const a = { type, id: s.id, freesMB: use, reason: `idle for ${min} min` };
      rec.lastActive = t;
      if (!this.settings.enforce) { out.push({ ...a, dryRun: true }); this.record({ ...a, type: `idle-${type}`, dryRun: true }); continue; }
      const r = await this.run(a, s, { idle: true });
      out.push({ ...a, ok: r.ok, message: r.message });
    }
    if (out.some((x) => !x.dryRun)) this.notify({ level: 'info', key: 'gpu-idle', title: 'VRAM: gave back idle memory', body: out.map((x) => `${x.type} ${x.id} (~${x.freesMB} MB): ${x.reason}`).join('\n') });
    return out;
  }

  // Manual start from the UI: would this fit without pushing out something more important?
  admission(svc, gpu, statuses, gpus) {
    const devs = this.devices({ gpu, gpus });
    if (!svc.gpu || !devs.length) return { ok: true };
    const running = (statuses[svc.id]?.vramMB || 0) > 0;
    const at = svc.gpu.device === 'auto' && !running ? this.place({ mb: svc.gpu.peakMB || 0, priority: svc.gpu.priority ?? 0, owner: svc.id, svc }, { gpu, gpus, services: this.lastServices || [], statuses }, devs).gpu : this.homeOf(svc, statuses, devs);
    const g = devs.find((x) => x.index === at) || devs[0];
    const free = g.totalMB - g.usedMB - this.settings.safetyMB;
    const need = (svc.gpu.peakMB || 0) - this.usageOn(statuses[svc.id], g.index, devs);
    const busyAbove = (this.last?.demands || []).filter((d) => (d.gpu ?? g.index) === g.index && (d.priority ?? 0) > (svc.gpu.priority ?? 0));
    if (busyAbove.length && need > free) return { ok: false, reason: `${busyAbove.map((d) => d.owner).join(', ')} has VRAM reserved; ${svc.id} needs ~${need} MB, ${Math.max(0, Math.round(free))} MB free`, gpu: g.index };
    if (need > free) return { ok: true, gpu: g.index, warn: `${svc.id} may need ~${need} MB at peak; ${Math.max(0, Math.round(free))} MB free` };
    return { ok: true, gpu: g.index };
  }
}

// activeProbe: { path: 'active_sessions', nonEmpty: true } or { path: 'busy', equals: true }
export function isActive(probeCfg, result) {
  if (!result?.json) return false;
  const v = String(probeCfg.path || '').split('.').filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), result.json);
  if (probeCfg.nonEmpty) return Array.isArray(v) ? v.length > 0 : Boolean(v);
  if ('equals' in probeCfg) return v === probeCfg.equals;
  return Boolean(v);
}
