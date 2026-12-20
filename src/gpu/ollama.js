// Ollama: list loaded models and unload them (keep_alive: 0) through its own API.
export async function loaded(baseUrl) {
  try {
    const r = await fetch(`${baseUrl}/api/ps`, { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    return { ok: true, models: (j.models || []).map((m) => ({ name: m.name, vramMB: Math.round((m.size_vram || 0) / 1048576), sizeMB: Math.round((m.size || 0) / 1048576), expiresAt: m.expires_at })) };
  } catch (e) { return { ok: false, models: [], error: String(e.message || e) }; }
}

export async function unloadAll(baseUrl) {
  const l = await loaded(baseUrl);
  if (!l.ok) return { ok: false, message: `Ollama not reachable: ${l.error}` };
  if (!l.models.length) return { ok: true, message: 'no models loaded' };
  const done = [];
  for (const m of l.models) {
    try {
      const r = await fetch(`${baseUrl}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m.name, keep_alive: 0 }), signal: AbortSignal.timeout(15000) });
      done.push(`${m.name}: ${r.ok ? 'unloaded' : `HTTP ${r.status}`}`);
    } catch (e) { done.push(`${m.name}: ${e.message}`); }
  }
  return { ok: true, message: done.join('; ') };
}
