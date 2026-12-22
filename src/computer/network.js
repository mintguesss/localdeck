// Which programs accept connections from outside this computer. The first look
// is the baseline; anything that opens later is reported once.
const KNOWN = { 22: 'ssh', 53: 'dns', 80: 'http', 135: 'windows-rpc', 139: 'file-sharing', 443: 'https', 445: 'file-sharing', 1900: 'discovery', 2869: 'discovery', 3389: 'remote-desktop', 5040: 'windows-devices', 5357: 'discovery', 5985: 'winrm', 7680: 'update-sharing', 27036: 'steam', 5353: 'discovery', 631: 'printing' };
const RISKY = new Set([3389, 5985, 23, 21, 5900]);

export function scopeOf(addr) {
  const a = String(addr || '').replace(/^::ffff:/i, '');
  if (/^127\.|^::1$|^localhost$/i.test(a)) return 'local';
  if (/^(0\.0\.0\.0|::|\*)$/.test(a)) return 'all';
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a) || /^fd7a:115c:a1e0/i.test(a)) return 'tailnet';
  return 'lan';
}

export function openPorts(listen, processes, { services = [] } = {}) {
  const by = new Map((processes || []).map((p) => [p.pid, p])); const svc = new Map(services.flatMap((s) => (s.ports || []).map((p) => [p, s])));
  const m = new Map();
  for (const l of listen || []) {
    const scope = scopeOf(l.addr); if (scope === 'local') continue;
    const p = by.get(l.pid); const name = String(p?.name || (l.pid === 4 ? 'System' : `pid ${l.pid}`)).replace(/\.exe$/i, '');
    const dynamic = l.port >= 49152; // Windows hands these out at random: identify by program
    const key = dynamic ? `dyn|${name.toLowerCase()}` : `${l.port}|${name.toLowerCase()}`;
    const e = m.get(key) || { key, port: l.port, name, scope, dynamic, known: KNOWN[l.port] || null, risky: RISKY.has(l.port), service: svc.get(l.port)?.id || null };
    if (scope === 'all' || (scope === 'lan' && e.scope === 'tailnet')) e.scope = scope;
    m.set(key, e);
  }
  const rank = { all: 0, lan: 1, tailnet: 2 };
  return [...m.values()].sort((a, b) => rank[a.scope] - rank[b.scope] || a.port - b.port);
}

// book: { key: { at, ok } }. Returns the ports nobody has seen or approved yet.
export function track(ports, book, now = new Date()) {
  const first = !Object.keys(book).length; const fresh = [];
  for (const p of ports) {
    if (!book[p.key]) { book[p.key] = { at: now.toISOString(), ok: first || p.scope === 'tailnet' }; if (!book[p.key].ok) fresh.push(p); }
  }
  return { fresh, changed: first ? ports.length > 0 : fresh.length > 0 };
}
