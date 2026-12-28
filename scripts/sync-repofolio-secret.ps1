# Keeps a repofolio hub repo's REPOFOLIO_LOCALDECK Actions secret up to date with this machine's
# localdeck.json, so a public hub never holds the file. Needs the GitHub CLI (gh), signed in with
# access to that repo.
#
#   scripts\sync-repofolio-secret.ps1 -Repo you/hub              update the secret once
#   scripts\sync-repofolio-secret.ps1 -Repo you/hub -Install     also every 3 hours (scheduled task)
#   scripts\sync-repofolio-secret.ps1 -Uninstall                 remove the scheduled task
param(
  [string]$Repo,
  [string]$Name = 'REPOFOLIO_LOCALDECK',
  [int]$Hours = 3,
  [switch]$Install,
  [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$TaskName = 'LocalDeck-repofolio'
$log = Join-Path $root '.state\repofolio-sync.log'

if ($Uninstall) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Write-Host "[localdeck] removed scheduled task $TaskName"
  return
}
if ($Repo -notmatch '^[\w.-]+/[\w.-]+$') { throw 'Pass -Repo owner/name (the repofolio hub repo).' }

function Write-Log($m) {
  New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
  ((Get-Date -Format s) + ' ' + $m) | Out-File -LiteralPath $log -Append -Encoding utf8
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js is required.' }
if (-not $gh) { throw 'The GitHub CLI (gh) is required: https://cli.github.com' }

# Export, squeeze to one line, and hand it to gh on stdin as UTF-8 (never on the command line).
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Push-Location $root
try {
  $text = (& $node bin\localdeck.js export) -join "`n"
  if ($LASTEXITCODE -ne 0 -or -not $text) { throw 'localdeck export failed' }
  $json = (($text -split "`n") | ForEach-Object { $_.TrimStart() }) -join ''
  $json | & $gh secret set $Name --repo $Repo | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "gh secret set failed ($LASTEXITCODE)" }
  $n = @(($json | ConvertFrom-Json).repos).Count
  Write-Log "updated $Name on $Repo ($n repos)"
  Write-Host "[localdeck] updated $Name on $Repo ($n repos)"
} catch {
  Write-Log "error: $_"
  throw
} finally { Pop-Location }

if ($Install) {
  $taskArgs = "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Repo $Repo -Name $Name"
  $action = New-ScheduledTaskAction -Execute '%SystemRoot%\System32\conhost.exe' -Argument $taskArgs -WorkingDirectory $root
  $every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours $Hours)
  $logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"; $logon.Delay = 'PT2M'
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($every, $logon) -Settings $settings -Description "Updates $Name on $Repo from localdeck.json every $Hours h" | Out-Null
  Write-Host "[localdeck] scheduled task ${TaskName}: every $Hours h and at logon (log $log)"
}
