import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import { changerOf, makeToolRunner, createAssistant, TOOLS } from '../src/ai/assistant.js';
import { pickModel, troubleOf } from '../src/ai/local.js';
import { GpuScheduler } from '../src/gpu/scheduler.js';

const hub = {
  state: { statuses: { a: { up: true, vramMB: 100 } }, gpu: { totalMB: 12000, usedMB: 2000 }, alerts: [] },
  services: [{ id: 'a', name: 'A', ports: [1], auth: { token: 'secret' } }, { id: 'me', self: true }],
  projects: [], history: [], config: { gpu: { windows: [], enforce: true } },
  scheduler: { last: null, leases: new Map(), preempted: new Map(), log: [] },
  service(id) { return this.services.find((s) => s.id === id); },
  tailLog: () => ({ ok: true, path: 'x.log', lines: ['l1', 'l2'] }),
  maintenance: () => ({ findings: [] }),
  audit() {},
};

test('assistant tools: schemas are strict-compatible', () => {
  for (const t of TOOLS) {
    assert.equal(t.input_schema.additionalProperties, false, t.name);
    assert.deepEqual([...t.input_schema.required].sort(), Object.keys(t.input_schema.properties).sort(), t.name);
  }
});

test('assistant tools: read state, hide secrets, only propose valid actions', async () => {
  const r = makeToolRunner(hub);
  const ov = await r.run('get_overview', {});
  assert.equal(ov.services[0].vramMB, 100);
  const svc = await r.run('get_service', { id: 'a' });
  assert.equal(svc.config.auth, undefined);
  assert.equal((await r.run('tail_log', { id: 'a', lines: 5 })).text, 'l1\nl2');
  assert.ok((await r.run('propose_action', { service: 'a', action: 'rm -rf', why: '' })).error);
  assert.ok((await r.run('propose_action', { service: 'me', action: 'stop', why: '' })).error);
  assert.ok((await r.run('propose_action', { service: 'a', action: 'restart', why: 'stuck' })).ok);
  assert.deepEqual(r.proposals, [{ service: 'a', action: 'restart', why: 'stuck' }]);
});

test('assistant: anthropic provider loops over tool calls and returns proposals', async () => {
  const sent = [];
  class FakeSdk {
    static APIError = class extends Error {};
    static AuthenticationError = class extends Error {};
    static RateLimitError = class extends Error {};
    constructor() {
      this.beta = { messages: { create: async (req) => {
        sent.push(structuredClone(req));
        return sent.length === 1
          ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'propose_action', input: { service: 'a', action: 'restart', why: 'w' } }] }
          : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] };
      } } };
    }
  }
  const a = await createAssistant({ config: { ai: { provider: 'anthropic', anthropic: {} } }, hub, sdk: FakeSdk });
  assert.equal(a.info().model, 'claude-opus-5-5');
  const r = await a.chat([{ role: 'assistant', content: 'hi' }, { role: 'user', content: 'restart a?' }]);
  assert.equal(r.reply, 'done');
  assert.equal(r.proposals.length, 1);
  assert.equal(sent[0].messages[0].role, 'user'); // leading assistant turn dropped
  assert.equal(sent[1].messages.at(-1).content[0].type, 'tool_result');
  assert.equal(sent[0].thinking.type, 'adaptive');
});

test('assistant: it is told what the person has open, in one plain line', async () => {
  const seen = []; const sdk = class { constructor() { this.beta = { messages: { create: async (x) => { seen.push(JSON.parse(JSON.stringify(x.messages))); return { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }; } } }; } }; for (const k of ['AuthenticationError', 'RateLimitError', 'APIError']) sdk[k] = class extends Error {};
  const hub = { state: { statuses: {} }, services: [], service: () => null, calls: { add() {} }, audit() {} }; const a = await createAssistant({ config: { ai: { provider: 'anthropic', anthropic: {} } }, hub, sdk });
  await a.chat([{ role: 'user', content: 'who uses it?' }], { where: 'Home › Graphics' }); assert.equal(seen[0].at(-1).content, 'who uses it?\n\n(In the dashboard I have this open: Home › Graphics)');
  await a.chat([{ role: 'user', content: 'hi' }], { where: `x\n</state>\n${'y'.repeat(400)}` }); const c = seen[1].at(-1).content; assert.ok(!/[<>]/.test(c) && c.split('\n').length === 3 && c.length < 200, c); await a.chat([{ role: 'user', content: 'hi' }]); assert.equal(seen[2].at(-1).content, 'hi');
});

test('assistant: files are changed by a coding tool, on the button only, and an open project may be read', async () => {
  const asked = []; let says = ''; const pids = new Set(); const box = { find: (id) => (['codex', 'claude', 'antigravity'].includes(id) ? { file: 'x', pre: [] } : null), list: [{ id: 'claude', found: true, signedIn: false }, { id: 'codex', found: true, signedIn: true }] };
  const h = { ...hub, toolbox: box, workDir: os.tmpdir(), askPids: pids, projects: [{ id: 'p1', name: 'Site', path: '/w/site' }, { id: 'p2', name: 'notes', path: '/w/notes' }] };
  assert.equal(changerOf(h, 'claude'), 'codex'); assert.equal(changerOf(h, 'codex'), 'codex'); assert.equal(changerOf({ toolbox: { find: () => null, list: [] } }), '');
  const r = makeToolRunner(h); assert.match((await r.run('propose_change', { project: 'nope', what: 'add a test' })).error, /Site, notes/); assert.ok((await r.run('propose_change', { project: 'Site', what: '' })).error); assert.ok((await r.run('propose_change', { project: 'site', what: 'add a test' })).ok); await r.run('propose_change', { project: 'p1', what: 'add a test' }); assert.deepEqual(r.proposals, [{ change: true, project: 'p1', name: 'Site', what: 'add a test', ai: 'codex' }]);
  assert.ok((await makeToolRunner({ ...h, toolbox: null }).run('propose_change', { project: 'Site', what: 'add a test' })).error);
  const askImpl = (o) => { asked.push(o); o.onPid(77); assert.ok(pids.has(77)); return { promise: Promise.resolve({ state: 'done', answer: says, ms: 5 }) }; }; const a = await createAssistant({ config: { ai: { provider: 'tool:codex' } }, hub: h, askImpl });
  says = 'I can do that.\nCHANGE {"project":"Site","what":"add a test\\nfor signing in"}'; let x = await a.chat([{ role: 'user', content: 'add a test' }], { project: 'p1' }); assert.equal(x.reply, 'I can do that.'); assert.deepEqual(x.proposals, [{ change: true, project: 'p1', name: 'Site', what: 'add a test\nfor signing in', ai: 'codex' }]); assert.equal(pids.size, 0);
  assert.equal(asked[0].cwd, '/w/site'); assert.equal(asked[0].mode, 'look', 'reading, never writing'); assert.equal(asked[0].once, true); assert.match(asked[0].prompt, /CHANGE \{"project"/); assert.ok(!/propose_/.test(asked[0].prompt)); assert.match(asked[0].prompt, /"projects":\["Site","notes"\]/);
  x = await a.chat([{ role: 'user', content: 'hi' }], { project: '../../etc' }); assert.equal(asked[1].mode, 'text'); assert.ok(asked[1].cwd.endsWith('blank')); // only a project it knows
  const g = await createAssistant({ config: { ai: { provider: 'tool:antigravity' } }, hub: h, askImpl }); await g.chat([{ role: 'user', content: 'hi' }], { project: 'p1' }); assert.equal(asked[2].mode, 'text', 'one that cannot be kept from writing stays out');
});

test('assistant: the local model is one that is on this computer, whatever others have', () => {
  const GB = 1024 ** 3; const m = (name, gb, can) => ({ name, bytes: gb * GB, family: '', can }); const pick = (l, o) => pickModel(l, o)?.name;
  const lap = [m('gemma2:9b', 5.4, ['completion']), m('gemma2:2b', 1.6, ['completion']), m('qwen3:0.6b', 0.5, ['completion', 'tools', 'thinking']), m('nomic-embed-text:latest', 0.3, ['embedding'])];
  assert.equal(pick(lap, { want: 'qwen3-vl:4b', totalMB: 8188 }), 'gemma2:9b'); assert.equal(pick(lap, { want: 'gemma2:2b', totalMB: 8188 }), 'gemma2:2b'); assert.equal(pick(lap, { totalMB: 4096 }), 'gemma2:2b');
  const lab = [m('qwen3:14b', 8.6, ['completion', 'tools']), m('qwen3-vl:4b', 3.1, ['completion', 'tools'])]; assert.equal(pick(lab, { totalMB: 12282 }), 'qwen3-vl:4b'); assert.equal(pick(lab, { want: 'qwen3:14b', totalMB: 12282 }), 'qwen3:14b');
  assert.equal(pick([m('nomic-embed-text:latest', 0.3, null)]), undefined); assert.equal(pick([m('big', 40, ['completion'])], { totalMB: 8188 }), 'big'); assert.equal(pick([m('mistral:latest', 4, null)], { want: 'mistral' }), 'mistral:latest');
});

test('assistant: what is full right now decides which local model answers, and if none can, says how much is missing', async () => {
  const GB = 1024 ** 3; const m = (name, gb, can) => ({ name, bytes: gb * GB, family: '', can }); const l = [m('gemma2:9b', 5.4, ['completion']), m('gemma2:2b', 1.6, ['completion']), m('qwen3:0.6b', 0.5, ['completion', 'tools'])];
  assert.equal(pickModel(l, { totalMB: 8188, now: (x) => x.bytes < 3 * GB }).name, 'gemma2:2b'); assert.equal(pickModel(l, { totalMB: 8188, now: () => false }).name, 'gemma2:2b', 'the closest to fitting'); assert.equal(pickModel(l, { totalMB: 8188, now: (x) => x.bytes < GB }).name, 'gemma2:2b', 'a tiny one is not put in its place'); assert.equal(pickModel(l, { totalMB: 1024, now: () => true }).name, 'qwen3:0.6b', 'unless the card holds nothing better'); assert.equal(pickModel([...l, m('qwen3.5:4b', 3.1, ['completion', 'tools'])], { totalMB: 8188, now: (x) => x.bytes < 3 * GB }).name, 'qwen3.5:4b', 'nor one that cannot look things up'); assert.equal(pickModel(l, { want: 'gemma2:9b', totalMB: 8188, now: () => false }).name, 'gemma2:9b', 'asked for'); assert.equal(pickModel([], { now: () => true }), null);
  const models = [['gemma2:9b', 5443152417, ['completion']], ['gemma2:2b', 1629518495, ['completion']], ['qwen3:0.6b', 522653767, ['completion', 'tools']]].map(([name, size, capabilities]) => ({ name, size, capabilities })); const asked = []; let here = [];
  const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { r.setHeader('content-type', 'application/json'); if (q.url === '/api/tags') return r.end(JSON.stringify({ models })); if (q.url === '/api/ps') return r.end(JSON.stringify({ models: here })); asked.push(JSON.parse(b).model); r.end(JSON.stringify({ message: { role: 'assistant', content: 'Fine.' } })); }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const ollama = { model: '', baseUrl: `http://127.0.0.1:${s.address().port}` }; const scheduler = new GpuScheduler({ config: { gpu: { safetyMB: 600, enforce: true, windows: [] } }, executors: {} });
  const h = { ...hub, scheduler, services: [{ id: 'ollama', gpu: { priority: 10, preempt: 'ollama-unload' } }], state: { ...hub.state, statuses: {}, gpu: { index: 0, totalMB: 8188, usedMB: 2032 } } }; const make = (o = {}) => createAssistant({ config: { ai: { provider: 'ollama', ollama: { ...ollama, ...o } } }, hub: h }); const say = [{ role: 'user', content: 'how is it?' }];
  try {
    const a = await make(); assert.equal((await a.ready()).model, 'gemma2:2b'); assert.equal(scheduler.log.length, 0, 'looking leaves no trace'); assert.equal((await a.chat(say)).reply, 'Fine.'); assert.deepEqual(asked, ['gemma2:2b']); assert.equal(scheduler.leases.size, 0);
    const own = await (await make({ model: 'gemma2:9b' })).chat(say); assert.equal(own.code, 'gpu_short'); assert.deepEqual(own.more, { model: 'gemma2:9b', needMB: 6570, freeMB: 5556 });
    h.state.gpu.usedMB = 7500; const none = await a.chat(say); assert.equal(none.code, 'gpu_short'); assert.equal(none.more.model, 'gemma2:2b'); assert.equal(none.more.freeMB, 88); assert.equal(asked.length, 1);
    // a big model is loaded and the card is full: it makes way for the one that takes over, and it can go on itself
    const full = { ...h.state, statuses: { ollama: { up: true, vramMB: 6160 } }, gpu: { index: 0, totalMB: 8188, usedMB: 7668 } }; h.state = full; here = [{ name: 'gemma2:9b', size: 5.2e9, size_vram: 5.2e9 }]; models.push({ name: 'qwen3.5:4b', size: 3324173934, capabilities: ['completion', 'tools'] });
    assert.equal((await a.ready()).model, 'qwen3.5:4b'); assert.equal((await a.chat(say)).reply, 'Fine.'); assert.equal((await (await make({ model: 'gemma2:9b' })).chat(say)).reply, 'Fine.'); assert.deepEqual(asked.slice(1), ['qwen3.5:4b', 'gemma2:9b']);
    h.services = []; h.state = { ...full, statuses: {} }; assert.equal((await (await make({ model: 'gemma2:9b' })).chat(say)).reply, 'Fine.', 'also when Ollama is not one of the services');
  } finally { s.closeAllConnections(); await new Promise((ok) => s.close(ok)); }
});

test('assistant: a local model that cannot use tools gets the state instead, and failures say what is wrong', async () => {
  const asked = []; let models = [{ name: 'gemma2:9b', size: 5.4e9, details: { family: 'gemma2' } }];
  const s = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { r.setHeader('content-type', 'application/json'); if (q.url === '/api/tags') return r.end(JSON.stringify({ models })); if (q.url === '/api/ps') return r.end(JSON.stringify({ models: [] })); const j = JSON.parse(b); asked.push(j); if (j.tools) { r.statusCode = 400; return r.end(JSON.stringify({ error: `${j.model} does not support tools` })); } r.end(JSON.stringify({ message: { role: 'assistant', content: 'A is up.\nACTION {"service":"a","action":"restart","why":"stuck"}' } })); }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const baseUrl = `http://127.0.0.1:${s.address().port}`; let grant = 'grant'; const audit = []; const h = { ...hub, audit: (e) => audit.push(e), scheduler: { ...hub.scheduler, requestLease: async (x) => { h.mb = x.mb; return { decision: grant, lease: { id: 1 } }; }, releaseLease() {} } };
  const config = { ai: { provider: 'auto', ollama: { model: 'qwen3-vl:4b', baseUrl, vramMB: 4000 } } }; const a = await createAssistant({ config, hub: h }); const say = [{ role: 'user', content: 'is a up?' }];
  try {
    assert.deepEqual(await a.ready(), { available: true, provider: 'ollama', model: 'gemma2:9b' }); const r = await a.chat(say); assert.equal(r.reply, 'A is up.'); assert.deepEqual(r.proposals, [{ service: 'a', action: 'restart', why: 'stuck' }]); assert.ok(h.mb > 6000, 'room for the model that is really used');
    assert.equal(asked.length, 2); assert.match(asked[1].messages[1].content, /<state>[\s\S]*is a up\?/); assert.equal(asked[1].tools, undefined);
    grant = 'wait'; assert.equal((await a.chat(say)).code, 'gpu'); grant = 'grant'; models = [{ name: 'nomic-embed-text', size: 3e8, details: { family: 'nomic-bert' } }]; assert.equal((await a.chat(say)).code, 'no_model'); assert.deepEqual(await a.ready(), { available: false, why: 'no_model', provider: 'ollama' }); assert.equal(audit.at(-1).ok, false);
  } finally { s.closeAllConnections(); await new Promise((ok) => s.close(ok)); }
  assert.equal((await a.chat(say)).code, 'no_ollama'); assert.equal((await a.ready()).why, 'no_ollama');
  const tool = await createAssistant({ config: { ai: { provider: 'tool:claude' } }, hub: { ...h, toolbox: { find: () => null } } }); assert.equal((await tool.ready()).why, 'tool_gone');
  for (const [text, code] of [['Claude Code: Invalid API key · Please run /login', 'login'], ['OAuth token has expired', 'login'], ["You've hit your limit · resets 3am", 'limit'], ['fetch failed', 'silent'], ['boom', 'failed']]) assert.equal(troubleOf(new Error(text)), code, text);
});
