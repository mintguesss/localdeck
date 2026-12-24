// All linked computers at once (/api/all…), what this one tells the others
// (/api/brief, /api/find), and LocalDeck updating itself. After sign-in.
import { brief, index } from '../fleet.js';
import { saveConfig } from '../config.js';
import { supervised } from '../update.js';

export async function allRoutes({ req, res, p, url, hub, config, send, body, actor, restart }) {
  const post = req.method === 'POST';
  if (p === '/api/brief') return send(res, 200, brief(hub)), true;
  if (p === '/api/find') return send(res, 200, index(hub)), true;
  if (p === '/api/all' && hub.demoOutages) return send(res, 200, { rows: await hub.fleet.all(), ...hub.demoOutages() }), true;
  if (p === '/api/all') return send(res, 200, { rows: await hub.fleet.all(), ...hub.peerLog.list() }), true;
  if (p === '/api/all/find') return send(res, 200, { here: hub.links.name(), list: await hub.fleet.find() }), true;
  if (p === '/api/all/watch' && post) {
    const b = await body(req); const peers = (config.peers || []).map((x) => (x.name === b.name ? { ...x, watch: b.on === true } : x)); if (!peers.some((x) => x.name === b.name)) return send(res, 404, { error: 'unknown computer' }), true;
    saveConfig(config, { peers }); hub.audit({ actor, action: 'settings', keys: ['peers'] }); return send(res, 200, { ok: true }), true;
  }
  if (p === '/api/update' && req.method === 'GET') return send(res, 200, { ...(await hub.updater.check({ force: url.searchParams.get('fresh') === '1' })), version: hub.fleet.version, auto: supervised({ processes: hub.snap?.processes }) }), true;
  if (p === '/api/update' && post) {
    if (config.demo) return send(res, 409, { error: 'not in demo mode', code: 'demo' }), true; const b = await body(req);
    const work = [...hub.aiJobs.list().filter((j) => ['looking', 'changing'].includes(j.state)), ...hub.outbox.list().filter((x) => ['sending', 'running'].includes(x.state))].length; if (work && b.force !== true) return send(res, 409, { error: 'an AI is at work', code: 'working', n: work }), true;
    const r = await hub.updater.apply(); hub.audit({ actor, action: 'update', ok: r.ok, message: r.code || `${r.n} commits` }); if (!r.ok) return send(res, 409, { error: r.message || r.code, ...r }), true; if (!r.n) return send(res, 200, r), true;
    const again = supervised({ processes: hub.snap?.processes }); send(res, 200, { ...r, restarts: again }); if (again) restart?.(); return true;
  }
  return false;
}
