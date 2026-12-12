# One-command local development startup for GoalRoute.
#
# Usage (from any directory):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/dev-up.ps1 -BackendOnly
#
# Safety: never removes volumes, never changes product code, never enables
# production/shared deployment. The readiness gate is /api/v1/ready (real DB
# probe), not just the /health liveness probe used by the container healthcheck.

param(
    [string]$ComposeFile = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) "docker-compose.yml"),
    [string]$ProjectDirectory = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)),
    [string]$ProjectName = "",
    [string]$ReadyUrl = "http://127.0.0.1:8000/api/v1/ready",
    [int]$TimeoutSeconds = 180,
    [switch]$BackendOnly,
    [switch]$SkipFrontendBuild,
    [switch]$SkipEnvCheck
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$script:composeArgs = @("-f", $ComposeFile, "--project-directory", $ProjectDirectory)
if ($ProjectName) {
    $script:composeArgs += @("-p", $ProjectName)
}

function Invoke-Compose {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
    $allArgs = @("compose") + $script:composeArgs + $Arguments
    & docker @allArgs
    if ($LASTEXITCODE -ne 0) {
        Fail "docker $($allArgs -join ' ') failed with exit $LASTEXITCODE"
    }
}

function Wait-ServiceHealthy {
    param([string]$Service, [int]$Timeout)
    $cid = ((& docker compose @script:composeArgs ps -q $Service) | Select-Object -First 1)
    if (-not $cid) { Fail "no container found for service: $Service" }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    while ($sw.Elapsed.TotalSeconds -lt $Timeout) {
        $state = (& docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" $cid 2>$null)
        if ($state -eq "healthy") { return }
        Start-Sleep -Milliseconds 500
    }
    Fail "$Service did not become healthy within ${Timeout}s"
}

function Wait-Ready {
    param([string]$Url, [int]$Timeout)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    while ($sw.Elapsed.TotalSeconds -lt $Timeout) {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3
            if ($response.StatusCode -eq 200) { return }
        } catch {
            # Database may still be migrating; retry.
        }
        Start-Sleep -Milliseconds 500
    }
    Fail "$Url did not return 200 within ${Timeout}s"
}

Write-Host "[1/6] preflight"
if (-not (Test-Path $ComposeFile)) { Fail "compose file not found: $ComposeFile" }
if (-not $SkipEnvCheck) {
    $envPath = Join-Path $ProjectDirectory ".env"
    if (-not (Test-Path $envPath)) { Fail ".env not found; copy .env.example and set POSTGRES_PASSWORD first" }
    $passwordLine = (Get-Content $envPath | Where-Object { $_ -match '^\s*POSTGRES_PASSWORD=' } | Select-Object -First 1)
    if (-not $passwordLine) { Fail "POSTGRES_PASSWORD is missing from .env" }
    $password = ($passwordLine -split "=", 2)[1].Trim()
    $weakPasswords = @(
        "POSTGRES", "CHANGEME", "CHANGE_ME", "CHANGE_ME_LOCAL_ONLY",
        "REPLACE_ME_LOCALLY", "PLACEHOLDER", "__RPC_SECRET__"
    )
    if (-not $password -or $password.Length -lt 8 -or ($weakPasswords -contains $password.ToUpperInvariant())) {
        Fail "POSTGRES_PASSWORD is still a placeholder or too short; edit .env before starting"
    }
    Write-Host "      .env ok (POSTGRES_PASSWORD set)"
} else {
    Write-Host "      .env check skipped (-SkipEnvCheck)"
}

$services = @("db", "backend")
if (-not $BackendOnly) { $services += "frontend-app" }
Write-Host "[2/6] starting core services: $($services -join ', ')"
Invoke-Compose up --detach @services

Write-Host "[3/6] waiting for db and backend health"
Wait-ServiceHealthy -Service "db" -Timeout $TimeoutSeconds
Wait-ServiceHealthy -Service "backend" -Timeout $TimeoutSeconds

Write-Host "[4/6] applying migrations (idempotent)"
Invoke-Compose exec -T backend alembic upgrade head

Write-Host "[5/6] waiting for real readiness: $ReadyUrl"
Wait-Ready -Url $ReadyUrl -Timeout $TimeoutSeconds

if (-not $BackendOnly) {
    Write-Host "[5/6] preparing static frontend"
    if (-not $SkipFrontendBuild) {
        Invoke-Compose --profile frontend run --rm frontend npm ci
        Invoke-Compose --profile frontend run --rm frontend npm run build
    } else {
        Write-Host "      frontend build skipped (-SkipFrontendBuild)"
    }
    Invoke-Compose up --detach --force-recreate frontend-app
    Wait-ServiceHealthy -Service "frontend-app" -Timeout $TimeoutSeconds
}

Write-Host "[6/6] current status"
& docker compose @script:composeArgs ps
if ($LASTEXITCODE -ne 0) { Fail "docker compose ps failed" }
Write-Host "[ok] local stack is ready (backend-only=$BackendOnly)"
exit 0
