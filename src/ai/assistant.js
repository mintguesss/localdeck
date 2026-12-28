// Chat assistant over LocalDeck's own state.
// Providers: Anthropic (official SDK, optional dependency), OpenAI, Gemini, Grok or
// any other OpenAI-compatible /chat/completions endpoint, a local Ollama model
// (which takes a VRAM lease first), or an AI tool the owner is signed in to, such as
// Claude Code or Codex, which needs no API key.
// The model can read state and logs; it can only *propose* actions — the UI asks the
// person to confirm before anything is started or stopped. Files are changed the
// same way: it proposes, the person presses, and an AI coding tool does it in a
// copy of the project (src/agents/jobs.js). Its own work is this computer:
// cleaning, programs, startup and so on (chores.js).
import fs from 'node:fs';
import path from 'node:path';
import { ask } from '../agents/run.js';
import { agentOf } from '../agents/tools.js';
import { Trouble, estimateMB, localModels, pickModel, troubleOf } from './local.js';
import { loaded } from '../gpu/ollama.js';
import { CHORES, PARTS, chore, inShort, lookAt } from './chores.js';

const ACTIONS = ['start', 'stop', 'restart', 'autostart-on', 'autostart-off', 'unload-ollama'];

const SYSTEM = `You are the assistant inside LocalDeck, a dashboard for the services, side projects and GPU on one person's machine.
Answer from the tools, not from guesses: read state before you say what is running, how much VRAM is used, or why something is down.
You cannot start, stop or change anything yourself. When an action would help, call propose_action; the dashboard shows the person a button and they decide.
Looking after this computer is your main job: freeing space, closing programs, what starts with the computer, updates, backups, finding out why it is slow. Look with get_computer first, then call propose_chore once for every kind of thing worth doing. The person gets a button for each, and sees exactly what would happen before it does; so do not ask "shall I?" in the text, and do not list again what the buttons already say: names and sizes are on them. Beside buttons, two or three sentences are enough: how things stand, and what you left alone on purpose.
Propose only what is safe and worth it: caches and temporary files freely; close a program or turn off its startup only when it is not something the person needs, and say what they lose. Whatever keeps other things running stays as it is: what starts services (PM2, Docker, Ollama), VPNs, sync, backups and drivers. Suggest personal files only when they asked about them; the recycle bin, which cannot be brought back, only when they asked or space is really short.
The GPU is shared by priority (higher wins). Never suggest stopping a higher-priority service to make room for a lower one.
When the person wants something changed in the files of one of the projects, call propose_change: a coding tool then makes the change in a copy, and the person sees it before it counts. So never say that you cannot edit files. Ask first when it is unclear which project or what should change.
Never write the name of a tool in a reply, and never tell the person to call one.
Keep replies short and concrete: numbers with units (1 GB is 1024 MB), service names as shown. Reply in the language the person writes in.`;

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = [
  { name: 'get_overview', description: 'Current machine state: GPU totals and per-service VRAM, every service with up/down, ports, health and autostart, CPU, RAM, disks and open alerts.', input_schema: obj({}) },
  { name: 'get_service', description: 'Full detail for one service: config (ports, startup backend, GPU priority and peak) plus live status.', input_schema: obj({ id: { type: 'string', description: 'Service id, e.g. "nobook"' } }) },
  { name: 'tail_log', description: 'Last lines of a service log file.', input_schema: obj({ id: { type: 'string' }, lines: { type: 'integer', description: '1-300' } }) },
  { name: 'get_gpu', description: 'VRAM scheduler: free/needed memory, reserved time windows, active leases, preempted services, recent scheduler actions and a one-hour usage summary.', input_schema: obj({}) },
  { name: 'list_projects', description: 'Projects on disk with size by category (venv, node_modules, models, data, git...) and git status.', input_schema: obj({}) },
  { name: 'get_maintenance', description: 'Upkeep findings: cleanable folders, git reminders, port/exposure rule checks, SERVERS.md drift, free ports.', input_schema: obj({}) },
  { name: 'get_computer', description: 'Look at one side of the computer itself. space: drives, what can be cleaned, the recycle bin, the largest files and folders. programs: memory by program and which can be closed. startup: what starts with the computer. slow: measures for a few seconds and names the causes. updates: programs with a newer version. backups: copies that are set up. network: open ports.', input_schema: obj({ part: { type: 'string', enum: PARTS } }) },
  {
    name: 'propose_chore',
    description: 'Suggest something to do about the computer itself. The person sees a button, then exactly what would happen, and decides. Nothing runs before that. clean: caches and temporary files, by id. empty-bin: by drive letter. close: programs, by id. startup-off and startup-on: by id. update: programs, by id. trash: files or folders to move to the recycle bin, by full path from the largest list. backup: run a copy now, by id. sleep, restart, shutdown: no targets.',
    input_schema: obj({ do: { type: 'string', enum: CHORES }, targets: { type: 'array', items: { type: 'string' }, description: 'Ids or paths from get_computer; empty for sleep, restart and shutdown' }, minutes: { type: 'integer', description: 'For sleep, restart and shutdown: how many minutes from now. Otherwise 0' }, why: { type: 'string', description: 'One short sentence the person will read: what it is good for' } }),
  },
  {
    name: 'propose_action',
    description: 'Suggest an action for the person to confirm in the dashboard. Nothing runs until they click it.',
    input_schema: obj({ service: { type: 'string' }, action: { type: 'string', enum: ACTIONS }, why: { type: 'string', description: 'One sentence the person will read' } }),
  },
  {
    name: 'propose_change',
    description: 'Suggest a change to the files of one project. The person sees a button; once pressed, a coding tool makes the change in a copy of the project. Nothing runs before that.',
    input_schema: obj({ project: { type: 'string', description: 'Project name as listed by list_projects' }, what: { type: 'string', description: 'What to change, complete enough to be carried out without this conversation, in the language of the person' } }),
  },
];

const clip = (v, n = 12000) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? `${s.slice(0, n)}…(truncated)` : s; };
const MB = (b) => (b == null ? null : Math.round(b / 1048576));

// Which coding tool would change files: the one that is answering, or else the first one that is ready.
export function changerOf(hub, by = '') { const l = hub.toolbox?.list || []; const ok = (id) => Boolean(hub.toolbox?.find?.(id)) && l.find((x) => x.id === id)?.signedIn !== false; return by && ok(by) ? by : l.find((x) => x.found && ok(x.id))?.id || ''; }
const projectOf = (hub, name) => { const n = String(name || '').trim().toLowerCase(); const l = hub.projects || []; return l.find((p) => p.id === name) || l.find((p) => p.name.toLowerCase() === n) || null; };

export function makeToolRunner(hub, { by = '' } = {}) {
  const proposals = [];
  const svcView = (s) => {
    const st = hub.state.statuses?.[s.id] || {};
    return { id: s.id, name: s.name || s.id, up: st.up, ports: s.ports, healthOk: st.health?.ok, vramMB: st.vramMB, memMB: st.memMB, autostart: st.autostart, gpuPriority: s.gpu?.priority, optional: Boolean(s.optional), usedBy: hub.state.users?.[s.id] };
  };
  const run = async (name, input = {}) => {
    switch (name) {
      case 'get_overview': {
        const st = hub.state;
        return { at: st.at, gpu: st.gpu, unclaimedVramMB: st.unclaimedVramMB, services: hub.services.map(svcView), cpuPct: st.cpuPct, cpuC: st.cpuC, mem: st.mem, disks: st.disks, alerts: st.alerts, ollamaLoaded: st.ollama };
      }
      case 'get_service': {
        const s = hub.service(input.id);
        if (!s) return { error: `unknown service ${input.id}; known: ${hub.services.map((x) => x.id).join(', ')}` };
        const { auth, token, ...safe } = s; // never hand secrets to a model
        return { config: safe, status: hub.state.statuses?.[s.id] || null };
      }
      case 'tail_log': {
        const s = hub.service(input.id); if (!s) return { error: `unknown service ${input.id}` };
        const r = hub.tailLog(s.id, Math.max(1, Math.min(300, Number(input.lines) || 80)));
        return r.ok ? { file: r.path, text: clip(r.lines.join('\n'), 10000) } : { error: r.message };
      }
      case 'get_gpu': {
        const used = hub.history.map((x) => x.used);
        return {
          scheduler: hub.scheduler.last, leases: [...hub.scheduler.leases.values()], preempted: Object.fromEntries(hub.scheduler.preempted),
          windows: hub.config.gpu.windows, activeWindows: hub.state.activeWindows, enforce: hub.config.gpu.enforce, recentActions: hub.scheduler.log.slice(-15),
          lastHour: used.length ? { minMB: Math.min(...used), maxMB: Math.max(...used), points: used.length } : null,
        };
      }
      case 'list_projects':
        return hub.projects.map((p) => ({
          name: p.name, path: p.path, group: p.group || null,
          sizeMB: MB(p.size?.total), byKindMB: p.size ? Object.fromEntries(Object.entries(p.size.totals).map(([k, v]) => [k, MB(v)])) : null,
          git: p.git?.isRepo ? { branch: p.git.branch, changed: p.git.changed, untracked: p.git.untracked, ahead: p.git.ahead, behind: p.git.behind, lastCommitAt: p.git.lastCommitAt } : null,
        }));
      case 'get_maintenance':
        return hub.maintenance();
      case 'get_computer': return lookAt(hub, input.part);
      case 'propose_chore': {
        const r = await chore(hub, input); if (r.error) return r; const key = (p) => JSON.stringify([p.kind, p.params]); for (const p of r.proposals) if (!proposals.some((x) => x.chore && key(x) === key(p))) proposals.push(p);
        return { ok: true, note: 'Shown to the person as a button; not run yet.', ...(r.leftOut ? { notPossible: r.leftOut } : {}) };
      }
      case 'propose_action': {
        const s = hub.service(input.service);
        if (!s) return { error: `unknown service ${input.service}` };
        if (!ACTIONS.includes(input.action)) return { error: `action must be one of ${ACTIONS.join(', ')}` };
        if (s.self && ['stop', 'restart'].includes(input.action)) return { error: 'LocalDeck cannot stop itself from here' };
        proposals.push({ service: s.id, action: input.action, why: String(input.why || '').slice(0, 300) });
        return { ok: true, note: 'Shown to the person as a button; not run yet.' };
      }
      case 'propose_change': {
        const p = projectOf(hub, input.project); if (!p) return { error: `unknown project ${String(input.project || '').slice(0, 80)}; known: ${(hub.projects || []).map((x) => x.name).slice(0, 80).join(', ')}` };
        const what = String(input.what || '').trim().slice(0, 4000); if (what.length < 4) return { error: 'say what should change' };
        const ai = changerOf(hub, by); if (!ai) return { error: 'no AI coding tool is ready on this computer; the person can connect one on the AI page' };
        if (!proposals.some((x) => x.change && x.project === p.id && x.what === what)) proposals.push({ change: true, project: p.id, name: p.name, what, ai });
        return { ok: true, note: 'Shown to the person as a button; nothing is changed yet.' };
      }
      default: return { error: `unknown tool ${name}` };
    }
  };
  return { run, proposals };
}

// ---------------------------------------------------------------- providers

async function loadAnthropicSdk() {
  try { return (await import('@anthropic-ai/sdk')).default; } catch { return null; }
}

function anthropicProvider(cfg, Anthropic, track = () => {}) {
  const keyEnv = cfg.apiKeyEnv || 'ANTHROPIC_API_KEY';
  // The zero-arg client resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.
  const client = keyEnv !== 'ANTHROPIC_API_KEY' && process.env[keyEnv] ? new Anthropic({ apiKey: process.env[keyEnv] }) : new Anthropic();
  const model = cfg.model || 'claude-opus-5-5';
  const tools = TOOLS.map((t) => ({ ...t, strict: true }));
  return {
    name: 'anthropic', model,
    async chat(history, runner, maxSteps) {
      const messages = history.map((m) => ({ role: m.role, content: m.content }));
      const steps = [];
      for (let i = 0; i < maxSteps; i++) {
        let res;
        try {
          res = await client.beta.messages.create({
            model, max_tokens: 16000, system: SYSTEM, tools, messages,
            thinking: { type: 'adaptive' }, output_config: { effort: cfg.effort || 'medium' },
            ...(cfg.fallbacks === false ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
          });
        } catch (e) {
          if (e instanceof Anthropic.AuthenticationError) throw new Error('Anthropic: not signed in (run `ant auth login` or set ANTHROPIC_API_KEY)');
          if (e instanceof Anthropic.RateLimitError) throw new Error('Anthropic: rate limited, try again shortly');
          if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API ${e.status}: ${e.message}`);
          throw e;
        }
        track({ provider: 'anthropic', model: res.model || model });
        const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
        if (res.stop_reason === 'refusal') return { reply: text || 'The model declined this request.', steps };
        if (res.stop_reason === 'max_tokens') return { reply: `${text}\n…(cut off)`, steps };
        messages.push({ role: 'assistant', content: res.content }); // keep thinking and tool_use blocks unchanged
        if (res.stop_reason === 'pause_turn') continue;
        const calls = res.content.filter((b) => b.type === 'tool_use');
        if (res.stop_reason !== 'tool_use' || !calls.length) return { reply: text, steps };
        const results = [];
        for (const c of calls) {
          steps.push({ tool: c.name });
          let out; try { out = await runner.run(c.name, c.input); } catch (e) { out = { error: e.message }; }
          results.push({ type: 'tool_result', tool_use_id: c.id, content: clip(out), ...(out?.error ? { is_error: true } : {}) });
        }
        messages.push({ role: 'user', content: results }); // all results of one turn in one message
      }
      return { reply: 'Stopped after too many tool steps.', steps };
    },
    async complete(system, prompt) {
      const res = await client.beta.messages.create({
        model, max_tokens: 4000, system, messages: [{ role: 'user', content: prompt }],
        thinking: { type: 'adaptive' }, output_config: { effort: 'low' },
        ...(cfg.fallbacks === false ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      });
      track({ provider: 'anthropic', model: res.model || model });
      if (res.stop_reason === 'refusal') throw new Error('the model declined this request');
      return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    },
  };
}

const fnTools = () => TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
const parseArgs = (a) => { if (a && typeof a === 'object') return a; try { return JSON.parse(a || '{}'); } catch { return null; } };

async function postJson(url, body, headers = {}, timeoutMs = 120000) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function runFunctionCalls(msg, runner, steps, toMessage) {
  const out = [];
  for (const c of msg.tool_calls) {
    steps.push({ tool: c.function.name });
    const args = parseArgs(c.function.arguments);
    const res = args ? await runner.run(c.function.name, args).catch((e) => ({ error: e.message })) : { error: 'arguments were not valid JSON' };
    out.push(toMessage(c, clip(res)));
  }
  return out;
}

function openaiProvider(cfg, track = () => {}, name = 'openai') {
  const base = String(cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const key = process.env[cfg.apiKeyEnv || 'OPENAI_API_KEY'] || '';
  return {
    name, model: cfg.model,
    async chat(history, runner, maxSteps) {
      const messages = [{ role: 'system', content: SYSTEM }, ...history];
      const steps = [];
      for (let i = 0; i < maxSteps; i++) {
        const res = await postJson(`${base}/chat/completions`, { model: cfg.model, messages, tools: fnTools() }, key ? { authorization: `Bearer ${key}` } : {});
        trackOpenai(track, res, cfg.model);
        const msg = res.choices?.[0]?.message; if (!msg) throw new Error('empty response');
        messages.push(msg);
        if (!msg.tool_calls?.length) return { reply: msg.content || '', steps };
        messages.push(...await runFunctionCalls(msg, runner, steps, (c, content) => ({ role: 'tool', tool_call_id: c.id, content })));
      }
      return { reply: 'Stopped after too many tool steps.', steps };
    },
    async complete(system, prompt) {
      const res = await postJson(`${base}/chat/completions`, { model: cfg.model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }, key ? { authorization: `Bearer ${key}` } : {});
      trackOpenai(track, res, cfg.model);
      return res.choices?.[0]?.message?.content || '';
    },
  };
}

// The same request format, with each vendor's own address and key.
export const COMPATIBLE = {
  openai: { baseUrl: 'https://api.openai.com/v1', apiKeyEnv: 'OPENAI_API_KEY', model: '' },
  google: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKeyEnv: 'GEMINI_API_KEY', model: 'gemini-4-carbon' },
  xai: { baseUrl: 'https://api.x.ai/v1', apiKeyEnv: 'XAI_API_KEY', model: 'grok-4.7' },
};

// For one that cannot look things up itself: the state and the conversation in one
// text. An action it wants comes back as a line of its own.
const asText = ({ computer: pc, ...now }, history) => ({
  system: SYSTEM.replace(/^You cannot start.*$/m, `You cannot start, stop or change anything yourself. When an action would help, end your answer with a line of its own: ACTION {"service":"<id>","action":"${ACTIONS.join('|')}","why":"<short reason>"}. The dashboard turns it into a button and the person decides.`)
    .replace('Look with get_computer first, then call propose_chore once for every kind of thing worth doing.', `What is known about it is in <computer>. For every kind of thing worth doing, end your answer with a line of its own: CHORE {"do":"${CHORES.join('|')}","targets":["<id or path from <computer>>"],"minutes":<only for sleep, restart and shutdown, otherwise 0>,"why":"<one short sentence>"}.`)
    .replace('call propose_change: a coding tool', 'end your answer with a line of its own: CHANGE {"project":"<name>","what":"<what to change, complete enough to be carried out without this conversation>"}. A coding tool'),
  prompt: `<state>\n${clip(now).slice(0, 10000)}\n</state>\n\n${pc ? `<computer>\n${clip(pc, 5000)}\n</computer>\n\n` : ''}<conversation>\n${history.map((m) => `${m.role === 'user' ? 'Person' : 'You'}: ${m.content}`).join('\n\n').slice(-9000)}\n</conversation>\n\nWrite your next answer, without a "You:" in front.`,
});
const stateFor = async (runner, hub) => ({ projects: (hub.projects || []).map((p) => p.name).slice(0, 120), ...await runner.run('get_overview', {}), computer: await inShort(hub).catch(() => null) });
async function outOfText(text, runner) { const reply = []; for (const l of String(text).replace(/<think>[\s\S]*?<\/think>/g, '').split('\n')) { const m = l.match(/^\s*`?(ACTION|CHANGE|CHORE)\s+(\{.*\})`?\s*$/); if (!m) { reply.push(l); continue; } try { await runner.run({ CHANGE: 'propose_change', CHORE: 'propose_chore', ACTION: 'propose_action' }[m[1]], JSON.parse(m[2])); } catch { /* not a proposal */ } } return reply.join('\n').trim(); }

// An AI tool on this computer answers, through the owner's own sign-in. It can
// read, not act: an action it wants comes back as a line of text, is checked
// like any other proposal, and becomes a button. With a project open, it may
// read the files in there to answer.
function toolProvider(id, hub, model, track, askImpl = ask) {
  const agent = agentOf(id);
  const go = async (prompt, home = '') => {
    const found = hub.toolbox?.find(id); if (!found) throw new Trouble('tool_gone', agent.name); const cwd = home || path.join(hub.workDir, 'blank'); if (!home) await fs.promises.mkdir(cwd, { recursive: true }); const steps = []; let pid = 0;
    const r = await askImpl({ id, found, mode: home ? 'look' : 'text', once: true, cwd, prompt, model, minutes: home ? 6 : 4, turns: home ? 24 : 12, onPid: (n) => { pid = n; hub.askPids?.add(n); }, mcp: hub.mcpCommand?.(), hide: hub.keys?.lent?.() || [], tmp: hub.workDir, onEvent: (e) => { if (e.type === 'step') steps.push({ tool: e.tool }); } }).promise.finally(() => hub.askPids?.delete(pid));
    track({ provider: { claude: 'anthropic', codex: 'openai', grok: 'xai' }[id] || 'google', model: model || agent.name, ok: r.state === 'done', ms: r.ms }); if (r.state !== 'done') throw new Trouble(r.state === 'timeout' ? 'slow' : troubleOf(r.error), `${agent.name}: ${r.error || r.state}`); return { text: r.answer, steps };
  };
  return {
    name: agent.name, model: model || '', by: id,
    async ready() { if (!hub.toolbox?.find(id)) return 'tool_gone'; return hub.toolbox.list?.find((x) => x.id === id)?.signedIn === false ? 'login' : ''; },
    async chat(history, runner, maxSteps, { project = null } = {}) {
      const home = project && agent.hardRead ? project.path : ''; const q = asText(await stateFor(runner, hub), history); const { text, steps } = await go(`${q.system}${home ? `\nThe current folder is the project "${project.name}", which the person has open. When the question is about it, look in its files before you answer. Reading is all you can do here.` : ''}\n\n${q.prompt}`, home);
      return { reply: await outOfText(text, runner), steps };
    },
    async complete(system, prompt) { return (await go(`${system}\n\n${prompt}`)).text; },
  };
}

function trackOpenai(track, res, model) {
  track({ model: res.model || model });
}

// What a local model takes, and which one answers: without one that was asked for,
// the best of those there is room for right now.
const ollamaBase = (cfg) => String(cfg.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
function roomFor(cfg, hub, m) {
  const mb = m.loaded ? 0 : cfg.vramMB && m.name === cfg.model ? cfg.vramMB : estimateMB(m.bytes); // a loaded one has its room already
  return [{ client: 'localdeck-assistant', mb, owner: hub.services.find((s) => s.gpu?.preempt === 'ollama-unload')?.id }, { gpu: hub.state.gpu, services: hub.services, statuses: hub.state.statuses || {} }];
}
async function localModel(cfg, hub) {
  const now = hub.state.gpu?.totalMB && hub.scheduler?.look ? (m) => ['grant', 'grant-after-preempt'].includes(hub.scheduler.look(...roomFor(cfg, hub, m)).d?.decision) : null;
  const base = ollamaBase(cfg); const [list, here] = await Promise.all([localModels(base), loaded(base)]); for (const m of list) m.loaded = here.models.some((x) => x.name === m.name);
  return pickModel(list, { want: cfg.model, totalMB: hub.state.gpu?.totalMB, now });
}

function ollamaProvider(cfg, hub, track = () => {}) {
  const base = ollamaBase(cfg); let last = null;
  // looked up every time: models come and go
  const find = async () => { last = await localModel(cfg, hub); if (!last) throw new Trouble('no_model'); return last; };
  // It needs VRAM: ask the scheduler like any other client would.
  const withRoom = async (m, work) => {
    const [want, ctx] = roomFor(cfg, hub, m); const lease = await hub.scheduler.requestLease(want, ctx);
    if (lease.decision !== 'grant') throw lease.shortMB > 0 ? new Trouble('gpu_short', lease.reason, { more: { model: m.name, needMB: want.mb, freeMB: Math.max(0, want.mb - lease.shortMB) } }) : new Trouble('gpu', lease.reason || '');
    try { return await work(); } finally { hub.scheduler.releaseLease(lease.lease.id); }
  };
  const say = async (m, messages, tools) => {
    const res = await postJson(`${base}/api/chat`, { model: m.name, messages, ...(tools ? { tools } : {}), stream: false, keep_alive: '2m', ...(!m.can || m.can.includes('thinking') ? { think: false } : {}), options: { num_ctx: cfg.numCtx || 8192 } }, {}, 180000);
    track({ provider: 'local', model: m.name }); if (!res.message) throw new Error('empty response from Ollama'); return res.message;
  };
  return {
    name: 'ollama', get model() { return last?.name || cfg.model || ''; },
    async ready() { try { await find(); return ''; } catch (e) { return troubleOf(e); } },
    async chat(history, runner, maxSteps) {
      const m = await find();
      return withRoom(m, async () => {
        const steps = [];
        if (m.can?.includes('tools') ?? true) try {
          const messages = [{ role: 'system', content: SYSTEM }, ...history];
          for (let i = 0; i < maxSteps; i++) {
            const msg = await say(m, messages, fnTools()); messages.push(msg); if (!msg.tool_calls?.length) return { reply: msg.content || '', steps };
            messages.push(...await runFunctionCalls(msg, runner, steps, (c, content) => ({ role: 'tool', tool_name: c.function.name, content })));
          }
          return { reply: 'Stopped after too many tool steps.', steps };
        } catch (e) { if (!/does not support tools/i.test(e.message)) throw e; }
        // it cannot look things up: it gets the state along with the question
        const q = asText(await stateFor(runner, hub), history); const msg = await say(m, [{ role: 'system', content: q.system }, { role: 'user', content: q.prompt }]); return { reply: await outOfText(msg.content || '', runner), steps };
      });
    },
    async complete(system, prompt) { const m = await find(); return withRoom(m, async () => (await say(m, [{ role: 'system', content: system }, { role: 'user', content: prompt }])).content || ''); },
  };
}

// The local model that would answer here, or '' when there is none.
export async function localAnswerer(config, hub) { try { return (await localModel(config.ai?.ollama || {}, hub))?.name || ''; } catch { return ''; } }

// ---------------------------------------------------------------- factory

export async function createAssistant({ config, hub, sdk = null, askImpl }) {
  const ai = config.ai || {};
  const want = ai.provider || 'auto';
  if (want === 'off' || want === 'none') return null;
  const track = (e) => { try { hub.calls?.add({ source: 'localdeck-assistant', project: 'localdeck', ...e }); } catch { /* the log is best effort */ } };
  const tryAnthropic = async () => { const A = sdk || await loadAnthropicSdk(); return A ? anthropicProvider(ai.anthropic || {}, A, track) : null; };
  let provider = null;
  if (want === 'anthropic') provider = await tryAnthropic();
  else if (want === 'openai' && ai.openai?.model) provider = openaiProvider(ai.openai, track);
  else if (want === 'google' || want === 'xai') { const c = { ...COMPATIBLE[want], ...(ai[want]?.model ? { model: ai[want].model } : {}) }; if (process.env[c.apiKeyEnv]) provider = openaiProvider(c, (e) => track({ provider: want, ...e }), want); }
  else if (want.startsWith('tool:') && agentOf(want.slice(5))) provider = toolProvider(want.slice(5), hub, want === 'tool:claude' ? ai.toolModel || '' : '', track, askImpl);
  else if (want === 'ollama') provider = ollamaProvider(ai.ollama || {}, hub, track);
  else if (want === 'auto') {
    if (process.env[ai.anthropic?.apiKeyEnv || 'ANTHROPIC_API_KEY'] || process.env.ANTHROPIC_AUTH_TOKEN) provider = await tryAnthropic();
    if (!provider && ai.openai?.model && process.env[ai.openai.apiKeyEnv || 'OPENAI_API_KEY']) provider = openaiProvider(ai.openai, track);
    if (!provider && ai.ollama) provider = ollamaProvider(ai.ollama, hub, track);
  }
  if (!provider) return null;
  const maxSteps = Math.max(1, Math.min(12, ai.maxSteps || 6));
  return {
    info: () => ({ available: true, provider: provider.name, model: provider.model }),
    // the same, after looking whether it can answer right now
    async ready() { const why = await provider.ready?.(); return why ? { available: false, why, provider: provider.name } : this.info(); },
    // one-shot text tasks (explain a log, write the daily digest, read a schedule sentence)
    async complete(system, prompt) {
      const text = await provider.complete(system, prompt.slice(0, 60000));
      hub.audit?.({ actor: 'assistant', action: 'complete', provider: provider.name });
      return text;
    },
    // where: what the person has open, as the page calls it; one line of plain words
    // project: the id of the one that is open, if any
    async chat(messages, { where = '', project = '' } = {}) {
      const history = messages
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
      while (history.length && history[0].role !== 'user') history.shift();
      if (!history.length || history.at(-1).role !== 'user') return { reply: '', steps: [], proposals: [] };
      const at = String(where || '').replace(/[\p{C}<>]+/gu, ' ').trim().slice(0, 120); if (at) history[history.length - 1] = { role: 'user', content: `${history.at(-1).content}\n\n(In the dashboard I have this open: ${at})` };
      const runner = makeToolRunner(hub, { by: provider.by });
      try {
        const r = await provider.chat(history, runner, maxSteps, { project: (project && (hub.projects || []).find((p) => p.id === project)) || null });
        hub.audit?.({ actor: 'assistant', action: 'chat', provider: provider.name, tools: r.steps.map((s) => s.tool), proposals: runner.proposals.length });
        return { ...r, proposals: runner.proposals };
      } catch (e) {
        hub.audit?.({ actor: 'assistant', action: 'chat', provider: provider.name, ok: false, message: String(e.message).slice(0, 200) });
        return { reply: '', error: e.message, code: troubleOf(e), ...(e.more ? { more: e.more } : {}), steps: [], proposals: runner.proposals };
      }
    },
  };
}
