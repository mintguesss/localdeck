// The AI coding tools LocalDeck can hand work to: Claude Code, Codex (GPT),
// Grok, Antigravity and Gemini CLI. Each entry knows where the program lives,
// how to ask it something without a terminal, how to keep it from changing
// anything, and how to read its answer. LocalDeck starts the program the owner
// installed and signed in to; it never handles the sign-in itself.
//
// Written against the vendors' documentation of December 2026:
//   code.claude.com/docs/en/cli-reference, learn.chatgpt.com/docs/non-interactive-mode,
//   docs.x.ai/build/cli/headless-scripting, antigravity.google/docs/cli/headless,
//   geminicli.com/docs/cli/headless
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from '../util/exec.js';

const str = (v, n = 160) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Files with secrets stay closed, whatever the task says.
const SECRET_FILES = ['.env', '.env.*', '**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/secrets.json', '**/credentials*.json'];
const TESTS = ['npm test', 'npm test *', 'npm run test', 'npm run test *', 'npm run lint', 'npm run lint *', 'npm run build', 'node --test', 'node --test *', 'pytest', 'pytest *', 'python -m pytest *', 'cargo test', 'cargo test *', 'go test *', 'dotnet test *'];
// Nobody is there to confirm a deletion, so there is none.
const DELETES = [...['rm', 'rmdir', 'del', 'rd', 'shred', 'git clean', 'git reset --hard', 'git push --force', 'git push -f'].map((c) => `Bash(${c} *)`), 'Bash(git reset --hard)', ...['Remove-Item', 'ri', 'rm', 'rmdir', 'del', 'rd', 'erase', 'Clear-Content', 'git clean', 'git reset --hard', 'git push --force', 'git push -f'].map((c) => `PowerShell(${c} *)`)];

// What one step looks like on the page: a kind (for the icon and the wording)
// and the thing it was done to.
const KIND = { read: /^(read|read_file|view_file|cat|notebookread)$/i, look: /^(glob|grep|list_dir|ls|search|list_directory|glob_files|grep_search|search_file_content|find_by_name|view_code_item)$/i, edit: /^(edit|write|multiedit|search_replace|write_file|replace|write_to_file|replace_file_content|multi_replace_file_content|apply_patch|file_change|notebookedit)$/i, run: /^(bash|powershell|run_terminal_cmd|run_shell_command|run_command|shell|command_execution)$/i };
export function step(tool, input = {}) {
  const kind = Object.keys(KIND).find((k) => KIND[k].test(tool)) || 'other'; const i = input && typeof input === 'object' ? input : {};
  const file = i.file_path || i.path || i.absolute_path || i.AbsolutePath || i.TargetFile || i.notebook_path || i.dir_path || i.DirectoryPath; const cmd = i.command || i.CommandLine;
  return { type: 'step', kind, tool: str(tool, 60), what: kind === 'run' ? str(Array.isArray(cmd) ? cmd.join(' ') : cmd) : kind === 'look' ? str(i.pattern || i.query || i.Query || i.glob_pattern || file || '') : str(file, 300) };
}

export const AGENTS = [
  {
    id: 'claude', name: 'Claude Code', by: 'Anthropic', bin: 'claude', npm: '@anthropic-ai/claude-code', models: ['opus', 'sonnet', 'haiku'], hardRead: true, tests: true,
    places: (h) => [path.join(h, '.local', 'bin', 'claude')],
    more: (h) => editorCopies(h, /^anthropic\.claude-code-/, ['resources', 'native-binary', 'claude']),
    install: { win32: 'irm https://claude.ai/install.ps1 | iex', other: 'curl -fsSL https://claude.ai/install.sh | bash' }, login: 'claude auth login', docs: 'https://code.claude.com/docs/en/setup',
    async signedIn(f, exec) { const r = await exec(f.file, [...f.pre, 'auth', 'status'], { timeout: 15000 }); try { return Boolean(JSON.parse(r.stdout).loggedIn); } catch { return r.ok; } },
    args({ mode, mcp, model, turns, session, tests, once }) {
      const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(turns)];
      if (model) a.push('--model', model); if (mode === 'text' || once) a.push('--no-session-persistence'); else if (session) a.push('--session-id', session);
      // only LocalDeck's own look-up tools come along, not every connector the owner has
      a.push('--strict-mcp-config'); const allow = []; if (mcp && mode !== 'change') { a.push('--mcp-config', JSON.stringify({ mcpServers: { localdeck: mcp } })); allow.push(...LOOKUPS.map((t) => `mcp__localdeck__${t}`)); }
      a.push('--tools', mode === 'text' ? '' : mode === 'look' ? 'Read,Grep,Glob' : tests ? 'Read,Grep,Glob,Edit,Write,Bash' : 'Read,Grep,Glob,Edit,Write');
      a.push('--permission-mode', mode === 'change' ? 'acceptEdits' : 'dontAsk'); if (mode === 'change' && tests) allow.push(...TESTS.map((c) => `Bash(${c})`));
      if (allow.length) a.push('--allowedTools', ...allow); a.push('--disallowedTools', ...SECRET_FILES.flatMap((s) => [`Read(${s})`, `Edit(${s})`]));
      return { args: a, stdin: 'text' };
    },
    parse(e) {
      if (e.type === 'system' && e.subtype === 'init') return [{ type: 'session', id: e.session_id, model: e.model }];
      if (e.type === 'assistant') return (e.message?.content || []).map((b) => (b.type === 'text' ? { type: 'text', text: b.text } : b.type === 'tool_use' ? step(b.name.replace(/^mcp__localdeck__/, ''), b.input) : null)).filter(Boolean);
      if (e.type === 'rate_limit_event') return [{ type: 'quota', info: e.rate_limit_info }];
      if (e.type === 'result') { const cut = e.subtype === 'error_max_turns'; return [e.is_error && !cut ? { type: 'error', message: str(e.result || e.errors?.[0] || e.subtype, 400) } : { type: 'final', text: e.result || '', cut }]; }
      return [];
    },
    // one more turn in a conversation that exists: with everything it had, and
    // nobody there to be asked, so whatever would ask is refused
    copies: true,
    carry({ resume, fork, can, turns, session, model }) {
      const a = ['-p', '--output-format', 'stream-json', '--verbose', '--max-turns', String(turns), ...(resume ? ['--resume', resume, ...(fork ? ['--fork-session'] : [])] : ['--session-id', session])]; if (model) a.push('--model', model);
      a.push('--permission-mode', can === 'look' ? 'dontAsk' : can === 'auto' ? 'auto' : 'acceptEdits'); if (can !== 'look') a.push('--allowedTools', ...TESTS.flatMap((c) => [`Bash(${c})`, `PowerShell(${c})`]));
      a.push('--disallowedTools', ...(can === 'look' ? ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell'] : DELETES), ...SECRET_FILES.flatMap((s) => [`Read(${s})`, `Edit(${s})`])); return { args: a, stdin: 'text' };
    },
    resume: (id) => `claude --resume ${id}`,
  },
  {
    id: 'codex', name: 'Codex', by: 'OpenAI (GPT)', bin: 'codex', npm: '@openai/codex', models: [], hardRead: true, tests: false,
    places: (h, env) => [path.join(h, '.codex', 'bin', 'codex'), path.join(h, '.local', 'bin', 'codex'), ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex'), path.join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin', 'codex')] : [])],
    more: (h) => editorCopies(h, /^openai\.chatgpt-/, ['bin', process.platform === 'win32' ? 'windows-x86_64' : process.platform === 'darwin' ? 'macos-aarch64' : 'linux-x86_64', 'codex']),
    install: { win32: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', other: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' }, login: 'codex login', docs: 'https://developers.openai.com/codex/cli',
    async signedIn(f, exec) { return (await exec(f.file, [...f.pre, 'login', 'status'], { timeout: 15000 })).ok; },
    // the sandbox is what keeps it from writing; commands run inside it too
    args({ mode, model, cwd, once }) { return { args: ['exec', '--json', ...(mode === 'text' || once ? ['--ephemeral'] : []), '--skip-git-repo-check', '--sandbox', mode === 'change' ? 'workspace-write' : 'read-only', '-C', cwd, ...(model ? ['-m', model] : []), '-'], stdin: 'text' }; },
    parse(e) {
      if (e.type === 'thread.started') return [{ type: 'session', id: e.thread_id }];
      const i = e.item || {};
      if (e.type === 'item.completed' && i.type === 'agent_message') return [{ type: 'text', text: i.text }];
      if (e.type === 'item.started' && i.type === 'command_execution') return [step('command_execution', { command: i.command })];
      if (e.type === 'item.completed' && i.type === 'file_change') return (i.changes || [{}]).map((c) => step('file_change', { path: c.path }));
      if (e.type === 'item.started' && i.type === 'mcp_tool_call') return [step(i.tool || 'mcp')];
      if (e.type === 'turn.failed') return [{ type: 'error', message: str(e.error?.message, 400) }];
      if (e.type === 'turn.completed') return [{ type: 'final', text: '' }];
      return [];
    },
    // a copy of a conversation: `codex exec fork`, since August 2026
    copies: true,
    carry({ resume, fork, can, cwd, model }) { return { args: ['exec', '--json', '--skip-git-repo-check', '--sandbox', can === 'look' ? 'read-only' : 'workspace-write', '-C', cwd, ...(model ? ['-m', model] : []), ...(fork ? ['--ephemeral'] : []), ...(resume ? [fork ? 'fork' : 'resume', resume] : []), '-'], stdin: 'text' }; },
    resume: (id) => `codex resume ${id}`,
  },
  {
    id: 'grok', name: 'Grok Build', by: 'xAI (Grok)', bin: 'grok', models: [], hardRead: true, tests: true,
    places: (h) => [path.join(h, '.grok', 'bin', 'grok'), path.join(h, '.local', 'bin', 'grok')],
    install: { win32: 'irm https://x.ai/cli/unified/install.ps1 | iex', other: 'curl -fsSL https://x.ai/cli/unified/install.sh | bash' }, login: 'grok login', docs: 'https://docs.x.ai/build/overview',
    signedIn: async (f, exec, { home, env }) => (env.XAI_API_KEY || fs.existsSync(path.join(home, '.grok', 'auth.json')) ? true : null),
    args({ mode, model, cwd, turns, promptFile, tests }) {
      const a = ['--prompt-file', promptFile, '--output-format', 'streaming-json', '--no-auto-update', '--cwd', cwd, '--max-turns', String(turns), '--deny', 'MCPTool', ...SECRET_FILES.flatMap((s) => ['--deny', `Read(${s})`])]; if (model) a.push('-m', model);
      if (mode === 'change') a.push('--permission-mode', 'acceptEdits', '--disallowed-tools', tests ? 'web_search,web_fetch,Agent' : 'run_terminal_cmd,web_search,web_fetch,Agent', ...(tests ? TESTS.flatMap((c) => ['--allow', `Bash(${c})`]) : []));
      else a.push('--permission-mode', 'dontAsk', '--tools', mode === 'text' ? 'list_dir' : 'read_file,grep,list_dir', '--disallowed-tools', 'Agent');
      return { args: a, stdin: null };
    },
    parse(e) {
      if (e.type === 'text') return [{ type: 'delta', text: e.data }];
      if (e.type === 'tool_call') return [step(e.toolName || e.title || '', e.rawInput)];
      if (e.type === 'usage') return [{ type: 'break' }];
      if (e.type === 'error') return [{ type: 'error', message: str(e.message, 400) }];
      if (e.type === 'max_turns_reached') return [{ type: 'cut' }];
      if (e.type === 'end') return [{ type: 'session', id: e.sessionId }, { type: 'final', text: '', cut: e.stopReason === 'max_turn_requests' }];
      return [];
    },
    copies: true, again: (id, fork) => ['--resume', id, ...(fork ? ['--fork-session'] : [])], resume: (id) => `grok --resume ${id}`,
  },
  {
    // Google moved personal accounts from Gemini CLI to this one in June 2026
    id: 'antigravity', name: 'Antigravity CLI', by: 'Google (Gemini)', bin: 'agy', models: [], hardRead: false, tests: false,
    places: (h, env) => [path.join(h, '.local', 'bin', 'agy'), ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, 'agy', 'bin', 'agy'), path.join(env.LOCALAPPDATA, 'Programs', 'agy', 'agy')] : [])],
    install: { win32: 'irm https://antigravity.google/cli/install.ps1 | iex', other: 'curl -fsSL https://antigravity.google/cli/install.sh | bash' }, login: 'agy', docs: 'https://antigravity.google/docs/cli/headless',
    signedIn: async () => null,
    args({ mode, model, prompt, minutes }) { return { args: ['-p', prompt, '--output-format', 'stream-json', `--mode=${mode === 'change' ? 'accept-edits' : 'plan'}`, '--print-timeout', `${minutes}m`, '--sandbox', ...(model ? ['--model', model] : [])], stdin: null }; },
    parse(e) {
      if (e.event === 'init') return [{ type: 'session', id: e.conversation_id }]; const s = e.step_update;
      if (s?.step_type === 'tool' && s.state === 'DONE') return [step(s.tool_info?.name || s.tool_name || '', s.tool_info?.parameters)];
      if (s?.text_delta) return [{ type: 'delta', text: s.text_delta }, ...(s.state === 'DONE' ? [{ type: 'break' }] : [])];
      if (e.event === 'result') return [e.result?.status === 'SUCCESS' || e.result?.status === 'WAITING' ? { type: 'final', text: e.result.response || '' } : { type: 'error', message: str(e.result?.error || e.result?.status, 400) }];
      return [];
    },
    again: (id) => ['--conversation', id], resume: (id) => `agy --conversation ${id}`,
  },
  {
    id: 'gemini', name: 'Gemini CLI', by: 'Google (Gemini)', bin: 'gemini', npm: '@google/gemini-cli', models: [], hardRead: true, tests: false,
    places: () => [], install: { win32: 'npm install -g @google/gemini-cli', other: 'npm install -g @google/gemini-cli' }, login: 'gemini', docs: 'https://geminicli.com/docs/', note: 'gemini_cli_note',
    signedIn: async (f, exec, { home, env }) => (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || fs.existsSync(path.join(home, '.gemini', 'oauth_creds.json')) ? true : null),
    args({ mode, model }) { return { args: ['--output-format', 'stream-json', '--skip-trust', '--approval-mode', mode === 'change' ? 'auto_edit' : 'plan', ...(model ? ['--model', model] : []), '-p', 'Do the task described above.'], stdin: 'text' }; },
    parse(e) {
      if (e.type === 'init') return [{ type: 'session', id: e.session_id }];
      if (e.type === 'message' && e.role === 'assistant') return [e.delta ? { type: 'delta', text: e.content } : { type: 'text', text: e.content }];
      if (e.type === 'tool_use') return [{ type: 'break' }, step(e.tool_name, e.parameters)];
      if (e.type === 'result') return [e.status === 'error' ? { type: 'error', message: str(e.error?.message, 400) } : { type: 'final', text: '' }];
      return [];
    },
    again: (id) => ['--resume', id], resume: (id) => `gemini --resume ${id}`,
  },
];
// flags for carrying a conversation on (or, without one, for starting it)
export const carryArgs = (agent, o) => { if (agent.carry) return agent.carry(o); const p = agent.args({ ...o, mode: o.can === 'look' ? 'look' : 'change', tests: agent.tests }); return { ...p, args: [...p.args, ...(o.resume ? agent.again(o.resume, o.fork) : [])] }; };
export const agentOf = (id) => AGENTS.find((a) => a.id === id) || null;
// LocalDeck's own read-only tools (src/mcp/server.js)
export const LOOKUPS = ['localdeck_status', 'localdeck_gpu', 'localdeck_service_log', 'localdeck_projects', 'localdeck_maintenance', 'localdeck_computer', 'localdeck_todos'];

// ---------- where is it? ----------
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
// Editors ship the same program inside their extension; the newest one counts.
function editorCopies(home, re, tail) {
  const out = [];
  for (const d of ['.vscode', '.cursor', '.windsurf', '.vscode-insiders']) { const base = path.join(home, d, 'extensions'); let l = []; try { l = fs.readdirSync(base).filter((n) => re.test(n)); } catch { continue; } const ver = (n) => (n.match(/(\d+)\.(\d+)\.(\d+)/) || []).slice(1).reduce((a, x) => a * 100000 + Number(x), 0); for (const n of l.sort((a, b) => ver(b) - ver(a))) out.push(path.join(base, n, ...tail)); }
  return out;
}
// An npm install leaves a .cmd file, which only a shell can start: run its script with node instead.
function npmProgram(dir, pkg) {
  const root = path.join(dir, 'node_modules', ...pkg.split('/')); let j; try { j = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { return null; }
  const rel = typeof j.bin === 'string' ? j.bin : Object.values(j.bin || {})[0]; const f = rel && path.join(root, rel); if (!f || !isFile(f)) return null;
  return /\.exe$/i.test(f) ? { file: f, pre: [] } : { file: process.execPath, pre: [f] };
}
export function locate(agent, { home = os.homedir(), env = process.env, platform = process.platform } = {}) {
  const win = platform === 'win32'; const exe = (f) => (win ? `${f}.exe` : f); const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter((d) => path.isAbsolute(d));
  for (const d of dirs) { const f = path.join(d, exe(agent.bin)); if (isFile(f)) return { file: f, pre: [], from: 'path' }; if (win && agent.npm && isFile(path.join(d, `${agent.bin}.cmd`))) { const n = npmProgram(d, agent.npm); if (n) return { ...n, from: 'path' }; } }
  for (const f of agent.places(home, env)) if (isFile(exe(f))) return { file: exe(f), pre: [], from: 'home' };
  if (win && agent.npm && env.APPDATA) { const n = npmProgram(path.join(env.APPDATA, 'npm'), agent.npm); if (n) return { ...n, from: 'home' }; }
  for (const f of agent.more?.(home, env) || []) if (isFile(exe(f))) return { file: exe(f), pre: [], from: 'editor' };
  return null;
}

// Which tools are here, their version and whether someone is signed in. Asking
// starts each program for a moment, so the answer is kept for a while.
export class Toolbox {
  constructor({ home = os.homedir(), env = process.env, exec = run, keepMs = 600000 } = {}) { this.home = home; this.env = env; this.exec = exec; this.keepMs = keepMs; this.at = 0; this.list = []; this.busy = null; }
  find(id) { const a = agentOf(id); return a ? locate(a, { home: this.home, env: this.env }) : null; }
  async look({ force = false } = {}) {
    if (this.busy) return this.busy; if (!force && this.list.length && Date.now() - this.at < this.keepMs) return this.list;
    let soon = false; this.busy = Promise.all(AGENTS.map(async (a) => {
      const f = this.find(a.id); const row = { id: a.id, name: a.name, by: a.by, found: Boolean(f), from: f?.from || null, version: null, signedIn: null, models: a.models, tests: a.tests, install: process.platform === 'win32' ? a.install.win32 : a.install.other, login: a.login, docs: a.docs, note: a.note || null };
      // stopped before it answered, on a busy computer: that is no "no", so what was known stays
      let cut = false; const ask = async (...x) => { const r = await this.exec(...x); if (r?.killed) cut = true; return r; };
      if (f) { const [v, s] = await Promise.all([this.exec(f.file, [...f.pre, '--version'], { timeout: 15000 }).catch(() => null), a.signedIn(f, ask, { home: this.home, env: this.env }).catch(() => null)]); row.version = v?.stdout?.match(/\d+\.\d+[\w.-]*/)?.[0] || null; row.signedIn = cut ? this.list.find((x) => x.id === a.id)?.signedIn ?? null : s; if (cut) soon = true; }
      return row;
    })).then((l) => { this.list = l; this.at = Date.now() - (soon ? this.keepMs - 30000 : 0); this.busy = null; return l; }, (e) => { this.busy = null; throw e; });
    return this.busy;
  }
  usable(id) { const t = this.list.find((x) => x.id === id); return Boolean(t?.found && t.signedIn !== false); }
}
