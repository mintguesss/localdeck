// What makes the Projects page a place to work from: a to-do list per project,
// its recent commits and unfinished changes, and a few safe actions (push,
// fast-forward pull, open the folder or a terminal). Git runs without a shell
// and never asks for a password; nothing here commits, resets or deletes.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { run } from './util/exec.js';

const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0' };
const git = (dir, args, timeout = 15000) => run('git', ['-C', dir, ...args], { timeout, env: QUIET });
const keyOf = (p) => path.resolve(p).toLowerCase();
const lastLine = (r) => String(r.stderr || r.error || r.stdout || 'failed').trim().split(/\r?\n/).filter((l) => !/^hint:/.test(l)).pop().slice(0, 300);

// ---------- to-dos ----------
export class TodoBook {
  constructor({ load = () => ({}), save = () => {} } = {}) { this.data = load() || {}; this.save = () => save(this.data); }
  list(p) { return this.data[keyOf(p)] || []; }
  // everything, for the projects that exist
  all(projects) { return Object.fromEntries(projects.map((p) => [p.id, this.list(p.path)]).filter(([, l]) => l.length)); }
  change(p, { op, id, text }, now = new Date()) {
    const k = keyOf(p); const l = [...this.list(p)]; const i = l.findIndex((x) => x.id === id); const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (op === 'add') { if (!clean) return { ok: false, message: 'nothing to add' }; if (l.length >= 200) return { ok: false, message: 'too many items' }; l.push({ id: crypto.randomBytes(5).toString('hex'), text: clean, at: now.toISOString() }); } else {
      if (i < 0) return { ok: false, message: 'not found' };
      if (op === 'done') { const { doneAt, ...x } = l[i]; l[i] = doneAt ? x : { ...x, doneAt: now.toISOString() }; } else if (op === 'edit' && clean) l[i] = { ...l[i], text: clean }; else if (op === 'first') l.unshift(...l.splice(i, 1)); else if (op === 'remove') l.splice(i, 1); else return { ok: false, message: 'unknown change' };
    }
    // finished items stay visible for a month
    const keep = l.filter((x) => !x.doneAt || now - Date.parse(x.doneAt) < 30 * 86400000);
    if (keep.length) this.data[k] = keep; else delete this.data[k];
    this.save(); return { ok: true, todos: keep };
  }
}

// ---------- git, read only ----------
export function parseFiles(text, max = 40) {
  const out = [];
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith('? ')) out.push({ path: l.slice(2), kind: 'new' });
    else if (l.startsWith('1 ')) { const f = l.split(' '); const xy = f[1]; out.push({ path: f.slice(8).join(' '), kind: /D/.test(xy) ? 'deleted' : /A/.test(xy) ? 'new' : 'changed' }); } else if (l.startsWith('2 ')) out.push({ path: l.split(' ').slice(9).join(' ').split('\t')[0], kind: 'moved' });
    else if (l.startsWith('u ')) out.push({ path: l.split(' ').slice(10).join(' '), kind: 'conflict' });
  }
  return { files: out.slice(0, max), more: Math.max(0, out.length - max) };
}
export async function gitDetail(dir, { commits = 12 } = {}) {
  if (!fs.existsSync(path.join(dir, '.git'))) return { isRepo: false, commits: [], files: [], more: 0 };
  const [st, log, up] = await Promise.all([git(dir, ['status', '--porcelain=v2']), git(dir, ['log', `-${commits}`, '--format=%h%x09%ct%x09%s']), git(dir, ['log', '-50', '--format=%h', '@{u}..HEAD'])]);
  const waiting = new Set(up.ok ? up.stdout.split(/\s+/).filter(Boolean) : []);
  return { isRepo: true, ...parseFiles(st.stdout), commits: log.stdout.split(/\r?\n/).filter(Boolean).map((l) => { const [h, ct, ...s] = l.split('\t'); return { hash: h, at: new Date(Number(ct) * 1000).toISOString(), subject: s.join('\t').slice(0, 200), waiting: waiting.has(h) }; }) };
}
// commits per week, oldest first
export async function weekly(dir, { weeks = 12, now = Date.now() } = {}) {
  const out = new Array(weeks).fill(0); if (!fs.existsSync(path.join(dir, '.git'))) return out;
  const r = await git(dir, ['log', `--since=${weeks * 7}.days.ago`, '--format=%ct'], 10000);
  for (const l of r.stdout.split(/\s+/)) { const w = Math.floor((now / 1000 - Number(l)) / 604800); if (l && w >= 0 && w < weeks) out[weeks - 1 - w]++; }
  return out;
}

// ---------- git, the two things a dashboard may do ----------
export async function push(dir) {
  const b = (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim(); if (!b || b === 'HEAD') return { ok: false, message: 'not on a branch' };
  if (!(await git(dir, ['rev-parse', '--abbrev-ref', '@{u}'])).ok) return { ok: false, message: 'this branch has no remote branch yet' };
  const n = Number((await git(dir, ['rev-list', '--count', '@{u}..HEAD'])).stdout.trim()) || 0; if (!n) return { ok: true, message: 'nothing to push', n: 0 };
  const r = await git(dir, ['push'], 180000); return r.ok ? { ok: true, message: `pushed ${n} commit(s) on ${b}`, n } : { ok: false, message: lastLine(r) };
}
export async function pull(dir) {
  const before = (await git(dir, ['rev-parse', '--short', 'HEAD'])).stdout.trim(); const r = await git(dir, ['pull', '--ff-only'], 180000); if (!r.ok) return { ok: false, message: lastLine(r) };
  const after = (await git(dir, ['rev-parse', '--short', 'HEAD'])).stdout.trim(); return { ok: true, message: before === after ? 'already up to date' : `${before} → ${after}` };
}

// ---------- on this computer's desktop ----------
export function opener(what, dir, platform = process.platform) {
  if (what === 'folder') return platform === 'win32' ? ['explorer.exe', [dir]] : platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
  if (what === 'show') return platform === 'win32' ? ['explorer.exe', [`/select,"${dir}"`], { windowsVerbatimArguments: true }] : platform === 'darwin' ? ['open', ['-R', dir]] : ['xdg-open', [path.dirname(dir)]]; // a file, picked out in its folder
  if (what === 'file') return platform === 'win32' ? ['explorer.exe', [`"${dir}"`], { windowsVerbatimArguments: true }] : platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
  if (what === 'terminal') return platform === 'win32' ? ['powershell.exe', ['-NoLogo', '-NoExit']] : platform === 'darwin' ? ['open', ['-a', 'Terminal', dir]] : ['x-terminal-emulator', []];
  return null;
}
export function openHere(what, dir) {
  const o = opener(what, dir); if (!o) return { ok: false, message: 'unknown' };
  const c = spawn(o[0], o[1], { ...o[2], cwd: ['show', 'file'].includes(what) ? path.dirname(dir) : dir, detached: true, stdio: 'ignore', windowsHide: false }); c.on('error', () => {}); c.unref(); return { ok: true, message: 'opened' };
}

// ---------- GitHub, through the user's own gh sign-in; quietly absent without it ----------
const Q = 'query($o:String!,$n:String!){repository(owner:$o,name:$n){issues(states:OPEN){totalCount} pullRequests(states:OPEN){totalCount} defaultBranchRef{target{... on Commit{statusCheckRollup{state}}}}}}';
const cache = new Map();
export async function github(full, { now = Date.now(), exec = run } = {}) {
  if (!/^[A-Za-z0-9][\w-]*\/[\w.-]+$/.test(full || '')) return null;
  const c = cache.get(full); if (c && now - c.at < 300000) return c.v; const [o, n] = full.split('/');
  const r = await exec('gh', ['api', 'graphql', '-f', `query=${Q}`, '-f', `o=${o}`, '-f', `n=${n}`], { timeout: 9000 }); let v = null;
  try { const x = JSON.parse(r.stdout).data.repository; v = { issues: x.issues.totalCount, prs: x.pullRequests.totalCount, checks: x.defaultBranchRef?.target?.statusCheckRollup?.state?.toLowerCase() || null }; } catch { /* no gh, no access, offline */ }
  cache.set(full, { at: now, v }); return v;
}
