// Config backups: every save keeps the previous file in <stateDir>/backups, so
// a bad edit is one click to undo. Backups hold the same secrets as the config
// itself and never leave this machine; exports are redacted.
import fs from 'node:fs';
import path from 'node:path';

export const KEEP = 30;
const NAME = /^config-(\d{8}T\d{9}Z)\.json$/;
const SECRET = /token|secret|password|apikey|webhook|headers|cookie|linkkey|^auth$/i;

export const backupDir = (cfg) => path.join(cfg.stateDir, 'backups');
const stamp = (d) => d.toISOString().replace(/[-:.]/g, '');
const toDate = (id) => new Date(id.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z$/, '$1-$2-$3T$4:$5:$6.$7Z'));

function names(dir) { try { return fs.readdirSync(dir).filter((n) => NAME.test(n)).sort(); } catch { return []; } }

// Copy the current config file aside, unless the newest backup is identical.
export function backupConfig(cfg, { now = new Date(), keep = KEEP } = {}) {
  if (!cfg.__file || !cfg.stateDir || !fs.existsSync(cfg.__file)) return null;
  const dir = backupDir(cfg); const text = fs.readFileSync(cfg.__file, 'utf8');
  const have = names(dir);
  if (have.length && fs.readFileSync(path.join(dir, have.at(-1)), 'utf8') === text) return null;
  fs.mkdirSync(dir, { recursive: true });
  let at = now; while (fs.existsSync(path.join(dir, `config-${stamp(at)}.json`))) at = new Date(at.getTime() + 1);
  fs.writeFileSync(path.join(dir, `config-${stamp(at)}.json`), text, { mode: 0o600 });
  for (const n of names(dir).slice(0, -keep)) fs.rmSync(path.join(dir, n), { force: true });
  return stamp(at);
}

export function listBackups(cfg) {
  const dir = backupDir(cfg);
  return names(dir).reverse().map((n) => { const id = n.match(NAME)[1]; return { id, at: toDate(id).toISOString(), bytes: fs.statSync(path.join(dir, n)).size }; });
}

export function readBackup(cfg, id) {
  if (!NAME.test(`config-${id}.json`)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(backupDir(cfg), `config-${id}.json`), 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// What restoring `to` over `from` would change, by name only (never values, which may be secrets).
export function diffConfig(from, to, prefix = '') {
  const out = [];
  for (const k of [...new Set([...Object.keys(from || {}), ...Object.keys(to || {})])].sort()) {
    const a = from?.[k]; const b = to?.[k]; const name = prefix ? `${prefix}.${k}` : k;
    if (same(a, b)) continue;
    if ((k === 'services' || k === 'modes') && !prefix) {
      const am = new Map((a || []).map((s) => [s.id, s])); const bm = new Map((b || []).map((s) => [s.id, s]));
      for (const id of new Set([...am.keys(), ...bm.keys()])) if (!same(am.get(id), bm.get(id))) out.push({ path: `${k}/${id}`, change: !am.has(id) ? 'added' : !bm.has(id) ? 'removed' : 'changed' });
      if (!out.some((x) => x.path.startsWith(`${k}/`))) out.push({ path: k, change: 'changed' });
    } else if (isObj(a) && isObj(b)) out.push(...diffConfig(a, b, name));
    else out.push({ path: name, change: a === undefined ? 'added' : b === undefined ? 'removed' : 'changed' });
  }
  return out;
}

// A copy safe to hand to someone else or keep in a repo: secrets removed.
export function redactConfig(v) {
  if (Array.isArray(v)) return v.map(redactConfig);
  if (!isObj(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (SECRET.test(k) && !/Env$/.test(k)) continue;
    out[k] = redactConfig(x);
  }
  // a notification channel's URL is itself the secret (Discord and other webhooks)
  if (typeof out.type === 'string' && typeof out.url === 'string' && !('startup' in out)) delete out.url;
  return out;
}

// Imported or restored configs keep this machine's login, address and any
// secret the file doesn't carry.
export function keepSecrets(next, current) {
  const out = { ...next, auth: current.auth, server: current.server };
  if (out.auth === undefined) delete out.auth;
  if (out.server === undefined) delete out.server;
  const fill = (list, cur, key) => (Array.isArray(list) ? list.map((x) => { const old = (cur || []).find((o) => key(o) === key(x)); return old ? { ...Object.fromEntries(Object.entries(old).filter(([k]) => SECRET.test(k) || k === 'url')), ...x } : x; }) : list);
  if (out.notify?.channels) out.notify = { ...out.notify, channels: fill(out.notify.channels, current.notify?.channels, (c) => `${c.type}|${c.topic || c.chatId || ''}`) };
  if (out.peers) out.peers = fill(out.peers, current.peers, (p) => p.name);
  if (out.services) out.services = fill(out.services, current.services, (s) => s.id);
  return out;
}
