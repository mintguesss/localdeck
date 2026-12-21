// Plugins: *.mjs files in <config folder>/plugins (or plugins.dir). A plugin
// can add notification channels, ways to unload a program, and alert rules:
//
//   export default {
//     name: 'my-plugin',
//     channels: [{ type: 'slack', fields: ['url'], async send(channel, msg) {} }],
//     unload: { 'my-app': { label: 'My app', port: 9000, http: { method: 'POST', path: '/free' } } },
//     alerts(state) { return [{ key: 'hot', level: 'warn', title: 'GPU is hot', body: '…' }]; },
//   };
//
// A plugin runs with LocalDeck's own rights, so only files the owner of this
// machine put in that folder are loaded; nothing can be installed over the API.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerChannel, unregisterChannel, channelTypes } from './notify/index.js';
import { PRESETS } from './gpu/unload.js';

export const pluginDir = (cfg) => path.resolve(cfg.plugins?.dir || path.join(cfg.__dir || '.', 'plugins'));
const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

export function checkPlugin(p) {
  if (!p || typeof p !== 'object') return 'no default export';
  if (!p.name || typeof p.name !== 'string') return 'name is missing';
  for (const c of p.channels || []) if (!ID.test(c?.type || '') || typeof c.send !== 'function') return `channel ${c?.type || '?'} needs a type and send()`;
  for (const [id, u] of Object.entries(p.unload || {})) if (!ID.test(id) || !(u?.http || u?.argv || typeof u?.run === 'function')) return `unload ${id} needs http, argv or run()`;
  if (p.alerts && typeof p.alerts !== 'function') return 'alerts must be a function';
  if (!p.channels?.length && !Object.keys(p.unload || {}).length && !p.alerts) return 'nothing in it: add channels, unload or alerts';
  return null;
}

export class Plugins {
  constructor(config, { logger = console } = {}) { this.config = config; this.logger = logger; this.list = []; this.owned = { channels: [], presets: [] }; }

  async load() {
    for (const t of this.owned.channels) unregisterChannel(t);
    for (const id of this.owned.presets) delete PRESETS[id];
    this.owned = { channels: [], presets: [] }; this.list = [];
    if (this.config.demo || this.config.plugins?.enabled === false) return this.list;
    const dir = pluginDir(this.config);
    let files = []; try { files = fs.readdirSync(dir).filter((f) => /\.m?js$/.test(f)).sort(); } catch { return this.list; }
    for (const file of files) {
      const full = path.join(dir, file); const e = { file, name: file, enabled: !(this.config.plugins?.disabled || []).includes(file), ok: false, error: null, adds: [] };
      this.list.push(e);
      if (!e.enabled) continue;
      try {
        const mod = await import(`${pathToFileURL(full).href}?v=${fs.statSync(full).mtimeMs}`); // a changed file is a new module
        const p = mod.default; const bad = checkPlugin(p); if (bad) throw new Error(bad);
        e.name = p.name; e.version = p.version || null;
        const clash = [...(p.channels || []).map((c) => c.type).filter((t) => channelTypes().includes(t)), ...Object.keys(p.unload || {}).filter((id) => PRESETS[id])];
        if (clash.length) throw new Error(`${clash.join(', ')} already exists`);
        for (const c of p.channels || []) { registerChannel({ fields: ['url'], ...c }); this.owned.channels.push(c.type); e.adds.push(`channel ${c.type}`); }
        for (const [id, u] of Object.entries(p.unload || {})) { PRESETS[id] = { label: id, ...u, plugin: p.name }; this.owned.presets.push(id); e.adds.push(`unload ${id}`); }
        if (p.alerts) { e.alerts = (s) => p.alerts(s); e.adds.push('alerts'); }
        e.ok = true;
      } catch (err) { e.error = String(err.message || err); this.logger.warn(`plugin ${file}: ${e.error}`); }
    }
    return this.list;
  }

  // Alert rules from plugins. One that throws is reported once and skipped.
  alerts(state) {
    const out = [];
    for (const e of this.list) {
      if (!e.ok || !e.alerts) continue;
      try {
        for (const a of e.alerts(state) || []) if (a?.key && a.title) out.push({ key: `plugin-${e.file}-${a.key}`, level: ['info', 'warn', 'error'].includes(a.level) ? a.level : 'warn', title: String(a.title), body: String(a.body || ''), after: a.after });
        e.error = null;
      } catch (err) { const m = `alerts: ${err.message}`; if (e.error !== m) this.logger.warn(`plugin ${e.file}: ${m}`); e.error = m; }
    }
    return out;
  }

  info() { return { dir: pluginDir(this.config), enabled: this.config.plugins?.enabled !== false, items: this.list.map(({ alerts, ...e }) => e) }; }
}
