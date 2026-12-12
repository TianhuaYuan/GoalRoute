# Daily logical backup of goalroute_dev with retention and checksums.
#
# - Runs entirely inside the db container (pg_dump -Fc) and copies the dump out
#   with `docker cp`, so Windows/PowerShell never rewrites binary content.
# - Never overwrites an existing file; file names carry a UTC timestamp.
# - Keeps the newest N dumps (default 7) and removes older ones plus checksums.
# - Fails fast if the DB container is not running or free disk is below 1 GB.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/backup-db.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/backup-db.ps1 -Keep 2
#
# Schedule (single host, run as the logged-on user):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/windows/backup-db.ps1 -Keep 7

param(
    [int]$Keep = 7
)

$ErrorActionPreference = "Stop"

function Fail([string]$Message) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$outDir = Join-Path $repoRoot "infra\backup\out"
$dbContainer = "goalroute-db"
$dbName = "goalroute_dev"

if (-not (Test-Path -LiteralPath $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

$running = docker ps --filter "name=$dbContainer" --format "{{.Names}}"
if (-not $running) {
    Fail "container $dbContainer is not running; start core first (docker compose up -d)."
}

$freeGb = [math]::Round((Get-PSDrive -Name ((Get-Item $outDir).PSDrive.Name)).Free / 1GB, 2)
if ($freeGb -lt 1) {
    Fail "free disk is $freeGb GB, below the 1 GB safety floor."
}

$stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$name = "$dbName-$stamp.dump"
$containerPath = "/tmp/$name"
$hostPath = Join-Path $outDir $name

Write-Host "[1/3] pg_dump -Fc $dbName -> $containerPath"
docker exec $dbContainer sh -c "pg_dump -U postgres -Fc $dbName -f $containerPath"
if ($LASTEXITCODE -ne 0) { Fail "pg_dump exited with $LASTEXITCODE" }

Write-Host "[2/3] copying dump to host"
docker cp "${dbContainer}:$containerPath" $hostPath
if ($LASTEXITCODE -ne 0) { Fail "docker cp exited with $LASTEXITCODE" }
docker exec $dbContainer rm -f $containerPath | Out-Null

$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $hostPath).Hash
Set-Content -LiteralPath "$hostPath.sha256" -Value "$hash  $name" -Encoding ASCII
$sizeMb = [math]::Round((Get-Item -LiteralPath $hostPath).Length / 1MB, 2)

Write-Host "[3/3] retention: keep newest $Keep"
$old = Get-ChildItem -LiteralPath $outDir -Filter "*.dump" |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip $Keep
foreach ($item in $old) {
    Remove-Item -LiteralPath $item.FullName -Force
    $sidecar = "$($item.FullName).sha256"
    if (Test-Path -LiteralPath $sidecar) { Remove-Item -LiteralPath $sidecar -Force }
    Write-Host "  removed $($item.Name)"
}

$kept = @(Get-ChildItem -LiteralPath $outDir -Filter "*.dump").Count
Write-Host "[ok] $name  ${sizeMb} MB  sha256=$hash"
Write-Host "[ok] dumps now retained: $kept / limit $Keep  free=${freeGb} GB"
exit 0
