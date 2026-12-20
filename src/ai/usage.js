// AI usage ledger: every model call LocalDeck can see, in one place.
//
// Sources:
//   localdeck-assistant  the dashboard's own assistant
//   ollama-proxy         requests that went through the VRAM-aware Ollama proxy
//   api                  apps that report their own calls (POST /api/ai/usage)
//   claude-code / codex  read from the CLIs' local session logs (token counts
//                        only; message text is never kept)
//
// Everything is folded into daily buckets keyed by day|source|provider|model|project,
// so a year of history stays a few hundred KB.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// USD per million tokens. cw = cache write (5 min), cw1h = cache write (1 h), cr = cache read.
// Estimates at list price; a subscription (Claude Pro/Max, ChatGPT Plus) is billed differently.
const PRICES = [
  [/claude-(fable|mythos)-5-2/, { in: 8, out: 40, cr: 0.2 }],
  [/claude-(fable|mythos)-5/, { in: 10, out: 50 }],
  [/claude-opus-5-5/, { in: 4, out: 20, cr: 0.2 }],
  [/claude-opus-5/, { in: 5, out: 25 }],
  [/claude-opus-4-[5-9]/, { in: 5, out: 25 }],
  [/claude-opus-4/, { in: 15, out: 75 }],
  [/claude-sonnet-5-5/, { in: 2, out: 10, cr: 0.1 }],
  [/claude-sonnet-5/, { in: 2, out: 10 }],
  [/claude-sonnet-4|claude-3-7-sonnet|claude-3-5-sonnet/, { in: 3, out: 15 }],
  [/claude-haiku-5-5/, { in: 0.1, out: 0.5 }],
  [/claude-haiku-4-5/, { in: 1, out: 5 }],
  [/claude-3-5-haiku/, { in: 0.8, out: 4 }],
];

export function priceFor(model, overrides = {}) {
  if (overrides[model]) return overrides[model];
  for (const [re, p] of PRICES) if (re.test(model || '')) return { cw: p.in * 1.25, cw1h: p.in * 2, cr: p.in * 0.1, ...p };
  return null;
}

export function costOf(e, overrides) {
  if (e.provider === 'ollama' || e.provider === 'local') return 0;
  if (Number.isFinite(e.costUSD)) return e.costUSD;
  const p = priceFor(e.model, overrides); if (!p) return null;
  const w1h = e.cacheWrite1hTok || 0; const w5 = Math.max(0, (e.cacheWriteTok || 0) - w1h);
  return ((e.inTok || 0) * p.in + (e.outTok || 0) * p.out + w5 * p.cw + w1h * p.cw1h + (e.cacheReadTok || 0) * p.cr) / 1e6;
}

const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const FIELDS = ['n', 'inTok', 'outTok', 'cacheWriteTok', 'cacheReadTok', 'costUSD'];

export class UsageLedger {
  constructor({ stateDir, prices = {}, home = os.homedir(), logger = console } = {}) {
    this.stateDir = stateDir; this.prices = prices; this.home = home; this.logger = logger;
    this.file = stateDir ? path.join(stateDir, 'ai-usage.json') : null;
    const saved = this.file && fs.existsSync(this.file) ? safeJson(fs.readFileSync(this.file, 'utf8')) : null;
    this.buckets = new Map(Object.entries(saved?.buckets || {}));
    this.cursors = saved?.cursors || {};
    this.recent = saved?.recent || [];
    this.dirty = false; this.scanning = false;
  }

  add(e) {
    const ev = { at: e.at || new Date().toISOString(), source: e.source || 'api', provider: e.provider || guessProvider(e.model), model: String(e.model || 'unknown').slice(0, 80), project: String(e.project || '').slice(0, 60),
      inTok: num(e.inTok ?? e.inputTokens), outTok: num(e.outTok ?? e.outputTokens), cacheWriteTok: num(e.cacheWriteTok ?? e.cacheWriteTokens), cacheWrite1hTok: num(e.cacheWrite1hTok), cacheReadTok: num(e.cacheReadTok ?? e.cacheReadTokens), costUSD: Number.isFinite(Number(e.costUSD)) && e.costUSD !== null && e.costUSD !== '' ? Number(e.costUSD) : undefined };
    const cost = costOf(ev, this.prices);
    const key = [dayOf(ev.at), ev.source, ev.provider, ev.model, ev.project].join('|');
    const b = this.buckets.get(key) || { n: 0, inTok: 0, outTok: 0, cacheWriteTok: 0, cacheReadTok: 0, costUSD: 0, unpriced: 0 };
    b.n++; b.inTok += ev.inTok; b.outTok += ev.outTok; b.cacheWriteTok += ev.cacheWriteTok; b.cacheReadTok += ev.cacheReadTok;
    if (cost == null) b.unpriced++; else b.costUSD += cost;
    this.buckets.set(key, b);
    if (!['claude-code', 'codex'].includes(ev.source)) { this.recent.unshift({ ...ev, costUSD: cost }); this.recent.length = Math.min(this.recent.length, 200); }
    this.dirty = true;
    return { ...ev, costUSD: cost };
  }

  save() {
    if (!this.file || !this.dirty) return;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, buckets: Object.fromEntries(this.buckets), cursors: this.cursors, recent: this.recent }));
    fs.renameSync(tmp, this.file); this.dirty = false;
  }

  rows() {
    return [...this.buckets.entries()].map(([k, b]) => { const [day, source, provider, model, project] = k.split('|'); return { day, source, provider, model, project, ...b }; });
  }

  summary({ days = 30, now = new Date() } = {}) {
    const rows = this.rows();
    const today = dayOf(now); const yday = dayOf(now.getTime() - 86400000);
    const since = (d) => dayOf(now.getTime() - (d - 1) * 86400000);
    const sum = (list) => { const t = { n: 0, inTok: 0, outTok: 0, cacheWriteTok: 0, cacheReadTok: 0, costUSD: 0, unpriced: 0 }; for (const r of list) for (const f of [...FIELDS, 'unpriced']) t[f] += r[f] || 0; t.tokens = t.inTok + t.outTok + t.cacheWriteTok + t.cacheReadTok; return t; };
    const group = (list, key) => { const m = new Map(); for (const r of list) { const k = r[key] || '–'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m.entries()].map(([k, l]) => ({ key: k, ...sum(l) })).sort((a, b) => b.tokens - a.tokens); };
    const windowRows = rows.filter((r) => r.day >= since(days));
    const daily = [];
    for (let i = days - 1; i >= 0; i--) { const d = dayOf(now.getTime() - i * 86400000); const l = windowRows.filter((r) => r.day === d); daily.push({ day: d, ...sum(l), bySource: Object.fromEntries(group(l, 'source').map((g) => [g.key, g.tokens])) }); }
    return {
      periods: { day: sum(rows.filter((r) => r.day === today)), yday: sum(rows.filter((r) => r.day === yday)), week: sum(rows.filter((r) => r.day >= since(7))), month: sum(rows.filter((r) => r.day >= since(30))), all: sum(rows) },
      daily, bySource: group(windowRows, 'source'), byModel: group(windowRows, 'model'), byProject: group(windowRows, 'project'), byProvider: group(windowRows, 'provider'),
      recent: this.recent.slice(0, 50), scanning: this.scanning, lastScan: this.lastScan || null,
    };
  }

  // ---- local CLI logs ----
  async scanLocal({ claudeCode = true, codex = true } = {}) {
    if (this.scanning) return; this.scanning = true;
    try {
      if (claudeCode) for (const f of await listJsonl(path.join(this.home, '.claude', 'projects'))) await this.scanFile(f, 'claude-code');
      if (codex) for (const f of await listJsonl(path.join(this.home, '.codex', 'sessions'))) await this.scanFile(f, 'codex');
      this.lastScan = new Date().toISOString();
    } finally { this.scanning = false; this.save(); }
  }

  async scanFile(file, source) {
    let st; try { st = await fsp.stat(file); } catch { return; }
    let cur = this.cursors[file];
    if (!cur || cur.size > st.size) cur = { offset: 0, size: 0 };
    if (st.size === cur.offset) return;
    const fh = await fsp.open(file, 'r');
    try {
      let pos = cur.offset; let carry = '';
      const buf = Buffer.alloc(4 * 1024 * 1024);
      while (pos < st.size) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, st.size - pos), pos);
        if (!bytesRead) break;
        pos += bytesRead;
        const text = carry + buf.toString('utf8', 0, bytesRead);
        const lines = text.split('\n'); carry = lines.pop();
        for (const line of lines) source === 'claude-code' ? this.claudeLine(line, cur) : this.codexLine(line, cur);
        if (carry.length > 64 * 1024 * 1024) carry = ''; // a giant unfinished line: skip it
      }
      cur.offset = pos - Buffer.byteLength(carry); cur.size = st.size;
      this.cursors[file] = cur;
    } finally { await fh.close(); }
  }

  claudeLine(line, cur) {
    if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
    let j; try { j = JSON.parse(line); } catch { return; }
    const m = j.message; const u = m?.usage;
    if (j.type !== 'assistant' || !u || !m.model || m.model === '<synthetic>') return;
    // Claude Code writes one line per content block, each repeating the message's usage.
    if (m.id && m.id === cur.lastId) return; cur.lastId = m.id;
    this.add({ at: j.timestamp, source: 'claude-code', provider: 'anthropic', model: m.model, project: j.cwd ? path.basename(j.cwd) : '',
      inTok: u.input_tokens, outTok: u.output_tokens, cacheWriteTok: u.cache_creation_input_tokens, cacheWrite1hTok: u.cache_creation?.ephemeral_1h_input_tokens, cacheReadTok: u.cache_read_input_tokens });
  }

  codexLine(line, cur) {
    if (!line.includes('session_meta') && !line.includes('turn_context') && !line.includes('token_count')) return;
    let j; try { j = JSON.parse(line); } catch { return; }
    const p = j.payload || {};
    if (j.type === 'session_meta' && p.cwd) cur.project = path.basename(p.cwd);
    if (j.type === 'turn_context') { if (p.model) cur.model = p.model; if (p.cwd) cur.project = path.basename(p.cwd); }
    if (j.type === 'event_msg' && p.type === 'token_count' && p.info?.last_token_usage) {
      const u = p.info.last_token_usage;
      const cached = u.cached_input_tokens || 0;
      this.add({ at: j.timestamp, source: 'codex', provider: 'openai', model: cur.model || 'codex', project: cur.project || '', inTok: Math.max(0, (u.input_tokens || 0) - cached), outTok: u.output_tokens, cacheReadTok: cached });
    }
  }
}

async function listJsonl(dir, out = [], depth = 0) {
  let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 5) await listJsonl(p, out, depth + 1);
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

export function guessProvider(model = '') {
  const m = String(model).toLowerCase();
  if (m.startsWith('claude')) return 'anthropic';
  if (/^(gpt|o\d|chatgpt|codex|text-embedding)/.test(m)) return 'openai';
  if (m.startsWith('gemini') || m.startsWith('gemma')) return 'google';
  if (m.includes('/')) return 'openrouter';
  if (m.includes(':') || /^(qwen|llama|mistral|phi|deepseek)/.test(m)) return 'ollama';
  return 'other';
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
function safeJson(t) { try { return JSON.parse(t); } catch { return null; } }
