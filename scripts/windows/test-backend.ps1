# Run the full backend suite against a temporary PostgreSQL database.
#
# Usage (from any directory):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-backend.ps1
#
# Safety: creates a uniquely named scratch database via the running backend
# container's DATABASE_URL, runs a one-shot container, then drops that scratch
# database. It never touches goalroute_dev, never stops the running stack, and
# never prints the database credential.

param(
    [string]$Image = "goalroute-backend:latest",
    [string]$Network = "goalroute_default",
    [string]$SourceContainer = "goalroute-backend",
    [string]$BackendDir = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "backend"),
    [string]$TestsPath = "tests"
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

function Invoke-ScratchSql {
    param(
        [Parameter(Mandatory = $true)][string]$Url,
        [Parameter(Mandatory = $true)][string]$DbName,
        [Parameter(Mandatory = $true)][string]$Action,
        [Parameter(Mandatory = $true)][string]$Label
    )
    & docker run --rm --network $Network -e "DATABASE_URL=$Url" -e "TEST_DB=$DbName" -w /app -v "${BackendDir}:/app" $Image python /app/scripts/scratch_db.py $Action
    if ($LASTEXITCODE -ne 0) { Fail "$Label failed" }
}

if (-not (Test-Path $BackendDir)) { Fail "backend directory not found: $BackendDir" }

$dbLine = (& docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $SourceContainer 2>$null |
    Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1)
if (-not $dbLine) {
    Fail "cannot read DATABASE_URL from running container $SourceContainer; start the local stack first"
}
$dbUrl = $dbLine.Substring("DATABASE_URL=".Length)
$cut = $dbUrl.LastIndexOf("/")
if ($cut -lt 0) { Fail "DATABASE_URL has an unexpected shape" }

$dbName = "goalroute_test_" + [DateTimeOffset]::UtcNow.ToString("yyyyMMddHHmmssfff")
$adminUrl = $dbUrl.Substring(0, $cut) + "/postgres"
$scratchUrl = $dbUrl.Substring(0, $cut) + "/" + $dbName

$created = $false
$testExit = 1
try {
    Invoke-ScratchSql -Url $adminUrl -DbName $dbName -Action create -Label "scratch database creation"
    $created = $true
    Write-Host "[1/2] running: alembic upgrade head + python -m pytest -q $TestsPath"
    & docker run --rm --network $Network -e "DATABASE_URL=$scratchUrl" -w /app -v "${BackendDir}:/app" $Image sh -c "alembic upgrade head && python -m pytest -q $TestsPath"
    $testExit = $LASTEXITCODE
} finally {
    if ($created) {
        Write-Host "[2/2] cleaning scratch database"
        Invoke-ScratchSql -Url $adminUrl -DbName $dbName -Action drop -Label "scratch database cleanup"
    }
}

if ($testExit -ne 0) { Fail "backend test suite exited with code $testExit" }
Write-Host "[ok] backend suite passed on an isolated scratch database"
exit 0
