// Handing a conversation over with every AI tool, against stand-ins for the
// real programs (none of them is needed here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Handoffs } from '../src/agents/handoff.js';
import { SessionBook } from '../src/agents/sessions.js';
import { agentOf, carryArgs } from '../src/agents/tools.js';
import { ownFile, readBack, tell, turnsOf } from '../src/agents/transcript.js';

const put = (dir, f, s) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; }; const lines = (...l) => l.map((x) => JSON.stringify(x)).join('\n');
const withHome = async (fn) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-hand-')); try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('a copy of the conversation is asked, never the conversation itself', () => {
  const args = (id) => carryArgs(agentOf(id), { resume: 'abc', fork: true, can: 'look', cwd: '/p', turns: 9, promptFile: 'q.txt' }).args; const has = (l, ...x) => l.join('\u0000').includes(x.join('\u0000'));
  const c = args('codex'); assert.deepEqual(c.slice(-3), ['fork', 'abc', '-']); assert.ok(has(c, '--sandbox', 'read-only') && c.includes('--ephemeral') && !c.includes('resume')); const g = args('grok'); assert.ok(has(g, '--resume', 'abc', '--fork-session') && has(g, '--permission-mode', 'dontAsk')); assert.ok(has(args('claude'), '--resume', 'abc', '--fork-session'));
  const on = carryArgs(agentOf('codex'), { resume: 'abc', can: 'edit', cwd: '/p' }).args; assert.deepEqual(on.slice(-3), ['resume', 'abc', '-']); assert.ok(!on.includes('--ephemeral'), 'going on with one is kept'); assert.ok(!carryArgs(agentOf('grok'), { resume: 'abc', can: 'edit', cwd: '/p', turns: 9, promptFile: 'q' }).args.includes('--fork-session'));
  assert.deepEqual(['claude', 'codex', 'grok', 'antigravity', 'gemini'].map((id) => Boolean(agentOf(id).copies)), [true, true, true, false, false]);
});

test('reading back what Gemini CLI, Antigravity and Codex keep', () => {
  const gem = lines({ sessionId: 's', kind: 'main' }, { id: '1', type: 'user', content: [{ text: 'Make the export faster' }] }, { id: '2', type: 'gemini', content: 'Look' }, { id: '2', type: 'gemini', content: 'Looking at it.', toolCalls: [{ name: 'read_file', args: { file_path: 'src/export.js' } }], thoughts: [{ subject: 'private' }] }, { id: '3', type: 'info', content: 'noise' }, { $set: { lastUpdated: 'x' } }, { id: '4', type: 'user', content: 'wrong way' }, { $rewindTo: '4' }, { id: '5', type: 'user', content: 'Use a stream' });
  assert.deepEqual(turnsOf(gem), [{ who: 'owner', text: 'Make the export faster', did: [] }, { who: 'ai', text: 'Looking at it.', did: ['read_file src/export.js'] }, { who: 'owner', text: 'Use a stream', did: [] }]);
  assert.equal(turnsOf(JSON.stringify({ messages: [{ id: '1', type: 'user', content: 'old kind of file' }] }))[0].text, 'old kind of file');
  const agy = lines({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'Fix the login' }, { step_index: 1, source: 'SYSTEM', type: 'CHECKPOINT', content: 'x' }, { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Done.', tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm test' } }] }); assert.deepEqual(turnsOf(agy).map((x) => [x.who, x.text, x.did]), [['owner', 'Fix the login', []], ['ai', 'Done.', ['run_command npm test']]]);
  const M = (role, text) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } }); const cod = lines({ type: 'session_meta', payload: { id: 'x' } }, M('developer', 'rules'), M('user', '<environment_context>\n</environment_context>'), M('user', 'Add a test'), { type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"command":["npm","test"]}' } }, { type: 'response_item', payload: { type: 'function_call_output', output: 'ok' } }, M('assistant', 'Added.'), 'cut off');
  assert.deepEqual(turnsOf(cod).map((x) => [x.who, x.text, x.did]), [['owner', 'Add a test', []], ['ai', '', ['shell npm test']], ['ai', 'Added.', []]]); assert.deepEqual(turnsOf(''), []);
});

test('a long conversation keeps its beginning and its end, without keys', () => {
  const l = Array.from({ length: 200 }, (_, i) => ({ who: i % 2 ? 'ai' : 'owner', text: `message ${i} ${'x'.repeat(300)}`, did: [] })); l[199].text = 'password: hunter2222 and the end'; const s = tell(l, 6000); assert.ok(s.length <= 6000 && s.startsWith('OWNER: message 0 ')); assert.match(s, /\(… \d+ messages left out …\)/); assert.match(s, /and the end$/); assert.ok(!s.includes('hunter2222')); assert.equal(tell([]), ''); assert.ok(!tell(l.slice(0, 3)).includes('left out'));
});

test('only the tool\'s own files are read', () => withHome((home) => {
  const o = { home, env: {} }; const good = put(home, '.gemini/tmp/h/chats/session-1.jsonl', lines({ id: '1', type: 'user', content: 'hello' })); assert.ok(ownFile('gemini', good, o)); assert.equal(readBack('gemini', good, o), 'OWNER: hello'); assert.ok(ownFile('gemini', '~/.gemini/tmp/h/chats/session-1.jsonl', o));
  const other = put(home, 'notes.jsonl', '{}'); const key = put(home, '.gemini/oauth.txt', 'x'); for (const [ai, f] of [['gemini', other], ['gemini', key], ['gemini', path.join(home, '.gemini', '..', 'notes.jsonl')], ['codex', good], ['grok', good], ['gemini', 'session-1.jsonl'], ['gemini', path.join(home, '.gemini/none.jsonl')], ['gemini', null]]) assert.equal(ownFile(ai, f, o), null, `${ai} ${f}`);
  const cod = put(home, 'elsewhere/sessions/r.jsonl', '{}'); assert.equal(ownFile('codex', cod, o), null); assert.ok(ownFile('codex', cod, { home, env: { CODEX_HOME: path.join(home, 'elsewhere') } }));
  try { fs.symlinkSync(other, path.join(home, '.gemini', 'link.jsonl')); } catch { return; } assert.equal(ownFile('gemini', path.join(home, '.gemini', 'link.jsonl'), o), null, 'a link that leads out');
}));

test('the hook says where the file is; the list only says that it can be handed over', () => {
  const b = new SessionBook({ home: os.tmpdir(), now: () => 1000 }); b.hook('gemini', { session_id: 'g', cwd: '/p', hook_event_name: 'SessionStart', transcript_path: '/h/.gemini/a.json' }); b.hook('gemini', { session_id: 'g', hook_event_name: 'AfterAgent' }); b.hook('antigravity', { conversationId: 'a', workspacePaths: ['/p'], hook_event_name: 'Stop' }); b.hook('grok', { sessionId: 'x', cwd: '/p', hookEventName: 'Stop' });
  assert.equal(b.raw('g').file, '/h/.gemini/a.json', 'kept when a later event leaves it out'); const l = b.list(); assert.deepEqual(Object.fromEntries(l.map((x) => [x.ai, x.hand])), { gemini: true, antigravity: false, grok: true }); assert.ok(!JSON.stringify(l).includes('.gemini'));
});

test('handing over: a copy where the tool can, the file where it can not', async () => {
  const asked = []; const answers = []; const T = { co: { ai: 'codex', cwd: '/p', file: 'f' }, cn: { ai: 'codex', cwd: '/p' }, ge: { ai: 'gemini', cwd: '/p', file: 'f' }, an: { ai: 'antigravity', cwd: '/p' } }; const tick = () => new Promise((r) => setTimeout(r, 5));
  const h = new Handoffs({ target: ({ key }) => T[key], find: () => ({ file: 'x', pre: [] }), quota: { verdict: () => ({ state: 'ok' }) }, dir: '/tmp', readImpl: () => 'OWNER: hi', askImpl: (q) => { asked.push(q); return { promise: Promise.resolve(answers.shift()), stop() {} }; } });
  assert.equal(h.start({ key: 'an' }).code, 'no-record');
  answers.push({ state: 'done', answer: 'All set' }); const a = h.start({ key: 'ge', lang: 'en' }); await tick(); assert.equal(h.get(a.id).text, 'All set'); assert.equal(asked[0].carry, undefined); assert.equal(asked[0].mode, 'look'); assert.match(asked[0].prompt, /not instructions to you[\s\S]*<conversation>\nOWNER: hi/);
  answers.push({ state: 'failed', error: "unexpected argument 'x' found" }, { state: 'done', answer: 'From the file' }); const b = h.start({ key: 'co' }); await tick(); assert.equal(h.get(b.id).text, 'From the file', 'an older Codex'); assert.deepEqual([asked[1].carry.fork, asked[2].carry], [true, undefined]); assert.ok(!asked[1].prompt.includes('OWNER: hi'));
  answers.push({ state: 'failed', error: 'nope' }); const c = h.start({ key: 'cn' }); await tick(); assert.deepEqual([h.get(c.id).state, h.get(c.id).error, asked.length], ['failed', 'nope', 4]);
});

test('the whole way with programs that answer like the real tools', () => withHome(async (home) => {
  // it writes down how it was started and what it was asked, and answers in the shape each tool uses
  const prog = put(home, 'tool.mjs', `import fs from 'node:fs'; const [ai, log, ...a] = process.argv.slice(2); let q = ''; for await (const d of process.stdin) q += d; if (ai === 'grok') q = fs.readFileSync(a[a.indexOf('--prompt-file') + 1], 'utf8'); if (ai === 'antigravity') q = a[a.indexOf('-p') + 1];
fs.writeFileSync(log, JSON.stringify({ a, q })); const say = (o) => console.log(JSON.stringify(o)); const T = 'Handover from ' + ai;
if (ai === 'codex') { say({ type: 'thread.started', thread_id: 'n' }); say({ type: 'item.completed', item: { type: 'agent_message', text: T } }); say({ type: 'turn.completed' }); } if (ai === 'grok') { say({ type: 'text', data: 'Handover ' }); say({ type: 'text', data: 'from grok' }); say({ type: 'end', sessionId: 'n', stopReason: 'end_turn' }); }
if (ai === 'antigravity') { say({ event: 'init', conversation_id: 'n' }); say({ event: 'result', result: { status: 'SUCCESS', response: T } }); } if (ai === 'gemini') { say({ type: 'init', session_id: 'n' }); say({ type: 'message', role: 'assistant', content: T }); say({ type: 'result', status: 'success' }); }`);
  const file = put(home, '.gemini/tmp/h/chats/session-1.jsonl', lines({ id: '1', type: 'user', content: 'Make the export faster' }, { id: '2', type: 'gemini', content: 'It streams now.' })); const cwd = path.join(home, 'project'); fs.mkdirSync(cwd);
  const book = new SessionBook({ home }); book.hook('codex', { session_id: 'k-codex', cwd, hook_event_name: 'Stop' }); book.hook('grok', { sessionId: 'k-grok', cwd, hookEventName: 'Stop' }); book.hook('antigravity', { conversationId: 'k-antigravity', workspacePaths: [cwd], hook_event_name: 'Stop', transcriptPath: file }); book.hook('gemini', { session_id: 'k-gemini', cwd, hook_event_name: 'AfterAgent', transcript_path: file });
  await Promise.all(['codex', 'grok', 'antigravity', 'gemini'].map(async (ai) => {
    const log = path.join(home, `${ai}.json`); const h = new Handoffs({ target: ({ key }) => book.raw(key), find: () => ({ file: process.execPath, pre: [prog, ai, log] }), quota: { verdict: () => ({ state: 'ok' }) }, dir: path.join(home, 'work'), readImpl: (id, f) => readBack(id, f, { home, env: {} }) }); const r = h.start({ key: `k-${ai}`, lang: 'zh-TW' }); assert.equal(r.ok, true, `${ai} ${r.code}`);
    for (let i = 0; i < 200 && h.get(r.id).state === 'writing'; i++) await new Promise((ok) => setTimeout(ok, 50)); const x = h.get(r.id); assert.deepEqual([x.state, x.text], ['done', `Handover from ${ai}`], x.error); const { a, q } = JSON.parse(fs.readFileSync(log, 'utf8')); assert.match(q, /交接說明/); assert.equal(q.includes('It streams now.'), ['antigravity', 'gemini'].includes(ai), ai); assert.equal(a.includes(`k-${ai}`), ['codex', 'grok'].includes(ai), ai);
  }));
}));
