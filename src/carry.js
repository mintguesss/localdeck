// Unfinished work, taken to the same project on another computer. One side
// packs what is not committed: every changed file as it was at its last commit
// and as it is now. The other side shows it first, then puts it into its own
// folder as ordinary uncommitted changes: merged with what was changed there,
// or not at all, and it can be taken out again. The first side keeps its work.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canCopy, putChanges } from './agents/copies.js';
import { repoKey } from './fleet.js';
import { run } from './util/exec.js';

const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0', GIT_LFS_SKIP_SMUDGE: '1' };
const git = (dir, args, env = {}) => run('git', ['-C', dir, ...args], { timeout: 60000, env: { ...QUIET, ...env } });
// a path that leaves the project or reaches into .git; the same answer on every system, in every way Windows can spell it
export const outside = (rel) => /^([a-z]:|[\\/])/i.test(rel) || rel.split(/[\\/]/).some((x) => /^(\.\.[ .]*|\.git[ .]*(:.*)?|git~\d+)$/i.test(x));
const bytesOf = (dir, args) => new Promise((ok) => { execFile('git', ['-C', dir, ...args], { encoding: 'buffer', maxBuffer: 64 * 1048576, windowsHide: true, env: { ...process.env, ...QUIET } }, (e, out) => ok(e ? null : out)); });
const list = (r) => (r.ok ? r.stdout.split('\0').filter(Boolean) : []); const no = (code, message = code) => ({ ok: false, code, message });
export const MAX_ONE = 5 * 1048576; export const MAX_ALL = 12 * 1048576; const MAX_FILES = 400; const KEEP = 20;
// keys stay where they are, also when nobody told git to ignore them
const SECRET = /(^|\/)(\.env(\.[^/]*)?|\.npmrc|\.netrc|id_(rsa|ed25519|ecdsa)|[^/]*\.(pem|key|pfx|p12|keystore)|(client_)?secrets?[^/]*\.json|credentials[^/]*\.json|service-account[^/]*\.json)$/i;
const EXAMPLE = /\.(example|sample|template|dist)$/i;
export const isSecret = (f) => SECRET.test(f) && !EXAMPLE.test(f);

// ---------- line endings ----------
// The same text can lie on one computer with CRLF and on the other with LF.
const text = (b) => b && !b.subarray(0, 8000).includes(0);
const crlf = (b) => b.includes('\r\n');
export function dress(b, like) { // `b` in the line endings of `like`
  if (!text(b) || !text(like) || !like.length) return b; const lf = b.toString('latin1').replace(/\r\n/g, '\n'); return Buffer.from(crlf(like) ? lf.replace(/\n/g, '\r\n') : lf, 'latin1');
}

// ---------- the side that has the work ----------
export async function pack(root) {
  const c = await canCopy(root); if (!c.ok) return no(c.code); const top = c.top; const at = await fsp.realpath(top);
  const [ch, fresh, br] = await Promise.all([git(top, ['diff', 'HEAD', '--name-status', '-z', '--no-renames']), git(top, ['ls-files', '--others', '--exclude-standard', '-z']), git(top, ['rev-parse', '--abbrev-ref', 'HEAD'])]);
  const l = list(ch); const all = []; for (let i = 0; i + 1 < l.length; i += 2) all.push([l[i + 1], { A: 'new', D: 'deleted' }[l[i][0]] || 'changed']); for (const f of list(fresh)) if (!f.endsWith('/')) all.push([f, 'new']);
  const files = []; const skipped = []; let sum = 0;
  for (const [f, kind] of all) {
    if (isSecret(f)) { skipped.push({ path: f, why: 'secret' }); continue; } if (files.length >= MAX_FILES) { skipped.push({ path: f, why: 'many' }); continue; }
    let after = null; if (kind !== 'deleted') { try { const p = path.join(top, f); const s = await fsp.lstat(p); const real = await fsp.realpath(p); if (!s.isFile() || !real.startsWith(at + path.sep)) { skipped.push({ path: f, why: 'link' }); continue; } if (s.size > MAX_ONE || sum + s.size > MAX_ALL) { skipped.push({ path: f, why: 'big' }); continue; } after = await fsp.readFile(p); } catch { continue; } }
    let before = null; if (kind !== 'new') { before = await bytesOf(top, ['cat-file', '--filters', `HEAD:${f}`]) || await bytesOf(top, ['cat-file', 'blob', `HEAD:${f}`]); if (!before) { skipped.push({ path: f, why: 'unread' }); continue; } if (before.length > MAX_ONE) { skipped.push({ path: f, why: 'big' }); continue; } }
    sum += (after?.length || 0) + (before?.length || 0); files.push({ path: f, kind, before: before && before.toString('base64'), after: after && after.toString('base64') });
  }
  return { ok: true, base: c.head, branch: br.stdout.trim(), files, skipped, patch: await patchOf(top, files.map((f) => f.path)) };
}
// The same as text, to be read by people. New files are written to a store of
// their own, so nothing is added to the project's git folder.
async function patchOf(top, files) {
  if (!files.length) return ''; const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'localdeck-pack-'));
  try {
    const objects = (await git(top, ['rev-parse', '--git-path', 'objects'])).stdout.trim(); await fsp.mkdir(path.join(tmp, 'o')); const env = { GIT_INDEX_FILE: path.join(tmp, 'index'), GIT_OBJECT_DIRECTORY: path.join(tmp, 'o'), GIT_ALTERNATE_OBJECT_DIRECTORIES: path.resolve(top, objects) };
    await git(top, ['read-tree', 'HEAD'], env); await fsp.writeFile(path.join(tmp, 'list'), files.join('\0')); await git(top, ['-c', 'core.safecrlf=false', 'add', '-A', `--pathspec-from-file=${path.join(tmp, 'list')}`, '--pathspec-file-nul'], { ...env, GIT_LITERAL_PATHSPECS: '1' });
    return (await git(top, ['diff', '--cached', '--no-ext-diff', '--no-color', '--no-renames', 'HEAD'], env)).stdout.slice(0, 600000);
  } finally { await fsp.rm(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {}); }
}

// ---------- the side that gets it ----------
export class Carried {
  constructor({ dir, load = () => [], save = () => {}, now = () => Date.now() }) { this.dir = path.join(dir, 'carried'); this.items = load() || []; this.save = () => save(this.items); this.now = now; }
  get(id) { return this.items.find((x) => x.id === id) || null; }
  brief({ id, at, from, project, name, state, files, key }) { return { id, at, from, project, name, state, key, files: files.length }; }
  list() { return this.items.filter((x) => x.state === 'in').map((x) => this.brief(x)); }
  place(id) { return path.join(this.dir, id); }

  // Kept here, and tried without writing anything into the project.
  async check(project, p, from = '') {
    const c = await canCopy(project.path); if (!c.ok) return no(c.code); if (!Array.isArray(p?.files) || !p.files.length || p.files.length > MAX_FILES) return no('nothing');
    if (!/^[0-9a-f]{40,64}$/.test(p.base || '')) return no('bad'); const has = async () => (await git(c.top, ['cat-file', '-e', `${p.base}^{commit}`])).ok; if (!await has()) { await git(c.top, ['fetch', '--quiet']); if (!await has()) return no('no-base'); }
    const id = crypto.randomBytes(6).toString('hex'); const keep = this.place(id); const files = []; await fsp.mkdir(keep, { recursive: true });
    try {
      for (const f of p.files) {
        const rel = String(f.path || ''); if (!rel || outside(rel) || isSecret(rel)) { await this.wipe(id); return no('bad'); }
        const [b, a] = [f.before, f.after].map((x) => (typeof x === 'string' ? Buffer.from(x, 'base64') : null)); if (!a && !b) continue; let cur = null; try { cur = await fsp.readFile(path.join(c.top, rel)); } catch { /* not here */ } const like = cur || b || a; const i = files.length;
        if (b) await fsp.writeFile(path.join(keep, `${i}.before`), dress(b, like)); if (a) await fsp.writeFile(path.join(keep, `${i}.after`), dress(a, like)); files.push({ path: rel, kind: !b ? 'new' : !a ? 'deleted' : 'changed' });
      }
      await fsp.writeFile(path.join(keep, 'files.json'), JSON.stringify(files)); const r = await putChanges(c.top, keep, { dry: true }); if (!r.ok) { await this.wipe(id); return r; }
      this.items.push({ id, at: new Date(this.now()).toISOString(), from: String(from).slice(0, 40), project: project.id, name: project.name, key: repoKey(project.git?.remote), top: c.top, state: 'looked', files: files.map((f) => f.path) }); await this.tidy(); return { ok: true, id, n: r.n, merged: r.merged };
    } catch (e) { await this.wipe(id); return no('failed', e.message); }
  }
  async take(id) { const x = this.get(id); if (!x || x.state !== 'looked') return no('gone'); const r = await putChanges(x.top, this.place(id)); if (r.ok) { x.state = 'in'; this.save(); } return r; }
  async undo(id) { const x = this.get(id); if (!x || x.state !== 'in') return no('gone'); const r = await putChanges(x.top, this.place(id), { reverse: true }); if (r.ok) await this.drop(id); return r; }
  // forget it; what is in the project stays there
  async drop(id) { this.items = this.items.filter((x) => x.id !== id); this.save(); await this.wipe(id); return { ok: true }; }
  async wipe(id) { if (/^[0-9a-f]{12}$/.test(id)) await fsp.rm(this.place(id), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {}); }
  async tidy() { const old = this.items.filter((x) => x.state === 'looked' && this.now() - Date.parse(x.at) > 3600000); const more = this.items.filter((x) => x.state === 'in').slice(0, -KEEP); for (const x of [...old, ...more]) await this.drop(x.id); this.save(); }
}

// The same project here, by its repository.
export const projectBy = (projects, key) => { const l = projects.filter((p) => p.git?.isRepo && key && repoKey(p.git.remote) === key); return l.find((p) => fs.existsSync(p.path)) || null; };

// What the uncommitted work looks like from outside, to tell whether two copies hold the same.
export async function workMark(dir) {
  const [d, f] = await Promise.all([git(dir, ['diff', 'HEAD', '--no-ext-diff', '--no-color', '--no-renames', '--ignore-cr-at-eol']), git(dir, ['ls-files', '--others', '--exclude-standard', '-z'])]); if (!d.ok) return null;
  const h = crypto.createHash('sha1'); h.update(d.stdout.replace(/\r/g, '').replace(/^index .*$/gm, '')); for (const x of list(f).slice(0, 200)) { h.update(`\0${x}\0`); try { const s = fs.statSync(path.join(dir, x)); if (s.size < 262144) h.update(fs.readFileSync(path.join(dir, x)).toString('latin1').replace(/\r\n/g, '\n')); else h.update(String(s.size)); } catch { /* gone */ } } return h.digest('hex').slice(0, 16);
}
