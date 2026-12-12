# Backup goalroute_dev from the local Docker db container.
#
# Safety rules:
# - read-only to the live database: only pg_dump inside the container
# - never overwrites an existing file
# - optional retention deletes only "$Database-*.dump" in OutputDir, newest first,
#   and only after the new backup has been verified; default keeps everything
# - exits non-zero on any failure
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1 -OutputDir D:\goalroute-backups
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/backup.ps1 -Retain 7
#
# Windows PowerShell 5.1 compatible.

param(
    [string]$OutputDir = "",
    [string]$Container = "goalroute-db",
    [string]$Database = "goalroute_dev",
    [int]$Retain = 0
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

if ($Retain -lt 0) { Fail "Retain must be 0 or a positive integer." }

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot "docker-compose.yml"))) {
    Fail "docker-compose.yml not found under '$repoRoot'; run the script from the repository."
}

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $repoRoot "backups"
}

# 1. Docker daemon reachable
docker version --format "{{.Server.Version}}" *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker daemon is not reachable. Start Docker Desktop and retry."
}

# 2. Container running and healthy
$running = (@(docker inspect --format "{{.State.Running}}" $Container 2>$null) -join "").Trim()
if ($LASTEXITCODE -ne 0 -or $running -ne "true") {
    Fail "Container '$Container' is not running. Start it with: docker compose up -d db"
}
$health = (@(docker inspect --format "{{if .State.Health}}{{.State.Health.Status}}{{end}}" $Container 2>$null) -join "").Trim()
if ($LASTEXITCODE -ne 0) {
    Fail "Cannot read container health for '$Container'."
}
if ($health -ne "healthy") {
    Fail "Container '$Container' health is '$health', expected 'healthy'."
}

# 3. Destination checks (must run before any dump work)
if (-not (Test-Path -LiteralPath $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$fileName = "$Database-$stamp.dump"
$target = Join-Path $OutputDir $fileName
if (Test-Path -LiteralPath $target) {
    Fail "Refusing to overwrite existing file: $target"
}

$remotePath = "/tmp/$fileName"

Write-Host "[1/6] pg_dump -Fc $Database"
docker exec $Container pg_dump -U postgres -Fc -f $remotePath $Database
if ($LASTEXITCODE -ne 0) {
    Fail "pg_dump exited with $LASTEXITCODE"
}

$size = (@(docker exec $Container stat -c "%s" $remotePath) -join "").Trim()
if ($LASTEXITCODE -ne 0) {
    Fail "Cannot stat the dump inside the container."
}
if ([int64]$size -le 0) {
    Fail "Dump file is empty inside the container."
}

Write-Host "[2/6] pg_restore --list (archive readable)"
$entries = @(docker exec $Container pg_restore --list $remotePath 2>$null)
if ($LASTEXITCODE -ne 0) {
    Fail "pg_restore --list rejected the dump; archive is not usable."
}

Write-Host "[3/6] docker cp to host"
docker cp "${Container}:$remotePath" $target
if ($LASTEXITCODE -ne 0) {
    Fail "docker cp failed; dump remains at ${Container}:$remotePath"
}
docker exec $Container rm -f $remotePath | Out-Null

Write-Host "[4/6] verify local file"
$localSize = (Get-Item -LiteralPath $target).Length
if ($localSize -ne [int64]$size) {
    Fail "Local copy size $localSize does not match container size $size."
}
$hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLower()

Write-Host "[5/6] retention"
if ($Retain -eq 0) {
    Write-Host "retention disabled; kept all matching dumps"
} else {
    $candidates = @(
        Get-ChildItem -LiteralPath $OutputDir -File -Filter "$Database-*.dump" |
            Sort-Object LastWriteTime -Descending
    )
    $toDelete = @($candidates | Select-Object -Skip $Retain)
    foreach ($old in $toDelete) {
        if ($old.Name -eq $fileName) { continue }
        Remove-Item -LiteralPath $old.FullName -Force
        if (Test-Path -LiteralPath $old.FullName) {
            Fail "Failed to remove old backup: $($old.FullName)"
        }
        Write-Host "retention deleted=$($old.Name)"
    }
    Write-Host "retention keep=$Retain matching=$($candidates.Count) deleted=$($toDelete.Count)"
}

Write-Host "[6/6] backup ok"
Write-Host "file=$target"
Write-Host "bytes=$localSize"
Write-Host "archiveEntries=$($entries.Count)"
Write-Host "sha256=$hash"
exit 0
