// Notification channels are plugins: each one is { type, send(cfg, msg) }.
// Add a channel by dropping a module in this folder and registering it below,
// or at runtime with registerChannel().
import ntfy from './ntfy.js';
import telegram from './telegram.js';
import discord from './discord.js';
import webhook from './webhook.js';

const registry = new Map([ntfy, telegram, discord, webhook].map((c) => [c.type, c]));
export function registerChannel(plugin) { registry.set(plugin.type, plugin); }
export function unregisterChannel(type) { registry.delete(type); }
export function channelFields() { return Object.fromEntries([...registry.values()].filter((c) => c.fields).map((c) => [c.type, c.fields])); }
export function channelTypes() { return [...registry.keys()]; }

const LEVELS = { info: 0, warn: 1, error: 2 };

export function createNotifier(config, { log = () => {} } = {}) {
  const recent = new Map();
  return async function notify(msg) {
    const n = config.notify || {};
    if (!msg.force && (LEVELS[msg.level] ?? 0) < (LEVELS[n.minLevel] ?? 1)) return;
    const k = `${msg.key}|${msg.state || ''}`;
    if (recent.has(k) && Date.now() - recent.get(k) < 10 * 60000) return; // flap guard
    recent.set(k, Date.now());
    for (const ch of n.channels || []) {
      if (ch.enabled === false) continue;
      const plugin = registry.get(ch.type);
      if (!plugin) { log(`notify: unknown channel type ${ch.type}`); continue; }
      try { await plugin.send(ch, msg); } catch (e) { log(`notify ${ch.type}: ${e.message}`); }
    }
  };
}

export function secret(ch, field) {
  if (ch[`${field}Env`]) return process.env[ch[`${field}Env`]] || '';
  return ch[field] || '';
}

export function format(msg) {
  const tag = msg.state === 'resolved' ? '✅' : msg.level === 'error' ? '🔴' : msg.level === 'warn' ? '🟠' : 'ℹ️';
  return { title: `${tag} ${msg.title}`, text: msg.body || '' };
}
