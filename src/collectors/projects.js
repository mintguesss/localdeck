// Project discovery, git state and disk usage broken down by what takes the space.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { run } from '../util/exec.js';

const MARKERS = ['.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Cargo.toml', 'go.mod', 'README.md', 'index.html', 'CLAUDE.md'];

function hasMarker(dir) {
  return MARKERS.some((m) => fs.existsSync(path.join(dir, m)));
}

function listDirs(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && !d.name.startsWith('_')).map((d) => path.join(dir, d.name)); } catch { return []; }
}

export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'; }

// Roots are scanned one level deep. A folder without project markers whose
// children are projects becomes a group (for example a folder that collects
// several related repos).
export function discoverProjects({ projectRoots = [], projects = [], ignoreProjects = [] }) {
  const out = []; const seen = new Set();
  const ignore = new Set(ignoreProjects.map((p) => path.resolve(p).toLowerCase()));
  const add = (p) => {
    const key = path.resolve(p.path).toLowerCase();
    if (seen.has(key) || ignore.has(key)) return;
    seen.add(key);
    const ids = new Set(out.map((x) => x.id));
    let id = p.id || slug(path.basename(p.path)); let n = 2;
    while (ids.has(id)) id = `${slug(path.basename(p.path))}-${n++}`;
    out.push({ id, name: p.name || path.basename(p.path), path: path.resolve(p.path), group: p.group || null, notes: p.notes || '' });
  };
  for (const p of projects) add(p);
  for (const root of projectRoots) {
    for (const dir of listDirs(root)) {
      if (hasMarker(dir)) { add({ path: dir }); continue; }
      const kids = listDirs(dir).filter(hasMarker);
      if (kids.length) kids.forEach((k) => add({ path: k, group: path.basename(dir) }));
    }
  }
  return out;
}

export function parseGitStatus(text) {
  const r = { branch: null, upstream: null, ahead: 0, behind: 0, changed: 0, untracked: 0 };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) r.branch = line.slice(14);
    else if (line.startsWith('# branch.upstream ')) r.upstream = line.slice(18);
    else if (line.startsWith('# branch.ab ')) { const m = line.match(/\+(\d+) -(\d+)/); if (m) { r.ahead = +m[1]; r.behind = +m[2]; } }
    else if (line.startsWith('? ')) r.untracked++;
    else if (/^[12u] /.test(line)) r.changed++;
  }
  return r;
}

export async function gitInfo(dir) {
  if (!fs.existsSync(path.join(dir, '.git'))) return { isRepo: false };
  const [st, log, remote] = await Promise.all([
    run('git', ['-C', dir, 'status', '--porcelain=v2', '--branch'], { timeout: 15000 }),
    run('git', ['-C', dir, 'log', '-1', '--format=%ct%x09%s'], { timeout: 10000 }),
    run('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 5000 }),
  ]);
  const s = parseGitStatus(st.stdout);
  const [ts, ...subj] = log.stdout.trim().split('\t');
  return { isRepo: true, ...s, lastCommitAt: ts ? new Date(Number(ts) * 1000).toISOString() : null, lastCommitSubject: subj.join('\t').slice(0, 140), remote: remote.ok ? redactRemote(remote.stdout.trim()) : null };
}

export function redactRemote(url) { return url.replace(/\/\/[^@/]+@/, '//'); }

// ---- disk usage ----
export function classifyDir(name, full) {
  const n = name.toLowerCase();
  if (n === 'node_modules') return 'node_modules';
  if (n === '.git') return 'git';
  if (n === '__pycache__' || n === '.cache' || n === '.pytest_cache' || n === '.next' || n === '.gradle') return 'cache';
  if (n === '.venv' || n === 'venv' || n === 'env' || n.endsWith('_env') || n.endsWith('-env') || (full && fs.existsSync(path.join(full, 'pyvenv.cfg')))) return 'venv';
  if (['models', 'model', 'weights', 'checkpoints', 'ckpt', 'hf_cache', 'huggingface'].includes(n)) return 'models';
  if (['data', 'dataset', 'datasets', 'output', 'outputs', 'runs', 'results', 'recordings', 'audio'].includes(n)) return 'data';
  if (['dist', 'build', 'out', 'target'].includes(n)) return 'build';
  return null;
}

export async function measure(root, { bigFileMB = 100 } = {}) {
  const totals = { node_modules: 0, venv: 0, models: 0, data: 0, git: 0, cache: 0, build: 0, other: 0 };
  const buckets = []; // { kind, path, bytes, newest }
  const bigFiles = [];
  let files = 0;
  async function walk(dir, kind, bucket) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        let k = kind; let b = bucket;
        if (!kind) { const c = classifyDir(e.name, full); if (c) { k = c; b = { kind: c, path: full, bytes: 0, newest: 0 }; buckets.push(b); } }
        await walk(full, k, b);
      } else if (e.isFile()) {
        let st; try { st = await fsp.lstat(full); } catch { continue; }
        files++;
        totals[kind || 'other'] += st.size;
        if (bucket) { bucket.bytes += st.size; if (st.mtimeMs > bucket.newest) bucket.newest = st.mtimeMs; }
        if (st.size >= bigFileMB * 1048576 && /\.(log|txt|out|err)$/i.test(e.name)) bigFiles.push({ path: full, bytes: st.size, mtime: st.mtimeMs });
      }
    }
  }
  const started = Date.now();
  await walk(root, null, null);
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  return { total, totals, files, ms: Date.now() - started, buckets: buckets.filter((b) => b.bytes > 50 * 1048576).sort((a, b) => b.bytes - a.bytes).slice(0, 12), bigLogs: bigFiles };
}
