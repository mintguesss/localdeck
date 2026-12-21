<#
.SYNOPSIS
  LocalDeck tray icon: VRAM and services next to the clock, and a notification
  when a service goes down or a new alert opens. Read-only: it uses the
  read-only token and can't start or stop anything.

.EXAMPLE
  node bin\localdeck.js tray                                   # start it now
  powershell -STA -ExecutionPolicy Bypass -File scripts\tray-windows.ps1 -Install     # also at every logon
  powershell -ExecutionPolicy Bypass -File scripts\tray-windows.ps1 -Uninstall
  powershell -STA -File scripts\tray-windows.ps1 -Url https://pc.tailnet.ts.net:8800 -Key <read token>   # another machine
#>
param(
  [string]$Config,
  [string]$Url,
  [string]$Key,
  [int]$Seconds = 10,
  [switch]$Install,
  [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Config) { $Config = Join-Path $root 'config.local.json' }
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'LocalDeck tray.lnk'

function Stop-Tray {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -match 'tray-windows\.ps1' -and $_.CommandLine -notmatch '-(Un)?[Ii]nstall' -and $_.ProcessId -ne $PID } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Uninstall) {
  Remove-Item $lnk -ErrorAction SilentlyContinue
  Stop-Tray
  Write-Host "[localdeck] tray removed from startup and stopped"
  return
}

$trayArgs = "-NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -Config `"$Config`""
if ($Url) { $trayArgs += " -Url `"$Url`"" }
if ($Key) { $trayArgs += " -Key `"$Key`"" }
if ($Install) {
  $sh = New-Object -ComObject WScript.Shell
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = (Get-Command powershell.exe).Source
  $s.Arguments = $trayArgs
  $s.WindowStyle = 7
  $s.Description = 'LocalDeck tray icon'
  $s.Save()
  Stop-Tray
  Start-Process powershell.exe -ArgumentList $trayArgs -WindowStyle Hidden
  Write-Host "[localdeck] tray starts at logon ($lnk) and is running now"
  return
}

# ---------- one instance ----------
$mutex = New-Object System.Threading.Mutex($false, 'Local\LocalDeckTray')
if (-not $mutex.WaitOne(0)) { return }

# ---------- where to read ----------
if (-not $Url -or -not $Key) {
  if (Test-Path $Config) {
    $cfg = Get-Content -Raw -Encoding UTF8 $Config | ConvertFrom-Json
    $port = 8800; $hostName = '127.0.0.1'
    if ($cfg.server) { if ($cfg.server.port) { $port = [int]$cfg.server.port }; if ($cfg.server.host -and $cfg.server.host -ne '0.0.0.0') { $hostName = $cfg.server.host } }
    if (-not $Url) { $Url = "http://${hostName}:$port" }
    if (-not $Key -and $cfg.auth -and $cfg.auth.readToken) { $Key = [string]$cfg.auth.readToken }
  }
  if (-not $Url) { $Url = 'http://127.0.0.1:8800' }
}
$Url = $Url.TrimEnd('/')
$api = "$Url/api/widget"; if ($Key) { $api += "?key=$([uri]::EscapeDataString($Key))" }

$zh = [Globalization.CultureInfo]::CurrentUICulture.Name -like 'zh*'
$T = if ($zh) {
  @{ open = '開啟 LocalDeck'; refresh = '重新整理'; quit = '結束'; vram = '顯存'; svc = '服務'; alerts = '警報'; offline = 'LocalDeck：連不上'; down = '服務停止'; alert = '新警報'; back = '恢復運作' }
} else {
  @{ open = 'Open LocalDeck'; refresh = 'Refresh'; quit = 'Quit'; vram = 'VRAM'; svc = 'Services'; alerts = 'Alerts'; offline = 'LocalDeck: unreachable'; down = 'Service down'; alert = 'New alert'; back = 'Back up' }
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace LocalDeck -Name Native -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool DestroyIcon(System.IntPtr h);'

# ---------- icon: two status bars and a VRAM gauge ----------
function New-TrayIcon([string]$status, [int]$pct) {
  $colors = @{ ok = @(167, 139, 250); warn = @(251, 179, 21); bad = @(220, 60, 61); off = @(110, 104, 132) }
  $c = $colors[$status]; if (-not $c) { $c = $colors.off }
  $main = [System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2])
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)
  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 10, 40))
  $g.FillRectangle($bg, 1, 1, 30, 30)
  $b1 = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150, $c[0], $c[1], $c[2]))
  $b2 = New-Object System.Drawing.SolidBrush $main
  $g.FillRectangle($b1, 5, 17, 6, 11)
  $g.FillRectangle($b2, 13, 9, 6, 19)
  # gauge: outline plus fill = VRAM in use
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(200, 236, 228, 255)), 1
  $g.DrawRectangle($pen, 21, 4, 7, 24)
  $h = [Math]::Max(1, [Math]::Min(23, [int](23 * $pct / 100)))
  $fill = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 232, 121, 249))
  $g.FillRectangle($fill, 22, 28 - $h, 6, $h)
  $g.Dispose(); $bg.Dispose(); $b1.Dispose(); $b2.Dispose(); $pen.Dispose(); $fill.Dispose()
  $hIcon = $bmp.GetHicon(); $bmp.Dispose()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon).Clone()
  [void][LocalDeck.Native]::DestroyIcon($hIcon)
  return $icon
}

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = New-TrayIcon 'off' 0
$tray.Text = 'LocalDeck'
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add($T.open); $miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miRefresh = $menu.Items.Add($T.refresh)
[void]$menu.Items.Add('-')
$miQuit = $menu.Items.Add($T.quit)
$tray.ContextMenuStrip = $menu

$state = @{ key = ''; down = @(); alerts = @(); first = $true }
function Update-Tray {
  try {
    $d = Invoke-RestMethod -Uri $api -TimeoutSec 4 -UseBasicParsing
  } catch {
    if ($state.key -ne 'off') { $old = $tray.Icon; $tray.Icon = New-TrayIcon 'off' 0; if ($old) { $old.Dispose() }; $state.key = 'off' }
    $tray.Text = $T.offline
    return
  }
  $pct = if ($d.vramPct -ne $null) { [int]$d.vramPct } else { 0 }
  $key = "$($d.status)/$([int]($pct / 5))"
  if ($key -ne $state.key) { $old = $tray.Icon; $tray.Icon = New-TrayIcon ([string]$d.status) $pct; if ($old) { $old.Dispose() }; $state.key = $key }
  $vram = if ($d.vramTotalMB) { '{0} {1:N1}/{2:N1} GB' -f $T.vram, ($d.vramUsedMB / 1024), ($d.vramTotalMB / 1024) } else { '' }
  $text = "LocalDeck $($d.host)`n$vram`n$($T.svc) $($d.services) · $($T.alerts) $($d.alerts)"
  if ($text.Length -gt 63) { $text = $text.Substring(0, 63) }
  $tray.Text = $text
  $down = @($d.down); $alerts = @($d.alertTitles)
  if (-not $state.first) {
    $newDown = @($down | Where-Object { $_ -and $state.down -notcontains $_ })
    $backUp = @($state.down | Where-Object { $_ -and $down -notcontains $_ })
    $newAlerts = @($alerts | Where-Object { $_ -and $state.alerts -notcontains $_ })
    if ($newDown.Count) { $tray.ShowBalloonTip(8000, $T.down, ($newDown -join ', '), [System.Windows.Forms.ToolTipIcon]::Warning) }
    elseif ($newAlerts.Count) { $tray.ShowBalloonTip(6000, $T.alert, ($newAlerts -join "`n"), [System.Windows.Forms.ToolTipIcon]::Info) }
    elseif ($backUp.Count) { $tray.ShowBalloonTip(4000, $T.back, ($backUp -join ', '), [System.Windows.Forms.ToolTipIcon]::Info) }
  }
  $state.down = $down; $state.alerts = $alerts; $state.first = $false
}

$openUi = { Start-Process $Url }
$tray.add_DoubleClick($openUi)
$tray.add_BalloonTipClicked($openUi)
$miOpen.add_Click($openUi)
$miRefresh.add_Click({ Update-Tray })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = [Math]::Max(3, $Seconds) * 1000
$timer.add_Tick({ Update-Tray })
$ctx = New-Object System.Windows.Forms.ApplicationContext
$miQuit.add_Click({ $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); $ctx.ExitThread() })

Update-Tray
$timer.Start()
[System.Windows.Forms.Application]::Run($ctx)
$mutex.ReleaseMutex()
