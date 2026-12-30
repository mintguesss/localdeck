// The phones and tablets that LocalDeck is open on. A request that is signed in
// says which device it came from: by its address, by what its browser calls
// itself, and by its name on the tailnet. A page keeps one connection open for
// as long as it is looked at, so "open now" is that, not a guess.
import crypto from 'node:crypto';

const DAY = 86400000; export const KEEP = 7 * DAY; const LINGER = 40000; const ASK = 5 * 60000;

// phone, tablet, '' for a computer; a tablet that asks for the desktop page says it is a computer, but the tailnet knows better
export function kindOfDevice(ua, os = '') {
  const u = String(ua || ''); const o = String(os).toLowerCase(); if (o && !/^(android|ios|ipados)$/.test(o)) return ''; if (!/^Mozilla\//.test(u)) return '';
  if (/iPhone|iPod/.test(u) || (/Android/.test(u) && /Mobile/.test(u))) return 'phone'; if (/iPad|Android/.test(u)) return 'tablet'; return o ? 'tablet' : '';
}

export class Guests {
  constructor({ load = () => null, save = () => {}, now = Date.now, look = async () => null } = {}) { Object.assign(this, { save, now, look }); this.d = load() || {}; this.open = new Map(); this.names = null; this.askedAt = 0; this.savedAt = 0; this.asking = null; }
  // address -> { name, os } on the tailnet; asked again only for an address nobody knew
  async device(address) {
    if (!this.names?.has(address) && this.now() - this.askedAt > ASK) { this.askedAt = this.now(); this.asking = Promise.resolve(this.look()).then((m) => { if (m) this.names = m; }, () => {}).finally(() => { this.asking = null; }); }
    if (this.asking) await this.asking; return this.names?.get(address) || null;
  }
  // a signed-in request; it counts as open until its answer has ended
  async saw(address, ua, res) {
    if (!address || address === '127.0.0.1' || address === '::1' || !/^Mozilla\//.test(String(ua || ''))) return;
    this.open.set(address, (this.open.get(address) || 0) + 1); let over = false;
    res?.once?.('close', () => { over = true; const n = this.open.get(address) - 1; if (n > 0) this.open.set(address, n); else this.open.delete(address); if (this.d[address]) { this.d[address].at = this.now(); this.keep(); } }); if (!res) this.open.delete(address);
    const dev = await this.device(address); const kind = kindOfDevice(ua, dev?.os); if (!kind) return; const was = this.d[address];
    this.d[address] = { name: dev?.name || was?.name || '', kind: was?.kind === 'phone' && dev?.name === was.name ? 'phone' : kind, at: over && was ? Math.max(was.at, this.now()) : this.now() }; this.keep(!was);
  }
  keep(soon = false) { if (!soon && this.now() - this.savedAt < 60000) return; this.savedAt = this.now(); for (const [k, v] of Object.entries(this.d)) if (this.now() - v.at > KEEP) delete this.d[k]; this.save(this.d); }
  // [{ id, name, kind, now, at }], the ones that are open first; never the address
  list() {
    const out = new Map(); for (const [address, v] of Object.entries(this.d)) {
      const now = this.open.has(address) || this.now() - v.at < LINGER; const at = now ? this.now() : v.at; if (this.now() - at > KEEP) continue; const id = crypto.createHash('sha256').update(v.name || address).digest('hex').slice(0, 8);
      const x = out.get(id); if (!x || at > x.at) out.set(id, { id, name: v.name, kind: v.kind, now, at });
    }
    return [...out.values()].sort((a, b) => b.now - a.now || b.at - a.at).slice(0, 6);
  }
}
