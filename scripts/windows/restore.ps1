# Restore a pg_dump custom-format archive into a NEW scratch database.
#
# Safety rules:
# - refuses to restore into an existing database, including the live goalroute_dev
# - refuses to drop anything unless it created that database itself in this run
# - exits non-zero on any failure
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 -BackupFile backups\goalroute_dev-20261104-120000.dump
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 -BackupFile <path> -TargetDatabase goalroute_restore_check
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore.ps1 -BackupFile <path> -KeepDatabase
#
# Windows PowerShell 5.1 compatible.

param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile,
    [string]$TargetDatabase = "",
    [string]$Container = "goalroute-db",
    [string]$LiveDatabase = "goalroute_dev",
    [int]$ExpectedMinTables = 10,
    [switch]$KeepDatabase
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot "docker-compose.yml"))) {
    Fail "docker-compose.yml not found under '$repoRoot'; run the script from the repository."
}

# 1. Backup file checks
try {
    $source = (Resolve-Path -LiteralPath $BackupFile).Path
} catch {
    Fail "Backup file not found: $BackupFile"
}
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    Fail "Backup path is not a file: $source"
}
$sourceSize = (Get-Item -LiteralPath $source).Length
if ($sourceSize -le 0) {
    Fail "Backup file is empty: $source"
}

# 2. Docker checks
docker version --format "{{.Server.Version}}" *> $null
if ($LASTEXITCODE -ne 0) {
    Fail "Docker daemon is not reachable. Start Docker Desktop and retry."
}
$running = (@(docker inspect --format "{{.State.Running}}" $Container 2>$null) -join "").Trim()
if ($LASTEXITCODE -ne 0 -or $running -ne "true") {
    Fail "Container '$Container' is not running. Start it with: docker compose up -d db"
}

# 3. Target name checks (before touching anything)
if ([string]::IsNullOrWhiteSpace($TargetDatabase)) {
    $TargetDatabase = "goalroute_restore_" + (Get-Date -Format "yyyyMMddHHmmss")
}
if ($TargetDatabase -eq $LiveDatabase) {
    Fail "Refusing to restore into the live database '$LiveDatabase'."
}
if ($TargetDatabase -notmatch "^[a-z][a-z0-9_]{0,62}$") {
    Fail "TargetDatabase must match ^[a-z][a-z0-9_]{0,62}$ (got '$TargetDatabase')."
}

$exists = (@(docker exec $Container psql -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$TargetDatabase'") -join "").Trim()
if ($LASTEXITCODE -ne 0) {
    Fail "Cannot query pg_database."
}
if ($exists -eq "1") {
    Fail "Database '$TargetDatabase' already exists; refusing to overwrite it."
}

# 4. Stage the archive inside the container and validate its format
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$remotePath = "/tmp/goalroute-restore-$stamp.dump"
Write-Host "[1/6] copy archive into container"
docker cp $source "${Container}:$remotePath"
if ($LASTEXITCODE -ne 0) {
    Fail "docker cp of the backup file failed."
}
$entries = @(docker exec $Container pg_restore --list $remotePath 2>$null)
if ($LASTEXITCODE -ne 0) {
    docker exec $Container rm -f $remotePath | Out-Null
    Fail "Archive is not a readable pg_dump custom-format file: $source"
}

# 5. Create + restore into the scratch database
Write-Host "[2/6] createdb $TargetDatabase"
docker exec $Container createdb -U postgres $TargetDatabase
if ($LASTEXITCODE -ne 0) {
    docker exec $Container rm -f $remotePath | Out-Null
    Fail "createdb failed; no database was restored."
}

$restoreFailed = $false
Write-Host "[3/6] pg_restore into $TargetDatabase (live '$LiveDatabase' untouched)"
docker exec $Container pg_restore -U postgres -d $TargetDatabase --no-owner --no-privileges --exit-on-error $remotePath
if ($LASTEXITCODE -ne 0) {
    $restoreFailed = $true
}
docker exec $Container rm -f $remotePath | Out-Null

# 6. Verify restored content before deciding what to do next
Write-Host "[4/6] verify restored schema"
$tableCount = (@(docker exec $Container psql -U postgres -d $TargetDatabase -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'") -join "").Trim()
$hasVersion = (@(docker exec $Container psql -U postgres -d $TargetDatabase -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'alembic_version'") -join "").Trim()
$version = (@(docker exec $Container psql -U postgres -d $TargetDatabase -tAc "SELECT version_num FROM alembic_version") -join "").Trim()

if ($restoreFailed) {
    Write-Host "[FAIL] pg_restore reported errors; scratch database '$TargetDatabase' was kept for inspection." -ForegroundColor Red
    exit 1
}
if ([int]$tableCount -lt $ExpectedMinTables) {
    Write-Host "[FAIL] only $tableCount tables restored, expected at least $ExpectedMinTables; scratch database '$TargetDatabase' was kept for inspection." -ForegroundColor Red
    exit 1
}
if ($hasVersion -ne "1") {
    Write-Host "[FAIL] alembic_version table missing in the restored database; scratch database '$TargetDatabase' was kept for inspection." -ForegroundColor Red
    exit 1
}

# 7. Clean up the scratch database (default) so nothing lingers
Write-Host "[5/6] cleanup"
$dropped = $false
if (-not $KeepDatabase) {
    docker exec $Container dropdb -U postgres $TargetDatabase
    if ($LASTEXITCODE -ne 0) {
        Fail "Restore verified, but dropdb failed. Remove '$TargetDatabase' manually after inspection."
    }
    $dropped = $true
}

Write-Host "[6/6] restore ok"
Write-Host "source=$source"
Write-Host "sourceBytes=$sourceSize"
Write-Host "archiveEntries=$($entries.Count)"
Write-Host "restoredInto=$TargetDatabase"
Write-Host "tables=$tableCount"
Write-Host "alembicVersion=$version"
Write-Host "scratchDatabaseDropped=$dropped"
Write-Host "liveDatabaseTouched=false"
exit 0
