// Caches and leftovers that programs rebuild by themselves. Each target knows
// where it lives, what may go, and what to skip. Listing never deletes; the
// plan holds the exact entries, and those are checked again right before removal.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { within } from './guard.js';

const DAY = 86400000;

// kind contents: remove what is inside the folder; idle: only entries nothing
// touched for minAgeDays; app: skip while one of these programs runs.
export function targets({ env = process.env, home, platform = process.platform } = {}) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'); const w = platform === 'win32';
  const chromium = (dir) => ['Cache', 'Code Cache', 'GPUCache'].map((d) => path.join(local, dir, 'User Data', 'Default', d));
  const cache = platform === 'darwin' ? path.join(home, 'Library', 'Caches') : path.join(home, '.cache');
  const list = [
    { id: 'temp', dirs: [w ? env.TEMP || path.join(local, 'Temp') : null].filter(Boolean), minAgeDays: 3 },
    { id: 'pip', dirs: [w ? path.join(local, 'pip', 'Cache') : path.join(cache, 'pip')] },
    { id: 'npm', dirs: [w ? path.join(local, 'npm-cache', '_cacache') : path.join(home, '.npm', '_cacache')] },
    { id: 'uv', dirs: [w ? path.join(local, 'uv', 'cache') : path.join(cache, 'uv')] },
    { id: 'yarn', dirs: [w ? path.join(local, 'Yarn', 'Cache') : path.join(cache, 'yarn')] },
    { id: 'gradle', dirs: [path.join(home, '.gradle', 'caches')], app: ['java'] },
    { id: 'go', dirs: [w ? path.join(local, 'go-build') : path.join(cache, 'go-build')] },
    { id: 'chrome', dirs: w ? chromium('Google\\Chrome') : [path.join(cache, 'google-chrome')], app: ['chrome'] },
    { id: 'edge', dirs: w ? chromium('Microsoft\\Edge') : [path.join(cache, 'microsoft-edge')], app: ['msedge'] },
    { id: 'shaders', dirs: w ? [path.join(local, 'NVIDIA', 'DXCache'), path.join(local, 'NVIDIA', 'GLCache'), path.join(local, 'D3DSCache')] : [path.join(cache, 'mesa_shader_cache')], minAgeDays: 1 },
    { id: 'dumps', dirs: w ? [path.join(local, 'CrashDumps'), path.join(local, 'Microsoft', 'Windows', 'WER', 'ReportArchive')] : [] },
  ];
  return list.filter((t) => t.dirs.length);
}

// newer: stop at the first thing touched after this moment. A folder in use is
// known by one glance then, not by counting its hundred thousand files.
export async function sizeOf(p, { limit = 400000, newer = Infinity } = {}) {
  let bytes = 0; let files = 0; let newest = 0; const dirs = [];
  const look = async (q) => { let st; try { st = await fsp.lstat(q); } catch { return; } if (st.mtimeMs > newest) newest = st.mtimeMs; if (st.isDirectory()) dirs.push(q); else { bytes += st.size; files++; } };
  await look(p);
  while (dirs.length && files < limit && newest <= newer) await some(dirs.splice(-4), 4, async (d) => { let l; try { l = await fsp.readdir(d); } catch { return; } await some(l, 24, (n) => look(path.join(d, n))); });
  return { bytes, files, newest };
}
// a few at a time: one by one, ten thousand files take most of a minute
async function some(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }

const base = (n) => String(n || '').toLowerCase().replace(/\.exe$/, '');

// What could go for each target right now.
export async function survey(list, { processes = [], now = Date.now(), protect = [], onProgress = () => {} } = {}) {
  const seen = new Map(); for (const t of list) for (const d of t.dirs) seen.set(d, await fsp.readdir(d).catch(() => null)); const of = [...seen.values()].reduce((a, l) => a + (l?.length || 0), 0); let n = 0;
  const out = []; const exes = processes.filter((p) => p.exe).map((p) => p.exe); const cmds = processes.map((p) => p.cmd || '').join('\n').toLowerCase();
  for (const t of list) {
    const busy = (t.app || []).find((a) => processes.some((p) => base(p.name) === a));
    const items = []; let kept = 0;
    for (const dir of t.dirs) {
      const names = seen.get(dir); if (!names) continue;
      await some(names, 6, async (name) => {
        const full = path.join(dir, name); const newer = t.minAgeDays ? now - t.minAgeDays * DAY : Infinity; const s = await sizeOf(full, { newer }); onProgress(++n, of, t.id);
        const tooNew = s.newest > newer;
        const inUse = exes.some((e) => within(e, full)) || cmds.includes(full.toLowerCase());
        const ours = protect.some((x) => x && (within(x, full) || within(full, x)));
        if (tooNew || inUse || ours) { kept++; return; }
        items.push({ path: full, bytes: s.bytes, files: s.files, newest: Math.round(s.newest) });
      });
    }
    items.sort((a, b) => b.bytes - a.bytes);
    out.push({ id: t.id, dirs: t.dirs, busy: busy || null, minAgeDays: t.minAgeDays || 0, bytes: items.reduce((a, i) => a + i.bytes, 0), count: items.length, kept, items });
  }
  return out;
}

// Takes away one entry with all that is in it, several files at a time, and
// tells about each. What a program holds open stays, the rest goes. A link is
// removed as a link; what it points to is never entered.
export async function wipe(p, { onFile = () => {}, stop = () => false } = {}) {
  let held = null; const no = (e) => { if (e.code !== 'ENOENT') held ||= e; };
  const drop = async (q, kind) => {
    if (stop()) return;
    if (!kind.isDirectory()) { try { const size = (await fsp.lstat(q)).size; await fsp.unlink(q); onFile(size); } catch (e) { no(e); } return; }
    let l; try { l = await fsp.readdir(q, { withFileTypes: true }); } catch (e) { return no(e); }
    await some(l, q === p ? 8 : 4, (x) => drop(path.join(q, x.name), x)); if (!stop()) await fsp.rmdir(q).catch(no);
  };
  await drop(p, await fsp.lstat(p)); if (held) throw held;
}

// Remove exactly the planned entries. Anything that changed since the plan, or
// that Windows holds open, stays.
export async function remove(items, { minAgeDays = 0, now = Date.now(), onFile = () => {}, stop = () => false, rm = wipe } = {}) {
  let freed = 0; let removed = 0; const skipped = []; const newer = minAgeDays ? now - minAgeDays * DAY : Infinity;
  for (const it of items) {
    if (stop()) break;
    try {
      if (minAgeDays && (await sizeOf(it.path, { newer })).newest > newer) { skipped.push({ path: it.path, why: 'changed' }); continue; }
      try { await rm(it.path, { onFile: (b) => { freed += b; onFile(b); }, stop }); if (!stop()) removed++; } catch (e) {
        skipped.push({ path: it.path, why: /EBUSY|EPERM|EACCES|ENOTEMPTY/.test(e.code) ? 'in-use' : e.code || e.message });
      }
    } catch (e) { skipped.push({ path: it.path, why: e.message }); }
  }
  return { freed, removed, skipped };
}
