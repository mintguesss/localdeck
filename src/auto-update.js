// LocalDeck keeping itself up to date, on computers whose owner said so
// (config.update.auto; off unless switched on, each computer for itself).
// It takes a version only when no check on GitHub failed for it and the ones for
// this system passed, while nothing is at work here, and where something starts
// LocalDeck again after it ends. A version that did not start is taken back (update-guard.js) and not
// tried again. The rules for the files are update.js's: forward only, never
// over changes of the owner's.
import fs from 'node:fs';
import path from 'node:path';
import { readNote, writeNote } from './update-guard.js';
import { repoOf } from './repofolio.js';

const LOOK = 3 * 3600000; const HOUR = 3600000; const SOON = 10 * 60000; // how often GitHub is asked: for something new, for a better one than the one that failed, and while a new version only has to wait
const FINE = ['success', 'neutral', 'skipped'];
const SYSTEM = { win32: /windows|win32/i, darwin: /macos|darwin|osx/i, linux: /linux|ubuntu|debian/i }; // how a check's name says which system it ran on

// Which build this is: the version and the commit, for a page to notice that it is older than the program.
export function buildOf(root, version) {
  const read = (f) => { try { return fs.readFileSync(path.join(root, '.git', f), 'utf8').trim(); } catch { return ''; } }; const h = read('HEAD'); const ref = h.startsWith('ref: ') ? h.slice(5) : '';
  const sha = ref ? read(ref) || read('packed-refs').split('\n').find((l) => l.endsWith(` ${ref}`))?.split(' ')[0] || '' : h; return `${version}${/^[0-9a-f]{40}$/.test(sha) ? `-${sha.slice(0, 10)}` : ''}`;
}

// What GitHub's checks say about one commit: passed, running, failed, unrun or
// none. A cancelled check says nothing (GitHub cancels a job for which it has no
// free machine, macOS most of all). It only holds a version back (unrun) when
// nothing else has tried that version on a system like this one.
export async function checksOf(full, sha, { fetchImpl = fetch, platform = process.platform } = {}) {
  const r = await fetchImpl(`https://api.github.com/repos/${full}/commits/${sha}/check-runs?per_page=100`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'localdeck' }, signal: AbortSignal.timeout(15000) });
  if (r.status === 403 || r.status === 429) return 'later'; if (!r.ok) return 'none'; const l = (await r.json()).check_runs || [];
  if (!l.length) return 'none'; const cut = (x) => x.conclusion === 'cancelled'; if (l.some((x) => x.status === 'completed' && !cut(x) && !FINE.includes(x.conclusion))) return 'failed';
  if (l.some((x) => x.status !== 'completed')) return 'running'; if (!l.some(cut)) return 'passed';
  const mine = l.filter((x) => SYSTEM[platform]?.test(x.name || '')); return mine.some((x) => x.conclusion === 'success') && !mine.some(cut) ? 'passed' : 'unrun';
}

// What would be broken off by a restart, or whom it would disturb.
export function atWork(hub, now = Date.now()) {
  if (hub.aiJobs?.list?.().some((j) => ['looking', 'changing'].includes(j.state)) || hub.outbox?.list?.().some((x) => ['sending', 'running'].includes(x.state))) return 'ai';
  if (hub.previews?.list?.().some((x) => ['installing', 'starting', 'up'].includes(x.state))) return 'preview';
  if (hub.share?.moving?.()) return 'files';
  if ([...(hub.scheduler?.leases?.values?.() || [])].some((l) => l.state === 'granted')) return 'model';
  return now - (hub.touchedAt || 0) < 10 * 60000 ? 'you' : '';
}

export class AutoUpdate {
  constructor({ demo = false, updater, on, busy, again, restart, audit = () => {}, version = '', fetchImpl, platform, now = () => Date.now(), logger = console }) { Object.assign(this, { demo, updater, on, busy, again, restart, audit, version, fetchImpl, platform, now, logger }); this.at = 0; this.state = ''; this.why = ''; }
  say(state, why = '') { this.state = state; this.why = why; return state; }
  // after a start: the new version is up, so its note is closed and kept to be shown
  started() {
    if (this.demo) return;    this.note = null; const n = readNote(this.updater.root); if (!n) return; if (!n.up) writeNote(this.updater.root, { ...n, up: true, version: this.version, upAt: new Date(this.now()).toISOString() });
    else if (n.back && !n.told) { writeNote(this.updater.root, { ...n, told: true }); this.audit({ actor: 'auto', action: 'update-back', ok: false, message: n.from.slice(0, 7) }); }
  }
  get last() { if (this.demo) return null; const n = this.note ||= readNote(this.updater.root) || {}; return n.up && (n.version || n.back) ? { at: n.back ? n.backAt : n.upAt, version: n.back ? '' : n.version, back: Boolean(n.back), auto: Boolean(n.auto), n: n.n || 0 } : null; }
  alerts() { const l = this.last; return l?.back && this.now() - Date.parse(l.at) < 3 * 86400000 ? [{ key: 'update-back', level: 'warn', title: 'The new LocalDeck did not start', body: 'It went back to the version before and leaves that one out.', tk: 'al_upback', bk: 'al_upback_b' }] : []; }
  info() { if (this.demo) return { on: Boolean(this.on()), state: this.on() ? 'current' : 'off', why: '', at: new Date(this.now() - 25 * 60000).toISOString(), last: null }; return { on: Boolean(this.on()), state: this.on() ? this.state : 'off', why: this.on() ? this.why : '', at: this.at ? new Date(this.at).toISOString() : null, last: this.last }; }
  // called every few minutes; most of the time there is nothing to do
  async step({ now: ask = false } = {}) {
    if (!this.on()) return this.say('off'); if (this.going) return this.state; const wait = this.state === 'busy' || ['running', 'later'].includes(this.why) ? SOON : this.state === 'checks' ? HOUR : LOOK; if (!ask && this.at && this.now() - this.at < wait) return this.state;
    this.going = true; this.at = this.now();
    try {
      const c = await this.updater.check({ force: true }); if (c.why) return this.say('cannot', c.why); if (!this.again()) return this.say('cannot', 'by-hand'); if (!c.behind) return this.say('current');
      const full = repoOf(await this.updater.remote()); if (!full) return this.say('checks', 'none'); const bad = new Set(readNote(this.updater.root)?.bad || []);
      let to = ''; const said = []; for (const sha of await this.updater.coming()) { const k = bad.has(sha) ? 'back' : await checksOf(full, sha, { fetchImpl: this.fetchImpl, platform: this.platform }).catch(() => 'later'); if (k === 'passed') { to = sha; break; } if (['running', 'later'].includes(k)) return this.say('checks', k); said.push(k); }
      if (!to) return this.say('checks', ['failed', 'back', 'unrun'].find((k) => said.includes(k)) || 'none'); const w = this.busy(); if (w) return this.say('busy', w);
      const r = await this.updater.apply({ to, auto: true }); this.audit({ actor: 'auto', action: 'update', ok: r.ok, message: r.code || `${r.n} commits` }); if (!r.ok) return this.say('cannot', r.code || 'failed'); if (!r.n) return this.say('current');
      this.say('restart'); this.restart?.(); return this.state;
    } catch (e) { this.logger.warn(`update: ${e.message}`); return this.say('cannot', 'offline'); } finally { this.going = false; }
  }
}
