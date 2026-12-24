// Two LocalDecks that trust each other. Linking takes one pairing code (or the
// login token, when it is already known here). After that each one holds a key
// of its own for the other. The key opens two things there: the status, and a
// one-time ticket that signs in a browser that switches over. So whoever has
// one computer can work on both. Login tokens are never exchanged, only a hash
// of the key is kept on the side that accepts it, and removing a computer from
// the list ends the key.
import crypto from 'node:crypto';

const KEY = /^ldp_[\w-]{20,80}$/;
const SAY = new Set(['pair_wrong', 'login_locked', 'link_self', 'link_bad', 'link_need_code', 'link_demo']); // what the other side may answer
export const TICKET_MS = 60000;
export const newKey = () => `ldp_${crypto.randomBytes(24).toString('base64url')}`;
export const hashKey = (k) => `sha256:${crypto.createHash('sha256').update(String(k)).digest('base64url')}`;
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// The linked computer a request comes from, or null.
export function peerOf(req, config) {
  const h = String(req.headers.authorization || ''); if (!h.startsWith('Bearer ldp_')) return null;
  const x = hashKey(h.slice(7)); return (config.peers || []).find((p) => p.linkKey && same(p.linkKey, x)) || null;
}

// Sign-ins for browsers that switch over: one use, one minute.
export class Tickets {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.all = new Map(); }
  make(who) { for (const [k, v] of this.all) if (v.until <= this.now()) this.all.delete(k); const k = crypto.randomBytes(18).toString('base64url'); this.all.set(k, { who, until: this.now() + TICKET_MS }); return k; }
  take(k) { const v = typeof k === 'string' ? this.all.get(k) : null; if (!v) return null; this.all.delete(k); return v.until > this.now() ? v.who : null; }
}

// "my-pc.tailnet.ts.net" is enough: https on a tailnet name, port 8800.
export function cleanUrl(v) {
  let s = String(v || '').trim(); if (!s) return null;
  const bare = !/^[a-z]+:\/\//i.test(s); if (bare) s = `${/^[^/:]+\.ts\.net(?=[:/]|$)/i.test(s) ? 'https' : 'http'}://${s}`;
  try { const u = new URL(s); if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null; return `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : bare ? ':8800' : ''}`; } catch { return null; }
}

export const cleanName = (v) => String(v || '').replace(/[\p{C}<>]/gu, '').trim().slice(0, 40);
// Its own name, unless that is taken; then the first part of its address.
export function nameFor(host, url, taken) {
  const used = new Set(taken.map((x) => String(x || '').toLowerCase())); const label = new URL(url).hostname.split('.')[0];
  for (const n of [cleanName(host), label, `${label}-2`, `${label}-3`]) if (n && !used.has(n.toLowerCase())) return n;
  return `${label}-${crypto.randomBytes(2).toString('hex')}`;
}

async function ask(url, path, { key, body, ms = 8000, fetchImpl = fetch } = {}) {
  let r;
  try { r = await fetchImpl(url + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-localdeck': '1', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(ms) }); } catch { return { code: 'link_silent' }; }
  const data = await r.json().catch(() => null);
  if (r.ok && data) return { data };
  return { code: SAY.has(data?.code) ? data.code : 'link_old' }; // something answers, but it does not know this request
}

export class Links {
  constructor({ config, save, name, poll = async () => {}, audit = () => {}, fetchImpl = fetch, wait = 5000 }) {
    Object.assign(this, { config, save, name, poll, audit, fetchImpl, wait }); this.tickets = new Tickets(); this.heard = new Map(); this.pending = new Set();
  }
  get list() { return this.config.peers || []; }
  tokenOf(p) { return p.tokenEnv ? process.env[p.tokenEnv] : p.token; }
  hear(p) { this.heard.set(p.name, Date.now()); }
  // Has the other one asked for our status lately? Then it lists this computer too.
  back(p, every = 15) { return Date.now() - (this.heard.get(p.name) || 0) < Math.max(60, every * 4) * 1000; }
  put(entry, old) {
    const rest = this.list.filter((p) => p !== old && p.url.replace(/\/+$/, '') !== entry.url);
    const at = old ? this.list.indexOf(old) : -1; const next = [...rest]; next.splice(at < 0 ? rest.length : Math.min(at, rest.length), 0, { ...entry, ...(old?.mac ? { mac: old.mac } : {}) });
    this.save(next);
  }

  // This side asks. `mine` is the address the other computer can open.
  async link({ name, url, code, mine, actor }) {
    const known = name ? this.list.find((p) => p.name === name) : null; const to = cleanUrl(known ? known.url : url);
    if (!to) return { code: 'link_bad_url' }; if (!mine) return { code: 'link_no_url' }; if (to === mine) return { code: 'link_self' };
    const old = known || this.list.find((p) => cleanUrl(p.url) === to); const token = code ? null : old && this.tokenOf(old);
    if (!code && !token) return { code: 'link_need_code' };
    const key = newKey(); this.pending.add(key);
    const r = await ask(to, '/api/peers/accept', { key: token, body: { code: code || undefined, name: this.name(), url: mine, key }, fetchImpl: this.fetchImpl }); this.pending.delete(key);
    if (r.code || !KEY.test(r.data.key || '')) return { code: r.code || 'link_old' };
    const entry = { name: old?.name || nameFor(r.data.name, to, [this.name(), ...this.list.map((p) => p.name)]), url: to, token: r.data.key, linkKey: hashKey(key) };
    this.heard.delete(entry.name); this.put(entry, old); this.audit({ actor, action: 'link', ok: true, what: entry.name });
    await this.poll().catch(() => {});
    for (let t = 0; t < this.wait && !this.heard.has(entry.name); t += 250) await new Promise((ok) => setTimeout(ok, 250));
    return { ok: true, name: entry.name, back: this.heard.has(entry.name) };
  }

  // The other side answers; the caller has checked the code or the token.
  accept({ name, url, key, from }) {
    if (this.pending.has(key)) return { code: 'link_self' };
    const to = cleanUrl(url); if (!to || !KEY.test(key || '')) return { code: 'link_bad' };
    const old = this.list.find((p) => cleanUrl(p.url) === to); const mine = newKey();
    const entry = { name: old?.name || nameFor(name, to, [this.name(), ...this.list.map((p) => p.name)]), url: to, token: key, linkKey: hashKey(mine) };
    this.heard.delete(entry.name); this.put(entry, old); this.audit({ actor: 'link', action: 'link', ok: true, what: entry.name, message: from });
    setTimeout(() => this.poll().catch(() => {}), 1200).unref(); // by then the other one has saved its side
    return { ok: true, name: this.name(), key: mine };
  }

  // Where a browser that switches to this computer should go.
  async go({ name, page }) {
    const p = this.list.find((x) => x.name === name); if (!p) return { code: 'link_gone' };
    const base = cleanUrl(p.url); const at = /^[a-z]{2,12}$/.test(page || '') ? page : ''; const plain = `${base}/${at ? `#${at}` : ''}`; const token = this.tokenOf(p);
    const r = token ? await ask(base, '/api/peers/ticket', { key: token, ms: 5000, fetchImpl: this.fetchImpl }) : {};
    if (r.code === 'link_silent') return { code: 'peer_silent' };
    return /^[\w-]{10,64}$/.test(r.data?.ticket || '') ? { ok: true, url: `${base}/#pair=${r.data.ticket}${at ? `/${at}` : ''}`, signedIn: true } : { ok: true, url: plain, signedIn: false };
  }
}
