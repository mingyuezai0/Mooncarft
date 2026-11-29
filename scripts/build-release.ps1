# Build a distributable Mooncarft zip for GitHub Releases.
# Output: dist/Mooncarft-<version>.zip
# Contains only runtime files (no node_modules / data); on first run the
# launcher .cmd installs dependencies automatically.
# NOTE: ASCII-only on purpose (Windows PowerShell 5.1 reads .ps1 as ANSI).
param(
    [string]$Version = "1.0.0"
)

$ErrorActionPreference = "Stop"
$root  = Split-Path $PSScriptRoot -Parent          # Mooncarft/
$dist  = Join-Path $root "dist"
$stageParent = Join-Path $env:TEMP ("mc-rel-" + [guid]::NewGuid().ToString("N"))
$stage = Join-Path $stageParent "Mooncarft"
$zipOut = Join-Path $dist ("Mooncarft-" + $Version + ".zip")

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Force -Path $dist | Out-Null
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$include = @("server", "web", "docs", "scripts", "package.json", "package-lock.json", "README.md", ".gitignore")
foreach ($item in $include) {
    $src = Join-Path $root $item
    if (Test-Path $src) { Copy-Item $src -Destination $stage -Recurse -Force }
    else { Write-Warning "missing: $item" }
}
$launcher = Get-ChildItem $root -Filter "*.cmd" -File
foreach ($f in $launcher) { Copy-Item $f.FullName -Destination $stage -Force }

# Strip transient files
Get-ChildItem $stage -Recurse -Include *.log,*.tmp -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
Get-ChildItem $stage -Recurse -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^_' } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

if (Test-Path $zipOut) { Remove-Item $zipOut -Force }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Build zip manually so every entry is prefixed with "Mooncarft/".
$zip = [System.IO.Compression.ZipFile]::Open($zipOut, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $baseLen = $stage.Length  # stage ends with "Mooncarft"
    $files = Get-ChildItem $stage -Recurse -File
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($baseLen).TrimStart('\','/').Replace('\','/')
        $entryName = "Mooncarft/" + $rel
        $entry = $zip.CreateEntry($entryName, [System.IO.Compression.CompressionLevel]::Optimal)
        $es = $entry.Open()
        $fs = [System.IO.File]::OpenRead($f.FullName)
        try { $fs.CopyTo($es) } finally { $fs.Dispose(); $es.Dispose() }
    }
} finally {
    $zip.Dispose()
}
Remove-Item $stageParent -Recurse -Force -ErrorAction SilentlyContinue

$sizeMB = [math]::Round((Get-Item $zipOut).Length / 1MB, 2)
Write-Host ("Built: " + $zipOut + "  (" + $sizeMB + " MB)")
