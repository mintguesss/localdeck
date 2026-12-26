// Files sent from one computer to another. Each computer keeps one folder for
// them (Downloads/LocalDeck unless told otherwise), and what lies in it can be
// seen and fetched from every linked computer. A file travels in pieces, so
// after a lost connection it goes on where it stopped; it only gets its name
// once all of it is there. Nothing is written over, and removing one puts it in
// the recycle bin.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GB = 1024 ** 3; const DAY = 86400000; const PART = /^[0-9a-f]{12}\.ldpart$/;
export const PIECE = 8 * 1048576; export const SPARE = GB; // left free on the disk, whatever happens
const no = (code, more = {}) => ({ ok: false, code, message: code, ...more });
export const defaultDir = () => { const d = path.join(os.homedir(), 'Downloads'); return path.join(fs.existsSync(d) ? d : os.homedir(), 'LocalDeck'); };

// A name that every system takes and that cannot leave the folder. Marks that
// turn the direction of writing around go too: they can hide what a file is.
export function cleanName(x) {
  let s = String(x || '').normalize('NFC').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[<>:"|?*]/g, '_').replace(/[. ]+$/, '').trim();
  if (!s) return ''; if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) || PART.test(s)) s = `_${s}`; let ext = path.extname(s); if (Buffer.byteLength(ext) > 30) ext = ''; let base = s.slice(0, s.length - ext.length);
  while (Buffer.byteLength(base + ext) > 200) base = [...base].slice(0, -1).join(''); return base.trimEnd() + ext;
}
// "report.pdf", "report (2).pdf", … whichever is still free
export function freeName(dir, name) { const ext = path.extname(name); const base = name.slice(0, name.length - ext.length); for (let i = 1; ; i++) { const n = i === 1 ? name : `${base} (${i})${ext}`; if (!fs.existsSync(path.join(dir, n))) return n; } }

export class Share {
  constructor({ config = {}, load = () => null, save = () => {}, trash = async () => [], onCome = () => {}, room = (d) => { const s = fs.statfsSync(d); return s.bavail * s.bsize; }, now = Date.now, logger = console } = {}) {
    Object.assign(this, { config, trash, onCome, room, now, logger }); const d = load() || {}; this.open = new Map((d.open || []).map((e) => [e.id, e])); this.notes = d.notes || {}; this.save = () => save({ open: [...this.open.values()].map(({ busy, ...e }) => e), notes: this.notes });
  }
  get on() { return this.config.share?.enabled !== false; }
  get dir() { return this.config.share?.dir || defaultDir(); }
  get maxBytes() { return Math.min(2048, Math.max(0.001, Number(this.config.share?.maxGB) || 50)) * GB; }
  part(e) { return path.join(e.dir, `${e.id}.ldpart`); }
  has(e) { try { return fs.statSync(this.part(e)).size; } catch { return -1; } }
  left(d = this.dir) { let x = d; for (;;) { try { return this.room(x); } catch { const up = path.dirname(x); if (up === x) return null; x = up; } } }

  // ---------- coming in ----------
  // mark: what the sender knows this file by, to go on with it after a break
  begin({ name, size, mark = '', from = '' }) {
    if (!this.on) return no('off'); const n = cleanName(name); const bytes = Number(size); if (!n || !Number.isSafeInteger(bytes) || bytes < 0) return no('bad'); if (bytes > this.maxBytes) return no('too-big', { max: this.maxBytes }); const m = String(mark).slice(0, 400);
    for (const e of this.open.values()) if (m && e.mark === m && e.size === bytes && e.dir === this.dir) { const at = this.has(e); if (at >= 0) return { ok: true, id: e.id, at, piece: PIECE }; this.open.delete(e.id); }
    if (this.open.size >= 200) return no('many'); try { fs.mkdirSync(this.dir, { recursive: true }); } catch { return no('folder', { dir: this.dir }); } const left = this.left(); if (left != null && left - bytes < SPARE) return no('full', { left });
    const e = { id: crypto.randomBytes(6).toString('hex'), name: n, size: bytes, mark: m, from: String(from).slice(0, 60), dir: this.dir, at: this.now() }; try { fs.writeFileSync(this.part(e), '', { flag: 'wx' }); } catch { return no('folder', { dir: this.dir }); }
    this.open.set(e.id, e); this.save(); return bytes ? { ok: true, id: e.id, at: 0, piece: PIECE } : this.finish(e);
  }
  // The next piece, from exactly where the file ends so far.
  async add(id, at, bytes) {
    const e = this.open.get(id); if (!e) return no('gone'); if (e.busy) return no('busy'); e.busy = true;
    try {
      const have = this.has(e); if (have < 0) { this.open.delete(id); this.save(); return no('gone'); } if (at !== have) return no('place', { at: have }); if (!bytes.length || have + bytes.length > e.size) return no('bad');
      try { await fs.promises.appendFile(this.part(e), bytes); } catch (err) { await fs.promises.truncate(this.part(e), have).catch(() => {}); return no(err.code === 'ENOSPC' ? 'full' : 'folder', { dir: e.dir }); }
      return have + bytes.length === e.size ? this.finish(e) : { ok: true, id, at: have + bytes.length };
    } finally { e.busy = false; }
  }
  finish(e) {
    const name = freeName(e.dir, e.name); fs.renameSync(this.part(e), path.join(e.dir, name)); this.open.delete(e.id); this.notes[name] = { from: e.from, at: this.now() }; const old = Object.entries(this.notes).sort((a, b) => b[1].at - a[1].at).slice(400); for (const [k] of old) delete this.notes[k];
    this.save(); this.onCome({ name, from: e.from, size: e.size }); return { ok: true, id: e.id, at: e.size, done: true, name };
  }
  drop(id) { const e = this.open.get(id); if (!e) return no('gone'); fs.rmSync(this.part(e), { force: true }); this.open.delete(id); this.save(); return { ok: true }; }
  // halves nobody came back for
  tidy() { for (const e of [...this.open.values()]) if (this.now() - e.at > 7 * DAY && !e.busy) this.drop(e.id); }

  // ---------- what is in the folder ----------
  list(max = 100) {
    const dir = this.dir; let l = []; try { l = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && !PART.test(d.name) && !/^(desktop\.ini|thumbs\.db|\.ds_store)$/i.test(d.name)); } catch { /* not made yet */ }
    const files = l.map((d) => { try { const s = fs.statSync(path.join(dir, d.name)); const n = this.notes[d.name]; return { name: d.name, size: s.size, at: n?.at || Math.round(s.mtimeMs), from: n?.from || '' }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.at - a.at);
    return { on: this.on, dir, left: this.left(), maxBytes: this.maxBytes, n: files.length, bytes: files.reduce((a, f) => a + f.size, 0), files: files.slice(0, max), coming: [...this.open.values()].map((e) => ({ id: e.id, name: e.name, size: e.size, from: e.from, at: Math.max(0, this.has(e)) })) };
  }
  // Only a plain file that lies in the folder itself.
  file(name) { const n = String(name || ''); if (!n || n !== path.basename(n) || /[\\/]/.test(n) || PART.test(n)) return null; const f = path.join(this.dir, n); try { const s = fs.lstatSync(f); return s.isFile() ? { path: f, name: n, size: s.size, mtime: Math.round(s.mtimeMs) } : null; } catch { return null; } }
  async read(name, at, n = PIECE) { const f = this.file(name); if (!f) return null; const h = await fs.promises.open(f.path, 'r'); try { const b = Buffer.alloc(Math.max(0, Math.min(n, PIECE, f.size - at))); const { bytesRead } = await h.read(b, 0, b.length, at); return b.subarray(0, bytesRead); } finally { await h.close(); } }
  async remove(name) { const f = this.file(name); if (!f) return no('gone'); const [r] = await this.trash([f.path]); if (!r?.gone) return no('no-bin'); delete this.notes[f.name]; this.save(); return { ok: true }; }
  // -> the folder to use from now on, or why not
  static folder(x) { const d = String(x || '').trim(); if (!d) return { ok: true, dir: '' }; if (!path.isAbsolute(d) || path.dirname(path.resolve(d)) === path.resolve(d)) return no('folder'); const f = path.resolve(d); try { if (!fs.existsSync(f) && !fs.existsSync(path.dirname(f))) return no('folder'); fs.mkdirSync(f, { recursive: true }); const t = path.join(f, `${crypto.randomBytes(6).toString('hex')}.ldpart`); fs.writeFileSync(t, '', { flag: 'wx' }); fs.rmSync(t); return { ok: true, dir: f }; } catch { return no('folder'); } }
}

// From the folder of one computer into that of another. Either may be this one
// (peer: null); what goes between two others passes through here, one piece at a time.
export class Moves {
  constructor({ share, via, me = () => '', wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), onChange = () => {}, audit = () => {}, now = Date.now, tries = 6 }) { Object.assign(this, { share, via, me, wait, onChange, audit, now, tries }); this.map = new Map(); }
  list() { for (const [k, m] of this.map) if (m.end && this.now() - m.end > 10 * 60000) this.map.delete(k); return [...this.map.values()].map(({ off, ...m }) => m); }
  stop(id) { const m = this.map.get(id); if (!m) return no('gone'); if (m.end) this.map.delete(id); else m.off = true; return { ok: true }; }
  start({ name, from, to }) {
    if (from.name === to.name) return no('same'); for (const m of this.map.values()) if (!m.end && m.name === name && m.from === from.name && m.to === to.name) return { ok: true, id: m.id };
    const m = { id: crypto.randomBytes(6).toString('hex'), name: String(name), from: from.name, to: to.name, size: 0, at: 0, state: 'going', began: this.now() }; this.map.set(m.id, m); this.done = this.go(m, from, to).catch((e) => ({ code: 'failed', message: e.message })).then((r) => { m.end = this.now(); m.state = r.ok ? 'done' : r.code === 'stopped' ? 'stopped' : 'failed'; if (r.ok) m.as = r.name; else m.code = r.code; this.audit({ action: 'share-send', what: m.name, service: m.to, ok: Boolean(r.ok), message: r.ok ? '' : r.code }); this.onChange(m); }); return { ok: true, id: m.id };
  }
  async go(m, from, to) {
    const json = async (peer, p, body) => { const r = await this.via.call(peer, p, { method: body ? 'POST' : 'GET', body, ms: 30000 }); return r.data || no(r.code || (r.status === 404 ? 'old' : 'failed'), r.extra); };
    const info = from.peer ? await json(from.peer, `/api/share/info?name=${encodeURIComponent(m.name)}`) : this.share.file(m.name); if (!info?.size && info?.size !== 0) return no(info?.code || 'gone'); m.size = info.size;
    const ask = { name: m.name, size: info.size, mark: `${m.name}|${info.size}|${info.mtime}`, from: from.name }; const begin = () => (to.peer ? json(to.peer, '/api/share/begin', ask) : this.share.begin(ask)); const lost = (c) => ['peer_silent', 'busy', 'place', 'failed'].includes(c); let bad = 0; let r = null;
    for (;;) {
      if (m.off) { if (r?.id) await (to.peer ? json(to.peer, '/api/share/drop', { id: r.id }) : this.share.drop(r.id)); return no('stopped'); }
      if (!r?.ok) { const id = r?.id; r = await begin(); if (!r.ok) { if (!lost(r.code) || ++bad > this.tries) return r; r.id = id; await this.wait(Math.min(30000, 1000 * 2 ** bad)); continue; } } m.at = r.at; this.onChange(m); if (r.done) return r;
      const b = from.peer ? await this.via.piece(from.peer, `/api/share/piece?name=${encodeURIComponent(m.name)}&at=${r.at}`) : { ok: true, body: await this.share.read(m.name, r.at) }; if (!b.ok || !b.body?.length) { if (b.ok || !lost(b.code || 'failed') || ++bad > this.tries) return no(b.ok ? 'changed' : b.code || 'gone'); await this.wait(Math.min(30000, 1000 * 2 ** bad)); continue; }
      const id = r.id; const got = to.peer ? await this.via.piece(to.peer, `/api/share/add/${id}?at=${r.at}`, { body: b.body }).then((x) => { try { return JSON.parse(x.body.toString()); } catch { return no(x.code || 'failed'); } }) : await this.share.add(id, r.at, b.body);
      if (got.ok) { bad = 0; r = got; } else { if (!lost(got.code) || ++bad > this.tries) return got; r = { ...got, id }; await this.wait(got.code === 'place' ? 0 : Math.min(30000, 1000 * 2 ** bad)); }
    }
  }
}
