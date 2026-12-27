// All linked computers at once (/api/all…), what this one tells the others
// (/api/brief, /api/find), and LocalDeck updating itself. After sign-in.
import { brief, index, repoKey } from '../fleet.js';
import { saveConfig } from '../config.js';
import { linked } from '../agents/connect.js';
import { supervised } from '../update.js';
import { pack, projectBy } from '../carry.js';

export async function allRoutes({ req, res, p, url, hub, config, send, body, rawBody, actor, restart }) {
  const post = req.method === 'POST';
  if (p === '/api/brief' || p === '/api/all') { const at = Date.parse(hub.lastRun?.projects || 0) || 0; if (!config.demo && Date.now() - Math.max(at, hub.askedProjects || 0) > 60000) { hub.askedProjects = Date.now(); hub.runJob?.('projects'); } } // someone is looking: have git's side fresh by the next look
  if (p === '/api/brief') return send(res, 200, brief(hub)), true;
  if (p === '/api/find') return send(res, 200, index(hub)), true;
  if (p === '/api/all' && hub.demoOutages) return send(res, 200, { rows: await hub.fleet.all(), ...hub.demoOutages() }), true;
  if (p === '/api/all') return send(res, 200, { rows: await hub.fleet.all(url.searchParams.get('fresh') === '1' ? { maxAge: 0 } : undefined), ...hub.peerLog.list() }), true;
  if (p === '/api/all/find') return send(res, 200, { here: hub.links.name(), list: await hub.fleet.find() }), true;
  if (p === '/api/all/watch' && post) {
    const b = await body(req); const peers = (config.peers || []).map((x) => (x.name === b.name ? { ...x, watch: b.on === true } : x)); if (!peers.some((x) => x.name === b.name)) return send(res, 404, { error: 'unknown computer' }), true;
    saveConfig(config, { peers }); hub.audit({ actor, action: 'settings', keys: ['peers'] }); return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/update' && req.method === 'GET' && config.demo) return send(res, 200, { can: url.searchParams.get('fresh') === '1', behind: 2, commits: ['Demo: a faster overview', 'Demo: fixes'], version: hub.fleet.version, auto: true, self: hub.autoUp.info() }), true;
  if (p === '/api/update' && req.method === 'GET') return send(res, 200, { ...(await hub.updater.check({ force: url.searchParams.get('fresh') === '1' })), version: hub.fleet.version, auto: supervised({ processes: hub.snap?.processes }), self: hub.autoUp.info() }), true;
  if (p === '/api/update/self' && post) {
    const b = await body(req); if (typeof b.on !== 'boolean') return send(res, 400, { error: 'on: true or false' }), true; saveConfig(config, { update: { auto: b.on } }); hub.audit({ actor, action: 'settings', keys: ['update'] });
    if (b.on && !config.demo) setTimeout(() => hub.autoUp.step({ now: true }), 300).unref?.(); return send(res, 200, hub.autoUp.info()), true;
  }
  if (p === '/api/update' && post) {
    if (config.demo) return send(res, 409, { error: 'not in demo mode', code: 'demo' }), true; const b = await body(req);
    const work = [...hub.aiJobs.list().filter((j) => ['looking', 'changing'].includes(j.state)), ...hub.outbox.list().filter((x) => ['sending', 'running'].includes(x.state))].length; if (work && b.force !== true) return send(res, 409, { error: 'an AI is at work', code: 'working', n: work }), true;
    const r = await hub.updater.apply(); hub.audit({ actor, action: 'update', ok: r.ok, message: r.code || `${r.n} commits` }); if (!r.ok) return send(res, 409, { error: r.message || r.code, ...r }), true; if (!r.n) return send(res, 200, r), true;
    const again = supervised({ processes: hub.snap?.processes }); send(res, 200, { ...r, restarts: again }); if (again) restart?.(); return true;
  }

  // -------- unfinished work, taken along --------
  if (p === '/api/carry/pack' && !post) { const pr = projectBy(hub.projects, url.searchParams.get('key')); if (!pr) return send(res, 404, { error: 'no such project here', code: 'no-project' }), true; const r = await pack(pr.path); return send(res, r.ok ? 200 : 409, r.ok ? r : { error: r.message, code: r.code }), true; }
  if (p === '/api/carry' && post) {
    const b = await body(req, 24 * 1048576); const r = await carryHere(hub, b); if (r.ok && ['take', 'undo'].includes(b.op)) { hub.audit({ actor, action: `carry-${b.op}`, service: r.name || '', ok: true }); hub.refreshProjects?.().catch(() => {}); } return send(res, r.ok ? 200 : 409, r), true;
  }
  if (p === '/api/all/carry' && post) {
    if (config.demo) return send(res, 409, { error: 'not in demo mode', code: 'demo' }), true; const b = await body(req); const from = reach(hub, b.from); const to = reach(hub, b.to); if (from === undefined || to === undefined || from === to) return send(res, 404, { error: 'unknown computer', code: 'gone' }), true;
    const key = String(b.key || ''); const pr = from ? null : projectBy(hub.projects, key); const got = from ? await hub.via.call(from, `/api/carry/pack?key=${encodeURIComponent(key)}`, { ms: 60000 }) : { data: pr ? await pack(pr.path) : { ok: false, code: 'no-project' } }; const k = got.data?.ok ? got.data : null; if (!k) return send(res, 409, { error: got.error || 'could not read it', code: got.data?.code || got.code || 'failed', side: 'from' }), true;
    if (!k.files.length) return send(res, 409, { error: 'nothing to take along', code: 'nothing', skipped: k.skipped }), true; const ask = { op: 'check', key, pack: { base: k.base, files: k.files }, from: from ? from.name : hub.links.name() };
    const r = to ? await hub.via.call(to, '/api/carry', { method: 'POST', body: ask, ms: 90000 }) : { data: await carryHere(hub, ask) }; const c = r.data || { ok: false, code: r.code || 'failed', message: r.error, files: r.files };
    return send(res, c.ok ? 200 : 409, { ...c, files: c.files || k.files.map((f) => ({ path: f.path, kind: f.kind })), skipped: k.skipped, patch: k.patch, side: c.ok ? undefined : 'to' }), true;
  }

  // -------- conversations and limits across computers --------
  if (p === '/api/agents/turn' && post) { const b = await body(req); return send(res, 200, config.demo ? { go: true } : hub.giveTurn({ ai: String(b.ai || ''), at: String(b.at || ''), windows: Array.isArray(b.windows) ? b.windows : [], who: String(b.who || '').slice(0, 40) })), true; }
  if (p === '/api/agents/handoff' && post) { const b = await body(req); const r = config.demo ? { ok: false, code: 'demo' } : hub.handoffs.start({ key: String(b.key || ''), lang: b.lang }); return send(res, r.ok ? 200 : 409, r), true; }
  const hand = p.match(/^\/api\/agents\/handoff\/([a-f0-9]{12})$/); if (hand) { if (post) return send(res, 200, await hub.handoffs.stop(hand[1])), true; const r = config.demo ? { ok: false, code: 'demo' } : hub.handoffs.get(hand[1]); return send(res, r.ok ? 200 : 404, r), true; }

  // -------- helping each other (src/crew.js) --------
  if (p === '/api/all/place' && post) { const b = await body(req); const key = b.key || repoKey(hub.projects.find((x) => x.id === b.project)?.git?.remote); return send(res, 200, { key: key || '', list: config.demo ? [] : await hub.crew.place(key, b.ai) }), true; }
  if (p === '/api/all/job' && post) { const b = await body(req); const r = config.demo ? { ok: false, code: 'demo' } : await hub.crew.job({ on: String(b.on || 'auto'), key: String(b.key || ''), text: String(b.text || '').slice(0, 4000), ai: String(b.ai || ''), model: String(b.model || ''), lang: b.lang }); return send(res, r.ok || r.here ? 200 : 409, r), true; }
  if (p === '/api/batch' && !post) return send(res, 200, { list: hub.batches.all() }), true;
  const bt = p.match(/^\/api\/batch\/([a-f0-9]{12})(?:\/([a-f0-9]{12}))?$/); if (bt && !post) { const b = hub.batches.view(bt[1]); if (b && !config.demo) hub.batches.tick().catch(() => {}); return send(res, b ? 200 : 404, b || { error: 'gone', code: 'gone' }), true; }
  if ((p === '/api/batch' || bt) && post) {
    if (config.demo) return send(res, 409, { error: 'not in demo mode', code: 'demo' }), true; const b = await body(req); if (config.agents?.enabled === false) return send(res, 409, { error: 'turned off in the config', code: 'off' }), true;
    const r = bt ? await hub.batches.act(bt[1], bt[2] || '', String(b.op || ''), b) : hub.batches.add(b); if (r.ok) hub.batches.tick(true).catch((e) => hub.logger?.warn?.(`batch: ${e.message}`)); return send(res, r.ok || r.n ? 200 : 409, r.ok ? r : { error: r.message, ...r }), true;
  }
  if (p === '/api/crew' && !post) return send(res, 200, hub.crew.own()), true;
  if (p === '/api/all/choices') return send(res, 200, config.demo ? [] : await hub.crew.choices()), true;
  if (p === '/api/crew/do' && post) { const b = await body(req); const r = config.demo ? { ok: false, message: 'demo' } : await hub.crew.forOther({ type: String(b.type || ''), target: String(b.target || '') }, actor); return send(res, r.ok === false ? 409 : 200, { ok: r.ok !== false, message: r.message || '' }), true; }
  if (p === '/api/borrow' && !post) return send(res, 200, await hub.crew.can(String(url.searchParams.get('model') || '').slice(0, 200))), true;
  if (p.startsWith('/api/borrow/run/') && post) { if (!hub.crew.lends) return send(res, 404, { error: 'this computer does not lend its models' }), true; const raw = await rawBody(req, 32 * 1048576); await hub.crew.lender().handle(req, res, raw, p.slice('/api/borrow/run'.length)); return true; }

  // -------- how the AI tools are set up --------
  if (p === '/api/ai/setup' && !post) { if (config.demo) return send(res, 200, hub.demoSetup(url.searchParams.get('of') || '')), true; const found = (await hub.toolbox.look({})).map((x) => ({ ...x, linked: linked(x.id) })); return send(res, 200, hub.aiSetup.look(found.filter((x) => x.found).map((x) => ({ id: x.id, name: x.name, version: x.version, signedIn: x.signedIn, linked: Boolean(x.linked?.mcp) })))), true; }
  if (p === '/api/ai/setup/memo' && !post) return send(res, 200, config.demo ? { text: '# Demo\n', mark: 'demo' } : hub.aiSetup.memo()), true;
  if (p === '/api/ai/setup/skill' && !post) { const r = config.demo ? { ok: false, code: 'demo' } : hub.aiSetup.skill(url.searchParams.get('name')); return send(res, r.ok ? 200 : 409, r), true; }
  if (['/api/ai/setup/memo', '/api/ai/setup/skill'].includes(p) && post) {
    if (config.demo) return send(res, 409, { ok: false, code: 'demo' }), true; const b = await body(req, 4 * 1048576); const memo = p.endsWith('memo'); const r = memo ? hub.aiSetup.putMemo(b) : hub.aiSetup.putSkill(b); hub.audit({ actor, action: memo ? 'ai-memo' : 'ai-skill', what: memo ? 'CLAUDE.md' : String(b.name || '').slice(0, 80), ok: r.ok }); return send(res, r.ok ? 200 : 409, r), true;
  }
  return false;
}

// null: this computer. undefined: nobody of that name.
const reach = (hub, name) => (!name || name === hub.links.name() ? null : hub.fleet.linked.find((x) => x.name === name));
async function carryHere(hub, b) {
  if (b.op === 'check') { const pr = projectBy(hub.projects, String(b.key || '')); return pr ? { ...(await hub.carried.check(pr, b.pack, b.from)), name: pr.name } : { ok: false, code: 'no-project', message: 'no such project here' }; }
  const id = String(b.id || ''); const name = hub.carried.get(id)?.name; const DO = { take: () => hub.carried.take(id), undo: () => hub.carried.undo(id), drop: () => hub.carried.drop(id) }; if (!Object.hasOwn(DO, b.op)) return { ok: false, code: 'bad', message: 'unknown action' }; return { ...(await DO[b.op]()), name };
}
