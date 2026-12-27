// Run external programs without a shell. Every caller passes an argument array,
// so nothing from the network ever becomes part of a command line string.
import { execFile, spawn } from 'node:child_process';

export function run(file, args = [], { timeout = 20000, cwd, input, env, envOnly = false } = {}) {
  return new Promise((resolve) => {
    const child = execFile(file, args, {
      timeout, cwd, env: env ? (envOnly ? env : { ...process.env, ...env }) : process.env,
      windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8',
    }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, stdout: stdout || '', stderr: stderr || '', killed: Boolean(err?.killed), error: err ? String(err.message || err) : null });
    });
    if (input != null) { child.stdin.end(input); }
  });
}

// PowerShell 5.1 prints UTF-16 or the ANSI code page unless told otherwise.
const PS_PRELUDE = "$ErrorActionPreference='Continue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8;";

export async function powershell(script, { timeout = 30000, args = {} } = {}) {
  // Arguments travel as environment variables (LD_ARG_*), never spliced into the script.
  const env = {};
  for (const [k, v] of Object.entries(args)) env[`LD_ARG_${k}`] = typeof v === 'string' ? v : JSON.stringify(v);
  const encoded = Buffer.from(PS_PRELUDE + script, 'utf16le').toString('base64');
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { timeout, env });
}

export async function powershellJson(script, opts) {
  const r = await powershell(script, opts);
  const text = r.stdout.trim();
  if (!text) return { ok: false, data: null, error: r.stderr || r.error || 'no output' };
  try { return { ok: true, data: JSON.parse(text) }; } catch (e) {
    return { ok: false, data: null, error: `bad JSON from PowerShell: ${e.message}; stderr: ${r.stderr.slice(0, 400)}` };
  }
}

export function spawnDetached(file, args, { cwd, env } = {}) {
  const child = spawn(file, args, { cwd, env: env ? { ...process.env, ...env } : process.env, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {}); // a missing program shows up as "down", it must not crash LocalDeck
  child.unref();
  return child.pid;
}

export const isWindows = process.platform === 'win32';
