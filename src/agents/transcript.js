// Reading back a conversation a tool keeps as a file, for the tools that can't
// be asked in a copy of it. The tool says where the file is when it reports to
// LocalDeck; it is opened only when the owner hands the conversation over, and
// only inside the tool's own folder. Known shapes:
//   Gemini CLI   {id, type: user|gemini, content, toolCalls}, {$set}, {$rewindTo}
//   Antigravity  {source, type, content, tool_calls}
//   Codex        {type: response_item, payload: {type: message, role, content}}
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inside } from './sessions.js';
import { redact } from './tasks.js';

const MOST = 24e6; const HOMES = { gemini: ['.gemini'], antigravity: ['.gemini'], codex: ['.codex'] };
// the path as the tool gave it -> the file, or null when it isn't one of its own
export function ownFile(ai, file, { home = os.homedir(), env = process.env } = {}) {
  const f = String(file || '').replace(/^~(?=[\\/])/, home); if (!path.isAbsolute(f) || !/\.jsonl?$/i.test(f)) return null; const roots = (HOMES[ai] || []).map((d) => path.join(home, d)); if (ai === 'codex' && env.CODEX_HOME) roots.push(env.CODEX_HOME);
  try { const real = fs.realpathSync(f); if (!fs.statSync(real).isFile()) return null; return roots.some((r) => { try { return inside(real, fs.realpathSync(r)); } catch { return false; } }) ? real : null; } catch { return null; }
}

const words = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(words).filter(Boolean).join('\n') : c && typeof c === 'object' && typeof c.text === 'string' && !c.thought ? c.text : '');
const did = (l) => (Array.isArray(l) ? l : []).map((x) => { const a = x.args || x.arguments || x.input || {}; const o = typeof a === 'string' ? (() => { try { return JSON.parse(a); } catch { return {}; } })() : a; const what = o.file_path || o.path || o.absolute_path || o.AbsolutePath || o.TargetFile || o.command || o.CommandLine || o.cmd || ''; return `${x.name || x.tool || 'tool'} ${String(Array.isArray(what) ? what.join(' ') : what).slice(0, 160)}`.trim(); });
// what a program put in front of the owner's words, not something they said
const NOISE = /^\s*(<(environment_context|user_instructions|permissions|session_context|turn_aborted)|# AGENTS\.md instructions|This is the Gemini CLI)/i;

// one line of the file -> { who, text, did } or null
function turn(r) {
  const p = r.type === 'response_item' ? r.payload || {} : r; const tag = `${r.source || ''} ${p.type || ''} ${p.role || ''}`.toLowerCase();
  if (p.type === 'function_call' || p.type === 'custom_tool_call') return { who: 'ai', text: '', did: did([p]) }; if (/developer|system|tool_result|function_call_output|reasoning|info|warning|error/.test(tag)) return null;
  const text = words(p.content ?? p.text ?? '').trim(); const who = /user/.test(tag) ? 'owner' : /gemini|assistant|model|planner|agent/.test(tag) ? 'ai' : null; if (!who || (who === 'owner' && NOISE.test(text))) return null; const acts = did(p.toolCalls || p.tool_calls); return text || acts.length ? { who, text, did: acts } : null;
}
export function turnsOf(text) {
  let rows = []; const t = text.trim(); try { const o = JSON.parse(t); rows = Array.isArray(o) ? o : o.messages || [o]; } catch { rows = t.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && typeof x === 'object'); }
  let l = []; const put = (r) => { const at = r.id ? l.findIndex((x) => x.id === r.id) : -1; const x = { id: r.id, r }; if (at >= 0) l[at] = x; else l.push(x); }; // the same message is written again as it grows
  for (const r of rows) { if (r.$rewindTo) { const at = l.findIndex((x) => x.id === r.$rewindTo); if (at >= 0) l = l.slice(0, at); } else if (r.$set) { if (Array.isArray(r.$set.messages)) { l = []; r.$set.messages.forEach(put); } } else put(r); }
  return l.map((x) => turn(x.r)).filter(Boolean);
}

// As plain text: how it began, then as much of the end as fits.
export function tell(turns, max = 19000) {
  const one = (x, n) => { const s = x.text.length > n ? `${x.text.slice(0, n)} …` : x.text; return `${x.who === 'owner' ? 'OWNER' : 'AI'}: ${[s, ...x.did.slice(0, 6).map((d) => `[${d}]`)].filter(Boolean).join('\n')}`; }; if (!turns.length) return '';
  const all = turns.map((x) => one(x, 3000)); const first = all[0]; let room = max - first.length - 80; const end = []; let i = all.length - 1; for (; i > 0; i--) { if (all[i].length + 2 > room) break; room -= all[i].length + 2; end.unshift(all[i]); }
  return redact([first, ...(i > 0 ? [`(… ${i} messages left out …)`] : []), ...end].join('\n\n'));
}
export function readBack(ai, file, o) {
  const f = ownFile(ai, file, o); if (!f) return ''; try { if (fs.statSync(f).size > MOST) return ''; return tell(turnsOf(fs.readFileSync(f, 'utf8'))); } catch { return ''; }
}
