// GPT, Gemini and Grok models: which are current, which are on their way out
// and what the vendor names as successor. Read from each vendor's own public
// pages; the bundled copy is used until those have been read once.
import { BUNDLED_MODELS } from './lifecycle-data.js';

const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const when = (s) => { const m = text(s).match(/\b([A-Z][a-z]{2,8})\.? (\d{1,2}), (\d{4})\b/); const t = m ? Date.parse(`${m[1]} ${m[2]}, ${m[3]} UTC`) : NaN; return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };
const ids = (s, re) => [...s.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]).filter((x) => re.test(x));
const OA = /^(gpt|chatgpt|o\d|whisper|tts|dall-e|sora|text-embedding|babbage|davinci|codex|computer-use)[\w.-]*$/; const GG = /^(gemini|imagen|veo|lyria|gemma|text-embedding|embedding)[\w.-]*$/; const XX = /^grok[\w.-]*$/;

// { id, date: shutdown day or null, to: successor or null }; the state follows from the day
export function parseOpenai({ deprecations = '', models = '' }) {
  const out = new Map(); for (const m of models.matchAll(/\/docs\/models\/((?:gpt|o\d|chat-latest)[\w.-]*?)(?:\.md)?\)/g)) out.set(m[1], { id: m[1], date: null, to: null });
  for (const l of deprecations.split(/\r?\n/)) { if (!l.startsWith('|')) continue; const c = l.split('|').slice(1, -1); const date = when(c[0] || ''); if (!date || c.length < 3) continue; const to = ids(c.slice(2).join(' '), OA)[0] || null; for (const id of ids(c[1], OA)) out.set(id, { id, date, to }); }
  return [...out.values()];
}
export function parseGemini({ deprecations = '' }) {
  const out = new Map();
  for (const r of deprecations.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) { const c = [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => m[1]); if (c.length < 3) continue; const l = ids(c[0], GG); if (!l.length) continue; const to = ids(c[3] || '', GG)[0] || null; for (const id of l) out.set(id, { id, date: when(c[2]), to }); }
  return [...out.values()];
}
export function parseGrok({ models = '', retired = '' }) {
  const out = new Map(); for (const m of models.matchAll(/^\|\s*(grok[\w.-]*)/gm)) out.set(m[1], { id: m[1], date: null, to: null });
  const day = when(retired.match(/retirement on ([^\n]+)/i)?.[1] || ''); if (day) for (const l of retired.split(/\r?\n/)) { const c = l.split('|').slice(1, -1); if (c.length !== 2) continue; const [a] = ids(c[0], XX); const [b] = ids(c[1], XX); if (a && b && !out.has(a)) out.set(a, { id: a, date: day, to: b }); }
  return [...out.values()];
}

export const SOURCES = {
  openai: { parse: parseOpenai, at: 'https://developers.openai.com/api/docs/deprecations', pages: { deprecations: 'https://developers.openai.com/api/docs/deprecations.md', models: 'https://developers.openai.com/api/docs/models.md' }, least: 20 },
  google: { parse: parseGemini, at: 'https://ai.google.dev/gemini-api/docs/deprecations', pages: { deprecations: 'https://ai.google.dev/gemini-api/docs/deprecations.md.txt' }, least: 10 },
  xai: { parse: parseGrok, at: 'https://docs.x.ai/docs/models', pages: { models: 'https://docs.x.ai/docs/models.md', retired: 'https://docs.x.ai/developers/migration/may-15-retirement.md' }, least: 3 },
};
export const bundled = () => ({ at: BUNDLED_MODELS.at, lists: Object.fromEntries(Object.entries(BUNDLED_MODELS.lists).map(([k, l]) => [k, l.map(([id, date = null, to = null]) => ({ id, date, to }))])) });

export async function readLists(fetchImpl = fetch, old = bundled().lists) {
  const lists = { ...old }; let any = false;
  await Promise.all(Object.entries(SOURCES).map(async ([k, s]) => { try { const t = Object.fromEntries(await Promise.all(Object.entries(s.pages).map(async ([n, u]) => { const r = await fetchImpl(u, { signal: AbortSignal.timeout(12000) }); return [n, r.ok ? await r.text() : '']; }))); const l = s.parse(t); if (l.length >= s.least) { lists[k] = l; any = true; } } catch { /* keep the last good list */ } }));
  return any ? lists : null;
}

// "gpt-5.6-sol-2026-05-01" -> version 5.6, line "sol". Only models of one line are compared.
const PARTS = /^(gpt|gemini|grok)-(\d+(?:\.\d+)?)(?:-(.+))?$/;
const split = (id) => { const m = id.replace(/-(\d{4}-\d{2}-\d{2}|\d{4}|\d{3})$/, '').replace(/-(preview|latest|exp)$/, '').match(PARTS); return m ? { brand: m[1], v: Number(m[2]), line: m[3] || '' } : null; };
const bare = (id) => id.replace(/-(latest|\d{4}-\d{2}-\d{2})$/, '');
export function judge(id, list, now = new Date()) {
  if (!list?.length) return null; const m = list.find((x) => x.id === id) || list.find((x) => bare(x.id) === bare(id)); if (!m) return null; const today = now.toISOString().slice(0, 10); const alive = (x) => !x.date;
  // the successor may have a successor by now
  let to = m.to; for (let i = 0; i < 5 && to; i++) { const n = list.find((x) => x.id === to); if (!n?.date || !n.to || n.to === to) break; to = n.to; }
  // xAI keeps answering under a retired name, with (and at the price of) the successor
  if (m.date) return { state: m.date <= today ? 'retired' : 'deprecated', to: to && to !== m.id ? to : null, date: m.date, ...(/^grok/.test(m.id) && m.date <= today ? { redirect: true } : {}) };
  const a = split(m.id); const best = a && list.filter((x) => alive(x) && !/preview|exp$/.test(x.id)).map((x) => ({ id: x.id, s: split(x.id) })).filter((x) => x.s && x.s.brand === a.brand && x.s.line === a.line && x.s.v > a.v).sort((x, y) => y.s.v - x.s.v)[0];
  return best ? { state: 'newer', to: best.id, date: null } : { state: 'current', to: null, date: null };
}
