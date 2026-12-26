// A list of work handed over in one go. Each piece goes to the computer that has
// the project and the most room; one that drops off while it is still only
// looking hands its piece to the next. Reading and planning is all that happens
// by itself: every plan waits for the owner before a file is touched, and the
// changes wait again before they go into the project. (Both are src/agents/jobs.js,
// on whichever computer it is.) What came of all of it is told in one place.
import crypto from 'node:crypto';
import { idlest } from './crew.js';
import { refused } from './agents/quota.js';
import { describeTask } from './agents/tasks.js';

const MIN = 60000; const DAY = 24 * 60 * MIN; const GONE_MS = 90000; const KEEP = 12; export const MAX_ITEMS = 30;
const no = (code, message = code) => ({ ok: false, code, message }); const id = () => crypto.randomBytes(6).toString('hex');
const WORKING = ['waiting', 'looking', 'changing']; const YOURS = ['plan', 'answer', 'review']; // everything else is over
const busy = (x) => ['looking', 'changing'].includes(x.phase);
// one word for a whole batch: working, yours (it waits for the owner), over
export const stageOf = (b) => (b.items.some((x) => WORKING.includes(x.phase)) ? 'working' : b.items.some((x) => YOURS.includes(x.phase)) ? 'yours' : 'over');

export function cleanItems(list) {
  const out = []; for (const x of Array.isArray(list) ? list.slice(0, MAX_ITEMS) : []) {
    const text = String(x?.text || '').trim().slice(0, 4000); if (text.length < 3) continue; const key = String(x.key || '').slice(0, 300); const c = String(x.c || '').slice(0, 60); const pid = String(x.pid || '').slice(0, 80); if (!key && !(c && pid)) continue;
    out.push({ id: id(), text, key, c, pid, name: String(x.name || '').slice(0, 100), on: String(x.on || 'auto').slice(0, 60), ...(x.todo?.id ? { todo: { c: String(x.todo.c || '').slice(0, 60), pid: String(x.todo.pid || '').slice(0, 80), id: String(x.todo.id).slice(0, 40) } } : {}), phase: 'waiting', why: '', at: null, tries: 0, left: [], moved: [], not: [] });
  } return out;
}

export class Batches {
  // rows(): every computer as fleet.all() has it; call(computer, path, {method, body}): its API, this one's own included
  constructor({ rows, call, load = () => [], save = () => {}, audit = () => {}, tell = () => {}, onChange = () => {}, now = Date.now, parallel = () => 2, everyMs = 6000 }) {
    Object.assign(this, { rows, call, audit, tell, onChange, now, parallel, everyMs }); this.list = (load() || []).filter((b) => Array.isArray(b?.items)); this.save = () => save(this.list); this.day = {}; this.last = 0;
  }
  get(bid) { return this.list.find((b) => b.id === bid) || null; }
  brief() { return this.list.map((b) => ({ id: b.id, at: b.at, stage: stageOf(b), n: b.items.length, you: b.items.filter((x) => YOURS.includes(x.phase)).length })); }
  all() { return this.list.map((b) => this.view(b.id)); }
  view(bid) { const b = this.get(bid); return b && { ...b, stage: stageOf(b), items: b.items.map(({ left, not, ...x }) => x) }; }
  changed() { this.save(); this.onChange(); }

  add({ items, ai = 'claude', lang = 'en' }) {
    const l = cleanItems(items); if (!l.length) return no('nothing'); const b = { id: id(), at: new Date(this.now()).toISOString(), ai: String(ai).slice(0, 20), lang: /^zh/i.test(lang) ? 'zh-TW' : 'en', items: l, told: '' };
    this.list.unshift(b); const over = this.list.filter((x) => stageOf(x) === 'over').slice(KEEP); this.list = this.list.filter((x) => !over.includes(x)); this.audit({ action: 'batch-add', what: `${l.length}`, ok: true }); this.changed(); this.last = 0; return { ok: true, id: b.id };
  }

  // ---------- going round ----------
  async tick(force = false) {
    const now = this.now(); if (this.at || (!force && now - this.last < this.everyMs)) return; const live = this.list.filter((b) => stageOf(b) === 'working' || b.items.some((x) => x.left.length) || (stageOf(b) === 'yours' && now - (b.seen || 0) > 30000)); if (!live.length) return;
    this.at = true; this.last = now; const was = JSON.stringify(this.list); try { const rows = await this.rows(); for (const b of live) { await this.hear(b, rows); await this.place(b, rows); this.report(b); } } finally { this.at = false; } if (JSON.stringify(this.list) !== was) this.changed();
  }
  // how far each piece is, from the computer that has it
  async hear(b, rows) {
    b.seen = this.now(); await Promise.all(b.items.map(async (x) => {
      x.left = (await Promise.all(x.left.map(async (o) => { if (!rows.find((r) => r.name === o.c)?.ok) return this.now() - o.since > 7 * DAY ? null : o; const r = await this.call(o.c, `/api/agents/jobs/${o.job}/stop`, { method: 'POST', body: {} }); return r.data || r.status ? null : o; }))).filter(Boolean); // started there, done elsewhere since
      if (!x.at || !(WORKING.includes(x.phase) || YOURS.includes(x.phase))) return; const r = await this.call(x.at.c, `/api/agents/jobs/${x.at.job}?peek=1`); if (r.data) return this.learn(b, x, r.data);
      if (r.status === 404) return void Object.assign(x, { phase: 'failed', error: 'gone', at: null }); if (r.status) return;
      x.silent ||= this.now(); if (x.phase === 'looking' && this.now() - x.silent > GONE_MS && this.other(x, rows)) this.away(x, 'gone'); // it has only read so far, so another one can do it
    }));
  }
  other(x, rows) { return x.on === 'auto' && x.key && idlest(rows, x.key, { ai: x.ai || 'claude' }).some((o) => o.name !== x.at?.c && !x.not.includes(o.name)); }
  away(x, why) { x.left.push({ c: x.at.c, job: x.at.job, since: this.now() }); x.moved.push({ from: x.at.c, why }); Object.assign(x, { at: null, phase: 'waiting', why: '', silent: 0, step: null }); }
  learn(b, x, j) {
    x.silent = 0; const phase = x.closed ? 'closed' : j.phase; const r = j.change || j.look; const err = r?.error || ''; const back = (why) => { x.at = null; x.phase = 'waiting'; x.why = why; x.step = null; };
    if (phase === 'failed' && !j.change && refused(err)) return back('quota'); if ((phase === 'failed' || phase === 'stopped') && !j.change && err === 'LocalDeck restarted' && x.tries < 3) return back('');
    Object.assign(x, { phase, step: j.step || null, can: j.canChange, error: phase === 'failed' ? err.slice(0, 400) || 'failed' : j.message || '', plan: (j.look?.answer || '').slice(0, 8000), did: (j.change?.answer || '').slice(0, 8000), files: j.change?.files?.length || 0, cut: Boolean(r?.cut), ms: (j.look?.ms || 0) + (j.change?.ms || 0), why: '' });
    if (phase === 'taken' && x.todo && !x.todo.done) { x.todo.done = true; this.call(x.todo.c || x.at.c, '/api/projects/todo', { method: 'POST', body: { id: x.todo.pid, item: x.todo.id, op: 'done' } }).catch(() => {}); }
  }
  async place(b, rows) {
    const load = new Map(); for (const y of this.list) for (const x of y.items) if (x.at && busy(x)) load.set(x.at.c, (load.get(x.at.c) || 0) + 1); const today = new Date(this.now()).toDateString();
    for (const x of b.items) {
      if (x.phase !== 'waiting') continue; x.ai = b.ai; let l = x.key ? idlest(rows, x.key, { ai: b.ai }) : rows.filter((r) => r.ok && r.name === x.c && r.tools?.includes(b.ai) && r.projects?.some((p) => p.id === x.pid)).map((r) => ({ name: r.name, project: x.pid, label: x.name, n: 0, why: [] })); if (x.on !== 'auto') l = l.filter((o) => o.name === x.on);
      const all = l.length; l = l.filter((o) => !x.not.includes(o.name)); if (!l.length) { x.why = all ? 'nobody' : x.on !== 'auto' || !x.key ? 'off' : 'none'; continue; }
      const q = (n) => rows.find((r) => r.name === n)?.quota?.[b.ai]; const free = l.filter((o) => q(o.name)?.state !== 'wait'); if (!free.length) { x.why = 'quota'; x.until = Math.min(...l.map((o) => q(o.name).until || Infinity)); if (!Number.isFinite(x.until)) x.until = null; continue; }
      const left = free.filter((o) => this.day[o.name] !== today); if (!left.length) { x.why = 'daily'; continue; } const room = left.filter((o) => (load.get(o.name) || 0) < this.parallel()); if (!room.length) { x.why = 'busy'; continue; }
      // two pieces of one project stay on one computer: their changes end up in the same copy
      const same = x.key && b.items.find((y) => y !== x && y.key === x.key && y.at && !['failed', 'stopped', 'dropped', 'nochange', 'closed'].includes(y.phase))?.at.c; const near = same && left.find((o) => o.name === same); if (near && !room.includes(near)) { x.why = 'busy'; continue; }
      const to = near || room.map((o) => ({ o, n: o.n + 2 * (load.get(o.name) || 0) })).sort((a, c) => a.n - c.n)[0].o; const r = await this.call(to.name, '/api/agents/jobs', { method: 'POST', body: { kind: 'ask', project: to.project, text: x.text, ai: b.ai, lang: b.lang }, ms: 25000 });
      if (r.data?.ok) { load.set(to.name, (load.get(to.name) || 0) + 1); Object.assign(x, { at: { c: to.name, job: r.data.id, since: this.now() }, phase: 'looking', why: '', until: null, tries: x.tries + 1, silent: 0, because: near ? 'same' : to.why.length ? '' : 'free' }); continue; }
      if (r.code === 'daily-limit') { this.day[to.name] = today; x.why = 'daily'; } else if (r.status) { x.not.push(to.name); x.error = r.error || r.code || ''; x.why = 'nobody'; } else x.why = 'off';
    }
  }
  // Says so once when everything that can be done without the owner is done.
  report(b) { const s = stageOf(b); if (s === b.told || (s === 'working' && b.told === '')) return; b.told = s; const n = (...p) => b.items.filter((x) => p.includes(x.phase)).length; if (s !== 'working') this.tell({ id: b.id, stage: s, n: b.items.length, plans: n('plan', 'answer'), reviews: n('review'), failed: n('failed'), lang: b.lang }); }

  // ---------- the owner ----------
  async act(bid, iid, op, o = {}) {
    const b = this.get(bid); if (!b) return no('gone'); if (op === 'remove') { if (stageOf(b) === 'working') return no('working'); this.list = this.list.filter((x) => x !== b); this.changed(); return { ok: true }; }
    if (!iid) { const pick = { approve: (x) => x.phase === 'plan' && x.can === true, take: (x) => x.phase === 'review', stop: (x) => WORKING.includes(x.phase) }[op]; if (!pick) return no('bad'); const l = b.items.filter(pick); const said = []; for (const x of l) said.push(await this.one(b, x, op, o)); this.last = 0; if (stageOf(b) === 'working') b.told = 'working'; this.changed(); return { ok: said.every((r) => r.ok), n: said.filter((r) => r.ok).length, of: l.length, bad: said.filter((r) => !r.ok) }; }
    const x = b.items.find((y) => y.id === iid); if (!x) return no('gone'); const r = await this.one(b, x, op, o); this.last = 0; if (stageOf(b) === 'working') b.told = 'working'; this.changed(); return r;
  }
  async one(b, x, op, o) {
    const ask = async (what, body = {}) => { const r = await this.call(x.at.c, `/api/agents/jobs/${x.at.job}/${what}`, { method: 'POST', body, ms: 60000 }); return r.data?.ok ? { ok: true } : { ...no(r.code || 'failed', r.error || ''), c: x.at.c, ...(r.files ? { files: r.files } : {}) }; }; const then = (phase) => (r) => { if (r.ok) { x.phase = phase; x.step = null; if (phase === 'taken') this.learn(b, x, { phase, look: { answer: x.plan }, change: { answer: x.did, files: Array(x.files).fill(0) }, canChange: x.can }); } return r; };
    if (op === 'approve') return x.phase === 'plan' && x.at ? ask('approve', { notes: String(o.notes || '').slice(0, 2000) }).then(then('changing')) : no('bad'); if (op === 'take') return x.phase === 'review' ? ask('take').then(then('taken')) : no('bad'); if (op === 'undo') return x.phase === 'taken' && x.at ? ask('undo').then(then('undone')) : no('bad'); if (op === 'drop') return x.phase === 'review' ? ask('drop').then(then('dropped')) : no('bad');
    if (op === 'stop') { if (x.phase === 'waiting') { x.phase = 'stopped'; return { ok: true }; } return busy(x) ? ask('stop').then((r) => { if (r.ok || r.code !== 'peer_silent') { x.phase = 'stopped'; return { ok: true }; } return r; }) : no('bad'); }
    if (op === 'close') { if (!['plan', 'answer'].includes(x.phase)) return no('bad'); x.closed = true; x.phase = 'closed'; return { ok: true }; }
    if (op === 'again') { if (!['failed', 'stopped', 'dropped', 'nochange', 'closed', 'undone'].includes(x.phase)) return no('bad'); Object.assign(x, { phase: 'waiting', at: null, why: '', error: '', plan: '', did: '', files: 0, not: [], tries: 0, closed: false, text: String(o.text || x.text).trim().slice(0, 4000) || x.text }); return { ok: true }; }
    if (op === 'move') { if (!x.at || !x.silent || !this.other(x, await this.rows())) return no('nobody'); this.away(x, 'you'); return { ok: true }; } // its computer is off, and the owner does not want to wait
    return no('bad');
  }
}

// The jobs of this computer, answered the way another one would answer (server/via.js, call).
export const ownJobs = (hub) => async (path, { body = {} } = {}) => {
  const wrap = (r) => (r?.ok ? { status: 200, data: r } : { status: 409, code: r?.code || '', error: r?.message || 'failed', ...(r?.files ? { files: r.files } : {}) });
  if (path === '/api/projects/todo') { const pr = hub.projects.find((p) => p.id === body.id); return pr ? wrap(hub.todos.change(pr.path, { op: body.op, id: body.item })) : { status: 404, code: 'gone' }; }
  if (path === '/api/agents/jobs') { if (hub.config.agents?.enabled === false) return wrap({ message: 'turned off in the config' }); const t = describeTask(hub, body); return wrap(t.ok ? await hub.aiJobs.start(t, { ai: body.ai, lang: body.lang }) : t); }
  const m = path.match(/^\/api\/agents\/jobs\/([a-f0-9]{12})(?:\/(approve|stop|take|undo|drop))?/); if (!m || !hub.aiJobs.map.has(m[1])) return { status: 404, code: 'gone', error: 'unknown job' }; if (!m[2]) return { status: 200, data: hub.aiJobs.view(m[1]) };
  const r = await hub.aiJobs[m[2]](m[1], body); if (r.ok && ['take', 'undo'].includes(m[2])) hub.refreshProjects?.().catch(() => {}); return wrap(r);
};
