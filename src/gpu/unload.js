// "Give the memory back without stopping": how each kind of GPU program frees
// VRAM while staying up. A service opts in with gpu.preempt = "unload" and
// gpu.unload = a preset name, { preset, url }, { http: { method, url, body } }
// or { argv: [...] }.
//
// A preset may also say how to tell the program is busy (ComfyUI with a job in
// its queue, the SD WebUI mid-generation). The scheduler doesn't unload a busy
// program; it waits up to gpu.busyMaxWaitSec. A service can set its own check
// with gpu.busy = { url | endpoint, path, nonEmpty | equals } (path is a JSON
// path, as in activeProbe; endpoint is relative to the service's URL).
import { run } from '../util/exec.js';

export const PRESETS = {
  comfyui: { label: 'ComfyUI', port: 8188, http: { method: 'POST', path: '/free', body: { unload_models: true, free_memory: true } },
    busy: { path: '/queue', test: (j) => (j?.queue_running?.length || 0) + (j?.queue_pending?.length || 0) > 0 } },
  'sd-webui': { label: 'Stable Diffusion WebUI (A1111 / Forge)', port: 7860, http: { method: 'POST', path: '/sdapi/v1/unload-checkpoint' },
    busy: { path: '/sdapi/v1/progress?skip_current_image=true', test: (j) => (j?.state?.job_count || 0) > 0 || (j?.progress || 0) > 0 } },
  'llama-swap': { label: 'llama-swap', port: 8080, http: { method: 'POST', path: '/api/models/unload' } },
  'textgen-webui': { label: 'text-generation-webui', port: 5000, http: { method: 'POST', path: '/v1/internal/model/unload' } },
  vllm: { label: 'vLLM (sleep mode, needs VLLM_SERVER_DEV_MODE=1)', port: 8000, http: { method: 'POST', path: '/sleep?level=1' } },
  lmstudio: { label: 'LM Studio', argv: ['lms', 'unload', '--all'] },
  ollama: { label: 'Ollama', port: 11434, ollama: true },
};

function baseUrl(svc, spec, preset) {
  if (spec.url) return spec.url.replace(/\/$/, '');
  if (svc.url) return svc.url.replace(/\/$/, '');
  const port = svc.ports?.[0] || preset?.port;
  return port ? `http://127.0.0.1:${port}` : null;
}

export function resolveUnload(svc) {
  const raw = svc.gpu?.unload;
  const spec = typeof raw === 'string' ? { preset: raw } : raw || {};
  const preset = spec.preset ? PRESETS[spec.preset] : null;
  if (spec.preset && !preset) return { error: `unknown unload preset ${spec.preset}` };
  if (spec.argv || preset?.argv) return { kind: 'argv', argv: spec.argv || preset.argv };
  if (typeof preset?.run === 'function') return { kind: 'run', run: preset.run, url: baseUrl(svc, spec, preset) };
  if (preset?.ollama) return { kind: 'ollama', url: baseUrl(svc, spec, preset) };
  const http = spec.http || preset?.http;
  if (!http) return { error: 'gpu.unload needs a preset, http or argv' };
  const url = http.url || `${baseUrl(svc, spec, preset)}${http.path || ''}`;
  return { kind: 'http', method: http.method || 'POST', url, body: http.body };
}

export async function unloadService(svc, { fetchImpl = fetch, unloadOllama } = {}) {
  const r = resolveUnload(svc);
  if (r.error) return { ok: false, message: r.error };
  if (r.kind === 'ollama') return unloadOllama ? unloadOllama({ ...svc, ollamaUrl: r.url }) : { ok: false, message: 'no ollama executor' };
  if (r.kind === 'run') { // from a plugin
    try { const x = await r.run({ ...svc, url: r.url }); return { ok: x?.ok !== false, message: String(x?.message || 'ok') }; } catch (e) { return { ok: false, message: e.message }; }
  }
  if (r.kind === 'argv') {
    const [file, ...args] = r.argv;
    const x = process.platform === 'win32' ? await run('cmd.exe', ['/d', '/c', file, ...args], { timeout: 30000 }) : await run(file, args, { timeout: 30000 });
    return { ok: x.ok, message: x.ok ? `${r.argv.join(' ')}: ok` : (x.stderr || x.error || 'failed').trim().split(/\r?\n/)[0] };
  }
  try {
    const res = await fetchImpl(r.url, { method: r.method, headers: r.body ? { 'content-type': 'application/json' } : {}, body: r.body ? JSON.stringify(r.body) : undefined, signal: AbortSignal.timeout(20000) });
    return { ok: res.ok, message: `${r.method} ${r.url}: ${res.status}` };
  } catch (e) { return { ok: false, message: `${r.method} ${r.url}: ${e.message}` }; }
}

// true / false, or null when the program has no busy check or didn't answer.
export async function isBusy(svc, { fetchImpl = fetch } = {}) {
  const spec = svc.gpu?.busy;
  const raw = svc.gpu?.unload; const presetName = typeof raw === 'string' ? raw : raw?.preset;
  const preset = presetName ? PRESETS[presetName] : null;
  let url; let test;
  if (spec) {
    // { url | endpoint, path, nonEmpty | equals }: endpoint is relative to the service, path is a JSON path
    url = spec.url || (spec.endpoint ? `${baseUrl(svc, {}, preset)}${spec.endpoint}` : null);
    if (!url) return null;
    test = (j) => { const v = String(spec.path || '').split('.').filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), j); return spec.nonEmpty ? (Array.isArray(v) ? v.length > 0 : Boolean(v)) : 'equals' in spec ? v === spec.equals : Boolean(v); };
  } else if (preset?.busy) {
    const b = baseUrl(svc, typeof raw === 'object' ? raw : {}, preset); if (!b) return null;
    url = `${b}${preset.busy.path}`; test = preset.busy.test;
  } else return null;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    return Boolean(test(await r.json()));
  } catch { return null; }
}
