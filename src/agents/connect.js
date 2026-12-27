// Connecting an AI tool to LocalDeck, both ways: its settings get LocalDeck's
// MCP server (so it can look up services, VRAM and to-dos), and for the tools
// that cannot be asked about their sessions, a hook that reports "started",
// "waiting for you" and "done". Every file is shown before it is touched, a
// copy of it is kept, and disconnecting takes out exactly what was put in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const NAME = 'localdeck'; const OPEN = '# >>> localdeck'; const CLOSE = '# <<< localdeck';
const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch { return null; } };
const q = (s) => (/[\s"]/.test(s) ? `"${s}"` : s);
// how to start LocalDeck's command line from another program
export function command({ bin = path.resolve(import.meta.dirname, '..', '..', 'bin', 'localdeck.js'), config = '' } = {}) { return { node: process.execPath, args: (sub) => [bin, ...sub, ...(config ? ['--config', config] : [])] }; }

const jsonFile = (file, get, put, drop) => ({ file, kind: 'json', get, put, drop });
const mcpEntry = (c) => ({ command: c.node, args: c.args(['mcp']) });
const line = (c, id) => [c.node, ...c.args(['hook', id])].map(q).join(' ');
const inMcp = (file, shape = (e) => e) => jsonFile(file, (o) => Boolean(o.mcpServers?.[NAME]), (o, c) => { o.mcpServers = { ...o.mcpServers, [NAME]: shape(mcpEntry(c)) }; }, (o) => { if (o.mcpServers) { delete o.mcpServers[NAME]; if (!Object.keys(o.mcpServers).length) delete o.mcpServers; } });
const ours = (h) => /localdeck\.js"?\s+hook\s/.test(h?.command || '');
// the layout Claude Code introduced: { hooks: { Event: [{ hooks: [{ type, command }] }] } }
const inHooks = (file, id, events, timeout) => jsonFile(file, (o) => Object.values(o.hooks || {}).some((l) => Array.isArray(l) && l.some((g) => g.hooks?.some(ours))),
  (o, c) => { o.hooks = { ...o.hooks }; for (const e of events) o.hooks[e] = [...(o.hooks[e] || []).filter((g) => !g.hooks?.some(ours)), { hooks: [{ type: 'command', command: line(c, id), timeout }] }]; },
  (o) => { for (const [e, l] of Object.entries(o.hooks || {})) { if (!Array.isArray(l)) continue; const left = l.filter((g) => !g.hooks?.some(ours)); if (left.length) o.hooks[e] = left; else delete o.hooks[e]; } if (o.hooks && !Object.keys(o.hooks).length) delete o.hooks; });
const lit = (s) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`);
const inToml = (file) => ({ file, kind: 'toml', get: (t) => new RegExp(`^\\s*\\[mcp_servers\\.(${NAME}|"${NAME}")\\]`, 'm').test(t), text: (c) => `${OPEN}\n[mcp_servers.${NAME}]\ncommand = ${lit(c.node)}\nargs = [${c.args(['mcp']).map(lit).join(', ')}]\n${CLOSE}\n` });

// per tool: [what it is for, where it goes]
function parts(id, home) {
  const at = (...p) => path.join(home, ...p);
  switch (id) {
    case 'claude': return [['mcp', inMcp(at('.claude.json'), (e) => ({ type: 'stdio', ...e, env: {} }))]]; // it can list its sessions itself
    case 'codex': return [['mcp', inToml(at('.codex', 'config.toml'))], ['hooks', inHooks(at('.codex', 'hooks.json'), id, ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Stop', 'SessionEnd'], 5)]];
    case 'grok': return [['mcp', inToml(at('.grok', 'config.toml'))], ['hooks', inHooks(at('.grok', 'hooks', 'localdeck.json'), id, ['SessionStart', 'UserPromptSubmit', 'Notification', 'Stop', 'SessionEnd'], 5)]];
    case 'antigravity': return [['mcp', inMcp(at('.gemini', 'config', 'mcp_config.json'))], ['hooks', jsonFile(at('.gemini', 'config', 'hooks.json'), (o) => Boolean(o[NAME]), (o, c) => { o[NAME] = Object.fromEntries(['SessionStart', 'PreInvocation', 'Stop'].map((e) => [e, [{ type: 'command', command: line(c, id), timeout: 5 }]])); }, (o) => { delete o[NAME]; })]];
    case 'gemini': return [['mcp', inMcp(at('.gemini', 'settings.json'))], ['hooks', inHooks(at('.gemini', 'settings.json'), id, ['SessionStart', 'BeforeAgent', 'AfterAgent', 'Notification', 'SessionEnd'], 5000)]];
    default: return [];
  }
}
const parse = (t) => { if (t == null || !t.trim()) return {}; const o = JSON.parse(t); if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('not an object'); return o; };

export function linked(id, { home = os.homedir() } = {}) {
  const out = { mcp: false, hooks: id === 'claude' ? null : false };
  for (const [what, p] of parts(id, home)) { const t = read(p.file); try { out[what] = p.kind === 'toml' ? p.get(t || '') : p.get(parse(t)); } catch { out[what] = false; } }
  return out;
}

// What would change, as text, without changing it.
export function plan(id, { home = os.homedir(), cmd = command() } = {}) {
  return parts(id, home).map(([what, p]) => {
    const t = read(p.file); let has; try { has = p.kind === 'toml' ? p.get(t || '') : p.get(parse(t)); } catch { return { what, file: p.file, bad: true }; }
    let add; if (p.kind === 'toml') add = p.text(cmd); else { const o = {}; p.put(o, cmd); add = JSON.stringify(o, null, 2); } return { what, file: p.file, exists: t != null, has, add };
  });
}

const backup = (file) => { if (fs.existsSync(file) && !fs.existsSync(`${file}.localdeck.bak`)) fs.copyFileSync(file, `${file}.localdeck.bak`); };
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true }); const old = read(file); backup(file);
  const tmp = `${file}.${process.pid}.tmp`; const mode = old != null ? fs.statSync(file).mode : 0o600; fs.writeFileSync(tmp, text, { mode }); fs.renameSync(tmp, file);
}
function edit(p, fn) {
  const t = read(p.file); if (p.kind === 'toml') return write(p.file, fn(t || '')); const o = parse(t); fn(o); const indent = t?.match(/^(\s+)"/m)?.[1] || '  '; write(p.file, `${JSON.stringify(o, null, indent)}\n`);
}

// Claude Code rewrites its own settings while it runs, so it is asked to make
// the change itself when its program is here.
export async function link(id, { home = os.homedir(), cmd = command(), exec = null, found = null } = {}) {
  const done = [];
  for (const [what, p] of parts(id, home)) {
    try {
      if (id === 'claude' && found && exec) { backup(p.file); if (linked(id, { home }).mcp) await exec(found.file, [...found.pre, 'mcp', 'remove', '--scope', 'user', NAME], { timeout: 20000 }); const r = await exec(found.file, [...found.pre, 'mcp', 'add', '--scope', 'user', NAME, '--', cmd.node, ...cmd.args(['mcp'])], { timeout: 20000 }); if (!r.ok) throw new Error(String(r.stderr || r.error).trim().slice(0, 300)); }
      else if (p.kind === 'toml') { if (!p.get(read(p.file) || '')) edit(p, (t) => `${t}${t && !t.endsWith('\n') ? '\n' : ''}${t ? '\n' : ''}${p.text(cmd)}`); } else edit(p, (o) => p.put(o, cmd));
      done.push(what);
    } catch (e) { return { ok: false, done, message: e instanceof SyntaxError ? `${p.file} is not plain JSON, so LocalDeck leaves it alone` : e.message }; }
  }
  return { ok: done.length > 0, done };
}
export async function unlink(id, { home = os.homedir(), exec = null, found = null } = {}) {
  for (const [, p] of parts(id, home)) {
    const t = read(p.file); if (t == null) continue;
    try {
      if (id === 'claude' && found && exec) { if (!linked(id, { home }).mcp) continue; const r = await exec(found.file, [...found.pre, 'mcp', 'remove', '--scope', 'user', NAME], { timeout: 20000 }); if (!r.ok) throw new Error(String(r.stderr || r.error).trim().slice(0, 300)); }
      else if (p.kind === 'toml') { if (t.includes(OPEN)) edit(p, (x) => x.replace(new RegExp(`\\n?${OPEN}[\\s\\S]*?${CLOSE}\\n?`), '')); else if (p.get(t)) return { ok: false, message: `${p.file} has a LocalDeck entry that was written by hand; remove it there` }; }
      else if (p.get(parse(t))) edit(p, p.drop);
    } catch (e) { return { ok: false, message: e instanceof SyntaxError ? `${p.file} is not plain JSON, so LocalDeck leaves it alone` : e.message }; }
  }
  return { ok: true };
}

// `localdeck hook <tool>`: pass one event on. It never holds the tool up,
// never prints anything but an empty answer, and never fails.
export async function runHook(config, id, { input = process.stdin, out = process.stdout, fetchImpl = fetch } = {}) {
  let t = ''; try { for await (const d of input) { t += d; if (t.length > 2e6) break; } } catch { /* nothing to read */ }
  try {
    const b = JSON.parse(t); const keep = {}; for (const k of ['session_id', 'sessionId', 'conversationId', 'cwd', 'workspaceRoot', 'workspacePaths', 'hook_event_name', 'hookEventName', 'notification_type', 'notificationType', 'transcript_path', 'transcriptPath']) if (b[k] !== undefined) keep[k] = b[k]; // where, what state and which file; not what was said
    const host = ['0.0.0.0', '::'].includes(config.server.host) ? '127.0.0.1' : config.server.host;
    await fetchImpl(`http://${host.includes(':') ? `[${host}]` : host}:${config.server.port}/api/agents/hook/${encodeURIComponent(id)}`, { method: 'POST', headers: { authorization: `Bearer ${config.auth.token}`, 'x-localdeck': '1', 'x-localdeck-client': 'hook', 'content-type': 'application/json' }, body: JSON.stringify(keep), signal: AbortSignal.timeout(1500) });
  } catch { /* LocalDeck is off: the tool carries on */ }
  out.write('{}\n');
}
