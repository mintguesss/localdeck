import test from 'node:test';
import assert from 'node:assert/strict';
import { Users } from '../src/users.js';
import { Sockets, parseAway } from '../src/platform/windows.js';

const services = [{ id: 'app', name: 'App', ports: [8000], project: '/p/app' }, { id: 'llm', name: 'Ollama', ports: [11434], gpu: { preempt: 'ollama-unload' } }, { id: 'me', self: true, ports: [8800] }, { id: 'job', name: 'No port' }];
const statuses = { app: { pids: [10] }, llm: { pids: [20] }, me: { pids: [process.pid] } };
const processes = [{ pid: 10, name: 'python.exe' }, { pid: 20, name: 'ollama.exe' }, { pid: 30, name: 'chrome.exe' }, { pid: 40, name: 'python.exe', cmd: 'python D:/x/summary.py' }, { pid: 50, name: 'tailscaled.exe' }, { pid: process.pid, name: 'node.exe', ppid: 1 }, { pid: 60, name: 'powershell.exe', ppid: process.pid }, { pid: 70, name: 'node.exe', cmd: '"C:/n/node.exe" bin/localdeck.js demo' }];

test('who uses a service: programs by name, services by theirs, LocalDeck itself never', () => {
  let t = Date.parse('2026-12-28T00:00:00Z'); let kept = null; const u = new Users({ now: () => t, save: (d) => { kept = structuredClone(d); } }); const ctx = { services, statuses, processes };
  u.heard([{ pid: 10, port: 11434 }, { pid: 40, port: 11434 }, { pid: 20, port: 11434 }, { pid: process.pid, port: 11434 }, { pid: 60, port: 11434 }, { pid: 70, port: 11434 }, { pid: 999, port: 11434 }, { pid: 30, port: 8000 }, { pid: 30, port: 443 }, { pid: 50, port: 8000 }, { port: 8000, away: true }], ctx);
  assert.deepEqual(Object.keys(kept.by.llm), ['svc:app', 'python:summary.py'], 'a new one is written down at once');
  t += 3600000; u.heard([{ pid: 40, port: 11434 }], ctx); const b = u.brief({ services });
  assert.deepEqual(b.llm.list.map((x) => [x.name, x.now]), [['summary.py (python)', true], ['App', false]]); assert.deepEqual(b.app.list.map((x) => x.kind || x.name), ['Google Chrome', 'away']); assert.ok(!b.me && !b.job, 'nothing to say without a port');
  assert.deepEqual(u.brief({ services: services.slice(1) }).llm.list.map((x) => x.name), ['summary.py (python)'], 'a service that is gone is not named');
  t += 31 * 86400000; assert.deepEqual(u.brief({ services }).llm.list, []); u.keep(true); assert.deepEqual(kept.by.llm, {});
});

test('who uses Ollama: also the assistant, and the projects that have it in their code', () => {
  const t = Date.parse('2026-12-28T00:00:00Z'); const u = new Users({ now: () => t }); const has = { providers: [{ id: 'ollama' }] }; const root = new URL('..', import.meta.url); const self = decodeURIComponent(root.pathname).replace(/^\/(\w:)/, '$1').replace(/\/$/, '');
  const b = u.brief({ services, projects: [{ name: 'app', path: '/p/app' }, { name: 'other', path: '/p/other' }, { name: 'cloud', path: '/p/cloud' }, { name: 'localdeck', path: self }], scan: { '/p/app': has, '/p/other': has, '/p/cloud': { providers: [{ id: 'openai' }] }, [self]: has }, calls: [{ source: 'ollama-proxy', provider: 'local', project: 'notes', at: '2026-12-27T23:00:00Z' }, { source: 'ollama-proxy', provider: 'local', project: 'notes', at: '2026-12-27T21:00:00Z' }, { source: 'localdeck-assistant', provider: 'local', at: '2026-12-27T20:00:00Z' }] });
  assert.deepEqual(b.llm.code, ['App', 'other']); assert.deepEqual(b.llm.list.map((x) => [x.kind, t - x.at]), [[undefined, 3600000], ['assistant', 4 * 3600000]]); assert.deepEqual(b.app.code, []);
});

test('who uses a service: another device is told by its address', async () => {
  const text = '  TCP  192.168.1.5:3187  192.168.1.9:50100  ESTABLISHED  7\n  TCP  192.168.1.5:3187  192.168.1.9:50101  ESTABLISHED  7\n  TCP  127.0.0.1:8000  127.0.0.1:50001  ESTABLISHED  9\n  TCP  192.168.1.5:50002  142.250.1.1:443  ESTABLISHED  9';
  assert.deepEqual(parseAway(text, new Set([3187, 8000])), [{ port: 3187, away: true }]);
  const s = new Sockets({ exec: async (_, a) => ({ ok: true, stdout: a.at(-1) === 'TCP' ? `  TCP  0.0.0.0:3187  0.0.0.0:0  LISTENING  7\n${text}` : '' }) }); assert.deepEqual((await s.read()).talks.filter((x) => x.away), [{ port: 3187, away: true }]);
});
