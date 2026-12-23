// Getting back to a conversation from the dashboard: which link opens it in the
// app it lives in, and for a terminal, bringing that window (and tab) forward.
// From another device the same conversation opens through Claude's own remote
// control, when it is on for that conversation.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { powershell, run, spawnDetached } from '../util/exec.js';
import { agentOf } from './tools.js';

const ID = /^[A-Za-z0-9][\w-]{5,90}$/;
const EDITORS = { code: 'vscode', 'code - insiders': 'vscode-insiders', cursor: 'cursor', windsurf: 'windsurf' };
const base = (n) => String(n || '').split(/[\\/]/).pop().replace(/\.exe$/i, '').toLowerCase();

// how: link (the page opens it), editor (bring the right window first, then the
// link), window (a running terminal), terminal (start one), cmd (copy a command)
export function ways({ ai, key, where, host, bridge, open = true, cwd = '' }) {
  const web = /^session_[A-Za-z0-9]+$/.test(bridge || '') ? `https://claude.ai/code/${bridge}` : null; if (!ID.test(key || '')) return { how: null, app: null, web };
  if (ai !== 'claude') return { how: 'cmd', app: null, web: null, cmd: agentOf(ai)?.resume(key) || null };
  if (where === 'desktop') return { how: 'link', app: /^local_[A-Za-z0-9-]{1,64}$/.test(host || '') ? `claude://code/continue?session=${host}` : `claude://resume?session=${key}`, web };
  if (where === 'VS Code') return { how: 'editor', app: `vscode://anthropic.claude-code/open?session=${key}`, web };
  if (open && ['terminal', 'background'].includes(where)) return { how: where === 'terminal' ? 'window' : 'terminal', app: null, web };
  return open ? { how: null, app: null, web } : { how: cwd ? 'terminal' : 'cmd', app: null, web, cmd: agentOf(ai).resume(key) };
}

// the editor a process runs in, from the process list
export function editorOf(pid, processes = []) {
  const by = new Map(processes.map((p) => [p.pid, p])); let top = null;
  for (let p = by.get(pid), i = 0; p && i < 12; p = by.get(p.ppid), i++) if (EDITORS[base(p.name)] && p.exe) top = { scheme: EDITORS[base(p.name)], exe: p.exe };
  return top;
}

const FOCUS = `
$id=[uint32]$env:LD_ARG_pid
Add-Type -TypeDefinition @"
using System;using System.Text;using System.Runtime.InteropServices;
public static class LdWin{
[DllImport("kernel32.dll")]static extern bool FreeConsole();[DllImport("kernel32.dll")]static extern bool AttachConsole(uint p);[DllImport("kernel32.dll")]static extern IntPtr GetConsoleWindow();
[DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern uint GetConsoleTitleW(StringBuilder s,uint n);[DllImport("kernel32.dll")]static extern uint GetCurrentThreadId();
[DllImport("user32.dll")]static extern IntPtr GetAncestor(IntPtr h,uint f);[DllImport("user32.dll")]static extern bool IsWindowVisible(IntPtr h);[DllImport("user32.dll")]static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")]static extern bool ShowWindow(IntPtr h,int c);[DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")]static extern bool BringWindowToTop(IntPtr h);[DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);[DllImport("user32.dll")]static extern bool AttachThreadInput(uint a,uint b,bool c);
public static string Title="";
public static long Console(uint pid){FreeConsole();if(!AttachConsole(pid))return 0;var h=GetConsoleWindow();var s=new StringBuilder(1024);GetConsoleTitleW(s,1024);Title=s.ToString();FreeConsole();if(h==IntPtr.Zero)return 0;var r=GetAncestor(h,3);if(r!=IntPtr.Zero&&IsWindowVisible(r))return r.ToInt64();return IsWindowVisible(h)?h.ToInt64():0;}
public static bool Front(long w){var h=new IntPtr(w);if(IsIconic(h))ShowWindow(h,9);uint p;var fg=GetWindowThreadProcessId(GetForegroundWindow(),out p);var me=GetCurrentThreadId();bool a=fg!=0&&fg!=me&&AttachThreadInput(me,fg,true);BringWindowToTop(h);SetForegroundWindow(h);if(a)AttachThreadInput(me,fg,false);System.Threading.Thread.Sleep(60);return GetForegroundWindow()==h;}
}
"@
$h=[LdWin]::Console($id);$title=[LdWin]::Title
if(-not $h){$c=$id;for($i=0;$i -lt 12 -and $c;$i++){$g=Get-Process -Id $c -ErrorAction SilentlyContinue;if($g -and $g.MainWindowHandle -ne 0){$h=$g.MainWindowHandle.ToInt64();break};$c=(Get-CimInstance Win32_Process -Filter "ProcessId=$c" -ErrorAction SilentlyContinue).ParentProcessId}}
if(-not $h){[Console]::Out.Write('none');exit}
$front=[LdWin]::Front($h);$tab=''
if($title){try{Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$A=[System.Windows.Automation.AutomationElement];$el=$A::FromHandle([IntPtr]$h);$c=New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty,[System.Windows.Automation.ControlType]::TabItem)
$l=@($el.FindAll([System.Windows.Automation.TreeScope]::Descendants,$c)|Where-Object{$_.Current.Name -eq $title});if($l.Count){$l[0].GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select();$tab='+tab'}}catch{}}
[Console]::Out.Write($(if($front){'front'}else{'shown'})+$tab)`;

// Terminal and iTerm2 know their tabs by the terminal device
const MAC = (tty) => [`tell application "System Events" to set names to name of every process`, `if names contains "iTerm2" then`, `tell application "iTerm2"`, 'repeat with w in windows', 'repeat with t in tabs of w', 'repeat with s in sessions of t', `if tty of s is "${tty}" then`, 'select w', 'select t', 'activate', 'return "front"', 'end if', 'end repeat', 'end repeat', 'end repeat', 'end tell', 'end if',
  'if names contains "Terminal" then', 'tell application "Terminal"', 'repeat with w in windows', 'repeat with t in tabs of w', `if tty of t is "${tty}" then`, 'set selected of t to true', 'set index of w to 1', 'activate', 'return "front"', 'end if', 'end repeat', 'end repeat', 'end tell', 'end if', 'return "none"'];

export async function focusWindow(pid, { platform = process.platform, processes = [], exec = run, ps = powershell } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return { ok: false, code: 'no-window' };
  if (platform === 'win32') { const r = await ps(FOCUS, { args: { pid: String(pid) }, timeout: 15000 }); return /^(front|shown)/.test(r.stdout.trim()) ? { ok: true, message: r.stdout.trim() } : { ok: false, code: 'no-window' }; }
  if (platform === 'darwin') { const tty = (await exec('ps', ['-o', 'tty=', '-p', String(pid)], { timeout: 5000 })).stdout.trim(); if (!/^ttys?\d+$/.test(tty)) return { ok: false, code: 'no-window' }; const r = await exec('osascript', MAC(`/dev/${tty}`).flatMap((l) => ['-e', l]), { timeout: 10000 }); return r.stdout.trim() === 'front' ? { ok: true } : { ok: false, code: 'no-window' }; }
  const l = (await exec('wmctrl', ['-lp'], { timeout: 5000 })).stdout.split('\n').map((x) => x.trim().split(/\s+/)); const by = new Map(processes.map((p) => [p.pid, p]));
  for (let p = by.get(pid), i = 0; p && i < 12; p = by.get(p.ppid), i++) { const w = l.find((x) => Number(x[2]) === p.pid); if (w) return { ok: (await exec('wmctrl', ['-ia', w[0]], { timeout: 5000 })).ok }; }
  return { ok: false, code: 'no-window' };
}

// a new terminal window that carries the conversation on
export function terminalWith(found, args, cwd, platform = process.platform) {
  const l = [found.file, ...found.pre, ...args];
  if (platform === 'win32') return ['powershell.exe', ['-NoLogo', '-NoExit', '-Command', `& ${l.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(' ')}`]];
  const sh = `cd ${quote(cwd)} && ${l.map(quote).join(' ')}`; return platform === 'darwin' ? ['osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(sh)}`, '-e', 'tell application "Terminal" to activate']] : ['x-terminal-emulator', ['-e', 'sh', '-c', sh]];
}
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

// what the server does for one click, on this computer only
export async function openConversation(s, { found = null, processes = [], platform = process.platform, focus = focusWindow, start = spawnDetached, wait = 900 } = {}) {
  const w = ways(s);
  if (w.how === 'link') return { ok: true, url: w.app };
  if (w.how === 'editor') {
    // the link goes to the editor window used last, so the one with this folder comes first
    const e = platform === 'win32' ? editorOf(s.pid, processes) : null; if (e && s.cwd) { start(e.exe, [path.resolve(s.cwd)]); await new Promise((r) => setTimeout(r, wait)); }
    return { ok: true, url: e ? w.app.replace(/^vscode:/, `${e.scheme}:`) : w.app };
  }
  if (w.how === 'window') return focus(s.pid, { platform, processes });
  if (w.how === 'terminal' && found && s.cwd) { const [f, a] = terminalWith(found, s.where === 'background' ? ['attach', s.key] : ['--resume', s.key], s.cwd, platform); const c = spawn(f, a, { cwd: s.cwd, detached: true, stdio: 'ignore', windowsHide: false }); c.on('error', () => {}); c.unref(); return { ok: true }; }
  return { ok: false, code: 'no-window', cmd: w.cmd || agentOf(s.ai)?.resume(s.key) || null };
}
