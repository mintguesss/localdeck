// Starts one AI tool for one question, follows what it does, and always ends:
// with an answer, an error, or because its time is up.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { run } from '../util/exec.js';
import { agentOf, carryArgs } from './tools.js';

const isWin = process.platform === 'win32';
export async function killTree(pid) { if (isWin) return run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 }); try { process.kill(-pid, 'SIGTERM'); } catch { /* gone */ } return { ok: true }; }

// Variables the tool should not see: LocalDeck's own, keys that were only typed
// into LocalDeck (they would switch a subscription to paid API use), and marks
// of a surrounding AI session.
export function cleanEnv(env, hide = []) {
  const e = { ...env, NO_COLOR: '1' };
  for (const k of Object.keys(e)) if (/^LOCALDECK_/.test(k) || /^CLAUDECODE$|^CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD)/.test(k) || hide.includes(k)) delete e[k];
  return e;
}

export const MAX_PROMPT = 24000; // Antigravity takes the question as an argument, and Windows limits those

// -> { promise, stop } ; the promise gives { state, answer, error, session, cut, ms }
export function ask({ id, found, mode, cwd, prompt, model = '', minutes = 15, turns = 40, tests = false, once = false, session = '', mcp = null, carry = null, env = process.env, hide = [], tmp, onEvent = () => {}, onPid = () => {} }) {
  const agent = agentOf(id); const text = String(prompt).slice(0, MAX_PROMPT); const t0 = Date.now();
  let promptFile = null; if (id === 'grok') { fs.mkdirSync(tmp, { recursive: true }); promptFile = path.join(tmp, `prompt-${t0.toString(36)}-${Math.random().toString(36).slice(2, 8)}.txt`); fs.writeFileSync(promptFile, text, { mode: 0o600 }); }
  const o = { mode, cwd, prompt: text, model, minutes, turns, tests, once, session, mcp, promptFile }; const plan = carry ? carryArgs(agent, { ...o, ...carry }) : agent.args(o);
  let child; let state = null; let timer; let killed; const said = []; let open = ''; let final = null; let err = ''; let error = ''; let sid = session || null; let cut = false;
  // paths as the project sees them; the folder may be reached through a link
  const roots = [path.resolve(cwd)]; try { roots.push(fs.realpathSync(cwd)); } catch { /* the program will say so */ }
  const near = (f) => { if (!path.isAbsolute(f)) return f; for (const root of roots) { const r = path.relative(root, f); if (r && !r.startsWith('..') && !path.isAbsolute(r)) return r.split(path.sep).join('/'); } return f.split(/[\\/]/).slice(-3).join('/'); };
  const close = () => { if (open.trim()) said.push(open.trim()); open = ''; };
  const handle = (o) => {
    let l; try { l = agent.parse(o) || []; } catch { return; }
    for (const e of l) {
      if (e.type === 'session') { if (e.id) sid = e.id; } else if (e.type === 'delta') open += e.text || ''; else if (e.type === 'break') close(); else if (e.type === 'text') { close(); if (e.text?.trim()) { said.push(e.text.trim()); onEvent({ type: 'text', text: e.text.trim() }); } } else if (e.type === 'cut') cut = true; else if (e.type === 'quota') onEvent(e); else if (e.type === 'error') error = e.message || 'failed'; else if (e.type === 'final') { final = e.text || ''; cut ||= Boolean(e.cut); } else if (e.type === 'step') { close(); onEvent(e.kind === 'run' ? e : { ...e, what: near(e.what) }); }
    }
  };
  const promise = new Promise((resolve) => {
    const end = (code) => {
      clearTimeout(timer); clearTimeout(killed); if (promptFile) fs.rm(promptFile, { force: true }, () => {}); close();
      const answer = (final || said.at(-1) || '').trim(); const s = state || (error || (code !== 0 && !answer) ? 'failed' : 'done');
      resolve({ state: s, answer, error: s === 'failed' ? error || tidy(err) || `exit code ${code}` : '', session: sid, cut, ms: Date.now() - t0 });
    };
    try { child = spawn(found.file, [...found.pre, ...plan.args], { cwd, env: cleanEnv(env, hide), windowsHide: true, detached: !isWin, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { error = e.message; return end(1); }
    if (child.pid) onPid(child.pid);
    let buf = ''; const dec = new StringDecoder('utf8');
    child.stdout.on('data', (d) => { buf += dec.write(d); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line.startsWith('{')) { try { handle(JSON.parse(line)); } catch { /* not an event */ } } } if (buf.length > 8e6) buf = ''; });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.once('error', (e) => { error = e.message; end(1); }); child.once('close', (code) => { if (buf.trim().startsWith('{')) { try { handle(JSON.parse(buf)); } catch { /* cut off */ } } end(code); });
    child.stdin.on('error', () => {}); child.stdin.end(plan.stdin ? text : '');
    timer = setTimeout(() => halt('timeout'), minutes * 60000);
  });
  // a tree that will not die must not leave the job hanging
  const halt = async (why) => { if (state) return; state = why; if (child?.pid && child.exitCode === null) { await killTree(child.pid); killed = setTimeout(() => child.emit('close', 1), 5000); } };
  return { promise, stop: () => halt('stopped') };
}
const tidy = (s) => String(s).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ').slice(0, 400);
