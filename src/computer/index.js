// The "Computer" pages: space, memory, startup, updates, network, backups,
// power and automation for the whole machine. Reading is free; everything that
// changes something goes through prepare() (shows exactly what would happen)
// and run() (carries out that plan, once). See confirm.js.
import os from 'node:os';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { ConfirmBook } from './confirm.js';
import { guard, within } from './guard.js';
import { diskParts, biggest, byKind, folder, growth, forget, duplicates, index, explain } from './disk.js';
import { targets, survey, remove, sizeOf } from './cleanup.js';
import { assess, diagnose } from './health.js';
import { groupApps, canEnd, label, baseName, homeOf, nowOf, programOf, runsOf, startName } from './apps.js';
import { openPorts, track } from './network.js';
import { atRisk, compare, runCopy } from './copies.js';
import { Automation } from './automation.js';
import { UsageLog, usageReport } from '../gpu/usage.js';
import { HardwareMonitor, NetRate, VitalsLog, vitalsReport } from './vitals.js';
import { realSys } from './sys.js';
import { refreshOf } from '../config.js';

const MB = 1048576; const ALONE = ['clean', 'bin', 'update', 'copy']; // never two of these at once
const PORTABLE = ['sleep', 'lock', 'restart', 'shutdown'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

async function fingerprint(p, bytes) {
  const fd = await fsp.open(p, 'r'); const h = crypto.createHash('sha1'); const b = Buffer.alloc(65536);
  try { for (const at of [0, bytes / 4, bytes / 2, bytes * 3 / 4, bytes - 65536]) { const { bytesRead } = await fd.read(b, 0, 65536, Math.max(0, Math.floor(at))); h.update(b.subarray(0, bytesRead)); } } finally { await fd.close(); }
  return h.digest('hex');
}

const CORES = Math.max(1, os.cpus().length);
export class Computer {
  constructor(hub, { sys = realSys, now = () => new Date() } = {}) {
    this.hub = hub; this.sys = sys; this.now = now; this.plans = new ConfirmBook({ now: () => now().getTime() }); this.looks = new Map(); // kind -> the look that is under way, or the last one
    this.jobs = []; this.lists = {}; this.scans = {}; this.apps = []; this.ports = []; this.portBook = hub.loadJson('ports.json', {});
    const h = hub.loadJson('health.json', null); this.health = h; this.updates = hub.loadJson('updates.json', null); this.copyLog = hub.loadJson('copies.json', {});
    this.usage = new UsageLog({ stateDir: hub.config.stateDir, keepDays: hub.config.history?.keepDays || 30, name: 'ram' }); this.memHistory = [];
    this.vitals = new VitalsLog({ stateDir: hub.config.stateDir, keepDays: hub.config.history?.keepDays || 30 }); this.rate = new NetRate(); this.monitor = new HardwareMonitor();
    this.auto = new Automation({ run: (r) => this.runRule(r), now }); this.lowMem = 0; this.pendingPower = null; this.awake = null; this.sleptOn = null; this.slow = null;
  }
  get cfg() { return this.hub.config.computer || {}; }
  get on() { return this.cfg.enabled !== false; }
  serviceList() { const st = this.hub.state.statuses || {}; return this.hub.services.map((s) => ({ ...s, up: Boolean(st[s.id]?.up) })); }
  guardCtx() { const c = this.hub.config; return { platform: this.sys.platform, home: this.sys.home, env: this.sys.env, processes: this.hub.snap?.processes || [], projects: this.hub.projects, services: this.serviceList(), protect: [c.stateDir, c.__file, c.__dir, path.resolve(import.meta.dirname, '..', '..')] }; }

  // ---- every tick ----
  observe({ statuses, disks, gpu, now }) {
    if (!this.on) { this.setAwake(false); return; }
    const procs = this.hub.snap?.processes || []; const owner = new Map();
    for (const s of this.hub.services) for (const pid of statuses[s.id]?.pids || []) owner.set(pid, { id: s.id, name: s.name || s.id });
    this.owner = owner; this.apps = groupApps(procs, owner); this.busy = this.cpuBy(procs, owner, now.getTime());
    const m = this.mem; if (m) {
      const owners = Object.fromEntries(this.apps.slice(0, 8).map((a) => [a.name, a.mb])); const used = m.totalMB - m.freeMB;
      const sample = { t: now.getTime(), used, total: m.totalMB, util: this.hub.state.cpuPct ?? null, owners };
      this.memHistory.push(sample); while (this.memHistory.length > 450) this.memHistory.shift(); this.usage.add({ ...sample, index: 0 });
      this.lowMem = m.freeMB / m.totalMB < 0.06 ? this.lowMem + 1 : 0;
    }
    this.ports = openPorts(this.hub.snap?.listen, procs, { services: this.hub.services });
    if (procs.length) { const t = track(this.ports, this.portBook, now); if (t.changed) this.hub.saveJson('ports.json', this.portBook); }
    const busy = this.busyWith(); this.setAwake(this.cfg.power?.keepAwake === 'always' || (this.cfg.power?.keepAwake === 'busy' && busy.length > 0));
    this.sleepOnTime(now, busy);
    const running = new Set(procs.map((p) => baseName(p.name).toLowerCase()));
    this.auto.tick(this.cfg.automations, { running, disks: disks || [], memFreeMB: m?.freeMB, gpu, statuses, now }).catch((e) => this.hub.logger.warn(`automation: ${e.message}`));
  }
  // Processor, temperatures and network for the long record; and what they are right now.
  async record({ now, cpuPct, snap, gpus }) {
    if (!this.on) return; const net = snap.ok ? this.rate.add(snap.net, now.getTime()) : null; const cpuC = snap.cpuC ?? (this.sys.platform === 'win32' ? await this.monitor.read() : null);
    this.vitals.add({ t: now.getTime(), cpu: cpuPct, by: this.busy || [], net, gpus, cpuC }); this.nowVitals = { cpu: cpuPct, cpuC, down: net ? Math.round(net.downPs) : null, up: net ? Math.round(net.upPs) : null, gpus: gpus.filter((g) => g.tempC != null).map((g) => ({ i: g.index, name: g.name, c: g.tempC })) };
  }
  vitalsReport(days) { const to = this.now().getTime(); const from = to - days * 86400000; return { ...vitalsReport(this.vitals.read(from, to), { from, to }), now: this.nowVitals || null, os: this.sys.platform, keepDays: this.vitals.keepDays }; }
  // Processor share per app since the last look, from each process's CPU time.
  cpuBy(procs, owner, at) {
    const prev = this.cpuSeen; const cur = new Map(procs.filter((p) => Number.isFinite(p.cpu)).map((p) => [p.pid, p.cpu])); if (!cur.size) return this.busy || [];
    this.cpuSeen = { at, cur }; const sec = prev ? (at - prev.at) / 1000 : 0; if (sec < 1) return this.busy || [];
    const m = new Map();
    for (const p of procs) { const a = prev.cur.get(p.pid); if (a == null || !(p.cpu > a) || p.pid === 0) continue; const l = label(p, owner); const g = m.get(l.key) || { name: l.name, service: l.service, pct: 0 }; g.pct += (p.cpu - a) / sec / CORES * 100; m.set(l.key, g); }
    return [...m.values()].map((g) => ({ ...g, pct: Math.min(100, Math.round(g.pct * 10) / 10) })).filter((g) => g.pct >= 0.5).sort((a, b) => b.pct - a.pct).slice(0, 5);
  }
  // The same for each graphics card: [[index, Map(pid -> %)]]
  setGpuBy(list) {
    const byPid = new Map((this.hub.snap?.processes || []).map((p) => [p.pid, p])); const out = {};
    for (const [i, by] of list) { const m = new Map(); for (const [pid, pct] of by) { const p = byPid.get(pid) || { pid, name: pid === 4 ? 'System' : `pid ${pid}` }; const l = pid === 4 ? { key: 'system', name: 'Windows' } : label(p, this.owner || new Map()); const g = m.get(l.key) || { name: l.name, service: l.service, pct: 0 }; g.pct += pct; m.set(l.key, g); } out[i] = [...m.values()].map((g) => ({ ...g, pct: Math.min(100, Math.round(g.pct * 10) / 10) })).filter((g) => g.pct >= 0.5).sort((a, b) => b.pct - a.pct).slice(0, 5); }
    this.gpuUse = out;
  }
  partsOf(s) { const c = (this.partCache ||= new WeakMap()); if (!c.has(s)) c.set(s, diskParts(s)); return c.get(s); }
  // Who uses the processor, the memory and the drives, for the overview.
  brief() {
    if (!this.on) return { cpuBy: [], gpuBy: {}, memBy: [], diskBy: {}, cpuC: null, os: this.sys.platform };
    const diskBy = {}; for (const d of this.drives()) { const s = this.getScan(d); if (s) diskBy[/^[a-z]:/i.test(d) ? d[0].toUpperCase() : d] = { at: s.at, parts: this.partsOf(s) }; }
    return { cpuC: this.nowVitals?.cpuC ?? null, os: this.sys.platform, cpuBy: this.busy || [], gpuBy: this.gpuUse || {}, memBy: this.apps.slice(0, 6).filter((a) => a.mb >= 200).map((a) => ({ name: a.name, mb: a.mb, service: a.service })), diskBy };
  }
  // set by the hub from os or /proc
  setMem(mem) { this.mem = mem; }
  busyWith() {
    const sc = this.hub.scheduler; const out = (sc?.last?.demands || []).map((d) => this.hub.service(d.owner)?.name || d.reason);
    if (this.hub.mode?.running) out.push(this.hub.mode.name); for (const j of this.jobs) if (j.status === 'running') out.push(j.kind); return [...new Set(out)];
  }
  setAwake(want) {
    if (!want) { this.awakeNo = null; if (this.awake) { this.awake(); this.awake = null; } return; } const t = this.now().getTime(); if (this.awake || (this.awakeNo && t - this.awakeNo.at < 600000)) return; // it did not work a moment ago
    this.awakeNo = null; const stop = this.sys.stayAwake((why) => { if (this.awake !== stop) return; this.awake = null; this.awakeNo = { at: this.now().getTime(), why }; }); this.awake = stop;
  }
  sleepOnTime(now, busy) {
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`; const key = `${now.toDateString()} ${hm}`;
    const s = (this.cfg.power?.sleepAt || []).find((x) => x.enabled !== false && x.at === hm && (!x.days?.length || x.days.includes(DAYS[now.getDay()])));
    if (!s || this.sleptOn === key) return; this.sleptOn = key;
    if (busy.length) { this.hub.audit({ actor: 'schedule', action: 'sleep', ok: false, message: `skipped: ${busy.join(', ')}` }); return; }
    this.schedulePower('sleep', 120, 'schedule');
    this.hub.notify({ level: 'warn', key: 'sleep-soon', state: key, title: 'Going to sleep in 2 minutes', body: 'Cancel it on the Computer page.' });
  }
  alerts(now = this.now()) {
    if (!this.on) return []; const out = [];
    if (this.lowMem >= 3) out.push({ key: 'ram-low', level: 'warn', title: 'Memory almost full', body: `${Math.round(this.mem.freeMB / 102.4) / 10} GB free; ${this.apps.slice(0, 3).map((a) => `${a.name} ${(a.mb / 1024).toFixed(1)} GB`).join(', ')}`, tk: 'al_ram' });
    // new, not marked as known, and still open: one that closed again is no longer worth a look. Only for who asked for it in Settings
    const fresh = !this.cfg.portAlerts ? [] : this.ports.filter((p) => { const b = this.portBook[p.key]; return b && !b.ok && now - Date.parse(b.at) < 24 * 3600000; });
    for (const p of fresh.slice(0, 5)) out.push({ key: `port-${p.key}`, once: true, after: 2, level: p.risky ? 'error' : 'warn', title: `${p.name} opened port ${p.port}`, body: p.scope === 'all' ? 'Open to every network; other devices reach it unless the firewall blocks it.' : 'Open to your local network; devices there reach it unless the firewall blocks it.', tk: 'al_port', bk: p.scope === 'all' ? 'al_port_all' : 'al_port_lan', v: { x: p.name, n: p.port } });
    for (const f of assess(this.health?.raw)) if (f.level === 'error') out.push({ key: `health-${f.code}`, level: 'error', title: `Computer: ${f.code.replace(/-/g, ' ')}`, body: f.x || (f.list || []).join(', ') || (f.n != null ? String(f.n) : ''), tk: `hl_${f.code.replace(/-/g, '_')}`, bk: `hf_${f.code.replace(/-/g, '_')}`, v: { x: f.x, n: f.n, v: f.v } });
    for (const b of this.copies()) if (b.overdue) out.push({ key: `copy-${b.id}`, level: 'warn', title: `Backup overdue: ${b.name}`, body: b.last ? `last on ${b.last.slice(0, 10)}` : 'never run', tk: 'al_copy', bk: b.last ? 'al_copy_last' : 'al_copy_never', v: { x: b.name, d: b.last?.slice(0, 10) } });
    return out;
  }
  async runRule(r) {
    const h = this.hub; const s = r.do.target && h.service(r.do.target); const x = h.scheduler.exec; let out;
    if (r.do.on) { out = await h.crew.there(r.do.on, r.do); h.audit({ actor: 'automation', action: r.do.type, service: `${r.do.on}: ${r.do.target}`, ok: out.ok, message: out.message }); return out; }
    if (r.do.type === 'notify') { await h.notify({ level: 'warn', key: `rule-${r.id}`, state: this.now().toISOString(), force: true, title: r.name || r.id, body: r.do.text || '' }); out = { ok: true, message: 'sent' }; } else if (r.do.type === 'mode') out = h.startMode(r.do.target, { actor: 'automation' });
    else if (r.do.type === 'unload') out = !s ? { ok: false, message: 'gone' } : await x.isBusy(s) ? { ok: false, message: 'busy' } : s.gpu?.preempt === 'ollama-unload' ? await x.unloadOllama(s) : await x.unload(s);
    else out = await h.act(r.do.target, r.do.type, { actor: 'automation' });
    h.audit({ actor: 'automation', action: r.do.type, service: r.do.target || r.id, ok: out.ok, message: out.message }); return out;
  }
  stop() { this.setAwake(false); clearTimeout(this.pendingPower?.timer); this.usage.flush(); this.vitals.flush(); for (const j of this.jobs) j.abort?.abort(); }

  // ---- background work ----
  job(kind, title, fn) {
    const j = { id: crypto.randomBytes(6).toString('hex'), kind, title, status: 'running', at: this.now().toISOString(), progress: '', abort: new AbortController() };
    this.jobs.unshift(j); this.jobs.length = Math.min(this.jobs.length, 30);
    j.done = (async () => { try { const r = await fn(j); j.status = r?.ok === false ? 'failed' : 'done'; j.result = r || {}; } catch (e) { j.status = 'failed'; j.result = { ok: false, message: e.message }; } j.endedAt = this.now().toISOString(); this.seenAll(); return j; })();
    return j;
  }
  seenAll() { for (const [k, x] of this.looks) if (x.over) this.looks.delete(k); } // something changed: look again next time
  // the same question asked twice at once is asked once
  once(key, fn) { this.asked ||= new Map(); let p = this.asked.get(key); if (!p) { p = fn().finally(() => this.asked.delete(key)); this.asked.set(key, p); } return p; }
  jobList() { return this.jobs.map(({ abort, done, ...j }) => j); }
  running(kind) { return this.jobs.find((j) => j.status === 'running' && (!kind || j.kind === kind)); }

  // ---- space ----
  file(root) { return `disk-${root.replace(/[^a-z0-9]+/gi, '_') || 'root'}.json`; }
  drives() { return this.sys.drives(this.hub.snap?.disks || this.hub.state.disks || []); }
  getScan(root) { if (!(root in this.scans)) this.scans[root] = this.hub.loadJson(this.file(root), null); return this.scans[root]; }
  scan(root) {
    if (!this.drives().includes(root)) return { ok: false, message: 'unknown drive' };
    if (this.running('scan')) return { ok: false, message: 'a scan is already running' };
    const j = this.job('scan', root, async (job) => {
      const s = await this.sys.scan(root, { signal: job.abort.signal, onProgress: (p) => { job.progress = `${(p.bytes / 1e9).toFixed(1)} GB`; job.files = p.files; } });
      const prev = this.getScan(root); s.grew = growth(s, prev); s.prevAt = prev?.at || null; this.scans[root] = s; delete this.dups; this.hub.saveJson(this.file(root), s); this.hub.lastRun.disk = s.at;
      return { ok: true, message: `${(s.total / 1e9).toFixed(1)} GB` };
    });
    return { ok: true, job: j.id };
  }
  verdict(p) { const g = guard(p, this.guardCtx()); return g.ok ? { can: true, warnings: g.warnings } : { can: false, why: g.code, by: g.by }; }
  disk(root, at) {
    const drives = this.drives().map((d) => { const s = this.getScan(d); const u = (this.hub.state.disks || []).find((x) => d.toLowerCase().startsWith(x.name.toLowerCase())) || (this.hub.state.disks || []).find((x) => x.name === d); return { root: d, scannedAt: s?.at || null, usedGB: u?.usedGB ?? null, freeGB: u?.freeGB ?? null }; });
    const r = drives.some((d) => d.root === root) ? root : drives[0]?.root; const s = r && this.getScan(r);
    if (!s) return { drives, root: r, scan: null };
    const add = (x) => ({ ...x, ...(x.rest ? { can: false, why: 'rest' } : this.verdict(x.path)) });
    const f = folder(s, at || s.root) || folder(s);
    return { drives, root: r, scan: { at: s.at, total: s.total, files: s.files, denied: s.denied, online: s.online, ms: s.ms, prevAt: s.prevAt }, kinds: byKind(s.kinds), biggest: biggest(s, 25).map(add), grew: s.grew || [], folder: { ...f, children: f.children.map(add) } };
  }
  async copiesOf(root) { // duplicate files; reading samples takes a moment, so the answer is kept until the next scan
    const s = this.getScan(root); if (!s) return []; if (this.dups?.root === root) return this.dups.list;
    const list = await duplicates(s, fingerprint); this.dups = { root, list }; return list;
  }

  async duplicatesView(root) { const list = await this.copiesOf(root); return list.map((d) => ({ ...d, extra: d.extra.map((x) => ({ path: x, ...this.verdict(x) })) })).filter((d) => d.extra.some((x) => x.can)); }
  // things inside a folder that a program manages (a Steam library, Docker's disk), from the last scan
  managedInside(p) { const out = []; for (const s of Object.values(this.scans)) if (s) for (const n of [...s.nodes, ...s.big]) if (n[0] !== p && within(n[0], p, this.sys.platform) && ['app', 'uninstall'].includes(explain(n[0])?.how)) out.push(path.basename(n[0])); return [...new Set(out)]; }
  // Lists that take seconds to make: the last one is the answer, and a new one is made behind it.
  kept(name, make, maxMs) {
    const k = this.lists[name] ||= this.hub.loadJson(`list-${name}.json`, null) || { at: 0, v: null }; const now = this.now().getTime();
    if (!k.run && now - k.at > maxMs) {
      const run = make().then((v) => { if (k.run === run) { k.v = v; k.at = this.now().getTime(); this.hub.saveJson(`list-${name}.json`, { at: k.at, v }); } return v; }).finally(() => { if (k.run === run) k.run = null; });
      k.run = run; if (k.v) run.catch((e) => this.hub.logger.warn(`${name}: ${e.message}`));
    }
    return k.v ? { ...(k.at ? { at: new Date(k.at).toISOString() } : {}), ...k.v, renewing: Boolean(k.run) } : k.run;
  }
  // after a change the old list is no answer any more, and neither is one still being made
  forgetList(name, rest = () => null) { const v = this.lists[name]?.v; this.lists[name] = { at: 0, v: v ? rest(v) : null }; }
  cleanupNow(maxMs = 600000) { return this.kept('cleanup', () => this.cleanupView(), maxMs); }
  startupNow(maxMs = 60000) { return this.kept('startup', () => this.startupList(), maxMs); }
  // made ahead, so the first look of the day is not the slow one
  async readyLists() { if (!this.on || this.hub.config.demo) return; await this.startupNow(86400000); await this.lists.startup.run; await this.cleanupNow(86400000); await this.lists.cleanup.run; }
  async cleanupView() {
    const c = this.guardCtx(); const s = await survey(targets({ env: this.sys.env, home: this.sys.home, platform: this.sys.platform }), { processes: c.processes, now: this.now().getTime(), protect: c.protect });
    return { targets: s.map(({ items, ...t }) => ({ ...t, top: items.slice(0, 3).map((i) => path.basename(i.path)) })).filter((t) => t.bytes > MB), bins: (await this.sys.binInfo().catch(() => [])) || [] };
  }
  async dueScan() { if (!this.on || this.hub.config.demo) return; const max = refreshOf(this.hub.config).diskHours * 3600000; for (const d of this.drives()) { const s = this.getScan(d); if (s && this.now() - Date.parse(s.at) < max) continue; const r = this.scan(d); if (r.ok) await this.jobs.find((j) => j.id === r.job).done; } }
  async dueUpdates() { if (!this.on || this.hub.config.demo) return; if (this.updates && this.now() - Date.parse(this.updates.at) < refreshOf(this.hub.config).updatesHours * 3600000) return; await this.refreshUpdates(); }

  // ---- lists for the page ----
  overview() {
    const st = this.hub.state; return { mem: this.mem, cpuPct: st.cpuPct, disks: st.disks || [], health: this.health ? { at: this.health.at, findings: assess(this.health.raw, { disks: st.disks || [], startupCount: this.startup?.items.filter((e) => e.enabled).length }) } : null, slow: this.slow, uptimeDays: this.health?.raw?.uptimeDays ?? null, updates: this.updates?.items?.length ?? null, atRisk: atRisk(this.hub.projects).length, unknownPorts: this.ports.filter((p) => !this.portBook[p.key]?.ok).length, power: this.powerInfo(), apps: this.apps.slice(0, 5).map(({ pids, exe, ...a }) => a) };
  }
  refreshHealth() { return this.once('health', async () => { if (!this.on) return null; this.health = { at: this.now().toISOString(), raw: await this.sys.health() }; this.hub.saveJson('health.json', this.health); return this.health; }); }
  checkSlow() { return this.once('slow', () => this.lookSlow()); }
  async lookSlow() {
    const s = await this.sys.sample(); const procs = this.hub.snap?.processes || []; const by = new Map(procs.map((p) => [p.pid, p])); const cpu = new Map();
    for (const x of s.procs || []) { const p = by.get(x.pid) || { pid: x.pid, name: x.name || `pid ${x.pid}` }; const l = label(p, this.owner); const g = cpu.get(l.key) || { name: l.name, pct: 0 }; g.pct = Math.round((g.pct + x.pct) * 10) / 10; cpu.set(l.key, g); }
    const st = this.hub.state; const c = (st.disks || []).find((d) => d.name.toUpperCase() === 'C' || d.name === '/');
    if (!this.startup) await this.startupList().catch(() => {});
    const facts = { ...s, cpuTop: [...cpu.values()].sort((a, b) => b.pct - a.pct).slice(0, 6), memTop: this.apps.slice(0, 5).map((a) => ({ name: a.name, mb: a.mb })), freeC: c ? { name: c.name, freeGB: c.freeGB, totalGB: c.usedGB + c.freeGB } : null, gpuUtil: st.gpu?.utilPct, vramPct: st.gpu ? Math.round(st.gpu.usedMB / st.gpu.totalMB * 100) : null, startupCount: this.startup?.items.filter((e) => e.enabled).length };
    delete facts.procs; this.slow = { at: this.now().toISOString(), causes: diagnose(facts), facts }; return this.slow;
  }
  appList() { const procs = this.hub.snap?.processes || []; return { mem: this.mem, total: this.apps.length, items: this.apps.slice(0, 40).map((a) => ({ key: a.key, name: a.name, mb: a.mb, count: a.count, service: a.service || null, end: canEnd(a, procs) })), history: this.memHistory }; }
  memReport(days) { const to = this.now().getTime(); const from = to - days * 86400000; return usageReport(this.usage.read(from, to), { from, to }); }
  async startupList() {
    const items = await this.sys.startup(); const procs = this.hub.snap?.processes || [];
    this.startup = { at: this.now().toISOString(), items: items.map((e) => {
      const exe = programOf(e.command); const runs = /^(wscript|cscript|powershell|pwsh|cmd|rundll32|node|py|python\w*|pythonw)(\.exe)?$/.test(exe);
      const svc = this.hub.services.find((s) => (e.source === 'task' && s.startup?.task === e.name) || (e.source === 'folder' && s.startup?.file?.toLowerCase() === e.name.toLowerCase()));
      // a service knows all that belongs to it; of a script nobody can say which of the many python.exe it is
      const st = svc && this.hub.state?.statuses?.[svc.id]; const mb = st ? (st.up ? st.memMB || null : 0) : runs ? null : nowOf(e.command, procs);
      return { id: `${e.source}|${e.path || ''}|${e.name}`, ...e, title: startName(e), exe, runs: runs ? runsOf(e.command) : '', nowMB: mb, service: svc?.id || null, self: Boolean(svc?.self), admin: ['machine', 'machine32', 'folder-all'].includes(e.source), system: /^(SecurityHealth)$/i.test(e.name) };
    }).sort((a, b) => b.enabled - a.enabled || (b.nowMB || 0) - (a.nowMB || 0)) };
    const seen = []; for (const e of this.startup.items) { const h = e.service || !e.nowMB ? '' : homeOf(e.command); if (!h) continue; if (seen.some((x) => x.startsWith(h) || h.startsWith(x))) e.twice = true; else seen.push(h); }
    return this.startup;
  }
  refreshUpdates() { return this.once('updates', async () => { if (!this.on) return null; const r = await this.sys.updates(); this.updates = { at: this.now().toISOString(), ...r }; this.hub.saveJson('updates.json', this.updates); return this.updates; }); }
  network() { return { ports: this.ports.map((p) => ({ ...p, ok: Boolean(this.portBook[p.key]?.ok), since: this.portBook[p.key]?.at || null })) }; }
  knowPort(key) { if (!this.portBook[key]) return { ok: false, message: 'not found' }; this.portBook[key].ok = true; this.hub.saveJson('ports.json', this.portBook); return { ok: true }; }
  sameDisk(a, b) { const l = this.health?.raw?.letters || []; const id = (p) => l.find((x) => x.letter.toUpperCase() === String(p)[0].toUpperCase())?.disk; return id(a) != null && id(a) === id(b); }
  copies() { return (this.cfg.backups || []).map((b) => { const l = this.copyLog[b.id]; const due = (b.everyDays || 7) * 86400000; return { ...b, name: b.name || b.id, last: l?.at || null, lastResult: l || null, sameDisk: this.sameDisk(b.from, b.to), overdue: Boolean(b.everyDays) && (!l?.okAt || this.now() - Date.parse(l.okAt) > due * 1.5) }; }); }
  backupInfo() { return { copies: this.copies(), atRisk: atRisk(this.hub.projects) }; }
  powerInfo() { const p = this.pendingPower; return { pending: p ? { action: p.action, at: p.at } : null, awake: Boolean(this.awake), awakeNo: this.awakeNo?.why ?? null, busy: this.busyWith(), keepAwake: this.cfg.power?.keepAwake || 'off', sleepAt: this.cfg.power?.sleepAt || [], wake: (this.hub.config.peers || []).filter((x) => x.mac).map((x) => ({ name: x.name })) }; }
  schedulePower(action, sec, actor = 'ui') {
    this.cancelPower(null); const at = new Date(this.now().getTime() + sec * 1000).toISOString();
    const timer = setTimeout(async () => { this.pendingPower = null; const r = await this.sys.power(action, 5); this.hub.audit({ actor, action: `power-${action}`, ok: r.ok, message: r.message }); }, sec * 1000); timer.unref?.();
    this.pendingPower = { action, at, timer }; return this.pendingPower;
  }
  cancelPower(actor = 'ui') { if (!this.pendingPower) return { ok: false, message: 'nothing is scheduled' }; clearTimeout(this.pendingPower.timer); const a = this.pendingPower.action; this.pendingPower = null; if (actor) this.hub.audit({ actor, action: `power-${a}-cancelled`, ok: true }); return { ok: true, message: a }; }

  // ================= plan =================
  async prepare(kind, q = {}) {
    if (!this.on) return { error: 'computer pages are off' };
    const fn = { trash: this.planTrash, clean: this.planClean, bin: this.planBin, end: this.planEnd, startup: this.planStartup, update: this.planUpdate, power: this.planPower, copy: this.planCopy }[kind];
    if (!fn) return { error: `unknown action ${kind}` };
    if (ALONE.includes(kind) && this.running(kind)) return { error: 'already running', job: this.running(kind).id };
    // Looking takes a moment. Asked again meanwhile (the page was loaded anew, or
    // it is open twice), the answer is the same one, not a second look.
    const key = JSON.stringify([kind, { ...q, kind: undefined }]); const had = this.looks.get(kind); const now = this.now().getTime();
    if (had?.key === key && (!had.over || (['clean', 'trash'].includes(kind) && now - had.over < 60000 && this.plans.has(had.id)))) return had.run;
    const look = { key, kind, pct: null, doing: '', over: 0, id: null }; this.looks.set(kind, look);
    look.run = (async () => { const r = await fn.call(this, q, look); const p = r.error ? r : this.plans.add(kind, r.payload, r.preview); look.id = p.id || null; return p; })().finally(() => { look.over = this.now().getTime(); }); return look.run;
  }
  // how far the looking has come, for whoever waits for it
  looking() { return [...this.looks.values()].filter((x) => !x.over).map(({ kind, pct, doing }) => ({ kind, pct, doing })); }

  async planTrash({ paths, forever = false }, look = {}) {
    const list = [...new Set((Array.isArray(paths) ? paths : []).map(String))].slice(0, 40); if (!list.length) return { error: 'nothing selected' };
    const items = []; const blocked = [];
    for (const [n, p] of list.entries()) {
      look.pct = list.length > 1 ? Math.round(n / list.length * 90) : null; look.doing = path.basename(p); let real; try { const st = await fsp.lstat(p); if (st.isSymbolicLink()) { blocked.push({ path: p, code: 'link' }); continue; } real = await fsp.realpath(p); } catch { blocked.push({ path: p, code: 'missing' }); continue; }
      const g = guard(real, this.guardCtx()); if (!g.ok) { blocked.push({ path: p, code: g.code, by: g.by }); continue; }
      const s = await sizeOf(real); items.push({ path: real, bytes: s.bytes, files: s.files, newest: Math.round(s.newest), warnings: [...g.warnings, ...(this.now() - s.newest < 7 * 86400000 ? [{ code: 'recent' }] : []), ...(this.managedInside(real).length ? [{ code: 'has-managed', x: this.managedInside(real).slice(0, 3).join(', ') }] : [])] });
    }
    const top = items.filter((a) => !items.some((b) => b !== a && a.path !== b.path && within(a.path, b.path, this.sys.platform))); // a folder already covers what is inside it
    if (!top.length) return { error: 'blocked', blocked };
    let irreversible = Boolean(forever); const notes = [];
    if (!forever && this.sys.platform === 'win32') {
      const bins = await this.sys.binInfo(); if (!bins) return { error: 'cannot read the recycle bin, so nothing is deleted' };
      for (const b of bins) {
        const mine = top.filter((i) => i.path[0].toUpperCase() === b.drive.toUpperCase()); if (!mine.length) continue;
        const cap = (b.maxMB || Math.min(50 * 1024, b.sizeGB * 1024 * 0.05)) * MB; const sum = mine.reduce((a, i) => a + i.bytes, 0);
        if (b.bypass || mine.some((i) => i.bytes >= cap)) return { error: 'too-big-for-bin', bytes: Math.max(...mine.map((i) => i.bytes)), capacity: cap, drive: b.drive };
        if (b.bytes + sum > cap) notes.push({ code: 'bin-makes-room', x: b.drive });
      }
      for (const i of top) if (!bins.some((b) => b.drive.toUpperCase() === i.path[0].toUpperCase())) return { error: 'too-big-for-bin', bytes: i.bytes, capacity: 0, drive: i.path[0] }; // USB sticks have no bin
    }
    return { payload: { items: top, forever: irreversible }, preview: { items: top, blocked, notes, bytes: top.reduce((a, i) => a + i.bytes, 0), files: top.reduce((a, i) => a + i.files, 0), irreversible } };
  }
  async planClean({ ids }, look = {}) {
    const want = new Set(Array.isArray(ids) ? ids.map(String) : []); const c = this.guardCtx();
    const list = targets({ env: this.sys.env, home: this.sys.home, platform: this.sys.platform }).filter((t) => want.has(t.id)); if (!list.length) return { error: 'nothing selected' };
    const s = (await survey(list, { processes: c.processes, now: this.now().getTime(), protect: c.protect, onProgress: (n, of, id) => { look.pct = Math.round(n / of * 100); look.doing = id; } })).filter((t) => t.items.length); const go = s.filter((t) => !t.busy);
    if (!go.length) return { error: s.length ? 'program-running' : 'already-clean', by: s[0]?.busy };
    return { payload: { targets: go }, preview: { groups: go.map((t) => ({ id: t.id, bytes: t.bytes, count: t.count, kept: t.kept, items: t.items.slice(0, 12).map((i) => ({ path: i.path, bytes: i.bytes })) })), skipped: s.filter((t) => t.busy).map((t) => ({ id: t.id, by: t.busy })), bytes: go.reduce((a, t) => a + t.bytes, 0), rebuildable: true } };
  }
  async planBin({ drive }) { const b = (await this.sys.binInfo())?.find((x) => x.drive === drive); if (!b || !b.items) return { error: 'already-clean' }; return { payload: { drive: b.drive }, preview: { drive: b.drive, bytes: b.bytes, files: b.items, irreversible: true } }; }
  async planEnd({ key, force = false }) {
    const procs = this.hub.snap?.processes || []; const a = this.apps.find((x) => x.key === key); const c = canEnd(a, procs); if (!c.ok) return { error: 'blocked', blocked: [{ path: a?.name || key, code: c.code }] };
    const by = new Map(procs.map((p) => [p.pid, p])); const list = a.pids.map((pid) => ({ pid, name: by.get(pid)?.name, exe: by.get(pid)?.exe || null }));
    return { payload: { name: a.name, list, force: Boolean(force) }, preview: { name: a.name, count: a.count, mb: a.mb, force: Boolean(force), irreversible: Boolean(force) } };
  }
  async planStartup({ id, on }) {
    const e = (this.startup || await this.startupList()).items.find((x) => x.id === id); if (!e) return { error: 'gone' };
    if (e.admin) return { error: 'needs-admin' }; if (e.self && !on) return { error: 'blocked', blocked: [{ path: e.title, code: 'localdeck' }] };
    return { payload: { entry: e, on: Boolean(on) }, preview: { name: e.title, on: Boolean(on), command: e.command, service: e.service } };
  }
  async planUpdate({ ids }) {
    const want = new Set(Array.isArray(ids) ? ids.map(String) : []); const items = (this.updates?.items || []).filter((x) => want.has(x.id)); if (!items.length) return { error: 'nothing selected' }; if (!this.updates.canInstall) return { error: 'cannot install here' };
    const first = (x) => x.name.toLowerCase().split(/\s+/)[0]; const running = items.filter((x) => (this.hub.snap?.processes || []).some((p) => baseName(p.name).toLowerCase() === first(x).replace('.js', ''))).map((x) => x.name);
    return { payload: { items }, preview: { items, running, self: items.some((x) => /^OpenJS\.NodeJS/i.test(x.id)), agreements: true } };
  }
  async planPower({ action, delaySec, mac }) {
    if (action === 'wake') { const p = (this.hub.config.peers || []).find((x) => x.name === mac && x.mac); return p ? { payload: { action, mac: p.mac }, preview: { action, name: p.name } } : { error: 'no MAC address set for this computer' }; }
    if (!PORTABLE.includes(action)) return { error: 'unknown action' };
    const sec = action === 'lock' ? 0 : Math.min(12 * 3600, Math.max(30, Math.round(Number(delaySec) || 60)));
    const unsaved = atRisk(this.hub.projects).filter((p) => p.code === 'not-committed').length;
    return { payload: { action, sec }, preview: { action, sec, busy: action === 'lock' ? [] : this.busyWith(), unsaved: ['restart', 'shutdown'].includes(action) ? unsaved : 0, remote: ['sleep', 'shutdown'].includes(action) } };
  }
  async planCopy({ id }) {
    const b = this.copies().find((x) => x.id === id); if (!b) return { error: 'gone' }; if (this.running('copy')) return { error: 'already running' };
    if (!fs.existsSync(b.from)) return { error: 'source folder is missing' }; const d = await compare(b);
    return { payload: { id, files: d.files }, preview: { name: b.name, from: b.from, to: b.to, files: d.files, bytes: d.bytes, replaced: d.replaced, total: d.total, list: d.list, sameDisk: b.sameDisk } };
  }

  // ================= run =================
  async run(id, { ack = false, actor = 'ui' } = {}) {
    if (!this.on) return { ok: false, message: 'computer pages are off' };
    const kind = this.plans.kindOf(id); if (ALONE.includes(kind) && this.running(kind)) return { ok: false, code: 'already-running', message: 'already running', job: this.running(kind).id };
    const p = this.plans.take(id, { ack }); if (p.error) return { ok: false, code: p.error, message: p.error === 'expired' ? 'this confirmation is too old; look again' : 'confirm that this cannot be undone' };
    this.seenAll();
    const a = p.payload; const log = (r, what) => { this.hub.audit({ actor, action: `computer-${p.kind}`, service: what, ok: r.ok, message: r.message }); return r; };
    if (p.kind === 'power') {
      if (a.action === 'wake') return log(await this.sys.wake(a.mac), 'wake'); if (a.action === 'lock') return log(await this.sys.power('lock'), 'lock');
      const s = this.schedulePower(a.action, a.sec, actor); return log({ ok: true, message: `${a.action} at ${s.at}` }, a.action);
    }
    if (p.kind === 'startup') { const r = log(await this.sys.setStartup(a.entry, a.on), a.entry.title); if (r.ok) { this.forgetList('startup'); await this.startupNow().catch(() => {}); } return r; }
    const titles = { trash: () => a.items.map((i) => path.basename(i.path)).join(', '), clean: () => a.targets.map((t) => t.id).join(', '), bin: () => a.drive, end: () => a.name, update: () => a.items.map((i) => i.name).join(', '), copy: () => a.id };
    const title = titles[p.kind]().slice(0, 160);
    const work = { trash: this.runTrash, clean: this.runClean, bin: async () => { const r = await this.sys.emptyBin(a.drive); return { ...r, message: r.ok ? 'emptied' : r.message }; }, end: this.runEnd, update: this.runUpdate, copy: this.runCopyJob }[p.kind];
    const j = this.job(p.kind, title, async (job) => { try { return log(await work.call(this, a, job), title); } finally { if (['clean', 'bin', 'trash'].includes(p.kind)) this.forgetList('cleanup', (v) => ({ targets: v.targets.filter((x) => p.kind !== 'clean' || !a.targets.some((y) => y.id === x.id)), bins: v.bins.filter((x) => p.kind !== 'bin' || x.drive !== a.drive) })); } }); return { ok: true, job: j.id };
  }
  async runTrash({ items, forever }, job) {
    let freed = 0; const failed = []; const c = this.guardCtx(); let n = 0;
    for (const it of items) {
      job.progress = `${++n}/${items.length}`; job.pct = Math.round((n - 1) / items.length * 100); job.doing = path.basename(it.path);
      // the plan may be minutes old: look again before touching anything
      let real; try { real = await fsp.realpath(it.path); } catch { failed.push(`${it.path}: missing`); continue; }
      const g = guard(real, c); const s = await sizeOf(it.path);
      if (real !== it.path || !g.ok) { failed.push(`${it.path}: ${g.code || 'moved'}`); continue; }
      if (s.newest > it.newest + 1000 || s.bytes > it.bytes * 1.05 + MB) { failed.push(`${it.path}: changed since you looked`); continue; }
      if (forever) { try { await this.sys.remove(it.path); } catch (e) { failed.push(`${it.path}: ${e.code || e.message}`); } } else { const [r] = await this.sys.trash([it.path]); if (!r?.gone) failed.push(`${it.path}: ${r?.code ?? 'failed'}`); }
      if (!fs.existsSync(it.path)) { freed += s.bytes; for (const x of Object.values(this.scans)) if (x && index(x)) forget(x, it.path); }
    }
    for (const [root, x] of Object.entries(this.scans)) if (x) this.hub.saveJson(this.file(root), x); delete this.dups;
    return { ok: !failed.length, freed, failed, message: failed[0] || `${(freed / 1e9).toFixed(2)} GB` };
  }
  async runClean({ targets: list }, job) {
    const all = list.reduce((a, t) => a + t.items.reduce((b, i) => b + i.files, 0), 0) || 1; let files = 0; job.freed = 0; job.pct = 0; const stop = () => job.abort.signal.aborted;
    let freed = 0; let removed = 0; const skipped = [];
    for (const t of list) {
      if (stop()) break; job.doing = t.id; const procs = this.hub.snap?.processes || []; const def = targets({ env: this.sys.env, home: this.sys.home, platform: this.sys.platform }).find((x) => x.id === t.id);
      if ((def?.app || []).some((x) => procs.some((p) => baseName(p.name).toLowerCase() === x))) { skipped.push(...t.items.map((i) => ({ path: i.path, why: 'in-use' }))); continue; }
      const ok = t.items.filter((i) => def?.dirs.some((d) => within(i.path, d, this.sys.platform) && i.path !== d));
      const r = await remove(ok, { minAgeDays: t.minAgeDays, now: this.now().getTime(), stop, onFile: (b) => { files++; job.freed += b; job.pct = Math.min(99, Math.round(files / all * 100)); job.progress = `${job.pct}%`; } }); freed += r.freed; removed += r.removed; skipped.push(...r.skipped);
    }
    return { ok: true, freed, removed, stopped: stop(), skipped: skipped.length, message: `${(freed / 1e9).toFixed(2)} GB, ${skipped.length} skipped` };
  }
  async runEnd({ list, force }) {
    const now = new Map((this.hub.snap?.processes || []).map((p) => [p.pid, p])); const same = list.filter((x) => { const p = now.get(x.pid); return p && p.name === x.name && (p.exe || null) === x.exe; }); // a pid can be reused
    for (const x of same) await this.sys.end(x.pid, force);
    for (let i = 0; i < 12 && same.some((x) => this.sys.alive(x.pid)); i++) await this.sys.sleep(500);
    const left = same.filter((x) => this.sys.alive(x.pid)).length; return { ok: left === 0, left, message: left ? `${left} still running` : 'closed' };
  }
  async runUpdate({ items }, job) {
    const results = []; for (const it of items) { job.progress = `${it.name} (${results.length + 1}/${items.length})`; job.pct = Math.round(results.length / items.length * 100); job.doing = it.name; const r = await this.sys.update(it); results.push({ name: it.name, ok: r.ok, message: r.message }); }
    this.refreshUpdates().catch(() => {}); const bad = results.filter((r) => !r.ok); return { ok: !bad.length, results, message: bad.length ? `${bad.map((b) => `${b.name}: ${b.message}`).join('; ')}`.slice(0, 300) : `${results.length} updated` };
  }
  async runCopyJob({ id, files: of = 0 }, job) {
    const b = this.copies().find((x) => x.id === id); if (!b) return { ok: false, message: 'gone' };
    const r = await runCopy(b, { now: this.now(), onProgress: (n) => { job.progress = String(n); job.pct = of ? Math.min(99, Math.round(n / of * 100)) : null; } }); const at = this.now().toISOString();
    this.copyLog[id] = { at, okAt: r.ok ? at : this.copyLog[id]?.okAt || null, ok: r.ok, copied: r.copied, bytes: r.bytes, failed: r.failed, message: r.message }; this.hub.saveJson('copies.json', this.copyLog);
    return { ...r, message: r.message || `${r.copied} files` };
  }
  // due backups run by themselves: copying never deletes anything
  async dueCopies() { if (!this.on || this.hub.config.demo) return; for (const b of this.copies()) { const l = this.copyLog[b.id]; if (!b.everyDays || this.running('copy')) continue; if (l?.okAt && this.now() - Date.parse(l.okAt) < b.everyDays * 86400000) continue; if (l?.at && this.now() - Date.parse(l.at) < 6 * 3600000) continue; await this.job('copy', b.name, (j) => this.runCopyJob({ id: b.id }, j)).done; } }
}
