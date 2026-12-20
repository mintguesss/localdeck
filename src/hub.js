// The hub runs the collection loop and holds the latest picture of the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { isWindows } from './util/exec.js';
import { readGpus } from './collectors/gpu.js';
import { probe } from './collectors/health.js';
import { readServe, readSelf, findTailscale } from './collectors/tailscale.js';
import { discoverProjects, gitInfo, measure } from './collectors/projects.js';
import { resolveStatus, startService, stopService, setAutostart } from './services.js';
import { GpuScheduler } from './gpu/scheduler.js';
import { activeWindows, inferWindows } from './gpu/schedule.js';
import * as ollama from './gpu/ollama.js';
import { evaluate, AlertBook } from './alerts.js';
import { createNotifier } from './notify/index.js';
import { readServersMd, checkExposure, registryDrift, suggestPort } from './rules.js';
import { projectFindings, cleanupCandidates } from './maintenance.js';

export class Hub extends EventEmitter {
  constructor(config, { logger = console } = {}) {
    super();
    this.config = config; this.logger = logger;
    this.state = { startedAt: new Date().toISOString(), host: os.hostname(), platform: process.platform, tick: 0 };
    this.history = []; // [{ t, used, total, util, owners: { id: MB } }]
    this.projects = []; this.sizes = this.loadJson('sizes.json', {});
    this.suggestedWindows = [];
    this.serve = { ok: false, entries: [] }; this.tsSelf = null;
    this.snap = { processes: [], listen: [], gpuProcesses: [], disks: [], tasks: [], startup: [] };
    this.cpuPrev = os.cpus();
    this.notify = createNotifier(config, { log: (m) => this.logger.warn(m) });
    this.alerts = new AlertBook({ onChange: (a) => this.notify(a) });
    this.scheduler = new GpuScheduler({
      config,
      notify: (m) => this.notify(m),
      executors: {
        unloadOllama: (svc) => ollama.unloadAll(svc?.ollamaUrl || config.ai.ollama.baseUrl),
        stopService: (svc) => stopService(svc, this.snap),
        startService: (svc) => startService(svc),
      },
    });
    this.tsExe = findTailscale(config.tailscale.exe);
    this.worker = null;
  }

  get services() { return this.config.services; }

  loadJson(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(this.config.stateDir, name), 'utf8')); } catch { return fallback; } }
  saveJson(name, data) { try { fs.writeFileSync(path.join(this.config.stateDir, name), JSON.stringify(data)); } catch (e) { this.logger.warn(`save ${name}: ${e.message}`); } }

  audit(entry) {
    const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
    try { fs.appendFileSync(path.join(this.config.stateDir, 'audit.log'), line + '\n'); } catch { /* best effort */ }
  }

  async start() {
    if (isWindows) { const { SnapshotWorker } = await import('./platform/windows.js'); this.worker = new SnapshotWorker(); }
    this.refreshProjects().catch((e) => this.logger.warn(`projects: ${e.message}`));
    this.loop();
    this.slowTimer = setInterval(() => this.refreshProjects().catch(() => {}), 5 * 60000);
    setTimeout(() => this.scanSizes().catch((e) => this.logger.warn(`size scan: ${e.message}`)), 30000);
    this.sizeTimer = setInterval(() => this.scanSizes().catch(() => {}), (this.config.maintenance.sizeScanHours || 24) * 3600000);
    this.inferTimer = setInterval(() => this.inferSchedule().catch(() => {}), 3600000);
    setTimeout(() => this.inferSchedule().catch(() => {}), 5000);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer); clearInterval(this.slowTimer); clearInterval(this.sizeTimer); clearInterval(this.inferTimer);
    this.worker?.stop();
  }

  async loop() {
    if (this.stopped) return;
    const started = Date.now();
    try { await this.tick(); } catch (e) { this.logger.error(`tick failed: ${e.stack || e}`); }
    const wait = Math.max(1000, this.config.tickSeconds * 1000 - (Date.now() - started));
    this.timer = setTimeout(() => this.loop(), wait);
  }

  cpuPct() {
    const now = os.cpus(); let idle = 0; let total = 0;
    now.forEach((c, i) => { const p = this.cpuPrev[i]?.times || c.times; for (const k of Object.keys(c.times)) total += c.times[k] - p[k]; idle += c.times.idle - p.idle; });
    this.cpuPrev = now;
    return total ? Math.round((1 - idle / total) * 100) : 0;
  }

  async tick() {
    const n = ++this.state.tick;
    const taskNames = this.services.filter((s) => s.startup?.type === 'scheduled-task').map((s) => s.startup.task);
    const win = isWindows ? await import('./platform/windows.js') : null;
    const [snap, listen, gpu] = await Promise.all([
      this.worker ? this.worker.snapshot({ taskNames }) : Promise.resolve({ ok: false }),
      win ? win.listeningPorts() : Promise.resolve([]),
      readGpus(),
    ]);
    if (snap.ok) this.snap = { ...snap, listen };
    else this.snap = { ...this.snap, listen };
    if (!isWindows && gpu.apps?.length) this.snap.gpuProcesses = gpu.apps;
    if (n === 1 || n % 8 === 0) {
      this.serve = await readServe(this.tsExe);
      if (!this.tsSelf || n % 64 === 0) this.tsSelf = await readSelf(this.tsExe);
    }
    const probes = {};
    await Promise.all(this.services.filter((s) => s.health).map(async (s) => { probes[s.id] = await probe(s.health, { timeoutMs: 2500 }); }));
    const ollamaSvc = this.services.find((s) => s.gpu?.preempt === 'ollama-unload');
    const ollamaModels = ollamaSvc ? await ollama.loaded(ollamaSvc.ollamaUrl || this.config.ai.ollama.baseUrl) : null;

    const resolved = resolveStatus(this.services, this.snap, probes);
    const g0 = gpu.gpus?.[0] || null;
    const gpuInfo = g0 ? { ...g0 } : null;
    const now = new Date();
    const windows = activeWindows(this.config.gpu.windows, now);
    const sched = await this.scheduler.tick({ gpu: gpuInfo, services: this.services, statuses: resolved.services, activeWindows: windows, probes });

    const registry = readServersMd(this.config.rules.serversMd);
    const exposure = checkExposure({ serve: this.serve.entries, rules: this.config.rules, services: this.services, listen, registry });
    const drift = registryDrift(registry, this.services);
    this.alerts.update(evaluate({ gpu: gpuInfo, statuses: resolved.services, services: this.services, disks: this.snap.disks, exposure, highWatermark: this.config.gpu.highWatermark }), now);

    const owners = {};
    for (const [id, st] of Object.entries(resolved.services)) if (st.vramMB) owners[id] = st.vramMB;
    if (resolved.unclaimedVramMB) owners._other = resolved.unclaimedVramMB;
    if (gpuInfo) {
      this.history.push({ t: now.getTime(), used: gpuInfo.usedMB, total: gpuInfo.totalMB, util: gpuInfo.utilPct, owners });
      if (this.history.length > 450) this.history.shift();
    }
    const mem = { totalMB: Math.round(os.totalmem() / 1048576), freeMB: Math.round(os.freemem() / 1048576) };
    this.state = {
      ...this.state, at: now.toISOString(), snapshotOk: snap.ok, snapshotError: snap.ok ? null : snap.error,
      gpu: gpuInfo, gpus: gpu.gpus || [], cpuPct: this.cpuPct(), mem, disks: this.snap.disks,
      statuses: resolved.services, otherGpuProcesses: resolved.otherGpuProcesses, unclaimedVramMB: resolved.unclaimedVramMB,
      ollama: ollamaModels, scheduler: sched, activeWindows: windows,
      tailscale: { ok: this.serve.ok, serve: this.serve.entries, self: this.tsSelf },
      exposure, drift, freePorts: suggestPort({ from: this.config.rules.portSearchFrom, services: this.services, listen, serve: this.serve.entries, registry }),
      alerts: this.alerts.list(),
    };
    this.emit('state', this.state);
  }

  async refreshProjects() {
    const list = discoverProjects(this.config);
    const out = [];
    for (const p of list) out.push({ ...p, git: await gitInfo(p.path).catch(() => ({ isRepo: false })), size: this.sizes[p.path] || null });
    this.projects = out;
    this.emit('projects', out);
  }

  async scanSizes() {
    for (const p of discoverProjects(this.config)) {
      const m = await measure(p.path, { bigFileMB: this.config.maintenance.bigLogMB });
      this.sizes[p.path] = { ...m, at: new Date().toISOString() };
      const cur = this.projects.find((x) => x.path === p.path); if (cur) cur.size = this.sizes[p.path];
      this.saveJson('sizes.json', this.sizes);
    }
    this.emit('projects', this.projects);
  }

  async inferSchedule() {
    const url = this.config.gpu.inferFromNobook; if (!url) return;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const sessions = await r.json();
    const svc = this.config.gpu.inferFor || 'nobook';
    this.suggestedWindows = inferWindows(Array.isArray(sessions) ? sessions : sessions.sessions || [], { forService: svc });
  }

  projectsInUse() {
    const out = new Set();
    for (const s of this.services) {
      const dir = s.project || s.cwd; if (!dir) continue;
      if (this.state.statuses?.[s.id]?.up || s.startup?.type && s.startup.type !== 'none') out.add(path.resolve(dir).toLowerCase());
    }
    return out;
  }

  maintenance() {
    return {
      findings: projectFindings(this.projects, { idleDays: this.config.maintenance.idleDays }),
      cleanup: cleanupCandidates(this.projects, { idleDays: this.config.maintenance.idleDays, inUse: this.projectsInUse() }),
      exposure: this.state.exposure || [], drift: this.state.drift || [], freePorts: this.state.freePorts || [],
    };
  }

  // ---- actions (all go through here so they're audited) ----
  service(id) { return this.services.find((s) => s.id === id); }

  async act(id, action, { force = false, actor = 'ui' } = {}) {
    const s = this.service(id); if (!s) return { ok: false, message: `unknown service ${id}` };
    let r;
    if (action === 'start' || action === 'restart') {
      const adm = this.scheduler.admission(s, this.state.gpu, this.state.statuses || {});
      if (!adm.ok && !force) return { ok: false, blocked: true, message: adm.reason };
      if (action === 'restart') { const a = await stopService(s, this.snap); if (!a.ok) { r = a; } else await sleep(1500); }
      if (!r) r = await startService(s);
      if (adm.warn) r.message = `${r.message} (${adm.warn})`;
      this.scheduler.preempted.delete(id);
    } else if (action === 'stop') r = await stopService(s, this.snap);
    else if (action === 'autostart-on') r = await setAutostart(s, true);
    else if (action === 'autostart-off') r = await setAutostart(s, false);
    else if (action === 'unload-ollama') r = await ollama.unloadAll(s.ollamaUrl || this.config.ai.ollama.baseUrl);
    else return { ok: false, message: `unknown action ${action}` };
    this.audit({ actor, service: id, action, force, ok: r.ok, message: r.message });
    setTimeout(() => this.tick().catch(() => {}), 2500);
    return r;
  }

  tailLog(id, lines = 200) {
    const s = this.service(id); if (!s?.log) return { ok: false, message: 'no log configured' };
    try {
      const fd = fs.openSync(s.log, 'r'); const size = fs.fstatSync(fd).size;
      const len = Math.min(size, 256 * 1024); const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
      let text = buf.toString('utf8');
      if (text.includes('\u0000')) text = buf.toString('utf16le');
      const all = text.replace(/^﻿/, '').split(/\r?\n/);
      return { ok: true, path: s.log, lines: all.slice(-lines) };
    } catch (e) { return { ok: false, message: e.message }; }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
