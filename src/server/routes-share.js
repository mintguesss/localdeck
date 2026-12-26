// Files from other computers (src/share.js): pieces coming in, and the list of
// what came. After sign-in.
import { saveConfig } from '../config.js';
import { openHere } from '../workbench.js';
import { isHere, whereOpen } from './pair.js';
import { PIECE, runs } from '../share.js';

export async function shareRoutes({ req, res, p, url, hub, config, send, body, rawBody, actor }) {
  if (!p.startsWith('/api/share') || !hub.share) return false; const post = req.method === 'POST'; const q = url.searchParams; const s = hub.share; const answer = (r) => (send(res, r.ok ? 200 : 409, r.ok ? r : { error: r.message, ...r }), true);
  // you: the computer this page is open on; a file is never sent to that one
  if (p === '/api/share' && !post) return send(res, 200, config.demo ? hub.demoShare(q.get('of') || '') : { ...s.list(), name: hub.links.name(), here: isHere(req), you: await whereOpen(req, { name: hub.links.name(), peers: config.peers || [] }) }), true;
  if (config.demo) return answer({ ok: false, code: 'demo', message: 'demo' });
  if (p === '/api/share/file' && !post) {
    const f = s.file(q.get('id')); if (!f) return send(res, 404, { error: 'no such file', code: 'gone' }), true;
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': f.size, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`, 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox" });
    const { createReadStream } = await import('node:fs'); const r = createReadStream(f.path); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); r.pipe(res); return true;
  }
  const m = p.match(/^\/api\/share\/add\/([0-9a-f]{12})$/); if (m && post) return answer(await s.add(m[1], Number(q.get('at')), await rawBody(req, PIECE)));
  if (!post) return false; const b = await body(req);
  if (p === '/api/share/begin') return answer(s.begin(b));
  if (p === '/api/share/drop') return answer(s.drop(String(b.id || '')));
  if (p === '/api/share/forget') return answer(s.forget(String(b.id || '')));
  if (p === '/api/share/open') { if (!isHere(req)) return send(res, 403, { error: 'only on the computer itself', code: 'not-here' }), true; const f = s.file(b.id); return answer(f ? openHere(b.how === 'file' && !runs(f.name) ? 'file' : 'show', f.path) : { ok: false, code: 'gone', message: 'no such file' }); }
  if (p === '/api/share/folder') { const f = s.folder(b.dir); if (!f.ok) return answer(f); saveConfig(config, { share: { ...config.share, dir: f.dir } }); hub.audit({ actor, action: 'settings', keys: ['share'] }); return answer({ ok: true, dir: s.dir, spot: s.spot() }); }
  return false;
}
