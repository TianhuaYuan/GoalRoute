# Single-host release / rollback for GoalRoute.
#
# Mechanics on this host: backend code is bind-mounted into the container, so a
# release or rollback is (1) check out the target git revision, (2) recreate the
# backend container, (3) wait until the health probe passes.
#
# Safety: refuses to run with uncommitted changes, never force-pushes, never
# touches volumes or data, and never rewrites history.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Ref <git-ref> -Mode deploy
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 -Ref <git-ref> -Mode rollback
#
# Output includes the measured time from container recreate to healthy, which
# is the operational rollback cost (target: <= 10 minutes).

param(
    [Parameter(Mandatory = $true)][string]$Ref,
    [ValidateSet("deploy", "rollback")][string]$Mode = "deploy",
    [int]$TimeoutSeconds = 180,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$compose = Join-Path $repoRoot "docker-compose.yml"

$dirty = git -C $repoRoot status --porcelain
if ($dirty) {
    Fail "worktree is dirty; commit or stash before $Mode so the revision is reproducible."
}
$target = (git -C $repoRoot rev-parse --short $Ref 2>$null)
if (-not $target) { Fail "unknown git ref: $Ref" }
$before = (git -C $repoRoot rev-parse --short HEAD).Trim()

Write-Host "[1/4] $Mode $before -> $target"
git -C $repoRoot checkout -q $Ref
if ($LASTEXITCODE -ne 0) { Fail "git checkout $Ref failed" }

if (-not $SkipBuild) {
    Write-Host "[2/4] build backend image"
    docker compose -f $compose --project-directory $repoRoot build backend
    if ($LASTEXITCODE -ne 0) { Fail "backend image build failed; rerun with -SkipBuild for bind-mount mode" }
} else {
    Write-Host "[2/4] build skipped (bind-mount mode)"
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
Write-Host "[3/4] recreate backend"
docker compose -f $compose --project-directory $repoRoot up -d --no-build --force-recreate backend | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "backend recreate failed" }

Write-Host "[4/4] waiting for health (timeout ${TimeoutSeconds}s)"
$healthy = $false
while ($sw.Elapsed.TotalSeconds -lt $TimeoutSeconds) {
    $state = (docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" goalroute-backend 2>$null)
    if ($state -eq "healthy") { $healthy = $true; break }
    Start-Sleep -Milliseconds 500
}
$sw.Stop()
$elapsed = [math]::Round($sw.Elapsed.TotalSeconds, 2)

if (-not $healthy) { Fail "backend did not become healthy within ${TimeoutSeconds}s" }

$budgetOk = $sw.Elapsed.TotalMinutes -le 10
Write-Host ""
Write-Host "[ok] $Mode complete: $before -> $target"
Write-Host "[ok] recreate->healthy elapsed = $elapsed s (budget 600 s: $budgetOk)"
Write-Host "note: to return to a branch run: git -C `"$repoRoot`" checkout <branch>"
if (-not $budgetOk) { exit 1 }
exit 0
