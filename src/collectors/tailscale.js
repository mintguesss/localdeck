import fs from 'node:fs';
import { run } from '../util/exec.js';

export function findTailscale(configured) {
  const candidates = [configured, 'C:\\Program Files\\Tailscale\\tailscale.exe', '/usr/bin/tailscale', '/usr/local/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale'].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || 'tailscale';
}

// Turns `tailscale serve status --json` into [{ httpsPort, host, proxy, funnel }].
export function parseServe(json) {
  const out = [];
  if (!json || !json.Web) return out;
  for (const [hostPort, cfg] of Object.entries(json.Web)) {
    const i = hostPort.lastIndexOf(':');
    const host = hostPort.slice(0, i); const httpsPort = Number(hostPort.slice(i + 1));
    const handlers = cfg?.Handlers || {};
    const root = handlers['/'] || Object.values(handlers)[0] || {};
    out.push({ httpsPort, host, proxy: root.Proxy || root.Path || root.Text || '', funnel: Boolean(json.AllowFunnel && json.AllowFunnel[hostPort]) });
  }
  return out.sort((a, b) => a.httpsPort - b.httpsPort);
}

export async function readServe(exe) {
  const r = await run(exe, ['serve', 'status', '--json'], { timeout: 8000 });
  if (!r.ok && !r.stdout) return { ok: false, entries: [], error: r.stderr || r.error };
  try { return { ok: true, entries: parseServe(JSON.parse(r.stdout || '{}')) }; } catch (e) { return { ok: false, entries: [], error: String(e.message) }; }
}

// Is that computer on the tailnet right now, and is this one?
export async function readOnline(exe, host) {
  const r = await run(exe, ['status', '--json'], { timeout: 8000 });
  try {
    const j = JSON.parse(r.stdout); const name = String(host || '').toLowerCase(); const self = j.BackendState === 'Running' && j.Self?.Online !== false;
    const p = Object.values(j.Peer || {}).find((x) => (x.DNSName || '').replace(/\.$/, '').toLowerCase() === name || (x.TailscaleIPs || []).includes(name)); return { self, peer: p ? Boolean(p.Online) : null };
  } catch { return {}; }
}

// Every device on the tailnet by its addresses: what it is called and what it runs.
export function parseDevices(j) {
  const m = new Map(); for (const x of [j?.Self, ...Object.values(j?.Peer || {})]) if (x) for (const ip of x.TailscaleIPs || []) m.set(ip, { name: String(x.DNSName || x.HostName || '').split('.')[0].slice(0, 40), os: String(x.OS || '') }); return m;
}
export async function readDevices(exe) { const r = await run(exe, ['status', '--json'], { timeout: 8000 }); try { return parseDevices(JSON.parse(r.stdout)); } catch { return null; } }

export async function readSelf(exe) {
  const r = await run(exe, ['status', '--json', '--self'], { timeout: 8000 });
  try {
    const j = JSON.parse(r.stdout);
    return { ok: true, dnsName: (j.Self?.DNSName || '').replace(/\.$/, ''), ips: j.Self?.TailscaleIPs || [], online: j.Self?.Online ?? null, backendState: j.BackendState };
  } catch { return { ok: false }; }
}
