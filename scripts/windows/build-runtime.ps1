# Build the production-shaped runtime image and tag it with the current git SHA.
#
# Usage (from any directory):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-runtime.ps1
#
# This script only builds and smoke-imports an image. It never deploys, never
# touches docker compose services, and never pushes to a registry.

param(
    [string]$Repository = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),
    [string]$RepositoryName = "goalroute-backend",
    [switch]$SkipSmoke
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$context = Join-Path $Repository "backend"
if (-not (Test-Path $context)) { Fail "backend context not found: $context" }

$sha = (& git -C $Repository rev-parse HEAD 2>$null)
if ($LASTEXITCODE -ne 0) { Fail "cannot read HEAD from $Repository" }
$sha = ($sha | Select-Object -First 1).Trim()
if ($sha -notmatch '^[0-9a-f]{40}$') { Fail "unexpected git SHA: $sha" }
$short = $sha.Substring(0, 7)

$fullTag = "${RepositoryName}:${sha}"
$shortTag = "${RepositoryName}:${short}"

Write-Host "[1/2] building $fullTag and $shortTag"
& docker build --target runtime -t $fullTag -t $shortTag $context
if ($LASTEXITCODE -ne 0) { Fail "docker build failed" }

if (-not $SkipSmoke) {
    Write-Host "[2/2] smoke import $fullTag"
    & docker run --rm $fullTag python -c "import app.main; print('runtime import ok')"
    if ($LASTEXITCODE -ne 0) { Fail "runtime import smoke failed" }
}

Write-Host "[ok] runtime image tagged with git SHA $short"
exit 0
