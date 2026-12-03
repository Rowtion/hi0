#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Build self-contained Hi0 Windows desktop app (Hi0.exe + embedded Node.js + wland-hub + space-console)
  and package both portable ZIP and NSIS Setup installer.

.PARAMETER Arch
  Target Windows architecture: x64 (default) or arm64.

.PARAMETER SkipInstaller
  Skip NSIS installer build and only output dist\Hi0-win-<arch>\ + portable ZIP.

.PARAMETER NodeVersion
  Standalone Node.js version to embed (default: 22.14.0).
#>
[CmdletBinding()]
param(
  [ValidateSet('x64', 'arm64')]
  [string]$Arch = 'x64',
  [switch]$SkipInstaller,
  [string]$NodeVersion = $(if ($env:HI0_NODE_VERSION) { $env:HI0_NODE_VERSION } else { '22.14.0' })
)

$ErrorActionPreference = 'Stop'
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$PkgJson = Get-Content -Raw (Join-Path $RootDir 'package.json') | ConvertFrom-Json
$Version = if ($env:HI0_VERSION) { $env:HI0_VERSION } else { [string]$PkgJson.version }
$RustTarget = if ($Arch -eq 'arm64') { 'aarch64-pc-windows-msvc' } else { 'x86_64-pc-windows-msvc' }

$StageDir = Join-Path $RootDir "dist\Hi0-win-$Arch"
$RuntimeDir = Join-Path $StageDir 'runtime'

Write-Host "==> Building Hi0 for Windows ($Arch) v$Version"

# 1. Ensure workspace JS/TS packages & console frontend are built
Push-Location $RootDir
try {
  pnpm build
} finally {
  Pop-Location
}

# 2. Build Rust WebView2 native shell
$WinShellDir = Join-Path $RootDir 'apps\win-shell'
Push-Location $WinShellDir
try {
  cargo build --release --target $RustTarget
} finally {
  Pop-Location
}

$ShellExe = Join-Path $WinShellDir "target\$RustTarget\release\Hi0.exe"
if (-not (Test-Path $ShellExe)) {
  throw "Expected built shell binary not found at $ShellExe"
}

# 3. Prepare staging layout
if (Test-Path $StageDir) {
  Remove-Item -Recurse -Force $StageDir
}
New-Item -ItemType Directory -Force -Path $StageDir, (Join-Path $RuntimeDir 'packages'), (Join-Path $RuntimeDir 'apps\space-console') | Out-Null

Copy-Item -Force $ShellExe (Join-Path $StageDir 'Hi0.exe')
$Notices = Join-Path $RootDir 'THIRD_PARTY_NOTICES.md'
if (Test-Path $Notices) {
  Copy-Item -Force $Notices (Join-Path $StageDir 'THIRD_PARTY_NOTICES.md')
}

# 4. Fetch & embed official standalone Windows Node.js binary
$CacheDir = if ($env:HI0_BUILD_CACHE_DIR) { $env:HI0_BUILD_CACHE_DIR } else { Join-Path $env:LOCALAPPDATA 'Hi0-build-cache' }
New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
$NodeFolder = "node-v$NodeVersion-win-$Arch"
$CachedNodeExe = Join-Path $CacheDir "$NodeFolder\node.exe"
if (-not (Test-Path $CachedNodeExe)) {
  $ZipName = "$NodeFolder.zip"
  $ZipPath = Join-Path $CacheDir $ZipName
  $NodeUrl = if ($env:HI0_NODE_URL) { $env:HI0_NODE_URL } else { "https://nodejs.org/dist/v$NodeVersion/$ZipName" }
  Write-Host "Fetching official standalone Node.js v$NodeVersion (win-$Arch)..."
  Invoke-WebRequest -Uri $NodeUrl -OutFile $ZipPath -UseBasicParsing
  Expand-Archive -Path $ZipPath -DestinationPath $CacheDir -Force
  Remove-Item -Force $ZipPath -ErrorAction SilentlyContinue
}
if (-not (Test-Path $CachedNodeExe)) {
  throw "Failed to obtain standalone Node.js binary at $CachedNodeExe"
}
Copy-Item -Force $CachedNodeExe (Join-Path $RuntimeDir 'node.exe')

# 5. Deploy production node_modules & built dist into runtime/
$DeployTmp = Join-Path ([System.IO.Path]::GetTempPath()) ("hi0-win-deploy-" + [System.Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $DeployTmp | Out-Null
try {
  Push-Location $RootDir
  try {
    pnpm --filter @hi0/wland-hub --prod --legacy deploy (Join-Path $DeployTmp 'wland-hub') | Out-Null
    Copy-Item -Recurse -Force (Join-Path $RootDir 'packages\wland-hub\dist') (Join-Path $DeployTmp 'wland-hub\dist')

    pnpm --filter @hi0/mcp-server --prod --legacy deploy (Join-Path $DeployTmp 'mcp-server') | Out-Null
    Copy-Item -Recurse -Force (Join-Path $RootDir 'packages\mcp-server\dist') (Join-Path $DeployTmp 'mcp-server\dist')
  } finally {
    Pop-Location
  }

  Move-Item -Force (Join-Path $DeployTmp 'wland-hub') (Join-Path $RuntimeDir 'packages\wland-hub')
  Move-Item -Force (Join-Path $DeployTmp 'mcp-server') (Join-Path $RuntimeDir 'packages\mcp-server')
} finally {
  Remove-Item -Recurse -Force $DeployTmp -ErrorAction SilentlyContinue
}

Copy-Item -Recurse -Force (Join-Path $RootDir 'apps\space-console\dist') (Join-Path $RuntimeDir 'apps\space-console\dist')

# Verify embedded node.exe runs cleanly
$NodeVerOut = & (Join-Path $RuntimeDir 'node.exe') --version
Write-Host "Bundled self-contained runtime ($NodeVerOut) into $StageDir"

# 6. Build Portable ZIP archive
$PortableZip = Join-Path $RootDir "dist\Hi0-$Version-win-$Arch-portable.zip"
if (Test-Path $PortableZip) {
  Remove-Item -Force $PortableZip
}
Compress-Archive -Path (Join-Path $StageDir '*') -DestinationPath $PortableZip -CompressionLevel Optimal
Write-Host "Built portable archive: $PortableZip"

# 7. Build NSIS per-user single-file Setup installer
if (-not $SkipInstaller) {
  $MakeNsis = Get-Command makensis.exe -ErrorAction SilentlyContinue
  if (-not $MakeNsis -and (Test-Path 'C:\Program Files (x86)\NSIS\makensis.exe')) {
    $MakeNsis = Get-Item 'C:\Program Files (x86)\NSIS\makensis.exe'
  }
  if (-not $MakeNsis) {
    Write-Warning 'makensis.exe not found; skipping NSIS installer build (install NSIS or pass -SkipInstaller).'
  } else {
    $SetupOut = Join-Path $RootDir "dist\Hi0-$Version-win-$Arch-setup.exe"
    $NsiScript = Join-Path $RootDir 'scripts\hi0-installer.nsi'
    $IconPath = Join-Path $RootDir 'apps\win-shell\resources\AppIcon.ico'
    & $MakeNsis.FullName `
      "/DPRODUCT_VERSION=$Version" `
      "/DPRODUCT_ARCH=$Arch" `
      "/DSTAGE_DIR=$StageDir" `
      "/DOUT_FILE=$SetupOut" `
      "/DICON_FILE=$IconPath" `
      $NsiScript
    if ($LASTEXITCODE -ne 0) {
      throw "NSIS build failed with exit code $LASTEXITCODE"
    }
    Write-Host "Built NSIS installer: $SetupOut"
  }
}
