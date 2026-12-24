// Work written down for a conversation, sent on its own once the subscription
// has room again. A conversation that is open gets it through its own inbox: the
// LocalDeck MCP server that runs inside it fetches the text and hands it over
// (src/mcp/inbox.js). One that is closed is carried on in the background. One
// that is open but not connected must not be written to from outside, so the
// work is done in a copy that knows everything the conversation knows.
//
// Nothing is sent twice: what was under way when LocalDeck stopped is marked as
// interrupted and waits for the owner.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ask, killTree } from './run.js';
import { fromEvent, refused, whenIn } from './quota.js';
import { ways } from './open.js';
import { agentOf } from './tools.js';

const no = (message, code) => ({ ok: false, message, ...(code ? { code } : {}) });
const LIVE = ['sending', 'sent', 'running']; const MAX = 100; const MAX_TEXT = 8000; const CAN = ['edit', 'auto', 'look'];
const SEC = 1000; const MIN = 60000;
export const WARMUP = 60 * SEC; // open conversations need a moment to find LocalDeck again after it restarted
const zh = (l) => /^zh/i.test(l || '');
const NOTE = { zh: '（這是使用者先寫在 LocalDeck 待送清單、排給這個對話的事。）', en: '(The user wrote this down for this conversation in LocalDeck\'s list, to be sent once there was room.)' };
const GO_ON = { zh: '剛才做到一半額度用完了。現在有額度了，請把上面那件事接著做完。', en: 'The usage limit was reached halfway. There is room again: please finish what was asked above.' };

export class Outbox {
  constructor({ stateDir, workDir, toolbox, book, quota, limits = () => ({ sendMinutes: 60 }), hide = () => [], audit = () => {}, onChange = () => {}, askImpl = ask, exists = fs.existsSync, env = process.env, now = Date.now, logger = console, turn = async () => ({ go: true }), elsewhere = async () => false }) {
    this.turn = turn; this.elsewhere = elsewhere; this.given = null; this.denied = new Map(); Object.assign(this, { stateDir, workDir, toolbox, book, quota, limits, hide, audit, onChange, askImpl, exists, env, now, logger }); this.born = now(); this.running = new Map(); this.lines = new Map(); this.post = new Map(); this.left = []; this.busy = false;
    let l = []; try { l = JSON.parse(fs.readFileSync(path.join(stateDir, 'outbox.json'), 'utf8')); } catch { /* none yet */ }
    this.items = Array.isArray(l) ? l : [];
    for (const x of this.items) { if (x.state === 'sending') x.state = x.handed ? 'sent' : 'waiting'; if (x.state === 'running' && x.way !== 'live') { if (x.pid) this.left.push({ pid: x.pid, ai: x.ai }); Object.assign(x, { state: 'failed', code: 'interrupted', error: '', pid: null, step: null }); } }
  }
  save() { try { const f = path.join(this.stateDir, 'outbox.json'); fs.writeFileSync(`${f}.tmp`, JSON.stringify(this.items), { mode: 0o600 }); fs.renameSync(`${f}.tmp`, f); } catch (e) { this.logger.warn(`outbox: ${e.message}`); } }
  touch() { this.save(); this.onChange(); }
  async reap(processes) { const l = this.left; this.left = []; for (const { pid, ai } of l) { const p = processes.find((x) => x.pid === pid); const bin = agentOf(ai)?.bin; if (p && bin && new RegExp(`\\b${bin}\\b`, 'i').test(`${p.name} ${p.cmd || ''}`)) await killTree(pid); } }
  get(id) { return this.items.find((x) => x.id === id) || null; }

  // ---------- the list ----------
  brief(x) {
    const s = x.key ? this.book.raw(x.key) : null; const to = x.session || x.key; const where = s?.where || x.where;
    return { id: x.id, text: x.text, ai: x.ai, key: x.key, title: x.title, project: x.project, folder: x.folder, fresh: Boolean(x.fresh), any: Boolean(x.any), auto: x.auto, can: x.can, state: x.state, way: x.way || null, why: x.state === 'waiting' ? x.why || null : null, code: x.code || null, error: x.error || '', step: x.step || null, needs: x.way === 'live' && x.state === 'running' && s?.state === 'waiting' ? s.needs : null, answer: x.answer || '', at: x.at, sentAt: x.sentAt || null, endedAt: x.endedAt || null, plan: x.state === 'waiting' ? (x.fresh ? 'new' : !s ? 'resume' : this.linkedTo(x.key) ? 'live' : x.ai === 'claude' ? 'copy' : 'close-first') : null, go: to && LIVE.concat('done', 'failed').includes(x.state) ? ways({ ai: x.ai, key: to, where, host: to === x.key ? s?.host || x.host : null, bridge: to === x.key ? s?.bridge : null, open: Boolean(s && to === x.key), cwd: x.cwd }) : null };
  }
  list() { return this.items.map((x) => this.brief(x)); }
  // programs LocalDeck runs for the list: pid -> where the conversation lives, or null for a new one
  doing() { return new Map(this.items.filter((x) => x.pid && this.running.has(x.id)).map((x) => [x.pid, x.way === 'resume' ? x.where || 'script' : null])); }

  add({ text, target, ai = 'claude', auto = true, can = 'edit', lang = 'en', any = '' }) {
    const t = String(text || '').trim(); if (t.length < 2) return no('write down what should be done', 'no-text'); if (t.length > MAX_TEXT) return no('that is too long', 'too-long'); if (!agentOf(ai)) return no('unknown AI'); if (!target?.cwd) return no('that conversation is gone', 'gone');
    if (this.items.filter((x) => x.state === 'waiting').length >= MAX) return no('that is enough of them', 'full');
    const x = { id: crypto.randomBytes(6).toString('hex'), text: t, ai, key: target.key || null, fresh: !target.key, title: String(target.title || '').slice(0, 120), cwd: target.cwd, where: target.where || null, host: target.host || null, project: target.project || null, folder: path.basename(target.cwd), auto: auto !== false, can: CAN.includes(can) ? can : 'edit', lang, ...(any && !target.key ? { any: String(any).slice(0, 200) } : {}), state: 'waiting', at: new Date(this.now()).toISOString() };
    this.items.push(x); this.trim(); this.audit({ action: 'ai-queue', what: x.title || x.folder, ok: true }); this.touch(); return { ok: true, id: x.id };
  }
  trim() { const done = this.items.filter((x) => ['done', 'failed'].includes(x.state)); if (done.length > 40) { const drop = new Set(done.slice(0, done.length - 40).map((x) => x.id)); this.items = this.items.filter((x) => !drop.has(x.id)); } }
  edit(id, { text, auto, can } = {}) { const x = this.get(id); if (!x) return no('unknown'); if (x.state !== 'waiting') return no('already under way', 'under-way'); if (text !== undefined) { const t = String(text).trim(); if (t.length < 2 || t.length > MAX_TEXT) return no('write down what should be done', 'no-text'); x.text = t; } if (auto !== undefined) x.auto = auto === true; if (CAN.includes(can)) x.can = can; this.touch(); return { ok: true }; }
  // up or down among the ones that wait
  move(id, by) { const i = this.items.findIndex((x) => x.id === id); if (i < 0) return no('unknown'); const step = by < 0 ? -1 : 1; const same = (x) => x.state === 'waiting' && x.key === this.items[i].key && x.cwd === this.items[i].cwd; for (let j = i + step; j >= 0 && j < this.items.length; j += step) if (same(this.items[j])) { [this.items[i], this.items[j]] = [this.items[j], this.items[i]]; this.touch(); return { ok: true }; } return { ok: true }; }
  remove(id) { const x = this.get(id); if (!x) return no('unknown'); if (this.running.has(id) || x.state === 'sending') return no('stop it first', 'under-way'); this.items = this.items.filter((y) => y !== x); this.touch(); return { ok: true }; }
  clear() { this.items = this.items.filter((x) => x.state !== 'done'); this.touch(); return { ok: true }; }
  again(id) { const x = this.get(id); if (!x || x.state !== 'failed') return no('unknown'); Object.assign(x, { state: 'waiting', code: null, error: '', why: null, way: null, answer: '', sentAt: null, endedAt: null }); this.touch(); return { ok: true }; }
  async stop(id) { const x = this.get(id); const r = this.running.get(id); if (!x) return no('unknown'); if (r) { r.halt = true; await r.stop?.(); return { ok: true }; } if (x.way === 'live' && LIVE.includes(x.state)) return no('stop it in the conversation itself', 'stop-there'); return no('not running'); }
  async stopAll() { this.closing = true; await Promise.all([...this.running.values()].map((r) => r.stop?.())); for (const l of this.lines.values()) l.reply?.({}); }
  // the owner says now, whatever the limit says
  async send(id) { const x = this.get(id); if (!x || x.state !== 'waiting') return no('unknown'); if (this.active(x.ai)) return no('another one is under way', 'one-at-a-time'); const w = this.wayFor(x); if (!w.way) return no('not possible right now', w.why); this.quota.free(x.ai); this.start(x, w.way); return { ok: true, way: w.way }; }

  // ---------- which way ----------
  linkedTo(key) { for (const l of this.lines.values()) if (l.key === key && !l.bad && (l.reply || this.now() - l.seen < 40 * SEC)) return l; return null; }
  wayFor(x) {
    if (!this.toolbox.find(x.ai)) return { why: 'not-installed' }; if (!this.exists(x.cwd)) return { why: 'folder-gone' }; if (x.fresh && !x.key) return { way: 'new' };
    const s = this.book.raw(x.key); if (!s) return this.book.isOpen?.(x.key) ? { why: 'connecting' } : { way: 'resume' }; if (s.state === 'busy') return { why: 'busy' }; if (s.state === 'waiting') return { why: 'asks' };
    if (this.linkedTo(x.key)) return { way: 'live' }; if (this.now() - this.born < WARMUP) return { why: 'connecting' }; return x.ai === 'claude' ? { way: 'copy' } : { why: 'close-first' };
  }
  active(ai) { return this.items.some((x) => x.ai === ai && LIVE.includes(x.state)); }

  // ---------- taking turns with a linked computer on the same subscription ----------
  // It asks before it sends. No, while one is under way here or an older one
  // waits here; yes otherwise, and then this one holds back for a moment.
  grant({ ai, at = '', who = '' }) {
    if (this.active(ai)) return { go: false, said: 'busy' }; const g = this.given; if (g && g.ai === ai && g.who !== who && g.until > this.now()) return { go: false, said: 'busy' };
    const mine = this.quota.verdict(ai).state === 'wait' ? null : this.waiting().filter((x) => x.ai === ai && this.wayFor(x).way).sort((a, b) => (a.at < b.at ? -1 : 1))[0]; if (mine && mine.at < at) return { go: false, said: 'first' };
    this.given = { ai, who, until: this.now() + 30 * SEC }; return { go: true };
  }
  async mayGo(x) {
    const g = this.given; if (g && g.ai === x.ai && g.until > this.now()) return false; if ((this.denied.get(x.ai) || 0) > this.now()) return false;
    const r = await this.turn({ ai: x.ai, at: x.at }).catch(() => ({ go: true })); if (r.go) return true; this.denied.set(x.ai, this.now() + 15 * SEC); return false;
  }
  waiting() { return this.items.filter((x) => x.state === 'waiting' && x.auto); }

  // called every few seconds
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      this.follow(); const l = this.waiting(); let moved = false;
      for (const ai of new Set(l.map((x) => x.ai))) {
        if (this.active(ai)) continue; const v = this.quota.verdict(ai); const far = v.state === 'wait' && v.until > this.now() + 15 * MIN; const q = await this.quota.check(ai, { maxAge: far ? 15 * MIN : 2 * MIN }); if (q.state === 'wait') continue;
        for (const x of l.filter((y) => y.ai === ai && y.state === 'waiting')) { const w = this.wayFor(x); const why = w.why || (x.why === 'other' ? 'other' : null); if ((x.why || null) !== why) { x.why = why; moved = true; } if (w.way) { if (x.any && await this.elsewhere(x).catch(() => false)) { this.items = this.items.filter((y) => y !== x); moved = true; break; } if (!await this.mayGo(x)) { if (x.why !== 'other') { x.why = 'other'; moved = true; } break; } if (x.state === 'waiting') this.start(x, w.way); break; } }
      }
      if (moved) this.touch();
    } finally { this.busy = false; }
  }

  start(x, way) {
    Object.assign(x, { way, why: null, handed: false, code: null, error: '', answer: '', sentAt: this.now(), endedAt: null, step: null }); this.audit({ action: 'ai-send', what: x.title || x.folder, ok: true });
    if (way === 'live') { x.state = 'sending'; this.post.set(x.key, x.id); this.touch(); this.deliver(x.key); return; }
    x.state = 'running'; this.touch(); this.carry(x).catch((e) => { this.running.delete(x.id); Object.assign(x, { state: 'failed', error: e.message, endedAt: this.now() }); this.touch(); });
  }

  // ---------- into an open conversation ----------
  // the server inside a conversation asks; it gets the text, or nothing after a while
  listen({ session, pid, reply }) {
    const key = (pid && this.book.sessionOf?.(pid)) || session; if (!key) return reply({}); const id = `${pid || ''}:${session}`; const old = this.lines.get(id); old?.reply?.({}); const first = !old;
    const l = { key, seen: this.now(), bad: old?.key === key ? old.bad : false, reply: null }; const t = setTimeout(() => l.reply?.({}), 25 * SEC); t.unref?.(); l.reply = (o) => { clearTimeout(t); l.reply = null; l.seen = this.now(); reply(o); }; this.lines.set(id, l); if (this.lines.size > 100) this.lines.delete(this.lines.keys().next().value);
    if (first) this.onChange(); this.deliver(key); return () => { clearTimeout(t); l.reply = null; };
  }
  deliver(key) { const id = this.post.get(key); const l = id && [...this.lines.values()].find((y) => y.key === key && y.reply); if (!l) return; const x = this.get(id); this.post.delete(key); if (x?.state !== 'sending') return; x.handed = true; this.save(); l.reply({ id, text: `${x.text}\n\n${NOTE[zh(x.lang) ? 'zh' : 'en']}` }); }
  delivered({ id, ok, error }) { const x = this.get(id); if (!x || x.state !== 'sending') return; if (ok) Object.assign(x, { state: 'sent', sentAt: this.now() }); else { const l = this.linkedTo(x.key); if (l) l.bad = true; Object.assign(x, { state: 'waiting', way: null }); this.logger.warn(`outbox: ${error || 'not delivered'}`); } this.touch(); }
  // what became of it is seen from outside: the conversation gets busy, and then rests again
  follow() {
    const now = this.now(); let moved = false; const end = (x, o) => { Object.assign(x, { endedAt: now, ...o }); moved = true; if (o.state === 'done') this.quota.check(x.ai, { maxAge: 0 }).catch(() => {}); };
    for (const x of this.items) {
      if (x.way !== 'live' || !LIVE.includes(x.state)) continue; const s = this.book.raw(x.key);
      if (x.state === 'sending') { if (now - x.sentAt > 75 * SEC) { this.post.delete(x.key); if (x.handed) x.state = 'sent'; else { const l = this.linkedTo(x.key); if (l) l.bad = true; Object.assign(x, { state: 'waiting', way: null }); } moved = true; } continue; }
      if (!s) { if (now - this.born > WARMUP) end(x, { state: 'done' }); continue; } const after = (s.since || 0) > x.sentAt - 2 * SEC;
      if (s.state !== 'idle') { if (x.state !== 'running') { x.state = 'running'; moved = true; } } else if (x.state === 'running' || after) end(x, { state: 'done' }); else if (now - x.sentAt > 2 * MIN) end(x, { state: 'failed', code: 'no-reaction' });
    }
    if (moved) this.touch();
  }

  // ---------- in the background ----------
  async carry(x) {
    const found = this.toolbox.find(x.ai); if (!found) throw new Error('not installed any more'); const go = x.half && x.session; const resume = go ? x.session : x.way === 'new' ? null : x.key; const session = x.way === 'new' && !go && x.ai === 'claude' ? crypto.randomUUID() : ''; const slot = { way: x.way, key: x.key, where: x.where, stop: null }; this.running.set(x.id, slot); let said = null; let did = 0;
    const h = this.askImpl({ id: x.ai, found, mode: x.can === 'look' ? 'look' : 'change', cwd: x.cwd, prompt: go ? GO_ON[zh(x.lang) ? 'zh' : 'en'] : x.text, minutes: this.limits().sendMinutes, turns: 200, session, carry: { resume, fork: x.way === 'copy' && !go, can: x.can }, env: this.env, hide: this.hide(), tmp: this.workDir, onPid: (pid) => { x.pid = pid; this.save(); },
      onEvent: (e) => { if (e.type === 'quota') { said = fromEvent(e.info); return this.quota.learn(x.ai, said); } const s = e.type === 'step' ? { kind: e.kind, tool: e.tool, what: e.what } : { kind: 'say', what: e.text.replace(/\s+/g, ' ').slice(0, 200) }; if (e.type === 'step') did++; x.step = s; this.onChange(); } });
    slot.stop = h.stop; if (slot.halt) h.stop(); const out = await h.promise; this.running.delete(x.id); Object.assign(x, { pid: null, step: null, endedAt: this.now() }); if (out.session) x.session = out.session;
    const full = out.state === 'failed' && (said?.refused || refused(out.error));
    if (full) { this.quota.block(x.ai, said?.until || whenIn(out.error, this.now())); Object.assign(x, { state: 'waiting', half: Boolean((x.half || did > 0) && out.session), endedAt: null }); if (!x.half) x.session = null; }
    else if (out.state === 'done') Object.assign(x, { state: 'done', answer: out.answer.slice(0, 20000), code: out.cut ? 'cut' : null, half: false });
    else Object.assign(x, { state: 'failed', code: out.state === 'stopped' ? (this.closing ? 'interrupted' : 'stopped') : out.state === 'timeout' ? 'timeout' : null, error: out.state === 'failed' ? out.error : '', answer: (out.answer || '').slice(0, 20000) });
    this.audit({ action: 'ai-sent', what: x.title || x.folder, ok: x.state !== 'failed', message: x.error || x.code || '' }); this.touch();
  }
}
