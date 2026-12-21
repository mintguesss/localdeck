// Where projects live, beyond the folders the user lists: folders recently
// opened in editors and AI coding tools, and folders that look like a place
// people keep code (suggested as scan roots, never added without asking,
// except on a fresh install with no roots at all).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanRoot, classifyProject } from './projects.js';

const NOISE = /AppData|[\\/]Temp[\\/]|[\\/]tmp[\\/]|scratch-workspaces|Library[\\/]Application Support|[\\/]\.cache[\\/]|[\\/]node_modules[\\/]/i;

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } }
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

function uriToPath(u) {
  if (typeof u !== 'string') return null;
  if (!u.startsWith('file:')) return null; // vscode-remote://, wsl, ssh: not on this disk
  try { return fileURLToPath(u); } catch { return null; }
}

export function configBase(env = process.env, platform = process.platform, home = os.homedir()) {
  if (platform === 'win32') return env.APPDATA || path.join(home, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  return env.XDG_CONFIG_HOME || path.join(home, '.config');
}

// VS Code and its forks keep recent folders in storage.json and state.vscdb.
const CODE_FAMILY = [['Code', 'VS Code'], ['Code - Insiders', 'VS Code Insiders'], ['Cursor', 'Cursor'], ['Windsurf', 'Windsurf'], ['VSCodium', 'VSCodium'], ['Trae', 'Trae'], ['Kiro', 'Kiro'], ['Positron', 'Positron']];

export function codeStorageFolders(json) {
  if (!json) return [];
  const out = [];
  out.push(...Object.keys(json.profileAssociations?.workspaces || {}));
  out.push(...(json.backupWorkspaces?.folders || []).map((f) => f.folderUri));
  const ws = json.windowsState || {};
  out.push(ws.lastActiveWindow?.folder, ...(ws.openedWindows || []).map((w) => w.folder));
  return out.map(uriToPath).filter(Boolean);
}

let sqlite;
async function codeRecentDb(file) {
  if (!fs.existsSync(file)) return [];
  try {
    sqlite ??= await import('node:sqlite');
    const db = new sqlite.DatabaseSync(file, { readOnly: true });
    try {
      const row = db.prepare("select value from ItemTable where key = 'history.recentlyOpenedPathsList'").get();
      const v = row ? JSON.parse(String(row.value)) : null;
      return (v?.entries || []).map((e) => uriToPath(e.folderUri)).filter(Boolean);
    } finally { db.close(); }
  } catch { return []; }
}

export function jetbrainsRecent(xml, home = os.homedir()) {
  return [...xml.matchAll(/<entry key="([^"]+)"/g)].map((m) => m[1].replace('$USER_HOME$', home).replace(/\//g, path.sep));
}

export function claudeCodeProjects(json) { return Object.keys(json?.projects || {}); }
export function codexProjects(toml) { return [...toml.matchAll(/^\[projects\."([^"]+)"\]/gm)].map((m) => m[1].replace(/\\\\/g, '\\')); }

// [{ path, tool }] for folders that exist, newest sources first.
export async function editorRecents({ env = process.env, platform = process.platform, home = os.homedir(), noise = NOISE } = {}) {
  const base = configBase(env, platform, home);
  const out = [];
  const push = (list, tool) => { for (const p of list) if (p) out.push({ path: path.resolve(p), tool }); };
  for (const [dir, tool] of CODE_FAMILY) {
    const g = path.join(base, dir, 'User', 'globalStorage');
    if (!isDir(g)) continue;
    push(codeStorageFolders(readJson(path.join(g, 'storage.json'))), tool);
    push(await codeRecentDb(path.join(g, 'state.vscdb')), tool);
  }
  const jb = path.join(base, 'JetBrains');
  if (isDir(jb)) for (const prod of fs.readdirSync(jb)) for (const f of ['recentProjects.xml', 'recentSolutions.xml']) push(jetbrainsRecent(readText(path.join(jb, prod, 'options', f)), home), prod.replace(/\d.*$/, ''));
  push(claudeCodeProjects(readJson(path.join(home, '.claude.json'))), 'Claude Code');
  push(codexProjects(readText(path.join(home, '.codex', 'config.toml'))), 'Codex');
  const seen = new Set(); const homeKey = path.resolve(home).toLowerCase();
  return out.filter((r) => {
    const k = r.path.toLowerCase();
    if (seen.has(k) || k === homeKey || /^[a-z]:\\?$/i.test(r.path) || r.path === '/' || noise.test(path.relative(home, r.path).startsWith('..') ? r.path : path.relative(home, r.path)) || !isDir(r.path)) return false;
    seen.add(k); return true;
  });
}

const HOME_DIRS = ['code', 'dev', 'src', 'source/repos', 'projects', 'project', 'repos', 'git', 'github', 'workspace', 'workspaces', 'work', 'Developer', 'Documents/GitHub', 'Documents/Projects', 'Documents/code', 'go/src', 'sandbox'];
const DRIVE_DIRS = /^(projects?|code|dev|src|source|repos?|git|github|work|workspaces?|developer|sandbox)$/i;

const inside = (p, root) => { const a = path.resolve(p).toLowerCase(); const b = path.resolve(root).toLowerCase(); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); };

// Folders worth offering as scan roots: [{ path, count, why }].
export function suggestRoots({ home = os.homedir(), drives = [], recents = [], configured = [] } = {}) {
  const cands = new Map();
  const add = (p, why) => { const k = path.resolve(p).toLowerCase(); if (!cands.has(k) && isDir(p)) cands.set(k, { path: path.resolve(p), why }); };
  for (const d of HOME_DIRS) add(path.join(home, ...d.split('/')), 'common');
  for (const d of drives) {
    const root = /^[a-z]$/i.test(d) ? `${d}:\\` : d;
    let entries = []; try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) if (e.isDirectory() && DRIVE_DIRS.test(e.name)) add(path.join(root, e.name), 'common');
  }
  // a recent folder that is not a project but holds projects, and parents shared by several recents
  const parents = new Map();
  for (const r of recents) {
    if (!classifyProject(r.path)?.strong) add(r.path, 'recent');
    const up = path.dirname(r.path); parents.set(up, (parents.get(up) || 0) + 1);
  }
  for (const [p, n] of parents) if (n >= 2 && p !== path.resolve(home) && path.dirname(p) !== p) add(p, 'recent');
  const out = [];
  for (const c of [...cands.values()].sort((a, b) => a.path.length - b.path.length)) {
    if (configured.some((r) => inside(c.path, r))) continue;
    if (out.some((o) => inside(c.path, o.path))) continue;
    const count = scanRoot(c.path, { depth: 2, maxDirs: 500 }).length;
    if (count) out.push({ ...c, count });
  }
  return out.sort((a, b) => b.count - a.count).slice(0, 12);
}
