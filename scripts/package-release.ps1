param(
  [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Root = Split-Path -Parent $PSScriptRoot
$Manifest = Get-Content (Join-Path $Root "manifest.json") -Raw | ConvertFrom-Json
$Version = $Manifest.version
$DestDir = Join-Path $Root $OutDir
New-Item -ItemType Directory -Force -Path $DestDir | Out-Null

$ZipPath = Join-Path $DestDir "AltDownloader-v$Version.zip"
if (Test-Path $ZipPath) {
  Remove-Item $ZipPath -Force
}

$StageDir = Join-Path $DestDir "_stage"
if (Test-Path $StageDir) {
  Remove-Item $StageDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null

$IncludeItems = @(
  "manifest.json",
  "LICENSE",
  "README.md",
  "background",
  "content",
  "icons",
  "shared",
  "sidepanel",
  "companion"
)

foreach ($item in $IncludeItems) {
  $src = Join-Path $Root $item
  if (Test-Path $src) {
    Copy-Item $src -Destination $StageDir -Recurse -Force
  }
}

# Remove machine-local generated files from staged companion folder
$LocalOnly = @(
  (Join-Path $StageDir "companion\run_host.bat"),
  (Join-Path $StageDir "companion\com.jallfiel.altdownloader.json"),
  (Join-Path $StageDir "companion\__pycache__"),
  (Join-Path $StageDir "companion\bin")
)
foreach ($p in $LocalOnly) {
  if (Test-Path $p) {
    Remove-Item $p -Recurse -Force
  }
}

[System.IO.Compression.ZipFile]::CreateFromDirectory($StageDir, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item $StageDir -Recurse -Force

Write-Host "Packaged release archive: $ZipPath"
