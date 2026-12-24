// A copy of a project for an AI to change. It has a git folder of its own, so
// nothing done in it (not even a git command) reaches the project. It starts
// from the files as they are now, committed or not. What the AI changed is kept
// file by file, as it was before and after, so it can go into the project, and
// out again, to the byte: git's own "apply" would rewrite line endings.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run } from '../util/exec.js';

const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_LFS_SKIP_SMUDGE: '1' };
const git = (dir, args, o = {}) => run('git', ['-C', dir, ...args], { timeout: 300000, env: QUIET, ...o });
const bytesOf = (dir, args) => new Promise((ok) => { execFile('git', ['-C', dir, ...args], { encoding: 'buffer', maxBuffer: 64 * 1048576, windowsHide: true, env: { ...process.env, ...QUIET } }, (e, out) => ok(e ? null : out)); });
const NOHOOKS = ['-c', `core.hooksPath=${path.join(os.tmpdir(), 'localdeck-no-hooks')}`, '-c', 'commit.gpgsign=false', '-c', 'user.name=LocalDeck', '-c', 'user.email=localdeck@localhost'];
const ID = /^[a-z0-9]{6,40}$/; const SECRET = /(^|\/)\.env(\.|$)/;
const MAX_FILE = 20 * 1048576; const MAX_ALL = 600 * 1048576; const MAX_FILES = 40000;
const why = (r) => String(r.stderr || r.error || 'git failed').trim().split(/\r?\n/).pop().slice(0, 300);
const list = (r) => r.stdout.split('\0').filter(Boolean);

export const defaultWorkDir = () => path.join(os.homedir(), '.localdeck', 'work');

// Can this folder be copied? Needs git and at least one commit.
export async function canCopy(root) {
  const top = await git(root, ['rev-parse', '--show-toplevel']); if (!top.ok) return { ok: false, code: 'no-git' };
  const head = await git(root, ['rev-parse', 'HEAD']); if (!head.ok) return { ok: false, code: 'no-commit' };
  const prefix = (await git(root, ['rev-parse', '--show-prefix'])).stdout.trim(); return { ok: true, top: path.resolve(top.stdout.trim()), head: head.stdout.trim(), prefix };
}

export async function makeCopy(root, id, workDir = defaultWorkDir()) {
  if (!ID.test(id)) return { ok: false, message: 'bad id' }; const c = await canCopy(root); if (!c.ok) return { ok: false, code: c.code, message: c.code };
  const dir = path.join(workDir, id); await fsp.mkdir(workDir, { recursive: true }); if (fs.existsSync(dir)) return { ok: false, message: 'this copy exists already' };
  const fail = async (message) => { await removeCopy(dir, workDir); return { ok: false, message }; };
  // the history is only borrowed, and there is no way back to the project
  let r = await run('git', ['clone', '--shared', '--no-tags', '--quiet', '--no-checkout', c.top, dir], { timeout: 300000, env: QUIET }); if (!r.ok) return fail(why(r));
  await git(dir, ['remote', 'remove', 'origin']); await git(dir, ['update-ref', '--no-deref', 'HEAD', c.head]);
  // files exactly as they are on disk: no line-ending or filter conversion in here
  for (const [k, v] of [['core.autocrlf', 'false'], ['core.longpaths', 'true'], ['core.safecrlf', 'false']]) await git(dir, ['config', k, v]);
  await fsp.mkdir(path.join(dir, '.git', 'info'), { recursive: true }); await fsp.writeFile(path.join(dir, '.git', 'info', 'attributes'), '* -text -filter -ident -working-tree-encoding\n');
  const [known, fresh, open] = await Promise.all([git(c.top, ['ls-files', '-z']), git(c.top, ['ls-files', '--others', '--exclude-standard', '-z']), git(c.top, ['status', '--porcelain', '-z'])]); if (!known.ok) return fail(why(known));
  let bytes = 0; let skipped = 0; const made = new Set();
  for (const f of [...new Set([...list(known), ...list(fresh)])].slice(0, MAX_FILES)) {
    if (SECRET.test(f)) continue; // keys stay where they are
    try {
      const from = path.join(c.top, f); const s = await fsp.lstat(from); if (!s.isFile() || s.size > MAX_FILE || bytes + s.size > MAX_ALL) { skipped++; continue; } // links could lead out of the project
      bytes += s.size; const to = path.join(dir, f); const p = path.dirname(to); if (!made.has(p)) { await fsp.mkdir(p, { recursive: true }); made.add(p); } await fsp.copyFile(from, to);
    } catch { /* deleted, but not committed yet */ }
  }
  r = await git(dir, ['add', '-A', '-f']); if (!r.ok) return fail(why(r)); r = await git(dir, [...NOHOOKS, 'commit', '--quiet', '--allow-empty', '--no-verify', '-m', 'where the project stands']); if (!r.ok) return fail(why(r));
  return { ok: true, dir, cwd: path.join(dir, c.prefix), top: c.top, base: (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim(), carried: Boolean(open.stdout.trim()), skipped };
}

// What changed in the copy since it was made. With a folder to keep them in,
// each file is stored as it was and as it is now.
export async function changesOf(dir, base, keep = null) {
  await git(dir, ['add', '-A']); const at = ['diff', '--cached', '--no-ext-diff', '--no-color', '--no-renames'];
  const [p, n, k] = await Promise.all([git(dir, [...at, base]), git(dir, [...at, '--numstat', '-z', base]), git(dir, [...at, '--name-status', '-z', base])]); if (!p.ok || !n.ok || !k.ok) return { ok: false, message: why([p, n, k].find((x) => !x.ok)) };
  const kinds = list(k); const kind = new Map(); for (let i = 0; i + 1 < kinds.length; i += 2) kind.set(kinds[i + 1], { A: 'new', D: 'deleted' }[kinds[i][0]] || 'changed');
  const files = list(n).map((l) => { const [a, d, ...f] = l.split('\t'); const file = f.join('\t'); return { path: file, kind: kind.get(file) || 'changed', plus: a === '-' ? null : Number(a), minus: d === '-' ? null : Number(d) }; }).filter((f) => !SECRET.test(f.path));
  if (keep && files.length) {
    await fsp.rm(keep, { recursive: true, force: true }); await fsp.mkdir(keep, { recursive: true });
    for (const [i, f] of files.entries()) { if (f.kind !== 'new') { const b = await bytesOf(dir, ['cat-file', 'blob', `${base}:${f.path}`]); if (!b) return { ok: false, message: `could not read ${f.path}` }; await fsp.writeFile(path.join(keep, `${i}.before`), b); } if (f.kind !== 'deleted') await fsp.copyFile(path.join(dir, f.path), path.join(keep, `${i}.after`)); }
    await fsp.writeFile(path.join(keep, 'files.json'), JSON.stringify(files)); await fsp.writeFile(path.join(keep, 'changes.patch'), p.stdout);
  }
  return { ok: true, patch: p.stdout, files };
}

const read = async (f) => { try { return await fsp.readFile(f); } catch (e) { if (['ENOENT', 'ENOTDIR'].includes(e.code)) return null; throw e; } };
const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));
async function merge(cur, from, to, keep) {
  if ([cur, from, to].some((x) => x === null || x.includes(0))) return null; const t = ['cur', 'from', 'to'].map((n) => path.join(keep, `merge.${n}`)); await Promise.all([cur, from, to].map((b, i) => fsp.writeFile(t[i], b)));
  const out = await bytesOf(keep, ['merge-file', '-p', '--quiet', ...t]); await Promise.all(t.map((f) => fsp.rm(f, { force: true }))); return out; // null when both sides changed the same lines
}
// Put kept changes into the project's folder, or take them out again, as
// ordinary uncommitted changes. Files edited in the meantime are merged when the
// edits do not touch. All of it fits, or nothing is written.
export async function putChanges(top, keep, { reverse = false, dry = false } = {}) {
  let files; try { files = JSON.parse(await fsp.readFile(path.join(keep, 'files.json'), 'utf8')); } catch { return { ok: false, message: 'the changes are gone' }; }
  const root = await fsp.realpath(top); const todo = []; const clash = []; let merged = 0;
  for (const [i, f] of files.entries()) {
    const file = path.resolve(root, f.path); if (!file.startsWith(root + path.sep) || path.relative(root, file).split(path.sep)[0] === '.git') return { ok: false, message: `${f.path} is outside the project` };
    let up = path.dirname(file); while (!fs.existsSync(up)) up = path.dirname(up); const real = await fsp.realpath(up); if (real !== root && !real.startsWith(root + path.sep)) return { ok: false, message: `${f.path} is outside the project` };
    const [a, b] = [await read(path.join(keep, `${i}.before`)), await read(path.join(keep, `${i}.after`))]; const [from, to] = reverse ? [b, a] : [a, b]; const cur = await read(file);
    if (same(cur, to)) continue; if (same(cur, from)) { todo.push([file, to, cur]); continue; } const m = await merge(cur, from, to, keep); if (m) { todo.push([file, m, cur]); merged++; } else clash.push(f.path);
  }
  if (clash.length) return { ok: false, code: 'conflict', files: clash.slice(0, 8), message: `changed in the meantime: ${clash.slice(0, 8).join(', ')}` };
  if (dry) return { ok: true, n: todo.length, merged };
  const done = [];
  try { for (const [file, to, cur] of todo) { done.push([file, cur]); if (to === null) await fsp.rm(file); else { await fsp.mkdir(path.dirname(file), { recursive: true }); await fsp.writeFile(file, to); } } } catch (e) {
    for (const [file, cur] of done.reverse()) { try { if (cur === null) await fsp.rm(file, { force: true }); else await fsp.writeFile(file, cur); } catch { /* reported below */ } } return { ok: false, message: e.message };
  }
  return { ok: true };
}

// Only ever deletes a folder this module made.
export async function removeCopy(dir, workDir = defaultWorkDir()) {
  const d = path.resolve(dir); if (path.dirname(d) !== path.resolve(workDir) || !ID.test(path.basename(d))) return { ok: false, message: 'not a LocalDeck copy' };
  try { if ((await fsp.lstat(d)).isSymbolicLink()) return { ok: false, message: 'not a LocalDeck copy' }; } catch { return { ok: true }; }
  try { await fsp.rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; }
}
