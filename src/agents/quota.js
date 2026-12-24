// Is there enough of a subscription's limit left to hand over more work, and if
// not, from when on? LocalDeck asks the tool itself and never touches its
// sign-in: Claude Code answers `/usage` without using anything up, Codex answers
// over its app server. The others do not say, so their refusal is what tells.
// Kept: how full each window is and when it starts over. No tokens, no costs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cleanEnv } from './run.js';

const MIN = 60000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEK_FULL = 97; // the week is not something to save up; it only counts when it is as good as gone

// ---------- reading times the way the tools write them ----------
// how far another time zone is from this computer's, at that moment
function apart(zone, ms) {
  if (!zone) return 0; try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms).map((x) => [x.type, Number(x.value)])); const d = new Date(ms);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  } catch { return 0; }
}
// "Dec 23, 4:50pm (Asia/Taipei)", "Mon 12:00am", "3:45pm", "in 2 hours 5 minutes"
export function whenIn(text, now = Date.now()) {
  const s = String(text || ''); const span = s.match(/\bin ((?:\d+\s*(?:days?|hours?|minutes?|mins?|seconds?|secs?|[dhms])\b[\s,]*(?:and\s+)?)+)/i);
  if (span) { let ms = 0; for (const [, n, u] of span[1].matchAll(/(\d+)\s*([dhms])/gi)) ms += Number(n) * { d: DAY, h: HOUR, m: MIN, s: 1000 }[u.toLowerCase()]; return ms ? now + ms : null; }
  const m = s.match(/(?:\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+)?(?:at\s+)?\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([\w/+-]+)\))?/i); if (!m) return null;
  const [, wd, mon, day, h, mi, ap, zone] = m; const shift = apart(zone, now); const there = new Date(now + shift); const d = new Date(there); d.setHours((Number(h) % 12) + (/pm/i.test(ap) ? 12 : 0), Number(mi || 0), 0, 0);
  if (mon) { d.setMonth(MONTHS.indexOf(mon.toLowerCase()), Number(day)); if (d < there - 180 * DAY) d.setFullYear(d.getFullYear() + 1); } else if (wd) { d.setDate(d.getDate() + ((DAYS.indexOf(wd.toLowerCase()) - d.getDay() + 7) % 7)); if (d <= there) d.setDate(d.getDate() + 7); } else if (d <= there) d.setDate(d.getDate() + 1);
  return d.getTime() - shift;
}
export const refused = (text) => /hit (?:your|the) [\w ]*limit|usage limit|session limit|weekly limit|rate.?limit|quota (?:exceeded|exhausted|reached)|exceeded your .*quota|resource.?exhausted|out of (?:credits|quota)|\b429\b/i.test(String(text || ''));

// ---------- what each tool says ----------
export function fromUsageText(text, now = Date.now()) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^Current (session|week)(?: \(([^)]+)\))?:\s*(\d+(?:\.\d+)?)% used/i); if (!m) continue; const all = !m[2] || /all/i.test(m[2]); if (m[1].toLowerCase() === 'week' && !all) continue; // a limit of one model does not stop the others
    out.push({ id: m[1].toLowerCase() === 'week' ? 'week' : '5h', used: Number(m[3]), resetsAt: whenIn(line.match(/resets (.+)$/i)?.[1], now) });
  }
  return out;
}
// what Claude Code adds to every answer it streams
export function fromEvent(i = {}) {
  const w = i.unifiedWindows || {}; const one = (id, x) => x && { id, used: Math.round((Number(x.utilization) || 0) * 1000) / 10, resetsAt: Number(x.resetsAt) ? Number(x.resetsAt) * 1000 : null };
  return { windows: [one('5h', w.five_hour), one('week', w.seven_day)].filter(Boolean), refused: i.status === 'rejected' && !i.isUsingOverage, until: Number(i.resetsAt) ? Number(i.resetsAt) * 1000 : null };
}
export function fromCodex(r = {}) {
  const b = r.rateLimitsByLimitId?.codex || r.rateLimits || {}; const name = (x) => (x.windowDurationMins >= 5 * 1440 ? 'week' : '5h');
  return [b.primary, b.secondary].filter((x) => x && Number.isFinite(Number(x.usedPercent))).map((x) => ({ id: name(x), used: Number(x.usedPercent), resetsAt: Number(x.resetsAt) ? Number(x.resetsAt) * 1000 : null }));
}

const READ = {
  async claude(f, { exec, dir, env }) {
    fs.mkdirSync(dir, { recursive: true }); const r = await exec(f.file, [...f.pre, '-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--tools', '', '--max-turns', '1', '--model', 'haiku'], { timeout: 30000, cwd: dir, env, envOnly: true });
    let o; try { o = JSON.parse(r.stdout); } catch { return { windows: null }; }
    // an older version takes it for a question and spends a little on it: once is enough
    if (o.local_command !== 'usage' && Number(o.num_turns) > 0) return { windows: null, never: true }; return { windows: fromUsageText(o.result) };
  },
  codex: (f, { spawnImpl, env }) => new Promise((resolve) => {
    let c; let buf = ''; const end = (v) => { clearTimeout(t); try { c?.kill(); } catch { /* gone */ } resolve({ windows: v }); }; const t = setTimeout(() => end(null), 15000);
    try { c = spawnImpl(f.file, [...f.pre, 'app-server'], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { return end(null); }
    const say = (o) => c.stdin.write(`${JSON.stringify(o)}\n`); c.on('error', () => end(null)); c.on('close', () => end(null)); c.stdin.on('error', () => {});
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { let o; try { o = JSON.parse(buf.slice(0, i)); } catch { o = {}; } buf = buf.slice(i + 1); if (o.id === 1) { say({ method: 'initialized', params: {} }); say({ method: 'account/rateLimits/read', id: 2 }); } if (o.id === 2) return end(o.result ? fromCodex(o.result) : null); } });
    say({ method: 'initialize', id: 1, params: { clientInfo: { name: 'localdeck', title: 'LocalDeck', version: '1' } } });
  }),
};

export class Quota {
  constructor({ find = () => null, exec, dir, env = process.env, hide = () => [], now = Date.now, stopAt = () => 80, spawnImpl = spawn, onChange = () => {} } = {}) { Object.assign(this, { find, exec, dir, env, hide, now, stopAt, spawnImpl, onChange }); this.map = new Map(); this.busy = new Map(); }
  get(ai) { return this.map.get(ai) || null; }
  put(ai, o) { const was = JSON.stringify(this.brief(ai)); this.map.set(ai, { ...this.map.get(ai), ...o }); if (JSON.stringify(this.brief(ai)) !== was) this.onChange(ai); }

  // told by a program that just ran
  learn(ai, info) { if (info?.windows?.length) this.put(ai, { windows: info.windows, at: this.now() }); if (info?.refused) this.block(ai, info.until); }
  // it said no: until then, or an hour when it did not say
  block(ai, until = null) { const now = this.now(); this.put(ai, { blocked: until && until > now ? until + MIN : now + HOUR }); }
  free(ai) { if (this.map.has(ai)) this.put(ai, { blocked: null }); }

  async check(ai, { maxAge = 2 * MIN } = {}) {
    const cur = this.map.get(ai); if (!READ[ai] || cur?.never || (cur?.asked && this.now() - cur.asked < maxAge)) return this.verdict(ai); if (this.busy.has(ai)) return this.busy.get(ai); const f = this.find(ai); if (!f) return this.verdict(ai);
    const p = READ[ai](f, { exec: this.exec, dir: path.join(this.dir, 'quota'), env: cleanEnv(this.env, this.hide()), spawnImpl: this.spawnImpl }).catch(() => ({ windows: null })).then((r) => {
      const now = this.now(); if (r.windows?.length) { const full = r.windows.some((w) => w.used >= 100 && w.resetsAt > now); this.put(ai, { windows: r.windows, at: now, asked: now, ...(full ? {} : { blocked: null }) }); } else this.put(ai, { asked: now, never: Boolean(r.never) }); return this.verdict(ai);
    }).finally(() => this.busy.delete(ai)); this.busy.set(ai, p); return p;
  }

  // ok: send. wait: not before `until`. unknown: this tool does not say, so just try.
  verdict(ai) {
    const c = this.map.get(ai); const now = this.now(); if (c?.blocked > now) return { state: 'wait', until: c.blocked, why: 'refused' }; if (!c?.windows?.length) return { state: 'unknown' };
    const live = this.live(c.windows, now); const full = live.filter((w) => w.used >= (w.id === 'week' ? WEEK_FULL : this.stopAt())); if (!full.length) return { state: 'ok' };
    const last = full.sort((a, b) => (b.resetsAt || Infinity) - (a.resetsAt || Infinity))[0]; return { state: 'wait', until: last.resetsAt || null, why: last.id };
  }
  live(l, now) { return l.map((w) => (w.resetsAt && w.resetsAt <= now ? { ...w, used: 0, resetsAt: null } : w)); } // that window is over
  brief(ai) { const c = this.map.get(ai); return c ? { ...this.verdict(ai), windows: c.windows ? this.live(c.windows, this.now()) : [], at: c.at || null } : null; }
  all() { return Object.fromEntries([...this.map.keys()].map((k) => [k, this.brief(k)])); }
}
// Two computers signed in to the same subscription see the same windows start over at the same minute.
export const sameAccount = (a, b) => (a || []).some((x) => x.resetsAt && (b || []).some((y) => y.id === x.id && y.resetsAt && Math.abs(x.resetsAt - y.resetsAt) < 3 * MIN));
export const canRead = (ai) => Boolean(READ[ai]);
