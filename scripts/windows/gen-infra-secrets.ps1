# Generate local, non-committed infrastructure secrets:
#   - infra/nginx/certs/edge.crt + edge.key   (self-signed TLS, 365 days)
#   - infra/garage/garage.toml                (from garage.toml.example)
#
# Runs only inside Docker (python:3.12-slim ships the openssl CLI), so the host
# needs no OpenSSL install. Existing files are kept unless -Force is passed.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gen-infra-secrets.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/gen-infra-secrets.ps1 -Force

param(
    [switch]$Force
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$certsDir = Join-Path $repoRoot "infra\nginx\certs"
$garageDir = Join-Path $repoRoot "infra\garage"
$garageToml = Join-Path $garageDir "garage.toml"
$garageTemplate = Join-Path $garageDir "garage.toml.example"
$certFile = Join-Path $certsDir "edge.crt"
$keyFile = Join-Path $certsDir "edge.key"

docker version --format "{{.Server.Version}}" *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker daemon is not reachable. Start Docker Desktop and retry."
}

if (-not (Test-Path -LiteralPath $certsDir)) {
    New-Item -ItemType Directory -Path $certsDir -Force | Out-Null
}

# 1. TLS certificate (idempotent unless -Force)
if ((Test-Path -LiteralPath $certFile) -and (Test-Path -LiteralPath $keyFile) -and (-not $Force)) {
    Write-Host "[skip] certificate already present: $certFile"
} else {
    Write-Host "[1/2] generating self-signed certificate (CN=localhost, 365 days)"
    docker run --rm -v "${certsDir}:/certs" python:3.12-slim openssl req -x509 -nodes -newkey rsa:2048 `
        -days 365 -subj "/CN=localhost/O=GoalRoute" `
        -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" `
        -keyout /certs/edge.key -out /certs/edge.crt
    if ($LASTEXITCODE -ne 0) { Fail "openssl exited with $LASTEXITCODE" }
}

if (-not (Test-Path -LiteralPath $certFile) -or -not (Test-Path -LiteralPath $keyFile)) {
    Fail "certificate files were not created under $certsDir"
}

# 2. Garage config (contains generated tokens, never committed)
if ((Test-Path -LiteralPath $garageToml) -and (-not $Force)) {
    Write-Host "[skip] garage config already present: $garageToml"
} else {
    if (-not (Test-Path -LiteralPath $garageTemplate)) {
        Fail "template missing: $garageTemplate"
    }
    Write-Host "[2/2] generating garage.toml with random secrets"
    $rpcSecret = (@(docker run --rm python:3.12-slim openssl rand -hex 32) -join "").Trim()
    $adminToken = (@(docker run --rm python:3.12-slim openssl rand -hex 16) -join "").Trim()
    $metricsToken = (@(docker run --rm python:3.12-slim openssl rand -hex 16) -join "").Trim()
    if ($LASTEXITCODE -ne 0 -or $rpcSecret.Length -ne 64) {
        Fail "could not generate random secrets with openssl"
    }
    $content = Get-Content -LiteralPath $garageTemplate -Raw
    $content = $content.Replace("__RPC_SECRET__", $rpcSecret).
        Replace("__ADMIN_TOKEN__", $adminToken).
        Replace("__METRICS_TOKEN__", $metricsToken)
    Set-Content -LiteralPath $garageToml -Value $content -Encoding UTF8 -NoNewline
}

Write-Host "[ok] certificate: $certFile"
Write-Host "[ok] private key: $keyFile (gitignored, mode is best-effort on Windows)"
Write-Host "[ok] garage config: $garageToml (gitignored)"
Write-Host "next: docker compose --profile edge up -d"
exit 0
