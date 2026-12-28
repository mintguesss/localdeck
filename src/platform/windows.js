// Windows snapshot: one PowerShell call per tick collects processes, listening
// ports, per-process GPU memory (performance counters, because nvidia-smi
// reports N/A per process under WDDM), disks, scheduled tasks and the
// Startup folder.
import { powershellJson, powershell, run } from '../util/exec.js';

const SNAPSHOT = String.raw`
$taskNames = @(); if ($env:LD_ARG_tasks) { $taskNames = $env:LD_ARG_tasks | ConvertFrom-Json }
$procs = @(Get-CimInstance Win32_Process | ForEach-Object {
  $cl = $_.CommandLine; if ($cl -and $cl.Length -gt 600) { $cl = $cl.Substring(0,600) }
  [pscustomobject]@{ pid=[int]$_.ProcessId; ppid=[int]$_.ParentProcessId; name=$_.Name; exe=$_.ExecutablePath; cmd=$cl; wsMB=[math]::Round($_.WorkingSetSize/1MB); cpu=[math]::Round(([double]$_.KernelModeTime+[double]$_.UserModeTime)/1e7,2) }
})
$listen = @()
$gpu = @{}
try {
  $samples = (Get-Counter -Counter '\GPU Process Memory(*)\Dedicated Usage','\GPU Process Memory(*)\Shared Usage' -ErrorAction Stop).CounterSamples
  foreach ($s in $samples) {
    $m = [regex]::Match($s.InstanceName, 'pid_(\d+)'); if (-not $m.Success) { continue }
    $id = $m.Groups[1].Value
    if (-not $gpu.ContainsKey($id)) { $gpu[$id] = @{ dedicatedMB = 0; sharedMB = 0; by = @{} } }
    $lu = [regex]::Match($s.InstanceName, '(luid_0x[0-9a-f]+_0x[0-9a-f]+)').Groups[1].Value
    if ($s.Path -like '*dedicated usage') { $d = [math]::Round($s.CookedValue/1MB); $gpu[$id].dedicatedMB += $d; if ($lu -and $d) { $gpu[$id].by[$lu] = [int]$gpu[$id].by[$lu] + $d } } else { $gpu[$id].sharedMB += [math]::Round($s.CookedValue/1MB) }
  }
} catch { }
$gpuList = @($gpu.GetEnumerator() | Where-Object { $_.Value.dedicatedMB -gt 0 -or $_.Value.sharedMB -gt 64 } | ForEach-Object {
  [pscustomobject]@{ pid=[int]$_.Key; dedicatedMB=$_.Value.dedicatedMB; sharedMB=$_.Value.sharedMB; byLuid=$_.Value.by }
})
# How long each program has kept each part of each card busy, as a running total:
# the difference between two ticks is its share. Reading it takes milliseconds.
$gpuEngines = @(); $gpuEnginesAt = 0
try {
  if (-not $global:ldEngines) { $global:ldEngines = New-Object System.Diagnostics.PerformanceCounterCategory 'GPU Engine' }
  $eng = $global:ldEngines.ReadCategory()['Utilization Percentage']
  $gpuEngines = @(foreach ($i in $eng.Values) { if ($i.RawValue -gt 0) { $gpuEnginesAt = $i.Sample.TimeStamp100nSec; $i.InstanceName + '|' + $i.RawValue } })
} catch { $global:ldEngines = $null }
$gpuAdapters = @(); $gpuUsage = @()
if ($env:LD_ARG_gpuGeneric -eq 'true') {
  $cls = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
  $gpuAdapters = @(Get-ChildItem $cls -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^\d{4}$' } | ForEach-Object {
    $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
    $mem = $p.'HardwareInformation.qwMemorySize'
    if (-not $mem) { $m = $p.'HardwareInformation.MemorySize'; if ($m -is [byte[]]) { $mem = [BitConverter]::ToUInt32($m, 0) } else { $mem = $m } }
    if ($p.DriverDesc) { [pscustomobject]@{ name=[string]$p.DriverDesc; memMB=[math]::Round([double]$mem/1MB) } }
  })
  try {
    $cs = (Get-Counter -Counter '\GPU Adapter Memory(*)\Dedicated Usage','\GPU Engine(*)\Utilization Percentage' -ErrorAction Stop).CounterSamples
    $by = @{}
    foreach ($c in $cs) {
      $m = [regex]::Match($c.InstanceName, '(luid_0x[0-9a-f]+_0x[0-9a-f]+)'); if (-not $m.Success) { continue }
      $l = $m.Groups[1].Value; if (-not $by.ContainsKey($l)) { $by[$l] = @{ ded = 0; eng = @{} } }
      if ($c.Path -like '*dedicated usage') { $by[$l].ded += $c.CookedValue }
      else { $e = [regex]::Match($c.InstanceName, 'engtype_(.+)$').Groups[1].Value; $by[$l].eng[$e] = [double]$by[$l].eng[$e] + $c.CookedValue }
    }
    $gpuUsage = @($by.GetEnumerator() | ForEach-Object { $mx = 0; foreach ($v in $_.Value.eng.Values) { if ($v -gt $mx) { $mx = $v } }; [pscustomobject]@{ luid=$_.Key; dedicatedMB=[math]::Round($_.Value.ded/1MB); utilPct=[math]::Min(100,[math]::Round($mx)) } })
  } catch { }
}
$disks = @(Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Used -ne $null -and ($_.Used + $_.Free) -gt 0 } | ForEach-Object {
  [pscustomobject]@{ name=$_.Name; usedGB=[math]::Round($_.Used/1GB,1); freeGB=[math]::Round($_.Free/1GB,1) }
})
# Bytes through every card that leads out of the house; tunnels run through one of those
$net = @()
try {
  $net = @(foreach ($i in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($i.OperationalStatus -ne 'Up' -or (24,53,131) -contains [int]$i.NetworkInterfaceType -or -not $i.GetIPProperties().GatewayAddresses.Count) { continue }
    $st = $i.GetIPStatistics(); [pscustomobject]@{ id=$i.Id; rx=$st.BytesReceived; tx=$st.BytesSent }
  })
} catch { }
# The Task Scheduler COM API answers in milliseconds; Get-ScheduledTask takes
# about a second per task. The cmdlet stays as the fallback (tasks in subfolders).
$ts = $null; try { $ts = New-Object -ComObject Schedule.Service; $ts.Connect(); $tsRoot = $ts.GetFolder('\') } catch { $ts = $null }
$stateNames = @{ 0='Unknown'; 1='Disabled'; 2='Queued'; 3='Ready'; 4='Running' }
$tasks = @(foreach ($n in $taskNames) {
  $c = $null; if ($ts) { try { $c = $tsRoot.GetTask($n) } catch { $c = $null } }
  if ($c) {
    # same shapes as the cmdlet: unsigned result code, local time with its offset
    $lr = $c.LastRunTime; $lrs = $(if ($lr -and $lr.Year -ge 2000) { ([DateTimeOffset]$lr).ToString('o') } else { $null })
    $res = [uint32]([int64]$c.LastTaskResult -band 0xFFFFFFFFL)
    [pscustomobject]@{ name=$n; exists=$true; state=$stateNames[[int]$c.State]; enabled=($c.Enabled -eq $true); lastResult=$res; lastRun=$lrs }
    continue
  }
  $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
  if (-not $t) { [pscustomobject]@{ name=$n; exists=$false }; continue }
  $i = $t | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
  [pscustomobject]@{ name=$n; exists=$true; state=[string]$t.State; enabled=($t.Settings.Enabled -eq $true); lastResult=$i.LastTaskResult; lastRun=$(if ($i.LastRunTime) { $i.LastRunTime.ToString('o') } else { $null }) }
})
$startupDir = [Environment]::GetFolderPath('Startup')
$sh = New-Object -ComObject WScript.Shell
function Lnk($f, $enabled) { $l = $sh.CreateShortcut($f.FullName); [pscustomobject]@{ file=$f.Name; enabled=$enabled; target=$l.TargetPath; args=$l.Arguments; cwd=$l.WorkingDirectory } }
$startup = @()
$startup += @(Get-ChildItem $startupDir -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { Lnk $_ $true })
$startup += @(Get-ChildItem (Join-Path $startupDir 'LocalDeck-disabled') -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { Lnk $_ $false })
[pscustomobject]@{ at=(Get-Date).ToString('o'); processes=$procs; listen=$listen; gpuProcesses=$gpuList; gpuAdapters=$gpuAdapters; gpuUsage=$gpuUsage; gpuEngines=$gpuEngines; gpuEnginesAt=$gpuEnginesAt; net=$net; disks=$disks; tasks=$tasks; startup=$startup; startupDir=$startupDir } | ConvertTo-Json -Depth 4 -Compress
`;

export async function snapshot({ taskNames = [] } = {}) {
  const r = await powershellJson(SNAPSHOT, { args: { tasks: taskNames }, timeout: 45000 });
  if (!r.ok) return { ok: false, error: r.error };
  return normalize(r.data);
}

function normalize(d) {
  for (const k of ['processes', 'listen', 'gpuProcesses', 'gpuAdapters', 'gpuUsage', 'gpuEngines', 'net', 'disks', 'tasks', 'startup']) d[k] = d[k] ? [].concat(d[k]) : [];
  return { ok: true, ...d };
}

// A long-lived PowerShell process: starting powershell.exe and loading the
// CIM / ScheduledTasks modules costs seconds, so the tick reuses one process.
// Protocol: one JSON request per line in, one JSON reply per line out.
const WORKER = String.raw`
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Continue'
$snapshotScript = [ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:LD_SNAPSHOT)))
while ($true) {
  $line = [Console]::In.ReadLine(); if ($line -eq $null) { break }
  $req = $line | ConvertFrom-Json
  try {
    $env:LD_ARG_tasks = ($req.tasks | ConvertTo-Json -Compress); $env:LD_ARG_gpuGeneric = [string]$req.gpuGeneric
    $data = & $snapshotScript
    [Console]::Out.WriteLine('{"id":' + $req.id + ',"ok":true,"data":' + $data + '}')
  } catch {
    [Console]::Out.WriteLine((@{ id = $req.id; ok = $false; error = [string]$_ } | ConvertTo-Json -Compress))
  }
  [Console]::Out.Flush()
}
`;

export class SnapshotWorker {
  constructor() { this.child = null; this.buf = ''; this.pending = new Map(); this.seq = 0; }
  async ensure() {
    if (this.child && this.child.exitCode === null) return;
    const { spawn } = await import('node:child_process');
    const env = { ...process.env, LD_SNAPSHOT: Buffer.from(SNAPSHOT, 'utf8').toString('base64') };
    const encoded = Buffer.from(WORKER, 'utf16le').toString('base64');
    this.child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      this.buf += chunk;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        const p = this.pending.get(msg.id); if (!p) continue;
        this.pending.delete(msg.id); clearTimeout(p.timer);
        p.resolve(msg.ok ? normalize(msg.data) : { ok: false, error: msg.error });
      }
    });
    this.child.on('exit', () => { for (const p of this.pending.values()) { clearTimeout(p.timer); p.resolve({ ok: false, error: 'worker exited' }); } this.pending.clear(); });
  }
  async snapshot({ taskNames = [], gpuGeneric = false } = {}) {
    await this.ensure();
    const id = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.pending.delete(id); resolve({ ok: false, error: 'snapshot timed out' }); this.stop(); }, 60000);
      this.pending.set(id, { resolve, timer });
      this.child.stdin.write(JSON.stringify({ id, tasks: taskNames, gpuGeneric: gpuGeneric ? 'true' : 'false' }) + '\n');
    });
  }
  stop() { try { this.child?.kill(); } catch { /* already gone */ } this.child = null; }
}

// Who listens and who talks to whom. netstat is ~100 ms; Get-NetTCPConnection is
// ~1.5 s. IPv4 and IPv6 are read apart. A half that fails, or comes back empty
// though it never was, counts as what it said last: otherwise every program
// that listens only there would look as if it had stopped at once.
export class Sockets {
  constructor({ exec = run } = {}) { this.exec = exec; this.last = {}; }
  async half(proto) {
    for (let i = 0; i < 2; i++) {
      const r = await this.exec('netstat.exe', ['-ano', '-p', proto], { timeout: 10000 }); const listen = r.ok ? parseNetstat(r.stdout) : [];
      if (listen.length) return (this.last[proto] = { listen, talks: [...parseTalks(r.stdout), ...parseAway(r.stdout, new Set(listen.map((x) => x.port)))] });
      if (!this.last[proto] && proto !== 'TCP') break; // no IPv6 on this computer
    }
    return { listen: this.last[proto]?.listen || [], talks: [] };
  }
  async read() { const [a, b] = await Promise.all([this.half('TCP'), this.half('TCPv6')]); return { listen: [...a.listen, ...b.listen], talks: [...a.talks, ...b.talks] }; }
}

// Another device connected to a port that is listened on here: { port, away }.
export function parseAway(text, ports) {
  const out = new Set(); const cut = (a) => [a.slice(0, a.lastIndexOf(':')), Number(a.slice(a.lastIndexOf(':') + 1))];
  for (const line of text.split(/\r?\n/)) { const m = line.trim().split(/\s+/); if (m.length < 5 || !/^TCP/i.test(m[0]) || m[3] !== 'ESTABLISHED') continue; const [here, port] = cut(m[1]); const [there] = cut(m[2]); if (here !== there && ports.has(port)) out.add(port); }
  return [...out].map((port) => ({ port, away: true }));
}
// Connections from one program here to a port here: { pid, port }.
export function parseTalks(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().split(/\s+/); if (m.length < 5 || !/^TCP/i.test(m[0]) || m[3] !== 'ESTABLISHED') continue;
    const cut = (a) => [a.slice(0, a.lastIndexOf(':')), Number(a.slice(a.lastIndexOf(':') + 1))]; const [from] = cut(m[1]); const [to, port] = cut(m[2]);
    if (from === to && Number(m[4]) > 4) out.push({ pid: Number(m[4]), port });
  }
  return out;
}

export function parseNetstat(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().split(/\s+/);
    if (m.length < 5 || !/^TCP/i.test(m[0]) || m[3] !== 'LISTENING') continue;
    const local = m[1]; const idx = local.lastIndexOf(':');
    out.push({ addr: local.slice(0, idx).replace(/^\[|\]$/g, ''), port: Number(local.slice(idx + 1)), pid: Number(m[4]) });
  }
  return out;
}

// ---- control primitives (each one is a fixed script; values arrive as env vars) ----
export const scheduledTask = {
  start: (name) => powershell('Start-ScheduledTask -TaskName $env:LD_ARG_name -ErrorAction Stop', { args: { name } }),
  stop: (name) => powershell('Stop-ScheduledTask -TaskName $env:LD_ARG_name -ErrorAction Stop', { args: { name } }),
  enable: (name) => powershell('Enable-ScheduledTask -TaskName $env:LD_ARG_name -ErrorAction Stop | Out-Null', { args: { name } }),
  disable: (name) => powershell('Disable-ScheduledTask -TaskName $env:LD_ARG_name -ErrorAction Stop | Out-Null', { args: { name } }),
};

const STARTUP_MOVE = String.raw`
$dir = [Environment]::GetFolderPath('Startup'); $off = Join-Path $dir 'LocalDeck-disabled'
New-Item -ItemType Directory -Force $off | Out-Null
$file = [IO.Path]::GetFileName($env:LD_ARG_file)
if ($env:LD_ARG_enable -eq '1') { Move-Item (Join-Path $off $file) (Join-Path $dir $file) -ErrorAction Stop }
else { Move-Item (Join-Path $dir $file) (Join-Path $off $file) -ErrorAction Stop }
`;
const STARTUP_RUN = String.raw`
$dir = [Environment]::GetFolderPath('Startup'); $file = [IO.Path]::GetFileName($env:LD_ARG_file)
$p = Join-Path $dir $file; if (-not (Test-Path $p)) { $p = Join-Path (Join-Path $dir 'LocalDeck-disabled') $file }
Invoke-Item -LiteralPath $p -ErrorAction Stop
`;
export const startupFolder = {
  setEnabled: (file, enable) => powershell(STARTUP_MOVE, { args: { file, enable: enable ? '1' : '0' } }),
  run: (file) => powershell(STARTUP_RUN, { args: { file } }),
};

export async function killTree(pid) {
  const { run } = await import('../util/exec.js');
  return run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 });
}

// Wrap a command in a scheduled task that starts at logon and restarts it
// 30 s after it exits, logging to a UTF-8 file (same shape as the tasks this
// tool was first built around).
const ADOPT = String.raw`
$name = $env:LD_ARG_name; $cwd = $env:LD_ARG_cwd; $cmd = $env:LD_ARG_cmd; $log = $env:LD_ARG_log
$q = { param($s) "'" + ($s -replace "'", "''") + "'" }
# conhost --headless: "-WindowStyle Hidden" alone still leaves a window open where Windows
# Terminal is the default, and closing that window ends what runs in it. Ending the task ends
# only the conhost, so the loop watches it and goes with it.
$watch = @'
$h = Get-Process -Id (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId -ErrorAction SilentlyContinue; if ($h.ProcessName -eq 'conhost') { $ps = [PowerShell]::Create(); [void]$ps.AddScript('param($h) try { $h.WaitForExit(); [Diagnostics.Process]::GetCurrentProcess().Kill() } catch { }').AddArgument($h); [void]$ps.BeginInvoke() }; 
'@
$tpl = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Set-Location -LiteralPath __CWD__; function W($m){ $m | Out-File -LiteralPath __LOG__ -Append -Encoding utf8 }; while($true){ W (''==== '' + (Get-Date -Format s) + '' start''); try { & { __CMD__ } *>&1 | ForEach-Object { W ([string]$_) } } catch { W (''error: '' + $_) }; W ''exited; retry in 30 s''; Start-Sleep 30 }'
$body = $watch.Trim() + $tpl.Replace('__CWD__', (& $q $cwd)).Replace('__LOG__', (& $q $log)).Replace('__CMD__', $cmd)
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
$action = New-ScheduledTaskAction -Execute '%SystemRoot%\System32\conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $enc"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"; $trigger.Delay = 'PT30S'
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description 'Created by LocalDeck' -ErrorAction Stop | Out-Null
`;
export function adoptAsScheduledTask({ name, cwd, cmd, log }) {
  return powershell(ADOPT, { args: { name, cwd, cmd, log } });
}
