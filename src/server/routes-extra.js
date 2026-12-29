// API routes for discovery, service editing, deploy, uptime, AI calls and keys,
// per-project AI, repofolio, peers, the daily digest and settings.
// Called by http.js after authentication; returns true when it answered.
import { discover, splitCmd } from '../discover.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { saveConfig, writeConfig, readRawConfig, validate, merge, DEFAULTS, REFRESH } from '../config.js';
import { listBackups, readBackup, diffConfig, redactConfig, keepSecrets } from '../backups.js';
import { usageCsv } from '../gpu/usage.js';
import { fitModel } from '../gpu/fit.js';
import { explainLog, parseWindow } from '../ai/helpers.js';
import { exportForRepofolio, repoOf } from '../repofolio.js';
import { folderOf, insideOf } from '../inside.js';
import { gitDetail, github, openHere, pull, push } from '../workbench.js';
import { isDirectLocal, reachableUrl } from './pair.js';
import { cleanName } from '../link.js';
import { describe, ways } from '../preview.js';
import { tools } from '../ai/landscape.js';
import { SOURCES } from '../ai/lifecycle.js';
import { cleanLook } from '../look.js';
import { AGENTS } from '../agents/tools.js';
import { PRESETS } from '../gpu/unload.js';
import { channelTypes, channelFields } from '../notify/index.js';

const SECRET = /token|secret|password|webhook|key|^url$|headers/i;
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
  const health = typeof b.health === 'string' ? b.health : b.health?.url; if (health) s.health = { url: String(health) };
  if (b.log) s.log = String(b.log);
  if (b.url) s.url = String(b.url);
  if (/^https?:\/\//.test(b.ollamaUrl || '')) s.ollamaUrl = String(b.ollamaUrl);
  if (b.notes) s.notes = String(b.notes).slice(0, 300);
  if (typeof b.about === 'string' && b.about.trim()) s.about = b.about.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (b.optional) s.optional = true;
  if (Array.isArray(b.dependsOn) && b.dependsOn.length) s.dependsOn = [...new Set(b.dependsOn.map(String))].filter((x) => x !== s.id).slice(0, 20);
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
    if (b.gpu.device === 'auto') s.gpu.device = 'auto'; else if (b.gpu.device != null && b.gpu.device !== '' && Number.isInteger(Number(b.gpu.device))) s.gpu.device = Number(b.gpu.device);
  }
  if (b.restart?.onCrash) s.restart = { onCrash: true, maxPerHour: Math.min(20, Number(b.restart.maxPerHour) || 3), delaySec: Math.min(600, Number(b.restart.delaySec) || 5) };
  if (b.deploy && (b.deploy.steps?.length || b.deploy.cwd)) s.deploy = { ...(b.deploy.cwd ? { cwd: String(b.deploy.cwd) } : {}), steps: (b.deploy.steps || []).map((x) => (typeof x === 'string' ? splitCmd(x) : x)).filter((x) => Array.isArray(x) && x.length).map((x) => x.map(String)).slice(0, 10) };
  return s;
};

// LocalDeck's own folder names every provider it supports; that says nothing about use
const SELF = path.resolve(import.meta.dirname, '..', '..').toLowerCase();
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
    const rows = (hub.projects || []).map((pr) => ({ id: pr.id, name: pr.name, group: pr.group, self: path.resolve(pr.path).toLowerCase() === SELF, providers: hub.aiScan[pr.path]?.providers || [], guides: hub.aiScan[pr.path]?.guides || [], mcp: hub.aiScan[pr.path]?.mcp || [], envFile: Boolean(hub.aiScan[pr.path]?.envFile), scannedAt: hub.aiScan[pr.path]?.at || null }));
    return send(res, 200, rows), true;
  }
  // model news, provider status and AI tools
  if (p === '/api/ai/landscape' && req.method === 'GET') {
    await hub.landscape.refresh(); const used = new Map((hub.projects || []).flatMap((pr) => (hub.aiScan[pr.path]?.providers || []).filter((x) => x.id === 'anthropic' || SOURCES[x.id]).flatMap((x) => x.models.map((m) => [m, x.id]))));
    return send(res, 200, { models: Object.fromEntries([...used].map(([m, pv]) => [m, hub.landscape.verdict(pv, m)]).filter(([, v]) => v)), modelsAt: [hub.landscape.list.at, hub.landscape.other.at].sort()[0], status: hub.landscape.status.list, tools: hub.demoTools ? hub.demoTools() : tools(), mcpPath: config.demo ? '/path/to/localdeck/bin/localdeck.js' : path.resolve(import.meta.dirname, '..', '..', 'bin', 'localdeck.js') }), true;
  }
  // ask one local model one question, to see how it answers and how long it takes
  if (p === '/api/ai/try' && req.method === 'POST') {
    const b = await body(req); const model = String(b.model || ''); const prompt = String(b.prompt || '').trim().slice(0, 4000); if (!prompt) return send(res, 400, { error: 'nothing to ask' }), true;
    const r = await hub.tryModel(model, prompt); return send(res, r.ok ? 200 : r.busy ? 409 : 502, r), true;
  }
  if (p === '/api/ai/projects/rescan' && req.method === 'POST') { hub.scanAi().catch(() => {}); return send(res, 202, { ok: true }), true; }

  // ---- repofolio, peers, export ----
  if (p === '/api/repofolio') { const r = hub.repofolio; const own = String(config.repofolio?.site || ''); return send(res, 200, r ? { source: r.source, generatedAt: r.generatedAt, own, from: hub.siteFrom || '', site: r.site || '', siteAt: r.siteAt || null, byProject: hub.repofolioByProject, works: hub.works() } : { source: null, own, byProject: {}, works: [] }), true; }
  // the owner's repositories, private ones too; "on": the linked computers that have a copy
  if (p === '/api/repos') {
    const alone = url.searchParams.get('own') === '1'; const r = await hub.repos.list({ force: url.searchParams.get('fresh') === '1', alone }); if (!r.ok || alone) return send(res, 200, r), true;
    const on = {}; for (const x of hub.fleet?.known?.() || []) for (const k of x.keys) (on[k] ||= []).push(x.name); return send(res, 200, { ...r, repos: r.repos.map((x) => ({ ...x, on: on[`github.com/${x.fullName}`.toLowerCase()] || [] })) }), true;
  }
  if (p === '/api/repofolio/picture') {
    const x = await hub.workPicture(String(url.searchParams.get('id') || '')); if (!x) return send(res, 404, { error: 'no picture' }), true;
    const b = x.body || fs.readFileSync(x.file); res.writeHead(200, { 'content-type': x.type, 'content-length': b.length, 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }); return res.end(b), true;
  }
  if (p === '/api/export/localdeck.json') return send(res, 200, exportForRepofolio(hub, { machine: config.export?.machine })), true;
  if (p === '/api/peers' && req.method === 'GET') return send(res, 200, hub.peerList ? hub.peerList() : Object.values(hub.peers)), true;
  if (p === '/api/peers/link' && req.method === 'POST') { // refusals are 409: a 401 would sign this page out
    if (config.demo) return send(res, 409, { error: 'not in demo mode', code: 'link_demo' }), true;
    const b = await body(req); const serve = hub.state.tailscale?.serve || []; const port = config.server.port; const secure = req.headers['x-forwarded-proto'] === 'https' || Object.keys(req.headers).some((k) => k.startsWith('tailscale-'));
    const mine = reachableUrl({ serve, port }) || reachableUrl({ host: req.headers.host, secure, serve, port });
    const r = await hub.links.link({ name: b.name ? String(b.name) : '', url: b.url, code: b.code ? String(b.code).slice(0, 40) : '', mine, actor });
    return send(res, r.ok ? 200 : 409, r.ok ? r : { error: r.code, code: r.code }), true;
  }
  if (p === '/api/peers/go' && config.demo) return send(res, 409, { error: 'not in demo mode', code: 'link_demo' }), true;
  // for the switcher: this computer and the ones it knows
  if (p === '/api/peers/here') { const serve = hub.state.tailscale?.serve || []; return send(res, 200, { name: config.ui?.name || hub.state.host || '', url: reachableUrl({ serve, port: config.server.port }) || reachableUrl({ host: req.headers.host, secure: req.headers['x-forwarded-proto'] === 'https', port: config.server.port }), peers: hub.peerList ? hub.peerList() : [] }), true; }
  if (p === '/api/peers/remove' && req.method === 'POST') { const b = await body(req); const left = (config.peers || []).filter((x) => x.name !== b.name); if (left.length === (config.peers || []).length) return send(res, 404, { error: 'unknown computer' }), true; saveConfig(config, { peers: left }); delete hub.peers[b.name]; hub.audit({ actor, action: 'unlink', ok: true, what: String(b.name).slice(0, 40) }); return send(res, 200, { ok: true }), true; }

  // ---- model library ----
  if (p === '/api/models' && req.method === 'GET') {
    if (!hub.models) await hub.refreshModels();
    return send(res, 200, hub.modelsWithFit()), true;
  }
  if (p === '/api/models/rescan' && req.method === 'POST') { await hub.refreshModels(); return send(res, 200, hub.modelsWithFit()), true; }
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
    const errors = validate(merge(config, patch));
    if (errors.length) return { status: 400, data: { error: errors.join('; ') } };
    saveConfig(config, patch);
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

  // run a project here to look at it
  if (p === '/api/projects/ways' && req.method === 'GET') {
    const pr = hub.projects.find((x) => x.id === url.searchParams.get('id')); if (!pr) return send(res, 404, { error: 'unknown project' }), true;
    const w = hub.demoWays ? hub.demoWays(pr) : path.resolve(pr.path).toLowerCase() === SELF ? [] : ways(pr.path); return send(res, 200, { ways: w.map(describe), preview: hub.previews.view(pr.id) }), true;
  }
  if (p === '/api/projects/preview' && req.method === 'POST') {
    const b = await body(req); const pr = hub.projects.find((x) => x.id === b.id); if (!pr) return send(res, 404, { error: 'unknown project' }), true;
    if (b.op === 'stop') { const r = await hub.previews.stop(pr.id); hub.audit({ actor, action: 'preview-stop', service: pr.name, ok: r.ok }); return send(res, r.ok ? 200 : 400, r), true; }
    if (b.op === 'share') { const self = hub.state.tailscale?.self || {}; const r = await hub.previews.share(pr.id, { ip: (self.ips || []).find((x) => /^100\./.test(x)), name: self.dnsName }); if (r.ok) hub.audit({ actor, action: 'preview-share', service: pr.name, ok: true }); return send(res, r.ok ? 200 : 400, r), true; }
    const r = hub.demoPreview ? hub.demoPreview(pr, b.way) : await hub.previews.start(pr.id, pr.path, b.way, { install: Boolean(b.install) }); hub.audit({ actor, action: 'preview', service: pr.name, ok: r.ok, message: r.message }); return send(res, r.ok ? 200 : 400, r), true;
  }

  // what is inside a project: folders one level at a time, README, languages, commands
  if (['/api/projects/inside', '/api/projects/folder'].includes(p) && req.method === 'GET') {
    const pr = hub.projects.find((x) => x.id === url.searchParams.get('id')); if (!pr) return send(res, 404, { error: 'unknown project' }), true; const at = url.searchParams.get('at') || '';
    const r = p.endsWith('/inside') ? await (hub.demoInside ? hub.demoInside(pr) : insideOf(pr)) : await (hub.demoFolder ? hub.demoFolder(pr, at) : folderOf(pr.path, at, { sizes: pr.size?.top })); return send(res, r ? 200 : 404, r || { error: 'no such folder' }), true;
  }
  // what it is, in the owner's own words ('' goes back to what the project says)
  if (p === '/api/projects/about' && req.method === 'POST') {
    const b = await body(req); const pr = hub.projects.find((x) => x.id === b.id); if (!pr) return send(res, 404, { error: 'unknown project' }), true; const patch = {}; if (b.text !== undefined) patch.projectAbout = { [pr.path]: String(b.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || null }; if (b.cover !== undefined) { if (!/^[a-z]{0,20}$/.test(b.cover)) return send(res, 400, { error: 'unknown cover' }), true; patch.projectCover = { [pr.path]: b.cover || null }; } if (!Object.keys(patch).length) return send(res, 200, { ok: true, about: pr.about }), true;
    const r = await apply(patch); if (r.status === 200) pr.about = hub.aboutOf(pr); return send(res, r.status, r.status === 200 ? { ok: true, about: pr.about } : r.data), true;
  }

  // to-dos, details and actions for one project
  if (p === '/api/projects/todos' && req.method === 'GET') return send(res, 200, { todos: hub.todos.all(hub.projects), local: isDirectLocal(req), platform: process.platform }), true;
  if ((p === '/api/projects/detail' && req.method === 'GET') || (['/api/projects/todo', '/api/projects/do'].includes(p) && req.method === 'POST')) {
    const b = req.method === 'POST' ? await body(req) : { id: url.searchParams.get('id') }; const pr = hub.projects.find((x) => x.id === b.id); const far = !pr && req.method === 'GET' && hub.fleet?.detail?.(b.id); if (far) return send(res, 200, far), true; if (!pr) return send(res, 404, { error: 'unknown project' }), true;
    if (p === '/api/projects/todo') { const r = hub.todos.change(pr.path, { op: b.op, id: b.item, text: b.text }); return send(res, r.ok ? 200 : 400, r), true; }
    if (p === '/api/projects/detail') { if (hub.demoDetail) return send(res, 200, hub.demoDetail(pr)), true; const [g, gh] = await Promise.all([gitDetail(pr.path), pr.git?.remote ? github(repoOf(pr.git.remote)) : null]); return send(res, 200, { ...g, github: gh }), true; }
    if (['folder', 'terminal'].includes(b.what)) { if (!isDirectLocal(req)) return send(res, 403, { error: 'only on the computer itself' }), true; return send(res, 200, config.demo ? { ok: true, message: 'demo' } : openHere(b.what, pr.path)), true; }
    if (!['push', 'pull'].includes(b.what) || !pr.git?.isRepo) return send(res, 400, { error: 'unknown action' }), true;
    const r = config.demo ? { ok: true, message: 'demo' } : await (b.what === 'push' ? push : pull)(pr.path);
    hub.audit({ actor, action: `git-${b.what}`, service: pr.name, ok: r.ok, message: r.message });
    if (r.ok) { if (hub.demoDid) hub.demoDid(pr, b.what); else await hub.refreshProjects().catch(() => {}); }
    return send(res, r.ok ? 200 : 500, r), true;
  }

  // move a project to another group on the projects page ('' goes back to automatic)
  if (p === '/api/projects/group' && req.method === 'POST') {
    const b = await body(req); const d = cleanPath(b.path); const pr = hub.projects.find((x) => path.resolve(x.path).toLowerCase() === d.toLowerCase());
    if (!pr) return send(res, 404, { error: 'unknown project' }), true;
    if (b.group && !['active', 'maintenance', 'none', 'done', 'paused', 'archived'].includes(b.group)) return send(res, 400, { error: 'unknown group' }), true;
    const r = await apply({ projectGroups: { [pr.path]: b.group || null } });
    return send(res, r.status, r.status === 200 ? { ok: true, groups: config.projectGroups || {} } : r.data), true;
  }

  // ---- refresh intervals ----
  if (p === '/api/refresh' && req.method === 'GET') return send(res, 200, hub.refreshInfo()), true;
  if (p === '/api/refresh' && req.method === 'POST') {
    const b = await body(req); const next = {};
    for (const [k, spec] of Object.entries(REFRESH)) {
      if (b.values?.[k] === '') { next[k] = null; continue; } // back to the default
      if (b.values?.[k] == null) continue;
      const v = Number(b.values[k]); if (!(v > 0)) return send(res, 400, { error: `${k} must be a positive number` }), true;
      next[k] = Math.min(spec.max, Math.max(spec.min, v));
    }
    const patch = { refresh: next };
    if (b.gpuDevice != null) patch.gpu = { device: Math.max(0, Number(b.gpuDevice) || 0) };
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

  // ---- VRAM report ----
  if (p === '/api/gpu/report' || p === '/api/gpu/report.csv') {
    const days = Math.min(90, Math.max(0.05, Number(url.searchParams.get('days')) || 7));
    const g = url.searchParams.get('gpu'); const gpu = g == null || g === '' ? null : Number(g);
    if (p === '/api/gpu/report') return send(res, 200, hub.usageReport({ days, gpu })), true;
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="localdeck-vram.csv"', 'cache-control': 'no-store' });
    res.end(usageCsv(hub.usage.read(Date.now() - days * 86400000, Date.now(), gpu))); return true;
  }
  if ((m = p.match(/^\/api\/services\/([a-z0-9-]+)\/use-seen-peak$/)) && req.method === 'POST') { const r = hub.applyPeak(m[1], actor); return send(res, r.ok ? 200 : 400, r), true; }
  if (p === '/api/gpu/plan' && req.method === 'POST') { const r = hub.changeGpuPlan(await body(req), actor); return send(res, r.ok ? 200 : 400, r), true; }
  if (p === '/api/gpu/fit') {
    const mb = Number(url.searchParams.get('mb')); if (!(mb > 0)) return send(res, 400, { error: 'need mb' }), true;
    const owner = url.searchParams.get('owner');
    return send(res, 200, fitModel({ source: 'mb', name: 'request', bytes: Math.max(0, mb - 1000) / 1.1 * 1048576 }, { scheduler: hub.scheduler, ctx: hub.gpuCtx(), measured: hub.measured, owner: hub.service(owner) ? owner : null })), true;
  }

  // ---- out of memory ----
  if (p === '/api/gpu/oom' && req.method === 'GET') return send(res, 200, hub.ooms), true;
  if ((m = p.match(/^\/api\/gpu\/oom\/([^/]+)\/(apply|dismiss)$/)) && req.method === 'POST') { const id = decodeURIComponent(m[1]); const r = m[2] === 'apply' ? hub.applyOomFix(id, actor) : hub.dismissOom(id); return send(res, r.ok ? 200 : 400, r), true; }

  // ---- settings LocalDeck proposes ----
  if (p === '/api/tips' && req.method === 'GET') return send(res, 200, hub.advisor.list), true;
  if (p === '/api/tips' && req.method === 'POST') { const b = await body(req); const key = String(b.key || ''); const r = b.no === true ? hub.dropTip(key) : hub.takeTip(key, { other: b.other === true, name: b.name, actor }); return send(res, r.ok ? 200 : 409, r), true; }

  // ---- modes ----
  if (p === '/api/modes' && req.method === 'GET') return send(res, 200, { modes: hub.modes(), active: hub.mode }), true;
  if (p === '/api/modes' && req.method === 'PUT') {
    const b = await body(req); if (!Array.isArray(b.modes)) return send(res, 400, { error: 'modes must be a list' }), true;
    const there = (o) => { const l = Object.entries(o && typeof o === 'object' ? o : {}).filter(([n, id]) => n && n.length <= 40 && /^[a-z0-9][a-z0-9-]*$/.test(id || '')).slice(0, 20); return l.length ? Object.fromEntries(l) : null; };
    const ids = (x) => [...new Set((Array.isArray(x) ? x : []).map(String))].slice(0, 50);
    const modes = b.modes.slice(0, 30).map((x) => ({ id: String(x.id || '').trim(), name: String(x.name || x.id || '').trim().slice(0, 40), unload: ids(x.unload), stop: ids(x.stop), start: ids(x.start), ...(x.holdFor ? { holdFor: String(x.holdFor), holdMin: Math.min(1440, Math.max(1, Math.round(Number(x.holdMin) || 120))) } : {}), ...(there(x.there) ? { there: there(x.there) } : {}) }));
    const r = await apply({ modes }); return send(res, r.status, r.status === 200 ? { modes: hub.modes(), active: hub.mode } : r.data), true;
  }
  if (p === '/api/modes/end' && req.method === 'POST') { const b = await body(req); const r = await hub.endMode({ restore: b.restore !== false, actor }); return send(res, r.blocked ? 409 : r.ok ? 200 : 500, r), true; }
  if ((m = p.match(/^\/api\/modes\/([a-z0-9-]+)\/start$/)) && req.method === 'POST') { const r = hub.startMode(m[1], { actor }); return send(res, r.blocked ? 409 : r.ok ? 202 : 404, r), true; }

  // ---- plugins ----
  if (p === '/api/plugins' && req.method === 'GET') return send(res, 200, hub.plugins.info()), true;
  if (p === '/api/plugins' && req.method === 'POST') {
    const b = await body(req); const patch = {};
    if (Array.isArray(b.disabled)) patch.plugins = { disabled: b.disabled.map(String).slice(0, 100) };
    if (patch.plugins) { const r = await apply(patch); if (r.status !== 200) return send(res, r.status, r.data), true; }
    await hub.plugins.load(); return send(res, 200, hub.plugins.info()), true;
  }

  // ---- config backups ----
  const useConfig = async (raw, what) => {
    const next = keepSecrets(raw, readRawConfig(config)); delete next.demo;
    let errors; try { errors = validate(merge(DEFAULTS, next)); } catch (e) { errors = [e.message]; }
    if (errors.length) return { status: 400, data: { error: errors.join('; ') } };
    writeConfig(config, next); hub.audit({ actor, action: 'config', what });
    hub.startTimers(); await hub.plugins.load(); await rebuildAssistant(); hub.runJob('projects'); setTimeout(() => hub.tick().catch(() => {}), 300);
    return { status: 200, data: { ok: true } };
  };
  if (p === '/api/backups' && req.method === 'GET') return send(res, 200, listBackups(config)), true;
  if (p === '/api/backups/export' && req.method === 'GET') return send(res, 200, redactConfig(config.demo ? { services: config.services, modes: config.modes } : readRawConfig(config)), { 'content-disposition': 'attachment; filename="localdeck-config.json"' }), true;
  if (p === '/api/backups/import' && req.method === 'POST') {
    const b = await body(req); if (config.demo) return send(res, 400, { error: 'not in demo mode' }), true;
    if (!b || typeof b !== 'object' || Array.isArray(b) || !Object.keys(b).some((k) => k in DEFAULTS)) return send(res, 400, { error: 'this is not a LocalDeck config' }), true;
    const r = await useConfig(b, 'import'); return send(res, r.status, r.data), true;
  }
  if ((m = p.match(/^\/api\/backups\/(\w+)(\/restore)?$/))) {
    const raw = readBackup(config, m[1]); if (!raw) return send(res, 404, { error: 'no such backup' }), true;
    if (!m[2] && req.method === 'GET') { const cur = readRawConfig(config); return send(res, 200, { changes: diffConfig(cur, keepSecrets(raw, cur)) }), true; }
    if (m[2] && req.method === 'POST') { const r = await useConfig(raw, `restore ${m[1]}`); return send(res, r.status, r.data), true; }
  }

  // ---- first-run setup ----
  if (p === '/api/setup' && req.method === 'GET') return send(res, 200, { needed: !config.setupDone && !config.services.length, ready: Boolean(hub.state.at), gpus: (hub.state.gpus || []).map((g) => ({ index: g.index, name: g.name, totalMB: g.totalMB })), sources: hub.projectSourcesInfo() }), true;
  if (p === '/api/setup' && req.method === 'POST') {
    const b = await body(req); const patch = { setupDone: true };
    if (Array.isArray(b.roots)) {
      const roots = b.roots.slice(0, 50).map((r) => ({ path: cleanPath(r.path), depth: Math.min(6, Math.max(1, Number(r.depth) || config.projectDepth || 3)) }));
      const bad = config.demo ? [] : roots.filter((r) => !isDirPath(r.path)); if (bad.length) return send(res, 400, { error: `not a folder: ${bad.map((r) => r.path).join(', ')}` }), true;
      patch.projectRoots = roots;
    }
    if (Array.isArray(b.services)) { const have = new Set(config.services.map((s) => s.id)); patch.services = [...config.services, ...b.services.slice(0, 60).map(cleanService).filter((s) => !have.has(s.id) && have.add(s.id))]; }
    const r = await apply(patch, () => { hub.runJob('projects'); setTimeout(() => hub.tick().catch(() => {}), 300); });
    return send(res, r.status, r.data), true;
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
      notify: { minLevel: config.notify.minLevel, channels: maskedChannels(config.notify.channels), types: channelTypes(), fields: channelFields() },
      digest: config.digest, portAlerts: config.computer?.portAlerts === true,
      ai: { provider: config.ai.provider, anthropic: { model: config.ai.anthropic?.model, effort: config.ai.anthropic?.effort }, openai: { model: config.ai.openai?.model, baseUrl: config.ai.openai?.baseUrl }, google: { model: config.ai.google?.model }, xai: { model: config.ai.xai?.model }, toolModel: config.ai.toolModel || '', ollama: { model: config.ai.ollama?.model, vramMB: config.ai.ollama?.vramMB } },
      peers: (config.peers || []).map((x) => { const p = hub.peers?.[x.name]; return { name: x.name, url: x.url, token: x.token ? mask(x.token) : '', tokenEnv: x.tokenEnv || '', linked: Boolean(x.linkKey), back: Boolean(x.linkKey) && Boolean(hub.links?.back(x, hub.config.refresh?.peersSec)), state: p ? { ok: p.ok, code: p.code || '', error: p.error || '', full: Boolean(p.full) } : null }; }),
      proxy: config.proxy, demo: Boolean(config.demo),
      ui: { theme: config.ui?.theme || 'violet', look: config.ui?.look || null, name: config.ui?.name || '', host: hub.state.host || '' },
      models: { dirs: (config.models?.dirs || []).map((d) => (typeof d === 'string' ? d : d.dir)), projectDirs: config.models?.projectDirs !== false },
      // read-only token for widgets, /metrics, the tray and phones (not the login token)
      read: { token: config.auth.readToken || '', port: config.server.port, url: reachableUrl({ host: req.headers.host, secure: req.headers['x-forwarded-proto'] === 'https', serve: hub.state.tailscale?.serve || [], port: config.server.port }) },
    }), true;
  }
  if (p === '/api/settings' && req.method === 'POST') {
    const b = await body(req); const patch = {};
    if (b.notify) patch.notify = { minLevel: ['info', 'warn', 'error'].includes(b.notify.minLevel) ? b.notify.minLevel : config.notify.minLevel, channels: unmaskChannels(b.notify.channels || [], config.notify.channels) };
    if (b.digest) patch.digest = { enabled: Boolean(b.digest.enabled), at: /^\d\d:\d\d$/.test(b.digest.at) ? b.digest.at : '08:30', useAi: Boolean(b.digest.useAi) };
    if (b.ai) {
      patch.ai = { provider: ['auto', 'anthropic', 'openai', 'google', 'xai', 'ollama', 'off', ...AGENTS.map((a) => `tool:${a.id}`)].includes(b.ai.provider) ? b.ai.provider : 'auto' };
      if (b.ai.anthropic) patch.ai.anthropic = { model: String(b.ai.anthropic.model || 'claude-opus-5-5'), effort: ['low', 'medium', 'high', 'xhigh', 'max'].includes(b.ai.anthropic.effort) ? b.ai.anthropic.effort : 'medium' };
      if (b.ai.openai) patch.ai.openai = { model: String(b.ai.openai.model || ''), baseUrl: String(b.ai.openai.baseUrl || 'https://api.openai.com/v1') };
      for (const k of ['google', 'xai']) if (b.ai[k]) patch.ai[k] = { model: String(b.ai[k].model || '').trim().slice(0, 80) }; if ('toolModel' in b.ai) patch.ai.toolModel = ['opus', 'sonnet', 'haiku'].includes(b.ai.toolModel) ? b.ai.toolModel : '';
      if (b.ai.ollama) patch.ai.ollama = { model: String(b.ai.ollama.model || ''), vramMB: Number(b.ai.ollama.vramMB) || 0 };
    }
    if (Array.isArray(b.peers)) patch.peers = b.peers.slice(0, 20).filter((x) => x.name && /^https?:\/\//.test(x.url)).map((x, i) => { const old = (config.peers || []).find((o) => o.name === x.name) || (config.peers || []).find((o) => o.url === x.url) || {}; const token = String(x.token || '').trim(); return { name: String(x.name).slice(0, 40), url: String(x.url).trim(), ...(old.mac ? { mac: old.mac } : {}), ...(old.linkKey ? { linkKey: old.linkKey } : {}), ...(old.watch === undefined ? {} : { watch: old.watch }), ...(x.tokenEnv ? { tokenEnv: String(x.tokenEnv) } : token ? { token: token.startsWith('••••') ? old.token : token } : {}) }; });
    if (b.proxy?.ollama || b.proxy?.llamaswap) {
      patch.proxy = {};
      if (b.proxy.ollama) patch.proxy.ollama = { ...config.proxy.ollama, enabled: Boolean(b.proxy.ollama.enabled), port: Number(b.proxy.ollama.port) || 11435, borrow: Boolean(b.proxy.ollama.borrow), lend: Boolean(b.proxy.ollama.lend) };
      if (b.proxy.llamaswap) {
        const l = b.proxy.llamaswap;
        patch.proxy.llamaswap = { ...config.proxy.llamaswap, enabled: Boolean(l.enabled), port: Number(l.port) || 8091, upstream: /^https?:\/\//.test(l.upstream || '') ? String(l.upstream).replace(/\/$/, '') : config.proxy.llamaswap.upstream, defaultMB: Number(l.defaultMB) || config.proxy.llamaswap.defaultMB };
      }
    }
    if (b.ui?.theme && ['violet', 'graphite'].includes(b.ui.theme)) patch.ui = { ...(config.demo ? config.ui : {}), theme: b.ui.theme };
    if (b.ui && 'look' in b.ui) patch.ui = { ...(config.demo ? config.ui : {}), ...patch.ui, look: cleanLook(b.ui.look) };
    if (b.repofolio && 'site' in b.repofolio) { let v = String(b.repofolio.site || '').trim().slice(0, 300); if (v && !/^https?:\/\//i.test(v)) v = `https://${v}`; if (v) try { new URL(v); } catch { return send(res, 400, { error: 'that is not a web address', code: 'fo_bad_addr' }), true; } patch.repofolio = { ...config.repofolio, site: v }; }
    if (b.ui && 'name' in b.ui) patch.ui = { ...(config.demo ? config.ui : {}), ...patch.ui, name: cleanName(b.ui.name) };
    const errors = validate({ ...config, ...patch });
    if (errors.length) return send(res, 400, { error: errors.join('; ') }), true;
    const running = (c) => JSON.stringify(['ollama', 'llamaswap'].map((k) => { const { borrow, lend, ...x } = c.proxy?.[k] || {}; return x; })); const was = running(config);
    saveConfig(config, patch);
    hub.audit({ actor, action: 'settings', keys: Object.keys(patch) });
    if (patch.ai) await rebuildAssistant(); if (patch.repofolio) await hub.runJob('repofolio');
    if (patch.peers) await hub.pollPeers().catch(() => {}); // the page shows at once whether it worked
    return send(res, 200, { ok: true, restartNeeded: Boolean(patch.proxy) && was !== running(config) }), true;
  }
  if (p === '/api/notify/test' && req.method === 'POST') {
    await hub.notify({ level: 'warn', key: 'test', state: String(Date.now()), force: true, title: 'LocalDeck test', body: 'If you can read this, notifications work.' });
    return send(res, 200, { ok: true }), true;
  }
  return false;
}
