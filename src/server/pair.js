// Signing in another device without typing the login token. A signed-in page
// asks for a pairing: a short code to type on another computer and a long key
// for the QR code. Either one signs in exactly one device, within three
// minutes. Only one pairing exists at a time, and too many wrong codes end it.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import os from 'node:os';

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // nothing that looks like something else
export const TTL_MS = 3 * 60000;
export const MAX_WRONG = 10;

const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Full-width letters from an input method, lower case, dashes and spaces are all fine.
export const cleanCode = (s) => String(s ?? '').slice(0, 200).normalize('NFKC').toUpperCase().replace(/[^0-9A-Z]/g, '');

export class PairBook {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.cur = null; }
  create() {
    let code = ''; for (let i = 0; i < 8; i++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    this.cur = { id: crypto.randomBytes(6).toString('hex'), code, key: crypto.randomBytes(18).toString('base64url'), until: this.now() + TTL_MS, wrong: 0, used: false };
    return { id: this.cur.id, code: `${code.slice(0, 4)}-${code.slice(4)}`, key: this.cur.key, expiresAt: new Date(this.cur.until).toISOString() };
  }
  get live() { return Boolean(this.cur) && !this.cur.used && this.now() < this.cur.until; }
  // For the page that asked: never repeats the code.
  status(id) {
    if (!this.cur || this.cur.id !== id) return { state: 'gone' };
    return { state: this.cur.used ? 'used' : this.live ? 'waiting' : 'expired' };
  }
  cancel(id) { if (this.cur?.id === id) this.cur = null; }
  claim({ code, key } = {}) {
    if (!this.live) return false;
    const ok = typeof key === 'string' && key ? same(key, this.cur.key) : same(cleanCode(code), this.cur.code);
    if (ok) { this.cur.used = true; return true; }
    if (++this.cur.wrong >= MAX_WRONG) this.cur.until = 0;
    return false;
  }
}

// The address another device can open: this page's own, unless that is only
// reachable on this computer; then the tailscale serve entry that leads here.
export function reachableUrl({ host = '', secure = false, serve = [], port }) {
  const name = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (name && !/^(localhost|127\.|::1$)/i.test(name)) return `${secure ? 'https' : 'http'}://${host}`;
  const e = serve.find((x) => new RegExp(`:${port}/?$`).test(x.proxy || '') && x.host);
  return e ? `https://${e.host}${e.httpsPort === 443 ? '' : `:${e.httpsPort}`}` : null;
}

// Direct loopback only: tailscale serve also connects from 127.0.0.1, but it
// adds forwarding / Tailscale-User headers, so those requests don't count.
export function isDirectLocal(req) {
  const a = req.socket.remoteAddress || '';
  const loop = a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  const forwarded = Object.keys(req.headers).some((k) => k === 'x-forwarded-for' || k === 'forwarded' || k.startsWith('tailscale-'));
  return loop && !forwarded;
}
// A name no web page elsewhere can point at this computer: a plain address, a
// name without a dot, or one of the kinds that only exist locally.
export function ownName(host) {
  const h = String(host || '').replace(/:\d+$/, '').toLowerCase(); if (!h) return true; // no browser leaves it out
  return h.startsWith('[') || /^\d+(\.\d+){3}$/.test(h) || !h.includes('.') || /\.(localhost|internal|local|ts\.net)$/.test(h);
}
// Sent by a web page of somebody else's that is open in a browser here. Such a
// request also comes from this computer, so the address alone proves nothing.
export function fromElsewhere(req) {
  if (!ownName(req.headers.host)) return true; const site = req.headers['sec-fetch-site']; if (site === 'cross-site') return true;
  const o = req.headers.origin; if (!o || o === 'null') return o === 'null'; try { const u = new URL(o); return /^https?:$/.test(u.protocol) && !ownName(u.host); } catch { return true; }
}
// The page is open on this computer itself, also when it came in through this
// computer's own tailnet address.
export function isHere(req, own = os.networkInterfaces) {
  if (isDirectLocal(req)) return true; const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); if (a !== '127.0.0.1' && a !== '::1') return false; const from = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return Boolean(from) && Object.values(own()).flat().some((x) => x && x.address === from);
}
// The name of the computer the page is open on: this one, a linked one, or ''
// for anything else, such as a phone.
const found = new Map(); // host of a linked computer -> its addresses, for ten minutes
export async function whereOpen(req, { name, peers = [], own, lookup = (h) => dns.lookup(h, { all: true }), now = Date.now() }) {
  if (isHere(req, own)) return name; const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); const from = ['127.0.0.1', '::1'].includes(a) ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : a; if (!from) return '';
  for (const p of peers) { if (!p.linkKey) continue; let host; try { host = new URL(p.url).hostname.replace(/^\[|\]$/g, ''); } catch { continue; } let e = found.get(host); if (!e || now - e.at > 600000) { e = { at: now, l: await lookup(host).then((l) => l.map((x) => x.address), () => []) }; found.set(host, e); } if (host === from || e.l.includes(from)) return p.name; }
  return '';
}
