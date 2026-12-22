// API routes for AI tools: what is installed, open sessions, jobs, schedules and
// the connection between a tool and LocalDeck. Called by http.js after sign-in.
import { saveConfig } from '../config.js';
import { command, link, linked, plan, unlink } from '../agents/connect.js';
import { LIMITS, cleanSchedule, limitsOf } from '../agents/jobs.js';
import { KINDS, describeTask, lookPrompt } from '../agents/tasks.js';
import { agentOf } from '../agents/tools.js';
import { run } from '../util/exec.js';

const lang = (v) => (/^zh/i.test(v || '') ? 'zh-TW' : 'en');
export async function agentRoutes({ req, res, p, url, hub, config, send, body, actor }) {
  if (!p.startsWith('/api/agents')) return false; const jobs = hub.aiJobs; const post = req.method === 'POST'; let m;
  const answer = (r, bad = 400) => (send(res, r.ok ? 200 : bad, r), true); const cmd = () => command({ config: config.demo ? '' : config.__file || '' });
  const overview = async (force) => {
    const list = hub.demoTools2 ? hub.demoTools2() : (await hub.toolbox.look({ force })).map((x) => ({ ...x, linked: linked(x.id) }));
    return { enabled: config.agents?.enabled !== false, tools: list, sessions: hub.aiSessionList(), jobs: jobs.list(), schedules: (config.agents?.schedules || []).map((s) => ({ ...s, last: hub.ranSchedules[s.id] || null })), limits: limitsOf(config.agents), ranges: LIMITS, usedToday: jobs.usedToday() };
  };
  if (p === '/api/agents' && req.method === 'GET') jobs.speak?.(lang(url.searchParams.get('lang'))); // demo only
  if (p === '/api/agents' && req.method === 'GET') return send(res, 200, await overview(url.searchParams.get('fresh') === '1')), true;

  if ((m = p.match(/^\/api\/agents\/hook\/([a-z]+)$/)) && post) { if (!agentOf(m[1])) return send(res, 404, { error: 'unknown tool' }), true; if (hub.aiSessions.hook(m[1], await body(req))) hub.emit('ai', null); return send(res, 200, {}), true; }

  // -------- jobs --------
  if (p === '/api/agents/task' && post) { const b = await body(req); const t = describeTask(hub, b); if (!t.ok) return answer(t); return send(res, 200, { ok: true, title: t.title, code: t.code, project: t.project?.name || '', change: t.plan, prompt: lookPrompt({ ...t, lang: lang(b.lang) }) }), true; }
  if (p === '/api/agents/jobs' && post) {
    const b = await body(req); if (config.agents?.enabled === false) return answer({ ok: false, message: 'turned off in the config' }); if (!KINDS.includes(b.kind)) return answer({ ok: false, message: 'unknown kind of job' }); const t = describeTask(hub, b); if (!t.ok) return answer(t);
    return answer(await jobs.start(t, { ai: String(b.ai || ''), model: String(b.model || ''), lang: lang(b.lang) }));
  }
  if ((m = p.match(/^\/api\/agents\/jobs\/([a-f0-9]{12})(?:\/([a-z]+))?$/))) {
    const [, id, op] = m; if (!jobs.map.has(id)) return send(res, 404, { error: 'unknown job' }), true;
    if (!op && req.method === 'GET') { if (url.searchParams.get('peek') !== '1') jobs.seen(id); return send(res, 200, jobs.view(id)), true; }
    if (op === 'patch' && req.method === 'GET') return send(res, 200, { patch: (jobs.patch(id) || '').slice(0, 600000) }), true;
    if (!post) return send(res, 405, { error: 'use POST' }), true; const b = await body(req);
    const DO = { approve: () => jobs.approve(id, { ai: b.ai ? String(b.ai) : '', model: String(b.model || ''), notes: b.notes, tests: b.tests === true }), stop: () => jobs.stop(id), take: () => jobs.take(id), undo: () => jobs.undo(id), drop: () => jobs.drop(id), remove: () => jobs.remove(id) };
    if (!DO[op]) return send(res, 404, { error: 'unknown action' }), true; const r = await DO[op](); if (r.ok && ['take', 'undo'].includes(op)) hub.refreshProjects?.().catch(() => {}); return answer(r, r.code === 'conflict' ? 409 : 400);
  }

  // -------- at a set time --------
  if (p === '/api/agents/schedules' && post) {
    const b = await body(req); const list = [...(config.agents?.schedules || [])]; const i = list.findIndex((s) => s.id === b.id);
    if (b.op === 'run') { if (i < 0) return answer({ ok: false, message: 'unknown' }); return answer(await hub.runSchedule(list[i], new Date(), { byHand: true })); }
    if (b.op === 'remove') { if (i < 0) return answer({ ok: false, message: 'unknown' }); list.splice(i, 1); } else { const c = cleanSchedule(b, { projects: hub.projects }); if (!c.ok) return answer(c); if (i < 0) { if (list.length >= 20) return answer({ ok: false, message: 'that is enough of them' }); list.push(c.schedule); } else list[i] = c.schedule; }
    saveConfig(config, { agents: { schedules: list } }); hub.audit({ actor, action: 'settings', keys: ['agents'] }); return send(res, 200, { ok: true, ...(await overview(false)) }), true;
  }
  if (p === '/api/agents/limits' && post) { const b = await body(req); const next = limitsOf({ ...config.agents, ...b }); saveConfig(config, { agents: next }); hub.audit({ actor, action: 'settings', keys: ['agents'] }); return send(res, 200, { ok: true, limits: limitsOf(config.agents) }), true; }

  // -------- connecting a tool --------
  if ((m = p.match(/^\/api\/agents\/link\/([a-z]+)$/))) {
    const id = m[1]; if (!agentOf(id)) return send(res, 404, { error: 'unknown tool' }), true; if (req.method === 'GET') return send(res, 200, { parts: config.demo ? hub.demoLink(id) : plan(id, { cmd: cmd() }) }), true;
    const b = await body(req); if (config.demo) return answer({ ok: true, message: 'demo' }); const o = { cmd: cmd(), exec: run, found: hub.toolbox.find(id) }; const r = await (b.op === 'unlink' ? unlink : link)(id, o); hub.audit({ actor, action: b.op === 'unlink' ? 'ai-unlink' : 'ai-link', what: agentOf(id).name, ok: r.ok, message: r.message }); return answer({ ...r, linked: linked(id) });
  }
  return send(res, 404, { error: 'not found' }), true;
}
