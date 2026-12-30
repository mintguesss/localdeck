// The hub runs the collection loop and holds the latest picture of the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { isWindows } from './util/exec.js';
import { readGpus, UtilSampler, gpusFromWindowsCounters, assignDevices, luidMap, EngineShare } from './collectors/gpu.js';
import { answers, probe } from './collectors/health.js';
import { aboutProject } from './about.js';
import { Advisor } from './advice.js';
import { Users } from './users.js';
import { Guests } from './guests.js';
import { readServe, readSelf, readOnline, readDevices, findTailscale } from './collectors/tailscale.js';
import { discoverProjects, gitInfo, measure, normRoot, scanRoot } from './collectors/projects.js';
import { editorRecents, suggestRoots } from './collectors/sources.js';
import { resolveStatus, startService, stopService, setAutostart } from './services.js';
import { GpuScheduler } from './gpu/scheduler.js';
import { activeWindows, inferWindows } from './gpu/schedule.js';
import * as ollama from './gpu/ollama.js';
import { unloadService, isBusy, resolveUnload } from './gpu/unload.js';
import { UsageLog, usageReport, peakHints } from './gpu/usage.js';
import { changePlan, seenPeaks } from './gpu/order.js';
import { LogTail, isOomLine, triedMB, adviseOom } from './gpu/oom.js';
import { Measured, fitModel } from './gpu/fit.js';
import { planMode, startOrder, dependents } from './modes.js';
import { Plugins } from './plugins.js';
import { Computer } from './computer/index.js';
import { freeMB } from './computer/sys.js';
import { splitCmd } from './discover.js';
import net from 'node:net';
import { scanModels, deleteModel } from './models.js';
import { groupModels, traceUse } from './ai/model-use.js';
import { TodoBook, weekly } from './workbench.js';
import { Previews } from './preview.js';
import { Landscape } from './ai/landscape.js';
import { Toolbox } from './agents/tools.js';
import { Quota, canRead, fromEvent, sameAccount } from './agents/quota.js';
import { Outbox } from './agents/outbox.js';
import { openConversation } from './agents/open.js';
import { SessionBook } from './agents/sessions.js';
import { Jobs, dayKey, dueNow, limitsOf } from './agents/jobs.js';
import { describeTask, troubles } from './agents/tasks.js';
import { command } from './agents/connect.js';
import { defaultWorkDir } from './agents/copies.js';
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
import { Links } from './link.js';
import { Via } from './server/via.js';
import { Fleet, PeerLog } from './fleet.js';
import { Updater, supervised } from './update.js';
import { AutoUpdate, atWork, buildOf } from './auto-update.js';
import { Repos } from './repos.js';
import { Crew } from './crew.js';
import { Batches, ownJobs } from './batch.js';
import { Share } from './share.js';
import { Carried } from './carry.js';
import { AiSetup } from './ai/setup.js';
import { Handoffs } from './agents/handoff.js';
import { findInventory, loadInventory, loadSite, mergeSite, joinProjects, lentSite, worksOf } from './repofolio.js';
import { Pictures } from './pictures.js';

// Older versions took one failed reading for a crash of everything at once.
export function dropMisreads(crashes) {
  const n = {}; for (const l of Object.values(crashes)) for (const c of l) n[c.at] = (n[c.at] || 0) + 1;
  return Object.fromEntries(Object.entries(crashes).map(([id, l]) => [id, l.filter((c) => n[c.at] < 4)]));
}

export class Hub extends EventEmitter {
  constructor(config, { logger = console } = {}) {
    super();
    this.config = config; this.logger = logger;
    this.state = { startedAt: new Date().toISOString(), host: os.hostname(), platform: process.platform, tick: 0 };
    this.histories = {}; // GPU index -> [{ t, used, total, util, owners: { id: MB } }], the last hour
    this.usage = new UsageLog({ stateDir: config.stateDir, keepDays: config.history?.keepDays || 30 });
    this.measured = new Measured(this.loadJson('measured.json', {}));
    this.ooms = this.loadJson('oom.json', []); this.tail = new LogTail();
    this.mode = this.loadJson('mode.json', null); // the mode last switched on, until it is ended
    this.plugins = new Plugins(config, { logger });
    if (this.mode?.running) { this.mode.running = false; for (const x of this.mode.steps) if (x.status !== 'done') { x.status = 'skipped'; x.message = 'LocalDeck restarted'; } }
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
        startService: (svc) => startService(svc, { env: this.gpuEnv(svc) }),
        unload: (svc) => unloadService(svc, { unloadOllama: (x) => ollama.unloadAll(x.ollamaUrl) }),
        isBusy: (svc) => isBusy(svc),
      },
    });
    this.tsExe = findTailscale(config.tailscale.exe);
    this.calls = new CallLog({ stateDir: config.stateDir });
    this.keys = new KeyStore({ stateDir: config.stateDir });
    this.aiScan = this.loadJson('ai-scan.json', {});
    this.uptime = this.loadJson('uptime.json', {}); // id -> { hourKey: [upTicks, ticks] }
    this.previews = new Previews({ load: () => this.loadJson('previews.json', []), save: (l) => this.saveJson('previews.json', l), logger: this.logger, hideEnv: () => this.keys?.lent?.() || [] });
    this.landscape = new Landscape({ load: () => this.loadJson('claude-models.json', null), save: (l) => this.saveJson('claude-models.json', l), loadOther: () => this.loadJson('other-models.json', null), saveOther: (l) => this.saveJson('other-models.json', l), demo: Boolean(config.demo) });
    this.todos = new TodoBook({ load: () => this.loadJson('todos.json', {}), save: (d) => this.saveJson('todos.json', d) }); this.weeks = {};
    // AI tools on this computer: what is open, and work handed to them
    this.toolbox = new Toolbox(); this.workDir = config.agents?.workDir || defaultWorkDir(); this.ranSchedules = this.loadJson('ai-schedules.json', {});
    this.aiSessions = new SessionBook({ exec: run, find: (id) => this.toolbox.find(id), load: () => this.loadJson('ai-told.json', []), save: (l) => this.saveJson('ai-told.json', l) });
    const lent = () => this.keys?.lent?.() || []; const said = () => this.emit('ai', null);
    this.aiQuota = new Quota({ find: (id) => this.toolbox.find(id), exec: run, dir: this.workDir, hide: lent, stopAt: () => limitsOf(this.config.agents).stopAt, onChange: said });
    this.outbox = new Outbox({ stateDir: config.stateDir, workDir: this.workDir, toolbox: this.toolbox, book: this.aiSessions, quota: this.aiQuota, limits: () => limitsOf(this.config.agents), hide: lent, audit: (e) => this.audit({ actor: 'ai', ...e }), onChange: said, logger: this.logger, turn: (q) => this.askTurn(q), elsewhere: (x) => this.crew.handOn(x) });
    this.aiJobs = new Jobs({ toolbox: this.toolbox, stateDir: config.stateDir, workDir: this.workDir, limits: () => limitsOf(this.config.agents), hide: () => this.keys?.lent?.() || [], mcp: () => this.mcpCommand(), audit: (e) => this.audit({ actor: 'ai', ...e }), onQuota: (ai, info) => this.aiQuota.learn(ai, fromEvent(info)), onChange: (j) => this.emit('ai', j ? this.aiJobs.brief(j) : null), onPut: () => this.refreshProjects?.().catch(() => {}), logger: this.logger }); this.askPids = new Set();
    this.crashes = dropMisreads(this.loadJson('crashes.json', {})); this.fell = new Set(); // id -> [{ at, restarted, message }]
    this.acting = new Map(); this.startedAt = new Map(); this.userStopped = new Set(); this.advisor = new Advisor({ load: () => this.loadJson('advice.json', null), save: (d) => this.saveJson('advice.json', d) });
    this.users = new Users({ load: () => this.loadJson('users.json', null), save: (d) => this.saveJson('users.json', d) });
    this.guests = new Guests({ load: () => this.loadJson('guests.json', null), save: (d) => this.saveJson('guests.json', d), look: () => readDevices(this.tsExe) });
    this.links = new Links({ config, name: () => this.config.ui?.name || (config.demo ? 'demo-box' : os.hostname()), save: (peers) => saveConfig(this.config, { peers }), poll: () => this.pollPeers(), audit: (e) => this.audit(e) });
    this.via = new Via(); this.fleet = new Fleet({ hub: this, via: this.via }); this.repos = new Repos({ linked: () => this.fleet.linked, call: (p, q) => this.via.call(p, q, { ms: 9000 }) }); this.updater = new Updater(); this.restart = null; // set by the command line: end, and be started again
    this.autoUp = new AutoUpdate({ demo: Boolean(config.demo), updater: this.updater, on: () => config.update?.auto === true, busy: () => atWork(this), again: () => Boolean(this.restart) && supervised({ processes: this.snap?.processes }), restart: () => this.restart?.(), audit: (e) => this.audit(e), version: this.fleet.version, logger: this.logger }); this.state.version = this.fleet.version; this.state.build = buildOf(this.updater.root, this.fleet.version);
    this.crew = new Crew(this); this.battery = null;
    this.peerLog = new PeerLog({ load: () => this.loadJson('peer-log.json', null), save: (d) => this.saveJson('peer-log.json', d), look: (u) => (config.demo ? {} : readOnline(this.tsExe, new URL(u).hostname)) });
    this.carried = new Carried({ dir: config.stateDir || '.', load: () => this.loadJson('carried.json', []), save: (l) => this.saveJson('carried.json', l) }); this.aiSetup = new AiSetup();
    this.handoffs = new Handoffs({ target: (q) => this.aiTarget(q), find: (id) => this.toolbox.find(id), quota: this.aiQuota, hide: () => this.keys?.lent?.() || [], dir: this.workDir, audit: (e) => this.audit({ actor: 'ai', ...e }) });
    this.share = new Share({ config, stateDir: config.stateDir, load: () => this.loadJson('share.json', null), save: (d) => this.saveJson('share.json', d), onCome: (f) => { this.audit({ actor: f.from || 'ui', action: 'share-got', what: f.name, ok: true }); this.emit('share', { got: f }); }, logger: this.logger });
    const mine = ownJobs(this); const far = async (c, p, o) => { const to = this.crew.peer(c); return to ? this.via.call(to, p, o) : { status: 404, code: 'gone', error: `${c} is not linked` }; };
    this.batches = new Batches({ rows: () => this.fleet.all(), call: (c, p, o) => (c === this.links.name() ? mine(p, o) : far(c, p, o)), load: () => this.loadJson('batches.json', []), save: (l) => this.saveJson('batches.json', l), parallel: () => limitsOf(this.config.agents).parallel, audit: (e) => this.audit({ actor: 'ai', ...e }), onChange: () => this.emit('ai', null), tell: (x) => this.tellBatch(x) });
    this.peers = {}; this.repofolio = null; this.repofolioByProject = {}; this.siteFrom = ''; this.pictures = new Pictures({ dir: path.join(config.stateDir || '.', 'pictures'), logger: this.logger });
    this.digest = this.loadJson('digest.json', null);
    this.models = this.loadJson('models.json', null);
    this.computer = new Computer(this); this.engines = new EngineShare();
    this.assistant = null; // set by the server once created
    this.worker = null;
    this.lastRun = {}; this.recents = []; this.autoRoots = null; this.suggested = null;
    this.sampler = null; this.hasNvidia = null;
  }

  get services() { return this.config.services; }
  get primaryGpu() { return this.state.gpu?.index ?? (Number(this.config.gpu.device) || 0); }
  get history() { return (this.histories[this.primaryGpu] ||= []); }
  gpuCtx() { return { gpu: this.state.gpu, gpus: this.state.gpus, services: this.services, statuses: this.state.statuses || {} }; }

  loadJson(name, fallback) { try { return JSON.parse(fs.readFileSync(path.join(this.config.stateDir, name), 'utf8')); } catch { return fallback; } }
  saveJson(name, data) { try { fs.writeFileSync(path.join(this.config.stateDir, name), JSON.stringify(data), { mode: 0o600 }); } catch (e) { this.logger.warn(`save ${name}: ${e.message}`); } }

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
    await this.plugins.load(); this.computer.sys.battery?.().then((b) => { this.battery = b; }).catch(() => {});
    this.loadHistory();
    this.runJob('projects');
    this.loop();
    setTimeout(() => this.toolbox.look({}).catch(() => {}), 9000).unref?.();
    const first = { sizes: 30000, infer: 5000, aiScan: 60000, repofolio: 15000, peers: 3000, models: 45000, health: 20000, updatesDue: 90000, copiesDue: 150000, diskDue: 240000, listsDue: 75000, selfUpdate: 120000 };
    for (const [name, ms] of Object.entries(first)) setTimeout(() => this.runJob(name), ms);
    this.saveTimer = setInterval(() => { this.calls.save(); this.saveJson('uptime.json', this.uptime); }, 60000);
    this.aiTimer = setInterval(() => this.watchAi().catch((e) => this.logger.warn(`ai: ${e.message}`)), 4000); this.aiTimer.unref?.();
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
      health: { every: r.healthMin * 60000, run: () => this.computer.refreshHealth() },
      // long intervals: look every hour whether it is time, so restarts don't put it off forever
      updatesDue: { every: 3600000, run: () => this.computer.dueUpdates() },
      diskDue: { every: 3600000, run: () => this.computer.dueScan() },
      copiesDue: { every: 3600000, run: () => this.computer.dueCopies() },
      listsDue: { every: 3600000, run: () => this.computer.readyLists() },
      selfUpdate: { every: 5 * 60000, run: async () => { if (!this.config.demo) await this.autoUp.step(); } }, // it decides itself how often GitHub is asked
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
    return { values: r, configured: this.config.refresh || {}, lastRun: { tick: this.state.at || null, updates: this.computer.updates?.at || null, tailscale: this.lastServeAt ? new Date(this.lastServeAt).toISOString() : this.config.demo ? this.state.at : null, ...this.lastRun }, tickMs: this.lastTickMs || null, gpuSampler: this.config.demo || (this.sampler && !this.sampler.failed && this.hasNvidia) ? 'on' : 'off' };
  }

  stop() {
    this.stopped = true; this.previews.stopAll().catch(() => {}); this.aiJobs.stopAll().catch(() => {}); this.outbox.stopAll().catch(() => {}); clearInterval(this.aiTimer);
    clearTimeout(this.timer); for (const t of ['saveTimer', 'digestTimer']) clearInterval(this[t]); for (const t of Object.values(this.jobTimers || {})) clearInterval(t);
    this.sampler?.stop();
    try { this.calls.save(); this.saveJson('uptime.json', this.uptime); this.advisor.keep(true); this.usage.flush(); this.computer.stop(); } catch { /* best effort */ }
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

  usersNow() { return this.users.brief({ services: this.services, projects: this.projects, scan: this.aiScan, calls: this.calls?.calls }); }

  // The few numbers that change all the time, for the live rings (every 1.5 s
  // while a page is open). Costs next to nothing: no program is started for it.
  pulse() {
    const g = this.state.gpu; const mem = this.state.mem;
    return { cpuPct: this.cpuPct('cpuPulse'), usedMB: isWindows && mem ? mem.totalMB - Math.round(os.freemem() / 1048576) : null, gpus: (this.state.gpus || []).map((x) => ({ index: x.index, utilPct: this.sampler?.latest(x.index) ?? x.utilPct ?? null })), gpuPct: g ? this.sampler?.latest(g.index) ?? g.utilPct ?? null : null };
  }

  cpuPct(key = 'cpuPrev') {
    this[key] ||= this.cpuPrev; const prev = this[key];
    const now = os.cpus(); let idle = 0; let total = 0;
    now.forEach((c, i) => { const p = prev[i]?.times || c.times; for (const k of Object.keys(c.times)) total += c.times[k] - p[k]; idle += c.times.idle - p.idle; });
    this[key] = now;
    return total ? Math.round((1 - idle / total) * 100) : 0;
  }

  async tick() {
    const n = ++this.state.tick; const say = (step) => { if (n === 1) { this.state.starting = step; this.emit('starting', step); } }; say(1); // how far the first round is, for a page that waits for it
    const taskNames = this.services.filter((s) => s.startup?.type === 'scheduled-task').map((s) => s.startup.task);
    const units = this.services.filter((s) => s.startup?.type === 'systemd-user').map((s) => s.startup.unit);
    const labels = this.services.filter((s) => s.startup?.type === 'launchd').map((s) => s.startup.label);
    const win = isWindows ? await import('./platform/windows.js') : null;
    const [snap, net, gpuRaw] = await Promise.all([
      this.worker ? this.worker.snapshot({ taskNames, units, labels, gpuGeneric: this.hasNvidia === false }) : Promise.resolve({ ok: false }),
      win ? (this.sockets ||= new win.Sockets()).read() : Promise.resolve(null),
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
    // no listening port at all means the reading failed, not that every service stopped
    const ports = net?.listen.length ? net.listen : snap.listen?.length ? snap.listen : this.snap?.listen || [];
    if (snap.ok) this.snap = { ...snap, listen: ports };
    else this.snap = { ...this.snap, listen: ports };
    if (!isWindows && gpu.apps?.length) this.snap.gpuProcesses = gpu.apps;
    else if (gpu.gpus?.length) this.snap.gpuProcesses = assignDevices(this.snap.gpuProcesses || [], gpu.gpus, gpu.apps);
    const tsEvery = refreshOf(this.config).tailscaleSec * 1000; say(2);
    if (n === 1 || Date.now() - (this.lastServeAt || 0) >= tsEvery) {
      this.serve = await readServe(this.tsExe);
      if (!this.tsSelf || Date.now() - (this.lastSelfAt || 0) >= tsEvery * 8) { this.tsSelf = await readSelf(this.tsExe); this.lastSelfAt = Date.now(); }
      this.lastServeAt = Date.now();
    }
    const probes = {}; say(3);
    await Promise.all(this.services.filter((s) => s.health).map(async (s) => { probes[s.id] = await probe(s.health, { timeoutMs: 2500 }); }));
    const ollamaSvc = this.services.find((s) => s.gpu?.preempt === 'ollama-unload');
    const ollamaModels = ollamaSvc ? await ollama.loaded(ollamaSvc.ollamaUrl || this.config.ai.ollama.baseUrl) : null;

    const resolved = resolveStatus(this.services, this.snap, probes, gpu.gpus); await this.standsAfterAll(resolved.services);
    const dev = Number(this.config.gpu.device) || 0;
    const g0 = gpu.gpus?.find((g) => g.index === dev) || gpu.gpus?.[0] || null;
    const gpuInfo = g0 ? { ...g0 } : null;
    const now = new Date();
    const windows = activeWindows(this.config.gpu.windows, now);
    const sched = await this.scheduler.tick({ gpu: gpuInfo, gpus: gpu.gpus, services: this.services, statuses: resolved.services, activeWindows: windows, probes });

    const registry = readServersMd(this.config.rules.serversMd);
    const exposure = checkExposure({ serve: this.serve.entries, rules: this.config.rules, services: this.services, listen: ports, registry });
    const drift = registryDrift(registry, this.services);
    this.recordUsage({ gpus: gpu.gpus || [], primary: gpuInfo, statuses: resolved.services, unclaimedVramMB: resolved.unclaimedVramMB, unclaimedByGpu: resolved.unclaimedByGpu, now });
    if (ollamaSvc && ollamaModels?.ok && this.measured.observe(ollamaModels.models, resolved.services[ollamaSvc.id]?.vramMB || 0, now) && this.measured.dirty) { this.saveJson('measured.json', this.measured.data); this.measured.dirty = false; }
    this.watchOom(resolved.services, gpu.gpus || [], now);
    // stopped on purpose, by a mode or by the scheduler: not an outage
    const expected = new Set([...(this.mode?.stopped || []), ...this.scheduler.preempted.keys()]);
    const mem = { totalMB: Math.round(os.totalmem() / 1048576), freeMB: await freeMB() };
    this.computer.setMem(mem); this.computer.observe({ statuses: resolved.services, disks: this.snap.disks, gpu: gpuInfo, now });
    const cpuPct = this.cpuPct(); await this.computer.record({ now, cpuPct, snap, gpus: gpu.gpus || [] });
    if (snap.ok && snap.gpuEngines?.length) { const s = this.engines.add(snap.gpuEngines, Number(snap.gpuEnginesAt)); if (s) { const at = new Map([...luidMap(snap.gpuProcesses || [], gpu.gpus || [], gpu.apps || [])].map(([l, i]) => [l.toLowerCase(), i])); this.computer.setGpuBy([...s].filter(([l]) => at.has(l)).map(([l, by]) => [at.get(l), by])); } }
    const found = evaluate({ gpu: gpuInfo, statuses: resolved.services, services: this.services.map((x) => (expected.has(x.id) ? { ...x, optional: true } : x)), disks: this.snap.disks, exposure, highWatermark: this.config.gpu.highWatermark });
    this.alerts.update([...found, ...this.autoUp.alerts(), ...this.oomAlerts(now), ...this.computer.alerts(now), ...this.peerLog.alerts(this.config.peers || [], (n) => this.fleet.kept.get(`${n} /api/brief`)?.data?.battery ?? this.peers[n]?.battery), ...this.plugins.alerts({ ...this.state, gpu: gpuInfo, gpus: gpu.gpus || [], statuses: resolved.services })], now);
    this.trackUptime(resolved.services, now);
    this.watchdog(resolved.services, now);
    if (!this.config.demo) { const talks = [...(net?.talks || []), ...(snap.talks || [])]; this.users.heard(talks, { services: this.services, statuses: resolved.services, processes: this.snap.processes }); this.advisor.heard(talks, resolved.services, this.services); if (n % 15 === 5) this.advisor.look(this.services, resolved.services).catch((e) => this.logger.warn(`advice: ${e.message}`)); }
    if (n % 10 === 1) this.advise();
    this.state = {
      ...this.state, starting: undefined, at: now.toISOString(), snapshotOk: snap.ok, snapshotError: snap.ok ? null : snap.error,
      gpu: gpuInfo, gpus: gpu.gpus || [], cpuPct, mem, disks: this.snap.disks, ...this.computer.brief(),
      statuses: resolved.services, otherGpuProcesses: resolved.otherGpuProcesses, unclaimedVramMB: resolved.unclaimedVramMB, unclaimedByGpu: resolved.unclaimedByGpu,
      mode: this.mode, oom24h: this.ooms.filter((o) => now - Date.parse(o.at) < 86400000).length,
      ollama: ollamaModels, scheduler: sched, activeWindows: windows,
      tailscale: { ok: this.serve.ok, serve: this.serve.entries, self: this.tsSelf },
      exposure, drift, freePorts: suggestPort({ from: this.config.rules.portSearchFrom, services: this.services, listen: ports, serve: this.serve.entries, registry }),
      alerts: this.alerts.list(), updated: this.autoUp.last, tips: this.advisor.list, users: this.usersNow(),
      uptime: Object.fromEntries(this.services.map((sv) => [sv.id, { h24: this.uptimePct(sv.id, 24), d7: this.uptimePct(sv.id, 168), crashes24h: (this.crashes[sv.id] || []).filter((c) => now - new Date(c.at) < 86400000).length }])),
      peers: this.peerList(), previews: this.previews.list(), ai: this.aiBrief(), computer: { on: this.computer.on, jobs: this.computer.jobList().slice(0, 4), pending: this.computer.powerInfo().pending },
    };
    this.prevStatuses = resolved.services;
    if (n === 1) { this.share.tidy(); await this.resumeHold(); await this.previews.reap(this.snap?.processes || []); await this.aiJobs.reap(this.snap?.processes || []); await this.outbox.reap(this.snap?.processes || []); }
    this.emit('state', this.state);
  }

  // ---- VRAM history ----
  recordUsage({ gpus, primary, statuses, unclaimedVramMB = 0, unclaimedByGpu, now }) {
    for (const g of gpus) {
      if (g.usedMB == null) continue;
      const idx = g.index; const main = idx === primary?.index; const owners = {};
      for (const [id, st] of Object.entries(statuses)) { const mb = st.vramByGpu ? st.vramByGpu[idx] : main ? st.vramMB : 0; if (mb) owners[id] = mb; }
      const other = unclaimedByGpu ? unclaimedByGpu[idx] : main ? unclaimedVramMB : 0; if (other) owners._other = other;
      const h = (this.histories[idx] ||= []); const sample = { t: now.getTime(), used: g.usedMB, total: g.totalMB, util: g.utilPct, owners };
      h.push(sample); while (h.length > 450) h.shift();
      this.usage.add({ ...sample, index: idx });
    }
  }
  // After a restart the last hour comes back from disk (one point a minute).
  loadHistory() {
    try { for (const r of this.usage.read(Date.now() - 3600000)) (this.histories[r.i] ||= []).push({ t: r.t, used: r.u, total: r.n, util: r.x, owners: r.o }); } catch { /* starts empty */ }
  }
  usageReport({ days = 7, gpu = null } = {}) {
    const to = Date.now(); const from = to - days * 86400000; const idx = gpu ?? this.primaryGpu;
    const rows = this.usage.read(from, to, idx);
    return { gpu: idx, days, ...usageReport(rows, { from, to }), peakHints: peakHints(rows, this.services) };
  }

  // Set a service's peak to what its history shows.
  applyPeak(id, actor = 'ui') {
    const h = peakHints(this.usage.read(Date.now() - 30 * 86400000), this.services).find((x) => x.id === id); const s = this.service(id);
    if (!h || !s) return { ok: false, message: 'nothing to change' };
    const r = this.updateService(id, { ...s, gpu: { ...s.gpu, peakMB: h.suggestMB } }, actor);
    return { ...r, message: r.message || `${id}: peak ${h.setMB} → ${h.suggestMB} MB` };
  }

  // Who goes first, and how much each may need: { order: [ids] } or { id, priority?, peakMB? }.
  changeGpuPlan(b, actor = 'ui') {
    const p = changePlan(this.services, b); if (p.error) return { ok: false, message: p.error };
    if (!p.changed.length) return { ok: true, changed: [] };
    const r = this.saveServices(p.services, actor, `gpu order: ${p.changed.map((c) => `${c.id}${c.priority != null ? ` #${c.priority}` : ''}${c.peakMB != null ? ` ${c.peakMB} MB` : ''}`).join(', ')}`);
    return { ...r, changed: p.changed };
  }
  // The most each service used in the last month; a month of minutes is read at most every ten minutes.
  seenPeaks() {
    if (!this.seenAt || Date.now() - this.seenAt.t > 600000) this.seenAt = { t: Date.now(), rows: seenPeaks(this.usage.read(Date.now() - 30 * 86400000), this.services) };
    return this.seenAt.rows;
  }

  // ---- out of memory ----
  watchOom(statuses, gpus, now) {
    for (const s of this.services) {
      if (!s.log) continue;
      const lines = this.tail.read(s.log).filter(isOomLine); if (!lines.length) continue;
      const best = lines.find((l) => triedMB(l)) || lines[0];
      this.recordOom({ service: s.id, line: best, tried: triedMB(best), now, gpus });
    }
  }
  recordOom({ service = null, client = null, line = '', tried = null, now = new Date(), gpus = this.state.gpus || [] }) {
    const who = service || client; const prev = this.ooms.find((o) => (o.service || o.client) === who);
    if (prev && now - Date.parse(prev.last || prev.at) < 60000) { prev.count = (prev.count || 1) + 1; prev.last = now.toISOString(); this.saveJson('oom.json', this.ooms); return prev; }
    const svc = service ? this.service(service) : null;
    const devs = this.scheduler.devices({ gpu: this.state.gpu || gpus[0], gpus });
    const idx = svc ? this.scheduler.homeOf(svc, this.state.statuses || {}, devs) : devs[0]?.index ?? 0;
    // the failing program may already have let go: use the fullest moment of the last 90 s
    const near = (this.histories[idx] || []).filter((h) => now.getTime() - h.t < 90000).sort((a, b) => b.used - a.used)[0];
    const g = gpus.find((x) => x.index === idx); const total = near?.total ?? g?.totalMB ?? null; const holders = near?.owners || {};
    const asked = (this.scheduler.last?.demands || []).some((d) => d.owner === service);
    const e = { id: `${now.getTime().toString(36)}-${String(who || 'gpu').slice(0, 40)}`, at: now.toISOString(), service, client, gpu: idx, line: String(line).trim().slice(0, 300), triedMB: tried, usedMB: near?.used ?? g?.usedMB ?? null, totalMB: total, holders, count: 1,
      advice: adviseOom({ service: svc, services: this.services, holders, totalMB: total, safetyMB: this.config.gpu.safetyMB, defaultPriority: this.config.gpu.defaultLeasePriority, tried, asked }) };
    this.ooms.unshift(e); this.ooms.length = Math.min(this.ooms.length, 100);
    this.saveJson('oom.json', this.ooms);
    this.audit({ actor: 'oom', service: who, action: 'oom', ok: false, message: e.line });
    return e;
  }
  oomAlerts(now) {
    const seen = new Set();
    return this.ooms.filter((o) => now - Date.parse(o.last || o.at) < 30 * 60000 && !o.dismissed && !seen.has(o.service || o.client) && seen.add(o.service || o.client))
      .map((o) => ({ key: `oom-${o.service || o.client}`, once: true, level: 'error', title: `${this.service(o.service)?.name || o.service || o.client} ran out of VRAM`, tk: 'al_oom', v: { x: this.service(o.service)?.name || o.service || o.client }, body: `${o.triedMB ? `tried to allocate ${o.triedMB} MB; ` : ''}${o.usedMB ?? '?'} / ${o.totalMB ?? '?'} MB in use` }));
  }
  // The one fix LocalDeck can make itself: a peak that was set too low.
  applyOomFix(id, actor = 'ui') {
    const o = this.ooms.find((x) => x.id === id); const a = o?.advice.find((x) => x.code === 'peak-too-low'); const svc = this.service(o?.service);
    if (!a || !svc?.gpu) return { ok: false, message: 'nothing to apply' };
    const r = this.updateService(svc.id, { ...svc, gpu: { ...svc.gpu, peakMB: Math.max(a.to, svc.gpu.peakMB || 0) } }, actor);
    if (r.ok) { a.applied = true; o.dismissed = true; this.saveJson('oom.json', this.ooms); }
    return { ...r, message: r.message || `${svc.id}: peak ${a.from} → ${a.to} MB` };
  }
  dismissOom(id) { const o = this.ooms.find((x) => x.id === id); if (!o) return { ok: false }; o.dismissed = true; this.saveJson('oom.json', this.ooms); return { ok: true }; }

  // ---- model library with "does it fit right now" ----
  modelsWithFit() {
    if (!this.models) return null;
    const ctx = this.gpuCtx(); const factor = this.measured.factor(this.models.items);
    const ollamaId = this.services.find((s) => s.gpu?.preempt === 'ollama-unload')?.id || null;
    const live = new Map((this.state.ollama?.models || []).map((m) => [m.name, m.vramMB]));
    const items = this.models.items.map((m) => {
      const x = m.source === 'ollama' && this.state.ollama?.ok ? { ...m, loaded: live.has(m.name), vramMB: live.get(m.name) || 0 } : m;
      const owner = m.source === 'ollama' ? ollamaId : this.services.find((s) => s.gpu && (s.name === m.root || s.id === m.root))?.id || null;
      return { ...x, fit: fitModel(x, { scheduler: this.scheduler, ctx, measured: this.measured, factor, owner }) };
    });
    // a model deleted since the scan leaves its group; one scanned by an older version has no groups yet
    const have = new Map(items.map((x) => [x.id, x])); const groups = (this.models.groups || groupModels(items, this.models.sources?.roots).map((g) => ({ ...g, uses: [] }))).map((g) => { const ids = g.ids.filter((i) => have.has(i)); return { ...g, ids, bytes: ids.reduce((a, i) => a + have.get(i).bytes, 0) }; }).filter((g) => g.ids.length);
    return { ...this.models, items, groups, fit: { factor: Math.round(factor * 100) / 100, measured: Object.keys(this.measured.data).length } };
  }

  // One question to one Ollama model. It borrows VRAM like every other client.
  async tryModel(model, prompt) {
    const m = (this.models?.items || []).find((x) => x.source === 'ollama' && x.name === model); if (!m) return { ok: false, message: 'unknown model' };
    const owner = this.services.find((s) => s.gpu?.preempt === 'ollama-unload'); const mb = this.modelsWithFit()?.items.find((x) => x.id === m.id)?.fit?.mb || Math.round(m.bytes / 1048576 * 1.15);
    const lease = await this.scheduler.requestLease({ client: 'localdeck-try', mb, owner: owner?.id, ttlSec: 240 }, this.gpuCtx()); if (lease.decision !== 'grant') return { ok: false, busy: true, message: lease.reason || 'not enough VRAM right now' };
    const base = owner?.ollamaUrl || this.config.ai?.ollama?.baseUrl || 'http://127.0.0.1:11434'; const t0 = Date.now(); let ok = false;
    try {
      const r = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false, think: false, keep_alive: '1m', options: { num_predict: 4096 } }), signal: AbortSignal.timeout(200000) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      ok = true; const text = String(j.message?.content || '').replace(/^[\s\S]*<\/think>/, '').trim(); return { ok, text, cut: !text || j.done_reason === 'length', ms: Date.now() - t0, loadMs: Math.round((j.load_duration || 0) / 1e6) };
    } catch (e) { return { ok: false, message: e.message }; } finally { this.scheduler.releaseLease(lease.lease.id); this.calls.add({ source: 'localdeck-try', provider: 'local', model, project: 'localdeck', ok, ms: Date.now() - t0 }); }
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

  // one line on what a project is: the owner's own words, or what the project says about itself
  aboutOf(p) { const own = this.config.projectAbout?.[p.path]; const cover = this.config.projectCover?.[p.path]; let a = null; if (own) a = { zh: own, en: own, own: true }; else try { a = aboutProject(p.path); } catch { /* nothing to read */ } return cover ? { ...a, cover } : a; }
  async refreshProjects() {
    const turn = this.projectTurn = (this.projectTurn || 0) + 1; // two may overlap: the older one must not put back what it saw first
    const list = discoverProjects(this.config, await this.projectInputs());
    const out = [];
    for (const p of list) out.push({ ...p, about: this.aboutOf(p), git: await gitInfo(p.path).catch(() => ({ isRepo: false })), size: this.sizes[p.path] || null });
    if (turn < (this.projectSeen || 0)) return; this.projectSeen = turn; this.projects = out;
    // commits per week only change when there is a new commit (or the week turns)
    for (const p of out) { const k = `${p.git?.lastCommitAt}|${Math.floor(Date.now() / 86400000)}`; if (this.weeks[p.path]?.k !== k) this.weeks[p.path] = { k, n: await weekly(p.path).catch(() => []) }; p.weeks = this.weeks[p.path].n; }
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
      exposure: this.state.exposure || [], drift: this.state.drift || [], freePorts: this.state.freePorts || [], registry: Boolean(this.config.rules.serversMd),
      crashes: this.services.map((s) => { const l = (this.crashes[s.id] || []).filter((c) => Date.now() - Date.parse(c.at) < 7 * 86400000); return { id: s.id, n: l.length, last: l.map((c) => c.at).sort().pop() || null }; }).filter((c) => c.n),
    };
  }

  // ---- actions (all go through here so they're audited) ----
  service(id) { return this.services.find((s) => s.id === id); }

  // One thing at a time for each service. What is under way is part of the state,
  // so every open page shows it, also one that was loaded in the middle of it.
  async act(id, action, opts = {}) {
    const s = this.service(id); if (!s) return { ok: false, message: `unknown service ${id}` };
    const on = this.acting.get(id); if (on) return { ok: false, busy: true, doing: on, message: `already busy: ${on}` };
    const say = () => { this.state = { ...this.state, acting: Object.fromEntries(this.acting) }; this.emit('state', this.state); };
    this.acting.set(id, action); say(); try { return await this.doAct(s, action, opts); } finally { this.acting.delete(id); say(); }
  }
  async doAct(s, action, { force = false, actor = 'ui' } = {}) {
    const id = s.id; let r;
    if (action === 'start' || action === 'restart') {
      const adm = this.scheduler.admission(s, this.state.gpu, this.state.statuses || {}, this.state.gpus);
      if (!adm.ok && !force) return { ok: false, blocked: true, message: adm.reason };
      if (action === 'start') { const deps = await this.startDeps(id, { actor }); if (!deps.ok) return deps; }
      if (action === 'restart') { const a = await this.scheduler.exec.stopService(s); if (!a.ok) { r = a; } else await sleep(1500); }
      if (!r) { r = await this.scheduler.exec.startService(s); if (r.ok) this.startedAt.set(id, Date.now()); }
      if (adm.warn) r.message = `${r.message} (${adm.warn})`;
      this.scheduler.preempted.delete(id); this.userStopped.delete(id);
    }
    else if (action === 'stop') {
      const need = dependents(id, this.services).filter((x) => this.state.statuses?.[x]?.up);
      if (need.length && !force) return { ok: false, blocked: true, message: `${need.map((x) => this.service(x)?.name || x).join(', ')} needs ${s.name || id}` };
      r = await this.scheduler.exec.stopService(s); if (r.ok) { this.userStopped.add(id); this.scheduler.preempted.delete(id); }
    }
    else if (action === 'deploy') r = await this.deploy(s, actor);
    else if (action === 'autostart-on') r = await setAutostart(s, true);
    else if (action === 'autostart-off') r = await setAutostart(s, false);
    else if (action === 'unload-ollama') r = await this.scheduler.exec.unloadOllama(s);
    else return { ok: false, message: `unknown action ${action}` };
    this.audit({ actor, service: id, action, force, ok: r.ok, message: r.message }); if (r.ok && actor === 'ui') this.advisor.acted(id, action);
    setTimeout(() => this.tick().catch(() => {}), 2500);
    return r;
  }

  // A program LocalDeck starts itself gets the GPU it belongs on (several GPUs only).
  gpuEnv(svc) {
    if ((this.state.gpus?.length || 0) < 2 || !svc.gpu || svc.gpu.device == null || svc.startup?.type !== 'command') return undefined;
    const devs = this.scheduler.devices(this.gpuCtx()); if (!devs.length) return undefined;
    const { gpu } = this.scheduler.place({ mb: svc.gpu.peakMB || 0, priority: svc.gpu.priority ?? 0, owner: svc.id, svc }, this.gpuCtx(), devs);
    return gpu == null ? undefined : { CUDA_DEVICE_ORDER: 'PCI_BUS_ID', CUDA_VISIBLE_DEVICES: String(gpu), HIP_VISIBLE_DEVICES: String(gpu) };
  }

  // ---- dependencies ----
  async portsUp(s) {
    if (!s.ports?.length) return Boolean(this.state.statuses?.[s.id]?.up);
    // a service bound to one LAN or tailnet address can't be reached on loopback: trust the last snapshot
    const seen = (port) => (this.state.statuses?.[s.id]?.ports || []).some((p) => p.port === port && p.up && p.addr && !/^(0\.0\.0\.0|127\.|::1?$|\*)/.test(p.addr));
    return (await Promise.all(s.ports.map(async (p) => seen(p) || portOpen(p)))).every(Boolean);
  }
  async isUpNow(s) {
    if (s.ports?.length) return await this.portsUp(s) && (!s.health || (await probe(s.health, { timeoutMs: 2500 })).ok);
    return Boolean(this.state.statuses?.[s.id]?.up);
  }
  async waitUp(s, sec = s.startTimeoutSec || 90) {
    const end = Date.now() + sec * 1000;
    for (;;) { if (await this.isUpNow(s)) return true; if (Date.now() >= end || this.stopped) return false; await sleep(this.pollMs || 1500); }
  }
  // Start what a service needs first, each one once the one before it answers.
  async startDeps(id, { actor = 'ui' } = {}) {
    for (const d of startOrder([id], this.services)) {
      if (d === id) continue;
      const s = this.service(d); if (await this.isUpNow(s)) continue;
      if (s.ports?.length && await this.portsUp(s)) { if (await this.waitUp(s)) continue; return { ok: false, message: `${s.name || d} is running but its health check fails` }; }
      // started a moment ago and still coming up: a second copy would only fight it for the port
      const wait = 20 - (Date.now() - (this.startedAt.get(d) || 0)) / 1000; if (wait > 0 && await this.waitUp(s, wait)) continue;
      const adm = this.scheduler.admission(s, this.state.gpu, this.state.statuses || {}, this.state.gpus);
      const r = adm.ok ? await this.scheduler.exec.startService(s) : { ok: false, message: adm.reason };
      this.audit({ actor, service: d, action: 'start', ok: r.ok, message: `needed by ${id}: ${r.message}` });
      if (!r.ok) return { ok: false, message: `${s.name || d}: ${r.message}` };
      this.userStopped.delete(d); this.scheduler.preempted.delete(d); this.startedAt.set(d, Date.now());
      if (!await this.waitUp(s)) return { ok: false, message: `${s.name || d} did not come up in time` };
    }
    return { ok: true };
  }

  // ---- modes ----
  modes() { return (this.config.modes || []).map((m) => { const plan = planMode(m, this.services, this.state.statuses || {}); return { ...m, plan: { ...plan, steps: [...plan.steps, ...this.stepsThere(m)] } }; }); }
  stepsThere(m) { return Object.entries(m.there || {}).map(([name, mode]) => ({ op: 'there', id: name, mode })); }
  saveMode() { this.saveJson('mode.json', this.mode); this.state.mode = this.mode; this.emit('state', this.state); }

  // Runs in the background; progress is in state.mode.steps.
  startMode(id, { actor = 'ui' } = {}) {
    const m = (this.config.modes || []).find((x) => x.id === id); if (!m) return { ok: false, message: `unknown mode ${id}` };
    if (this.mode?.running) return { ok: false, blocked: true, message: `${this.mode.name} is still being set up` };
    const carried = this.mode?.stopped || []; if (this.mode?.leaseId) this.scheduler.releaseLease(this.mode.leaseId);
    const steps = [...this.stepsThere(m), ...planMode(m, this.services, this.state.statuses || {}).steps];
    this.mode = { id, name: m.name || id, at: new Date().toISOString(), running: true, steps: steps.map((s) => ({ ...s, status: 'pending' })), stopped: carried, leaseId: null };
    this.saveMode(); this.audit({ actor, action: 'mode', service: id, ok: true, message: steps.map((s) => `${s.op} ${s.id}`).join(', ') || 'nothing to do' });
    this.modeRun = this.runMode(this.mode, actor).catch((e) => { this.logger.warn(`mode ${id}: ${e.message}`); }).finally(() => { this.mode.running = false; this.saveMode(); });
    return { ok: true, message: m.name || id, mode: this.mode };
  }
  async runMode(run, actor) {
    const exec = this.scheduler.exec; const failed = new Set(); let freed = false;
    for (const step of run.steps) {
      const s = this.service(step.id); step.status = 'running'; this.saveMode();
      if ((step.op === 'start' || step.op === 'hold') && freed) { freed = false; await sleep(this.pollMs || 1500); await this.tick().catch(() => {}); }
      let r;
      if (step.op === 'there') { r = await this.crew.there(step.id, { type: 'mode', target: step.mode }); } else if (!s) r = { ok: false, message: 'service is gone' };
      else if (step.op === 'unload') {
        if (await exec.isBusy(s)) { step.status = 'skipped'; step.message = 'busy'; continue; }
        r = s.gpu?.preempt === 'ollama-unload' ? await exec.unloadOllama(s) : s.gpu?.unload && !resolveUnload(s).error ? await exec.unload(s) : { ok: false, message: 'no way to unload this one; stop it instead' };
        freed = true;
      } else if (step.op === 'stop') {
        r = await exec.stopService(s); freed = true;
        if (r.ok) { this.userStopped.add(s.id); this.scheduler.preempted.delete(s.id); if (!run.stopped.includes(s.id)) run.stopped.push(s.id); }
      } else if (step.op === 'start') {
        const missing = (s.dependsOn || []).filter((d) => failed.has(d));
        if (missing.length) { step.status = 'skipped'; step.message = `needs ${missing.join(', ')}`; failed.add(s.id); continue; }
        const adm = this.scheduler.admission(s, this.state.gpu, this.state.statuses || {}, this.state.gpus);
        r = adm.ok ? await exec.startService(s) : { ok: false, message: adm.reason };
        if (r.ok) { this.userStopped.delete(s.id); this.scheduler.preempted.delete(s.id); run.stopped = run.stopped.filter((x) => x !== s.id); if (!await this.waitUp(s)) r = { ok: false, message: 'did not come up in time' }; }
        if (!r.ok) failed.add(s.id);
      } else r = await this.holdFor(run, s, step.min);
      step.status = r.ok ? 'done' : 'failed'; step.message = r.message || '';
      this.audit({ actor, service: step.id, action: `mode-${step.op}`, ok: r.ok, message: r.message });
      this.saveMode();
    }
  }
  // Keep a service's peak free for it, so lower-priority work can't move in.
  async holdFor(run, s, min) {
    const r = await this.scheduler.requestLease({ client: `mode:${run.name}`, mb: s.gpu?.peakMB || 0, owner: s.id, ttlSec: Math.min(min, 1440) * 60 }, this.gpuCtx());
    if (r.decision !== 'grant') return { ok: false, message: r.reason };
    run.leaseId = r.lease.id; run.holdUntil = new Date(r.lease.expiresAt).toISOString();
    return { ok: true, message: `${s.gpu?.peakMB || 0} MB, ${min} min` };
  }
  // Leases live in memory: after a restart, take the rest of a mode's hold again.
  async resumeHold() {
    const run = this.mode; if (!run?.holdUntil || this.scheduler.leases.has(run.leaseId)) return;
    const left = (Date.parse(run.holdUntil) - Date.now()) / 60000; const s = this.service(run.steps.find((x) => x.op === 'hold')?.id);
    run.leaseId = null; if (left > 1 && s) await this.holdFor(run, s, left); this.saveJson('mode.json', run);
  }
  // Ends the mode: gives the hold back and starts again what the mode stopped.
  async endMode({ restore = true, actor = 'ui' } = {}) {
    const run = this.mode; if (!run) return { ok: false, message: 'no mode is on' };
    if (run.running) return { ok: false, blocked: true, message: `${run.name} is still being set up` };
    if (run.leaseId) this.scheduler.releaseLease(run.leaseId);
    const back = restore ? startOrder(run.stopped.filter((id) => this.service(id)), this.services) : []; const bad = [];
    this.mode = null; this.saveMode(); if (restore) await Promise.all(run.steps.filter((x) => x.op === 'there' && x.status === 'done').map((x) => this.crew.endThere(x.id).catch(() => {})));
    for (const id of back) {
      const s = this.service(id); if (await this.isUpNow(s)) continue;
      const r = await this.act(id, 'start', { actor }); if (!r.ok) bad.push(`${s.name || id}: ${r.message}`);
    }
    this.audit({ actor, action: 'mode-end', service: run.id, ok: !bad.length, message: bad.join('; ') || `restored ${back.join(', ') || 'nothing'}` });
    return { ok: !bad.length, message: bad.join('; ') || run.name };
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

  // The list of ports says a service is gone that was there a moment ago. Before
  // anybody is told: knock. If it opens, the list was wrong, not the service.
  async standsAfterAll(statuses, knock = answers) {
    await Promise.all(Object.values(statuses).map(async (st) => {
      const was = this.prevStatuses?.[st.id]; if (st.up || !was?.up || this.userStopped.has(st.id) || !st.ports.length) return;
      const shut = st.ports.filter((p) => !p.up); if (!(await Promise.all(shut.map((p) => { const a = was.ports.find((w) => w.port === p.port)?.addr; return knock(p.port, { hosts: ['127.0.0.1', '::1', ...(a && !/^(0\.0\.0\.0|127\.|\*|\[?::)/.test(a) ? [a.replace(/^\[|\]$/g, '')] : [])] }); }))).every(Boolean)) return;
      Object.assign(st, { up: true, partial: false, ports: was.ports, ...(st.pids.length ? {} : { pids: was.pids, memMB: was.memMB, vramMB: was.vramMB }) });
    }));
  }

  // A service that was up and dropped without anyone stopping it counts as a
  // crash; with restart.onCrash it is started again (at most restart.maxPerHour times).
  watchdog(statuses, now) {
    if (!this.prevStatuses) return;
    for (const s of this.services) {
      const was = this.prevStatuses[s.id]?.up; const is = statuses[s.id]?.up;
      if (is || this.userStopped.has(s.id) || this.scheduler.preempted.has(s.id) || s.self) { this.fell.delete(s.id); const last = this.crashes[s.id]?.[0]; if (is && was === false && last && !last.back) { last.back = now.toISOString(); this.saveJson('crashes.json', this.crashes); } continue; }
      if (was) { this.fell.add(s.id); continue; } // look once more: one bad reading is not a crash
      if (!this.fell.delete(s.id)) continue;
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

  // ---- settings proposed from what was seen (advice.js) ----
  advise() { return this.advisor.refresh({ services: this.services, crashes: this.crashes, modes: this.config.modes || [] }); }
  takeTip(key, { other = false, name = '', actor = 'ui' } = {}) {
    const x = this.advisor.get(key); if (!x) return { ok: false, code: 'gone', message: 'no longer proposed' }; let r;
    if (x.mode) {
      const id = `mode-${Date.now().toString(36)}`; const modes = [...(this.config.modes || []), { id, name: String(name || '').trim().slice(0, 40) || x.start.map((i) => this.service(i)?.name || i).join(' + ').slice(0, 40), unload: [], ...x.mode }];
      const errors = validate({ ...this.config, modes }); if (errors.length) return { ok: false, message: errors.join('; ') }; saveConfig(this.config, { modes }); this.audit({ actor, action: 'config', what: `mode ${id}` }); r = { ok: true };
    } else {
      const put = new Map((other && x.or ? x.or : x.set).map((s) => [s.id, s])); r = this.saveServices(this.services.map((s) => (put.has(s.id) ? { ...s, ...put.get(s.id) } : s)), actor, `tip ${key}`.slice(0, 120));
    }
    if (r.ok) { this.advise(); this.state.tips = this.advisor.list; this.emit('state', this.state); } return r;
  }
  dropTip(key) { const ok = this.advisor.no(key); if (ok) { this.state.tips = this.advisor.list; this.emit('state', this.state); } return { ok }; }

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
    for (const raw of s.deploy?.steps || []) { const argv = typeof raw === 'string' ? splitCmd(raw) : raw; const [f, ...a] = argv; if (!await step(argv.join(' '), f, a)) return { ok: false, message: log.join('; ') }; }
    if (this.state.statuses?.[s.id]?.up) {
      const st = await stopService(s, this.snap); log.push(`stop: ${st.ok ? 'ok' : st.message}`);
      await sleep(1500);
      const r = await startService(s); log.push(`start: ${r.ok ? 'ok' : r.message}`);
      if (!r.ok) return { ok: false, message: log.join('; ') };
    }
    return { ok: true, message: `${before} → ${after}; ${log.join('; ')}` };
  }

  // ---- editing services from the dashboard ----
  // refs: modes and windows to save along, when a rename or removal touches them
  saveServices(next, actor, what, refs = null) {
    const errors = validate({ ...this.config, ...(refs ? { modes: refs.modes, gpu: { ...this.config.gpu, windows: refs.windows }, computer: { ...this.config.computer, automations: refs.automations } } : {}), services: next });
    if (errors.length) return { ok: false, message: errors.join('; ') };
    saveConfig(this.config, { services: next.map(stripRuntime), ...(refs ? { modes: refs.modes, gpu: { windows: refs.windows }, ...(refs.automations.length || this.config.computer?.automations?.length ? { computer: { automations: refs.automations } } : {}) } : {}) });
    if (this.config.demo) return { ok: true, message: 'demo mode: not saved' };
    this.audit({ actor, action: 'config', what });
    setTimeout(() => this.tick().catch(() => {}), 500);
    return { ok: true };
  }
  addService(svc, actor = 'ui') { if (this.service(svc.id)) return { ok: false, message: `id ${svc.id} is taken` }; return this.saveServices([...this.services, svc], actor, `add ${svc.id}`); }
  updateService(id, svc, actor = 'ui') { if (!this.service(id)) return { ok: false, message: `unknown service ${id}` }; if (svc.id !== id && this.service(svc.id)) return { ok: false, message: `id ${svc.id} is taken` };
    const old = this.service(id); const swap = (x) => (x === id ? svc.id : x); const renamed = svc.id !== id;
    // the form doesn't show these; keep them
    const next = { ...Object.fromEntries(['self', 'stopAlso', 'auth', 'startTimeoutSec'].filter((k) => k in old).map((k) => [k, old[k]])), ...svc };
    const services = this.services.map((s) => (s.id === id ? next : renamed && s.dependsOn ? { ...s, dependsOn: s.dependsOn.map(swap) } : s));
    return this.saveServices(services, actor, `edit ${id}`, renamed ? this.refsWith((l) => l.map(swap), swap) : null);
  }
  // Modes and windows that mention services, with the ids mapped.
  refsWith(list, one) {
    const modes = (this.config.modes || []).map((m) => ({ ...m, unload: list(m.unload || []), stop: list(m.stop || []), start: list(m.start || []), ...(m.holdFor ? { holdFor: one(m.holdFor) } : {}) }));
    const windows = (this.config.gpu.windows || []).map((w) => ({ ...w, for: one(w.for) })).filter((w) => w.for);
    const automations = (this.config.computer?.automations || []).map((r) => ({ ...r, when: r.when.type === 'service-down' ? { ...r.when, value: one(r.when.value) } : r.when, do: ['unload', 'stop', 'start'].includes(r.do.type) ? { ...r.do, target: one(r.do.target) } : r.do })).filter((r) => r.when.value !== null && r.do.target !== null);
    return { automations, modes: modes.map((m) => { if (!m.holdFor) delete m.holdFor; return m; }), windows };
  }
  removeService(id, actor = 'ui') { const s = this.service(id); if (!s) return { ok: false, message: `unknown service ${id}` }; if (s.self) return { ok: false, message: 'LocalDeck itself stays' }; const left = this.services.filter((x) => x.id !== id).map((x) => (x.dependsOn?.includes(id) ? { ...x, dependsOn: x.dependsOn.filter((d) => d !== id) } : x)); return this.saveServices(left, actor, `remove ${id}`, this.refsWith((l) => l.filter((x) => x !== id), (x) => (x === id ? null : x))); }

  // ---- AI per project, repofolio, peers, digest ----
  async scanAi() {
    for (const p of this.projects) { try { this.aiScan[p.path] = await scanProject(p.path); } catch { /* skip */ } }
    this.saveJson('ai-scan.json', this.aiScan);
    this.emit('projects', this.projects);
  }

  async refreshRepofolio() {
    const src = findInventory(this.config, this.projects);
    const own = this.config.repofolio?.site; const lent = own || own === false || !this.fleet ? null : await lentSite({ linked: this.fleet.linked, call: (p, q) => this.via.call(p, q, { ms: 5000 }), load: () => this.loadJson('portfolio.json', null), save: (x) => this.saveJson('portfolio.json', x) });
    const url = own || lent?.url; this.siteFrom = lent?.from || '';
    if (!src && !url) { this.repofolio = null; this.repoSite = null; this.repofolioByProject = {}; return; }
    // one failed look must not make every project seem to be gone from the portfolio
    const site = await loadSite(url).catch((e) => { this.logger.warn(`repofolio site: ${e.message}`); return this.repoSite?.from === url ? this.repoSite.site : null; });
    this.repoSite = site ? { from: url, site } : null; this.repofolio = mergeSite(src ? await loadInventory(src) : null, site);
    this.repofolioByProject = joinProjects(this.projects, this.repofolio);
  }
  // what the portfolio page shows, and one of its pictures
  works() { return worksOf(this.repoSite?.site, this.projects); }
  async workPicture(id) { const r = this.repoSite?.site?.repos.find((x) => x.id === id); return r?.image ? this.pictures.get(r.image, this.repoSite.site.url) : null; }

  async pollPeers() {
    const list = this.config.peers || [];
    const results = await Promise.all(list.map((p) => pollPeer(p)));
    this.peers = Object.fromEntries(results.map((r) => [r.name, r])); await this.peerLog.see(results, refreshOf(this.config).peersSec * 1000);
  }

  peerList() { return (this.config.peers || []).map((p) => ({ ...(this.peers[p.name] || { name: p.name, url: p.url, ok: null }), linked: Boolean(p.linkKey), ...(p.watch === undefined ? {} : { watch: p.watch }), back: Boolean(p.linkKey) && this.links.back(p, refreshOf(this.config).peersSec) })); }

  // ---- AI tools ----
  mcpCommand() { if (this.config.demo) return null; const c = command({ config: this.config.__file || '' }); return { command: c.node, args: c.args(['mcp']) }; }
  aiSessionList() { return this.demoSessions ? this.demoSessions() : this.aiSessions.list({ projects: this.projects, jobs: this.aiJobs.sessions(), workDir: this.workDir, doing: new Map([...this.outbox.doing(), ...[...this.askPids].map((pid) => [pid, null])]) }).map((s) => ({ ...s, linked: Boolean(this.outbox.linkedTo(s.key)) })); }
  aiRecent() { return this.demoRecent ? this.demoRecent() : this.aiSessions.recent({ projects: this.projects, workDir: this.workDir }); }
  aiBrief() { const l = this.aiSessionList(); return { sessions: l.slice(0, 30), jobs: this.aiJobs.list().slice(0, 12), outbox: this.outbox.list(), quota: this.aiQuota.all(), batches: this.batches.brief() }; }
  // Linked computers on the same subscription take turns, the oldest wish first.
  async askTurn({ ai, at }) {
    const windows = this.aiQuota.get(ai)?.windows || []; const l = this.fleet.linked.filter((p) => this.peers[p.name]?.ok !== false); if (!l.length || !windows.length) return { go: true };
    const said = await Promise.all(l.map((p) => this.via.call(p, '/api/agents/turn', { method: 'POST', body: { ai, at, windows, who: this.links.name() }, ms: 5000 })));
    const no = said.find((r) => r.data?.go === false); if (no?.data.until > Date.now()) this.aiQuota.block(ai, no.data.until); return no ? { go: false } : { go: true }; // one that is off or older has no say
  }
  giveTurn({ ai, at, windows, who }) {
    const c = this.aiQuota.get(ai); if (!sameAccount(windows, c?.windows)) return { go: true }; if (c.blocked > Date.now()) return { go: false, until: c.blocked }; return this.outbox.grant({ ai, at, who });
  }
  // look again at how much is left, for whoever is looking at the page
  askQuota() { if (!this.config.demo) for (const t of this.toolbox.list) if (canRead(t.id) && this.toolbox.usable(t.id)) this.aiQuota.check(t.id, { maxAge: 180000 }).catch(() => {}); }
  // where a piece of work goes: an open or closed conversation, or a new one in a project
  aiTarget({ key, project }) {
    if (key) { const s = this.aiSessions.raw(key); const l = s ? null : this.aiRecent().find((x) => x.key === key); if (!s && !l) return null; const row = s ? this.aiSessionList().find((x) => x.key === key) || {} : l; const o = s || l; return { ai: o.ai, key, title: row.title || '', cwd: o.cwd, where: o.where, host: o.host || null, file: o.file || null, project: row.project || null }; }
    const p = this.projects.find((x) => x.id === project); return p ? { key: null, title: p.name, cwd: p.path, where: this.aiSessions.appIndex().size ? 'desktop' : null, project: p.id } : null;
  }
  async openAi({ key, item }) {
    const x = item ? this.outbox.get(item) : null; if (item && !x) return { ok: false, code: 'gone' }; const id = x ? x.session || x.key : key; const s = this.aiSessions.raw(id); const l = s ? null : this.aiRecent().find((y) => y.key === id); if (!s && !l && !x) return { ok: false, code: 'gone' };
    const o = s ? { ...s, open: true } : { ...(l || {}), ai: x?.ai || 'claude', key: id, where: l?.where || x?.where, host: l?.host || null, cwd: l?.cwd || x?.cwd, open: false }; return openConversation(s?.attach && s.where === 'background' ? { ...o, key: s.attach } : o, { found: this.toolbox.find(o.ai), processes: this.snap?.processes || [] });
  }
  tellBatch(x) { const zh = x.lang === 'zh-TW'; const l = zh ? [x.plans && `${x.plans} 個計畫等你看`, x.reviews && `${x.reviews} 份修改等你收下`, x.failed && `${x.failed} 件沒成功`] : [x.plans && `${x.plans} plans to read`, x.reviews && `${x.reviews} changes to accept`, x.failed && `${x.failed} failed`]; return this.notify({ level: 'info', key: `batch-${x.id}`, state: x.stage, force: true, title: zh ? `交代的 ${x.n} 件工作${x.stage === 'over' ? '都結束了' : '做到要你決定的地方了'}` : `${x.n} pieces of work ${x.stage === 'over' ? 'are finished' : 'wait for your decision'}`, body: l.filter(Boolean).join(zh ? '、' : ', ') }); }
  async watchAi(now = new Date()) {
    if (this.config.demo || this.config.agents?.enabled === false) return; this.batches.tick().catch((e) => this.logger.warn(`batch: ${e.message}`)); if (await this.aiSessions.refresh()) { const s = JSON.stringify(this.aiSessionList().map((x) => [x.key, x.state])); if (s !== this.aiSig) { this.aiSig = s; this.emit('ai', null); } }
    this.outbox.tick().catch((e) => this.logger.warn(`outbox: ${e.message}`)); // may take a while: it asks how much is left
    for (const s of dueNow(this.config.agents?.schedules, this.ranSchedules, now)) await this.runSchedule(s, now);
  }
  async runSchedule(s, now = new Date(), { byHand = false } = {}) {
    const note = (r) => { this.ranSchedules[s.id] = { day: byHand ? this.ranSchedules[s.id]?.day : dayKey(now), at: now.toISOString(), ...r }; this.saveJson('ai-schedules.json', this.ranSchedules); this.emit('ai', null); return r; };
    if (s.kind === 'health' && s.onlyTrouble !== false && !byHand && !troubles(this).length) return note({ ok: true, quiet: true });
    const t = describeTask(this, s); if (!t.ok) return note({ ok: false, message: t.message }); const r = await this.aiJobs.start(t, { ai: s.ai, model: s.model, lang: s.lang || 'en', from: s.id }); return note({ ok: r.ok, job: r.id || null, message: r.message || '', code: r.code });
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
    this.modelScan = scanModels({ config: this.config, calls: this.calls.calls, extraDirs }).then((m) => this.traceModels(m)).then((m) => { this.models = m; this.saveJson('models.json', m); return m; }).finally(() => { this.modelScan = null; });
    return this.modelScan;
  }

  // which model is used where; a scan without it is still worth showing
  async traceModels(m) {
    try {
      const by = new Map(m.items.map((x) => [x.id, x])); const a = this.config.ai || {};
      m.groups = await traceUse(groupModels(m.items, m.sources?.roots), { projects: this.projects, calls: this.calls.calls, assistant: a.provider === 'anthropic' || a.provider === 'openai' ? null : a.ollama?.model || (this.assistant?.info?.().provider === 'ollama' ? this.assistant.info().model : ''), skip: [path.resolve(import.meta.dirname, '..')], pathOf: (g) => by.get(g.ids[0])?.path });
    } catch (e) { this.logger.warn(`model use: ${e.message}`); m.groups = groupModels(m.items, m.sources?.roots).map((g) => ({ ...g, uses: [] })); }
    return m;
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

function portOpen(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const c = net.connect({ port, host }); const end = (v) => { c.destroy(); resolve(v); };
    c.once('connect', () => end(true)); c.once('error', () => (host === '::1' ? end(false) : resolve(portOpen(port, '::1')))); c.setTimeout(1500, () => end(false));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stripRuntime = (s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith('__')));
