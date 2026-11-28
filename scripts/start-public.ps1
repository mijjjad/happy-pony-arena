# Starts the local Happy Pony Arena server and a temporary public Cloudflare tunnel.
# The tunnel URL is random and changes whenever cloudflared restarts.

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Port = 27311
$Tools = Join-Path $Root 'tools'
$Exe = Join-Path $Tools 'cloudflared.exe'
$TunnelOut = Join-Path $Tools 'tunnel-out.log'
$TunnelErr = Join-Path $Tools 'tunnel-err.log'
$LegacyLog = Join-Path $Tools 'tunnel.log'

New-Item -ItemType Directory -Force -Path $Tools | Out-Null

$conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $conn) {
  Start-Process -FilePath 'node' `
    -ArgumentList 'server/index.js' `
    -WorkingDirectory $Root `
    -RedirectStandardOutput (Join-Path $Root 'server\server-out.log') `
    -RedirectStandardError (Join-Path $Root 'server\server-err.log') `
    -WindowStyle Hidden
  Start-Sleep -Seconds 2
  Write-Output 'Local server started on http://localhost:27311'
} else {
  Write-Output "Local server already listening on port $Port"
}

if (-not (Test-Path -LiteralPath $Exe)) {
  Write-Output 'Downloading cloudflared...'
  Invoke-WebRequest `
    -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
    -OutFile $Exe `
    -UseBasicParsing
}

function FindTunnelUrl {
  foreach ($log in @($TunnelErr, $LegacyLog)) {
    if (-not (Test-Path -LiteralPath $log)) { continue }
    # The banner line carries the real URL ("| https://xxx.trycloudflare.com").
    # Matching any trycloudflare string also catches the "Requesting new quick Tunnel
    # on trycloudflare.com" line, which has no subdomain and is not a URL. That bug
    # once produced a client build pointing at a domain that never existed.
    $matchesInLog = Get-Content -LiteralPath $log -Tail 200 |
      Select-String -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' |
      Where-Object { $_.Line -notmatch 'Requesting new quick Tunnel' }
    if ($matchesInLog) { return ($matchesInLog | Select-Object -Last 1).Matches.Value }
  }
  return $null
}

$running = Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue
if ($running) {
  Write-Output 'cloudflared is already running; reusing the current tunnel.'
  $url = FindTunnelUrl
  if ($url) {
    Write-Output "Public URL: $url"
  } else {
    Write-Output "Tunnel is running, but no URL was found. Check $TunnelErr or $LegacyLog"
  }
  return
}

if (Test-Path -LiteralPath $TunnelErr) { Remove-Item -LiteralPath $TunnelErr -Force }
if (Test-Path -LiteralPath $TunnelOut) { Remove-Item -LiteralPath $TunnelOut -Force }

$tunnel = Start-Process -FilePath $Exe `
  -ArgumentList @(
    'tunnel',
    '--url', "http://localhost:$Port",
    '--no-autoupdate',
    '--protocol', 'http2',
    '--loglevel', 'info'
  ) `
  -WindowStyle Hidden `
  -PassThru `
  -RedirectStandardOutput $TunnelOut `
  -RedirectStandardError $TunnelErr

$url = $null
for ($attempt = 0; $attempt -lt 20; $attempt += 1) {
  Start-Sleep -Seconds 1
  if ($tunnel.HasExited) { break }
  $url = FindTunnelUrl
  if ($url) { break }
}

if ($tunnel.HasExited) {
  $tail = if (Test-Path -LiteralPath $TunnelErr) { Get-Content -LiteralPath $TunnelErr -Tail 20 } else { '' }
  throw "cloudflared exited before creating a tunnel.`n$tail"
}

if ($url) {
  Write-Output "Public URL: $url"
} else {
  Write-Output "Tunnel started, but no URL was found yet. Check $TunnelErr"
}
