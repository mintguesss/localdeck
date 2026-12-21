// The hub runs the collection loop and holds the latest picture of the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { isWindows } from './util/exec.js';
import { readGpus, UtilSampler, gpusFromWindowsCounters } from './collectors/gpu.js';
import { probe } from './collectors/health.js';
import { readServe, readSelf, findTailscale } from './collectors/tailscale.js';
import { discoverProjects, gitInfo, measure, normRoot, scanRoot } from './collectors/projects.js';
import { editorRecents, suggestRoots } from './collectors/sources.js';
import { resolveStatus, startService, stopService, setAutostart } from './services.js';
import { GpuScheduler } from './gpu/scheduler.js';
import { activeWindows, inferWindows } from './gpu/schedule.js';
import * as ollama from './gpu/ollama.js';
import { unloadService, isBusy } from './gpu/unload.js';
import { scanModels, deleteModel } from './models.js';
import { evaluate, AlertBook } from './alerts.js';
import { createNotifier } from './notify/index.js';
import { readServersMd, checkExposure, registryDrift, suggestPort } from './rules.js';
import { projectFindings, cleanupCandidates } from './maintenance.js';
import { saveConfig, validate, refreshOf } from './config.js';
import { run } from './util/exec.js';
import { CallLog } from './ai/calls.js';
import { KeyStore } from './ai/keys.js';
import { scanProject } from './ai/scan.js';
import { buildDigest } from './ai/helpers.js';
import { pollPeer } from './peers.js';
import { findInventory, loadInventory, joinProjects } from './repofolio.js';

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
        unload: (svc) => unloadService(svc, { unloadOllama: (x) => ollama.unloadAll(x.ollamaUrl) }),
        isBusy: (svc) => isBusy(svc),
      },
    });
    this.tsExe = findTailscale(config.tailscale.exe);
    this.calls = new CallLog({ stateDir: config.stateDir });
    this.keys = new KeyStore({ stateDir: config.stateDir });
    this.aiScan = this.loadJson('ai-scan.json', {});
    this.uptime = this.loadJson('uptime.json', {}); // id -> { hourKey: [upTicks, ticks] }
    this.crashes = this.loadJson('crashes.json', {}); // id -> [{ at, restarted, message }]
    this.userStopped = new Set();
    this.peers = {}; this.repofolio = null; this.repofolioByProject = {};
    this.digest = this.loadJson('digest.json', null);
    this.models = this.loadJson('models.json', null);
    this.assistant = null; // set by the server once created
    this.worker = null;
    this.lastRun = {}; this.recents = []; this.autoRoots = null; this.suggested = null;
    this.sampler = null; this.hasNvidia = null;
  }

  get services() { return this.config.services; }

  loadJson(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(this.config.stateDir, name), 'utf8')); } catch { return fallback; } }
  saveJson(name, data) { try { fs.writeFileSync(path.join(this.config.stateDir, name), JSON.stringify(data)); } catch (e) { this.logger.warn(`save ${name}: ${e.message}`); } }

  audit(entry) {
    const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
    try { fs.appendFileSync(path.join(this.config.stateDir, 'audit.log'), line + '\n'); } catch { /* best effort */ }
  }

  async start() {
    if (!this.config.demo) {
      if (isWindows) { const { SnapshotWorker } = await import('./platform/windows.js'); this.worker = new SnapshotWorker(); }
      else { const { PosixSnapshot } = await import('./platform/posix.js'); this.worker = new PosixSnapshot(); }
      this.sampler = new UtilSampler({ everyMs: refreshOf(this.config).gpuSampleMs });
    }
    this.runJob('projects');
    this.loop();
    const first = { sizes: 30000, infer: 5000, aiScan: 60000, repofolio: 15000, peers: 3000, models: 45000 };
    for (const [name, ms] of Object.entries(first)) setTimeout(() => this.runJob(name), ms);
    this.saveTimer = setInterval(() => { this.calls.save(); this.saveJson('uptime.json', this.uptime); }, 60000);
    this.digestTimer = setInterval(() => this.maybeDigest().catch((e) => this.logger.warn(`digest: ${e.message}`)), 60000);
    this.startTimers();
  }

  // Background jobs and how often each runs (see REFRESH in config.js).
  jobs() {
    const r = refreshOf(this.config);
    return {
      projects: { every: r.projectsMin * 60000, run: () => this.refreshProjects() },
      sizes: { every: r.sizesHours * 3600000, run: () => this.scanSizes() },
      infer: { every: r.inferMin * 60000, run: () => this.inferSchedule() },
      aiScan: { every: r.aiScanHours * 3600000, run: () => this.scanAi() },
      repofolio: { every: r.repofolioMin * 60000, run: () => this.refreshRepofolio() },
      peers: { every: r.peersSec * 1000, run: () => this.pollPeers() },
      models: { every: r.modelsHours * 3600000, run: () => this.refreshModels() },
    };
  }
  startTimers() {
    for (const t of Object.values(this.jobTimers || {})) clearInterval(t);
    this.jobTimers = {};
    for (const [name, j] of Object.entries(this.jobs())) {
      this.jobTimers[name] = setInterval(() => this.runJob(name), j.every);
    }
    this.sampler?.setEvery(refreshOf(this.config).gpuSampleMs);
  }
  runJob(name) {
    const j = this.jobs()[name]; if (!j) return Promise.resolve();
    return j.run().then(() => { this.lastRun[name] = new Date().toISOString(); }).catch((e) => this.logger.warn(`${name}: ${e.message}`));
  }
  // What the settings page shows: each job's interval and when it last ran.
  refreshInfo() {
    const r = refreshOf(this.config);
    return { values: r, configured: this.config.refresh || {}, lastRun: { tick: this.state.at || null, tailscale: this.lastServeAt ? new Date(this.lastServeAt).toISOString() : this.config.demo ? this.state.at : null, ...this.lastRun }, tickMs: this.lastTickMs || null, gpuSampler: this.config.demo || (this.sampler && !this.sampler.failed && this.hasNvidia) ? 'on' : 'off' };
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer); for (const t of ['saveTimer', 'digestTimer']) clearInterval(this[t]); for (const t of Object.values(this.jobTimers || {})) clearInterval(t);
    this.sampler?.stop();
    try { this.calls.save(); this.saveJson('uptime.json', this.uptime); } catch { /* best effort */ }
    this.worker?.stop();
  }

  async loop() {
    if (this.stopped) return;
    const started = Date.now();
    try { await this.tick(); } catch (e) { this.logger.error(`tick failed: ${e.stack || e}`); }
    this.lastTickMs = Date.now() - started;
    const wait = Math.max(1000, refreshOf(this.config).tickSec * 1000 - (Date.now() - started));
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
    const units = this.services.filter((s) => s.startup?.type === 'systemd-user').map((s) => s.startup.unit);
    const labels = this.services.filter((s) => s.startup?.type === 'launchd').map((s) => s.startup.label);
    const win = isWindows ? await import('./platform/windows.js') : null;
    const [snap, listen, gpuRaw] = await Promise.all([
      this.worker ? this.worker.snapshot({ taskNames, units, labels, gpuGeneric: this.hasNvidia === false }) : Promise.resolve({ ok: false }),
      win ? win.listeningPorts() : Promise.resolve(null),
      readGpus(),
    ]);
    let gpu = gpuRaw;
    if (this.worker) {
      this.hasNvidia = gpuRaw.ok && !gpuRaw.gpus.some((g) => g.vendor);
      if (this.hasNvidia) {
        this.sampler?.start();
        const win = refreshOf(this.config).tickSec * 1000 + 500;
        gpu = { ...gpuRaw, gpus: gpuRaw.gpus.map((g) => { const st = this.sampler?.stats(g.index, win); return st ? { ...g, utilPct: st.avg, utilPeakPct: st.peak, utilSamples: st.n } : g; }) };
      } else if (!gpuRaw.ok && snap.gpuAdapters?.length) {
        const gpus = gpusFromWindowsCounters({ adapters: snap.gpuAdapters, usage: snap.gpuUsage });
        if (gpus.length) gpu = { ok: true, gpus, apps: [] };
      }
    }
    const ports = listen || snap.listen || [];
    if (snap.ok) this.snap = { ...snap, listen: ports };
    else this.snap = { ...this.snap, listen: ports };
    if (!isWindows && gpu.apps?.length) this.snap.gpuProcesses = gpu.apps;
    const tsEvery = refreshOf(this.config).tailscaleSec * 1000;
    if (n === 1 || Date.now() - (this.lastServeAt || 0) >= tsEvery) {
      this.serve = await readServe(this.tsExe);
      if (!this.tsSelf || Date.now() - (this.lastSelfAt || 0) >= tsEvery * 8) { this.tsSelf = await readSelf(this.tsExe); this.lastSelfAt = Date.now(); }
      this.lastServeAt = Date.now();
    }
    const probes = {};
    await Promise.all(this.services.filter((s) => s.health).map(async (s) => { probes[s.id] = await probe(s.health, { timeoutMs: 2500 }); }));
    const ollamaSvc = this.services.find((s) => s.gpu?.preempt === 'ollama-unload');
    const ollamaModels = ollamaSvc ? await ollama.loaded(ollamaSvc.ollamaUrl || this.config.ai.ollama.baseUrl) : null;

    const resolved = resolveStatus(this.services, this.snap, probes);
    const dev = Number(this.config.gpu.device) || 0;
    const g0 = gpu.gpus?.find((g) => g.index === dev) || gpu.gpus?.[0] || null;
    const gpuInfo = g0 ? { ...g0 } : null;
    const now = new Date();
    const windows = activeWindows(this.config.gpu.windows, now);
    const sched = await this.scheduler.tick({ gpu: gpuInfo, services: this.services, statuses: resolved.services, activeWindows: windows, probes });

    const registry = readServersMd(this.config.rules.serversMd);
    const exposure = checkExposure({ serve: this.serve.entries, rules: this.config.rules, services: this.services, listen: ports, registry });
    const drift = registryDrift(registry, this.services);
    this.alerts.update(evaluate({ gpu: gpuInfo, statuses: resolved.services, services: this.services, disks: this.snap.disks, exposure, highWatermark: this.config.gpu.highWatermark }), now);

    const owners = {};
    for (const [id, st] of Object.entries(resolved.services)) if (st.vramMB) owners[id] = st.vramMB;
    if (resolved.unclaimedVramMB) owners._other = resolved.unclaimedVramMB;
    if (gpuInfo) {
      this.history.push({ t: now.getTime(), used: gpuInfo.usedMB, total: gpuInfo.totalMB, util: gpuInfo.utilPct, owners });
      if (this.history.length > 450) this.history.shift();
    }
    this.trackUptime(resolved.services, now);
    this.watchdog(resolved.services, now);
    const mem = { totalMB: Math.round(os.totalmem() / 1048576), freeMB: Math.round(os.freemem() / 1048576) };
    this.state = {
      ...this.state, at: now.toISOString(), snapshotOk: snap.ok, snapshotError: snap.ok ? null : snap.error,
      gpu: gpuInfo, gpus: gpu.gpus || [], cpuPct: this.cpuPct(), mem, disks: this.snap.disks,
      statuses: resolved.services, otherGpuProcesses: resolved.otherGpuProcesses, unclaimedVramMB: resolved.unclaimedVramMB,
      ollama: ollamaModels, scheduler: sched, activeWindows: windows,
      tailscale: { ok: this.serve.ok, serve: this.serve.entries, self: this.tsSelf },
      exposure, drift, freePorts: suggestPort({ from: this.config.rules.portSearchFrom, services: this.services, listen: ports, serve: this.serve.entries, registry }),
      alerts: this.alerts.list(),
      uptime: Object.fromEntries(this.services.map((sv) => [sv.id, { h24: this.uptimePct(sv.id, 24), d7: this.uptimePct(sv.id, 168), crashes24h: (this.crashes[sv.id] || []).filter((c) => now - new Date(c.at) < 86400000).length }])),
      peers: Object.values(this.peers),
    };
    this.prevStatuses = resolved.services;
    this.emit('state', this.state);
  }

  async projectInputs() {
    this.recents = await editorRecents().catch(() => []);
    const roots = (this.config.projectRoots || []).map((r) => normRoot(r).path);
    // drive letters from the last snapshot; before the first one, the usual fixed drives
    let drives = isWindows ? (this.snap?.disks || []).map((d) => d.name) : [];
    if (isWindows && !drives.length) drives = ['C', 'D', 'E', 'F'].filter((d) => fs.existsSync(`${d}:\\`));
    this.suggested = suggestRoots({ drives, recents: this.recents, configured: roots });
    this.autoRoots = !roots.length && this.config.projectSources?.autoRoots !== false ? this.suggested : [];
    return { recents: this.recents, autoRoots: this.autoRoots };
  }

  // For the settings page: every place projects come from and what each found.
  projectSourcesInfo() {
    const depth = this.config.projectDepth || 3;
    const by = (src) => this.projects.filter((p) => p.source === src || p.source?.startsWith(src + ':')).length;
    const roots = (this.config.projectRoots || []).map((r) => normRoot(r, depth)).map((r) => ({ ...r, exists: Boolean(this.config.demo) || fs.existsSync(r.path), count: this.projects.filter((p) => p.source === 'folder' && (p.path.toLowerCase() + path.sep).startsWith(path.resolve(r.path).toLowerCase() + path.sep)).length }));
    const tools = {}; for (const r of this.recents || []) tools[r.tool] = (tools[r.tool] || 0) + 1;
    return {
      depth, roots, auto: (this.autoRoots || []).map((r) => r.path),
      suggested: (this.suggested || []).filter((s) => !roots.some((r) => path.resolve(r.path).toLowerCase() === s.path.toLowerCase())),
      sources: { ...{ editors: true, services: true, autoRoots: true }, ...(this.config.projectSources || {}) },
      found: { folder: by('folder'), manual: by('manual'), service: by('service'), editor: by('editor') },
      tools, manual: (this.config.projects || []).map((p) => p.path), hidden: this.config.ignoreProjects || [],
    };
  }

  async refreshProjects() {
    const list = discoverProjects(this.config, await this.projectInputs());
    const out = [];
    for (const p of list) out.push({ ...p, git: await gitInfo(p.path).catch(() => ({ isRepo: false })), size: this.sizes[p.path] || null });
    this.projects = out;
    this.emit('projects', out);
  }

  async scanSizes() {
    for (const p of [...this.projects]) {
      const m = await measure(p.path, { bigFileMB: this.config.maintenance.bigLogMB });
      this.sizes[p.path] = { ...m, at: new Date().toISOString() };
      const cur = this.projects.find((x) => x.path === p.path); if (cur) cur.size = this.sizes[p.path];
      this.saveJson('sizes.json', this.sizes);
    }
    this.emit('projects', this.projects);
  }

  async inferSchedule() {
    const url = this.config.gpu.inferFrom?.url || this.config.gpu.inferFromNobook; if (!url) return;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const sessions = await r.json();
    const svc = this.config.gpu.inferFrom?.service || this.config.gpu.inferFor || 'nobook';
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
      this.scheduler.preempted.delete(id); this.userStopped.delete(id);
    }
    else if (action === 'stop') { r = await stopService(s, this.snap); if (r.ok) this.userStopped.add(id); }
    else if (action === 'deploy') r = await this.deploy(s, actor);
    else if (action === 'autostart-on') r = await setAutostart(s, true);
    else if (action === 'autostart-off') r = await setAutostart(s, false);
    else if (action === 'unload-ollama') r = await ollama.unloadAll(s.ollamaUrl || this.config.ai.ollama.baseUrl);
    else return { ok: false, message: `unknown action ${action}` };
    this.audit({ actor, service: id, action, force, ok: r.ok, message: r.message });
    setTimeout(() => this.tick().catch(() => {}), 2500);
    return r;
  }

  // ---- uptime & watchdog ----
  trackUptime(statuses, now) {
    const h = String(Math.floor(now.getTime() / 3600000));
    const cutoff = Number(h) - 24 * 8;
    for (const s of this.services) {
      const u = this.uptime[s.id] || (this.uptime[s.id] = {});
      const b = u[h] || (u[h] = [0, 0]);
      b[1]++; if (statuses[s.id]?.up) b[0]++;
      for (const k of Object.keys(u)) if (Number(k) < cutoff) delete u[k];
    }
  }

  uptimePct(id, hours) {
    const u = this.uptime[id]; if (!u) return null;
    const from = Math.floor(Date.now() / 3600000) - hours + 1;
    let up = 0; let all = 0;
    for (const [k, [a, b]] of Object.entries(u)) if (Number(k) >= from) { up += a; all += b; }
    return all ? Math.round(up / all * 1000) / 10 : null;
  }

  uptimeHours(id, hours = 48) {
    const u = this.uptime[id] || {}; const now = Math.floor(Date.now() / 3600000); const out = [];
    for (let k = now - hours + 1; k <= now; k++) { const b = u[k]; out.push(b ? Math.round(b[0] / b[1] * 100) : null); }
    return out;
  }

  // A service that was up and dropped without anyone stopping it counts as a
  // crash; with restart.onCrash it is started again (at most restart.maxPerHour times).
  watchdog(statuses, now) {
    if (!this.prevStatuses) return;
    for (const s of this.services) {
      const was = this.prevStatuses[s.id]?.up; const is = statuses[s.id]?.up;
      if (!was || is || this.userStopped.has(s.id) || this.scheduler.preempted.has(s.id) || s.self) continue;
      const list = this.crashes[s.id] || (this.crashes[s.id] = []);
      const recent = list.filter((c) => now - new Date(c.at) < 3600000 && c.restarted).length;
      const want = s.restart?.onCrash === true && recent < (s.restart.maxPerHour ?? 3);
      const entry = { at: now.toISOString(), restarted: want };
      list.unshift(entry); list.length = Math.min(list.length, 50);
      this.saveJson('crashes.json', this.crashes);
      this.notify({ level: 'warn', key: `crash-${s.id}`, title: `${s.name || s.id} stopped unexpectedly`, body: want ? 'Restarting it.' : (s.restart?.onCrash ? `Restarted ${recent} times this hour already; leaving it down.` : 'Auto-restart is off for this service.') });
      if (want) setTimeout(async () => { const r = await startService(s); entry.message = r.message; this.audit({ actor: 'watchdog', service: s.id, action: 'restart', ok: r.ok, message: r.message }); }, (s.restart.delaySec ?? 5) * 1000);
    }
  }

  // ---- deploy: git pull, optional build steps, restart ----
  async deploy(s) {
    const dir = s.deploy?.cwd || s.cwd || s.project;
    if (!dir || !fs.existsSync(path.join(dir, '.git'))) return { ok: false, message: 'deploy needs a git project (service.project or deploy.cwd)' };
    const log = [];
    const step = async (label, file, args, timeout = 300000) => {
      const viaCmd = process.platform === 'win32' && file !== 'git' && !/\.exe$/i.test(file);
      const r = viaCmd ? await run('cmd.exe', ['/d', '/c', file, ...args], { cwd: dir, timeout }) : await run(file, args, { cwd: dir, timeout });
      log.push(`${label}: ${r.ok ? 'ok' : (r.stderr || r.error || 'failed').trim().split(/\r?\n/).slice(-1)[0]}`);
      return r.ok;
    };
    const before = (await run('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'])).stdout.trim();
    if (!await step('git pull', 'git', ['-C', dir, 'pull', '--ff-only'], 120000)) return { ok: false, message: log.join('; ') };
    const after = (await run('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'])).stdout.trim();
    if (before === after && !s.deploy?.always) return { ok: true, message: `already up to date (${after})` };
    for (const argv of s.deploy?.steps || []) { const [f, ...a] = argv; if (!await step(argv.join(' '), f, a)) return { ok: false, message: log.join('; ') }; }
    if (this.state.statuses?.[s.id]?.up) {
      const st = await stopService(s, this.snap); log.push(`stop: ${st.ok ? 'ok' : st.message}`);
      await sleep(1500);
      const r = await startService(s); log.push(`start: ${r.ok ? 'ok' : r.message}`);
      if (!r.ok) return { ok: false, message: log.join('; ') };
    }
    return { ok: true, message: `${before} → ${after}; ${log.join('; ')}` };
  }

  // ---- editing services from the dashboard ----
  saveServices(next, actor, what) {
    const errors = validate({ ...this.config, services: next });
    if (errors.length) return { ok: false, message: errors.join('; ') };
    if (this.config.demo) { this.config.services = next; return { ok: true, message: 'demo mode: not saved' }; }
    saveConfig(this.config, { services: next.map(stripRuntime) });
    this.audit({ actor, action: 'config', what });
    setTimeout(() => this.tick().catch(() => {}), 500);
    return { ok: true };
  }
  addService(svc, actor = 'ui') { if (this.service(svc.id)) return { ok: false, message: `id ${svc.id} is taken` }; return this.saveServices([...this.services, svc], actor, `add ${svc.id}`); }
  updateService(id, svc, actor = 'ui') { if (!this.service(id)) return { ok: false, message: `unknown service ${id}` }; if (svc.id !== id && this.service(svc.id)) return { ok: false, message: `id ${svc.id} is taken` }; return this.saveServices(this.services.map((s) => s.id === id ? svc : s), actor, `edit ${id}`); }
  removeService(id, actor = 'ui') { const s = this.service(id); if (!s) return { ok: false, message: `unknown service ${id}` }; if (s.self) return { ok: false, message: 'LocalDeck itself stays' }; return this.saveServices(this.services.filter((x) => x.id !== id), actor, `remove ${id}`); }

  // ---- AI per project, repofolio, peers, digest ----
  async scanAi() {
    for (const p of this.projects) { try { this.aiScan[p.path] = await scanProject(p.path); } catch { /* skip */ } }
    this.saveJson('ai-scan.json', this.aiScan);
    this.emit('projects', this.projects);
  }

  async refreshRepofolio() {
    const src = findInventory(this.config, this.projects);
    if (!src) { this.repofolio = null; this.repofolioByProject = {}; return; }
    this.repofolio = await loadInventory(src);
    this.repofolioByProject = joinProjects(this.projects, this.repofolio);
  }

  async pollPeers() {
    const list = this.config.peers || [];
    const results = await Promise.all(list.map((p) => pollPeer(p)));
    this.peers = Object.fromEntries(results.map((r) => [r.name, r]));
  }

  async maybeDigest(now = new Date()) {
    const d = this.config.digest; if (!d?.enabled) return;
    const [h, m] = String(d.at || '08:30').split(':').map(Number);
    if (now.getHours() * 60 + now.getMinutes() < h * 60 + m || this.digest?.day === now.toDateString()) return;
    await this.sendDigest(now);
  }

  async sendDigest(now = new Date()) {
    const lang = this.config.ui?.lang && this.config.ui.lang !== 'auto' ? this.config.ui.lang : (Intl.DateTimeFormat().resolvedOptions().locale || 'en');
    const dg = await buildDigest(this, { assistant: this.assistant, useAi: this.config.digest?.useAi, lang, now });
    this.digest = { ...dg, day: now.toDateString() };
    this.saveJson('digest.json', this.digest);
    const [title, ...rest] = dg.text.split('\n');
    await this.notify({ level: 'warn', key: 'digest', state: now.toDateString(), force: true, title, body: rest.join('\n') });
    return this.digest;
  }

  // ---- model library ----
  async refreshModels() {
    if (this.modelScan) return this.modelScan;
    // "models" folders the size scan found inside projects count as model folders too
    const extraDirs = this.projects.flatMap((p) => (this.sizes[p.path]?.buckets || []).filter((b) => b.kind === 'models').map((b) => ({ dir: b.path, label: p.name })));
    this.modelScan = scanModels({ config: this.config, calls: this.calls.calls, extraDirs }).then((m) => { this.models = m; this.saveJson('models.json', m); return m; }).finally(() => { this.modelScan = null; });
    return this.modelScan;
  }

  async deleteModel(id, actor = 'ui') {
    const r = await deleteModel(this.models, id, { config: this.config });
    this.audit({ actor, action: 'model-delete', model: id.replace(/^[a-z]+:/, '').slice(-120), ok: r.ok, message: r.message });
    if (r.ok) { this.models.items = this.models.items.filter((m) => m.id !== id); this.refreshModels().catch(() => {}); }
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
const stripRuntime = (s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith('__')));
