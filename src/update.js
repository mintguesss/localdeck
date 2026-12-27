// LocalDeck updating itself: only when it was cloned from git, only forward,
// never over changes of your own (npm's touches to the lock file aside), and
// only when somebody asks, or has asked for it once and for all (auto-update.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './util/exec.js';
import { readNote, writeNote } from './update-guard.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); const FRESH = 10 * 60000;
const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };

// Will something start LocalDeck again when it ends?
export function supervised({ platform = process.platform, env = process.env, ppid = process.ppid, processes = [] } = {}) {
  if (platform === 'win32') { const p = processes.find((x) => x.pid === ppid); return Boolean(p && /powershell/i.test(p.name || '') && /-EncodedCommand/i.test(p.cmd || '')); }
  return platform === 'darwin' ? ppid === 1 : Boolean(env.INVOCATION_ID);
}

export class Updater {
  constructor({ root = ROOT, exec = run, now = () => Date.now(), docker = fs.existsSync('/.dockerenv') } = {}) { Object.assign(this, { root, exec, now, docker }); this.last = null; this.busy = false; }
  git(args, timeout = 20000) { return this.exec('git', ['-C', this.root, ...args], { timeout, env: QUIET }); }
  async check({ force = false } = {}) {
    if (!force && this.last && this.now() - this.last.at < FRESH) return this.last;
    const say = (o) => { this.last = { at: this.now(), can: false, behind: 0, commits: [], why: '', ...o }; return this.last; };
    if (this.docker) return say({ why: 'docker' }); if (!fs.existsSync(path.join(this.root, '.git'))) return say({ why: 'no-git' });
    const up = await this.git(['rev-parse', '--abbrev-ref', '@{u}']); if (!up.ok) return say({ why: 'no-branch' });
    const f = await this.git(['fetch', '--quiet'], 60000); if (!f.ok) return say({ why: 'offline' });
    const [ab, dirty, log] = await Promise.all([this.git(['rev-list', '--left-right', '--count', 'HEAD...@{u}']), this.git(['status', '--porcelain', '--untracked-files=no', '--', '.', ':!package-lock.json']), this.git(['log', '--format=%s', '-20', 'HEAD..@{u}'])]);
    const [ahead, behind] = ab.stdout.trim().split(/\s+/).map(Number); const commits = log.stdout.split(/\r?\n/).filter(Boolean).map((s) => s.slice(0, 160));
    if (!behind) return say({ ahead, own: Boolean(dirty.stdout.trim()) }); if (dirty.stdout.trim()) return say({ behind, commits, why: 'own-changes' }); if (ahead) return say({ behind, commits, why: 'diverged' });
    return say({ can: true, behind, commits });
  }
  // the commits that are not here yet, newest first, and where they come from
  async coming(max = 6) { return (await this.git(['rev-list', `--max-count=${max}`, 'HEAD..@{u}'])).stdout.split(/\s+/).filter(Boolean); }
  async remote() { const r = await this.git(['rev-parse', '--abbrev-ref', '@{u}']); return (await this.git(['remote', 'get-url', r.stdout.trim().split('/')[0] || 'origin'])).stdout.trim(); }
  // Brings the files up to date, or up to one commit. The caller restarts.
  async apply({ to = '', auto = false } = {}) {
    if (this.busy) return { ok: false, code: 'busy' }; this.busy = true;
    try {
      const c = await this.check({ force: true }); if (!c.can) return { ok: !c.why, code: c.why || 'current' }; const lock = () => { try { return fs.readFileSync(path.join(this.root, 'package-lock.json'), 'utf8').replace(/"version": "[^"]*"/, ''); } catch { return ''; } };
      const before = lock(); await this.git(['checkout', '--', 'package-lock.json']); const head = async () => (await this.git(['rev-parse', 'HEAD'])).stdout.trim(); const from = await head(); const r = await this.git(['merge', '--ff-only', to || '@{u}'], 60000); if (!r.ok) return { ok: false, code: 'failed', message: (r.stderr || r.error || '').trim().split(/\r?\n/).pop().slice(0, 200) };
      let packages = true; if (lock() !== before && fs.existsSync(path.join(this.root, 'node_modules'))) { const n = this.npm(); packages = Boolean(n) && (await this.exec(n[0], [...n[1], 'ci', '--omit=dev', '--no-fund', '--no-audit'], { cwd: this.root, timeout: 300000 })).ok; }
      const now = await head(); const n = Number((await this.git(['rev-list', '--count', `${from}..${now}`])).stdout) || 0;
      writeNote(this.root, { from, to: now, at: new Date(this.now()).toISOString(), n, auto, starts: 0, bad: readNote(this.root)?.bad || [] }); this.last = null; return { ok: true, n, packages };
    } finally { this.busy = false; }
  }
  // npm next to this node, started without a shell
  npm() { const cli = [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((f) => fs.existsSync(f)); return cli ? [process.execPath, [cli]] : null; }
}
