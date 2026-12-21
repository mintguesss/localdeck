// API routes for discovery, service editing, deploy, uptime, AI calls and keys,
// per-project AI, repofolio, peers, the daily digest and settings.
// Called by http.js after authentication; returns true when it answered.
import { discover } from '../discover.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { saveConfig, validate, REFRESH } from '../config.js';
import { explainLog, parseWindow } from '../ai/helpers.js';
import { exportForRepofolio } from '../repofolio.js';
import { PRESETS } from '../gpu/unload.js';
import { channelTypes } from '../notify/index.js';

const SECRET = /token|secret|password|webhook|^url$|headers/i;
const mask = (v) => (typeof v === 'string' && v ? `••••${v.slice(-4)}` : v && typeof v === 'object' ? '••••' : v);

export function maskedChannels(channels = []) {
  return channels.map((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, SECRET.test(k) && !k.endsWith('Env') ? mask(v) : v])));
}

// keep the stored secret when the form sends back the masked value
export function unmaskChannels(next = [], prev = []) {
  return next.slice(0, 20).map((c, i) => {
    const old = prev.find((p) => p.type === c.type && (p.topic === c.topic || p.chatId === c.chatId)) || prev[i] || {};
    const out = {};
    for (const [k, v] of Object.entries(c)) out[k] = typeof v === 'string' && v.startsWith('••••') ? old[k] : v;
    return out;
  });
}

const cleanService = (b) => {
  const s = { id: String(b.id || '').trim(), name: String(b.name || b.id || '').slice(0, 60) };
  if (b.project) s.project = String(b.project);
  if (b.cwd) s.cwd = String(b.cwd);
  if (Array.isArray(b.ports)) s.ports = b.ports.map(Number).filter((n) => n > 0 && n < 65536).slice(0, 8);
  if (Array.isArray(b.match) && b.match.length) s.match = b.match.map(String).slice(0, 8);
  if (b.health?.url) s.health = { url: String(b.health.url) };
  if (b.log) s.log = String(b.log);
  if (b.url) s.url = String(b.url);
  if (/^https?:\/\//.test(b.ollamaUrl || '')) s.ollamaUrl = String(b.ollamaUrl);
  if (b.notes) s.notes = String(b.notes).slice(0, 300);
  if (b.optional) s.optional = true;
  if (b.startup?.type) {
    const st = { type: String(b.startup.type) };
    for (const k of ['task', 'file', 'name', 'unit', 'label', 'plist', 'container', 'by', 'cwd']) if (b.startup[k]) st[k] = String(b.startup[k]);
    if (Array.isArray(b.startup.argv)) st.argv = b.startup.argv.map(String).filter(Boolean).slice(0, 40);
    s.startup = st;
  }
  if (b.gpu && Number.isFinite(Number(b.gpu.priority))) {
    s.gpu = { priority: Number(b.gpu.priority), peakMB: Number(b.gpu.peakMB) || 0, preempt: String(b.gpu.preempt || 'none') };
    if (b.gpu.unload) s.gpu.unload = typeof b.gpu.unload === 'string' ? b.gpu.unload : b.gpu.unload;
    if (b.gpu.busy) s.gpu.busy = b.gpu.busy;
    if (b.gpu.activeProbe) s.gpu.activeProbe = b.gpu.activeProbe;
    if (Number(b.gpu.idleMB) > 0) s.gpu.idleMB = Number(b.gpu.idleMB);
    if (Number(b.gpu.idleUnloadMin) >= 1) s.gpu.idleUnloadMin = Math.min(24 * 60, Math.round(Number(b.gpu.idleUnloadMin)));
    if (b.gpu.idleAction === 'stop') s.gpu.idleAction = 'stop';
  }
  if (b.restart?.onCrash) s.restart = { onCrash: true, maxPerHour: Math.min(20, Number(b.restart.maxPerHour) || 3), delaySec: Math.min(600, Number(b.restart.delaySec) || 5) };
  if (b.deploy && (b.deploy.steps?.length || b.deploy.cwd)) s.deploy = { ...(b.deploy.cwd ? { cwd: String(b.deploy.cwd) } : {}), steps: (b.deploy.steps || []).filter((x) => Array.isArray(x) && x.length).map((x) => x.map(String)).slice(0, 10) };
  return s;
};

export async function extraRoutes({ req, res, p, url, hub, config, send, body, actor, rebuildAssistant }) {
  let m;
  const assistant = () => hub.assistant;
  const lang = String(req.headers['accept-language'] || 'en').split(',')[0];

  // ---- discovery & editing ----
  if (p === '/api/discover') return send(res, 200, hub.demoDiscover ? hub.demoDiscover() : await discover({ hub })), true;
  if (p === '/api/services' && req.method === 'POST') { const r = hub.addService(cleanService(await body(req)), actor); return send(res, r.ok ? 200 : 400, r), true; }
  if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)$/))) {
    if (req.method === 'GET') { const s = hub.service(m[1]); return send(res, s ? 200 : 404, s ? { ...s, ...(s.auth ? { auth: '••••' } : {}) } : { error: 'not found' }), true; }
    if (req.method === 'PUT') { const r = hub.updateService(m[1], cleanService(await body(req)), actor); return send(res, r.ok ? 200 : 400, r), true; }
    if (req.method === 'DELETE') { const r = hub.removeService(m[1], actor); return send(res, r.ok ? 200 : 400, r), true; }
  }
  if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)\/uptime$/))) return send(res, 200, { hours: hub.uptimeHours(m[1], 48), crashes: (hub.crashes[m[1]] || []).slice(0, 10), h24: hub.uptimePct(m[1], 24), d7: hub.uptimePct(m[1], 168) }), true;
  if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)\/explain$/)) && req.method === 'POST') {
    const s = hub.service(m[1]); if (!s) return send(res, 404, { error: 'not found' }), true;
    if (hub.demoExplain) return send(res, 200, { text: hub.demoExplain(m[1], lang) }), true;
    if (!assistant()) return send(res, 503, { error: 'assistant not configured' }), true;
    const log = hub.tailLog(m[1], 200); if (!log.ok) return send(res, 400, { error: log.message }), true;
    try { return send(res, 200, { text: await explainLog({ assistant: assistant(), service: s, lines: log.lines, lang }) }), true; } catch (e) { return send(res, 502, { error: e.message }), true; }
  }
  if (p === '/api/unload-presets') return send(res, 200, Object.entries(PRESETS).map(([id, v]) => ({ id, label: v.label }))), true;

  // ---- schedule from a sentence ----
  if (p === '/api/gpu/windows/parse' && req.method === 'POST') {
    const b = await body(req);
    try { return send(res, 200, await parseWindow(String(b.text || '').slice(0, 300), { services: hub.services, assistant: assistant() })), true; } catch (e) { return send(res, 502, { ok: false, missing: [e.message] }), true; }
  }

  // ---- AI calls, keys, per-project ----
  if (p === '/api/ai/calls' && req.method === 'GET') return send(res, 200, hub.calls.summary({ days: Math.min(Number(url.searchParams.get('days')) || 30, 365) })), true;
  if (p === '/api/ai/keys' && req.method === 'GET') return send(res, 200, hub.keys.list()), true;
  if ((m = p.match(/^\/api\/ai\/keys\/([a-z]+)$/))) {
    if (req.method === 'PUT') { const r = hub.keys.set(m[1], (await body(req)).value); hub.audit({ actor, action: 'ai-key-set', provider: m[1], ok: r.ok }); if (r.ok) await rebuildAssistant(); return send(res, r.ok ? 200 : 400, r), true; }
    if (req.method === 'DELETE') { const r = hub.keys.remove(m[1]); hub.audit({ actor, action: 'ai-key-remove', provider: m[1], ok: r.ok }); if (r.ok) await rebuildAssistant(); return send(res, r.ok ? 200 : 400, r), true; }
  }
  if ((m = p.match(/^\/api\/ai\/keys\/([a-z]+)\/test$/)) && req.method === 'POST') return send(res, 200, await hub.keys.test(m[1])), true;
  if (p === '/api/ai/projects') {
    const rows = (hub.projects || []).map((pr) => ({ id: pr.id, name: pr.name, group: pr.group, providers: hub.aiScan[pr.path]?.providers || [], scannedAt: hub.aiScan[pr.path]?.at || null }));
    return send(res, 200, rows), true;
  }
  if (p === '/api/ai/projects/rescan' && req.method === 'POST') { hub.scanAi().catch(() => {}); return send(res, 202, { ok: true }), true; }

  // ---- repofolio, peers, export ----
  if (p === '/api/repofolio') return send(res, 200, hub.repofolio ? { source: hub.repofolio.source, generatedAt: hub.repofolio.generatedAt, byProject: hub.repofolioByProject } : { source: null, byProject: {} }), true;
  if (p === '/api/export/localdeck.json') return send(res, 200, exportForRepofolio(hub, { machine: config.export?.machine })), true;
  if (p === '/api/peers') return send(res, 200, Object.values(hub.peers)), true;

  // ---- model library ----
  if (p === '/api/models' && req.method === 'GET') {
    if (!hub.models) await hub.refreshModels();
    return send(res, 200, hub.models), true;
  }
  if (p === '/api/models/rescan' && req.method === 'POST') return send(res, 200, await hub.refreshModels()), true;
  if (p === '/api/models/delete' && req.method === 'POST') {
    const b = await body(req);
    const r = await hub.deleteModel(String(b.id || ''), actor);
    return send(res, r.ok ? 200 : 400, r), true;
  }

  // ---- digest ----
  if (p === '/api/digest' && req.method === 'GET') return send(res, 200, hub.digest || null), true;
  if (p === '/api/digest/send' && req.method === 'POST') { try { return send(res, 200, await hub.sendDigest()), true; } catch (e) { return send(res, 500, { error: e.message }), true; } }

  // ---- project sources: scanned folders, editors, services, hand-added, hidden ----
  const isDirPath = (x) => { try { return fs.statSync(x).isDirectory(); } catch { return false; } };
  const cleanPath = (x) => { const v = String(x || '').trim().replace(/^"|"$/g, ''); return path.resolve(/^~([\\/]|$)/.test(v) ? path.join(os.homedir(), v.slice(1)) : v); };
  const apply = async (patch, after) => {
    const errors = validate({ ...config, ...patch });
    if (errors.length) return { status: 400, data: { error: errors.join('; ') } };
    if (config.demo) Object.assign(config, patch); else saveConfig(config, patch);
    hub.audit({ actor, action: 'settings', keys: Object.keys(patch) });
    if (after && !config.demo) await after();
    return { status: 200, data: { ok: true } };
  };
  if (p === '/api/projects/sources' && req.method === 'GET') return send(res, 200, hub.projectSourcesInfo()), true;
  if (p === '/api/projects/sources' && req.method === 'POST') {
    const b = await body(req); const patch = {}; const bad = [];
    const checkDir = (x) => { const d = cleanPath(x); if (!config.demo && !isDirPath(d)) bad.push(d); return d; };
    if (Array.isArray(b.roots)) patch.projectRoots = b.roots.slice(0, 50).map((r) => ({ path: checkDir(r.path), depth: Math.min(6, Math.max(1, Number(r.depth) || config.projectDepth || 3)), ...(r.enabled === false ? { enabled: false } : {}) }));
    if (b.depth != null) patch.projectDepth = Math.min(6, Math.max(1, Number(b.depth) || 3));
    if (b.sources && typeof b.sources === 'object') patch.projectSources = { editors: b.sources.editors !== false, services: b.sources.services !== false, autoRoots: b.sources.autoRoots !== false };
    if (Array.isArray(b.manual)) patch.projects = b.manual.slice(0, 200).map((x) => { const d = checkDir(typeof x === 'string' ? x : x.path); const old = (config.projects || []).find((o) => path.resolve(o.path).toLowerCase() === d.toLowerCase()); return old || { path: d }; });
    if (Array.isArray(b.hidden)) patch.ignoreProjects = [...new Set(b.hidden.slice(0, 500).map(cleanPath))];
    if (bad.length) return send(res, 400, { error: `not a folder: ${bad.join(', ')}` }), true;
    const r = await apply(patch, () => hub.runJob('projects'));
    return send(res, r.status, r.status === 200 ? hub.projectSourcesInfo() : r.data), true;
  }
  // hide or show one project from the projects page
  if (p === '/api/projects/hide' && req.method === 'POST') {
    const b = await body(req); const d = cleanPath(b.path);
    const cur = new Set((config.ignoreProjects || []).map((x) => path.resolve(x)));
    if (b.hidden === false) { for (const x of cur) if (x.toLowerCase() === d.toLowerCase()) cur.delete(x); } else cur.add(d);
    const r = await apply({ ignoreProjects: [...cur] }, () => hub.runJob('projects'));
    if (config.demo && r.status === 200) hub.projects = hub.projects.filter((x) => !cur.has(path.resolve(x.path)));
    return send(res, r.status, r.data), true;
  }

  // ---- refresh intervals ----
  if (p === '/api/refresh' && req.method === 'GET') return send(res, 200, hub.refreshInfo()), true;
  if (p === '/api/refresh' && req.method === 'POST') {
    const b = await body(req); const next = {};
    for (const [k, spec] of Object.entries(REFRESH)) {
      if (b.values?.[k] == null || b.values[k] === '') continue;
      const v = Number(b.values[k]); if (!(v > 0)) return send(res, 400, { error: `${k} must be a positive number` }), true;
      next[k] = Math.min(spec.max, Math.max(spec.min, v));
    }
    const patch = { refresh: next };
    if (b.gpuDevice != null) patch.gpu = { ...config.gpu, device: Math.max(0, Number(b.gpuDevice) || 0) };
    const r = await apply(patch);
    if (r.status === 200) hub.startTimers();
    return send(res, r.status, r.status === 200 ? hub.refreshInfo() : r.data), true;
  }
  if (p === '/api/refresh/run' && req.method === 'POST') {
    const b = await body(req);
    if (!hub.jobs()[b.job]) return send(res, 400, { error: 'unknown job' }), true;
    await hub.runJob(b.job);
    return send(res, 200, hub.refreshInfo()), true;
  }

  // ---- model folders added by hand ----
  if (p === '/api/models/dirs' && req.method === 'POST') {
    const b = await body(req); if (!Array.isArray(b.dirs)) return send(res, 400, { error: 'dirs must be a list' }), true;
    const dirs = b.dirs.slice(0, 50).map(cleanPath); const bad = dirs.filter((d) => !config.demo && !isDirPath(d));
    if (bad.length) return send(res, 400, { error: `not a folder: ${bad.join(', ')}` }), true;
    const r = await apply({ models: { ...config.models, dirs, ...(b.projectDirs != null ? { projectDirs: Boolean(b.projectDirs) } : {}) } }, () => hub.refreshModels());
    return send(res, r.status, r.data), true;
  }

  // ---- settings (notifications, digest, assistant, peers, proxy) ----
  if (p === '/api/settings' && req.method === 'GET') {
    return send(res, 200, {
      notify: { minLevel: config.notify.minLevel, channels: maskedChannels(config.notify.channels), types: channelTypes() },
      digest: config.digest,
      ai: { provider: config.ai.provider, anthropic: { model: config.ai.anthropic?.model, effort: config.ai.anthropic?.effort }, openai: { model: config.ai.openai?.model, baseUrl: config.ai.openai?.baseUrl }, ollama: { model: config.ai.ollama?.model, vramMB: config.ai.ollama?.vramMB } },
      peers: (config.peers || []).map((x) => ({ name: x.name, url: x.url, token: x.token ? mask(x.token) : '', tokenEnv: x.tokenEnv || '' })),
      proxy: config.proxy, demo: Boolean(config.demo),
      ui: { theme: config.ui?.theme || 'violet' },
      models: { dirs: (config.models?.dirs || []).map((d) => (typeof d === 'string' ? d : d.dir)), projectDirs: config.models?.projectDirs !== false },
      // read-only token for widgets, /metrics, the tray and phones (not the login token)
      read: { token: config.auth.readToken || '', port: config.server.port },
    }), true;
  }
  if (p === '/api/settings' && req.method === 'POST') {
    const b = await body(req); const patch = {};
    if (b.notify) patch.notify = { minLevel: ['info', 'warn', 'error'].includes(b.notify.minLevel) ? b.notify.minLevel : config.notify.minLevel, channels: unmaskChannels(b.notify.channels || [], config.notify.channels) };
    if (b.digest) patch.digest = { enabled: Boolean(b.digest.enabled), at: /^\d\d:\d\d$/.test(b.digest.at) ? b.digest.at : '08:30', useAi: Boolean(b.digest.useAi) };
    if (b.ai) {
      patch.ai = { provider: ['auto', 'anthropic', 'openai', 'ollama', 'off'].includes(b.ai.provider) ? b.ai.provider : 'auto' };
      if (b.ai.anthropic) patch.ai.anthropic = { model: String(b.ai.anthropic.model || 'claude-opus-5-5'), effort: ['low', 'medium', 'high', 'xhigh', 'max'].includes(b.ai.anthropic.effort) ? b.ai.anthropic.effort : 'medium' };
      if (b.ai.openai) patch.ai.openai = { model: String(b.ai.openai.model || ''), baseUrl: String(b.ai.openai.baseUrl || 'https://api.openai.com/v1') };
      if (b.ai.ollama) patch.ai.ollama = { model: String(b.ai.ollama.model || ''), vramMB: Number(b.ai.ollama.vramMB) || 4000 };
    }
    if (Array.isArray(b.peers)) patch.peers = b.peers.slice(0, 20).filter((x) => x.name && /^https?:\/\//.test(x.url)).map((x, i) => { const old = (config.peers || []).find((o) => o.name === x.name) || {}; return { name: String(x.name).slice(0, 40), url: String(x.url), ...(x.tokenEnv ? { tokenEnv: String(x.tokenEnv) } : x.token ? { token: String(x.token).startsWith('••••') ? old.token : String(x.token) } : {}) }; });
    if (b.proxy?.ollama || b.proxy?.llamaswap) {
      patch.proxy = {};
      if (b.proxy.ollama) patch.proxy.ollama = { ...config.proxy.ollama, enabled: Boolean(b.proxy.ollama.enabled), port: Number(b.proxy.ollama.port) || 11435 };
      if (b.proxy.llamaswap) {
        const l = b.proxy.llamaswap;
        patch.proxy.llamaswap = { ...config.proxy.llamaswap, enabled: Boolean(l.enabled), port: Number(l.port) || 8091, upstream: /^https?:\/\//.test(l.upstream || '') ? String(l.upstream).replace(/\/$/, '') : config.proxy.llamaswap.upstream, defaultMB: Number(l.defaultMB) || config.proxy.llamaswap.defaultMB };
      }
    }
    if (b.ui?.theme && ['violet', 'graphite'].includes(b.ui.theme)) patch.ui = { ...(config.demo ? config.ui : {}), theme: b.ui.theme };
    const errors = validate({ ...config, ...patch });
    if (errors.length) return send(res, 400, { error: errors.join('; ') }), true;
    if (config.demo) Object.assign(config, patch); else saveConfig(config, patch);
    hub.audit({ actor, action: 'settings', keys: Object.keys(patch) });
    if (patch.ai) await rebuildAssistant();
    if (patch.peers) hub.pollPeers().catch(() => {});
    return send(res, 200, { ok: true, restartNeeded: Boolean(patch.proxy) }), true;
  }
  if (p === '/api/notify/test' && req.method === 'POST') {
    await hub.notify({ level: 'warn', key: 'test', state: String(Date.now()), force: true, title: 'LocalDeck test', body: 'If you can read this, notifications work.' });
    return send(res, 200, { ok: true }), true;
  }
  return false;
}
