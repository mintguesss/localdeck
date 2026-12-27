// Everything in the computer pages that touches the real machine, behind one
// object so tests and the demo can swap it. Scripts are fixed text; values
// travel as environment variables, never as part of a command line.
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { powershell, powershellJson, run, isWindows } from '../util/exec.js';
import { scanNode, finish, parseScanLine, MIN_DIR, MIN_FILE } from './disk.js';

const isMac = process.platform === 'darwin';
const arr = (v) => (v == null ? [] : [].concat(v));

// ---------- disk scan (Windows) ----------
// FindFirstFileEx returns sizes with the listing, so nothing has to be opened.
// Links and mounted folders are not followed; files that live only in the cloud count as 0.
const SCAN = String.raw`
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class LdScan {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct FD { public uint A; public uint C0, C1, L0, L1, W0, W1; public uint SH, SL, R0, R1; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string N; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 14)] public string S; }
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr FindFirstFileExW(string p, int lvl, out FD d, int op, IntPtr f, int flags);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool FindNextFileW(IntPtr h, out FD d);
  [DllImport("kernel32")] static extern bool FindClose(IntPtr h);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern uint GetCompressedFileSizeW(string p, out uint high);
  static long minD, minF, files, dirs, denied, online, bytes; static int tick; static TextWriter o; static Dictionary<string, long[]> ext = new Dictionary<string, long[]>();
  static long Ms(uint lo, uint hi) { long t = ((long)hi << 32) | lo; return t <= 0 ? 0 : t / 10000 - 11644473600000L; }
  static long Walk(string dir, bool root, out long count, out long newest) {
    count = 0; newest = 0; long size = 0; FD d; string pre = dir.EndsWith("\\") ? dir : dir + "\\";
    IntPtr h = FindFirstFileExW("\\\\?\\" + pre + "*", 1, out d, 0, IntPtr.Zero, 2);
    if (h == new IntPtr(-1)) { denied++; return 0; }
    dirs++;
    try { do {
      if (d.N == "." || d.N == "..") continue;
      bool link = (d.A & 0x400) != 0 && (d.R0 == 0xA0000003 || d.R0 == 0xA000000C);
      string full = pre + d.N;
      if ((d.A & 0x10) != 0) { if (link) continue; long c, n; size += Walk(full, false, out c, out n); count += c; if (n > newest) newest = n; }
      else {
        long s = ((long)d.SH << 32) | d.SL;
        if (link) s = 0; else if ((d.A & 0x401000) != 0) { online += s; s = 0; }
        else if ((d.A & 0xA00) != 0) { uint hi; uint lo = GetCompressedFileSizeW("\\\\?\\" + full, out hi); if (lo != 0xFFFFFFFF || Marshal.GetLastWin32Error() == 0) s = ((long)hi << 32) | lo; }
        long m = Ms(d.W0, d.W1); if (m > newest) newest = m;
        size += s; bytes += s; count++; files++;
        int i = d.N.LastIndexOf('.'); string e = i > 0 && d.N.Length - i <= 12 ? d.N.Substring(i).ToLowerInvariant() : ""; long[] k; if (!ext.TryGetValue(e, out k)) { k = new long[2]; ext[e] = k; } k[0] += s; k[1]++;
        if (s >= minF) o.WriteLine("F\t" + s + "\t" + m + "\t" + full);
        if (Environment.TickCount - tick > 700) { tick = Environment.TickCount; o.WriteLine("P\t" + files + "\t" + bytes + "\t" + dir); o.Flush(); }
      }
    } while (FindNextFileW(h, out d)); } finally { FindClose(h); }
    if (size >= minD || root) o.WriteLine("D\t" + size + "\t" + count + "\t" + newest + "\t" + dir);
    return size;
  }
  public static void Run(string root, long md, long mf) {
    minD = md; minF = mf; o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false), 65536); int t = Environment.TickCount; tick = t; long c, n;
    long total = Walk(root, true, out c, out n);
    foreach (var k in ext) o.WriteLine("E\t" + k.Value[0] + "\t" + k.Value[1] + "\t" + k.Key);
    o.WriteLine("S\t" + total + "\t" + files + "\t" + dirs + "\t" + denied + "\t" + online + "\t" + (Environment.TickCount - t)); o.Flush();
  }
}
'@
try { (Get-Process -Id $PID).PriorityClass = 'BelowNormal' } catch { }
[LdScan]::Run($env:LD_ARG_root, [long]$env:LD_ARG_minDir, [long]$env:LD_ARG_minFile)
`;

function scanWindows(root, { minDir = MIN_DIR, minFile = MIN_FILE, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(SCAN, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LD_ARG_root: root, LD_ARG_minDir: String(minDir), LD_ARG_minFile: String(minFile) } });
    const acc = { root, nodes: [], big: [], kinds: {}, total: null }; let buf = ''; let err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { parseScanLine(buf.slice(0, i).replace(/\r$/, ''), acc, onProgress); buf = buf.slice(i + 1); } });
    child.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
    signal?.addEventListener('abort', () => child.kill());
    child.on('error', reject);
    child.on('exit', () => (acc.total == null ? reject(new Error(signal?.aborted ? 'cancelled' : `scan failed ${err.replace(/<[^>]+>|#< CLIXML/g, ' ').trim().slice(0, 200)}`)) : resolve(finish(acc))));
  });
}

// ---------- recycle bin ----------
// SHFileOperation with "allow undo". Something larger than the bin would be
// destroyed without a word, so binInfo() is checked before this is ever called.
const SHELL_TYPE = String.raw`
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class LdShell {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct OP { public IntPtr h; public uint f; public string from; public string to; public ushort flags; public bool aborted; public IntPtr map; public string title; }
  [StructLayout(LayoutKind.Sequential)] struct BIN { public int cb; public long size; public long items; }
  [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHFileOperationW(ref OP op);
  [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBinW(string root, ref BIN b);
  [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBinW(IntPtr h, string root, uint flags);
  public static int Trash(string p) { OP o = new OP(); o.f = 3; o.from = p + "\0\0"; o.flags = 0x40 | 0x10 | 0x4 | 0x400; int r = SHFileOperationW(ref o); return r != 0 ? r : (o.aborted ? -1 : 0); }
  public static long[] Info(string root) { BIN b = new BIN(); b.cb = Marshal.SizeOf(typeof(BIN)); int r = SHQueryRecycleBinW(root, ref b); return r == 0 ? new long[] { b.size, b.items } : new long[] { 0, 0 }; }
  public static int Empty(string root) { return SHEmptyRecycleBinW(IntPtr.Zero, root, 7); }
}
'@
`;
const TRASH = SHELL_TYPE + String.raw`
$out = @(foreach ($p in @($env:LD_ARG_paths | ConvertFrom-Json)) { $c = [LdShell]::Trash($p); [pscustomobject]@{ path = $p; code = $c; gone = -not (Test-Path -LiteralPath $p) } })
ConvertTo-Json -InputObject $out -Compress
`;
const BIN_INFO = SHELL_TYPE + String.raw`
$out = @(Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' } | ForEach-Object {
  $g = [regex]::Match([string]$_.UniqueId, '\{[0-9a-f-]+\}').Value; $i = [LdShell]::Info("$($_.DriveLetter):\")
  $k = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$g" -ErrorAction SilentlyContinue
  [pscustomobject]@{ drive = [string]$_.DriveLetter; bytes = $i[0]; items = $i[1]; maxMB = $k.MaxCapacity; bypass = ($k.NukeOnDelete -eq 1); sizeGB = [math]::Round($_.Size / 1GB) }
})
ConvertTo-Json -InputObject $out -Compress
`;
const BIN_EMPTY = SHELL_TYPE + String.raw`$r = [LdShell]::Empty("$($env:LD_ARG_drive):\"); ConvertTo-Json @{ code = $r } -Compress`;

// ---------- health ----------
const HEALTH = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$since = (Get-Date).AddDays(-7)
function Ev($h) { @(Get-WinEvent -FilterHashtable $h -MaxEvents 200) }
$os = Get-CimInstance Win32_OperatingSystem
$disks = @(Get-PhysicalDisk | ForEach-Object { $r = $_ | Get-StorageReliabilityCounter; [pscustomobject]@{ id = [string]$_.DeviceId; name = $_.FriendlyName; media = [string]$_.MediaType; health = [string]$_.HealthStatus; temp = $r.Temperature; wear = $r.Wear; hours = $r.PowerOnHours } })
$letters = @(Get-Partition | Where-Object DriveLetter | ForEach-Object { [pscustomobject]@{ letter = [string]$_.DriveLetter; disk = [string]$_.DiskNumber } })
$upd = Ev @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WindowsUpdateClient'; Id = 20; StartTime = $since }
$ev = [pscustomobject]@{
  diskErrors = (Ev @{ LogName = 'System'; ProviderName = 'disk', 'Ntfs', 'Microsoft-Windows-Ntfs'; Id = 7, 51, 55, 153; StartTime = $since }).Count
  bugchecks = (Ev @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WER-SystemErrorReporting'; Id = 1001; StartTime = $since }).Count
  hardware = (Ev @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WHEA-Logger'; Level = 1, 2; StartTime = $since }).Count
  badShutdowns = (Ev @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Power'; Id = 41; StartTime = $since }).Count
  updateFailures = $upd.Count; updateNames = @($upd | ForEach-Object { [string]$_.Properties[1].Value } | Select-Object -Unique)
}
$crashes = @(Ev @{ LogName = 'Application'; ProviderName = 'Application Error'; Id = 1000; StartTime = $since } | ForEach-Object { [string]$_.Properties[0].Value } | Group-Object | Sort-Object Count -Descending | ForEach-Object { [pscustomobject]@{ name = $_.Name; count = $_.Count } })
$okCodes = 0, 267008, 267009, 267010, 267011, 267014, 2147946720
$bad = @(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and $_.State -ne 'Disabled' } | ForEach-Object { $i = $_ | Get-ScheduledTaskInfo; if ($i.LastTaskResult -notin $okCodes) { [pscustomobject]@{ name = $_.TaskName; code = ('0x{0:X}' -f $i.LastTaskResult); at = $(if ($i.LastRunTime) { $i.LastRunTime.ToString('o') }) } } })
$mp = Get-MpComputerStatus; $av = $null; if ($mp -and $mp.AMRunningMode -ne 'Not running') { $av = [pscustomobject]@{ realtime = $mp.RealTimeProtectionEnabled; signatureAgeDays = [int]$mp.AntivirusSignatureAge } }
if ($av -and $av.realtime -eq $false) { $other = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | Where-Object { $_.displayName -notmatch 'Defender' }); if ($other.Count) { $av = $null } }
[pscustomobject]@{ disks = $disks; letters = $letters; events = $ev; crashes = $crashes; failedTasks = $bad; antivirus = $av
  firewallOff = @(Get-NetFirewallProfile | Where-Object { $_.Enabled -eq $false -or [string]$_.Enabled -eq 'False' } | ForEach-Object Name)
  uptimeDays = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalDays, 1)
  pendingReboot = ((Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired') -or (Test-Path 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending'))
} | ConvertTo-Json -Depth 5 -Compress
`;
async function healthPosix() {
  const up = os.uptime() / 86400; const raw = { disks: [], letters: [], events: {}, crashes: [], failedTasks: [], uptimeDays: Math.round(up * 10) / 10, pendingReboot: fs.existsSync('/var/run/reboot-required') };
  if (!isMac) { const r = await run('systemctl', ['--failed', '--no-legend', '--plain'], { timeout: 8000 }); if (r.ok) raw.failedTasks = r.stdout.split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean).map((name) => ({ name })); }
  return raw;
}

// ---------- a few seconds of measuring, for "why is it slow" ----------
const SAMPLE = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$a = @{}; Get-Process | ForEach-Object { if ($_.TotalProcessorTime) { $a[$_.Id] = $_.TotalProcessorTime.TotalMilliseconds } }
$t = [Diagnostics.Stopwatch]::StartNew(); $busy = @(); $pages = @(); $speed = @(); $cpu = @()
1..3 | ForEach-Object {
  Start-Sleep -Milliseconds 700
  $d = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'"; $busy += [math]::Min(100, [double]$d.PercentDiskTime)
  $pages += [double](Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory).PagesInputPersec
  $c = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation -Filter "Name='_Total'"; $speed += [double]$c.PercentProcessorPerformance; $cpu += [double]$c.PercentProcessorTime
}
$ms = $t.ElapsedMilliseconds; $n = [Environment]::ProcessorCount
$top = @(Get-Process | Where-Object { $a.ContainsKey($_.Id) -and $_.TotalProcessorTime } | ForEach-Object { [pscustomobject]@{ pid = $_.Id; pct = [math]::Round(($_.TotalProcessorTime.TotalMilliseconds - $a[$_.Id]) / $ms / $n * 100, 1) } } | Where-Object pct -ge 0.5 | Sort-Object pct -Descending | Select-Object -First 25)
$os = Get-CimInstance Win32_OperatingSystem; $commit = $os.TotalVirtualMemorySize - $os.FreeVirtualMemory
$plan = [string](powercfg /getactivescheme)
[pscustomobject]@{ cpuPct = [math]::Round(($cpu | Measure-Object -Average).Average); procs = $top; diskBusyPct = [math]::Round(($busy | Measure-Object -Average).Average); pagesPerSec = [math]::Round(($pages | Measure-Object -Average).Average)
  cpuSpeedPct = [math]::Round(($speed | Measure-Object -Average).Average); memFreeMB = [math]::Round($os.FreePhysicalMemory / 1KB); memTotalMB = [math]::Round($os.TotalVisibleMemorySize / 1KB); commitPct = [math]::Round($commit / $os.TotalVirtualMemorySize * 100)
  uptimeDays = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalDays, 1); powerSaver = ($plan -match 'a1841308-3541-4fab-bc81-f71556f20b4a') } | ConvertTo-Json -Depth 4 -Compress
`;
async function samplePosix() {
  const r = await run('ps', ['-axo', 'pid=,pcpu='], { timeout: 8000 }); const n = os.cpus().length || 1;
  const procs = r.stdout.split('\n').map((l) => l.trim().split(/\s+/)).filter((c) => c.length === 2).map(([pid, p]) => ({ pid: Number(pid), pct: Math.round(Number(p) / n * 10) / 10 })).filter((x) => x.pct >= 0.5).sort((a, b) => b.pct - a.pct).slice(0, 25);
  return { cpuPct: Math.min(100, Math.round(os.loadavg()[0] / n * 100)), procs, memFreeMB: await freeMB(), memTotalMB: Math.round(os.totalmem() / 1048576), commitPct: 0, uptimeDays: os.uptime() / 86400 };
}
// On Linux "free" excludes the disk cache, which is really available.
export async function freeMB() {
  try { const m = (await fsp.readFile('/proc/meminfo', 'utf8')).match(/MemAvailable:\s+(\d+)/); if (m) return Math.round(Number(m[1]) / 1024); } catch { /* not Linux */ }
  return Math.round(os.freemem() / 1048576);
}

// ---------- programs that start with the computer ----------
// The same switch Task Manager uses (StartupApproved): the entry itself is never deleted.
const STARTUP = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$out = @()
function State($key, $name) { $v = (Get-ItemProperty $key).$name; if ($v -is [byte[]] -and $v.Length) { return ($v[0] % 2) -eq 0 }; return $true }
$ap = 'Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'
foreach ($r in @(@('HKCU:\Software\Microsoft\Windows\CurrentVersion\Run', "HKCU:\$ap\Run", 'user'), @('HKLM:\Software\Microsoft\Windows\CurrentVersion\Run', "HKLM:\$ap\Run", 'machine'), @('HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run', "HKLM:\$ap\Run32", 'machine32'))) {
  $k = Get-Item $r[0]; if (-not $k) { continue }
  foreach ($n in $k.GetValueNames()) { if ($n) { $out += [pscustomobject]@{ source = $r[2]; name = $n; command = [string]$k.GetValue($n); enabled = (State $r[1] $n) } } }
}
$sh = New-Object -ComObject WScript.Shell; $dir = [Environment]::GetFolderPath('Startup')
foreach ($f in @(@($dir, 'folder', $true), @((Join-Path $dir 'LocalDeck-disabled'), 'folder', $false), @([Environment]::GetFolderPath('CommonStartup'), 'folder-all', $true))) {
  Get-ChildItem $f[0] -File | Where-Object Name -ne 'desktop.ini' | ForEach-Object { $cmd = $_.FullName; if ($_.Extension -eq '.lnk') { $l = $sh.CreateShortcut($_.FullName); $cmd = (('"' + $l.TargetPath + '" ' + $l.Arguments).Trim()) }
    $on = $f[2]; if ($on) { $on = State $(if ($f[1] -eq 'folder') { "HKCU:\$ap\StartupFolder" } else { "HKLM:\$ap\StartupFolder" }) $_.Name }
    $out += [pscustomobject]@{ source = $f[1]; name = $_.Name; command = $cmd; enabled = $on; moved = (-not $f[2]) } }
}
Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' -and ($_.Triggers | Where-Object { $_.CimClass.CimClassName -in 'MSFT_TaskLogonTrigger', 'MSFT_TaskBootTrigger' }) } | ForEach-Object {
  $a = @($_.Actions)[0]; $out += [pscustomobject]@{ source = 'task'; name = $_.TaskName; path = $_.TaskPath; command = ("$($a.Execute) $($a.Arguments)").Trim(); enabled = ([string]$_.State -ne 'Disabled') }
}
# what the program calls itself, its picture, and whether it is still there; not for the ones that only run a script
Add-Type -AssemblyName System.Drawing
function Pic($p) { $i = [System.Drawing.Icon]::ExtractAssociatedIcon($p); if ($i) { $s = New-Object IO.MemoryStream; $i.ToBitmap().Save($s, [System.Drawing.Imaging.ImageFormat]::Png); if ($s.Length -lt 12000) { [Convert]::ToBase64String($s.ToArray()) } } }
$none = Pic (Join-Path $env:SystemRoot 'System32\where.exe') # what Windows shows for a program without one
foreach ($o in $out) {
  $x = [Environment]::ExpandEnvironmentVariables([string]$o.command); $x = $(if ($x -match '^"([^"]+)"') { $Matches[1] } elseif ($x -match '^(.+?\.exe)\b') { $Matches[1] } else { '' })
  if ($x -notmatch '^[A-Za-z]:\\' -or $x -match '\\(wscript|cscript|powershell|pwsh|cmd|rundll32|node|pythonw?|pyw?|conhost)\.exe$') { continue }
  $f = Get-Item -LiteralPath $x; if (-not $f) { $o | Add-Member gone $true; continue }
  $o | Add-Member desc ([string]$f.VersionInfo.FileDescription).Trim(); $o | Add-Member product ([string]$f.VersionInfo.ProductName).Trim()
  $i = Pic $x; if ($i -and $i -ne $none) { $o | Add-Member icon ('data:image/png;base64,' + $i) }
}
ConvertTo-Json -InputObject @($out) -Compress
`;
const STARTUP_SET = String.raw`
$ErrorActionPreference = 'Stop'
$ap = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'; $on = $env:LD_ARG_on -eq '1'; $n = $env:LD_ARG_name
if ($env:LD_ARG_source -eq 'task') { if ($on) { Enable-ScheduledTask -TaskName $n -TaskPath $env:LD_ARG_path | Out-Null } else { Disable-ScheduledTask -TaskName $n -TaskPath $env:LD_ARG_path | Out-Null }; 'ok'; exit }
$key = $(if ($env:LD_ARG_source -eq 'user') { "$ap\Run" } else { "$ap\StartupFolder" }); if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
$b = New-Object byte[] 12; if ($on) { $b[0] = 2 } else { $b[0] = 3; [BitConverter]::GetBytes((Get-Date).ToFileTime()).CopyTo($b, 4) }
New-ItemProperty -Path $key -Name $n -Value $b -PropertyType Binary -Force | Out-Null; 'ok'
`;
const xdg = () => path.join(os.homedir(), '.config', 'autostart');
async function startupPosix() {
  const out = [];
  if (isMac) { const d = path.join(os.homedir(), 'Library', 'LaunchAgents'); for (const f of await fsp.readdir(d).catch(() => [])) out.push({ source: 'launchd', name: f.replace(/\.plist$/, ''), command: path.join(d, f), enabled: !f.endsWith('.disabled') }); return out; }
  for (const f of (await fsp.readdir(xdg()).catch(() => [])).filter((x) => x.endsWith('.desktop'))) { const t = await fsp.readFile(path.join(xdg(), f), 'utf8').catch(() => ''); out.push({ source: 'xdg', name: f, title: t.match(/^Name=(.+)$/m)?.[1], command: t.match(/^Exec=(.+)$/m)?.[1] || '', enabled: !/^Hidden=true/mi.test(t) && !/^X-GNOME-Autostart-enabled=false/mi.test(t) }); }
  return out;
}

// ---------- updates ----------
// Columns are aligned by display width, names may hold spaces and headers are
// translated, so each row is read from the right: source, new, old, id.
export function parseWinget(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^(.+?)\s+([^\s]+)\s+((?:[<>]\s)?[^\s]+)\s+([^\s]+)\s+(winget|msstore)\s*$/);
    if (m && /\d/.test(m[4])) out.push({ name: m[1].trim(), id: m[2], from: m[3], to: m[4], source: m[5] });
  }
  return out;
}
export function parseApt(text) { return String(text).split('\n').map((l) => l.match(/^([^/\s]+)\/\S+\s+(\S+)\s+\S+\s+\[[^\]]*?(\S+)\]$/)).filter(Boolean).map((m) => ({ id: m[1], name: m[1], from: m[3], to: m[2], source: 'apt' })); }
async function updatesList() {
  if (isWindows) {
    const r = await powershell('winget upgrade --accept-source-agreements --disable-interactivity', { timeout: 120000 });
    const items = parseWinget(r.stdout); if (!items.length && !r.ok && !r.stdout) return { ok: false, error: 'winget is not available', items: [] };
    return { ok: true, items, canInstall: true };
  }
  if (isMac) { const r = await run('brew', ['outdated', '--json=v2'], { timeout: 120000 }); try { const j = JSON.parse(r.stdout); return { ok: true, canInstall: true, items: [...j.formulae, ...j.casks].map((x) => ({ id: x.name, name: x.name, from: arr(x.installed_versions)[0], to: x.current_version, source: 'brew' })) }; } catch { return { ok: false, error: 'Homebrew is not available', items: [] }; } }
  const r = await run('apt', ['list', '--upgradable'], { timeout: 60000, env: { LANG: 'C' } }); return r.ok ? { ok: true, canInstall: false, command: 'sudo apt upgrade', items: parseApt(r.stdout) } : { ok: false, error: 'apt is not available', items: [] };
}
async function updateOne(item) {
  const r = isWindows ? await run('winget', ['upgrade', '--id', item.id, '--exact', '--source', item.source, '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'], { timeout: 20 * 60000 })
    : await run('brew', ['upgrade', item.id], { timeout: 20 * 60000 });
  const last = (r.stdout || r.stderr).trim().split(/\r?\n/).filter((l) => l.trim() && !/[█▒]/.test(l)).pop() || '';
  return { ok: r.ok, message: last.trim().slice(0, 200) };
}

// ---------- power ----------
const SLEEP = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)";
async function power(action, sec = 0) {
  const res = (r) => ({ ok: r.ok, message: r.ok ? 'ok' : (r.stderr || r.error || 'failed').trim().split(/\r?\n/)[0] });
  if (isWindows) {
    if (action === 'lock') return res(await run('rundll32.exe', ['user32.dll,LockWorkStation']));
    if (action === 'sleep') return res(await powershell(SLEEP, { timeout: 60000 }));
    if (action === 'restart' || action === 'shutdown') return res(await run('shutdown.exe', [action === 'restart' ? '/r' : '/s', '/t', String(sec), '/c', 'LocalDeck']));
    if (action === 'cancel') return res(await run('shutdown.exe', ['/a']));
  } else if (isMac) {
    if (action === 'lock') return res(await run('pmset', ['displaysleepnow'])); if (action === 'sleep') return res(await run('pmset', ['sleepnow']));
    if (action === 'restart' || action === 'shutdown') return res(await run('osascript', ['-e', `tell application "System Events" to ${action === 'restart' ? 'restart' : 'shut down'}`]));
  } else {
    if (action === 'lock') return res(await run('loginctl', ['lock-session'])); if (action === 'sleep') return res(await run('systemctl', ['suspend']));
    if (action === 'restart' || action === 'shutdown') return res(await run('systemctl', [action === 'restart' ? 'reboot' : 'poweroff']));
  }
  return { ok: false, message: `cannot ${action} here` };
}
// Holds sleep off for as long as the helper lives; it ends with LocalDeck.
const AWAKE = "Add-Type -Name P -Namespace Ld -MemberDefinition '[DllImport(\"kernel32\")] public static extern uint SetThreadExecutionState(uint f);'; [void][Ld.P]::SetThreadExecutionState([uint32]'0x80000001'); while ([Console]::In.ReadLine() -ne $null) { }";
// lost(why) is called when the helper goes away on its own: not installed, or
// the system doesn't let it.
function stayAwake(lost = () => {}) {
  const o = { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] }; let over = false; let err = ''; const gone = (why) => { if (!over) { over = true; lost(String(why || '').trim().split(/\r?\n/)[0].slice(0, 200)); } };
  const c = isWindows ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(AWAKE, 'utf16le').toString('base64')], o) : isMac ? spawn('caffeinate', ['-i', '-w', String(process.pid)], o) : spawn('systemd-inhibit', ['--what=sleep:idle', '--who=LocalDeck', '--why=work in progress', 'cat'], o);
  c.stderr?.on('data', (d) => { err = (err + d).slice(-1000); }); c.on('error', (e) => gone(e.message)); c.on('close', () => gone(err)); c.stdin?.on('error', () => {}); return () => { over = true; try { c.stdin.end(); } catch { /* gone */ } c.kill(); };
}

export function wakePacket(mac) {
  const hex = String(mac || '').replace(/[^0-9a-f]/gi, ''); if (hex.length !== 12) return null;
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(Buffer.from(hex, 'hex'))]);
}
function wake(mac) {
  const p = wakePacket(mac); if (!p) return Promise.resolve({ ok: false, message: 'bad MAC address' });
  return new Promise((resolve) => { const s = dgram.createSocket('udp4'); s.on('error', (e) => { s.close(); resolve({ ok: false, message: e.message }); }); s.bind(() => { s.setBroadcast(true); s.send(p, 9, '255.255.255.255', (e) => { s.close(); resolve({ ok: !e, message: e ? e.message : 'sent' }); }); }); });
}

export const realSys = {
  home: os.homedir(), platform: process.platform, env: process.env,
  drives: (disks) => (isWindows ? disks.map((d) => `${d.name}:\\`) : [...new Set(['/', os.homedir()])].slice(0, 1).concat(disks.map((d) => d.name).filter((n) => n.startsWith('/') && n !== '/'))),
  scan: (root, o = {}) => (isWindows ? scanWindows(root, o) : scanNode(root, { ...o, cancelled: () => o.signal?.aborted })),
  async binInfo() {
    if (!isWindows) return [];
    const r = await powershellJson(BIN_INFO, { timeout: 30000 }); return r.ok ? arr(r.data) : null;
  },
  async trash(paths) {
    if (isWindows) { const r = await powershellJson(TRASH, { args: { paths }, timeout: 10 * 60000 }); return r.ok ? arr(r.data) : paths.map((p) => ({ path: p, code: r.error, gone: false })); }
    const out = [];
    for (const p of paths) {
      let r;
      if (isMac) { const to = path.join(os.homedir(), '.Trash', `${path.basename(p)} ${Date.now()}`); r = await fsp.rename(p, to).then(() => ({ ok: true }), (e) => ({ ok: false, error: e.message })); } else r = await run('gio', ['trash', '--', p], { timeout: 120000 });
      out.push({ path: p, code: r.ok ? 0 : r.stderr || r.error, gone: !fs.existsSync(p) });
    }
    return out;
  },
  async emptyBin(drive) { const r = await powershellJson(BIN_EMPTY, { args: { drive }, timeout: 10 * 60000 }); return { ok: r.ok && (r.data.code === 0 || r.data.code === -2147418113), message: r.ok ? `code ${r.data.code}` : r.error }; },
  remove: (p) => fsp.rm(p, { recursive: true, force: false }),
  async health() { if (!isWindows) return healthPosix(); const r = await powershellJson(HEALTH, { timeout: 120000 }); if (!r.ok) throw new Error(r.error); const d = r.data; for (const k of ['disks', 'letters', 'crashes', 'failedTasks', 'firewallOff']) d[k] = arr(d[k]); if (d.events) d.events.updateNames = arr(d.events.updateNames); return d; },
  async sample() { if (!isWindows) return samplePosix(); const r = await powershellJson(SAMPLE, { timeout: 60000 }); if (!r.ok) throw new Error(r.error); r.data.procs = arr(r.data.procs); return r.data; },
  async startup() { if (!isWindows) return startupPosix(); const r = await powershellJson(STARTUP, { timeout: 60000 }); if (!r.ok) throw new Error(r.error); return arr(r.data); },
  async setStartup(e, on) {
    if (isWindows) {
      if (e.moved) { const { startupFolder } = await import('../platform/windows.js'); const r = await startupFolder.setEnabled(e.name, on); return { ok: r.ok, message: r.ok ? 'ok' : r.stderr.trim().split(/\r?\n/)[0] }; }
      const r = await powershell(STARTUP_SET, { args: { source: e.source, name: e.name, path: e.path || '\\', on: on ? '1' : '0' } }); return { ok: r.ok && /ok/.test(r.stdout), message: r.ok ? 'ok' : (r.stderr || r.error).replace(/<[^>]+>|#< CLIXML|_x000D__x000A_/g, ' ').trim().slice(0, 160) };
    }
    if (e.source !== 'xdg') return { ok: false, message: 'change this one in System Settings' };
    const f = path.join(xdg(), path.basename(e.name)); const t = (await fsp.readFile(f, 'utf8')).replace(/^(Hidden|X-GNOME-Autostart-enabled)=.*\n?/gmi, ''); await fsp.writeFile(f, on ? t : `${t.trimEnd()}\nHidden=true\n`); return { ok: true, message: 'ok' };
  },
  updates: updatesList, update: updateOne, power, stayAwake, wake,
  // a laptop, that is
  async battery() {
    if (isWindows) { const r = await powershell("@(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue).Count", { timeout: 20000 }); return r.ok ? Number(r.stdout.trim()) > 0 : null; }
    if (isMac) { const r = await run('pmset', ['-g', 'batt']); return r.ok ? /InternalBattery/.test(r.stdout) : null; }
    try { return fs.readdirSync('/sys/class/power_supply').some((n) => /^BAT/i.test(n)); } catch { return null; }
  },
  async end(pid, force) { if (!isWindows) return run('kill', [force ? '-KILL' : '-TERM', String(pid)]); return run('taskkill.exe', ['/PID', String(pid), ...(force ? ['/T', '/F'] : [])], { timeout: 15000 }); },
  alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
