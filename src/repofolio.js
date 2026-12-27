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
// Its links end up on a page, so only plain web addresses are taken.
export async function loadSite(url) {
  if (!url) return null;
  const file = new URL('projects.json', /\/$|\.json$/.test(url) ? url : `${url}/`); const r = await fetch(file, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`${file.host} answered ${r.status}`);
  return siteRows(await r.json(), new URL('.', file).href);
}
const web = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : ''); const words = (l, n, max) => (Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x).slice(0, n).map((x) => x.slice(0, max));
export function siteRows(j, root) {
  return { url: web(root), generatedAt: j.generatedAt, repos: (j.projects || []).filter((r) => r.repo).map((r) => {
    let sites = Array.isArray(r.deployments) ? r.deployments.filter((d) => web(d.url)).map((d) => ({ name: d.name || '', url: d.url, ok: typeof d.ok === 'boolean' ? d.ok : null, status: Number(d.status) || null })) : null;
    if (!sites?.length) { const live = (r.links || []).filter((l) => l.label === 'live' && web(l.url)); if (live.length) sites = live.map((l) => ({ name: 'live', url: l.url, ok: null, status: null })); }
    return { fullName: r.repo, name: r.name, status: r.status, stars: r.stars, archived: r.status === 'archived', category: r.category || null, summary: r.summary || '', about: String(r.brief?.about || '').slice(0, 600), on: true, page: web(root) && r.id ? `${root}#/p/${encodeURIComponent(r.id)}` : web(root), id: String(r.id || r.repo).slice(0, 120), image: web(r.image), code: web(r.codeUrl), stack: words(r.stack, 6, 30), features: words(r.brief?.features, 5, 200), updated: r.updated || null, featured: r.featured === true, ...(sites ? { deployments: sites } : {}), ...(typeof r.release === 'string' ? { release: r.release } : {}) };
  }) };
}
// Everything on the portfolio, for the page that shows it: also what is not on
// this computer. "local" is the project here, when there is one.
export function worksOf(site, projects = []) {
  const here = new Map(); for (const p of projects) { const k = repoOf(p.git?.remote); if (k && !here.has(k)) here.set(k, p.id); }
  return (site?.repos || []).map((r) => ({ id: r.id, name: r.name, fullName: r.fullName, category: r.category, status: r.status, stars: r.stars, summary: r.summary, about: r.about, features: r.features || [], stack: r.stack || [], updated: r.updated || null, featured: Boolean(r.featured), picture: Boolean(r.image), page: r.page, code: r.code || '', deployments: r.deployments || [], release: r.release || null, local: here.get(String(r.fullName).toLowerCase()) || null }));
}
// The address is asked for once: a computer without one takes it from a linked
// one that has it. Only from one that was given it, never what that one was lent
// itself. While the lender is off, what it said last still counts.
export async function lentSite({ linked = [], call, load, save }) {
  const kept = load(); const said = new Set(); let found = null;
  for (const p of linked) { const r = await Promise.resolve(call(p, '/api/repofolio')).catch(() => null); if (!r?.data) continue; said.add(p.name); const url = web(r.data.own ?? r.data.site); if (url) { found = { url, from: p.name }; break; } }
  if (!found && kept?.url && linked.some((p) => p.name === kept.from) && !said.has(kept.from)) found = kept;
  if (found?.url !== kept?.url || found?.from !== kept?.from) save(found); return found;
}
// The newer one wins for what both know. Findings and uptime from an old scan
// are dropped after a week: they are more likely wrong than useful. Whether a
// repo is on the portfolio, and what it says there, only the site knows.
export function mergeSite(inv, site, { now = Date.now(), maxAgeMs = 7 * 86400000 } = {}) {
  const old = inv && now - Date.parse(inv.generatedAt) > maxAgeMs;
  const base = inv ? { ...inv, repos: inv.repos.map((r) => (old ? { ...r, deployments: [], health: [], release: null } : r)) } : null;
  if (!site) return base;
  const scanned = Boolean(inv) && Date.parse(inv.generatedAt) >= Date.parse(site.generatedAt); const m = new Map((base?.repos || []).map((r) => [String(r.fullName).toLowerCase(), r]));
  for (const r of site.repos) { const k = r.fullName.toLowerCase(); const b = m.get(k); m.set(k, { deployments: [], health: [], release: null, ...(scanned ? { ...r, ...b } : { ...b, ...r }) }); }
  return { source: scanned ? base.source : 'projects.json', generatedAt: scanned ? base.generatedAt : site.generatedAt, site: site.url || '', siteAt: site.generatedAt, repos: [...m.values()] };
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
