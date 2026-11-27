param(
  [string]$ServerUrl = ''
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$ClientDir = Join-Path $Root 'desktop-client'
$DownloadsDir = Join-Path $Root 'server\downloads'

if (-not $ServerUrl) {
  $log = Join-Path $Root 'tools\tunnel-err.log'
  if (Test-Path -LiteralPath $log) {
    $match = Select-String -LiteralPath $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' |
      Select-Object -Last 1
    if ($match) { $ServerUrl = $match.Matches.Value }
  }
}

if (-not $ServerUrl) {
  throw 'Pass -ServerUrl "https://your-domain.example", or start the public tunnel first.'
}

$ServerUrl = $ServerUrl.Trim().TrimEnd('/')
$version = (Get-Content -LiteralPath (Join-Path $ClientDir 'package.json') -Raw | ConvertFrom-Json).version

Write-Output "Server URL: $ServerUrl"
Set-Content -LiteralPath (Join-Path $ClientDir 'default-server.txt') -Value $ServerUrl -Encoding utf8

Push-Location $Root
try {
  npm run build -w client
}
finally {
  Pop-Location
}

$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'

Push-Location $ClientDir
try {
  npm run dist
}
finally {
  Pop-Location
}

New-Item -ItemType Directory -Force -Path $DownloadsDir | Out-Null
$installerName = "Happy-Pony-Arena-Setup-$version.exe"
$source = Join-Path $ClientDir "release\$installerName"
$target = Join-Path $DownloadsDir $installerName

if (-not (Test-Path -LiteralPath $source)) {
  throw "Installer not found: $source"
}

Copy-Item -LiteralPath $source -Destination $target -Force
$size = (Get-Item -LiteralPath $target).Length
$hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash

Write-Output "Installer: $target"
Write-Output "Size: $size bytes"
Write-Output "SHA-256: $hash"
Write-Output 'Download page: /client'
