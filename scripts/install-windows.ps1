<#
.SYNOPSIS
  Install LocalDeck on Windows: config, autostart at logon, optional tailnet access.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Tailscale
  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Uninstall

  -OpenAtLogon also opens the LocalDeck window when you sign in, as soon as it answers.
  -Tailscale publishes the dashboard to your own tailnet only (tailscale serve, never Funnel).
  To pause it, disable the task (Disable-ScheduledTask LocalDeck): a stopped one is started again within 5 minutes.
  Nothing here needs administrator rights: the task runs as you, at logon.
#>
param(
  [string]$TaskName = 'LocalDeck',
  [switch]$Tailscale,
  [switch]$NoStart,
  [switch]$OpenAtLogon,
  [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stateDir = Join-Path $root '.state'
$log = Join-Path $stateDir 'autostart.log'
$config = Join-Path $root 'config.local.json'
# Started by hand before? Then its settings and login token are in the home folder, and LocalDeck goes on using them.
$first = Join-Path $env:USERPROFILE '.localdeck\config.json'
if (-not (Test-Path $config) -and (Test-Path $first)) { $config = $first }
$openLnk = Join-Path ([Environment]::GetFolderPath('Startup')) "$TaskName window.lnk"

function Say($m) { Write-Host "[localdeck] $m" }

# Stopping the task ends the PowerShell wrapper but not its node child, so end that too.
function Stop-LocalDeck {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'localdeck\.js"?\s+serve' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Uninstall) {
  if (Test-Path -LiteralPath $openLnk) { Remove-Item -LiteralPath $openLnk; Say 'the window no longer opens at logon' }
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-LocalDeck
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Say "removed scheduled task $TaskName"
  } else { Say "no scheduled task $TaskName" }
  Say 'config.local.json and .state were left in place. If you published it with tailscale serve, run: tailscale serve --https=<port> off'
  return
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js 20+ is required (https://nodejs.org).' }
$ver = [int](((& $node --version) -replace '^v', '').Split('.')[0])
if ($ver -lt 20) { throw "Node.js 20+ is required; found $ver." }

Push-Location $root
try {
  if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Say 'installing optional packages (Anthropic SDK for the assistant)'
    & npm install --omit=dev --no-fund --no-audit | Out-Null
  }
  if (-not (Test-Path $config)) {
    Say 'writing config.local.json (edit it to describe your services)'
    & $node bin\localdeck.js init --config $config
  }
  $cfg = Get-Content -Raw -Encoding UTF8 $config | ConvertFrom-Json
  $port = if ($cfg.server -and $cfg.server.port) { [int]$cfg.server.port } else { 8800 }
} finally { Pop-Location }

New-Item -ItemType Directory -Force $stateDir | Out-Null

# A hidden PowerShell loop keeps the server running and restarts it 30 s after any exit.
$q = { param($s) "'" + ($s -replace "'", "''") + "'" }
$cmd = '& ' + (& $q $node) + ' bin\localdeck.js serve'
# conhost --headless: "-WindowStyle Hidden" alone still leaves a window open where Windows
# Terminal is the default, and closing that window ends what runs in it. Ending the task ends
# only the conhost, so the loop watches it and goes with it.
$watch = @'
$h = Get-Process -Id (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId -ErrorAction SilentlyContinue; if ($h.ProcessName -eq 'conhost') { $ps = [PowerShell]::Create(); [void]$ps.AddScript('param($h) try { $h.WaitForExit(); [Diagnostics.Process]::GetCurrentProcess().Kill() } catch { }').AddArgument($h); [void]$ps.BeginInvoke() }; 
'@
$tpl = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Set-Location -LiteralPath __CWD__; function W($m){ $m | Out-File -LiteralPath __LOG__ -Append -Encoding utf8 }; while($true){ W (''==== '' + (Get-Date -Format s) + '' start''); try { & { __CMD__ } *>&1 | ForEach-Object { W ([string]$_) } } catch { W (''error: '' + $_) }; W ''exited; retry in 30 s''; Start-Sleep 30 }'
$body = $watch.Trim() + $tpl.Replace('__CWD__', (& $q $root)).Replace('__LOG__', (& $q $log)).Replace('__CMD__', $cmd)
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($body))
$action = New-ScheduledTaskAction -Execute '%SystemRoot%\System32\conhost.exe' -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $enc"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"; $trigger.Delay = 'PT5S'
# If the task is ever ended from outside, the loop above goes with it. A second trigger
# starts it again within 5 minutes; while it runs, IgnoreNew makes that a no-op.
$keep = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Stop-LocalDeck
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($trigger, $keep) -Settings $settings -Description 'LocalDeck dashboard (starts at logon)' | Out-Null
Say "scheduled task $TaskName registered (at logon, checked every 5 minutes, log $log)"

if ($OpenAtLogon) {
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($openLnk)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $s.Arguments = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'open-window.ps1')`" -Port $port"
  $s.WorkingDirectory = $root; $ico = Join-Path $stateDir 'localdeck.ico'; if (Test-Path -LiteralPath $ico) { $s.IconLocation = $ico }
  $s.Save(); Say 'the LocalDeck window opens at logon'
}

if (-not $NoStart) {
  Start-ScheduledTask -TaskName $TaskName
  $ok = $false
  foreach ($i in 1..20) {
    Start-Sleep 1
    try { Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { }
  }
  if ($ok) { Say "running on http://127.0.0.1:$port" } else { Say "not answering yet; see $log" }
}

if ($Tailscale) {
  $ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
  if (-not $ts) { $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
  if (-not (Test-Path $ts)) { throw 'tailscale not found' }
  if ($port -eq 443) { throw 'refusing to take port 443; pick another server.port' }
  $status = & $ts serve status 2>$null | Out-String
  if ($status -match ":$port\b") { Say "tailscale serve already has :$port; leaving it alone" }
  else {
    & $ts serve --bg --https=$port "http://127.0.0.1:$port" | Out-Null
    Say "published to your tailnet only: https://<this-machine>.<tailnet>.ts.net:$port (not Funnel)"
  }
}

Say "login token: run 'node bin\localdeck.js token' in $root"
