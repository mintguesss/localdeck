// Files sent from one computer to another. A file lands where its owner will
// see it: on the desktop, unless another folder was chosen. It travels in
// pieces that are kept out of sight, so after a lost connection it goes on
// where it stopped, and it only shows up once all of it is there. Nothing is
// written over. Only files that came this way can be listed or fetched, never
// what else lies in that folder.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GB = 1024 ** 3; const DAY = 86400000; const PART = /^[0-9a-f]{12}\.ldpart$/; const KEEP = 200;
export const PIECE = 8 * 1048576; export const SPARE = GB; // left free on the disk, whatever happens
const no = (code, more = {}) => ({ ok: false, code, message: code, ...more });
const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }; const disk = (d) => { try { return fs.statSync(d).dev; } catch { return null; } };

// Where the desktop and the downloads really are: OneDrive, another disk or
// another language may have moved them.
const FOLDERS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
const askWindows = () => execFileSync('cmd.exe', ['/d', '/s', '/c', `"chcp 65001>nul & reg query "${FOLDERS}""`], { windowsVerbatimArguments: true, windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
export function usualPlaces({ home = os.homedir(), platform = process.platform, env = process.env, ask = askWindows } = {}) {
  const out = { desktop: path.join(home, 'Desktop'), downloads: path.join(home, 'Downloads') };
  if (platform === 'win32') { try { for (const l of ask().split(/\r?\n/)) { const m = l.match(/^\s+(Desktop|\{374DE290-123F-4565-9164-39C4925E467B\})\s+REG_\w+\s+(.+?)\s*$/i); if (m) out[/^desktop$/i.test(m[1]) ? 'desktop' : 'downloads'] = m[2].replace(/%(\w+)%/g, (x, k) => env[k] ?? (/^userprofile$/i.test(k) ? home : x)); } } catch { /* the usual names, then */ } }
  else if (platform === 'linux') { try { for (const m of fs.readFileSync(path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'user-dirs.dirs'), 'utf8').matchAll(/^XDG_(DESKTOP|DOWNLOAD)_DIR="(.+)"$/gm)) { const d = m[2].replace('$HOME', home); if (path.resolve(d) !== path.resolve(home)) out[m[1] === 'DESKTOP' ? 'desktop' : 'downloads'] = d; } } catch { /* no such file */ } }
  const real = (d) => (isDir(d) ? path.normalize(d) : ''); return { desktop: real(out.desktop), downloads: real(out.downloads), home };
}

// A name that every system takes and that cannot leave the folder. Marks that
// turn the direction of writing around go too: they can hide what a file is.
export function cleanName(x) {
  let s = String(x || '').normalize('NFC').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[<>:"|?*]/g, '_').replace(/[. ]+$/, '').trim();
  if (!s) return ''; if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) || PART.test(s)) s = `_${s}`; let ext = path.extname(s); if (Buffer.byteLength(ext) > 30) ext = ''; let base = s.slice(0, s.length - ext.length);
  while (Buffer.byteLength(base + ext) > 200) base = [...base].slice(0, -1).join(''); return base.trimEnd() + ext;
}
// "report.pdf", "report (2).pdf", … whichever is still free
export function freeName(dir, name) { const ext = path.extname(name); const base = name.slice(0, name.length - ext.length); for (let i = 1; ; i++) { const n = i === 1 ? name : `${base} (${i})${ext}`; if (!fs.existsSync(path.join(dir, n))) return n; } }
// Files that run something when they are opened: those are only ever shown in their folder.
export const runs = (name) => /\.(exe|msi|msix|appx|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|mjs|wsf|wsh|hta|scr|pif|cpl|lnk|url|reg|jar|msc|chm|iso|img|vhdx?|application|appref-ms|dmg|pkg|app|command|sh|bash|zsh|desktop|run|appimage|deb|rpm|py|pyw|rb|pl)$/i.test(name);

export class Share {
  constructor({ config = {}, stateDir = '', load = () => null, save = () => {}, onCome = () => {}, places = usualPlaces, room = (d) => { const s = fs.statfsSync(d); return s.bavail * s.bsize; }, now = Date.now, logger = console } = {}) {
    Object.assign(this, { config, stateDir, onCome, places, room, now, logger, known: null }); const d = load() || {}; this.open = new Map((d.open || []).map((e) => [e.id, e])); this.got = d.got || this.fromBefore(d.notes);
    this.save = () => save({ open: [...this.open.values()].map(({ busy, ...e }) => e), got: this.got });
  }
  // up to 0.16 everything went to Downloads/LocalDeck, and the names were the list
  fromBefore(notes) { const l = Object.entries(notes || {}); if (!l.length) return []; const dir = this.config.share?.dir || path.join(this.usual.downloads || this.usual.home, 'LocalDeck'); return l.map(([name, n]) => { let size = 0; try { size = fs.statSync(path.join(dir, name)).size; } catch { /* moved since */ } return { id: crypto.randomBytes(6).toString('hex'), name, dir, size, from: n.from || '', at: n.at }; }).sort((a, b) => b.at - a.at); }
  get on() { return this.config.share?.enabled !== false; }
  get usual() { if (!this.known || this.now() - this.known.at > 600000) this.known = { at: this.now(), ...this.places() }; return this.known; }
  get dir() { const c = this.config.share?.dir; const u = this.usual; if (c === 'downloads' && u.downloads) return u.downloads; if (c && !['desktop', 'downloads'].includes(c)) return c; return u.desktop || u.downloads || path.join(u.home, 'LocalDeck'); }
  // 'desktop', 'downloads', or the name of the folder
  spot(dir = this.dir) { const u = this.usual; return dir === u.desktop ? 'desktop' : dir === u.downloads ? 'downloads' : path.basename(dir); }
  get maxBytes() { return Math.min(2048, Math.max(0.001, Number(this.config.share?.maxGB) || 50)) * GB; }
  // Pieces wait out of sight, on the same disk, so that the finished file only has to be renamed.
  waiting(dir) { const at = disk(dir); for (const d of [this.stateDir, os.tmpdir()]) if (d && disk(d) === at && at !== null) { const w = path.join(d, d === this.stateDir ? 'incoming' : 'localdeck-incoming'); try { fs.mkdirSync(w, { recursive: true }); return w; } catch { /* the next one */ } } return dir; }
  part(e) { return path.join(e.wait || e.dir, `${e.id}.ldpart`); }
  has(e) { try { return fs.statSync(this.part(e)).size; } catch { return -1; } }
  left(d = this.dir) { let x = d; for (;;) { try { return this.room(x); } catch { const up = path.dirname(x); if (up === x) return null; x = up; } } }

  // mark: what the sender knows this file by, to go on with it after a break
  begin({ name, size, mark = '', from = '' }) {
    if (!this.on) return no('off'); const n = cleanName(name); const bytes = Number(size); if (!n || !Number.isSafeInteger(bytes) || bytes < 0) return no('bad'); if (bytes > this.maxBytes) return no('too-big', { max: this.maxBytes }); const m = String(mark).slice(0, 400); const dir = this.dir;
    for (const e of this.open.values()) if (m && e.mark === m && e.size === bytes && e.dir === dir) { const at = this.has(e); if (at >= 0) return { ok: true, id: e.id, at, piece: PIECE }; this.open.delete(e.id); }
    if (this.open.size >= 200) return no('many'); try { fs.mkdirSync(dir, { recursive: true }); } catch { return no('folder', { dir }); } const left = this.left(dir); if (left != null && left - bytes < SPARE) return no('full', { left });
    const e = { id: crypto.randomBytes(6).toString('hex'), name: n, size: bytes, mark: m, from: String(from).slice(0, 60), dir, wait: this.waiting(dir), at: this.now() }; try { fs.writeFileSync(this.part(e), '', { flag: 'wx' }); } catch { return no('folder', { dir }); }
    this.open.set(e.id, e); this.save(); return bytes ? { ok: true, id: e.id, at: 0, piece: PIECE } : this.finish(e);
  }
  // The next piece, from exactly where the file ends so far.
  async add(id, at, bytes) {
    const e = this.open.get(id); if (!e) return no('gone'); if (e.busy) return no('busy'); e.busy = true; e.seen = this.now();
    try {
      const have = this.has(e); if (have < 0) { this.open.delete(id); this.save(); return no('gone'); } if (at !== have) return no('place', { at: have }); if (!bytes.length || have + bytes.length > e.size) return no('bad');
      try { await fs.promises.appendFile(this.part(e), bytes); } catch (err) { await fs.promises.truncate(this.part(e), have).catch(() => {}); return no(err.code === 'ENOSPC' ? 'full' : 'folder', { dir: e.dir }); }
      return have + bytes.length === e.size ? this.finish(e) : { ok: true, id, at: have + bytes.length };
    } finally { e.busy = false; }
  }
  finish(e) {
    let name; try { fs.mkdirSync(e.dir, { recursive: true }); name = freeName(e.dir, e.name); fs.renameSync(this.part(e), path.join(e.dir, name)); } catch (err) { this.logger.warn(`share: ${err.message}`); return no('folder', { dir: e.dir }); }
    this.open.delete(e.id); const f = { id: e.id, name, dir: e.dir, size: e.size, from: e.from, at: this.now() }; this.got = [f, ...this.got].slice(0, KEEP); this.save(); const spot = this.spot(e.dir); this.onCome({ id: f.id, name, from: f.from, size: f.size, spot, runs: runs(name) }); return { ok: true, id: e.id, at: e.size, done: true, name, spot };
  }
  drop(id) { const e = this.open.get(id); if (!e) return no('gone'); fs.rmSync(this.part(e), { force: true }); this.open.delete(id); this.save(); return { ok: true }; }
  moving() { return [...this.open.values()].some((e) => e.busy || this.now() - (e.seen || e.at) < 60000); } // is one coming in right now
  // halves nobody came back for
  tidy() { for (const e of [...this.open.values()]) if (this.now() - e.at > 7 * DAY && !e.busy) this.drop(e.id); }

  list(max = 60) {
    const dir = this.dir; const got = this.got.slice(0, max).map(({ dir: d, ...f }) => ({ ...f, spot: this.spot(d), there: Boolean(this.file(f.id)), runs: runs(f.name) }));
    return { on: this.on, dir, spot: this.spot(dir), usual: { desktop: this.usual.desktop, downloads: this.usual.downloads }, left: this.left(dir), maxBytes: this.maxBytes, n: this.got.length, got, coming: [...this.open.values()].map((e) => ({ id: e.id, name: e.name, size: e.size, from: e.from, at: Math.max(0, this.has(e)) })) };
  }
  // One that came this way and still lies where it landed; a plain file, not a link to another.
  file(id) { const f = this.got.find((x) => x.id === id); if (!f) return null; const p = path.join(f.dir, f.name); try { const s = fs.lstatSync(p); return s.isFile() ? { path: p, name: f.name, size: s.size } : null; } catch { return null; } }
  forget(id) { const n = this.got.length; this.got = this.got.filter((x) => x.id !== id); if (this.got.length === n) return no('gone'); this.save(); return { ok: true }; }
  // -> the folder to use from now on, or why not
  folder(x) { const d = String(x || '').trim(); if (!d || d === 'desktop') return { ok: true, dir: '' }; if (d === 'downloads') return this.usual.downloads ? { ok: true, dir: d } : no('folder'); if (!path.isAbsolute(d) || path.dirname(path.resolve(d)) === path.resolve(d)) return no('folder'); const f = path.resolve(d); try { if (!fs.existsSync(f) && !fs.existsSync(path.dirname(f))) return no('folder'); fs.mkdirSync(f, { recursive: true }); const t = path.join(f, `${crypto.randomBytes(6).toString('hex')}.ldpart`); fs.writeFileSync(t, '', { flag: 'wx' }); fs.rmSync(t); return { ok: true, dir: f }; } catch { return no('folder'); } }
}
