# Opens LocalDeck in a window of its own, once it answers. Used at logon (install-windows.ps1 -OpenAtLogon).
param([int]$Port = 8800, [int]$WaitSec = 180)
$end = (Get-Date).AddSeconds($WaitSec); $ok = $false
while (-not $ok -and (Get-Date) -lt $end) {
  try { $ok = (Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2).ok } catch { }
  if (-not $ok) { Start-Sleep -Milliseconds 1000 }
}
if (-not $ok) { exit 1 }
$url = "http://localhost:$Port/"
$browser = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if ($browser) { Start-Process -FilePath $browser -ArgumentList "--app=$url" } else { Start-Process $url }
