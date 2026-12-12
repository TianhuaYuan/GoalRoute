# Register the daily backup as a Windows Scheduled Task (single host).
#
# Default: every day at 02:30 local time, running as the current user, keeping
# 7 dumps. The task calls scripts/windows/backup-db.ps1; it does not need elevation.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/register-backup-task.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/register-backup-task.ps1 -Time 03:00 -Keep 7
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/register-backup-task.ps1 -Remove

param(
    [string]$Time = "02:30",
    [int]$Keep = 7,
    [switch]$Remove
)

$ErrorActionPreference = "Stop"
$taskName = "GoalRouteBackup"
$backupScript = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "scripts\windows\backup-db.ps1"

if ($Remove) {
    schtasks /delete /tn $taskName /f | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Host "[FAIL] could not delete task $taskName"; exit 1 }
    Write-Host "[ok] scheduled task removed: $taskName"
    exit 0
}

if (-not (Test-Path -LiteralPath $backupScript)) {
    Write-Host "[FAIL] missing $backupScript"
    exit 1
}

$action = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$backupScript`" -Keep $Keep"
schtasks /create /tn $taskName /tr $action /sc daily /st $Time /f | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] schtasks /create exited with $LASTEXITCODE"
    exit 1
}

Write-Host "[ok] scheduled task registered: $taskName at $Time (keep $Keep)"
schtasks /query /tn $taskName /v /fo LIST | Select-String -Pattern "TaskName|Next Run|Status|任务名|下次运行" | ForEach-Object { $_.Line.Trim() }
exit 0
