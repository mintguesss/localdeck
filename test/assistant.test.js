import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeToolRunner, createAssistant, TOOLS } from '../src/ai/assistant.js';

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
