// Demo mode: `localdeck demo` runs the real dashboard and scheduler on a made-up
// machine (an RTX 4090 shared by a transcriber, ComfyUI and Ollama), so anyone
// can try it without a config, a GPU or a login. Nothing on the real machine is
// read or touched.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { DEFAULTS, merge, newToken } from './config.js';
import { Hub } from './hub.js';
import { DemoFleet, demoBatches, demoOutages, demoSetup, demoShare } from './demo-fleet.js';
import { KeyStore } from './ai/keys.js';
import { createServer } from './server/http.js';
import { DemoComputer } from './demo-computer.js';
import { chore } from './ai/chores.js';
import { groupModels } from './ai/model-use.js';
import { demoJobs, demoOutbox, demoQuota, demoRecentList, demoSessionList, demoToolList } from './demo-agents.js';
import { command, plan } from './agents/connect.js';

import { ABOUT, demoFolder, demoInside } from './demo-inside.js';
import { demoPicture, demoRepos, demoWorks } from './demo-folio.js';
import { Repos } from './repos.js';
const WIN = process.platform === 'win32'; const DEMO_ROOT = WIN ? 'D:\\projects' : '/home/demo/projects';
const COPY = WIN ? { from: 'C:\\Users\\demo\\Pictures', to: 'D:\\backup\\photos' } : { from: '/home/demo/Pictures', to: '/mnt/backup/photos' };
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function demoConfig(stateDir, { gpus = 1 } = {}) {
  const now = new Date();
  const hh = (d) => `${String(d.getHours()).padStart(2, '0')}:00`;
  const start = new Date(now.getTime() - 50 * 60000); const end = new Date(now.getTime() + 70 * 60000);
  return merge(DEFAULTS, {
    demo: true, stateDir, auth: { token: newToken(), readToken: newToken() },
    ui: { lang: 'auto', title: 'LocalDeck demo' },
    tickSeconds: 4,
    projectRoots: [DEMO_ROOT], projects: [{ path: path.join(DEMO_ROOT, 'dotfiles') }],
    services: [
      { id: 'transcriber', name: 'Lecture transcriber', about: '把上課錄音變成逐字稿和重點', aboutEn: 'Turns lecture recordings into transcripts and notes', ports: [8000], startup: { type: 'scheduled-task', task: 'Transcriber' }, gpu: { priority: 100, peakMB: 7800, preempt: 'none' }, restart: { onCrash: true, maxPerHour: 3 }, deploy: { steps: [['npm', 'ci']] }, log: 'demo' },
      { id: 'comfyui', name: 'ComfyUI', ports: [8188], startup: { type: 'startup-folder', file: 'ComfyUI.lnk' }, gpu: { priority: 50, peakMB: 9000, preempt: 'unload', unload: 'comfyui', idleUnloadMin: 20 }, url: 'http://127.0.0.1:8188', log: 'demo' },
      { id: 'ollama', name: 'Ollama', ports: [11434], startup: { type: 'startup-folder', file: 'Ollama.lnk' }, gpu: { priority: 10, peakMB: 9500, preempt: 'ollama-unload', ...(gpus > 1 ? { device: 1 } : {}) } },
      { id: 'webapp', name: 'Side-project web app', about: '還在做的小網站，朋友會來試用', aboutEn: 'A small website in the making; friends try it out', ports: [3000], startup: { type: 'pm2', name: 'webapp' }, restart: { onCrash: true }, deploy: {}, dependsOn: ['notes-api'], log: 'demo' },
      { id: 'notes-api', name: 'Notes API', about: '存筆記的地方，給網站和手機用', aboutEn: 'Keeps the notes for the website and the phone', ports: [8790], startup: { type: 'docker', container: 'notes-api' } },
      { id: 'backup', name: 'Nightly backup', about: '每天半夜把重要資料夾複製到另一顆硬碟', aboutEn: 'Copies the important folders to the other drive every night', optional: true, startup: { type: 'scheduled-task', task: 'Backup' } },
      { id: 'localdeck', name: 'LocalDeck', ports: [8899], self: true, startup: { type: 'scheduled-task', task: 'LocalDeck' } },
    ],
    gpu: { windows: [{ for: 'transcriber', days: [DAYS[now.getDay()]], start: hh(start), end: hh(end) > hh(start) ? hh(end) : '23:59', label: 'Lecture', leadMin: 10, enabled: true }] },
    modes: [
      { id: 'lecture', name: 'Lecture', unload: ['comfyui', 'ollama'], stop: [], start: ['transcriber'], holdFor: 'transcriber', holdMin: 180 },
      { id: 'images', name: 'Image work', unload: ['ollama'], stop: ['transcriber'], start: ['comfyui'], holdFor: 'comfyui', holdMin: 120 },
    ],
    computer: { backups: [{ id: 'photos', name: 'Photos', ...COPY, everyDays: 7 }], power: { keepAwake: 'busy', sleepAt: [{ at: '02:00', days: [], enabled: true }] }, automations: [{ id: 'emulator', name: 'Free VRAM for the emulator', when: { type: 'program-running', value: 'HD-Player' }, do: { type: 'unload', target: 'ollama' }, enabled: true }, { id: 'low-disk', name: 'Warn me about C:', when: { type: 'disk-below', value: 30, drive: 'C' }, do: { type: 'notify', text: 'C: is getting full' }, enabled: true }] },
    peers: [{ name: 'nas', mac: '02:00:00:00:00:01', url: 'https://nas.example.ts.net:8800' }, { name: 'laptop', url: 'https://laptop.example.ts.net:8800' }],
    digest: { enabled: false },
  });
}

// deterministic pseudo-random so screenshots are stable
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

export class DemoHub extends Hub {
  constructor(config, { gpus = 1 } = {}) {
    super(config, { logger: { warn: () => {}, error: console.error, log: () => {} } });
    this.repos = new Repos({ read: demoRepos }); this.fleet = new DemoFleet(this); this.demoOutages = demoOutages; this.demoSetup = demoSetup; this.demoShare = demoShare; this.batches = demoBatches(this);
    // never read the real machine's keys
    this.keys = new KeyStore({ stateDir: config.stateDir, env: {} });
    this.nGpus = gpus; this.pollMs = 400; this.computer = new DemoComputer(this); this.aiJobs = demoJobs({ stateDir: config.stateDir, hub: this, onChange: () => this.emit('ai', null) });
    this.demoLang = 'en'; this.aiQuota = demoQuota(this); this.outbox = demoOutbox({ stateDir: config.stateDir, hub: this, onChange: () => this.emit('ai', null) });
    this.sim = { up: { transcriber: true, comfyui: true, ollama: true, webapp: true, 'notes-api': true, backup: false, localdeck: true }, comfyBusyUntil: 0, ollamaModel: 'qwen3:8b' };
    // the scheduler acts on the simulation only, never on this machine's real programs
    const sim = this.sim;
    this.scheduler.exec = {
      unloadOllama: async () => { sim.ollamaModel = null; return { ok: true, message: 'unloaded (demo)' }; },
      stopService: async (svc) => { sim.up[svc.id] = false; return { ok: true, message: 'stopped (demo)' }; },
      startService: async (svc) => { sim.up[svc.id] = true; return { ok: true, message: 'started (demo)' }; },
      unload: async () => ({ ok: true, message: 'POST /free: 200 (demo)' }),
      isBusy: async (svc) => (svc.id === 'comfyui' ? sim.comfyBusy : null),
    };
    this.seed();
  }

  seed() {
    const gpus = this.nGpus;
    const r = rng(42); const now = Date.now();
    this.measured.data = { 'qwen3:8b': { mb: 5200, at: new Date(now - 3600000).toISOString() } };
    // a month of VRAM history: lectures on weekday mornings, pictures in the evening
    this.usage.bulk(() => { for (let t = now - 30 * 86400000; t < now - 3600000; t += 60000) {
      const d = new Date(t); const h = d.getHours(); const wd = d.getDay(); const wave = Math.sin(t / 4e6);
      if (h >= 2 && h < 7) continue; // the machine sleeps
      const own = { _other: 700 + Math.round(120 * r()) };
      if (wd > 0 && wd < 6 && h >= 9 && h < 12) own.transcriber = 6100 + Math.round(300 * wave); else own.transcriber = 1900;
      if (h >= 19) own.comfyui = (wave > 0.2 ? 11800 : 6400) + Math.round(r() * 200); else if (h >= 14) own.comfyui = 2300;
      if (gpus < 2 && (h === 13 || (h >= 21 && wave < 0))) own.ollama = 5200;
      const used = Object.values(own).reduce((a, b) => a + b, 420);
      this.usage.add({ t, index: 0, used, total: 24564, util: own.comfyui > 6000 ? 85 : own.transcriber > 5000 ? 38 : 4, owners: own });
      if (gpus > 1) { const o = h >= 10 ? 5200 : 0; this.usage.add({ t, index: 1, used: 300 + o, total: 12288, util: o ? 30 : 0, owners: o ? { ollama: o } : {} }); }
    } });
    // the same month for the machine itself
    this.computer.vitals.bulk(() => { for (let t = now - 30 * 86400000; t < now - 60000; t += 60000) {
      const d = new Date(t); const h = d.getHours(); const wd = d.getDay(); if (h >= 2 && h < 7) continue; const wave = Math.sin(t / 4e6); const lecture = wd > 0 && wd < 6 && h >= 9 && h < 12; const art = h >= 19;
      const cpu = Math.max(3, Math.min(97, Math.round((lecture ? 46 : art ? 31 + 14 * wave : h >= 14 ? 22 : 9) + 9 * r()))); const hot = Math.round(art ? (wave > 0.2 ? 72 : 63) + 3 * r() : lecture ? 58 + 2 * r() : 41 + 3 * r()); const get = art && wave > 0.55 ? 21e6 * (0.7 + r() * 0.5) : (lecture ? 9e5 : 2.4e5) * (0.4 + r()); const put = h === 13 ? 5.5e6 * (0.6 + r() * 0.5) : 9e4 * (0.4 + r());
      this.computer.vitals.add({ t, cpu, by: [{ name: lecture ? 'Lecture transcriber' : art ? 'ComfyUI' : 'Google Chrome', pct: Math.round(cpu * 0.6) }], net: { down: get * 60, up: put * 60, downPs: get * 1.4, upPs: put * 1.3 }, gpus: [{ index: 0, tempC: hot }, ...(gpus > 1 ? [{ index: 1, tempC: h >= 10 ? 52 : 36 }] : [])], cpuC: Math.round(37 + cpu * 0.45 + 2 * r()) });
    } });
    this.ooms = [{ id: 'demo-comfyui', at: new Date(now - 26 * 3600000).toISOString(), service: 'comfyui', gpu: 0, line: 'torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 4.50 GiB. GPU 0 has a total capacity of 23.99 GiB', triedMB: 4608, usedMB: 20260, totalMB: 24564, holders: { transcriber: 6120, comfyui: 11800, _other: 1920 }, count: 3, advice: [{ code: 'peak-too-low', from: 9000, to: 18100, apply: true }, { code: 'held-above', id: 'transcriber', mb: 6120 }, { code: 'other-programs', mb: 1920 }] }];
    // one hour of VRAM history
    for (let i = 450; i > 0; i--) {
      const t = now - i * 8000; const ph = i / 450;
      const tr = ph < 0.8 ? 6100 + Math.round(400 * Math.sin(i / 9)) : 300;
      const cf = 2400 + (i % 120 < 30 ? 4200 : 0) + Math.round(r() * 200);
      const ol = ph > 0.45 && ph < 0.7 ? 5200 : 0;
      const other = 700 + Math.round(r() * 120);
      const near = gpus > 1 ? 0 : ol;
      (this.histories[0] ||= []).push({ t, used: tr + cf + near + other + 400, total: 24564, util: 40, owners: { transcriber: tr, comfyui: cf, ...(near ? { ollama: near } : {}), _other: other } });
      if (gpus > 1) (this.histories[1] ||= []).push({ t, used: 300 + ol, total: 12288, util: ol ? 35 : 0, owners: ol ? { ollama: ol } : {} });
    }
    // a week of uptime, with one bad hour for the web app
    const h0 = Math.floor(now / 3600000);
    for (const s of this.services) {
      const u = (this.uptime[s.id] = {});
      for (let k = h0 - 167; k <= h0; k++) u[k] = s.id === 'webapp' && (k === h0 - 30 || k === h0 - 31) ? [300, 450] : s.id === 'backup' ? [k % 24 === 3 ? 400 : 0, 450] : [450, 450];
    }
    this.crashes = { webapp: [{ at: new Date(now - 30 * 3600000).toISOString(), restarted: true, message: 'pm2 start: ok' }], comfyui: [2.2, 5.1, 9.4].map((d) => ({ at: new Date(now - d * 86400000).toISOString(), restarted: false })) };
    // what LocalDeck would propose after watching this computer for a while
    Object.assign(this.advisor.d, { talks: { 'transcriber>ollama': { n: 31, h: 0, at: now } }, health: Object.fromEntries([['comfyui', 8188], ['ollama', 11434], ['notes-api', 8790]].map(([id, port]) => [id, { port, url: `http://127.0.0.1:${port}${id === 'notes-api' ? '/health' : '/'}`, at: now }])) });
    // a few days of AI calls through LocalDeck
    const calls = [['ollama-proxy', 'local', 'qwen3:8b', 'lecture-transcriber'], ['api', 'anthropic', 'claude-sonnet-5-5', 'side-webapp'], ['api', 'openai', 'gpt-5-mini', 'side-webapp'], ['localdeck-assistant', 'anthropic', 'claude-opus-5-5', 'localdeck'], ['ollama-proxy', 'local', 'nomic-embed-text', 'notes-api']];
    const log = [];
    for (let i = 0; i < 120; i++) {
      const [source, provider, model, project] = calls[Math.floor(r() * calls.length)];
      log.push({ at: new Date(now - Math.round(r() * 5 * 86400000)).toISOString(), source, provider, model, project, ok: r() > 0.04, ms: Math.round(300 + r() * 4000) });
    }
    log.sort((a, b) => a.at.localeCompare(b.at)).forEach((c) => this.calls.add(c));
    this.calls.dirty = false;
    this.peers = {
      nas: { name: 'nas', url: 'https://nas.example.ts.net:8800', ok: true, at: new Date().toISOString(), host: 'nas', platform: 'linux', gpu: null, cpuPct: 6, memPct: 44, services: { up: 5, total: 5, down: [] }, alerts: 0, linked: true, back: true },
      laptop: { name: 'laptop', url: 'https://laptop.example.ts.net:8800', ok: false, code: 'silent', error: 'no answer', at: new Date().toISOString() },
    };
    this.suggestedWindows = [{ for: 'transcriber', days: ['tue'], start: '14:00', end: '16:30', label: 'net-2026', seen: 17, leadMin: 10 }];
  }

  // nothing below reads the real machine
  async refreshProjects() {
    const P = (name, group, total, cats, git, ai) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, group, path: path.join(DEMO_ROOT, name), notes: '', git, size: { total, totals: cats, at: new Date().toISOString() }, __ai: ai });
    const G = (subject, days, extra = {}) => ({ isRepo: true, branch: 'main', changed: 0, untracked: 0, ahead: 0, behind: 0, lastCommitAt: new Date(Date.now() - days * 86400000).toISOString(), lastCommitSubject: subject, remote: `https://github.com/example/${extra.repo || 'repo'}`, ...extra });
    const GB = 1e9;
    this.projects = [
      P('lecture-transcriber', null, 14.2 * GB, { models: 9.8 * GB, venv: 3.9 * GB, data: 0.4 * GB, git: 0.05 * GB, other: 0.05 * GB }, G('Speaker labels in the export', 1, { repo: 'lecture-transcriber', changed: 2 }), [{ id: 'local', kinds: ['sdk'], models: [] }, { id: 'anthropic', kinds: ['sdk', 'env', 'model'], models: ['claude-haiku-5-5'] }]),
      P('ComfyUI', 'ai-tools', 38.5 * GB, { models: 31 * GB, venv: 6.1 * GB, cache: 0.9 * GB, other: 0.5 * GB }, G('Merge upstream', 12, { remote: 'https://github.com/comfy-org/ComfyUI', behind: 14 }), [{ id: 'local', kinds: ['sdk'], models: [] }]),
      P('side-webapp', null, 1.3 * GB, { node_modules: 0.9 * GB, build: 0.2 * GB, git: 0.1 * GB, other: 0.1 * GB }, G('Pricing page', 0, { repo: 'side-webapp', ahead: 1 }), [{ id: 'openai', kinds: ['sdk', 'env', 'model'], models: ['gpt-5-mini'] }, { id: 'anthropic', kinds: ['import', 'env'], models: ['claude-sonnet-4-5'] }]),
      P('notes-api', null, 0.4 * GB, { venv: 0.3 * GB, git: 0.02 * GB, other: 0.08 * GB }, G('Tags endpoint', 4, { repo: 'notes-api' }), [{ id: 'ollama', kinds: ['sdk', 'endpoint'], models: [] }]),
      P('old-experiment', 'archive', 6.8 * GB, { venv: 4.2 * GB, data: 2.4 * GB, other: 0.2 * GB }, G('wip', 140, { repo: 'old-experiment' }), [{ id: 'google', kinds: ['sdk', 'model'], models: ['gemini-2.5-flash'] }]),
      P('dotfiles', null, 0.01 * GB, { git: 0.005 * GB, other: 0.005 * GB }, G('zsh prompt', 30, { remote: '' }), []),
    ];
    const META = { 'lecture-transcriber': ['folder', ['python', 'docker']], ComfyUI: ['service', ['python']], 'side-webapp': ['folder', ['node'], true], 'notes-api': ['editor:VS Code', ['go', 'docker']], 'old-experiment': ['folder', ['python', 'notebook']], dotfiles: ['manual', ['nix']] };
    for (const p of this.projects) { const [source, stack, monorepo] = META[p.name] || ['folder', []]; Object.assign(p, { source, stack, monorepo: Boolean(monorepo), about: this.aboutOf(p) }); }
    const home = process.platform === 'win32' ? 'C:\\Users\\demo' : '/home/demo';
    this.recents = [{ path: path.join(DEMO_ROOT, 'notes-api'), tool: 'VS Code' }, { path: path.join(DEMO_ROOT, 'side-webapp'), tool: 'Cursor' }, { path: path.join(DEMO_ROOT, 'lecture-transcriber'), tool: 'Claude Code' }];
    this.suggested = [{ path: path.join(home, 'source', 'repos'), count: 4, why: 'common' }, { path: path.join(home, 'Documents', 'GitHub'), count: 2, why: 'recent' }];
    this.autoRoots = [];
    for (const p of this.projects) { this.aiScan[p.path] = { at: new Date().toISOString(), files: 40, providers: (p.__ai || []).map((x) => ({ ...x, env: { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', google: 'GEMINI_API_KEY' }[x.id] || null, where: { 'lecture-transcriber': [{ file: 'server/summary.py', models: x.models }], 'side-webapp': [{ file: 'lib/copy.ts', models: x.models }], 'old-experiment': [{ file: 'main.py', models: x.models }] }[p.name] || [] })), guides: p.name === 'side-webapp' ? [{ file: 'CLAUDE.md', bytes: 2400, at: new Date(Date.now() - 5 * 86400000).toISOString() }] : [], mcp: [], envFile: p.name !== 'side-webapp' }; delete p.__ai; }
    const W = { 'lecture-transcriber': [2, 5, 3, 0, 4, 7, 6, 9, 3, 5, 8, 11], ComfyUI: [0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 1, 0], 'side-webapp': [0, 0, 0, 3, 8, 12, 9, 4, 6, 10, 7, 13], 'notes-api': [1, 0, 2, 0, 0, 1, 4, 2, 0, 0, 3, 2], dotfiles: [0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0] };
    for (const p of this.projects) p.weeks = W[p.name] || new Array(12).fill(0);
    if (!Object.keys(this.todos.data).length) { this.todos.change(this.projects[0].path, { op: 'add', text: 'Export speaker labels to SRT' }); this.todos.change(this.projects[0].path, { op: 'add', text: 'Try the smaller model on battery' }); this.todos.change(this.projects[2].path, { op: 'add', text: 'Yearly plan toggle on the pricing page' }); }
    this.repofolio = { source: 'projects/out/inventory.json', generatedAt: new Date().toISOString(), site: 'https://example.com/portfolio/', siteAt: new Date(Date.now() - 3 * 3600000).toISOString(), repos: [] };
    this.repofolioByProject = {
      'side-webapp': { fullName: 'example/side-webapp', category: 'web', summary: 'Landing page and billing for a side project', status: 'active', stars: 128, release: 'v1.4.0', deployments: [{ name: 'production', url: 'https://example.com', ok: true, status: 200 }], health: [], on: true, page: 'https://example.com/portfolio/#/p/side-webapp' },
      'lecture-transcriber': { fullName: 'example/lecture-transcriber', category: 'ai', summary: 'Live transcripts and notes for lectures, all on this machine', status: 'active', stars: 41, release: 'v0.9.2', deployments: [], health: [{ level: 'warn', message: 'No LICENSE' }], on: true, page: 'https://example.com/portfolio/#/p/lecture-transcriber', about: 'Turns a lecture into a live transcript, section notes and a page you can copy by hand. Audio and text never leave the computer.' },
      'old-experiment': { fullName: 'example/old-experiment', category: 'ai', summary: 'Trying retrieval on old notes', status: 'paused', stars: 3, deployments: [{ name: 'demo', url: 'https://old.example.com', ok: false, status: 404 }], health: [], on: true, page: 'https://example.com/portfolio/#/p/old-experiment' },
    };
    this.emit('projects', this.projects);
  }
  async scanSizes() {}
  demoWays(p) { const W = { 'side-webapp': [['js::dev', 'npm run dev', 'vite'], ['static:dist', 'dist/index.html', 'static', true]], 'notes-api': [['py:server.main', 'uvicorn server.main', 'uvicorn']], dotfiles: [] }[p.name] || []; return W.map(([id, label, tool, built]) => ({ id, label, sub: '', tool, kind: id.split(':')[0], built })); }
  demoPreview(p, way) { const w = this.demoWays(p).find((x) => x.id === way) || this.demoWays(p)[0]; if (!w) return { ok: false, message: 'nothing to open here' }; const x = { way: w, state: 'starting', at: new Date().toISOString(), log: [`> ${w.label}`, 'VITE ready in 412 ms', '  Local: http://localhost:5173/'], port: null, path: '/' }; this.previews.map.set(p.id, x); setTimeout(() => { if (x.state === 'starting') { x.state = 'up'; x.port = 5173; } }, 1800); return { ok: true, message: 'starting' }; }
  demoTools2() { return demoToolList({ claude: { mcp: true, hooks: null } }); }
  demoSessions() { return demoSessionList(this); }
  demoRecent() { return demoRecentList(this); }
  aiTarget({ key, project }) { const s = [...this.demoSessions(), ...this.demoRecent()].find((x) => x.key === key); if (s) return { ...s, cwd: '/demo' }; const p = this.projects.find((x) => x.id === project); return p ? { key: null, title: p.name, cwd: p.path, where: 'desktop', project: p.id } : null; }
  demoLink(id) { return plan(id, { home: process.platform === 'win32' ? 'C:\\Users\\demo' : '/home/demo', cmd: command({ bin: '/path/to/localdeck/bin/localdeck.js' }) }); }
  demoTools() { return [{ id: 'claude-code', name: 'Claude Code', mcp: ['localdeck', 'github'] }, { id: 'cursor', name: 'Cursor', mcp: ['github'] }]; }
  async tryModel(model) { await new Promise((r) => setTimeout(r, 1500)); return { ok: true, text: model.includes('gemma') ? 'A lease is a promise to give something back. A program says how much memory it wants and for how long; when it is done, or time runs out, the memory is free again.' : 'Think of a library card: you borrow the graphics card\'s memory, use it, and return it so the next program can load. If someone more important asks first, you wait.', ms: model.includes('gemma') ? 5200 : 2100, loadMs: 900 }; }
  demoDetail(p) {
    const now = Date.now(); const at = (d) => new Date(now - d * 86400000).toISOString(); const g = p.git || {};
    const L = { 'side-webapp': ['Pricing page', 'Fix the footer on phones', 'Stripe webhook retries', 'Dark mode colours'], 'lecture-transcriber': ['Speaker labels in the export', 'Faster start with a warm model', 'Notes keep their timestamps', 'Handle silence at the start'] }[p.name] || [g.lastCommitSubject || 'First version'];
    return { isRepo: Boolean(g.isRepo), files: g.changed ? [{ path: 'server/export.py', kind: 'changed' }, { path: 'web/labels.css', kind: 'new' }].slice(0, g.changed) : [], more: 0, commits: L.map((s, i) => ({ hash: `a1b2c${i}d`, at: at((g.lastCommitAt ? (now - Date.parse(g.lastCommitAt)) / 86400000 : 0) + i * 1.7), subject: s, waiting: i < (g.ahead || 0) })), github: g.remote ? { issues: p.name.length % 5, prs: p.name.length % 2, checks: p.name === 'notes-api' ? 'failure' : 'success' } : null };
  }
  demoInside(p) { return demoInside(p); }
  demoFolder(p, at) { return demoFolder(p, at); }
  aboutOf(p) { const own = this.config.projectAbout?.[p.path]; const x = ABOUT[p.name]; const cover = this.config.projectCover?.[p.path]; const a = own ? { zh: own, en: own, own: true } : x ? { zh: x[0], en: x[1] } : null; return cover ? { ...a, cover } : a; }
  demoDid(p, what) { if (what === 'push') p.git.ahead = 0; else p.git.behind = 0; this.emit('projects', this.projects); }
  async inferSchedule() {}
  async scanAi() {}
  async refreshRepofolio() {}
  works() { return demoWorks(); }
  async workPicture(id) { return demoPicture(id); }
  async pollPeers() {}

  async tick() {
    const n = ++this.state.tick; const now = new Date(); const s = this.sim;
    const r = rng(n * 7919);
    const comfyBusy = Date.now() < s.comfyBusyUntil || n % 40 < 8;
    s.comfyBusy = comfyBusy;
    const vram = {
      transcriber: s.up.transcriber ? 6000 + Math.round(350 * Math.sin(n / 6)) : 0,
      comfyui: s.up.comfyui ? (comfyBusy ? 6400 : 2300) + Math.round(r() * 150) : 0,
      ollama: s.up.ollama && s.ollamaModel ? 5200 : 0,
    };
    const statuses = {};
    for (const svc of this.services) {
      const up = Boolean(s.up[svc.id]);
      statuses[svc.id] = { id: svc.id, up, partial: false, ports: (svc.ports || []).map((port) => ({ port, up, pid: up ? 1000 + port : null })), pids: up ? [1000 + (svc.ports?.[0] || 1)] : [],
        vramMB: vram[svc.id] || 0, ...(this.nGpus > 1 ? { vramByGpu: vram[svc.id] ? { [svc.id === 'ollama' ? 1 : 0]: vram[svc.id] } : {} } : {}), sharedMB: svc.id === 'comfyui' && up ? 900 : 0, memMB: up ? { transcriber: 3100, comfyui: 5200, ollama: 600, webapp: 240, 'notes-api': 180, localdeck: 70 }[svc.id] || 50 : 0,
        health: svc.ports?.length && up ? { ok: true, status: 200, ms: 12 + Math.round(r() * 30) } : null,
        autostart: { type: svc.startup.type, enabled: svc.id !== 'backup', exists: true, toggle: ['scheduled-task', 'startup-folder', 'docker'].includes(svc.startup.type), detail: svc.startup.type === 'pm2' ? 'pm2 resurrect' : undefined } };
    }
    const other = 720 + Math.round(r() * 80);
    const second = this.nGpus > 1; const used = vram.transcriber + vram.comfyui + (second ? 0 : vram.ollama) + other + 420;
    const gpu = { index: 0, name: 'NVIDIA GeForce RTX 4090', totalMB: 24564, usedMB: used, utilPct: comfyBusy ? 92 : 38, tempC: comfyBusy ? 71 : 55, powerW: comfyBusy ? 380 : 140, powerLimitW: 450 };
    const gpus = second ? [gpu, { index: 1, name: 'NVIDIA GeForce RTX 3060', totalMB: 12288, usedMB: vram.ollama + 310, utilPct: vram.ollama ? 31 : 0, tempC: 44, powerW: vram.ollama ? 96 : 14, powerLimitW: 170 }] : [gpu];
    const { activeWindows } = await import('./gpu/schedule.js');
    const windows = activeWindows(this.config.gpu.windows, now);
    const sched = await this.scheduler.tick({ gpu, gpus, services: this.services, statuses, activeWindows: windows, probes: {} });
    const unclaimedByGpu = second ? { 0: other } : undefined;
    const mem = { totalMB: 65536, freeMB: 24600 - Math.round(r() * 800) };
    this.computer.setMem(mem); this.computer.observe({ statuses, disks: this.state.disks || [], gpu, now }); const got = { rx: (this.gone ||= { rx: 0, tx: 0 }).rx + 4e6 * r() + 2e6, tx: this.gone.tx + 1e6 * r() }; this.gone = got; await this.computer.record({ now, cpuPct: 18 + Math.round(r() * 20), snap: { ok: true, net: [{ id: 'eth', ...got }], cpuC: 48 + Math.round(r() * 5) }, gpus });
    this.recordUsage({ gpus, primary: gpu, statuses, unclaimedVramMB: other, unclaimedByGpu, now });
    this.trackUptime(statuses, now); if (n === 1) this.advise();
    this.state = {
      ...this.state, tips: this.advisor.list, users: demoUsers(now.getTime(), s.up), at: now.toISOString(), host: 'demo-box', platform: 'win32', snapshotOk: true, gpu, gpus, mode: this.mode, oom24h: this.ooms.filter((o) => now - Date.parse(o.at) < 86400000).length, unclaimedByGpu, cpuPct: 18 + Math.round(r() * 20),
      mem, ...this.computer.brief(), computer: { on: true, jobs: this.computer.jobList().slice(0, 4), pending: this.computer.powerInfo().pending }, disks: [{ name: 'C', usedGB: 812, freeGB: 118 }, { name: 'D', usedGB: 1410, freeGB: 452 }],
      statuses, otherGpuProcesses: [{ pid: 4120, name: 'dwm.exe', dedicatedMB: 410 }, { pid: 9900, name: 'chrome.exe', dedicatedMB: other - 410 }], unclaimedVramMB: other,
      ollama: { ok: true, models: s.up.ollama && s.ollamaModel ? [{ name: s.ollamaModel, vramMB: 5200, sizeMB: 5200 }] : [] }, scheduler: sched, activeWindows: windows,
      tailscale: { ok: true, serve: [{ port: 8899 }, { port: 8188 }], self: { dnsName: 'demo-box.example.ts.net' } },
      exposure: [], drift: [], freePorts: [8801, 8802, 8803],
      alerts: comfyBusy ? [{ key: 'vram-high', level: 'warn', title: 'VRAM above 90%', body: 'ComfyUI is rendering', since: new Date(Date.now() - 60000).toISOString() }] : [],
      uptime: Object.fromEntries(this.services.map((sv) => [sv.id, { h24: this.uptimePct(sv.id, 24), d7: this.uptimePct(sv.id, 168), crashes24h: 0 }])),
      peers: Object.values(this.peers), previews: this.previews.list(), ai: this.aiBrief(),
    };
    this.prevStatuses = statuses;
    this.emit('state', this.state);
  }

  // start, stop and dependencies run the real code on the simulated machine
  async isUpNow(s) { return Boolean(this.sim.up[s.id]); }
  async portsUp(s) { return Boolean(this.sim.up[s.id]); }
  async act(id, action, opts) {
    const s = this.service(id); if (!s) return { ok: false, message: `unknown service ${id}` };
    if (['start', 'stop', 'restart', 'unload-ollama'].includes(action)) {
      if (action === 'start' && id === 'ollama') this.sim.ollamaModel ||= 'qwen3:8b';
      const r = await super.act(id, action, opts);
      setTimeout(() => this.tick().catch(() => {}), 300);
      return r;
    }
    if (action === 'deploy') { await new Promise((r) => setTimeout(r, 1200)); this.audit({ actor: 'ui', service: id, action, ok: true, message: 'a1b2c3d → e4f5a6b (demo)' }); return { ok: true, message: 'a1b2c3d → e4f5a6b; git pull: ok; npm ci: ok; restart: ok (demo)' }; }
    this.audit({ actor: 'ui', service: id, action, ok: true, message: 'demo' });
    return { ok: true, message: `${action} (demo: nothing real was touched)` };
  }

  pulse() {
    const w = (a, b, k) => Math.round(a + b * Math.sin(Date.now() / k) + Math.random() * 4); const g = this.state.gpus || [];
    return { cpuPct: w(27, 9, 5200), usedMB: 41000 + w(0, 500, 9000), gpus: g.map((x) => ({ index: x.index, utilPct: Math.max(0, Math.min(100, w(x.utilPct, 5, 3100))) })), gpuPct: g[0] ? Math.max(0, Math.min(100, w(g[0].utilPct, 5, 3100))) : null };
  }

  async refreshModels() {
    const GB = 1e9; const now = Date.now(); const ago = (d) => new Date(now - d * 86400000).toISOString();
    const call = (m) => this.calls.calls.find((c) => c.model === m)?.at || null;
    const items = [
      { id: 'ollama:qwen3:8b', source: 'ollama', name: 'qwen3:8b', bytes: 5.2 * GB, modifiedAt: ago(20), family: 'qwen3', params: '8.2B', quant: 'Q4_K_M', loaded: Boolean(this.sim.ollamaModel), vramMB: this.sim.ollamaModel ? 5200 : 0 },
      { id: 'ollama:llama3.3:70b', source: 'ollama', name: 'llama3.3:70b', bytes: 42.5 * GB, modifiedAt: ago(96), family: 'llama', params: '70.6B', quant: 'Q4_K_M', loaded: false, vramMB: 0 },
      { id: 'ollama:nomic-embed-text', source: 'ollama', name: 'nomic-embed-text', bytes: 0.27 * GB, modifiedAt: ago(40), family: 'nomic-bert', params: '137M', quant: 'F16', loaded: false, vramMB: 0 },
      { id: 'ollama:gemma3:12b', source: 'ollama', name: 'gemma3:12b', bytes: 8.1 * GB, modifiedAt: ago(150), family: 'gemma3', params: '12.2B', quant: 'Q4_K_M', loaded: false, vramMB: 0 },
      { id: 'hf:models--openai--whisper-large-v3', source: 'hf', name: 'openai/whisper-large-v3', bytes: 2.9 * GB, modifiedAt: ago(60) },
      { id: 'hf:models--BAAI--bge-m3', source: 'hf', name: 'BAAI/bge-m3', bytes: 2.2 * GB, modifiedAt: ago(210) },
      { id: 'file:flux1-dev-fp8.safetensors', source: 'file', name: 'flux1-dev-fp8.safetensors', folder: 'checkpoints', root: 'ComfyUI', bytes: 16.1 * GB, modifiedAt: ago(33) },
      { id: 'file:sdxl_base_1.0.safetensors', source: 'file', name: 'sd_xl_base_1.0.safetensors', folder: 'checkpoints', root: 'ComfyUI', bytes: 6.5 * GB, modifiedAt: ago(300) },
      { id: 'file:ae.safetensors', source: 'file', name: 'ae.safetensors', folder: 'vae', root: 'ComfyUI', bytes: 0.31 * GB, modifiedAt: ago(33) },
      { id: 'file:t5xxl_fp8_e4m3fn.safetensors', source: 'file', name: 't5xxl_fp8_e4m3fn.safetensors', folder: 'clip', root: 'ComfyUI', bytes: 4.6 * GB, modifiedAt: ago(33) },
      { id: 'file:pixel-art-xl.safetensors', source: 'file', name: 'pixel-art-xl.safetensors', folder: 'loras', root: 'ComfyUI', bytes: 0.16 * GB, modifiedAt: ago(180) },
      { id: 'file:Qwen3-14B-Q4_K_M.gguf', source: 'file', name: 'Qwen3-14B-Q4_K_M.gguf', folder: 'lmstudio-community', root: 'LM Studio', bytes: 8.4 * GB, modifiedAt: ago(75) },
    ].map((m) => ({ ...m, bytes: Math.round(m.bytes), lastCalledAt: call(m.name) })).filter((m) => !(this.deletedModels || new Set()).has(m.id)).sort((a, b) => b.bytes - a.bytes);
    const bySource = {}; for (const m of items) { const b = bySource[m.source] ||= { count: 0, bytes: 0 }; b.count++; b.bytes += m.bytes; }
    this.models = { at: new Date().toISOString(), items, bySource, totalBytes: items.reduce((a, m) => a + m.bytes, 0), sources: { ollama: { ok: true, url: 'http://127.0.0.1:11434' }, hf: { dir: '~/.cache/huggingface/hub' }, roots: [{ dir: 'D:\\projects\\ComfyUI\\models', label: 'ComfyUI' }, { dir: '~/.lmstudio/models', label: 'LM Studio' }] } };
    const U = { 'qwen3:8b': [['notes-api', 'calls', []], ['lecture-transcriber', 'code', ['server/summary.py', 'config.yaml']]], 'nomic-embed-text': [['notes-api', 'code', ['search/embed.go']]], 'openai/whisper-large-v3': [['lecture-transcriber', 'code', ['server/transcribe.py']]], 'BAAI/bge-m3': [['old-experiment', 'scripts', ['scripts/try-rag.py']]], 'gemma3:12b': [], 'llama3.3:70b': [] };
    this.models.groups = groupModels(items, this.models.sources.roots).map((g) => ({ ...g, uses: (U[g.name] || (g.root === 'ComfyUI' ? [['ComfyUI', 'folder', []]] : [])).map(([project, how, files]) => ({ project, how, files, more: 0, at: how === 'calls' ? call(g.name) : undefined })) }));
    return this.models;
  }

  async deleteModel(id) {
    const m = this.models?.items.find((x) => x.id === id); if (!m) return { ok: false, message: 'not in the last scan; rescan first' };
    if (m.loaded) return { ok: false, message: `${m.name} is loaded; unload it first` };
    (this.deletedModels ||= new Set()).add(id); await this.refreshModels();
    this.audit({ actor: 'ui', action: 'model-delete', model: m.name, ok: true, message: 'demo' });
    return { ok: true, message: `deleted ${m.name} (demo: nothing real was touched)`, freed: m.bytes };
  }

  demoDiscover() {
    return [
      { source: 'port', reason: 'listening on 7860 from stable-diffusion-webui', service: { id: 'sd-webui', name: 'stable-diffusion-webui', ports: [7860], project: path.join(DEMO_ROOT, 'stable-diffusion-webui'), startup: { type: 'startup-folder', file: 'webui.lnk' }, gpu: { priority: 30, peakMB: 6500, preempt: 'unload', unload: 'sd-webui' }, health: { url: 'http://127.0.0.1:7860/' } } },
      { source: '.project.yml', reason: 'declared in .project.yml', service: { id: 'dotfiles-sync', name: 'dotfiles sync', ports: [], startup: { type: 'command', argv: ['node', 'sync.js'] } } },
      { source: 'docker', reason: 'container postgres (postgres:17)', service: { id: 'postgres', name: 'postgres', ports: [5432], startup: { type: 'docker', container: 'postgres' } } },
    ];
  }

  demoExplain(id, lang = 'en') {
    const zh = String(lang).toLowerCase().startsWith('zh');
    if (id === 'webapp') return zh ? '出錯的是這行：「Error: connect ECONNREFUSED 127.0.0.1:5432」。網頁程式啟動時資料庫（Postgres，5432 埠）還沒好，所以第一次連線被拒；之後重試成功，現在是正常的。\n\n可以試：\n1. 讓網頁程式等資料庫健康檢查通過才啟動。\n2. 把資料庫也加進 LocalDeck 並設開機自動啟動。\n3. 連線重試次數保留，現在的 5 次就夠。' : 'The key line is "Error: connect ECONNREFUSED 127.0.0.1:5432": the web app started before its Postgres database was ready, so the first connection was refused; the retry worked and it has been healthy since.\n\nTo try:\n1. Start the app only after the database health check passes.\n2. Add the database to LocalDeck with autostart on.\n3. Keep the retry loop; 5 attempts is enough.';
    return zh ? '看起來正常：模型載入成功，每段音訊都在 3 秒內轉完。唯一的警告是 ComfyUI 算圖時顯存接近滿載；排程器會在上課時段先卸載 ComfyUI 的模型。' : 'Looks healthy: the model loaded and each chunk is transcribed in under 3 seconds. The only warning is VRAM near full while ComfyUI renders; during the lecture window the scheduler unloads ComfyUI\'s models first.';
  }

  tailLog(id) {
    const now = Date.now(); const ts = (m) => new Date(now - m * 60000).toISOString().replace('T', ' ').slice(0, 19);
    const lines = id === 'webapp'
      ? [`${ts(9)} GET /pricing 200 14ms`, `${ts(8)} GET /api/plans 200 31ms`, `${ts(6)} Error: connect ECONNREFUSED 127.0.0.1:5432`, `${ts(6)}     at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16)`, `${ts(6)} [db] retrying in 5s (attempt 1/5)`, `${ts(5)} [db] connected`, `${ts(1)} GET / 200 9ms`]
      : [`${ts(12)} model loaded (large-v3, float16) in 4.1s`, `${ts(11)} session started: Lecture`, `${ts(3)} chunk 41: 30.0s audio in 2.7s`, `${ts(2)} chunk 42: 30.0s audio in 2.6s`, `${ts(1)} WARNING: VRAM 22.9/24.0 GB, ComfyUI is rendering`];
    return { ok: true, path: `${id}.log (demo)`, lines };
  }

  audit(entry) { (this.auditLog ||= []).unshift({ at: new Date().toISOString(), ...entry }); this.auditLog.length = Math.min(this.auditLog.length, 150); super.audit(entry); }
}

// Answers from the made-up state, in the language of the question. No model is asked.
export const demoAssistant = (hub) => ({
  info: () => ({ available: true, provider: 'Demo', model: '' }), complete: async () => '',
  async chat(messages) {
    const q = String(messages.at(-1)?.content || ''); const zh = /[\u4e00-\u9fff]/.test(q); const st = hub.state; const g = st.gpu; const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`; const by = hub.services.map((s) => ({ s, mb: st.statuses?.[s.id]?.vramMB || 0 })).filter((x) => x.mb).sort((a, b) => b.mb - a.mb); const low = [...by].sort((a, b) => (a.s.gpu?.priority || 0) - (b.s.gpu?.priority || 0))[0]; await new Promise((r) => setTimeout(r, 900));
    // the computer itself: the proposals are made and checked the same way as for a real answer
    const tidy = /整理|打掃|清|空間|tidy|clean|space/i.test(q); const slow = /慢|關掉|slow|close/i.test(q); const boot = /開機|start with/i.test(q); const c = hub.computer;
    if (c?.on && (tidy || slow || boot) && !/服務|service/i.test(q)) {
      const apps = c.appList().items; const wish = [
        ...(tidy ? [{ do: 'clean', targets: ['pip', 'temp', 'npm', 'shaders', 'dumps'], why: zh ? '程式需要時會自己重新產生' : 'Programs rebuild these when they need them' }] : []),
        ...(tidy || slow ? [{ do: 'close', targets: slow ? ['Chatty', 'Steam'] : ['Chatty'], why: '' }] : []), ...(tidy || slow || boot ? [{ do: 'startup-off', targets: boot ? ['Steam', 'Chatty', 'Music'] : ['Steam', 'Music'], why: '' }] : [])];
      const proposals = []; for (const w of wish) proposals.push(...((await chore(hub, w)).proposals || [])); const free = st.disks?.find((d) => d.name === 'C')?.freeGB; const sum = proposals.filter((p) => p.chore === 'clean').reduce((a, p) => a + p.bytes, 0) / 1024 ** 3; const top = apps.slice(0, 2).map((a) => `**${a.name}** ${gb(a.mb)}`).join(zh ? '、' : ', ');
      const reply = tidy ? (zh ? `C 槽還剩 ${Math.round(free)} GB。${sum ? `有 **${sum.toFixed(1)} GB** 可以清，不會動到你的檔案。` : '暫存都清過了。'}（示範資料）` : `Drive C has ${Math.round(free)} GB left. ${sum ? `**${sum.toFixed(1)} GB** can be cleaned without touching your files.` : 'The caches are clean already.'} (Demo data)`)
        : slow ? (zh ? `記憶體用得最多的是 ${top}，都正在工作。下面這些可以先關掉。（示範資料）` : `Most of the memory goes to ${top}; both are at work. These could be closed. (Demo data)`) : (zh ? '這幾個每次開機都會跟著啟動，要用時再開就好。（示範資料）' : 'These start every time; they can just as well be opened when needed. (Demo data)');
      return { reply, steps: [{ tool: 'get_computer' }], proposals };
    }
    const pr = hub.projects?.find((p) => q.includes(p.name)) || hub.projects?.find((p) => p.name === 'side-webapp');
    if (pr && /改|修|補|加上|\b(change|fix|add|edit|write|update)\b/i.test(q)) return { reply: zh ? `可以。登入的程式在 **${pr.name}** 的 \`src/routes/login.ts\`，現在 cookie 沒有設期限，瀏覽器一關就登出。（示範資料）` : `Yes. In **${pr.name}** signing in is handled by \`src/routes/login.ts\`; the cookie has no lifetime, so closing the browser signs people out. (Demo data)`, steps: [], proposals: [{ change: true, project: pr.id, name: pr.name, what: zh ? '登入的 cookie 保留 7 天，網頁程式讀不到，並補一個測試。' : 'Keep the sign-in cookie for 7 days, out of reach of scripts, and add a test.', ai: 'claude' }] };
    const list = by.map((x) => `- **${x.s.name}**: ${gb(x.mb)}`).join('\n'); const reply = zh ? `顯存用了 **${gb(g.usedMB)} / ${gb(g.totalMB)}**，還有 ${gb(g.totalMB - g.usedMB)}：\n${list}\n\n優先順序最低的是 ${low.s.name}，要騰出空間可以先停它。（示範資料）` : `VRAM: **${gb(g.usedMB)} of ${gb(g.totalMB)}** in use, ${gb(g.totalMB - g.usedMB)} free:\n${list}\n\n${low.s.name} has the lowest priority; stop it first to make room. (Demo data)`;
    return { reply, steps: [{ tool: 'get_overview' }], proposals: [{ service: low.s.id, action: 'stop', why: zh ? `可以多出 ${gb(low.mb)}` : `Frees ${gb(low.mb)}` }] };
  },
});

export async function runDemo({ port = 8899, host = '127.0.0.1', gpus = 1 } = {}) {
  // demos that were killed leave their folder behind; clear out our own old ones
  for (const n of fs.readdirSync(os.tmpdir())) if (/^localdeck-demo-\w{6}$/.test(n)) try { const d = path.join(os.tmpdir(), n); if (Date.now() - fs.statSync(d).mtimeMs > 86400000) fs.rmSync(d, { recursive: true, force: true }); } catch { /* not ours to worry about */ }
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localdeck-demo-'));
  const config = demoConfig(stateDir, { gpus });
  config.server = { host, port };
  config.services.find((s) => s.self).ports = [port];
  const hub = new DemoHub(config, { gpus });
  hub.assistant = demoAssistant(hub);
  const server = createServer({ hub, config });
  await hub.start();
  hub.stop = ((orig) => () => { orig.call(hub); fs.rmSync(stateDir, { recursive: true, force: true }); })(hub.stop);
  server.listen(port, host, () => console.log(`LocalDeck demo on http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}  (made-up data; nothing on this machine is touched)`));
  const bye = () => { hub.stop(); server.close(); process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
  return { hub, server };
}

// who was seen connected to the services of the demo
function demoUsers(t, up) {
  const since = t - 9 * 86400000; const x = (list, code = []) => ({ since, list: list.map(([name, min, more]) => ({ name, at: t - min * 60000, now: min < 1, ...more })), code });
  return { ollama: x([['Lecture transcriber', up.transcriber ? 0 : 12, { service: 'transcriber' }], ['', 48, { kind: 'assistant' }], ['summary.py (python)', 1560]], ['old-experiment']), comfyui: x([['Google Chrome', 3]]), transcriber: x([['Google Chrome', 0], ['', 95, { kind: 'away' }]]), webapp: x([['', 26, { kind: 'away' }], ['Google Chrome', 190]]), 'notes-api': x([['Side-project web app', 0, { service: 'webapp' }]]) };
}
