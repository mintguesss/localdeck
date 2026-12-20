// Port and exposure rules, a reader for a Markdown service registry
// (SERVERS.md-style tables), and free-port suggestions.
import fs from 'node:fs';

export function readMarkdownTable(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).startsWith(heading));
  if (start < 0) return [];
  const rows = [];
  for (let i = start + 1; i < lines.length && !lines[i].startsWith('## '); i++) {
    const l = lines[i].trim();
    if (!l.startsWith('|') || /^\|\s*-/.test(l)) continue;
    rows.push(l.replace(/^\||\|$/g, '').split('|').map((c) => c.replace(/[`*]/g, '').trim()));
  }
  return rows.slice(1);
}

export function readServersMd(file) {
  if (!file || !fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const services = readMarkdownTable(text, '服務').concat(readMarkdownTable(text, 'Services')).map((r) => ({
    name: r[0], folder: r[1], ports: (r[2] || '').split(/[,，\s]+/).filter((x) => /^\d+$/.test(x)).map(Number), how: r[3], note: r[4] || '',
  }));
  const serves = readMarkdownTable(text, 'Tailscale serve').map((r) => ({ httpsPort: Number(r[0]), target: r[1], name: r[2], funnel: /Funnel|公開|public/i.test(r[3] || '') }));
  return { services, serves };
}

// Compare what the registry says with what LocalDeck is configured to manage.
export function registryDrift(registry, services) {
  if (!registry) return [];
  const out = [];
  const cfgPorts = new Map();
  for (const s of services) for (const p of s.ports || []) cfgPorts.set(p, s.id);
  for (const r of registry.services) {
    for (const p of r.ports) if (!cfgPorts.has(p)) out.push({ level: 'info', key: `drift-md-${p}`, text: `${r.name} (${p}) is in the registry but not managed here` });
  }
  const mdPorts = new Set(registry.services.flatMap((r) => r.ports));
  for (const [p, id] of cfgPorts) if (!mdPorts.has(p)) out.push({ level: 'warn', key: `drift-cfg-${p}`, text: `${id} (${p}) is managed here but missing from the registry` });
  return out;
}

export function checkExposure({ serve = [], rules, services, listen = [], registry }) {
  const out = [];
  for (const [port, owner] of Object.entries(rules.reservedHttpsPorts || {})) {
    const e = serve.find((x) => x.httpsPort === Number(port));
    const svc = services.find((s) => s.id === owner);
    if (!e) { out.push({ level: 'warn', key: `reserved-${port}`, text: `HTTPS ${port} is reserved for ${owner} but nothing is served there` }); continue; }
    const target = Number((e.proxy.match(/:(\d+)\/?$/) || [])[1]);
    if (svc && target && !(svc.ports || []).includes(target)) out.push({ level: 'error', key: `reserved-${port}`, text: `HTTPS ${port} belongs to ${owner} but points to ${e.proxy}` });
  }
  const allowed = new Set((rules.funnelAllowed || []).map(Number));
  for (const e of serve) {
    if (e.funnel && !allowed.has(e.httpsPort)) out.push({ level: 'error', key: `funnel-${e.httpsPort}`, text: `Funnel is on for ${e.httpsPort}, which is not in the allowed list` });
    if (registry) {
      const r = registry.serves.find((x) => x.httpsPort === e.httpsPort);
      if (!r) out.push({ level: 'warn', key: `serve-unlisted-${e.httpsPort}`, text: `tailscale serve ${e.httpsPort} → ${e.proxy} is not in the registry` });
      else if (r.target !== e.proxy) out.push({ level: 'error', key: `serve-target-${e.httpsPort}`, text: `tailscale serve ${e.httpsPort} should go to ${r.target}, goes to ${e.proxy}` });
      else if (r.funnel !== e.funnel) out.push({ level: 'error', key: `serve-funnel-${e.httpsPort}`, text: `tailscale serve ${e.httpsPort}: Funnel is ${e.funnel ? 'on' : 'off'}, registry says ${r.funnel ? 'on' : 'off'}` });
    }
  }
  if (registry) {
    for (const r of registry.serves) if (!serve.find((x) => x.httpsPort === r.httpsPort)) out.push({ level: 'warn', key: `serve-missing-${r.httpsPort}`, text: `registry lists tailscale serve ${r.httpsPort} → ${r.target}, but it is not set` });
  }
  void listen;
  return out;
}

export function suggestPort({ from = 8800, services = [], listen = [], serve = [], registry, count = 3 }) {
  const used = new Set();
  for (const s of services) for (const p of s.ports || []) used.add(p);
  for (const l of listen) used.add(l.port);
  for (const e of serve) used.add(e.httpsPort);
  for (const r of registry?.services || []) for (const p of r.ports) used.add(p);
  for (const r of registry?.serves || []) used.add(r.httpsPort);
  const out = [];
  for (let p = from; p < 65535 && out.length < count; p++) if (!used.has(p)) out.push(p);
  return out;
}
