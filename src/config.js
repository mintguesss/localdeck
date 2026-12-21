// Config: one JSON file the user owns (config.local.json by default, never committed).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

export const DEFAULTS = {
  server: { host: '127.0.0.1', port: 8800 },
  auth: { token: '', readToken: '' },   // readToken: read-only, for /metrics, /api/widget, /widget and the tray
  ui: { lang: 'auto', title: 'LocalDeck', theme: 'violet' },
  tickSeconds: 8,
  stateDir: '',
  projectRoots: [],
  projects: [],
  ignoreProjects: [],
  services: [],
  gpu: {
    enforce: true,
    safetyMB: 600,
    restoreAfterSec: 180,
    highWatermark: 0.92,
    windows: [],
    inferFromNobook: '',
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
    ollama: { model: 'qwen3-vl:4b', baseUrl: 'http://127.0.0.1:11434', vramMB: 4000 },
    maxSteps: 6,
  },
  mcp: { allowActions: false },
  peers: [],                      // other LocalDeck instances: [{ name, url, token | tokenEnv }]
  proxy: {
    ollama: { enabled: false, port: 11435, upstream: 'http://127.0.0.1:11434', host: '127.0.0.1', waitSec: 120 },
    // llama-swap loads models on demand; this asks the scheduler first. models: { name: MB } sizes, else defaultMB.
    llamaswap: { enabled: false, port: 8091, upstream: 'http://127.0.0.1:8080', host: '127.0.0.1', waitSec: 120, models: {}, defaultMB: 6000 },
  },
  models: { dirs: [], hfCache: '', scanHours: 12 },   // model library: extra folders to scan for model files

  digest: { enabled: false, at: '08:30', useAi: false },
  repofolio: { inventory: '' },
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

export function validate(cfg) {
  const errors = [];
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
    if (s.gpu?.idleAction && !['unload', 'stop'].includes(s.gpu.idleAction)) errors.push(`service ${s.id}: gpu.idleAction must be unload or stop`);
  }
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

// Writes only the keys the user owns (no defaults, no __ fields), atomically.
export function saveConfig(cfg, patch) {
  const file = cfg.__file;
  let raw = {};
  if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const next = merge(raw, patch);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
  const merged = merge(DEFAULTS, next);
  Object.assign(cfg, applyEnv(merged), { __file: cfg.__file, __dir: cfg.__dir, stateDir: cfg.stateDir });
  return cfg;
}

export function newToken() { return crypto.randomBytes(24).toString('base64url'); }
