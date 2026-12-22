// Folder backups that can't lose anything: new and changed files are copied,
// nothing is ever deleted from the copy, and a file about to be replaced is
// kept under ".localdeck-old/<date>" first.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { within } from './guard.js';

export const OLD = '.localdeck-old';
const SKIP = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.git-rewrite', '$RECYCLE.BIN', 'System Volume Information', OLD]);

export function checkCopy(c, platform = process.platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  if (!c?.id || !/^[a-z0-9][a-z0-9-]*$/.test(c.id)) return `backup id "${c?.id}" must be lowercase letters, digits and dashes`;
  if (!P.isAbsolute(c.from || '') || !P.isAbsolute(c.to || '')) return `backup ${c.id}: from and to must be full paths`;
  if (within(c.to, c.from, platform) || within(c.from, c.to, platform)) return `backup ${c.id}: one folder is inside the other`;
  if (c.everyDays != null && !(Number(c.everyDays) >= 1 && Number(c.everyDays) <= 365)) return `backup ${c.id}: everyDays must be 1 to 365`;
  return null;
}

async function* files(root, rel = '') {
  let l; try { l = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch { yield { rel, error: true }; return; }
  for (const e of l) {
    if (e.isSymbolicLink() || SKIP.has(e.name)) continue;
    const r = path.join(rel, e.name);
    if (e.isDirectory()) yield* files(root, r); else if (e.isFile()) yield { rel: r };
  }
}

// What a run would copy: { files, bytes, changed, list (first few), errors }
export async function compare({ from, to }, { onFile = null } = {}) {
  const out = { files: 0, bytes: 0, replaced: 0, total: 0, errors: 0, list: [] };
  for await (const f of files(from)) {
    if (f.error) { out.errors++; continue; }
    let a; try { a = await fsp.stat(path.join(from, f.rel)); } catch { out.errors++; continue; }
    out.total++; const b = await fsp.stat(path.join(to, f.rel)).catch(() => null);
    if (b && b.size === a.size && Math.abs(b.mtimeMs - a.mtimeMs) < 2500) continue;
    out.files++; out.bytes += a.size; if (b) out.replaced++;
    if (out.list.length < 12) out.list.push({ path: f.rel, bytes: a.size, replaces: Boolean(b) });
    if (onFile) await onFile(f.rel, a, b);
  }
  return out;
}

export async function runCopy(c, { now = new Date(), onProgress = () => {} } = {}) {
  const src = await fsp.stat(c.from).catch(() => null); if (!src?.isDirectory()) return { ok: false, message: 'source folder is missing' };
  const parent = await fsp.stat(path.parse(path.resolve(c.to)).root).catch(() => null); if (!parent) return { ok: false, message: 'destination drive is not connected' };
  await fsp.mkdir(c.to, { recursive: true });
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-'); let done = 0; let bytes = 0; let failed = 0; const errors = [];
  const r = await compare(c, { onFile: async (rel, a, b) => {
    const to = path.join(c.to, rel); const tmp = `${to}.localdeck-tmp`;
    try {
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(path.join(c.from, rel), tmp); await fsp.utimes(tmp, a.atime, a.mtime);
      if (b) { const keep = path.join(c.to, OLD, stamp, rel); await fsp.mkdir(path.dirname(keep), { recursive: true }); await fsp.rename(to, keep); }
      await fsp.rename(tmp, to); done++; bytes += a.size; onProgress(done, rel);
    } catch (e) { failed++; if (errors.length < 5) errors.push(`${rel}: ${e.code || e.message}`); await fsp.rm(tmp, { force: true }).catch(() => {}); }
  } });
  return { ok: failed === 0, copied: done, bytes, failed, errors, total: r.total, unreadable: r.errors, message: failed ? errors[0] : '' };
}

// Projects whose work exists only on this computer.
export function atRisk(projects) {
  return (projects || []).map((p) => {
    const g = p.git || {}; const base = { id: p.id, name: p.name, path: p.path };
    if (!g.isRepo) return { ...base, code: 'no-git' };
    if (!g.remote) return { ...base, code: 'no-remote' };
    if (g.ahead) return { ...base, code: 'not-pushed', n: g.ahead };
    const n = (g.changed || 0) + (g.untracked || 0); if (n) return { ...base, code: 'not-committed', n };
    return null;
  }).filter(Boolean).sort((a, b) => ['no-git', 'no-remote', 'not-pushed', 'not-committed'].indexOf(a.code) - ['no-git', 'no-remote', 'not-pushed', 'not-committed'].indexOf(b.code));
}
