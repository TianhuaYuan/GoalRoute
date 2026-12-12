# Restore drill: restore the newest dump into a throwaway database, compare
# table count and Alembic version with the live database, then drop the clone.
#
# Safety: only creates/drops a database named goalroute_restore_drill_*; never
# touches goalroute_dev, never deletes volumes, never touches business rows.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-drill.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/restore-drill.ps1 -Dump infra/backup/out/<file>.dump
#
# Output includes the measured RTO (seconds) for the drill database to become
# queryable again.

param(
    [string]$Dump = ""
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$outDir = Join-Path $repoRoot "infra\backup\out"
$dbContainer = "goalroute-db"
$sourceDb = "goalroute_dev"
$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ").ToLower()
$drillDb = "goalroute_restore_drill_$stamp"

if (-not $Dump) {
    $latest = Get-ChildItem -LiteralPath $outDir -Filter "*.dump" |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
    if (-not $latest) { Fail "no dump found in $outDir; run scripts/windows/backup-db.ps1 first." }
    $Dump = $latest.FullName
}
if (-not (Test-Path -LiteralPath $Dump)) { Fail "dump not found: $Dump" }

$running = docker ps --filter "name=$dbContainer" --format "{{.Names}}"
if (-not $running) { Fail "container $dbContainer is not running." }

Write-Host "[1/5] verifying dump checksum"
$sidecar = "$Dump.sha256"
if (Test-Path -LiteralPath $sidecar) {
    $expected = (Get-Content -LiteralPath $sidecar -Raw).Split(" ")[0].Trim()
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Dump).Hash
    if ($expected -ne $actual) { Fail "checksum mismatch: expected $expected got $actual" }
    Write-Host "  sha256 ok: $actual"
} else {
    Write-Host "  [warn] no sidecar checksum, continuing"
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()

Write-Host "[2/5] create drill database $drillDb"
# Postgres lowercases unquoted identifiers; the name above is already lowercase.
docker exec $dbContainer psql -U postgres -t -A -c "select datname from pg_database where datname like 'goalroute_restore_drill%'" |
    ForEach-Object { $_.Trim() } |
    Where-Object { $_ } |
    ForEach-Object {
        Write-Host "  dropping stale drill db: $_"
        docker exec $dbContainer psql -U postgres -c "drop database `"$_`"" | Out-Null
    }
docker exec $dbContainer psql -U postgres -c "create database `"$drillDb`"" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "create database failed" }

Write-Host "[3/5] restore dump"
$containerPath = "/tmp/restore-drill.dump"
docker cp $Dump "${dbContainer}:$containerPath"
if ($LASTEXITCODE -ne 0) { Fail "docker cp failed" }
docker exec $dbContainer sh -c "pg_restore -U postgres -d `"$drillDb`" --no-owner $containerPath" 2>&1 | Out-Null
$restoreCode = $LASTEXITCODE
docker exec $dbContainer rm -f $containerPath | Out-Null
if ($restoreCode -ne 0) { Fail "pg_restore exited with $restoreCode" }

Write-Host "[4/5] compare table count and alembic version"
function TableCount([string]$db) {
    $out = @(docker exec $dbContainer psql -U postgres -d $db -t -A -c "select count(*) from information_schema.tables where table_schema='public'") -join ""
    $out.Trim()
}
function AlembicVersion([string]$db) {
    $out = @(docker exec $dbContainer psql -U postgres -d $db -t -A -c "select version_num from alembic_version") -join ""
    $out.Trim()
}

$srcTables = TableCount $sourceDb
$dstTables = TableCount $drillDb
$srcVersion = AlembicVersion $sourceDb
$dstVersion = AlembicVersion $drillDb

$sw.Stop()
$rto = [math]::Round($sw.Elapsed.TotalSeconds, 2)

Write-Host "[5/5] cleanup drill database"
docker exec $dbContainer psql -U postgres -c "drop database `"$drillDb`"" | Out-Null

$pass = ($srcTables -eq $dstTables) -and ($srcVersion -eq $dstVersion)
Write-Host ""
Write-Host "source tables=$srcTables version=$srcVersion"
Write-Host "restored tables=$dstTables version=$dstVersion"
Write-Host "RTO=$rto s  (create db -> restore -> verified queryable)"
if (-not $pass) { Fail "restore drill mismatch (tables or alembic version)" }
Write-Host "[ok] restore drill passed; drill database dropped; source untouched."
exit 0
