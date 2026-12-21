// Model library: what model weights sit on this disk, how big they are, which
// are loaded, and when LocalDeck last saw them called.
//
// Sources:
//   ollama  GET /api/tags (+ /api/ps for loaded); delete through DELETE /api/delete.
//   hf      the Hugging Face hub cache (HF_HUB_CACHE, HF_HOME/hub or ~/.cache/huggingface/hub),
//           one entry per models--org--name folder.
//   files   weight files (.safetensors .gguf .ckpt .pt .pth .bin .onnx, 50 MB+) under
//           ComfyUI / SD WebUI models folders of configured services, LM Studio's
//           folders and models.dirs.
// Deleting only ever touches an entry the last scan returned.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXT = new Set(['.safetensors', '.gguf', '.ckpt', '.pt', '.pth', '.bin', '.onnx', '.sft']);
const MIN_BYTES = 50 * 1048576;
const MAX_FILES = 3000;

function dirSize(dir, depth = 0) {
  let total = 0; let newest = 0;
  let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { total, newest }; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory() && depth < 8) { const r = dirSize(p, depth + 1); total += r.total; newest = Math.max(newest, r.newest); }
      else if (e.isFile()) { const s = fs.statSync(p); total += s.size; newest = Math.max(newest, s.mtimeMs); }
    } catch { /* unreadable */ }
  }
  return { total, newest };
}

export function hfCacheDir(config, env = process.env) {
  if (config.models?.hfCache) return config.models.hfCache;
  if (env.HF_HUB_CACHE) return env.HF_HUB_CACHE;
  if (env.HF_HOME) return path.join(env.HF_HOME, 'hub');
  return path.join(os.homedir(), '.cache', 'huggingface', 'hub');
}

export function scanHf(dir) {
  let names = []; try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((n) => n.startsWith('models--')).map((n) => {
    const full = path.join(dir, n);
    // blobs hold the bytes; snapshots are links into them
    const { total, newest } = dirSize(fs.existsSync(path.join(full, 'blobs')) ? path.join(full, 'blobs') : full);
    return { id: `hf:${n}`, source: 'hf', name: n.slice('models--'.length).replace(/--/g, '/'), path: full, bytes: total, modifiedAt: newest ? new Date(newest).toISOString() : null };
  }).filter((m) => m.bytes > 0);
}

// Where desktop apps keep downloaded models, per platform.
export function appModelDirs(env = process.env, platform = process.platform, home = os.homedir()) {
  const local = platform === 'win32' ? (env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')) : platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : (env.XDG_DATA_HOME || path.join(home, '.local', 'share'));
  const roaming = platform === 'win32' ? (env.APPDATA || path.join(home, 'AppData', 'Roaming')) : local;
  const caches = platform === 'darwin' ? path.join(home, 'Library', 'Caches') : platform === 'win32' ? local : path.join(home, '.cache');
  return [
    [path.join(home, '.lmstudio', 'models'), 'LM Studio'], [path.join(home, '.cache', 'lm-studio', 'models'), 'LM Studio'],
    [path.join(local, 'nomic.ai', 'GPT4All'), 'GPT4All'], [path.join(home, '.cache', 'gpt4all'), 'GPT4All'],
    [path.join(roaming, 'Jan', 'data', 'models'), 'Jan'], [path.join(roaming, 'Jan', 'data', 'llamacpp', 'models'), 'Jan'], [path.join(home, 'jan', 'models'), 'Jan'],
    [env.LLAMA_CACHE || path.join(caches, 'llama.cpp'), 'llama.cpp'],
    [path.join(home, '.cache', 'whisper'), 'Whisper'], [path.join(home, '.cache', 'torch', 'hub', 'checkpoints'), 'PyTorch hub'],
    [path.join(home, '.cache', 'huggingface', 'diffusers'), 'Diffusers'],
  ];
}

// extra: [{ dir, label }] found elsewhere, e.g. "models" folders inside projects.
export function modelRoots(config, env = process.env, extra = []) {
  const roots = [];
  const add = (dir, label, auto = true) => { if (dir && !roots.some((r) => path.resolve(r.dir).toLowerCase() === path.resolve(dir).toLowerCase())) roots.push({ dir, label, auto }); };
  for (const s of config.services || []) {
    const preset = typeof s.gpu?.unload === 'string' ? s.gpu.unload : s.gpu?.unload?.preset;
    const base = s.project || s.cwd || s.startup?.cwd;
    if (base && ['comfyui', 'sd-webui'].includes(preset)) add(path.join(base, 'models'), s.name || s.id);
  }
  for (const d of config.models?.dirs || []) add(typeof d === 'string' ? d : d.dir, typeof d === 'string' ? path.basename(d) : d.label || path.basename(d.dir), false);
  for (const [dir, label] of appModelDirs(env)) add(dir, label);
  if (config.models?.projectDirs !== false) for (const x of extra) add(x.dir, x.label);
  if (env.LOCALDECK_EXTRA_MODEL_DIR) add(env.LOCALDECK_EXTRA_MODEL_DIR, 'extra');
  return roots.filter((r) => { try { return fs.statSync(r.dir).isDirectory(); } catch { return false; } });
}

export function scanFiles(roots) {
  const out = [];
  const walk = (root, dir, depth) => {
    if (out.length >= MAX_FILES || depth > 6) return;
    let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.')) walk(root, p, depth + 1); continue; }
      if (!e.isFile() || !EXT.has(path.extname(e.name).toLowerCase())) continue;
      try {
        const s = fs.statSync(p); if (s.size < MIN_BYTES) continue;
        const rel = path.relative(root.dir, p);
        out.push({ id: `file:${p}`, source: 'file', name: e.name, folder: path.dirname(rel) === '.' ? '' : path.dirname(rel).split(path.sep)[0], root: root.label, path: p, bytes: s.size, modifiedAt: s.mtime.toISOString() });
      } catch { /* skip */ }
    }
  };
  for (const r of roots) walk(r, r.dir, 0);
  return out;
}

export async function scanOllama(baseUrl, { fetchImpl = fetch } = {}) {
  try {
    const [tags, ps] = await Promise.all([
      fetchImpl(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()),
      fetchImpl(`${baseUrl}/api/ps`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => ({ models: [] })),
    ]);
    const loaded = new Map((ps.models || []).map((m) => [m.name, Math.round((m.size_vram || 0) / 1048576)]));
    return { ok: true, url: baseUrl, models: (tags.models || []).map((m) => ({ id: `ollama:${m.name}`, source: 'ollama', name: m.name, bytes: m.size || 0, modifiedAt: m.modified_at || null, family: m.details?.family || '', params: m.details?.parameter_size || '', quant: m.details?.quantization_level || '', loaded: loaded.has(m.name), vramMB: loaded.get(m.name) || 0 })) };
  } catch (e) { return { ok: false, url: baseUrl, models: [], error: String(e.message || e) }; }
}

// last call per model name from the AI call log (proxy calls carry Ollama / llama-swap names)
export function lastCalls(calls = []) {
  const m = new Map();
  for (const c of calls) { const k = String(c.model || '').replace(/:latest$/, ''); if (!m.has(k)) m.set(k, c.at); }
  return m;
}

export function ollamaUrl(config) {
  const s = (config.services || []).find((x) => x.gpu?.preempt === 'ollama-unload');
  return s?.ollamaUrl || config.ai?.ollama?.baseUrl || 'http://127.0.0.1:11434';
}

export async function scanModels({ config, calls = [], fetchImpl = fetch, env = process.env, extraDirs = [] } = {}) {
  const hfDir = hfCacheDir(config, env);
  const roots = modelRoots(config, env, extraDirs);
  const [ollama, hf, files] = await Promise.all([scanOllama(ollamaUrl(config), { fetchImpl }), Promise.resolve(scanHf(hfDir)), Promise.resolve(scanFiles(roots))]);
  const last = lastCalls(calls);
  const withLast = (m) => ({ ...m, lastCalledAt: last.get(String(m.name).replace(/:latest$/, '')) || null });
  const items = [...ollama.models, ...hf, ...files].map(withLast).sort((a, b) => b.bytes - a.bytes);
  const bySource = {};
  for (const m of items) { const b = bySource[m.source] ||= { count: 0, bytes: 0 }; b.count++; b.bytes += m.bytes; }
  return { at: new Date().toISOString(), items, bySource, totalBytes: items.reduce((a, m) => a + m.bytes, 0), sources: { ollama: { ok: ollama.ok, url: ollama.url, error: ollama.error }, hf: { dir: hfDir }, roots } };
}

// Delete one entry from the last scan. Loaded Ollama models must be unloaded first.
export async function deleteModel(scan, id, { config, fetchImpl = fetch } = {}) {
  const m = scan?.items?.find((x) => x.id === id);
  if (!m) return { ok: false, message: 'not in the last scan; rescan first' };
  if (m.source === 'ollama') {
    if (m.loaded) return { ok: false, message: `${m.name} is loaded; unload it first` };
    try {
      const r = await fetchImpl(`${ollamaUrl(config)}/api/delete`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m.name }), signal: AbortSignal.timeout(20000) });
      return { ok: r.ok, message: r.ok ? `deleted ${m.name}` : `Ollama answered ${r.status}`, freed: r.ok ? m.bytes : 0 };
    } catch (e) { return { ok: false, message: e.message }; }
  }
  const realRoots = m.source === 'hf' ? [hfCacheDir(config)] : (scan.sources.roots || []).map((r) => r.dir);
  const inside = realRoots.some((root) => { const rel = path.relative(path.resolve(root), path.resolve(m.path)); return rel && !rel.startsWith('..') && !path.isAbsolute(rel); });
  if (!inside) return { ok: false, message: 'refusing to delete outside the model folders' };
  try {
    if (m.source === 'hf') fs.rmSync(m.path, { recursive: true, force: true });
    else fs.unlinkSync(m.path);
    return { ok: true, message: `deleted ${m.name}`, freed: m.bytes };
  } catch (e) { return { ok: false, message: e.message }; }
}
