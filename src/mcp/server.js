// MCP server over stdio. It does not collect anything itself: it talks to the
// running LocalDeck HTTP API with the configured token, so agents see exactly
// what the dashboard sees. Service actions are off unless mcp.allowActions is true.
import fs from 'node:fs';
import readline from 'node:readline';
import { listen } from './inbox.js';

const VERSION = (() => { try { return JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version; } catch { return '0'; } })();
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const ACTIONS = ['start', 'stop', 'restart', 'autostart-on', 'autostart-off', 'unload-ollama'];
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export function toolList({ allowActions }) {
  const tools = [
    { name: 'localdeck_status', description: 'Machine overview: GPU memory and per-service VRAM, each service up/down with ports, health and autostart, CPU, RAM, disks, open alerts.', inputSchema: obj() },
    { name: 'localdeck_gpu', description: 'VRAM scheduler state: free and needed memory, reserved class/time windows, active leases, preempted services, recent scheduler actions.', inputSchema: obj() },
    { name: 'localdeck_service_log', description: 'Tail a service log.', inputSchema: obj({ id: { type: 'string' }, lines: { type: 'integer', minimum: 1, maximum: 500 } }, ['id']) },
    { name: 'localdeck_projects', description: 'Local projects with disk size by category and git status.', inputSchema: obj() },
    { name: 'localdeck_maintenance', description: 'Upkeep findings: cleanable folders, git reminders, port and exposure rule checks, registry drift, free ports.', inputSchema: obj() },
    { name: 'localdeck_todos', description: "The owner's to-do list, per project. Pass a project name for one project only.", inputSchema: obj({ project: { type: 'string', description: 'Project name or id' } }) },
    { name: 'localdeck_add_todo', description: "Add one item to a project's to-do list in LocalDeck, for something worth doing later. Short and concrete, in the owner's language.", inputSchema: obj({ project: { type: 'string', description: 'Project name or id' }, text: { type: 'string' } }, ['project', 'text']) },
    {
      name: 'localdeck_request_vram',
      description: 'Ask the VRAM scheduler before loading a model on the GPU. Returns a lease (release it when done) or "wait" with the shortfall. May unload lower-priority models to make room.',
      inputSchema: obj({ client: { type: 'string', description: 'Who is asking, e.g. "my-script"' }, mb: { type: 'integer', minimum: 1 }, priority: { type: 'integer', description: 'Optional; higher wins. Default 30.' }, ttlSec: { type: 'integer' } }, ['client', 'mb']),
    },
    { name: 'localdeck_computer', description: 'Health of this computer: problems found, disk space, memory and the programs using most of it, pending updates. Read-only.', inputSchema: obj() },
    { name: 'localdeck_release_vram', description: 'Release a VRAM lease.', inputSchema: obj({ leaseId: { type: 'string' } }, ['leaseId']) },
  ];
  if (allowActions) {
    tools.push({
      name: 'localdeck_service_action',
      description: 'Start, stop or restart a service, toggle its autostart, or unload Ollama models. Higher-priority GPU reservations are respected unless force is true.',
      inputSchema: obj({ id: { type: 'string' }, action: { type: 'string', enum: ACTIONS }, force: { type: 'boolean' } }, ['id', 'action']),
    });
  }
  return tools;
}

export function makeClient(config, fetchImpl = fetch) {
  const host = ['0.0.0.0', '::'].includes(config.server.host) ? '127.0.0.1' : config.server.host;
  const base = process.env.LOCALDECK_URL || `http://${host.includes(':') ? `[${host}]` : host}:${config.server.port}`;
  return async (method, path, body, stop) => {
    const r = await fetchImpl(base + path, {
      method,
      headers: { authorization: `Bearer ${config.auth.token}`, 'x-localdeck': '1', 'x-localdeck-client': 'mcp', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    });
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  };
}

export async function callTool(api, name, a = {}, { allowActions }) {
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
  switch (name) {
    case 'localdeck_status': {
      const { data } = await api('GET', '/api/state');
      return pick(data, ['at', 'gpu', 'statuses', 'unclaimedVramMB', 'otherGpuProcesses', 'cpuPct', 'mem', 'disks', 'alerts', 'ollama', 'activeWindows']);
    }
    case 'localdeck_gpu': {
      const { data } = await api('GET', '/api/gpu');
      return { ...pick(data, ['scheduler', 'leases', 'preempted', 'windows', 'suggested', 'enforce']), recentActions: (data.log || []).slice(0, 20) };
    }
    case 'localdeck_service_log': {
      if (!/^[a-z0-9-]+$/.test(a.id || '')) throw new Error('bad service id');
      const { data } = await api('GET', `/api/services/${a.id}/log?lines=${Math.min(500, Math.max(1, a.lines || 100))}`);
      return data.ok ? data.lines.join('\n') : data;
    }
    case 'localdeck_projects': return (await api('GET', '/api/projects')).data;
    case 'localdeck_maintenance': return (await api('GET', '/api/maintenance')).data;
    case 'localdeck_todos': case 'localdeck_add_todo': {
      const all = (await api('GET', '/api/projects')).data; const want = String(a.project || '').trim().toLowerCase(); const pr = want ? all.find((p) => p.id === a.project || p.name.toLowerCase() === want) : null; if (want && !pr) throw new Error(`no project called ${a.project}; there are: ${all.map((p) => p.name).join(', ')}`);
      if (name === 'localdeck_add_todo') { if (!pr) throw new Error('which project?'); const { data } = await api('POST', '/api/projects/todo', { id: pr.id, op: 'add', text: String(a.text || '').slice(0, 300) }); if (!data.ok) throw new Error(data.message || data.error || 'failed'); return { ok: true, project: pr.name, open: data.todos.filter((x) => !x.doneAt).length }; }
      const { data } = await api('GET', '/api/projects/todos'); return all.filter((p) => (!pr || p.id === pr.id) && data.todos?.[p.id]).map((p) => ({ project: p.name, open: data.todos[p.id].filter((x) => !x.doneAt).map((x) => x.text), done: data.todos[p.id].filter((x) => x.doneAt).map((x) => x.text) }));
    }
    case 'localdeck_request_vram': return (await api('POST', '/api/gpu/lease', pick(a, ['client', 'mb', 'priority', 'ttlSec', 'gpu']))).data;
    case 'localdeck_computer': { const { data } = await api('GET', '/api/computer'); return pick(data, ['enabled', 'mem', 'cpuPct', 'disks', 'health', 'slow', 'updates', 'atRisk', 'uptimeDays', 'apps']); }
    case 'localdeck_release_vram':
      if (!/^[\w-]+$/.test(a.leaseId || '')) throw new Error('bad lease id');
      return (await api('DELETE', `/api/gpu/lease/${a.leaseId}`)).data;
    case 'localdeck_service_action': {
      if (!allowActions) throw new Error('service actions are disabled (set mcp.allowActions in the LocalDeck config)');
      if (!/^[a-z0-9-]+$/.test(a.id || '') || !ACTIONS.includes(a.action)) throw new Error('bad id or action');
      const { status, data } = await api('POST', `/api/services/${a.id}/${a.action}`, { force: Boolean(a.force) });
      return { status, ...data };
    }
    default: throw new Error(`unknown tool ${name}`);
  }
}

export function createHandler(config, api) {
  const opts = { allowActions: Boolean(config.mcp?.allowActions) };
  return async (msg) => {
    const { id, method, params = {} } = msg;
    const ok = (result) => ({ jsonrpc: '2.0', id, result });
    const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    if (id === undefined) return null; // notifications (initialized, cancelled) need no reply
    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'localdeck', version: VERSION },
          instructions: 'LocalDeck reports the services, projects and GPU of this machine. Call localdeck_request_vram before loading a model on the GPU, and localdeck_release_vram afterwards. localdeck_todos and localdeck_add_todo are the owner\'s to-do lists.',
        });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: toolList(opts) });
      case 'tools/call': {
        try {
          const out = await callTool(api, params.name, params.arguments || {}, opts);
          return ok({ content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 1) }] });
        } catch (e) {
          const msgText = e.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(e.message) ? 'LocalDeck is not running (start it with `localdeck serve`)' : e.message;
          return ok({ content: [{ type: 'text', text: msgText }], isError: true });
        }
      }
      default: return err(-32601, `method not found: ${method}`);
    }
  };
}

export async function runMcp(config) {
  const api = makeClient(config); const handle = createHandler(config, api); const over = new AbortController(); listen(api, { signal: over.signal }).catch(() => {});
  const rl = readline.createInterface({ input: process.stdin });
  const write = (o) => { if (o) process.stdout.write(`${JSON.stringify(o)}\n`); };
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); continue; }
    const batch = Array.isArray(msg) ? msg : [msg];
    for (const m of batch) handle(m).then(write, (e) => write({ jsonrpc: '2.0', id: m.id ?? null, error: { code: -32603, message: e.message } }));
  }
  over.abort();
}
