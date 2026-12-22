// Which AI each project uses: SDKs in its manifests, API-key variable names in
// its example env files, model ids and endpoints in its source. Real .env
// files are never opened, only their variable names in *.example / *.sample.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const SIGNS = [
  // provider, kind, pattern
  ['anthropic', 'sdk', /@anthropic-ai\/(sdk|claude-agent-sdk)|^anthropic\b|claude[-_]agent[-_]sdk/m],
  ['anthropic', 'env', /\bANTHROPIC_(API_KEY|AUTH_TOKEN)\b/],
  ['anthropic', 'model', /\bclaude-(fable|mythos|opus|sonnet|haiku)-[\d-]+\b|\bclaude-3[-\w.]*\b/g],
  ['openai', 'sdk', /["']openai["']|^openai\b|\bfrom openai import\b|\bimport openai\b/m],
  ['openai', 'env', /\bOPENAI_API_KEY\b/],
  ['openai', 'model', /\b(gpt-[\w.-]+|o[134](-mini|-pro)?)\b(?=["'])/g],
  ['google', 'sdk', /@google\/(genai|generative-ai)|google-genai|google-generativeai|from google import genai/],
  ['google', 'env', /\b(GEMINI|GOOGLE)_API_KEY\b/],
  ['google', 'model', /\bgemini-[\w.-]+\b/g],
  ['xai', 'sdk', /@ai-sdk\/xai|xai[-_]sdk/], ['xai', 'env', /\b(XAI|GROK)_API_KEY\b/], ['xai', 'endpoint', /\bapi\.x\.ai\b/], ['xai', 'model', /\bgrok-(?:\d|code|imagine|voice)[\w.-]*\b/g],
  ['ollama', 'sdk', /["']ollama["']|^ollama\b|\bimport ollama\b/m],
  ['ollama', 'endpoint', /:11434\b|\bollama\b[\s\S]{0,400}\/api\/(generate|chat|tags|embed)\b/i], // a project's own /api/chat is not Ollama
  ['openrouter', 'endpoint', /openrouter\.ai/],
  ['openrouter', 'env', /\bOPENROUTER_API_KEY\b/],
  ['groq', 'sdk', /groq-sdk|^groq\b/m], ['groq', 'env', /\bGROQ_API_KEY\b/],
  ['deepseek', 'env', /\bDEEPSEEK_API_KEY\b/], ['deepseek', 'endpoint', /api\.deepseek\.com/],
  ['mistral', 'sdk', /@mistralai\/mistralai|^mistralai\b/m], ['mistral', 'env', /\bMISTRAL_API_KEY\b/],
  ['local', 'sdk', /^(torch|transformers|diffusers|faster-whisper|openai-whisper|whisper|llama-cpp-python|vllm|sentence-transformers|ultralytics|onnxruntime(-gpu)?|ctranslate2|accelerate)\b/m],
  ['langchain', 'sdk', /langchain/],
  // in source files, only real imports count (provider names in strings don't)
  ['anthropic', 'import', /from ['"]@anthropic-ai\/sdk['"]|require\(['"]@anthropic-ai\/sdk['"]\)|^\s*(import anthropic|from anthropic import)/m],
  ['openai', 'import', /from ['"]openai['"]|require\(['"]openai['"]\)|^\s*(import openai|from openai import)/m],
  ['google', 'import', /from ['"]@google\/genai['"]|^\s*(from google import genai|import google\.generativeai)/m],
  ['ollama', 'import', /from ['"]ollama['"]|^\s*(import ollama|from ollama import)/m],
];

const MANIFESTS = ['package.json', 'requirements.txt', 'requirements-dev.txt', 'pyproject.toml', 'Pipfile', 'environment.yml', '.env.example', '.env.sample', '.env.template', 'env.example'];
const CODE = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.kt', '.cs', '.php', '.rb', '.yml', '.yaml', '.toml']);
const SKIP = new Set(['node_modules', '.git', '.venv', 'venv', 'env', '__pycache__', 'dist', 'build', 'out', '.next', 'site-packages', 'target', '.cache', 'coverage', 'vendor']);

export async function scanProject(dir, { maxFiles = 500, maxBytes = 300 * 1024 } = {}) {
  const found = new Map(); // provider -> { kinds:Set, models:Map }
  const hit = (provider, kind, model, rel, env) => {
    if (!found.has(provider)) found.set(provider, { kinds: new Set(), models: new Map(), where: new Map(), env: null });
    const f = found.get(provider); f.kinds.add(kind); if (env) f.env ||= env;
    // tests, docs and samples mention models without using them
    if (rel && !/(^|\/)(tests?|__tests__|docs?|examples?|fixtures|scripts)\/|\.(test|spec)\./i.test(rel)) { const w = f.where.get(rel) || new Set(); if (model) w.add(model); f.where.set(rel, w); }
    if (model) f.models.set(model, (f.models.get(model) || 0) + 1);
  };
  const check = (text, manifest, rel = null) => {
    for (const [provider, kind, re] of SIGNS) {
      if (kind === 'sdk' && !manifest) continue;
      if (kind === 'import' && manifest) continue;
      if (re.global) { for (const m of text.matchAll(re)) hit(provider, kind, m[0], rel); re.lastIndex = 0; }
      else { const m = text.match(re); if (m) hit(provider, kind, null, kind === 'env' ? null : rel, kind === 'env' ? m[0].trim() : null); }
    }
  };
  for (const m of MANIFESTS) {
    const f = path.join(dir, m);
    if (fs.existsSync(f)) { try { let t = await fsp.readFile(f, 'utf8'); if (m === 'package.json') t = depsOf(t); check(t, true); } catch { /* unreadable */ } }
  }
  let files = 0;
  async function walk(d, depth) {
    if (files >= maxFiles || depth > 6) return;
    let entries; try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files >= maxFiles) return;
      if (e.name.startsWith('.') && e.name !== '.github') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) await walk(p, depth + 1); continue; }
      if (!CODE.has(path.extname(e.name)) || e.name === 'package-lock.json') continue;
      try { const st = await fsp.stat(p); if (st.size > maxBytes) continue; files++; check(await fsp.readFile(p, 'utf8'), false, path.relative(dir, p).split(path.sep).join('/')); } catch { /* skip */ }
    }
  }
  await walk(dir, 0);
  const oai = found.get('openai'); if (oai && oai.kinds.size === 1 && oai.kinds.has('model') && [...oai.models.keys()].every((m) => /^o\d$/.test(m))) found.delete('openai');
  const providers = [...found.entries()].map(([id, f]) => ({ id, kinds: [...f.kinds], models: [...f.models.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m]) => m), env: f.env, where: [...f.where.entries()].sort((a, b) => b[1].size - a[1].size || a[0].length - b[0].length).slice(0, 8).map(([file, m]) => ({ file, models: [...m].slice(0, 8) })) }));
  // instruction files for AI tools: how long, and how fresh
  const guides = []; for (const g of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.github/copilot-instructions.md', '.windsurfrules']) { try { const s = await fsp.stat(path.join(dir, g)); if (s.isFile()) guides.push({ file: g, bytes: s.size, at: s.mtime.toISOString() }); } catch { /* none */ } }
  let mcp = []; try { mcp = Object.keys(JSON.parse(await fsp.readFile(path.join(dir, '.mcp.json'), 'utf8')).mcpServers || {}).slice(0, 20); } catch { /* none */ }
  return { at: new Date().toISOString(), files, providers, guides, mcp, envFile: ['.env', '.env.local'].some((f) => fs.existsSync(path.join(dir, f))) };
}

function depsOf(text) {
  try { const j = JSON.parse(text); return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.optionalDependencies, ...j.peerDependencies }).map((k) => `"${k}"`).join('\n'); } catch { return ''; }
}
