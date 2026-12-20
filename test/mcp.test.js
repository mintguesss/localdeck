import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, toolList } from '../src/mcp/server.js';

const calls = [];
const api = async (method, path, body) => { calls.push([method, path, body]); return { status: 200, data: { ok: true, lines: ['a'] } }; };

test('mcp: initialize negotiates a known protocol version', async () => {
  const h = createHandler({ mcp: {} }, api);
  const r = await h({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.equal(await h({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal((await h({ jsonrpc: '2.0', id: 2, method: 'nope' })).error.code, -32601);
});

test('mcp: service actions are hidden and refused unless allowed', async () => {
  assert.ok(!toolList({ allowActions: false }).some((t) => t.name === 'localdeck_service_action'));
  const h = createHandler({ mcp: { allowActions: false } }, api);
  const r = await h({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'localdeck_service_action', arguments: { id: 'x', action: 'stop' } } });
  assert.equal(r.result.isError, true);
  assert.equal(calls.length, 0);
  const h2 = createHandler({ mcp: { allowActions: true } }, api);
  const bad = await h2({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'localdeck_service_action', arguments: { id: '../x', action: 'stop' } } });
  assert.equal(bad.result.isError, true);
  const ok = await h2({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'localdeck_service_action', arguments: { id: 'x', action: 'restart' } } });
  assert.ok(!ok.result.isError);
  assert.deepEqual(calls.at(-1), ['POST', '/api/services/x/restart', { force: false }]);
});

test('mcp: log tool returns plain text', async () => {
  const h = createHandler({ mcp: {} }, api);
  const r = await h({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'localdeck_service_log', arguments: { id: 'svc', lines: 5 } } });
  assert.equal(r.result.content[0].text, 'a');
});
