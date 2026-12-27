// /api/computer/*: reads are plain GETs. Changes take two calls: prepare
// (returns what would happen and a one-time id) and run (that id only).
import { saveConfig, validate, merge } from '../config.js';
import { WHEN, DO } from '../computer/automation.js';
import { vitalsCsv } from '../computer/vitals.js';

const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const days = (v) => (Array.isArray(v) ? v.map((d) => String(d).slice(0, 3).toLowerCase()).filter((d) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(d)) : []);

function cleanSettings(b) {
  const out = {};
  if (typeof b.enabled === 'boolean') out.enabled = b.enabled;
  if (Array.isArray(b.backups)) out.backups = b.backups.slice(0, 30).map((x) => ({ id: str(x.id, 40), name: str(x.name, 60), from: str(x.from, 400).replace(/^"|"$/g, ''), to: str(x.to, 400).replace(/^"|"$/g, ''), ...(Number(x.everyDays) ? { everyDays: Math.round(Number(x.everyDays)) } : {}) }));
  if ('portAlerts' in b) out.portAlerts = b.portAlerts === true;
  if (b.power && typeof b.power === 'object') {
    out.power = {};
    if (b.power.keepAwake) out.power.keepAwake = str(b.power.keepAwake, 10);
    if (Array.isArray(b.power.sleepAt)) out.power.sleepAt = b.power.sleepAt.slice(0, 10).map((s) => ({ at: str(s.at, 5), days: days(s.days), enabled: s.enabled !== false }));
  }
  if (Array.isArray(b.automations)) out.automations = b.automations.slice(0, 50).map((r) => ({
    id: str(r.id, 40), name: str(r.name, 60), enabled: r.enabled !== false, pauseMin: Math.min(1440, Math.max(1, Number(r.pauseMin) || 10)),
    when: { type: WHEN.includes(r.when?.type) ? r.when.type : str(r.when?.type, 20), value: typeof r.when?.value === 'number' ? r.when.value : str(r.when?.value, 80), ...(r.when?.drive ? { drive: str(r.when.drive, 60) } : {}), ...(days(r.when?.days).length ? { days: days(r.when.days) } : {}) },
    do: { type: DO.includes(r.do?.type) ? r.do.type : str(r.do?.type, 20), ...(r.do?.target ? { target: str(r.do.target, 60) } : {}), ...(r.do?.text ? { text: str(r.do.text, 300) } : {}), ...(r.do?.on ? { on: str(r.do.on, 40) } : {}) },
  }));
  return out;
}

export async function computerRoutes({ req, res, p, url, hub, config, send, body, actor }) {
  if (!p.startsWith('/api/computer')) return false;
  const c = hub.computer; const part = p.slice('/api/computer'.length).replace(/^\//, ''); const get = req.method === 'GET'; const post = req.method === 'POST';
  const ok = (d, s = 200) => { send(res, s, d); return true; };

  if (part === 'settings' && req.method === 'PUT') {
    const patch = { computer: cleanSettings(await body(req)) }; const errors = validate(merge(config, patch));
    if (errors.length) return ok({ error: errors.join('; ') }, 400);
    saveConfig(config, patch); hub.audit({ actor, action: 'settings', keys: ['computer'] }); return ok({ ok: true, computer: config.computer });
  }
  if (!c.on) return ok({ enabled: false }, get ? 200 : 409);

  if (get) {
    if (part === '' || part === 'overview') return ok({ enabled: true, ...c.overview(), jobs: c.jobList().slice(0, 8) });
    if (part === 'jobs') return ok(c.jobList());
    if (part === 'looking') return ok(c.looking());
    if (part === 'disk') return ok(c.disk(url.searchParams.get('root'), url.searchParams.get('path')));
    if (part === 'duplicates') return ok(await c.duplicatesView(url.searchParams.get('root')));
    if (part === 'cleanup') return ok(await c.cleanupNow(url.searchParams.get('ahead') ? 86400000 : undefined));
    if (part === 'apps') return ok(c.appList());
    if (part === 'memory') return ok(c.memReport(Math.min(90, Math.max(0.05, Number(url.searchParams.get('days')) || 7))));
    if (part === 'history') return ok(c.vitalsReport(Math.min(90, Math.max(0.05, Number(url.searchParams.get('days')) || 1))));
    if (part === 'history.csv') { const days = Math.min(90, Math.max(0.05, Number(url.searchParams.get('days')) || 30)); res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="localdeck-computer.csv"', 'cache-control': 'no-store' }); res.end(vitalsCsv(c.vitals.read(Date.now() - days * 86400000))); return true; }
    if (part === 'startup') return ok(await c.startupNow(url.searchParams.get('ahead') ? 86400000 : undefined));
    if (part === 'updates') return ok(c.updates || { at: null, items: [] });
    if (part === 'network') return ok(c.network());
    if (part === 'backup') return ok(c.backupInfo());
    if (part === 'power') return ok(c.powerInfo());
    if (part === 'automation') return ok({ rules: config.computer?.automations || [], log: c.auto.log, when: WHEN, do: DO });
    return ok({ error: 'not found' }, 404);
  }
  if (!post) return ok({ error: 'not found' }, 404);
  const b = await body(req);
  if (part === 'prepare') { const r = await c.prepare(str(b.kind, 20), b); return ok(r, r.error ? 409 : 200); }
  if (part === 'run') { const r = await c.run(str(b.id, 40), { ack: b.ack === true, actor }); return ok(r, r.ok ? (r.job ? 202 : 200) : r.code ? 409 : 500); }
  if (part === 'scan') { const r = c.scan(str(b.root, 200)); return ok(r, r.ok ? 202 : 409); }
  if (part === 'cancel') { const j = c.jobs.find((x) => x.id === b.job && ['scan', 'clean'].includes(x.kind) && x.status === 'running'); j?.abort.abort(); return ok({ ok: Boolean(j) }); }
  if (part === 'power/cancel') return ok(c.cancelPower(actor));
  if (part === 'slow') return ok(await c.checkSlow());
  if (part === 'health') return ok(await c.refreshHealth());
  if (part === 'updates') return ok(await c.refreshUpdates());
  if (part === 'ports/ok') { const r = c.knowPort(str(b.key, 120)); hub.audit({ actor, action: 'port-known', service: str(b.key, 120), ok: r.ok }); return ok(r, r.ok ? 200 : 404); }
  return ok({ error: 'not found' }, 404);
}
