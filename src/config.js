// Config: one JSON file the user owns (config.local.json by default, never committed).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { backupConfig } from './backups.js';
import { validateComputer } from './computer/settings.js';

export const DEFAULTS = {
  server: { host: '127.0.0.1', port: 8800 },
  auth: { token: '', readToken: '' },   // readToken: read-only, for /metrics, /api/widget, /widget and the tray
  ui: { lang: 'auto', title: 'LocalDeck', theme: 'violet', look: null }, // look: see src/look.js
  tickSeconds: 8,
  stateDir: '',
  projectRoots: [],               // folders to scan: "D:/code" or { path, depth, enabled }
  projectDepth: 3,                // how many folder levels to look down for projects
  projects: [],                   // projects added by hand: [{ path, name? }]
  ignoreProjects: [],             // hidden project folders
  projectCover: {},               // folder -> the drawing on its cover, when the owner picked one
  projectAbout: {},               // folder -> what it is, in the owner's own words
  projectGroups: {},              // folder -> active | maintenance | none | done | paused | archived, set on the projects page
  // other places projects come from; autoRoots: with no roots set, scan suggested folders
  projectSources: { editors: true, services: true, autoRoots: true },
  // how often each part refreshes (unset = default; older keys tickSeconds,
  // maintenance.sizeScanHours and models.scanHours still work)
  refresh: {},
  discover: { ignoreProcesses: [], runtimes: [] }, // extra process names to skip / treat as services
  services: [],
  modes: [],                      // one-click situations: [{ id, name, unload, stop, start, holdFor, holdMin }]
  plugins: { enabled: true, dir: '', disabled: [] }, // *.mjs in <config folder>/plugins
  history: { keepDays: 30 },      // per-minute VRAM history on disk
  setupDone: false,
  // the whole machine: backups [{ id, name, from, to, everyDays }], automations [{ id, when, do }]
  computer: { enabled: true, portAlerts: false, backups: [], power: { keepAwake: 'off', sleepAt: [] }, automations: [] },
  gpu: {
    enforce: true,
    safetyMB: 600,
    restoreAfterSec: 180,
    highWatermark: 0.92,
    windows: [],
    inferFromNobook: '',          // older name of inferFrom.url
    inferFrom: { url: '', service: '' }, // sessions endpoint whose history suggests reservation windows
    device: 0,                    // default GPU for services that don't name one (gpu.device)
    exclude: [],                  // GPU indexes the scheduler never touches
    defaultLeasePriority: 30,
    idleUtilPct: 10,              // GPU busier than this counts as activity for idle unloading
    busyMaxWaitSec: 300,          // how long a busy service (e.g. ComfyUI rendering) may delay an unload
  },
  rules: {
    reservedHttpsPorts: {},
    funnelAllowed: [443, 8443, 10000],
    serversMd: '',
    portSearchFrom: 8800,
  },
  maintenance: { idleDays: 60, bigLogMB: 100, sizeScanHours: 24 },
  notify: { channels: [], minLevel: 'warn' },
  ai: {
    provider: 'auto',
    anthropic: { model: 'claude-opus-5-5', apiKeyEnv: 'ANTHROPIC_API_KEY', effort: 'medium', fallbacks: true },
    openai: { model: '', baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY' },
    google: { model: 'gemini-4-carbon' }, xai: { model: 'grok-4.7' }, // keys: GEMINI_API_KEY, XAI_API_KEY
    toolModel: '',                // with provider "tool:claude": opus, sonnet, haiku, or empty for its own default
    ollama: { model: '', baseUrl: 'http://127.0.0.1:11434', vramMB: 0 }, // no model: the best one that is on this computer
    maxSteps: 10,
  },
  mcp: { allowActions: false },
  // work handed to AI tools (Claude Code, Codex, Grok, Antigravity, Gemini CLI); schedules: [{ id, kind, ai, at, days, … }]
  agents: { enabled: true, minutes: 15, turns: 40, perDay: 20, parallel: 2, workDir: '', schedules: [] },
  share: { enabled: true, dir: '', maxGB: 50 }, // files from other computers; dir: where they go ('' the desktop, 'downloads', or a folder)
  peers: [],                      // other LocalDeck instances: [{ name, url, token | tokenEnv, mac, linkKey }]; linkKey: see src/link.js
  proxy: {
    ollama: { enabled: false, port: 11435, upstream: 'http://127.0.0.1:11434', host: '127.0.0.1', waitSec: 120, borrow: false, lend: false }, // borrow, lend: use the models of a linked computer, let it use these
    // llama-swap loads models on demand; this asks the scheduler first. models: { name: MB } sizes, else defaultMB.
    llamaswap: { enabled: false, port: 8091, upstream: 'http://127.0.0.1:8080', host: '127.0.0.1', waitSec: 120, models: {}, defaultMB: 6000 },
  },
  models: { dirs: [], hfCache: '', scanHours: 12 },   // model library: extra folders to scan for model files

  digest: { enabled: false, at: '08:30', useAi: false },
  update: { auto: false },         // LocalDeck brings itself up to date (src/auto-update.js)
  repofolio: { inventory: '', site: '' },
  tailscale: { exe: '' },
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

export function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

export function resolveConfigPath(argPath) {
  if (argPath) return path.resolve(argPath);
  if (process.env.LOCALDECK_CONFIG) return path.resolve(process.env.LOCALDECK_CONFIG);
  const local = path.resolve(process.cwd(), 'config.local.json');
  if (fs.existsSync(local)) return local;
  const here = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'config.local.json');
  if (fs.existsSync(here)) return here;
  return path.join(os.homedir(), '.localdeck', 'config.json');
}

// Refresh intervals with their defaults, in the units the keys name.
export const REFRESH = {
  tickSec: { def: 8, min: 2, max: 300 },          // processes, ports, GPU, health checks, scheduler
  gpuSampleMs: { def: 1000, min: 250, max: 10000 }, // GPU utilization sampling (averaged per tick)
  tailscaleSec: { def: 64, min: 15, max: 3600 },
  peersSec: { def: 15, min: 5, max: 3600 },
  projectsMin: { def: 5, min: 1, max: 1440 },     // project list and git state
  repofolioMin: { def: 10, min: 1, max: 1440 },
  inferMin: { def: 60, min: 5, max: 1440 },
  aiScanHours: { def: 12, min: 1, max: 168 },
  modelsHours: { def: 12, min: 1, max: 168 },
  sizesHours: { def: 24, min: 1, max: 720 },
  healthMin: { def: 60, min: 10, max: 1440 },     // computer health
  updatesHours: { def: 24, min: 6, max: 720 },    // software updates available
  diskHours: { def: 168, min: 12, max: 2160 },    // what takes up the space
};
export function refreshOf(cfg) {
  const r = cfg.refresh || {};
  const legacy = { tickSec: cfg.tickSeconds, sizesHours: cfg.maintenance?.sizeScanHours, modelsHours: cfg.models?.scanHours };
  const out = {};
  for (const [k, spec] of Object.entries(REFRESH)) {
    const v = Number(r[k] ?? legacy[k]);
    out[k] = Number.isFinite(v) && v > 0 ? Math.min(spec.max, Math.max(spec.min, v)) : spec.def;
  }
  return out;
}

// First dependency circle among services, as [a, b, a], or null.
export function findCycle(services) {
  const deps = new Map(services.map((s) => [s.id, Array.isArray(s.dependsOn) ? s.dependsOn : []]));
  const done = new Set();
  const walk = (id, trail) => {
    if (trail.includes(id)) return [...trail.slice(trail.indexOf(id)), id];
    if (done.has(id)) return null;
    for (const d of deps.get(id) || []) { const r = walk(d, [...trail, id]); if (r) return r; }
    done.add(id); return null;
  };
  for (const id of deps.keys()) { const r = walk(id, []); if (r) return r; }
  return null;
}

export function validate(cfg) {
  const errors = [];
  for (const r of cfg.projectRoots || []) {
    const p = typeof r === 'string' ? r : r?.path;
    if (!p || typeof p !== 'string') errors.push('projectRoots entries must be a folder path or { path, depth }');
    else if (typeof r === 'object' && r.depth != null && !(Number(r.depth) >= 1 && Number(r.depth) <= 6)) errors.push(`projectRoots ${p}: depth must be 1 to 6`);
  }
  for (const [k, v] of Object.entries(cfg.refresh || {})) if (v != null && REFRESH[k] && !(Number(v) > 0)) errors.push(`refresh.${k} must be a positive number`);
  const ids = new Set();
  for (const s of cfg.services) {
    if (!s.id || !/^[a-z0-9][a-z0-9-]*$/.test(s.id)) errors.push(`service id "${s.id}" must be lowercase letters, digits and dashes`);
    if (ids.has(s.id)) errors.push(`duplicate service id "${s.id}"`);
    ids.add(s.id);
    if (s.ports && !Array.isArray(s.ports)) errors.push(`service ${s.id}: ports must be an array`);
    if (s.gpu && typeof s.gpu.priority !== 'number') errors.push(`service ${s.id}: gpu.priority must be a number`);
    if (s.gpu?.preempt && !['none', 'ollama-unload', 'stop-service', 'unload'].includes(s.gpu.preempt)) errors.push(`service ${s.id}: gpu.preempt must be none, ollama-unload, unload or stop-service`);
    if (s.gpu?.preempt === 'unload' && !s.gpu.unload) errors.push(`service ${s.id}: gpu.preempt "unload" needs gpu.unload (a preset name or { http } / { argv })`);
    if (s.restart && typeof s.restart !== 'object') errors.push(`service ${s.id}: restart must be an object`);
    if (s.gpu?.idleUnloadMin != null && !(Number(s.gpu.idleUnloadMin) >= 1)) errors.push(`service ${s.id}: gpu.idleUnloadMin must be 1 or more minutes`);
    if (s.gpu?.device != null && s.gpu.device !== 'auto' && !(Number.isInteger(s.gpu.device) && s.gpu.device >= 0)) errors.push(`service ${s.id}: gpu.device must be a GPU number or "auto"`);
    if (s.dependsOn && !Array.isArray(s.dependsOn)) errors.push(`service ${s.id}: dependsOn must be a list of service ids`);
    if (s.gpu?.idleAction && !['unload', 'stop'].includes(s.gpu.idleAction)) errors.push(`service ${s.id}: gpu.idleAction must be unload or stop`);
  }
  for (const s of cfg.services) for (const d of Array.isArray(s.dependsOn) ? s.dependsOn : []) if (!ids.has(d)) errors.push(`service ${s.id}: dependsOn names unknown service "${d}"`);
  const loop = findCycle(cfg.services); if (loop) errors.push(`dependsOn goes in a circle: ${loop.join(' → ')}`);
  const modeIds = new Set();
  for (const m of cfg.modes || []) {
    if (!m.id || !/^[a-z0-9][a-z0-9-]*$/.test(m.id)) errors.push(`mode id "${m.id}" must be lowercase letters, digits and dashes`);
    if (modeIds.has(m.id)) errors.push(`duplicate mode id "${m.id}"`); modeIds.add(m.id);
    for (const k of ['unload', 'stop', 'start']) for (const id of m[k] || []) if (!ids.has(id)) errors.push(`mode ${m.id}: unknown service "${id}"`);
    if (m.holdFor && !ids.has(m.holdFor)) errors.push(`mode ${m.id}: unknown service "${m.holdFor}"`);
    const both = (m.start || []).filter((id) => (m.stop || []).includes(id)); if (both.length) errors.push(`mode ${m.id}: ${both.join(', ')} is both started and stopped`);
  }
  errors.push(...validateComputer(cfg.computer, { services: cfg.services, modes: cfg.modes }));
  for (const w of cfg.gpu.windows || []) {
    if (!ids.has(w.for)) errors.push(`gpu window for unknown service "${w.for}"`);
    if (!/^\d\d:\d\d$/.test(w.start || '') || !/^\d\d:\d\d$/.test(w.end || '')) errors.push(`gpu window ${w.for}: start/end must be HH:MM`);
  }
  return errors;
}

// Environment overrides, mainly for Docker: LOCALDECK_HOST, LOCALDECK_PORT,
// LOCALDECK_TOKEN, LOCALDECK_READ_TOKEN, LOCALDECK_STATE_DIR.
export function applyEnv(cfg, env = process.env) {
  if (env.LOCALDECK_HOST) cfg.server = { ...cfg.server, host: env.LOCALDECK_HOST };
  if (Number(env.LOCALDECK_PORT)) cfg.server = { ...cfg.server, port: Number(env.LOCALDECK_PORT) };
  if (env.LOCALDECK_TOKEN) cfg.auth = { ...cfg.auth, token: env.LOCALDECK_TOKEN };
  if (env.LOCALDECK_READ_TOKEN) cfg.auth = { ...cfg.auth, readToken: env.LOCALDECK_READ_TOKEN };
  if (env.LOCALDECK_STATE_DIR) cfg.stateDir = env.LOCALDECK_STATE_DIR;
  return cfg;
}

export function loadConfig(argPath, env = process.env) {
  const file = resolveConfigPath(argPath);
  let raw = {};
  if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const cfg = applyEnv(merge(DEFAULTS, raw), env);
  cfg.__file = file;
  cfg.__dir = path.dirname(file);
  if (!cfg.stateDir) cfg.stateDir = path.join(cfg.__dir, '.state');
  fs.mkdirSync(cfg.stateDir, { recursive: true });
  return cfg;
}

const dropNulls = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => [k, dropNulls(x)])) : v);

export function readRawConfig(cfg) {
  if (!cfg.__file || !fs.existsSync(cfg.__file)) return {};
  return JSON.parse(fs.readFileSync(cfg.__file, 'utf8').replace(/^\uFEFF/, ''));
}

// Replaces the config file (atomically, keeping a backup) and updates cfg in place.
export function writeConfig(cfg, next) {
  const file = cfg.__file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { backupConfig(cfg); } catch { /* a failed backup must not block saving */ }
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 }); // the login token is in it
  fs.renameSync(tmp, file);
  const keep = { __file: cfg.__file, __dir: cfg.__dir, stateDir: cfg.stateDir };
  const merged = applyEnv(merge(DEFAULTS, next));
  for (const k of Object.keys(cfg)) if (!(k in merged) && !(k in keep)) delete cfg[k];
  Object.assign(cfg, merged, keep);
  return cfg;
}

// Writes only the keys the user owns (no defaults, no __ fields). A null in the
// patch removes that key, so the default applies again. Demo mode saves nothing.
export function saveConfig(cfg, patch) {
  if (cfg.demo) return Object.assign(cfg, dropNulls(merge(cfg, patch)));
  return writeConfig(cfg, dropNulls(merge(readRawConfig(cfg), patch)));
}

export function newToken() { return crypto.randomBytes(24).toString('base64url'); }
