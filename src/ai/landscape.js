// The wider AI picture for the AI page: which models are current, on their way
// out or gone (from the vendors' public lists; GPT, Gemini and Grok are in
// lifecycle.js), whether the providers are having trouble, and which AI tools
// and MCP servers this computer has.
// Only names are read from tool settings, never keys, commands or addresses.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundled, judge, readLists } from './lifecycle.js';

// ---------- Claude models ----------
const LIST = 'https://platform.claude.com/docs/en/about-claude/model-deprecations.md';
// used until the list has been read once: [id, state, retirement date or null]
const BUNDLED = { at: '2026-12-23T00:00:00.000Z', models: [
  ['claude-fable-5-2', 'active'], ['claude-fable-5-1', 'active'], ['claude-fable-5', 'active'], ['claude-opus-5-6', 'active'], ['claude-opus-5-5', 'active'], ['claude-opus-5', 'active'], ['claude-opus-4-8', 'active'], ['claude-opus-4-7', 'active'], ['claude-opus-4-6', 'active'],
  ['claude-opus-4-5-20251101', 'deprecated', '2027-01-22'], ['claude-opus-4-1-20250805', 'retired', '2026-08-05'], ['claude-opus-4-20250514', 'retired', '2026-06-15'], ['claude-sonnet-5-6', 'active'], ['claude-sonnet-5-5', 'active'], ['claude-sonnet-5', 'active'], ['claude-sonnet-4-6', 'active'],
  ['claude-sonnet-4-5-20250929', 'retired', '2026-11-30'], ['claude-sonnet-4-20250514', 'retired', '2026-06-15'], ['claude-3-7-sonnet-20250219', 'retired', '2026-02-19'], ['claude-haiku-5-5', 'active'], ['claude-haiku-4-5-20251001', 'active'], ['claude-3-5-haiku-20241022', 'retired', '2026-02-19'], ['claude-3-haiku-20240307', 'retired', '2026-04-20'],
].map(([id, state, date = null]) => ({ id, state, date })) };

export function parseList(md) {
  const out = [];
  for (const l of md.split(/\r?\n/)) {
    const c = l.split('|').map((x) => x.trim().replace(/`/g, '')); if (c.length < 6 || !/^claude-[\w.-]+$/.test(c[1]) || !/^(Active|Legacy|Deprecated|Retired)$/i.test(c[2])) continue;
    const d = /^not sooner/i.test(c[4]) ? NaN : Date.parse(`${c[4]} UTC`); out.push({ id: c[1], state: c[2].toLowerCase(), date: Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : null });
  }
  return out;
}
const family = (id) => id.match(/(fable|mythos|opus|sonnet|haiku)/)?.[1] || null;
const version = (id) => { const s = id.replace(/-\d{6,}$/, ''); const m = s.match(/(\d+)(?:-(\d{1,2}))?(?:-(?:fable|mythos|opus|sonnet|haiku))?$/) || s.match(/claude-(\d+)(?:-(\d{1,2}))?-/); return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0; };

// { state: 'current' | 'newer' | 'deprecated' | 'retired', to, date } or null for a model the list doesn't know
export function verdict(id, list) {
  const bare = id.replace(/-(latest|\d{6,})$/, ''); const m = list.find((x) => x.id === id) || list.find((x) => x.id.replace(/-\d{6,}$/, '') === bare); if (!m) return null;
  const f = family(id); const best = list.filter((x) => family(x.id) === f && x.state === 'active').sort((a, b) => version(b.id) - version(a.id))[0]; const to = best && version(best.id) > version(id) ? best.id : null;
  return m.state === 'retired' || m.state === 'deprecated' ? { state: m.state, to: best?.id || null, date: m.date } : { state: to ? 'newer' : 'current', to, date: null };
}

// ---------- are the providers up? ----------
const STATUS = [['anthropic', 'https://status.claude.com'], ['openai', 'https://status.openai.com'], ['groq', 'https://groqstatus.com'], ['mistral', 'https://status.mistral.ai']];
// xAI only has a feed of incidents, Google Cloud a list of them: something is wrong while one is open
export function feedStatus(xml) {
  const open = [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]).filter((i) => !/<category>resolved<\/category>|Status: RESOLVED/i.test(i) && /\[(Grok API|API|Grok Build)/i.test(i)); if (!/<channel>/.test(xml)) return null; if (!open.length) return { level: 'none', text: '' };
  const bad = open.some((i) => /Severity: (critical|major|outage)|<category>(critical|major|outage)<\/category>/i.test(i)); return { level: bad ? 'major' : 'minor', text: (open[0].match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').slice(0, 120) };
}
export function cloudStatus(list) {
  if (!Array.isArray(list)) return null; const open = list.filter((x) => !x.end && [...(x.affected_products || []), { title: x.service_name || '' }].some((p) => /gemini|vertex ai/i.test(p.title || ''))); if (!open.length) return { level: 'none', text: '' };
  return { level: open.some((x) => x.status_impact === 'SERVICE_OUTAGE' || x.severity === 'high') ? 'major' : 'minor', text: String(open[0].external_desc || '').replace(/\s+/g, ' ').slice(0, 120) };
}
const OTHER = [['xai', 'https://status.x.ai', 'https://status.x.ai/feed.xml', async (r) => feedStatus(await r.text())], ['google', 'https://status.cloud.google.com', 'https://status.cloud.google.com/incidents.json', async (r) => cloudStatus(await r.json())]];
const ORDER = ['anthropic', 'openai', 'google', 'xai', 'groq', 'mistral'];

// ---------- AI tools on this computer ----------
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const toml = (f) => { try { return [...fs.readFileSync(f, 'utf8').matchAll(/^\s*\[mcp_servers\.(?:"([\w. -]+)"|([\w-]+))\]/gm)].map((m) => m[1] || m[2]); } catch { return []; } };
const keys = (o) => Object.keys(o || {}).filter((k) => /^[\w@/. :-]{1,60}$/.test(k));
export function tools({ home = os.homedir(), env = process.env, platform = process.platform } = {}) {
  const at = (...p) => path.join(home, ...p); const has = (...p) => fs.existsSync(at(...p)); const roaming = platform === 'win32' ? env.APPDATA || at('AppData', 'Roaming') : platform === 'darwin' ? at('Library', 'Application Support') : at('.config');
  const desktop = path.join(roaming, 'Claude', 'claude_desktop_config.json');
  return [
    { id: 'claude-code', name: 'Claude Code', on: has('.claude'), mcp: () => keys(json(at('.claude.json'))?.mcpServers) }, { id: 'claude-desktop', name: 'Claude Desktop', on: fs.existsSync(path.join(roaming, 'Claude')), mcp: () => keys(json(desktop)?.mcpServers) },
    { id: 'codex', name: 'Codex', on: has('.codex'), mcp: () => toml(at('.codex', 'config.toml')) }, { id: 'grok', name: 'Grok Build', on: has('.grok'), mcp: () => toml(at('.grok', 'config.toml')) },
    { id: 'antigravity', name: 'Antigravity', on: has('.gemini', 'antigravity') || has('.gemini', 'antigravity-cli') || has('.gemini', 'config', 'mcp_config.json'), mcp: () => keys(json(at('.gemini', 'config', 'mcp_config.json'))?.mcpServers) }, { id: 'gemini-cli', name: 'Gemini CLI', on: has('.gemini', 'settings.json'), mcp: () => keys(json(at('.gemini', 'settings.json'))?.mcpServers) },
    { id: 'copilot', name: 'GitHub Copilot', on: has('.copilot'), mcp: () => keys(json(at('.copilot', 'mcp-config.json'))?.mcpServers) }, { id: 'cursor', name: 'Cursor', on: has('.cursor'), mcp: () => keys(json(at('.cursor', 'mcp.json'))?.mcpServers) },
    { id: 'windsurf', name: 'Windsurf', on: has('.codeium', 'windsurf'), mcp: () => keys(json(at('.codeium', 'windsurf', 'mcp_config.json'))?.mcpServers) }, { id: 'lmstudio', name: 'LM Studio', on: has('.lmstudio'), mcp: () => keys(json(at('.lmstudio', 'mcp.json'))?.mcpServers) },
  ].filter((x) => x.on).map(({ id, name, mcp }) => ({ id, name, mcp: mcp() }));
}

export class Landscape {
  constructor({ load = () => null, save = () => {}, loadOther = () => null, saveOther = () => {}, fetchImpl = fetch, demo = false } = {}) { const o = loadOther(); this.other = o?.lists?.openai?.length ? o : bundled(); this.saveOther = saveOther; this.triedOther = 0; this.fetch = fetchImpl; this.save = save; this.demo = demo; const l = load(); this.list = l?.models?.length ? l : BUNDLED; this.status = { at: 0, list: demo ? [['anthropic', 'none'], ['openai', 'none'], ['google', 'none'], ['xai', 'minor']].map(([id, level]) => ({ id, level, url: '#ai/use', text: '' })) : [] }; this.tried = 0; }
  // what the vendor says about a model a project uses
  verdict(provider, id, now = new Date()) { return provider === 'anthropic' ? verdict(id, this.list.models) : judge(id, this.other.lists[provider], now); }
  // once a week, and only when someone looks at the page
  async refresh(now = Date.now()) {
    if (this.demo) return; const jobs = [];
    if (now - Date.parse(this.list.at) > 7 * 86400000 && now - this.tried > 3600000) { this.tried = now; jobs.push(this.fetch(LIST, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.text() : '')).then((t) => { const m = parseList(t); if (m.length > 5) { this.list = { at: new Date(now).toISOString(), models: m }; this.save(this.list); } })); }
    if (now - Date.parse(this.other.at) > 7 * 86400000 && now - this.triedOther > 3600000) { this.triedOther = now; jobs.push(readLists(this.fetch, this.other.lists).then((l) => { if (l) { this.other = { at: new Date(now).toISOString(), lists: l }; this.saveOther(this.other); } })); }
    if (now - this.status.at > 300000) jobs.push(Promise.all([...OTHER.map(async ([id, url, from, read]) => { try { const r = await this.fetch(from, { signal: AbortSignal.timeout(6000) }); const s = r.ok ? await read(r) : null; return s && { id, url, ...s }; } catch { return null; } }), ...STATUS.map(async ([id, url]) => { try { const j = await (await this.fetch(`${url}/api/v2/status.json`, { signal: AbortSignal.timeout(6000) })).json(); return { id, url, level: String(j.status.indicator || 'none'), text: String(j.status.description || '').slice(0, 120) }; } catch { return null; } })]).then((l) => { this.status = { at: now, list: l.filter(Boolean).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)) }; }));
    await Promise.allSettled(jobs);
  }
}
