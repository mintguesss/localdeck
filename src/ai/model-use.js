// What each model is for and which program uses it. The files on disk are
// grouped into models first (one model is often five files called model.onnx),
// then each project's source is searched for the model's name. Only file names
// where a name was found are kept, never the text around it.
import fsp from 'node:fs/promises';
import path from 'node:path';

// folder and file names that say nothing about which model it is
const PLAIN_DIR = /^(onnx|gguf|transformer|text_encoder(_\d)?|tokenizer(_\d)?|vae|unet|scheduler|weights?|models?|snapshots|blobs|checkpoints?|diffusion_models|clip|loras?|controlnet|embeddings|upscale_models|int8|fp16|[0-9a-f]{40})$/i;
const PLAIN_FILE = /^(model|pytorch_model|diffusion_pytorch_model|consolidated|adapter_model|(text|vision|audio)_(model|encoder)|encoder(_model)?|decoder(_model)?(_merged)?|embed_tokens|weights|best|last|ggml-model)([-_.](\d+-of-\d+|quantized|fp16|fp32|int8|uint8|q4|q8|bnb4|f16|merged|with_past))*$/i;
const stem = (n) => n.replace(/\.(safetensors|gguf|ckpt|pth?|bin|onnx|sft)$/i, '');

const ROLES = [
  ['background', /birefnet|rmbg|rembg|u2net|isnet|modnet/i], ['punctuation', /punct/i], ['speech', /whisper|[-_]asr|asr[-_]|wav2vec|parakeet|sensevoice|paraformer/i],
  ['voice', /[-_]tts|tts[-_]|xtts|kokoro|piper|bark|f5-tts/i], ['caption', /florence|llava|moondream|[-_.]vl\b|[-_]vl[-_:]|vision-instruct|minicpm-v|internvl/i],
  ['detect', /grounding|owlv?\d?|yolo|detr|\bdino/i], ['segment', /segformer|\bsam\d?\b|sam2|mask2former|deeplab/i], ['pose', /pose|mediapipe/i],
  ['match', /siglip|(^|[-_/])clip([-_.]|$)/i], ['embed', /embed|bge[-_]|(^|[-_/])e5[-_]|gte[-_]|rerank/i], ['image', /flux|sdxl|sd_?xl|stable-diffusion|sd3|sd_v|kolors|pixart|qwen-image|lora|[-_]xl\b/i],
  ['part', /^(t5xxl|ae|vae|clip_[lg])/i], ['video', /wan2|hunyuan-?video|ltx|cogvideo/i], ['chat', /qwen|llama|gemma|mistral|mixtral|phi-?\d|deepseek|gpt|yi-|glm|command-r|\.gguf$/i],
];
export function roleOf(name) { return ROLES.find(([, re]) => re.test(name))?.[0] || null; }

// The model a file belongs to: the file itself when its name says something,
// otherwise the nearest folder that does.
export function packageOf(item, rootDir) {
  if (item.source !== 'file') return { key: item.id, name: item.name };
  const px = /^[a-z]:[\\/]/i.test(item.path) ? path.win32 : path.posix;
  if (!PLAIN_FILE.test(stem(item.name))) return { key: item.id, name: stem(item.name) };
  const stopAt = rootDir ? px.resolve(rootDir).toLowerCase() : null;
  for (let d = px.dirname(item.path); d && d !== px.dirname(d); d = px.dirname(d)) {
    if (stopAt && d.toLowerCase() === stopAt) break;
    if (!PLAIN_DIR.test(px.basename(d))) return { key: `dir:${d}`, name: px.basename(d) };
  }
  return { key: item.id, name: stem(item.name) };
}

export function groupModels(items, roots = []) {
  const m = new Map();
  for (const x of items || []) {
    const root = roots.find((r) => r.label === x.root && x.path?.toLowerCase().startsWith(String(r.dir).toLowerCase())); const p = packageOf(x, root?.dir);
    const g = m.get(p.key) || { key: p.key, name: p.name, source: x.source, root: x.root || null, bytes: 0, ids: [], role: null };
    g.bytes += x.bytes || 0; g.ids.push(x.id); m.set(p.key, g);
  }
  for (const g of m.values()) g.role = roleOf(g.name);
  return [...m.values()].sort((a, b) => b.bytes - a.bytes);
}

// The spellings to look for in source code.
export function needles(name) {
  const full = String(name).replace(/:latest$/, ''); const last = full.split('/').pop();
  const out = new Set([full, last, last.replace(/[-_](onnx|gguf|ct2)$/i, '')].map((s) => s.toLowerCase()));
  return [...out].filter((s) => s.length >= 5);
}

const CODE = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.kt', '.cs', '.php', '.rb', '.yml', '.yaml', '.toml', '.json', '.ini', '.ps1', '.sh', '.bat', '.cmd']);
const SKIP = new Set(['node_modules', '.git', '.venv', 'venv', 'env', '__pycache__', 'dist', 'build', 'out', '.next', 'site-packages', 'target', '.cache', 'coverage', 'vendor', 'models', 'data', 'logs']);
const SIDE = /(^|\/)(scripts?|tests?|bench(marks?)?|examples?|tools?|notebooks?|docs?)\/|(^|\/)(try|test|bench|demo|download|fetch|verify)[-_.][^/]*$/i;

// Settings and logs say what really gets loaded when the code only has a variable:
// small config files directly in data/ or config/, and the end of log files.
async function evidence(dir) {
  const out = [];
  for (const [sub, conf] of [['', false], ['data', true], ['config', true], ['logs', false]]) {
    let entries; try { entries = await fsp.readdir(path.join(dir, sub), { withFileTypes: true }); } catch { continue; }
    for (const e of entries.slice(0, 300)) {
      if (!e.isFile() || e.name.startsWith('.')) continue; const f = path.join(dir, sub, e.name); const log = /\.log$/i.test(e.name);
      if (!log && !(conf && /\.(json|ya?ml|toml|ini)$/i.test(e.name))) continue;
      try { const size = (await fsp.stat(f)).size; if (!log && size > 300 * 1024) continue; const h = await fsp.open(f, 'r'); try { const n = Math.min(size, 256 * 1024); const b = Buffer.alloc(n); await h.read(b, 0, n, size - n); out.push({ file: f, how: log ? 'log' : 'settings', text: b.toString('utf8').toLowerCase() }); } finally { await h.close(); } } catch { /* in use or gone */ }
    }
  }
  return out;
}

async function sources(dir, { maxFiles = 800, maxBytes = 300 * 1024 } = {}) {
  const out = [];
  async function walk(d, depth) {
    if (out.length >= maxFiles || depth > 6) return;
    let entries; try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= maxFiles) return;
      if (e.name.startsWith('.') && !/^\.env\.(example|sample|template)$/.test(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name.toLowerCase())) await walk(p, depth + 1); continue; }
      if ((!CODE.has(path.extname(e.name).toLowerCase()) && !e.name.startsWith('.env.')) || /lock\.(json|yaml)$/i.test(e.name)) continue;
      try { if ((await fsp.stat(p)).size <= maxBytes) out.push(p); } catch { /* gone */ }
    }
  }
  await walk(dir, 0); return out;
}

const inside = (child, dir) => { const rel = path.relative(path.resolve(dir), path.resolve(child)); return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel); };

// uses: [{ project, how: 'code' | 'log' | 'settings' | 'scripts' | 'folder' | 'calls' | 'assistant', files, more, at? }], most certain first.
export async function traceUse(groups, { projects = [], calls = [], assistant = null, skip = [], pathOf = () => null } = {}) {
  const find = groups.map((g) => ({ g, words: needles(g.name), uses: new Map(), plain: /^[a-z]+$/.test(g.name), at: pathOf(g) }));
  for (const p of projects) {
    if (skip.some((s) => path.resolve(s).toLowerCase() === path.resolve(p.path).toLowerCase())) continue;
    for (const { file, how, text } of await evidence(p.path)) for (const x of find) if ((!x.plain || (x.at && inside(x.at, p.path))) && x.words.some((w) => text.includes(w))) {
      const u = x.uses.get(p.name) || { project: p.name, main: [], side: [] }; (u[how] ||= []).push(path.relative(p.path, file).split(path.sep).join('/')); x.uses.set(p.name, u);
    }
    for (const f of await sources(p.path)) {
      let text; try { text = (await fsp.readFile(f, 'utf8')).toLowerCase(); } catch { continue; }
      const rel = path.relative(p.path, f).split(path.sep).join('/');
      for (const x of find) if ((!x.plain || (x.at && inside(x.at, p.path))) && x.words.some((w) => text.includes(w))) { const u = x.uses.get(p.name) || { project: p.name, main: [], side: [] }; (SIDE.test(rel) ? u.side : u.main).push(rel); x.uses.set(p.name, u); }
    }
  }
  const rank = { assistant: 0, calls: 1, code: 2, log: 3, settings: 4, scripts: 5, folder: 6 };
  for (const x of find) {
    const uses = [...x.uses.values()].map((u) => { const how = u.main.length ? 'code' : u.log ? 'log' : u.settings ? 'settings' : 'scripts'; const l = { code: u.main, log: u.log, settings: u.settings, scripts: u.side }[how]; return { project: u.project, how, files: l.slice(0, 4), more: Math.max(0, l.length - 4) }; });
    const { at } = x; const home = at && projects.find((p) => inside(at, p.path)); // the folder it sits in
    if (home && !uses.some((u) => u.project === home.name)) uses.push({ project: home.name, how: 'folder', files: [], more: 0 });
    for (const c of calls) {
      if (String(c.model || '').replace(/:latest$/, '') !== x.g.name.replace(/:latest$/, '')) continue;
      const who = c.project || c.source; const u = uses.find((y) => y.project === who); if (!who) continue;
      if (u) { if (!u.at) Object.assign(u, { how: 'calls', at: c.at }); } else uses.push({ project: who, how: 'calls', files: [], more: 0, at: c.at });
    }
    if (assistant && x.g.name.replace(/:latest$/, '') === assistant.replace(/:latest$/, '')) { const u = uses.find((y) => y.project === 'localdeck'); if (u) u.how = 'assistant'; else uses.push({ project: 'localdeck', how: 'assistant', files: [], more: 0 }); }
    // a project it lives in owns it, even when another one mentions the name too
    x.g.uses = uses.sort((a, b) => (home ? (b.project === home.name) - (a.project === home.name) : 0) || rank[a.how] - rank[b.how]);
  }
  return groups;
}
