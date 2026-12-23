// Work that waits for a conversation: how much of the limit is left, which way a
// piece of work goes, that nothing goes out twice, and getting back to a
// conversation with one click. No real AI is started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Quota, fromCodex, fromEvent, fromUsageText, refused, whenIn } from '../src/agents/quota.js';
import { Outbox, WARMUP } from '../src/agents/outbox.js';
import { editorOf, openConversation, terminalWith, ways } from '../src/agents/open.js';
import { AGENTS, agentOf, carryArgs } from '../src/agents/tools.js';
import { SessionBook } from '../src/agents/sessions.js';
import { listen, post } from '../src/mcp/inbox.js';
import { isHere } from '../src/server/pair.js';
import { createServer } from '../src/server/http.js';
import { DemoHub, demoConfig } from '../src/demo.js';

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `ld-${n}-`)); const MIN = 60000; const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const local = (y, m, d, h, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

test('limits: the times and texts the tools write', () => {
  const now = local(2026, 12, 23, 16, 7); // a Wednesday
  assert.equal(whenIn('resets 4:50pm', now), local(2026, 12, 23, 16, 50)); assert.equal(whenIn('resets 3:45pm', now), local(2026, 12, 24, 15, 45)); assert.equal(whenIn('resets Mon 12:00am', now), local(2026, 12, 28, 0)); assert.equal(whenIn('Dec 28, 7am', now), local(2026, 12, 28, 7)); assert.equal(whenIn('resets Jan 2, 7am', now), local(2027, 1, 2, 7)); assert.equal(whenIn('try again in 2 hours 5 minutes', now), now + 125 * MIN); assert.equal(whenIn('soon', now), null);
  const noonUtc = Date.UTC(2026, 11, 23, 12); assert.equal(whenIn('resets Dec 23, 10pm (Asia/Tokyo)', noonUtc), Date.UTC(2026, 11, 23, 13)); assert.equal(whenIn('resets 9:30am (America/New_York)', noonUtc), Date.UTC(2026, 11, 23, 14, 30));
  const w = fromUsageText('You are currently using your subscription\n\nCurrent session: 8% used · 4h 43m of 5h · resets Dec 23, 4:50pm\nCurrent week (all models): 61% used · day 3 of 7 · resets Dec 28, 7am\nCurrent week (Opus): 100% used · resets Dec 28, 7am\n\n  90%  Start fresh', now);
  assert.deepEqual(w, [{ id: '5h', used: 8, resetsAt: local(2026, 12, 23, 16, 50) }, { id: 'week', used: 61, resetsAt: local(2026, 12, 28, 7) }]);
  assert.deepEqual(fromEvent({ status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.084, resetsAt: 100 }, seven_day: { utilization: 0.6, resetsAt: 200 } } }), { windows: [{ id: '5h', used: 8.4, resetsAt: 100000 }, { id: 'week', used: 60, resetsAt: 200000 }], refused: false, until: null }); assert.equal(fromEvent({ status: 'rejected', resetsAt: 5 }).refused, true); assert.equal(fromEvent({ status: 'rejected', isUsingOverage: true }).refused, false);
  assert.deepEqual(fromCodex({ rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 9 }, secondary: { usedPercent: 70, windowDurationMins: 10080, resetsAt: 99 } } }), [{ id: '5h', used: 25, resetsAt: 9000 }, { id: 'week', used: 70, resetsAt: 99000 }]); assert.deepEqual(fromCodex({}), []);
  for (const x of ["You've hit your session limit · resets 3:45pm", "You've hit your weekly limit", 'usage limit reached', '429 Too Many Requests', 'RESOURCE_EXHAUSTED']) assert.ok(refused(x), x); for (const x of ['no such file', 'the limit of this function is 5', 'exit code 1']) assert.ok(!refused(x), x);
});

test('limits: when there is room, and when not', async () => {
  let now = 1e12; let stop = 80; let out = { local_command: 'usage', num_turns: 0, result: 'Current session: 85% used' }; let asked = 0; const q = new Quota({ find: () => ({ file: 'c', pre: [] }), dir: tmp('q'), now: () => now, stopAt: () => stop, exec: async (f, a, o) => { asked++; assert.ok(o.envOnly); assert.equal(a[a.indexOf('-p') + 1], '/usage'); return { stdout: JSON.stringify(out) }; } });
  assert.equal(q.verdict('claude').state, 'unknown'); assert.equal((await q.check('claude')).state, 'wait'); await q.check('claude'); assert.equal(asked, 1, 'asked again too soon'); stop = 90; assert.equal(q.verdict('claude').state, 'ok');
  q.learn('claude', { windows: [{ id: '5h', used: 100, resetsAt: now + 9 * MIN }, { id: 'week', used: 90, resetsAt: now + 9e8 }] }); assert.deepEqual(q.verdict('claude'), { state: 'wait', until: now + 9 * MIN, why: '5h' }); now += 10 * MIN; assert.equal(q.verdict('claude').state, 'ok', 'the window is over'); assert.equal(q.brief('claude').windows[0].used, 0);
  q.block('claude', now + 5 * MIN); assert.equal(q.verdict('claude').why, 'refused'); q.free('claude'); assert.equal(q.verdict('claude').state, 'ok'); q.block('grok'); assert.equal(q.verdict('grok').until, now + 60 * MIN, 'a tool that does not say when: an hour'); assert.equal((await q.check('grok')).state, 'wait');
  out = { num_turns: 1, result: 'What usage do you mean?' }; now += 10 * MIN; await q.check('claude'); const n = asked; now += 10 * MIN; await q.check('claude'); assert.equal(asked, n, 'a version that answers with a model is never asked again');
  const full = new Quota({ now: () => now }); full.learn('claude', { windows: [{ id: '5h', used: 10, resetsAt: now + 1 }, { id: 'week', used: 98, resetsAt: now + 9e8 }] }); assert.equal(full.verdict('claude').why, 'week');
});

test('carrying on: every tool gets the conversation, and nothing is deleted', () => {
  const o = { cwd: '/w', prompt: 'p', model: '', minutes: 9, turns: 7, session: '', promptFile: '/p.txt', resume: 'abc-1', fork: false }; const at = (a, x) => a[a.indexOf(x) + 1]; const go = (id, x) => carryArgs(agentOf(id), { ...o, can: 'edit', ...x }).args;
  const c = go('claude'); assert.equal(at(c, '--resume'), 'abc-1'); assert.ok(!c.includes('--fork-session')); assert.equal(at(c, '--permission-mode'), 'acceptEdits'); for (const x of ['Bash(rm *)', 'PowerShell(Remove-Item *)', 'Bash(git reset --hard *)', 'Bash(git push --force *)', 'Read(**/.env)']) assert.ok(c.indexOf(x) > c.indexOf('--disallowedTools'), x); assert.ok(c.indexOf('Bash(npm test)') < c.indexOf('--disallowedTools'));
  assert.ok(go('claude', { fork: true }).includes('--fork-session')); assert.equal(at(go('claude', { can: 'auto' }), '--permission-mode'), 'auto'); const l = go('claude', { can: 'look' }); assert.equal(at(l, '--permission-mode'), 'dontAsk'); assert.ok(l.indexOf('Write') > l.indexOf('--disallowedTools')); assert.ok(!l.includes('--allowedTools')); const n = go('claude', { resume: null, session: 'u-1' }); assert.equal(at(n, '--session-id'), 'u-1'); assert.ok(!n.includes('--resume'));
  assert.deepEqual(go('codex').slice(-3), ['resume', 'abc-1', '-']); assert.equal(at(go('codex', { can: 'look' }), '--sandbox'), 'read-only'); assert.equal(at(go('grok'), '--resume'), 'abc-1'); assert.equal(at(go('antigravity'), '--conversation'), 'abc-1'); assert.equal(at(go('gemini'), '--resume'), 'abc-1'); for (const a of AGENTS) assert.ok(carryArgs(a, { ...o, can: 'look', resume: null, session: 'u' }).args.length > 3);
});

// ---------- the list ----------
function box(over = {}) {
  const w = { now: 1e12, quota: { state: 'ok' }, sessions: new Map(), open: new Set(), asks: [], answer: null, checks: 0, blocked: null }; const dir = over.stateDir || tmp('box');
  const b = new Outbox({ stateDir: dir, workDir: dir, toolbox: { find: () => ({ file: 'x', pre: [] }) }, book: { raw: (k) => w.sessions.get(k) || null, isOpen: (k) => w.open.has(k), sessionOf: (pid) => (pid === 77 ? 'moved-on' : null) }, quota: { verdict: () => w.quota, check: async () => { w.checks++; return w.quota; }, learn: () => {}, block: (ai, until) => { w.blocked = until; w.quota = { state: 'wait', until }; }, free: () => {} }, exists: () => true, now: () => w.now, logger: { warn() {} },
    askImpl: (o) => { w.asks.push(o); let end; const promise = new Promise((r) => { end = (x) => r({ state: 'done', answer: 'Done.', error: '', session: 'out-1', ms: 5, ...x }); }); w.answer = end; return { promise, stop: async () => end({ state: 'stopped', answer: '' }) }; }, ...over }); return { b, w, dir };
}
const conv = (key = 'conv-1') => ({ key, title: 'Fix it', cwd: '/w', where: 'desktop', host: 'local_1' });

test('waiting work: goes out when there is room, one after the other', async () => {
  const { b, w } = box(); w.quota = { state: 'wait', until: w.now + 9 * MIN }; const one = b.add({ text: 'first', target: conv() }); const two = b.add({ text: 'second', target: conv() }); const held = b.add({ text: 'held back', target: conv('conv-2'), auto: false }); assert.ok(one.ok && two.ok && held.ok); assert.equal(b.add({ text: ' ', target: conv() }).code, 'no-text'); assert.equal(b.add({ text: 'x y', target: null }).code, 'gone');
  await b.tick(); assert.equal(w.asks.length, 0, 'sent without room'); w.quota = { state: 'ok' }; await b.tick(); await b.tick(); assert.equal(w.asks.length, 1, 'only one at a time'); assert.deepEqual([w.asks[0].prompt, w.asks[0].cwd, w.asks[0].carry], ['first', '/w', { resume: 'conv-1', fork: false, can: 'edit' }]); assert.equal(b.remove(one.id).code, 'under-way'); assert.equal((await b.send(held.id)).code, 'one-at-a-time');
  w.asks[0].onEvent({ type: 'step', kind: 'edit', tool: 'Edit', what: 'a.js' }); assert.equal(b.brief(b.get(one.id)).step.what, 'a.js'); w.answer(); await tick(); assert.equal(b.get(one.id).state, 'done'); assert.equal(b.brief(b.get(one.id)).answer, 'Done.'); await b.tick(); assert.equal(w.asks[1].prompt, 'second'); w.answer(); await tick(); await b.tick(); assert.equal(w.asks.length, 2, 'the one that is held back waits for a click');
  assert.ok((await b.send(held.id)).ok); assert.equal(w.asks.length, 3); await b.stop(held.id); await tick(); assert.deepEqual([b.get(held.id).state, b.get(held.id).code], ['failed', 'stopped']); assert.ok(b.again(held.id).ok); assert.equal(b.get(held.id).state, 'waiting'); assert.ok(b.edit(held.id, { text: 'better', auto: true, can: 'look' }).ok); assert.deepEqual([b.get(held.id).text, b.get(held.id).can], ['better', 'look']); b.clear(); assert.equal(b.items.length, 1);
});

test('waiting work: the order can change, and a new conversation can be started', async () => {
  const { b, w } = box(); const a = b.add({ text: 'aa', target: conv() }); b.add({ text: 'other', target: conv('conv-2') }); const c = b.add({ text: 'cc', target: conv() }); b.move(c.id, -1); assert.deepEqual(b.items.map((x) => x.text), ['cc', 'other', 'aa']); b.move(c.id, -1); assert.equal(b.items[0].text, 'cc'); for (const x of [...b.items]) b.remove(x.id);
  b.add({ text: 'start here', target: { key: null, title: 'app', cwd: '/w', where: 'desktop', project: 'p1' } }); await b.tick(); assert.equal(w.asks[0].carry.resume, null); assert.match(w.asks[0].session, /^[0-9a-f-]{36}$/); w.answer(); await tick(); assert.equal(b.brief(b.items[0]).go.app, null, 'too short to be a conversation id'); b.items[0].session = 'e516cbe4-fb26'; assert.equal(b.brief(b.items[0]).go.app, 'claude://resume?session=e516cbe4-fb26'); assert.ok(a.ok);
});

test('waiting work: an open conversation gets it through its own inbox', async () => {
  const { b, w } = box(); w.sessions.set('conv-1', { key: 'conv-1', state: 'busy', since: w.now, where: 'desktop' }); const got = []; const id = b.add({ text: 'do this', target: conv(), lang: 'zh-TW' }).id;
  b.listen({ session: 'conv-1', pid: 5, reply: (o) => got.push(o) }); await b.tick(); assert.equal(b.get(id).why, 'busy'); w.sessions.get('conv-1').state = 'waiting'; await b.tick(); assert.equal(b.get(id).why, 'asks'); assert.equal(got.length, 0);
  w.sessions.get('conv-1').state = 'idle'; assert.equal(b.brief(b.get(id)).plan, 'live'); await b.tick(); assert.equal(w.asks.length, 0, 'nothing is started beside it'); assert.equal(got.length, 1); assert.match(got[0].text, /^do this\n\n.*LocalDeck/s); assert.equal(b.get(id).state, 'sending'); b.delivered({ id, ok: true }); assert.equal(b.get(id).state, 'sent');
  w.now += 3000; Object.assign(w.sessions.get('conv-1'), { state: 'busy', since: w.now }); await b.tick(); assert.equal(b.get(id).state, 'running'); w.sessions.get('conv-1').state = 'waiting'; w.sessions.get('conv-1').needs = 'ok'; assert.equal(b.brief(b.get(id)).needs, 'ok'); assert.equal((await b.stop(id)).code, 'stop-there'); w.now += 3000; Object.assign(w.sessions.get('conv-1'), { state: 'idle', since: w.now }); await b.tick(); assert.equal(b.get(id).state, 'done');
  // a program that moved on to another conversation is asked about that one
  const other = []; b.listen({ session: 'conv-1', pid: 77, reply: (o) => other.push(o) }); assert.ok(b.linkedTo('moved-on'));
});

test('waiting work: nothing goes out twice', async () => {
  const { b, w, dir } = box(); const s = { key: 'conv-1', state: 'idle', since: w.now - 1e6, where: 'desktop' }; w.sessions.set('conv-1', s); const got = []; const id = b.add({ text: 'once', target: conv() }).id; b.listen({ session: 'conv-1', pid: 5, reply: (o) => got.push(o) }); await b.tick(); assert.equal(got.length, 1);
  w.now += 80000; b.listen({ session: 'conv-1', pid: 5, reply: (o) => got.push(o) }); await b.tick(); assert.equal(got.length, 1, 'the answer got lost, but it may have arrived'); assert.equal(b.get(id).state, 'sent'); w.now += 130000; await b.tick(); assert.deepEqual([b.get(id).state, b.get(id).code], ['failed', 'no-reaction']);
  // nobody fetched it: that one may be tried another way
  const two = b.add({ text: 'later', target: conv() }).id; b.lines.clear(); b.listen({ session: 'conv-1', pid: 5, reply: () => {} })?.(); await b.tick(); assert.equal(b.get(two).state, 'sending'); w.now += 80000; w.quota = { state: 'wait' }; await b.tick(); assert.equal(b.get(two).state, 'waiting');
  // LocalDeck restarts while something runs in the background
  w.quota = { state: 'ok' }; w.sessions.clear(); await b.tick(); assert.equal(b.get(two).state, 'running'); b.get(two).pid = 4242; b.save(); const again = box({ stateDir: dir }); const x = again.b.get(two); assert.deepEqual([x.state, x.code], ['failed', 'interrupted']); assert.deepEqual(again.b.left, [{ pid: 4242, ai: 'claude' }]); await again.b.tick(); assert.equal(again.w.asks.length, 0);
});

test('waiting work: never into a conversation that is open somewhere else', async () => {
  const { b, w } = box(); w.sessions.set('conv-1', { key: 'conv-1', state: 'idle', since: w.now, where: 'terminal' }); const id = b.add({ text: 'careful', target: conv() }).id; await b.tick(); assert.equal(b.get(id).why, 'connecting', 'it may still find LocalDeck'); w.now += WARMUP + 1; assert.equal(b.brief(b.get(id)).plan, 'copy'); await b.tick(); assert.deepEqual(w.asks[0].carry, { resume: 'conv-1', fork: true, can: 'edit' }); w.answer(); await tick(); assert.equal(b.get(id).session, 'out-1');
  const c = box(); c.w.open.add('conv-1'); c.w.now += WARMUP + 1; const cid = c.b.add({ text: 'not listed yet', target: conv() }).id; await c.b.tick(); assert.equal(c.w.asks.length, 0, 'a program still holds it'); assert.equal(c.b.get(cid).why, 'connecting');
  const g = box(); g.w.sessions.set('conv-1', { key: 'conv-1', state: 'idle', since: 1 }); g.w.now += WARMUP + 1; const gid = g.b.add({ text: 'grok work', target: conv(), ai: 'grok' }).id; await g.b.tick(); assert.equal(g.b.get(gid).why, 'close-first'); assert.equal((await g.b.send(gid)).code, 'close-first');
});

test('waiting work: refused halfway, it is finished later instead of started over', async () => {
  const { b, w } = box(); const id = b.add({ text: 'long job', target: conv() }).id; await b.tick(); w.asks[0].onEvent({ type: 'step', kind: 'edit', tool: 'Edit', what: 'a.js' }); w.asks[0].onEvent({ type: 'quota', info: { status: 'rejected', resetsAt: 1e9 + 600 } }); w.answer({ state: 'failed', answer: '', error: "You've hit your session limit · resets 3:45pm", session: 'conv-1' }); await tick();
  assert.equal(b.get(id).state, 'waiting'); assert.equal(w.blocked, (1e9 + 600) * 1000); w.quota = { state: 'ok' }; await b.tick(); assert.notEqual(w.asks[1].prompt, 'long job'); assert.match(w.asks[1].prompt, /finish what was asked/); assert.equal(w.asks[1].carry.resume, 'conv-1'); w.answer(); await tick(); assert.equal(b.get(id).state, 'done');
  const c = box(); const cid = c.b.add({ text: 'not begun', target: conv() }).id; await c.b.tick(); c.w.answer({ state: 'failed', answer: '', error: 'usage limit reached, try again in 2 hours', session: null }); await tick(); assert.equal(c.w.blocked, c.w.now + 120 * MIN); c.w.quota = { state: 'ok' }; await c.b.tick(); assert.equal(c.w.asks[1].prompt, 'not begun'); c.w.answer({ state: 'failed', answer: '', error: 'something else' }); await tick(); assert.deepEqual([c.b.get(cid).state, c.b.get(cid).error], ['failed', 'something else']);
});

// ---------- the inbox of a conversation ----------
test('inbox: posts what LocalDeck has, with the token first', async () => {
  const sock = process.platform === 'win32' ? `\\\\.\\pipe\\ld-test-${process.pid}` : path.join(tmp('sock'), 's'); const lines = []; const srv = net.createServer((c) => { let t = ''; c.on('data', (d) => { t += d; }); c.on('end', () => lines.push(...t.trim().split('\n').map((l) => JSON.parse(l)))); c.on('error', () => {}); }); await new Promise((r) => srv.listen(sock, r));
  const stop = new AbortController(); const calls = []; const api = async (m, p, b) => { calls.push([m, p, b]); if (m === 'POST') { stop.abort(); return { status: 200, data: {} }; } return { status: 200, data: { id: 'i1', text: '做這件\n第二行' } }; };
  assert.equal(await listen(api, { env: {}, signal: stop.signal }), false, 'not inside a conversation'); assert.equal(await listen(api, { env: { CLAUDE_CODE_MESSAGING_SOCKET: `uds:${sock}`, CLAUDE_CODE_MESSAGING_TOKEN: 'tok', CLAUDE_CODE_SESSION_ID: 's 1' }, pid: 12, signal: stop.signal }), true); await tick(50); srv.close();
  assert.deepEqual(lines, [{ type: 'auth', token: 'tok' }, { type: 'user', message: { role: 'user', content: '做這件\n第二行' } }]); assert.equal(calls[0][1], '/api/agents/inbox?session=s%201&pid=12'); assert.deepEqual(calls[1][2], { id: 'i1', ok: true, error: '' }); assert.ok(!JSON.stringify(calls).includes('tok'), 'the token stays in this process');
  assert.equal((await post({ socket: `${sock}-nobody`, token: 't', text: 'x' })).ok, false);
});

// ---------- getting back ----------
test('open: the right link for each app, and none that could carry something else', async () => {
  const c = { ai: 'claude', key: 'e516cbe4-fb26', open: true }; assert.equal(ways({ ...c, where: 'desktop', host: 'local_01bf-5' }).app, 'claude://code/continue?session=local_01bf-5'); assert.equal(ways({ ...c, where: 'desktop', host: 'x&y' }).app, 'claude://resume?session=e516cbe4-fb26'); assert.equal(ways({ ...c, where: 'VS Code' }).app, 'vscode://anthropic.claude-code/open?session=e516cbe4-fb26'); assert.equal(ways({ ...c, where: 'terminal' }).how, 'window'); assert.equal(ways({ ...c, where: 'terminal', open: false, cwd: '/w' }).how, 'terminal'); assert.equal(ways({ ...c, where: 'script' }).how, null);
  assert.equal(ways({ ...c, where: 'desktop', bridge: 'session_01Ab' }).web, 'https://claude.ai/code/session_01Ab'); assert.equal(ways({ ...c, where: 'desktop', bridge: 'session_1/../x' }).web, null); assert.equal(ways({ ...c, key: 'a b&c', where: 'desktop' }).app, null); assert.equal(ways({ ai: 'codex', key: 'thread-12' }).cmd, 'codex resume thread-12');
  const P = [{ pid: 9, ppid: 7, name: 'claude.exe' }, { pid: 7, ppid: 3, name: 'Code.exe', exe: 'C:\\Code.exe' }, { pid: 3, ppid: 1, name: 'Code.exe', exe: 'C:\\Code.exe' }]; assert.deepEqual(editorOf(9, P), { scheme: 'vscode', exe: 'C:\\Code.exe' }); assert.equal(editorOf(5, P), null); const started = []; const cur = P.map((p) => ({ ...p, name: p.name.replace('Code', 'Cursor'), exe: p.exe && 'C:\\Cursor.exe' }));
  assert.deepEqual(await openConversation({ ...c, where: 'VS Code', pid: 9, cwd: '/w' }, { processes: cur, platform: 'win32', start: (...a) => started.push(a), wait: 1 }), { ok: true, url: 'cursor://anthropic.claude-code/open?session=e516cbe4-fb26' }); assert.deepEqual(started, [['C:\\Cursor.exe', [path.resolve('/w')]]]);
  assert.deepEqual(await openConversation({ ...c, where: 'terminal', pid: 9 }, { focus: async (pid) => ({ ok: pid === 9 }) }), { ok: true }); const t = terminalWith({ file: "C:\\it's\\claude.exe", pre: [] }, ['--resume', 'x1'], 'C:\\w', 'win32'); assert.equal(t[1].at(-1), "& 'C:\\it''s\\claude.exe' '--resume' 'x1'"); assert.ok(terminalWith({ file: '/c', pre: [] }, ['--resume', 'x1'], "/it's", 'linux')[1].at(-1).includes(`cd '/it'\\''s' &&`));
});

test('open: only on this computer, also through its own tailnet address', () => {
  const req = (a, h = {}) => ({ socket: { remoteAddress: a }, headers: h }); const own = () => ({ ts: [{ address: '100.64.0.1' }], none: undefined }); assert.ok(isHere(req('127.0.0.1'), own)); assert.ok(isHere(req('127.0.0.1', { 'x-forwarded-for': '100.64.0.1' }), own)); assert.ok(!isHere(req('127.0.0.1', { 'x-forwarded-for': '100.64.0.9' }), own)); assert.ok(!isHere(req('100.64.0.9'), own)); assert.ok(!isHere(req('100.64.0.9', { 'x-forwarded-for': '100.64.0.1' }), own));
});

test('conversations closed lately: title and folder only, without scripts and archived ones', () => {
  const h = tmp('home'); const now = Date.now(); const cwd = path.join(h, 'my app'); const dir = path.join(h, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(h, '.claude', 'sessions'), { recursive: true });
  const save = (id, o, title, more = []) => fs.writeFileSync(path.join(dir, `${id}.jsonl`), [{ type: 'user', cwd, entrypoint: 'claude-desktop', message: { content: 'secret words '.repeat(40) }, ...o }, ...more, ...(title ? [{ type: 'ai-title', aiTitle: title }] : [])].map((x) => JSON.stringify(x)).join('\n'));
  save('desk-one', {}, 'A title', [{ type: 'user', cwd: path.join(cwd, 'deeper'), entrypoint: 'claude-desktop' }]); save('named-one', { entrypoint: 'claude-vscode' }, 'Old', [{ type: 'custom-title', customTitle: 'My own name' }]); save('script-1', { entrypoint: 'sdk-cli' }, 'A script'); save('untitled', {}, ''); save('archived', {}, 'Put away'); save('old-one', {}, 'Long ago'); fs.utimesSync(path.join(dir, 'old-one.jsonl'), new Date(now - 30 * 86400000), new Date(now - 30 * 86400000));
  const app = path.join(h, 'local', 'Claude-Data', 'x', 'claude-code-sessions', 'a', 'b'); fs.mkdirSync(app, { recursive: true }); fs.writeFileSync(path.join(app, 'local_1.json'), JSON.stringify({ sessionId: 'local_1', cliSessionId: 'desk-one', title: 'Name in the app' })); fs.writeFileSync(path.join(app, 'local_2.json'), JSON.stringify({ sessionId: 'local_2', cliSessionId: 'archived', isArchived: true }));
  const b = new SessionBook({ home: h, env: { LOCALAPPDATA: path.join(h, 'local') }, platform: 'win32' }); const l = b.recent({ projects: [{ id: 'p', name: 'my app', path: cwd }] }); assert.deepEqual(l.map((x) => [x.key, x.title, x.where, x.cwd, x.project]).sort(), [['desk-one', 'Name in the app', 'desktop', cwd, 'p'], ['named-one', 'My own name', 'VS Code', cwd, 'p']]); assert.equal(l.find((x) => x.key === 'desk-one').go.app, 'claude://code/continue?session=local_1'); assert.ok(!JSON.stringify(l).includes('secret words'));
  fs.writeFileSync(path.join(h, '.claude', 'sessions', '1.json'), JSON.stringify({ sessionId: 'desk-one', pid: process.pid })); assert.ok(b.isOpen('desk-one')); assert.ok(!b.isOpen('named-one')); fs.writeFileSync(path.join(h, '.claude', 'sessions', '2.json'), JSON.stringify({ sessionId: 'named-one', pid: 2 ** 30 })); assert.ok(!b.isOpen('named-one'), 'its program is gone');
});

// ---------- the API ----------
test('API: writing down, changing, sending and opening', async () => {
  const cfg = demoConfig(tmp('api')); const hub = new DemoHub(cfg); await hub.refreshProjects(); await hub.tick(); const srv = createServer({ hub, config: cfg, assistant: null, logger: { log() {}, warn() {}, error() {} } }); const server = srv.server || srv; await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
  const api = (m, p, b, h = { 'x-localdeck': '1' }) => new Promise((ok, no) => { const r = http.request({ port, host: '127.0.0.1', method: m, path: p, headers: { ...h, 'content-type': 'application/json' } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => ok({ status: res.statusCode, data: JSON.parse(t || '{}') })); }); r.on('error', no); r.end(b ? JSON.stringify(b) : undefined); });
  try {
    const g = (await api('GET', '/api/agents?lang=zh-TW')).data; assert.equal(g.here, true); assert.equal(g.quota.claude.state, 'wait'); assert.ok(g.sessions.every((s) => s.go && !('cwd' in s))); assert.ok(g.recent.length && !('cwd' in g.recent[0])); assert.ok(g.outbox.some((x) => x.state === 'done' && x.answer)); const key = g.sessions[0].key;
    const a = await api('POST', '/api/agents/outbox', { op: 'add', key, text: 'write a test' }); assert.equal(a.status, 200); const id = a.data.id; assert.equal((await api('POST', '/api/agents/outbox', { op: 'add', key: 'nope', text: 'write a test' })).data.code, 'gone'); assert.equal((await api('POST', '/api/agents/outbox', { op: 'constructor' })).status, 400); assert.equal((await api('POST', '/api/agents/outbox', { op: 'edit', id, text: 'write two tests', auto: false })).status, 200); const x = (await api('GET', '/api/agents')).data.outbox.find((y) => y.id === id); assert.deepEqual([x.text, x.auto, x.state], ['write two tests', false, 'waiting']);
    assert.equal((await api('POST', '/api/agents/outbox', { op: 'send', id })).status, 200); assert.equal((await api('POST', '/api/agents/outbox', { op: 'remove', id })).data.code, 'under-way'); assert.equal((await api('POST', '/api/agents/outbox', { op: 'stop', id })).status, 200); assert.equal((await api('POST', '/api/agents/open', { key })).data.code, 'demo'); assert.equal((await api('POST', '/api/agents/open', { key }, { 'x-localdeck': '1', 'x-forwarded-for': '203.0.113.9' })).status, 403); assert.equal((await api('POST', '/api/agents/outbox', { op: 'clear' }, {})).status, 403, 'writes need the header'); assert.equal((await api('POST', '/api/agents/limits', { stopAt: 95 })).data.limits.stopAt, 95);
  } finally { server.close(); server.closeAllConnections?.(); }
});
