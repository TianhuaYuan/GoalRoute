# One-command local development shutdown for GoalRoute.
#
# Usage (from any directory):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-down.ps1
#
# Safety: this script never passes -v to `docker compose down`; the PostgreSQL
# data volume is intentionally preserved.

param(
    [string]$ComposeFile = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "docker-compose.yml"),
    [string]$ProjectDirectory = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),
    [string]$ProjectName = ""
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

if (-not (Test-Path $ComposeFile)) { Fail "compose file not found: $ComposeFile" }

$composeArgs = @("-f", $ComposeFile, "--project-directory", $ProjectDirectory)
if ($ProjectName) {
    $composeArgs += @("-p", $ProjectName)
}

Write-Host "[1/2] stopping services (volumes are preserved)"
& docker compose @composeArgs down --remove-orphans
if ($LASTEXITCODE -ne 0) { Fail "docker compose down failed with exit $LASTEXITCODE" }

Write-Host "[2/2] remaining services"
& docker compose @composeArgs ps
if ($LASTEXITCODE -ne 0) { Fail "docker compose ps failed" }
Write-Host "[ok] local stack stopped; named volumes were NOT removed"
exit 0
