// What is inside a project: its folders one level at a time, what it is written
// in, its README, its commands and packages. Only names, sizes and the README are
// read; no other file is ever sent, and nothing outside the project is listed.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { classifyDir } from './collectors/projects.js';
import { run } from './util/exec.js';

const git = (dir, args) => run('git', ['-C', dir, ...args], { timeout: 8000, env: { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } });
const read = (f, max = 262144) => { try { const h = fs.openSync(f, 'r'); try { const b = Buffer.alloc(Math.min(max, fs.fstatSync(h).size)); return b.toString('utf8', 0, fs.readSync(h, b, 0, b.length, 0)).replace(/^\uFEFF/, ''); } finally { fs.closeSync(h); } } catch { return ''; } };

// ---------- what a folder or file is for, by the name everybody uses ----------
const DIRS = [['code', /^(src|source|lib|app|apps|server|client|backend|frontend|api|cmd|pkg|internal|core|packages|components|pages|modules?|crates)$/], ['docs', /^(docs?|documentation|wiki|notes)$/], ['test', /^(tests?|__tests__|spec|e2e)$/], ['web', /^(web|public|static|assets|images?|img|media|icons|fonts|styles?|templates)$/], ['script', /^(scripts?|tools|bin|utils)$/], ['ci', /^\.github$/], ['editor', /^\.(vscode|idea|cursor|claude|codex)$/]];
const FILES = [['readme', /^readme/], ['license', /^(licen[cs]e|copying|notice)/], ['secret', /^\.env(\.|$)(?!example|sample|template)|\.(pem|key|p12)$/], ['agent', /^(claude|agents|gemini)(\.local)?\.md$/], ['docker', /^(dockerfile|(docker-)?compose.*\.ya?ml$|\.dockerignore)/], ['pack', /^(package\.json|pyproject\.toml|requirements.*\.txt|pipfile|environment\.yml|cargo\.toml|go\.mod|composer\.json|gemfile|pubspec\.yaml|.*\.csproj|setup\.(py|cfg))$/], ['lock', /(^package-lock\.json|-lock\.ya?ml|\.lock|^go\.sum)$/], ['setting', /^\.(gitignore|gitattributes|editorconfig|nvmrc|npmrc|prettierrc|eslintrc)|config\.(js|mjs|cjs|ts|json)$|^tsconfig/], ['docs', /\.(md|rst|txt|pdf|docx?)$/], ['data', /\.(csv|tsv|parquet|sqlite3?|db|jsonl|npz|npy)$/], ['models', /\.(safetensors|gguf|pt|pth|onnx|ckpt|nef|h5)$/]];
export const kindOf = (name, dir, full) => { const n = name.toLowerCase(); return dir ? classifyDir(name, full) || DIRS.find(([, re]) => re.test(n))?.[0] || '' : FILES.find(([, re]) => re.test(n))?.[0] || ''; };

// ---------- one folder ----------
const MAX = 400; const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const under = (root, p) => { const r = path.relative(root, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
// null when the place is not a folder of this project, also through a link that leads out of it
export function placeIn(root, at = '') {
  const s = String(at ?? ''); if (s.includes('\0') || path.isAbsolute(s) || /^[a-z]:/i.test(s) || s.split(/[\\/]/).includes('..')) return null;
  try { const home = fs.realpathSync(root); const p = fs.realpathSync(path.join(root, s)); return under(home, p) && fs.statSync(p).isDirectory() ? path.join(root, s) : null; } catch { return null; }
}
export async function folderOf(root, at = '', { sizes = null } = {}) {
  const dir = placeIn(root, at); if (!dir) return null; let l; try { l = await fsp.readdir(dir, { withFileTypes: true }); } catch { return null; }
  l = l.filter((e) => !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(e.name)).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || order(a.name, b.name)); const some = l.slice(0, MAX);
  const list = await Promise.all(some.map(async (e) => {
    const full = path.join(dir, e.name); const isDir = e.isDirectory(); const x = { name: e.name, dir: isDir, kind: kindOf(e.name, isDir, full) }; if (e.isSymbolicLink()) return { ...x, link: true };
    try { if (isDir) { x.n = (await fsp.readdir(full)).length; const b = !at && sizes?.[e.name]; if (b) x.bytes = b; } else { const st = await fsp.stat(full); x.bytes = st.size; x.at = new Date(st.mtimeMs).toISOString(); } } catch { /* gone, or not ours to open */ }
    return x;
  }));
  if (fs.existsSync(path.join(root, '.git')) && list.length) { const r = await git(dir, ['-c', 'core.quotepath=false', 'check-ignore', '--', ...list.map((x) => x.name)]); const out = new Set(r.stdout.split(/\r?\n/).filter(Boolean)); for (const x of list) if (out.has(x.name) || x.name === '.git') x.ignored = true; }
  return { at: String(at || '').replace(/\\/g, '/'), list, more: l.length - some.length };
}

// ---------- what it is written in ----------
const LANG = { js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', py: 'Python', ipynb: 'Jupyter', rs: 'Rust', go: 'Go', java: 'Java', kt: 'Kotlin', swift: 'Swift', c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', rb: 'Ruby', dart: 'Dart', lua: 'Lua', r: 'R', sql: 'SQL', html: 'HTML', css: 'CSS', scss: 'CSS', vue: 'Vue', svelte: 'Svelte', astro: 'Astro', sh: 'Shell', bash: 'Shell', ps1: 'PowerShell', gd: 'GDScript', tex: 'TeX', nix: 'Nix', ex: 'Elixir', zig: 'Zig' };
export async function written(root, { max = 8000, ms = 1500 } = {}) {
  const by = {}; let files = 0; let more = false; const end = Date.now() + ms; const queue = [root];
  while (queue.length) {
    const dir = queue.shift(); let l; try { l = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of l) {
      const full = path.join(dir, e.name); if (e.isDirectory()) { if (!classifyDir(e.name, full) && !/^(\.|vendor$|third_party$)/.test(e.name)) queue.push(full); continue; } if (!e.isFile()) continue;
      if (++files > max || Date.now() > end) { more = true; queue.length = 0; break; } const k = LANG[path.extname(e.name).slice(1).toLowerCase()]; if (!k || /\.min\.(js|css)$/i.test(e.name)) continue;
      try { by[k] = (by[k] || 0) + Math.min(262144, (await fsp.stat(full)).size); } catch { /* gone */ } // a single huge file is made by a program, not written
    }
  }
  const total = Object.values(by).reduce((a, b) => a + b, 0); const l = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([name, b]) => ({ name, share: b / total })); return { files: Math.min(files, max), more, langs: l.filter((x) => x.share >= 0.01).slice(0, 6) };
}

// ---------- README, commands, packages ----------
export function readmes(root, max = 14000) {
  let l; try { l = fs.readdirSync(root).filter((n) => /^readme([._-][\w-]+)?\.(md|markdown|txt|rst)$|^readme$/i.test(n)); } catch { return null; } if (!l.length) return null;
  const main = l.find((n) => /^readme(\.(md|markdown|txt|rst))?$/i.test(n)) || l[0]; const zh = l.find((n) => /[._-]zh/i.test(n)); const en = l.find((n) => /[._-]en\b/i.test(n)); const get = (n) => { const s = read(path.join(root, n), max * 4); return s.trim() ? { file: n, text: s.slice(0, max), cut: s.length > max } : null; };
  const m = get(main); const v = { zh: (zh && get(zh)) || m, en: (en && get(en)) || m }; return v.zh || v.en ? v : null;
}
const names = (o) => Object.keys(o && typeof o === 'object' ? o : {});
export function madeWith(root) {
  const out = { version: '', license: '', commands: [], packages: [], dev: 0 }; let pkg = null; try { pkg = JSON.parse(read(path.join(root, 'package.json'))); } catch { /* none, or not JSON */ }
  if (pkg && typeof pkg === 'object') { out.version = String(pkg.version || ''); out.license = typeof pkg.license === 'string' ? pkg.license : ''; out.commands = Object.entries(pkg.scripts || {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => ({ run: k === 'start' || k === 'test' ? `npm ${k}` : `npm run ${k}`, does: v.slice(0, 160) })); out.packages = names(pkg.dependencies); out.dev = names(pkg.devDependencies).length; }
  const py = read(path.join(root, 'pyproject.toml')); if (py) { out.version ||= py.match(/^version\s*=\s*["']([^"']+)/m)?.[1] || ''; const d = py.match(/^dependencies\s*=\s*\[([\s\S]*?)^\s*\]/m)?.[1] || ''; out.packages.push(...[...d.matchAll(/["']([\w.-]+)/g)].map((m) => m[1])); }
  const req = read(path.join(root, 'requirements.txt')); if (req) out.packages.push(...req.split(/\r?\n/).map((l) => l.match(/^\s*([A-Za-z][\w.-]*)\s*(?:[[=<>~!;#]|$)/)?.[1]).filter(Boolean));
  const mk = read(path.join(root, 'Makefile')); for (const m of mk.matchAll(/^([a-z][\w-]*):(?!=)/gm)) out.commands.push({ run: `make ${m[1]}`, does: '' });
  if (!out.license || /^see /i.test(out.license)) { const f = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((n) => read(path.join(root, n), 1200)).find(Boolean) || ''; out.license = f.match(/\b(MIT|Apache|Mozilla Public|GNU Affero|GNU Lesser|GNU General|BSD|ISC|Unlicense)\b/)?.[1]?.replace('GNU Affero', 'AGPL').replace('GNU Lesser', 'LGPL').replace('GNU General', 'GPL').replace('Mozilla Public', 'MPL') || ''; }
  out.packages = [...new Set(out.packages)].slice(0, 60); out.commands = out.commands.slice(0, 24); return out;
}
export async function past(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return null; const [n, first, br, tag] = await Promise.all([git(root, ['rev-list', '--count', 'HEAD']), git(root, ['log', '--max-parents=0', '--format=%ct', 'HEAD']), git(root, ['for-each-ref', '--count=30', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads']), git(root, ['describe', '--tags', '--abbrev=0'])]);
  const at = Math.min(...first.stdout.split(/\s+/).filter(Boolean).map(Number)); return { commits: Number(n.stdout.trim()) || 0, since: Number.isFinite(at) ? new Date(at * 1000).toISOString() : null, branches: br.stdout.split(/\r?\n/).filter(Boolean), tag: tag.ok ? tag.stdout.trim() : '' };
}

const kept = new Map(); // project folder → { at, mark, v }: what takes a moment is asked for again only after a change, or ten minutes
export async function insideOf(pr, now = Date.now()) {
  const mark = `${pr.git?.head || ''}|${pr.git?.lastCommitAt || ''}|${pr.git?.changed || 0}|${pr.git?.untracked || 0}`; const old = kept.get(pr.path); const slow = old && old.mark === mark && now - old.at < 600000 ? old.v : null;
  const [folder, v] = await Promise.all([folderOf(pr.path, '', { sizes: pr.size?.top }), slow || Promise.all([written(pr.path), past(pr.path)]).then(([w, git]) => ({ ...w, git }))]); if (!slow) kept.set(pr.path, { at: now, mark, v });
  return { folder, readme: readmes(pr.path), ...madeWith(pr.path), ...v };
}
