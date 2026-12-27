// The pictures of the portfolio. The page never asks another website for
// anything, so this computer fetches each picture once and keeps it. Only plain
// pictures from public addresses, and only up to a size a screenshot has.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']); // no SVG: that is a page, not a picture
const DAY = 86400000; const MAX = 6e6; const KEEP = 120;

// A public https address; or one on the portfolio's own site, wherever that is.
export function mayFetch(u, root) {
  let x; try { x = new URL(u); } catch { return false; } if (x.username || x.password) return false;
  try { if (root && x.origin === new URL(root).origin && /^https?:$/.test(x.protocol)) return true; } catch { /* no site */ }
  const h = x.hostname; return x.protocol === 'https:' && !x.port && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(h) && !/(^|\.)(localhost|local|internal|lan|home|ts\.net)$/i.test(h);
}

export class Pictures {
  constructor({ dir, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), logger = console }) { Object.assign(this, { dir, fetchImpl, now, logger }); this.coming = new Map(); this.failed = new Map(); }
  at(url) { return path.join(this.dir, crypto.createHash('sha256').update(url).digest('hex').slice(0, 32)); }
  kept(url) { try { const f = this.at(url); const m = JSON.parse(fs.readFileSync(`${f}.json`, 'utf8')); return TYPES.has(m.type) && fs.existsSync(f) ? { file: f, type: m.type, at: m.at } : null; } catch { return null; } }

  // { file, type } or null. An old one is better than none when the site does not answer.
  async get(url, root) {
    if (!mayFetch(url, root)) return null; const had = this.kept(url); if (had && this.now() - had.at < 7 * DAY) return had;
    if (this.now() - (this.failed.get(url) || 0) < 600000) return had;
    if (!this.coming.has(url)) this.coming.set(url, this.fetch(url, root).catch((e) => { this.failed.set(url, this.now()); this.logger.warn(`portfolio picture: ${e.message}`); return null; }).finally(() => this.coming.delete(url)));
    return await this.coming.get(url) || had;
  }
  async fetch(url, root) {
    let at = url; let r; const signal = AbortSignal.timeout(15000);
    for (let i = 0; i < 4; i++) { r = await this.fetchImpl(at, { redirect: 'manual', signal }); const to = r.status >= 300 && r.status < 400 && r.headers.get('location'); if (!to) break; at = new URL(to, at).href; if (!mayFetch(at, root)) throw new Error('sent on to an address that is not public'); }
    const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(); if (!r.ok) throw new Error(`${new URL(at).host} answered ${r.status}`); if (!TYPES.has(type)) throw new Error(`${type || 'something unknown'} is not a picture`);
    const parts = []; let n = 0; for await (const b of r.body) { n += b.length; if (n > MAX) throw new Error('too large'); parts.push(b); }
    fs.mkdirSync(this.dir, { recursive: true }); const f = this.at(url); fs.writeFileSync(f, Buffer.concat(parts)); fs.writeFileSync(`${f}.json`, JSON.stringify({ type, at: this.now() })); this.failed.delete(url); this.tidy(); return { file: f, type, at: this.now() };
  }
  tidy() { try { const l = fs.readdirSync(this.dir).filter((n) => /^[0-9a-f]{32}$/.test(n)).map((n) => ({ n, t: fs.statSync(path.join(this.dir, n)).mtimeMs })).sort((a, b) => b.t - a.t); for (const { n } of l.slice(KEEP)) for (const e of ['', '.json']) fs.rmSync(path.join(this.dir, n + e), { force: true }); } catch { /* next time */ } }
}
