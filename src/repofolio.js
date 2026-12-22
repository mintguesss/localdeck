// repofolio integration, both directions.
//
// In:  repofolio's inventory.json (written by `repofolio scan` / the nightly
//      Action) says, per GitHub repo, its status, deployments and whether
//      they answer, health issues, stars and the latest release. LocalDeck
//      joins that onto local projects by git remote.
// Out: /api/export/localdeck.json (and `localdeck export`) says which repos
//      run on this machine, as which services, how reliably, and which AI
//      providers each one uses: repofolio can show it on its private admin
//      page. No paths, ports, hostnames or tokens are included.
import fs from 'node:fs';
import path from 'node:path';

export function findInventory(config, projects) {
  if (config.repofolio?.inventory) return config.repofolio.inventory;
  for (const p of projects) {
    if (fs.existsSync(path.join(p.path, 'repofolio.config.yml'))) {
      const f = path.join(p.path, 'out', 'inventory.json');
      if (fs.existsSync(f)) return f;
    }
  }
  return null;
}

export async function loadInventory(src) {
  if (!src) return null;
  const text = /^https?:/.test(src) ? await (await fetch(src, { signal: AbortSignal.timeout(10000) })).text() : fs.readFileSync(src, 'utf8');
  const j = JSON.parse(text);
  return { source: /^https?:/.test(src) ? src : path.basename(path.dirname(path.dirname(src))) + '/out/inventory.json', generatedAt: j.generatedAt, repos: (j.repos || []).map(slim) };
}

// A repofolio site publishes projects.json (public repos only) every time it is
// rebuilt, so it is usually fresher than a scan done by hand on this machine.
export async function loadSite(url) {
  if (!url) return null;
  const j = await (await fetch(new URL('projects.json', url.endsWith('/') || url.endsWith('.json') ? url : `${url}/`), { signal: AbortSignal.timeout(10000) })).json();
  return { generatedAt: j.generatedAt, repos: (j.projects || []).filter((r) => r.repo).map((r) => ({ fullName: r.repo, name: r.name, status: r.status, stars: r.stars, archived: r.status === 'archived', category: r.category || null, summary: r.summary || '' })) };
}
// The newer one wins for what both know. Findings and uptime from an old scan
// are dropped after a week: they are more likely wrong than useful.
export function mergeSite(inv, site, { now = Date.now(), maxAgeMs = 7 * 86400000 } = {}) {
  const old = inv && now - Date.parse(inv.generatedAt) > maxAgeMs;
  const base = inv ? { ...inv, repos: inv.repos.map((r) => (old ? { ...r, deployments: [], health: [], release: null } : r)) } : null;
  if (!site || (inv && Date.parse(inv.generatedAt) >= Date.parse(site.generatedAt))) return base;
  const m = new Map((base?.repos || []).map((r) => [String(r.fullName).toLowerCase(), r]));
  for (const r of site.repos) { const k = r.fullName.toLowerCase(); m.set(k, { deployments: [], health: [], release: null, ...m.get(k), ...r }); }
  return { source: 'projects.json', generatedAt: site.generatedAt, repos: [...m.values()] };
}

function slim(r) {
  return {
    fullName: r.fullName, name: r.name, url: r.url, private: r.private, archived: r.archived, status: r.status, stars: r.stars, stale: r.stale,
    daysSincePush: r.daysSincePush, release: r.latestRelease?.tag || null,
    deployments: (r.deployments || []).map((d) => ({ name: d.name, url: d.url, ok: d.check ? d.check.ok : null })),
    health: (r.health || []).filter((h) => h.level !== 'info').map((h) => ({ level: h.level, message: h.message })),
  };
}

// owner/name from a remote URL (https or ssh form)
export function repoOf(remote) {
  const m = String(remote || '').match(/github\.com[:/]+([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

export function joinProjects(projects, inv) {
  if (!inv) return {};
  const byFull = new Map(inv.repos.map((r) => [String(r.fullName).toLowerCase(), r]));
  const out = {};
  for (const p of projects) {
    const full = repoOf(p.git?.remote);
    const r = full ? byFull.get(full) : null;
    if (r) out[p.id] = r;
  }
  return out;
}

export function exportForRepofolio(hub, { machine = 'local machine' } = {}) {
  const projects = hub.projects || [];
  const byDir = new Map(projects.map((p) => [p.path.toLowerCase(), p]));
  const repos = new Map();
  for (const s of hub.services) {
    const dir = (s.project || s.cwd) ? path.resolve(s.project || s.cwd).toLowerCase() : null;
    const p = dir ? byDir.get(dir) : null;
    const full = p ? repoOf(p.git?.remote) : null;
    if (!full) continue;
    if (!repos.has(full)) repos.set(full, { repo: full, services: [], ai: (hub.aiScan?.[p.path]?.providers || []).map((x) => x.id) });
    const st = hub.state.statuses?.[s.id] || {};
    repos.get(full).services.push({ id: s.id, name: s.name || s.id, up: Boolean(st.up), uptime24h: hub.uptimePct?.(s.id, 24) ?? null, uptime7d: hub.uptimePct?.(s.id, 168) ?? null, autostart: st.autostart?.enabled ?? null, gpu: Boolean(s.gpu) });
  }
  // repos that are cloned here but don't run as a service still get their AI providers
  for (const p of projects) {
    const full = repoOf(p.git?.remote); if (!full || repos.has(full)) continue;
    const ai = (hub.aiScan?.[p.path]?.providers || []).map((x) => x.id);
    if (ai.length) repos.set(full, { repo: full, services: [], ai });
  }
  return { tool: 'localdeck', version: 1, generatedAt: new Date().toISOString(), machine, repos: [...repos.values()] };
}
