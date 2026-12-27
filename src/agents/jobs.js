// Jobs handed to an AI. Every job starts by looking: the AI reads, and answers
// with what it found and a plan. Only when the owner approves that plan may it
// change something, and then only in a copy of the project; the owner sees the
// changes before they go into the project, and can take them out again. What was
// asked for in the assistant skips the plan: the owner has just said what to do.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ask, killTree } from './run.js';
import { agentOf } from './tools.js';
import { canCopy, changesOf, defaultWorkDir, makeCopy, putChanges, removeCopy } from './copies.js';
import { changePrompt, lookPrompt } from './tasks.js';

export const LIMITS = { minutes: { def: 15, min: 1, max: 120 }, turns: { def: 40, min: 3, max: 200 }, perDay: { def: 20, min: 1, max: 200 }, parallel: { def: 2, min: 1, max: 4 }, stopAt: { def: 80, min: 10, max: 100 }, sendMinutes: { def: 60, min: 5, max: 240 } };
export const limitsOf = (a = {}) => Object.fromEntries(Object.entries(LIMITS).map(([k, s]) => { const v = Math.round(Number(a[k])); return [k, v > 0 ? Math.min(s.max, Math.max(s.min, v)) : s.def]; }));
const LIVE = ['queued', 'running']; const KEEP = 40; const MAX_PATCH = 20 * 1048576;
const no = (message, code) => ({ ok: false, message, ...(code ? { code } : {}) });
const newId = () => crypto.randomBytes(6).toString('hex');

// one word for where a job stands
export function phase(j) {
  const l = j.look; const c = j.change;
  if (j.decision) return j.decision; // taken | dropped | undone
  if (c) return LIVE.includes(c.state) ? 'changing' : c.state !== 'done' ? 'failed' : c.files?.length ? 'review' : 'nochange';
  if (l.state === 'done') return j.plan ? 'plan' : 'answer'; return LIVE.includes(l.state) ? 'looking' : l.state === 'stopped' ? 'stopped' : 'failed';
}

export class Jobs {
  constructor({ toolbox, stateDir, workDir = defaultWorkDir(), limits = () => limitsOf(), hide = () => [], mcp = () => null, audit = () => {}, onQuota = () => {}, onChange = () => {}, onPut = () => {}, askImpl = ask, copies = { canCopy, makeCopy, changesOf, putChanges, removeCopy }, env = process.env, logger = console }) {
    Object.assign(this, { toolbox, stateDir, workDir, limits, hide, mcp, audit, onQuota, onChange, onPut, askImpl, copies, env, logger }); this.dir = path.join(stateDir, 'jobs'); this.map = new Map(); this.running = new Map(); this.queue = []; this.left = [];
    let l = []; try { l = JSON.parse(fs.readFileSync(path.join(stateDir, 'jobs.json'), 'utf8')); } catch { /* none yet */ }
    // what was running when LocalDeck stopped is over
    for (const j of Array.isArray(l) ? l : []) { for (const r of [j.look, j.change]) if (r && LIVE.includes(r.state)) { if (r.pid) this.left.push({ pid: r.pid, ai: r.ai }); Object.assign(r, { state: 'stopped', error: 'LocalDeck restarted', pid: null }); } this.map.set(j.id, j); }
  }

  save(now = false) { clearTimeout(this.t); const go = () => { try { const f = path.join(this.stateDir, 'jobs.json'); fs.writeFileSync(`${f}.tmp`, JSON.stringify([...this.map.values()])); fs.renameSync(`${f}.tmp`, f); } catch (e) { this.logger.warn(`jobs: ${e.message}`); } }; if (now) go(); else { this.t = setTimeout(go, 500); this.t.unref?.(); } }
  touch(j, now) { j.rev = (j.rev || 0) + 1; this.save(now); this.onChange(j); }
  // programs still running from before a restart, if they are still the same ones
  async reap(processes) { const l = this.left; this.left = []; for (const { pid, ai } of l) { const p = processes.find((x) => x.pid === pid); const bin = agentOf(ai)?.bin; if (p && bin && new RegExp(`\\b${bin}\\b`, 'i').test(`${p.name} ${p.cmd || ''}`)) await killTree(pid); } if (l.length) this.save(true); }

  usedToday(now = new Date()) { const d = now.toDateString(); let n = 0; for (const j of this.map.values()) for (const r of [j.look, j.change]) if (r?.ranAt && new Date(r.ranAt).toDateString() === d) n++; return n; }
  brief(j) { const r = j.change || j.look; return { id: j.id, kind: j.kind, code: j.code, title: j.title, project: j.project?.id || null, projectName: j.project?.name || '', ref: j.ref || null, phase: phase(j), ai: r.ai, at: j.at, last: r.endedAt || r.ranAt || j.at, step: LIVE.includes(r.state) ? r.steps.at(-1) || null : null, files: j.change?.files?.length || 0, seen: Boolean(j.seen), from: j.from, rev: j.rev || 0 }; }
  list() { return [...this.map.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((j) => this.brief(j)); }
  sessions() { const m = new Map(); for (const j of this.map.values()) for (const r of [j.look, j.change]) if (r?.session) m.set(r.session, j.id); return m; }
  view(id) {
    const j = this.map.get(id); if (!j) return null; const run = (r) => r && { ai: r.ai, aiName: agentOf(r.ai)?.name || r.ai, state: r.state, at: r.at, endedAt: r.endedAt || null, ms: r.ms || null, steps: r.steps, answer: r.answer, error: r.error, cut: Boolean(r.cut), skipped: Boolean(r.skipped), resume: r.session ? agentOf(r.ai)?.resume(r.session) : null };
    return { ...this.brief(j), task: j.task, prompt: j.prompt, canChange: j.canChange, look: run(j.look), change: j.change && { ...run(j.change), notes: j.change.notes, tests: j.change.tests, files: j.change.files || [], dir: j.change.dir || null, carried: Boolean(j.change.carried), hasPatch: Boolean(j.change.patch) }, put: Boolean(j.put), held: j.held || '', message: j.message || '' };
  }

  // -------- step one: look --------
  // now: no plan first. put: when it is done it goes into the project by itself,
  // unless it did not finish or would delete a file; the owner looks at those.
  async start(t, { ai, model = '', lang = 'en', from = 'ui', now = false, put = false }) {
    const agent = agentOf(ai); if (!agent) return no('unknown AI'); if (model && !agent.models.includes(model)) return no('unknown model'); const miss = this.missing(ai, agent); if (miss) return miss; if (this.full()) return no('the daily limit is reached', 'daily-limit');
    const copy = t.project ? await this.copies.canCopy(t.project.path) : { ok: false, code: 'no-project' }; if (t.project && !agent.hardRead && !copy.ok) return no(`${agent.name} needs a project with git`, 'needs-git'); if (now && !copy.ok) return no('no copy of this can be made', copy.code);
    const prompt = now ? changePrompt({ task: t.task, plan: '', tests: false, lang }) : lookPrompt({ ...t, lang }); const j = { id: newId(), kind: t.kind, code: t.code, title: t.title, ref: t.ref || null, task: t.task, prompt, plan: Boolean(t.plan), project: t.project ? { id: t.project.id, name: t.project.name, path: t.project.path } : null, canChange: t.plan ? (copy.ok ? true : copy.code) : false, lang, from, at: new Date().toISOString(), look: this.fresh(ai, model), change: null, decision: null, seen: false };
    if (now) { Object.assign(j.look, { state: 'done', skipped: true }); j.change = { ...this.fresh(ai, model), notes: '', tests: false, files: [] }; j.put = Boolean(put); }
    this.map.set(j.id, j); this.trim(); this.audit({ action: now ? 'ai-change' : 'ai-look', service: t.project?.name || t.title || t.kind, what: agent.name, ok: true }); this.touch(j, true); if (now) this.line(j, 'change', () => this.change(j)); else this.line(j, 'look', () => this.look(j)); return { ok: true, id: j.id };
  }
  fresh(ai, model) { return { ai, model, state: 'queued', at: new Date().toISOString(), steps: [], answer: '', error: '', session: null }; }
  missing(id, agent) { if (!this.toolbox.find(id)) return no(`${agent.name} is not installed`, 'not-installed'); return this.toolbox.list?.find((x) => x.id === id)?.signedIn === false ? no(`${agent.name} is not signed in`, 'not-signed-in') : null; }
  full() { return this.usedToday() + this.queue.length >= this.limits().perDay; }

  line(j, which, work) { this.queue.push({ j, which, work }); this.next(); }
  next() {
    while (this.queue.length && this.running.size < this.limits().parallel) {
      const { j, which, work } = this.queue.shift(); const r = j[which]; if (r.state !== 'queued') continue; r.state = 'running'; r.ranAt = new Date().toISOString(); this.running.set(j.id, { stop: null }); this.touch(j, true);
      work().catch((e) => { r.state = 'failed'; r.error = e.message; }).finally(() => { this.running.delete(j.id); r.endedAt = new Date().toISOString(); r.pid = null; j.seen = false; this.touch(j, true); this.next(); });
    }
  }
  async ask(j, r, { mode, cwd, prompt }) {
    const found = this.toolbox.find(r.ai); if (!found) throw new Error('not installed any more'); const l = this.limits(); const slot = this.running.get(j.id); const uuid = r.ai === 'claude' ? crypto.randomUUID() : ''; if (uuid) r.session = uuid;
    const h = this.askImpl({ id: r.ai, found, mode, cwd, prompt, model: r.model, minutes: l.minutes, turns: l.turns, tests: Boolean(r.tests), session: uuid, mcp: mode === 'change' ? null : this.mcp(), env: this.env, hide: this.hide(), tmp: this.workDir, onPid: (pid) => { r.pid = pid; this.save(true); },
      onEvent: (e) => { if (e.type === 'quota') return this.onQuota(r.ai, e.info); const s = e.type === 'step' ? { kind: e.kind, tool: e.tool, what: e.what } : { kind: 'say', what: e.text.replace(/\s+/g, ' ').slice(0, 200) }; const p = r.steps.at(-1); if (p && p.kind === s.kind && p.what === s.what) return; r.steps.push({ ...s, at: Date.now() }); if (r.steps.length > 150) r.steps.splice(1, 1); this.touch(j); } });
    slot.stop = h.stop; if (slot.wanted) h.stop(); const out = await h.promise; const state = out.state === 'timeout' ? 'failed' : out.state; Object.assign(r, { answer: out.answer.slice(0, 60000), error: out.state === 'timeout' ? 'timeout' : out.error, session: out.session, cut: out.cut, ms: out.ms });
    const p = r.steps.at(-1); if (p?.kind === 'say' && r.answer.replace(/\s+/g, ' ').startsWith(p.what.slice(0, 120))) r.steps.pop(); // the closing words are the answer
    return state; // the caller sets it when its own part is done too
  }
  async look(j) {
    const r = j.look; let cwd = path.join(this.workDir, 'blank'); let tmp = null; await fs.promises.mkdir(cwd, { recursive: true });
    if (j.project) { if (agentOf(r.ai).hardRead) cwd = j.project.path; else { const c = await this.copies.makeCopy(j.project.path, newId(), this.workDir); if (!c.ok) throw new Error(c.message); tmp = c.dir; cwd = c.cwd; } }
    let state; try { state = await this.ask(j, r, { mode: 'look', cwd, prompt: j.prompt }); } finally { if (tmp) await this.copies.removeCopy(tmp, this.workDir); }
    r.state = state;
  }

  // -------- step two: change a copy --------
  async approve(id, { ai, model = '', notes = '', tests = false } = {}) {
    const j = this.map.get(id); if (!j) return no('unknown job'); if (j.canChange !== true) return no('this job cannot change files', j.canChange || 'no-plan'); if (j.look.state !== 'done') return no('there is no plan yet'); if (j.change && (LIVE.includes(j.change.state) || phase(j) === 'review')) return no('already under way');
    if (j.change?.dir) await this.copies.removeCopy(j.change.dir, this.workDir); // left over from a run that failed
    const who = ai || j.look.ai; const agent = agentOf(who); if (!agent) return no('unknown AI'); if (model && !agent.models.includes(model)) return no('unknown model'); const miss = this.missing(who, agent); if (miss) return miss; if (this.full()) return no('the daily limit is reached', 'daily-limit');
    j.change = { ...this.fresh(who, model), notes: String(notes).trim().slice(0, 2000), tests: Boolean(tests) && agent.tests, files: [] }; j.decision = null; j.message = ''; j.put = false; j.held = ''; this.audit({ action: 'ai-change', service: j.project.name, what: agent.name, ok: true }); this.touch(j, true); this.line(j, 'change', () => this.change(j)); return { ok: true, id };
  }
  async change(j) {
    const r = j.change; const c = await this.copies.makeCopy(j.project.path, newId(), this.workDir); if (!c.ok) throw new Error(c.message); Object.assign(r, { dir: c.dir, top: c.top, base: c.base, carried: c.carried }); this.touch(j, true);
    const state = await this.ask(j, r, { mode: 'change', cwd: c.cwd, prompt: changePrompt({ task: j.task, plan: j.look.answer, notes: r.notes, tests: r.tests, lang: j.lang }) });
    // out of time with something done: show it, marked as unfinished
    if (state !== 'done' && r.error !== 'timeout') { await this.copies.removeCopy(c.dir, this.workDir); r.dir = null; r.state = state; return; }
    const d = await this.copies.changesOf(c.dir, c.base, this.kept(j.id)); if (!d.ok) throw new Error(d.message); if (d.patch.length > MAX_PATCH) throw new Error('the changes are too large to show'); r.files = d.files.slice(0, 500);
    const partly = state !== 'done' && d.files.length > 0; if (partly) Object.assign(r, { error: '', cut: true });
    if (d.files.length) r.patch = true; else { await this.copies.removeCopy(c.dir, this.workDir); r.dir = null; }
    r.state = partly ? 'done' : state;
    if (!j.put || r.state !== 'done' || !r.patch) return; j.held = r.cut ? 'cut' : r.files.some((f) => f.kind === 'deleted') ? 'deletes' : ''; if (!j.held && (await this.take(j.id)).ok) this.onPut();
  }
  kept(id) { return path.join(this.dir, id); } // the changed files, before and after
  patch(id) { const j = this.map.get(id); if (!j?.change?.patch) return null; try { return fs.readFileSync(path.join(this.kept(id), 'changes.patch'), 'utf8'); } catch { return null; } }

  // -------- the owner decides --------
  async take(id) {
    const j = this.map.get(id); const c = j?.change; if (!c || c.state !== 'done' || !c.patch || j.decision === 'taken') return no('nothing to put in'); const r = await this.copies.putChanges(c.top, this.kept(id)); this.audit({ action: 'ai-take', service: j.project.name, ok: r.ok, message: r.message }); if (!r.ok) { j.message = r.code === 'conflict' ? `conflict:${(r.files || []).join(', ')}` : r.message; this.touch(j, true); return r; }
    j.decision = 'taken'; j.message = ''; if (c.dir) { await this.copies.removeCopy(c.dir, this.workDir); c.dir = null; } this.touch(j, true); return { ok: true };
  }
  async undo(id) {
    const j = this.map.get(id); if (j?.decision !== 'taken') return no('nothing to take out'); const r = await this.copies.putChanges(j.change.top, this.kept(id), { reverse: true }); this.audit({ action: 'ai-undo', service: j.project.name, ok: r.ok, message: r.message });
    if (r.ok) { j.decision = 'undone'; j.message = ''; } else j.message = r.code === 'conflict' ? `undo-conflict:${(r.files || []).join(', ')}` : r.message; this.touch(j, true); return r;
  }
  // The copy goes; the patch stays with the job, so a change of mind is still possible.
  async drop(id) { const j = this.map.get(id); if (!j?.change || LIVE.includes(j.change.state)) return no('nothing to drop'); if (j.change.dir) { const r = await this.copies.removeCopy(j.change.dir, this.workDir); if (!r.ok) return r; j.change.dir = null; } j.decision = 'dropped'; this.audit({ action: 'ai-drop', service: j.project.name, ok: true }); this.touch(j, true); return { ok: true }; }
  stop(id) { const j = this.map.get(id); if (!j) return no('unknown job'); const r = j.change && LIVE.includes(j.change.state) ? j.change : j.look; if (r.state === 'queued') { r.state = 'stopped'; this.queue = this.queue.filter((q) => q.j !== j); this.touch(j, true); return { ok: true }; } const s = this.running.get(id); if (!s) return no('not running'); if (s.stop) s.stop(); else s.wanted = true; return { ok: true }; }
  seen(id) { const j = this.map.get(id); if (j && !j.seen && !this.running.has(id)) { j.seen = true; this.touch(j); } return { ok: Boolean(j) }; }
  async remove(id) { const j = this.map.get(id); if (!j) return no('unknown job'); if (this.running.has(id)) return no('still running'); if (j.change?.dir) { const r = await this.copies.removeCopy(j.change.dir, this.workDir); if (!r.ok) return r; } fs.rmSync(this.kept(id), { recursive: true, force: true }); this.map.delete(id); this.queue = this.queue.filter((q) => q.j !== j); this.save(true); this.onChange(null); return { ok: true }; }
  // old jobs leave the list; one with changes nobody decided on stays
  trim() { const l = [...this.map.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)); for (const j of l.slice(KEEP)) if (!this.running.has(j.id) && !j.change?.dir && !LIVE.includes(j.look.state)) { fs.rmSync(this.kept(j.id), { recursive: true, force: true }); this.map.delete(j.id); } }
  async stopAll() { this.queue = []; await Promise.all([...this.running.values()].map((s) => s.stop?.())); this.save(true); }
}

// ---------- jobs at a set time ----------
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function cleanSchedule(b, { projects = [] } = {}) {
  if (!['health', 'weekly', 'ask'].includes(b?.kind)) return no('unknown kind of job'); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.at || '')) return no('what time?'); const days = DAYS.filter((d) => (b.days || []).includes(d)); if (!days.length) return no('which days?'); if (!agentOf(b.ai)) return no('unknown AI');
  const s = { id: /^[a-z0-9]{6,20}$/.test(b.id || '') ? b.id : newId(), kind: b.kind, ai: b.ai, at: b.at, days, enabled: b.enabled !== false, lang: /^zh/i.test(b.lang || '') ? 'zh-TW' : 'en' }; if (b.model && agentOf(b.ai).models.includes(b.model)) s.model = b.model;
  if (b.kind === 'health') s.onlyTrouble = b.onlyTrouble !== false; if (b.kind === 'ask') { s.text = String(b.text || '').trim().slice(0, 4000); if (s.text.length < 3) return no('nothing to ask'); if (b.project) { if (!projects.some((p) => p.id === b.project)) return no('unknown project'); s.project = b.project; } } return { ok: true, schedule: s };
}
// Due once on its day, up to three hours late (the computer may have been off).
export function dueNow(list, ran, now = new Date()) { const m = now.getHours() * 60 + now.getMinutes(); return (list || []).filter((s) => { if (s.enabled === false || !(s.days || []).includes(DAYS[now.getDay()]) || ran[s.id]?.day === dayKey(now)) return false; const [h, mi] = s.at.split(':').map(Number); const late = m - (h * 60 + mi); return late >= 0 && late < 180; }); }
export { dayKey };
