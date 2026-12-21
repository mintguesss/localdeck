// AI call log: which program called which provider and model, and when.
// Only calls that pass through LocalDeck are recorded: its own assistant, the
// Ollama proxy, and apps that report their calls (POST /api/ai/calls).
// No prompts, answers, token counts or costs are kept.
import fs from 'node:fs';
import path from 'node:path';

const MAX = 500;

export function guessProvider(model = '') {
  const m = String(model).toLowerCase();
  if (/^claude|anthropic/.test(m)) return 'anthropic';
  if (/^(gpt|o[134]\b|o[134]-|chatgpt|codex|text-embedding)/.test(m)) return 'openai';
  if (/^gemini|^gemma/.test(m)) return 'google';
  if (/deepseek/.test(m)) return 'deepseek';
  if (/mistral|mixtral|codestral/.test(m)) return 'mistral';
  if (/[:/]/.test(m) || /llama|qwen|phi|gemma/.test(m)) return 'local';
  return 'other';
}

const str = (v, n) => String(v ?? '').slice(0, n);

export class CallLog {
  constructor({ stateDir } = {}) {
    this.file = stateDir ? path.join(stateDir, 'ai-calls.json') : null;
    this.calls = [];
    this.dirty = false;
    if (this.file) { try { this.calls = JSON.parse(fs.readFileSync(this.file, 'utf8')).calls || []; } catch { /* first run */ } }
  }

  add(e = {}) {
    const c = {
      at: e.at ? new Date(e.at).toISOString() : new Date().toISOString(),
      source: str(e.source || 'api', 40),
      provider: str(e.provider || guessProvider(e.model), 30),
      model: str(e.model || 'unknown', 80),
      project: str(e.project, 60),
      ok: e.ok !== false,
    };
    if (Number.isFinite(Number(e.ms)) && e.ms !== null && e.ms !== '') c.ms = Math.round(Number(e.ms));
    if (e.error) c.error = str(e.error, 160);
    this.calls.unshift(c);
    if (this.calls.length > MAX) this.calls.length = MAX;
    this.dirty = true;
    return c;
  }

  save() {
    if (!this.file || !this.dirty) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ calls: this.calls }));
    this.dirty = false;
  }

  // Recent calls plus, for the last `days`, which providers and models each project called.
  summary({ days = 30, now = new Date(), limit = 100 } = {}) {
    const since = now.getTime() - days * 86400000;
    const byProject = {};
    for (const c of this.calls) {
      if (new Date(c.at).getTime() < since) continue;
      const p = byProject[c.project || ''] ||= { project: c.project || '', providers: {}, models: {}, last: c.at, failed: 0 };
      p.providers[c.provider] = (p.providers[c.provider] || 0) + 1;
      p.models[c.model] = (p.models[c.model] || 0) + 1;
      if (!c.ok) p.failed++;
    }
    return {
      recent: this.calls.slice(0, limit),
      projects: Object.values(byProject).map((p) => ({ ...p, providers: Object.keys(p.providers), models: Object.keys(p.models) })).sort((a, b) => b.last.localeCompare(a.last)),
    };
  }
}
