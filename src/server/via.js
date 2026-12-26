// Showing a linked computer through this one: /at/<name>/… here is the page of
// the LocalDeck over there, files and API both, so the address (and an installed
// app) stays the same when you switch. Only linked computers, only for a browser
// that is signed in here. The session with the other one stays in this process;
// neither its cookie nor ours ever crosses over.
import http from 'node:http';
import https from 'node:https';
import { ask, cleanUrl } from '../link.js';

const THERE = ['accept', 'accept-language', 'content-type', 'x-localdeck', 'last-event-id', 'if-none-match', 'if-modified-since', 'accept-encoding'];
const BACK = ['content-type', 'content-length', 'content-disposition', 'content-security-policy', 'cache-control', 'etag', 'last-modified', 'x-accel-buffering', 'content-encoding', 'vary'];
const pick = (h, names) => Object.fromEntries(names.filter((n) => h[n] != null).map((n) => [n, h[n]]));
export const atPath = (name, page = '') => `/at/${encodeURIComponent(name)}/${/^[a-z]{2,12}$/.test(page) && page !== 'all' ? `#${page}` : ''}`;

export class Via {
  constructor({ connectMs = 8000 } = {}) { this.connectMs = connectMs; this.cookies = new Map(); this.coming = new Map(); } // key -> cookie of our session there, and the sign-in on its way

  // { cookie } or { code }. A page asks for many things at once: they share one sign-in.
  async session(peer, fresh = false) {
    const k = peer.token; if (!fresh && this.cookies.has(k)) return { cookie: this.cookies.get(k) };
    if (!this.coming.has(k)) this.coming.set(k, this.signIn(peer).finally(() => this.coming.delete(k))); return this.coming.get(k);
  }
  // Signs in over there with the pair's key.
  async signIn(peer) {
    this.cookies.delete(peer.token); const base = cleanUrl(peer.url);
    const r = await ask(base, '/api/peers/ticket', { key: peer.token, ms: 6000 }); if (r.code) return { code: r.code === 'link_silent' ? 'peer_silent' : r.code === 'link_need_code' ? 'peer_ended' : r.code };
    if (!r.data.via) return { code: 'link_old' };
    try {
      const c = await fetch(`${base}/api/pair/claim`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', 'x-localdeck': '1' }, body: JSON.stringify({ key: r.data.ticket }), signal: AbortSignal.timeout(6000) });
      const cookie = c.headers.getSetCookie().map((x) => x.split(';')[0]).find((x) => x.startsWith('ld_session=')); if (!c.ok || !cookie) return { code: 'peer_ended' };
      this.cookies.set(peer.token, cookie); return { cookie };
    } catch { return { code: 'peer_silent' }; }
  }

  open(peer, { method, path, headers, body }) {
    const u = new URL(cleanUrl(peer.url) + path); const lib = u.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
      const q = lib.request(u, { method, headers: { ...headers, ...(body?.length ? { 'content-length': body.length } : {}) } }, resolve); q.on('error', reject);
      const timer = setTimeout(() => q.destroy(new Error('no answer')), this.connectMs); q.on('socket', (s) => { if (!s.connecting) clearTimeout(timer); s.once(u.protocol === 'https:' ? 'secureConnect' : 'connect', () => clearTimeout(timer)); }); q.on('close', () => clearTimeout(timer));
      if (body?.length) q.write(body); q.end();
    });
  }

  // One question to the API over there: { status, data } or { code }.
  async call(peer, path, { method = 'GET', body, ms = 8000 } = {}) {
    for (const fresh of [false, true]) {
      const s = await this.session(peer, fresh); if (s.code) return { code: s.code };
      try {
        const r = await fetch(cleanUrl(peer.url) + path, { method, redirect: 'manual', headers: { cookie: s.cookie, 'x-localdeck': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
        if (r.status === 401) { if (!fresh) continue; return { code: 'peer_ended' }; }
        const data = await r.json().catch(() => null); return r.ok ? { status: r.status, data } : { status: r.status, code: data?.code || '', error: data?.message || data?.error || `HTTP ${r.status}`, ...(Array.isArray(data?.files) ? { files: data.files } : {}) };
      } catch { return { code: 'peer_silent' }; }
    }
  }

  // A piece of a file, there or back: { ok, status, body } or { code }.
  async piece(peer, path, { body = null, ms = 90000 } = {}) {
    for (const fresh of [false, true]) {
      const s = await this.session(peer, fresh); if (s.code) return { code: s.code };
      try {
        const r = await fetch(cleanUrl(peer.url) + path, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: s.cookie, 'x-localdeck': '1', ...(body ? { 'content-type': 'application/octet-stream' } : {}) }, body: body || undefined, signal: AbortSignal.timeout(ms) });
        if (r.status === 401) { if (!fresh) continue; return { code: 'peer_ended' }; } const b = Buffer.from(await r.arrayBuffer()); return { ok: r.ok, status: r.status, body: b, ...(r.ok ? {} : { code: r.status === 404 ? 'gone' : 'failed' }) };
      } catch { return { code: 'peer_silent' }; }
    }
  }

  // fail(code): what to answer when the other one cannot be shown.
  async show(req, res, peer, path, body, fail) {
    for (const fresh of [false, true]) {
      const s = await this.session(peer, fresh); if (s.code) return fail(s.code);
      let r; try { r = await this.open(peer, { method: req.method, path, headers: { ...pick(req.headers, THERE), cookie: s.cookie }, body }); } catch { return fail('peer_silent'); }
      if (r.statusCode === 401) { r.resume(); if (!fresh) continue; return fail('peer_ended'); } // its login changed: sign in once more
      res.writeHead(r.statusCode, pick(r.headers, BACK)); r.pipe(res); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); return;
    }
  }
}
