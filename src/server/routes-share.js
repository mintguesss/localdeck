// The folder for files from other computers (src/share.js): what is in it,
// pieces coming in, files going out. After sign-in.
import { saveConfig } from '../config.js';
import { openHere } from '../workbench.js';
import { isDirectLocal } from './pair.js';
import { PIECE, Share } from '../share.js';

export async function shareRoutes({ req, res, p, url, hub, config, send, body, rawBody, actor }) {
  if (!p.startsWith('/api/share') || !hub.share) return false; const post = req.method === 'POST'; const q = url.searchParams; const s = hub.share; const answer = (r) => (send(res, r.ok ? 200 : 409, r.ok ? r : { error: r.message, ...r }), true);
  if (p === '/api/share' && !post) return send(res, 200, { ...(config.demo ? hub.demoShare(q.get('of') || '') : { ...s.list(), moves: hub.moves.list() }), local: isDirectLocal(req) }), true;
  if (config.demo) return answer({ ok: false, code: 'demo', message: 'demo' });
  if (p === '/api/share/file' && !post) {
    const f = s.file(q.get('name')); if (!f) return send(res, 404, { error: 'no such file', code: 'gone' }), true;
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': f.size, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`, 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox" });
    const { createReadStream } = await import('node:fs'); const r = createReadStream(f.path); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); r.pipe(res); return true;
  }
  if (p === '/api/share/info' && !post) { const f = s.file(q.get('name')); return f ? (send(res, 200, { ok: true, name: f.name, size: f.size, mtime: f.mtime }), true) : (send(res, 404, { error: 'no such file', code: 'gone' }), true); }
  if (p === '/api/share/piece' && !post) { const b = await s.read(q.get('name'), Math.max(0, Number(q.get('at')) || 0)); if (!b) return send(res, 404, { error: 'no such file', code: 'gone' }), true; res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': b.length, 'cache-control': 'no-store' }); res.end(b); return true; }
  const m = p.match(/^\/api\/share\/add\/([0-9a-f]{12})$/); if (m && post) return answer(await s.add(m[1], Number(q.get('at')), await rawBody(req, PIECE)));
  if (!post) return false; const b = await body(req);
  if (p === '/api/share/begin') return answer(s.begin(b));
  if (p === '/api/share/drop') return answer(s.drop(String(b.id || '')));
  if (p === '/api/share/remove') { const r = await s.remove(b.name); hub.audit({ actor, action: 'share-remove', what: String(b.name || '').slice(0, 120), ok: r.ok }); return answer(r); }
  if (p === '/api/share/open') { if (!isDirectLocal(req)) return send(res, 403, { error: 'only on the computer itself', code: 'not-here' }), true; const f = Share.folder(s.dir); return answer(f.ok ? openHere('folder', s.dir) : f); }
  if (p === '/api/share/folder') { const f = Share.folder(b.dir); if (!f.ok) return answer(f); saveConfig(config, { share: { ...config.share, dir: f.dir } }); hub.audit({ actor, action: 'settings', keys: ['share'] }); return answer({ ok: true, dir: s.dir }); }
  if (p === '/api/share/send') { const end = (n) => { const name = String(n || ''); if (!name || name === hub.links.name()) return { name: hub.links.name(), peer: null }; const peer = hub.fleet.linked.find((x) => x.name === name); return peer ? { name, peer } : null; }; const from = end(b.from); const to = end(b.to); return answer(from && to ? hub.moves.start({ name: b.name, from, to }) : { ok: false, code: 'gone', message: 'unknown computer' }); }
  if (p === '/api/share/stop') return answer(hub.moves.stop(String(b.id || '')));
  return false;
}
