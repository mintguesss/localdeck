// Which AI sessions are open on this computer, and is one of them waiting for
// the owner? Claude Code answers that itself (`claude agents --json`); it is
// asked again only when one of its session files changed. The other tools tell
// LocalDeck through a hook. Kept: tool, folder, state and title. Never what was
// said.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
export const inside = (dir, root) => { const d = path.resolve(dir).toLowerCase(); const r = path.resolve(root).toLowerCase(); return d === r || d.startsWith(r.endsWith(path.sep) ? r : r + path.sep); };
export function projectFor(dir, projects) { if (!dir) return null; return projects.filter((p) => inside(dir, p.path)).sort((a, b) => b.path.length - a.path.length)[0] || null; }

const WHERE = { 'claude-vscode': 'VS Code', 'claude-desktop': 'desktop', cli: 'terminal', 'sdk-cli': 'script', 'sdk-ts': 'script', 'sdk-py': 'script' };
const WAIT = { 'permission prompt': 'ok', 'sandbox request': 'ok', 'input needed': 'answer', 'dialog open': 'answer' };
// hook events, under the names the different tools use
const EVENTS = { sessionstart: 'idle', userpromptsubmit: 'busy', beforeagent: 'busy', preinvocation: 'busy', posttooluse: 'busy', permissionrequest: 'waiting', stop: 'idle', stopfailure: 'idle', afteragent: 'idle', interrupt: 'idle', sessionend: 'gone' };

export class SessionBook {
  constructor({ home = os.homedir(), exec, find = () => null, now = Date.now } = {}) { this.dir = path.join(home, '.claude', 'sessions'); this.exec = exec; this.find = find; this.now = now; this.claude = []; this.sig = ''; this.at = 0; this.seen = new Map(); this.told = new Map(); this.busy = false; }

  files() { try { return fs.readdirSync(this.dir).filter((f) => f.endsWith('.json')).map((f) => { const s = fs.statSync(path.join(this.dir, f)); return { f, k: `${f}:${s.mtimeMs}:${s.size}` }; }); } catch { return []; } }
  // extra facts from the session file, when it has them
  extra(pid) { try { const o = JSON.parse(fs.readFileSync(path.join(this.dir, `${Number(pid)}.json`), 'utf8')); return { where: WHERE[o.entrypoint] || null, since: Number(o.statusUpdatedAt) || null }; } catch { return {}; } }

  async refresh({ force = false } = {}) {
    const l = this.files(); const sig = l.map((x) => x.k).join('|'); const now = this.now(); if (this.busy || (!force && sig === this.sig && now - this.at < 60000)) return false; const f = l.length ? this.find('claude') : null;
    if (!f) { this.claude = []; this.sig = sig; this.at = now; return true; }
    this.busy = true;
    try {
      const r = await this.exec(f.file, [...f.pre, 'agents', '--json'], { timeout: 20000 }); const rows = JSON.parse(r.stdout); if (!Array.isArray(rows)) throw new Error('unexpected answer');
      this.claude = rows.filter((x) => x.cwd).slice(0, 60).map((x) => { const e = x.pid ? this.extra(x.pid) : {}; const state = x.status === 'waiting' || x.state === 'blocked' ? 'waiting' : x.status === 'busy' || x.state === 'working' ? 'busy' : 'idle'; return { key: x.sessionId || x.id || `pid-${x.pid}`, ai: 'claude', cwd: x.cwd, title: String(x.name || '').slice(0, 120), state, needs: state === 'waiting' ? WAIT[x.waitingFor] || 'answer' : null, where: e.where || (x.kind === 'background' ? 'background' : null), startedAt: x.startedAt || null, since: e.since || null }; });
      this.sig = sig; this.at = now;
    } catch { this.at = now; /* an older version: keep what we have */ } finally { this.busy = false; }
    return true;
  }

  // a hook of Codex, Grok, Antigravity or Gemini CLI
  hook(ai, b = {}) {
    const key = String(b.session_id || b.sessionId || b.conversationId || '').slice(0, 80); const cwd = String(b.cwd || b.workspaceRoot || b.workspacePaths?.[0] || ''); const name = String(b.hook_event_name || b.hookEventName || '').toLowerCase(); if (!key || !name) return false;
    let state = EVENTS[name]; const kind = b.notification_type || b.notificationType || ''; if (name === 'notification') state = /permission|elicit|needs_input/i.test(kind) ? 'waiting' : undefined; if (!state) return false; if (state === 'gone') return this.told.delete(key);
    const old = this.told.get(key); const now = this.now(); this.told.set(key, { key, ai, cwd: cwd || old?.cwd || '', title: '', state, needs: state === 'waiting' ? 'ok' : null, where: null, startedAt: old?.startedAt || now, since: old?.state === state ? old.since : now, heard: now });
    if (this.told.size > 200) this.told.delete(this.told.keys().next().value); return true;
  }

  list({ projects = [], jobs = new Map(), workDir = '' } = {}) {
    const now = this.now();
    // a tool that was closed without saying goodbye
    for (const [k, x] of this.told) { if (now - x.heard > 24 * 3600000) this.told.delete(k); else if (x.state !== 'idle' && now - x.heard > 45 * 60000) Object.assign(x, { state: 'idle', needs: null, since: x.heard }); }
    const rows = [...this.claude, ...this.told.values()].map((x) => {
      const p = this.seen.get(x.key); const since = x.since || (p?.state === x.state ? p.since : now); this.seen.set(x.key, { state: x.state, since });
      const job = jobs.get(x.key) || (workDir && x.cwd && inside(x.cwd, workDir) ? path.basename(path.relative(workDir, x.cwd).split(path.sep)[0]) : null); const pr = projectFor(x.cwd, projects);
      return { key: x.key, ai: x.ai, title: x.title, state: x.state, needs: x.needs, where: x.where, since, startedAt: x.startedAt, project: pr?.id || null, folder: path.basename(path.resolve(x.cwd || '.')), job };
    });
    if (this.seen.size > 400) this.seen = new Map([...this.seen].slice(-200));
    const rank = { waiting: 0, busy: 1, idle: 2 }; return rows.sort((a, b) => rank[a.state] - rank[b.state] || b.since - a.since);
  }
}
export { same };
