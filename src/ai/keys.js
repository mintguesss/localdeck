// API keys for AI providers: which ones this machine has, where each comes
// from, and whether it works. Keys typed into the dashboard are kept in
// <stateDir>/secrets.json (never in the config, never sent back to the
// browser) and exported to this process's environment so the assistant and
// anything LocalDeck starts can use them. A key already set in the real
// environment always wins.
import fs from 'node:fs';
import path from 'node:path';

export const PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic (Claude)', env: 'ANTHROPIC_API_KEY', console: 'https://platform.claude.com/settings/keys',
    test: (k) => ({ url: 'https://api.anthropic.com/v1/models?limit=1', headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01' } }) },
  { id: 'openai', label: 'OpenAI', env: 'OPENAI_API_KEY', console: 'https://platform.openai.com/api-keys',
    test: (k) => ({ url: 'https://api.openai.com/v1/models', headers: { authorization: `Bearer ${k}` } }) },
  { id: 'google', label: 'Google Gemini', env: 'GEMINI_API_KEY', console: 'https://aistudio.google.com/apikey',
    test: (k) => ({ url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', headers: { 'x-goog-api-key': k } }) },
  { id: 'xai', label: 'xAI (Grok)', env: 'XAI_API_KEY', console: 'https://console.x.ai',
    test: (k) => ({ url: 'https://api.x.ai/v1/models', headers: { authorization: `Bearer ${k}` } }) },
  { id: 'openrouter', label: 'OpenRouter', env: 'OPENROUTER_API_KEY', console: 'https://openrouter.ai/settings/keys',
    test: (k) => ({ url: 'https://openrouter.ai/api/v1/key', headers: { authorization: `Bearer ${k}` } }), credits: true },
  { id: 'groq', label: 'Groq', env: 'GROQ_API_KEY', console: 'https://console.groq.com/keys',
    test: (k) => ({ url: 'https://api.groq.com/openai/v1/models', headers: { authorization: `Bearer ${k}` } }) },
  { id: 'deepseek', label: 'DeepSeek', env: 'DEEPSEEK_API_KEY', console: 'https://platform.deepseek.com/api_keys',
    test: (k) => ({ url: 'https://api.deepseek.com/user/balance', headers: { authorization: `Bearer ${k}` } }), credits: true },
  { id: 'mistral', label: 'Mistral', env: 'MISTRAL_API_KEY', console: 'https://console.mistral.ai/api-keys',
    test: (k) => ({ url: 'https://api.mistral.ai/v1/models', headers: { authorization: `Bearer ${k}` } }) },
  { id: 'huggingface', label: 'Hugging Face', env: 'HF_TOKEN', console: 'https://huggingface.co/settings/tokens',
    test: (k) => ({ url: 'https://huggingface.co/api/whoami-v2', headers: { authorization: `Bearer ${k}` } }) },
];

export class KeyStore {
  constructor({ stateDir, env = process.env, fetchImpl = fetch }) {
    this.file = path.join(stateDir, 'secrets.json'); this.env = env; this.fetch = fetchImpl;
    this.fromEnv = new Set(PROVIDERS.filter((p) => env[p.env]).map((p) => p.id));
    this.saved = {}; try { this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* none yet */ }
    this.checks = {};
    for (const p of PROVIDERS) if (!this.fromEnv.has(p.id) && this.saved[p.id]) env[p.env] = this.saved[p.id];
  }

  list() {
    return PROVIDERS.map((p) => {
      const k = this.env[p.env] || '';
      return { id: p.id, label: p.label, env: p.env, console: p.console, present: Boolean(k), source: this.fromEnv.has(p.id) ? 'env' : this.saved[p.id] ? 'localdeck' : null, hint: k ? `…${k.slice(-4)}` : '', check: this.checks[p.id] || null };
    });
  }

  set(id, value) {
    const p = PROVIDERS.find((x) => x.id === id); if (!p) return { ok: false, message: `unknown provider ${id}` };
    if (this.fromEnv.has(id)) return { ok: false, message: `${p.env} is set in the environment; change it there` };
    const v = String(value || '').trim();
    if (v.length < 8 || v.length > 400 || /\s/.test(v)) return { ok: false, message: 'that does not look like a key' };
    this.saved[id] = v; this.env[p.env] = v; delete this.checks[id];
    this.persist();
    return { ok: true };
  }

  remove(id) {
    const p = PROVIDERS.find((x) => x.id === id); if (!p) return { ok: false, message: `unknown provider ${id}` };
    if (this.fromEnv.has(id)) return { ok: false, message: `${p.env} comes from the environment` };
    delete this.saved[id]; delete this.env[p.env]; delete this.checks[id];
    this.persist();
    return { ok: true };
  }

  // variables this process has only because they were typed into the dashboard
  lent() { return PROVIDERS.filter((p) => this.saved[p.id] && !this.fromEnv.has(p.id)).map((p) => p.env); }

  persist() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.saved, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  async test(id) {
    const p = PROVIDERS.find((x) => x.id === id); if (!p) return { ok: false, message: `unknown provider ${id}` };
    const k = this.env[p.env]; if (!k) return { ok: false, message: 'no key' };
    const { url, headers } = p.test(k);
    let result;
    try {
      const r = await this.fetch(url, { headers, signal: AbortSignal.timeout(10000) });
      result = { ok: r.ok, status: r.status, at: new Date().toISOString() };
      if (r.ok && p.credits) { try { result.detail = summarizeCredits(id, await r.json()); } catch { /* optional */ } }
      if (!r.ok) result.message = r.status === 401 || r.status === 403 ? 'rejected (wrong or revoked key)' : `HTTP ${r.status}`;
    } catch (e) { result = { ok: false, message: e.message, at: new Date().toISOString() }; }
    this.checks[id] = result;
    return result;
  }
}

function summarizeCredits(id, j) {
  if (id === 'openrouter' && j.data) return `used $${Number(j.data.usage || 0).toFixed(2)}${j.data.limit != null ? ` of $${j.data.limit}` : ''}`;
  if (id === 'deepseek' && j.balance_infos) return j.balance_infos.map((b) => `${b.total_balance} ${b.currency}`).join(', ');
  return '';
}
