// Project discovery, git state and disk usage broken down by what takes the space.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { workMark } from '../carry.js';
import { run } from '../util/exec.js';

// A folder is a project when it holds one of these. Weak markers (a README
// or a lone index.html) only count when the folder has no projects inside it,
// so a folder that collects repos becomes a group instead.
const STRONG = new Set(['.git', 'package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile', 'environment.yml', 'Cargo.toml', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'composer.json', 'Gemfile', 'mix.exs', 'pubspec.yaml', 'deno.json', 'deno.jsonc',
  'CMakeLists.txt', 'meson.build', 'Makefile', 'Package.swift', 'project.godot', 'flake.nix', 'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yaml', 'compose.yml', '.project.yml']);
const STRONG_EXT = /\.(sln|csproj|fsproj|vbproj|uproject|xcodeproj|xcworkspace|ipynb)$/i;
const WEAK = new Set(['README.md', 'readme.md', 'README', 'index.html', 'CLAUDE.md', 'AGENTS.md']);
// Never descend into these while looking for projects.
const SKIP = /^(node_modules|venv|env|site-packages|__pycache__|dist|build|out|target|vendor|bin|obj|packages|Library|Applications|AppData|Application Data|Program Files.*|ProgramData|Windows|\$Recycle\.Bin|System Volume Information|Recovery|PerfLogs|Music|Pictures|Videos|Movies|Downloads|OneDrive.*|iCloud.*|snap)$/i;

function readNames(dir) { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; } }

const STACKS = [
  ['node', (n) => n.has('package.json')], ['deno', (n) => n.has('deno.json') || n.has('deno.jsonc')],
  ['python', (n) => ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'Pipfile', 'environment.yml'].some((x) => n.has(x))],
  ['notebook', (n, list) => list.some((x) => /\.ipynb$/i.test(x))],
  ['rust', (n) => n.has('Cargo.toml')], ['go', (n) => n.has('go.mod')],
  ['java', (n) => ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'].some((x) => n.has(x))],
  ['dotnet', (n, list) => list.some((x) => /\.(sln|csproj|fsproj|vbproj)$/i.test(x))],
  ['php', (n) => n.has('composer.json')], ['ruby', (n) => n.has('Gemfile')], ['elixir', (n) => n.has('mix.exs')], ['dart', (n) => n.has('pubspec.yaml')],
  ['cpp', (n) => n.has('CMakeLists.txt') || n.has('meson.build')], ['swift', (n, list) => n.has('Package.swift') || list.some((x) => /\.xcodeproj$/i.test(x))],
  ['godot', (n) => n.has('project.godot')], ['unreal', (n, list) => list.some((x) => /\.uproject$/i.test(x))], ['nix', (n) => n.has('flake.nix')],
  ['docker', (n) => ['Dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yaml', 'compose.yml'].some((x) => n.has(x))],
];

function readSmall(file) { try { const st = fs.statSync(file); return st.size < 512 * 1024 ? fs.readFileSync(file, 'utf8') : ''; } catch { return ''; } }

// What a folder is: null (not a project), or { strong, stack, monorepo }.
export function classifyProject(dir, entries = readNames(dir)) {
  if (!entries) return null;
  const list = entries.map((e) => e.name); const names = new Set(list);
  const strong = list.some((x) => STRONG.has(x) || STRONG_EXT.test(x));
  const weak = list.some((x) => WEAK.has(x));
  if (!strong && !weak) return null;
  const stack = STACKS.filter(([, test]) => test(names, list)).map(([id]) => id);
  if (!stack.length && names.has('index.html')) stack.push('static');
  let monorepo = ['pnpm-workspace.yaml', 'lerna.json', 'nx.json', 'turbo.json', 'rush.json', 'go.work'].some((x) => names.has(x));
  if (!monorepo && names.has('package.json')) { try { monorepo = Boolean(JSON.parse(readSmall(path.join(dir, 'package.json')) || '{}').workspaces); } catch { /* not JSON */ } }
  if (!monorepo && names.has('Cargo.toml')) monorepo = /^\s*\[workspace\]/m.test(readSmall(path.join(dir, 'Cargo.toml')));
  return { strong, stack, monorepo };
}

const subdirs = (dir, entries) => entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_') && !SKIP.test(e.name)).map((e) => path.join(dir, e.name));

// Walk a root up to depth levels. A project stops the walk (its own sub-packages
// are part of it); folders on the way down become the project's group.
export function scanRoot(root, { depth = 3, maxDirs = 4000 } = {}) {
  const out = []; let visited = 0;
  const walk = (dir, level, group) => {
    if (visited++ > maxDirs) return;
    const entries = readNames(dir); if (!entries) return;
    const info = classifyProject(dir, entries);
    const kids = subdirs(dir, entries);
    if (level > 0 && info && (info.strong || !kids.some((k) => classifyProject(k)?.strong))) { out.push({ path: dir, group: group.length ? group.join('/') : null, stack: info.stack, monorepo: info.monorepo }); return; }
    if (level >= depth) return;
    for (const k of kids) walk(k, level + 1, level === 0 ? [] : [...group, path.basename(dir)]);
  };
  // the root itself counts as a project only if it is clearly one
  const top = classifyProject(root);
  if (top?.strong) out.push({ path: root, group: null, stack: top.stack, monorepo: top.monorepo });
  else walk(root, 0, []);
  return out;
}

export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'; }

export const normRoot = (r, depth = 3) => (typeof r === 'string' ? { path: r, depth } : { path: r.path, depth: Number(r.depth) || depth, enabled: r.enabled !== false });

// Sources, in order (first one wins for a folder): projects listed by hand,
// scanned roots, folders of configured services, then folders recent in
// editors and AI coding tools. extra = { recents, autoRoots } from sources.js.
export function discoverProjects(config, extra = {}) {
  const { projectRoots = [], projects = [], ignoreProjects = [], projectDepth = 3, services = [] } = config;
  const src = { editors: true, services: true, ...(config.projectSources || {}) };
  const out = []; const seen = new Set();
  const keyOf = (p) => path.resolve(p).toLowerCase();
  const ignore = new Set(ignoreProjects.map(keyOf));
  const ids = new Set();
  const add = (p, source) => {
    const key = keyOf(p.path);
    if (seen.has(key) || ignore.has(key)) return;
    // a project added by hand owns everything inside it
    if (source !== 'manual' && manualKeys.some((m) => key.startsWith(m + path.sep.toLowerCase()) || key.startsWith(m + '/'))) return;
    seen.add(key);
    let id = p.id || slug(path.basename(p.path)); let n = 2;
    while (ids.has(id)) id = slug(path.basename(p.path)) + '-' + n++;
    ids.add(id);
    const info = p.stack ? p : classifyProject(p.path) || { stack: [], monorepo: false };
    out.push({ id, name: p.name || path.basename(p.path), path: path.resolve(p.path), group: p.group || null, notes: p.notes || '', source, stack: info.stack || [], monorepo: Boolean(info.monorepo) });
  };
  const manualKeys = projects.filter((p) => fs.existsSync(p.path)).map((p) => keyOf(p.path));
  for (const p of projects) if (fs.existsSync(p.path)) add(p, 'manual');
  const roots = projectRoots.map((r) => normRoot(r, projectDepth)).filter((r) => r.enabled !== false);
  const useRoots = roots.length ? roots : (extra.autoRoots || []).map((r) => ({ path: r.path, depth: projectDepth }));
  for (const r of useRoots) for (const p of scanRoot(r.path, { depth: r.depth })) add(p, 'folder');
  if (src.services) for (const s of services) { const dir = s.project || s.cwd; if (dir && fs.existsSync(dir) && classifyProject(dir)) add({ path: dir }, 'service'); }
  if (src.editors) for (const r of extra.recents || []) { const info = classifyProject(r.path); if (info?.strong) add({ path: r.path, stack: info.stack, monorepo: info.monorepo }, 'editor:' + r.tool); }
  return out;
}

export function parseGitStatus(text) {
  const r = { branch: null, upstream: null, ahead: 0, behind: 0, changed: 0, untracked: 0 };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) r.branch = line.slice(14);
    else if (line.startsWith('# branch.oid ') && /^[0-9a-f]{40}/.test(line.slice(13))) r.head = line.slice(13);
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
  const n = s.changed + s.untracked; let work = null; if (n && n < 300 && s.head) work = await workMark(dir).catch(() => null);
  return { isRepo: true, ...s, ...(work ? { work } : {}), lastCommitAt: ts ? new Date(Number(ts) * 1000).toISOString() : null, lastCommitSubject: subj.join('\t').slice(0, 140), remote: remote.ok ? redactRemote(remote.stdout.trim()) : null };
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
  const bigFiles = []; const top = {}; // folder right inside the project → bytes
  let files = 0;
  async function walk(dir, kind, bucket, first) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        let k = kind; let b = bucket;
        if (!kind) { const c = classifyDir(e.name, full); if (c) { k = c; b = { kind: c, path: full, bytes: 0, newest: 0 }; buckets.push(b); } }
        await walk(full, k, b, first || e.name);
      } else if (e.isFile()) {
        let st; try { st = await fsp.lstat(full); } catch { continue; }
        files++; if (first) top[first] = (top[first] || 0) + st.size;
        totals[kind || 'other'] += st.size;
        if (bucket) { bucket.bytes += st.size; if (st.mtimeMs > bucket.newest) bucket.newest = st.mtimeMs; }
        if (st.size >= bigFileMB * 1048576 && /\.(log|txt|out|err)$/i.test(e.name)) bigFiles.push({ path: full, bytes: st.size, mtime: st.mtimeMs });
      }
    }
  }
  const started = Date.now();
  await walk(root, null, null);
  const total = Object.values(totals).reduce((a, b) => a + b, 0);
  return { total, totals, files, top, ms: Date.now() - started, buckets: buckets.filter((b) => b.bytes > 50 * 1048576).sort((a, b) => b.bytes - a.bytes).slice(0, 12), bigLogs: bigFiles };
}
