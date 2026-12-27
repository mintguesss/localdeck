// Which AI sessions are open on this computer, and is one of them waiting for
// the owner? Claude Code answers that itself (`claude agents --json`); it is
// asked again only when one of its session files changed. The other tools tell
// LocalDeck through a hook. Kept: tool, folder, state, title and the name of the
// file the tool keeps the conversation in. Never what was said. Conversations that were closed lately are read from Claude Code's own
// files: title and folder, nothing else.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ways } from './open.js';
import { agentOf } from './tools.js';

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
export const inside = (dir, root) => { const d = path.resolve(dir).toLowerCase(); const r = path.resolve(root).toLowerCase(); return d === r || d.startsWith(r.endsWith(path.sep) ? r : r + path.sep); };
export function projectFor(dir, projects) { if (!dir) return null; return projects.filter((p) => inside(dir, p.path)).sort((a, b) => b.path.length - a.path.length)[0] || null; }

const WHERE = { 'claude-vscode': 'VS Code', 'claude-desktop': 'desktop', cli: 'terminal', 'sdk-cli': 'script', 'sdk-ts': 'script', 'sdk-py': 'script' };
const WAIT = { 'permission prompt': 'ok', 'sandbox request': 'ok', 'input needed': 'answer', 'dialog open': 'answer' };
// hook events, under the names the different tools use
const EVENTS = { sessionstart: 'idle', userpromptsubmit: 'busy', beforeagent: 'busy', preinvocation: 'busy', posttooluse: 'busy', permissionrequest: 'waiting', stop: 'idle', stopfailure: 'idle', afteragent: 'idle', interrupt: 'idle', sessionend: 'gone' };

export class SessionBook {
  constructor({ home = os.homedir(), env = process.env, platform = process.platform, exec, find = () => null, now = Date.now, load = () => [], save = () => {} } = {}) { this.keep = save; this.home = home; this.heads = new Map(); this.app = null; this.appDirs = appDirs(home, env, platform); this.dir = path.join(home, '.claude', 'sessions'); this.exec = exec; this.find = find; this.now = now; this.claude = []; this.sig = ''; this.at = 0; this.seen = new Map(); this.told = new Map((load() || []).map((x) => [x.key, x])); this.busy = false; }

  files() { try { return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => { const s = fs.statSync(path.join(this.dir, f)); return { f, k: `${f}:${s.mtimeMs}:${s.size}` }; }); } catch { return []; } }
  // extra facts from the session file, when it has them
  extra(pid) { try { const o = JSON.parse(fs.readFileSync(path.join(this.dir, `${Number(pid)}.json`), 'utf8')); return { where: WHERE[o.entrypoint] || null, since: Number(o.statusUpdatedAt) || null, host: o.hostSessionId || null, bridge: o.bridgeSessionId || null }; } catch { return {}; } }
  // a program can move on to another conversation (/clear, /resume); its file says which one it holds now
  // asked right before something is carried on, so it looks at the files themselves
  isOpen(key) { for (const { f } of this.files()) { try { const o = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')); if (o.sessionId !== key) continue; process.kill(Number(o.pid), 0); return true; } catch (e) { if (e.code === 'EPERM') return true; } } return this.told.has(key); }
  sessionOf(pid) { try { return JSON.parse(fs.readFileSync(path.join(this.dir, `${Number(pid)}.json`), 'utf8')).sessionId || null; } catch { return null; } }

  async refresh({ force = false } = {}) {
    const l = this.files(); const sig = l.map((x) => x.k).join('|'); const now = this.now(); if (this.busy || (!force && sig === this.sig && now - this.at < 60000)) return false; const f = l.length ? this.find('claude') : null;
    if (!f) { this.claude = []; this.sig = sig; this.at = now; return true; }
    this.busy = true;
    try {
      const r = await this.exec(f.file, [...f.pre, 'agents', '--json'], { timeout: 20000 }); const rows = JSON.parse(r.stdout); if (!Array.isArray(rows)) throw new Error('unexpected answer');
      this.claude = rows.filter((x) => x.cwd).slice(0, 60).map((x) => { const e = x.pid ? this.extra(x.pid) : {}; const state = x.status === 'waiting' || x.state === 'blocked' ? 'waiting' : x.status === 'busy' || x.state === 'working' ? 'busy' : 'idle'; return { key: x.sessionId || x.id || `pid-${x.pid}`, ai: 'claude', cwd: x.cwd, title: String(x.name || '').slice(0, 120), state, needs: state === 'waiting' ? WAIT[x.waitingFor] || 'answer' : null, where: x.kind === 'background' ? 'background' : e.where || null, startedAt: x.startedAt || null, since: e.since || null, pid: x.pid || null, host: e.host || null, bridge: e.bridge || null, attach: x.id || null }; });
      this.sig = sig; this.at = now;
    } catch { this.at = now; /* an older version: keep what we have */ } finally { this.busy = false; }
    return true;
  }

  // a hook of Codex, Grok, Antigravity or Gemini CLI
  hook(ai, b = {}) {
    const key = String(b.session_id || b.sessionId || b.conversationId || '').slice(0, 80); const cwd = String(b.cwd || b.workspaceRoot || b.workspacePaths?.[0] || ''); const name = String(b.hook_event_name || b.hookEventName || '').toLowerCase(); if (!key || !name) return false;
    let state = EVENTS[name]; const kind = b.notification_type || b.notificationType || ''; if (name === 'notification') state = /permission|elicit|needs_input/i.test(kind) ? 'waiting' : undefined; if (!state) return false; if (state === 'gone') { const had = this.told.delete(key); this.keep([...this.told.values()]); return had; }
    const old = this.told.get(key); const now = this.now(); this.told.set(key, { key, ai, cwd: cwd || old?.cwd || '', title: '', state, needs: state === 'waiting' ? 'ok' : null, where: null, file: String(b.transcript_path || b.transcriptPath || '').slice(0, 600) || old?.file || '', startedAt: old?.startedAt || now, since: old?.state === state ? old.since : now, heard: now });
    if (this.told.size > 200) this.told.delete(this.told.keys().next().value); this.keep([...this.told.values()]); return true;
  }

  list({ projects = [], jobs = new Map(), workDir = '', doing = new Map() } = {}) {
    const now = this.now();
    // a tool that was closed without saying goodbye
    for (const [k, x] of this.told) { if (now - x.heard > 24 * 3600000) this.told.delete(k); else if (x.state !== 'idle' && now - x.heard > 45 * 60000) Object.assign(x, { state: 'idle', needs: null, since: x.heard }); }
    const rows = [...this.claude, ...this.told.values()].filter((x) => !(workDir && x.cwd && inside(x.cwd, path.join(workDir, 'quota')))).filter((x) => doing.get(x.pid) !== null).map((x0) => {
      // LocalDeck itself is carrying this conversation on right now: it still lives where it was
      const x = doing.has(x0.pid) ? { ...x0, where: doing.get(x0.pid), own: true } : x0;
      const p = this.seen.get(x.key); const since = x.since || (p?.state === x.state ? p.since : now); this.seen.set(x.key, { state: x.state, since });
      const job = jobs.get(x.key) || (workDir && x.cwd && inside(x.cwd, workDir) ? path.basename(path.relative(workDir, x.cwd).split(path.sep)[0]) : null); const pr = projectFor(x.cwd, projects);
      return { key: x.key, ai: x.ai, title: x.title, state: x.state, needs: x.needs, where: x.where, since, startedAt: x.startedAt, project: pr?.id || null, folder: path.basename(path.resolve(x.cwd || '.')), job, own: Boolean(x.own), hand: Boolean(agentOf(x.ai)?.copies || x.file), go: ways(x) };
    });
    if (this.seen.size > 400) this.seen = new Map([...this.seen].slice(-200));
    const rank = { waiting: 0, busy: 1, idle: 2 }; return rows.sort((a, b) => rank[a.state] - rank[b.state] || b.since - a.since);
  }

  raw(key) { return this.claude.find((x) => x.key === key) || this.told.get(key) || null; }

  // conversations that were closed within the last two weeks, newest first
  recent({ projects = [], workDir = '', days = 14, max = 14 } = {}) {
    const root = path.join(this.home, '.claude', 'projects'); const now = this.now(); const open = new Set(this.claude.map((x) => x.key)); const all = []; let dirs = []; try { dirs = fs.readdirSync(root); } catch { return []; }
    for (const d of dirs) { let l = []; try { l = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.jsonl')); } catch { continue; } for (const f of l) { try { const s = fs.statSync(path.join(root, d, f)); if (now - s.mtimeMs < days * 86400000 && s.size > 400) all.push({ file: path.join(root, d, f), key: f.slice(0, -6), at: s.mtimeMs, size: s.size }); } catch { /* just went away */ } } }
    all.sort((a, b) => b.at - a.at); const app = this.appIndex(); const out = [];
    for (const x of all) {
      if (out.length >= max) break; if (open.has(x.key)) continue; const h = this.headOf(x); if (!h.cwd || !h.title || !h.where || h.where === 'script') continue; if (workDir && inside(h.cwd, workDir)) continue; const a = app.get(x.key); if (a?.archived) continue;
      const pr = projectFor(h.cwd, projects); const s = { key: x.key, ai: 'claude', title: (a?.title || h.title).slice(0, 120), state: 'closed', needs: null, where: h.where, cwd: h.cwd, host: a?.host || null, open: false }; out.push({ ...s, since: x.at, startedAt: null, project: pr?.id || null, folder: path.basename(h.cwd), job: null, go: ways(s) });
    }
    return out;
  }
  // title and folder sit in the first and the last lines of a conversation's file
  headOf(x) {
    const sig = `${x.at}:${x.size}`; const c = this.heads.get(x.key); if (c?.sig === sig) return c; const o = { sig, cwd: c?.cwd || '', where: c?.where || null, title: '' };
    try {
      const fd = fs.openSync(x.file, 'r'); const part = (from, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, from); return b.toString('utf8').split('\n').filter((l) => l.length < 60000 && /"(custom-title|ai-title|cwd|entrypoint)"/.test(l)).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); };
      const n = Math.min(65536, x.size); const tail = part(x.size - n, n); const head = x.size > n ? part(0, n) : []; fs.closeSync(fd); const all = [...head, ...tail]; const own = all.filter((e) => e.type === 'custom-title').at(-1); const ai = all.filter((e) => e.type === 'ai-title').at(-1); const l = all.filter((e) => e.cwd && e.entrypoint); const dir = path.basename(path.dirname(x.file));
      const w = l.find((e) => e.cwd.replace(/[^A-Za-z0-9]/g, '-') === dir) || l[0]; // where it was started: that is where it can be carried on
      o.title = String(own?.customTitle || ai?.aiTitle || c?.title || '').replace(/\s+/g, ' ').trim(); if (w) { o.cwd = w.cwd; o.where = WHERE[w.entrypoint] || null; }
    } catch { /* not readable */ }
    this.heads.set(x.key, o); if (this.heads.size > 300) this.heads.delete(this.heads.keys().next().value); return o;
  }
  // The desktop app's own list knows its names, what is archived, and the id its links use.
  appIndex() {
    const now = this.now(); if (this.app && now - this.app.at < 60000) return this.app.map; const map = new Map(); const old = this.app?.files || new Map(); const files = new Map();
    const walk = (d, deep) => { let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of l) { const f = path.join(d, e.name); if (e.isDirectory()) { if (deep < 3) walk(f, deep + 1); } else if (/^local_[\w-]+\.json$/.test(e.name)) { try { const m = fs.statSync(f).mtimeMs; let r = old.get(f); if (r?.m !== m) { const o = JSON.parse(fs.readFileSync(f, 'utf8')); r = { m, key: o.cliSessionId || null, host: o.sessionId || null, title: String(o.title || ''), archived: Boolean(o.isArchived) }; } files.set(f, r); if (r.key && (!map.has(r.key) || map.get(r.key).archived)) map.set(r.key, r); } catch { /* being written */ } } } };
    for (const d of this.appDirs) walk(d, 0); this.app = { at: now, map, files }; return map;
  }
}
function appDirs(home, env, platform) {
  if (platform === 'darwin') return [path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code-sessions')]; if (platform !== 'win32') return [path.join(home, '.config', 'Claude', 'claude-code-sessions')];
  const out = env.APPDATA ? [path.join(env.APPDATA, 'Claude', 'claude-code-sessions')] : []; if (env.LOCALAPPDATA) { const b = path.join(env.LOCALAPPDATA, 'Claude-Data'); try { for (const d of fs.readdirSync(b)) out.push(path.join(b, d, 'claude-code-sessions')); } catch { /* not this version of the app */ } } return out;
}
export { same };
