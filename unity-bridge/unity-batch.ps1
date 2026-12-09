# unity-batch.ps1 — run Unity headless: compile, then UnityBridge.Checks.RunAll.
# Usually you don't call this directly; apply.ps1 does.
param(
  [Parameter(Mandatory=$true)][string]$RepoPath,
  [Parameter(Mandatory=$true)][string]$OutDir,
  [string]$UnityExe = '',
  [switch]$RunTests
)

$ErrorActionPreference = 'Stop'

function Find-Unity {
  if ($UnityExe) { if (Test-Path $UnityExe) { return $UnityExe } else { throw "找不到 -UnityExe：$UnityExe" } }

  # 1. project's own recorded version, from the editors Hub installed
  $ver = ''
  $pv = Join-Path $RepoPath 'ProjectSettings\ProjectVersion.txt'
  if (Test-Path $pv) {
    $line = Select-String -Path $pv -Pattern 'm_EditorVersion:\s*(\S+)' | Select-Object -First 1
    if ($line) { $ver = $line.Matches[0].Groups[1].Value }
  }
  $hub = 'C:\Program Files\Unity\Hub\Editor'
  if ($ver -and (Test-Path $hub)) {
    $p = Join-Path $hub "$ver\Editor\Unity.exe"
    if (Test-Path $p) { return $p }
  }

  # 2. newest Hub editor
  if (Test-Path $hub) {
    $cand = Get-ChildItem $hub -Directory -ErrorAction SilentlyContinue |
      Sort-Object { try { [version]($_.Name -replace '[^0-9.]','') } catch { [version]'0.0' } } -Descending |
      ForEach-Object { Join-Path $_.FullName 'Editor\Unity.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($cand) { return $cand }
  }

  # 3. Unity on PATH
  $onPath = Get-Command Unity.exe -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }

  throw "找不到 Unity.exe。用 -UnityExe 指路，例如 'C:\Program Files\Unity\Hub\Editor\6000.0.23f1\Editor\Unity.exe'"
}

$unity = Find-Unity
Write-Host "[unity] $unity"
Write-Host "[unity] project $RepoPath"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$logFile = Join-Path $OutDir 'editor.log'
$rep     = Join-Path $OutDir 'bridge-report.json'
$idx     = Join-Path $OutDir 'guid-index.tsv'
if (Test-Path $logFile) { Remove-Item $logFile -Force }
if (Test-Path $rep)     { Remove-Item $rep -Force }
if (Test-Path $idx)     { Remove-Item $idx -Force }

function Invoke-Unity([string[]]$extraArgs, [string]$tag) {
  $a = @(
    '-batchmode', '-quit',
    '-projectPath', "`"$RepoPath`"",
    '-logFile', "`"$logFile`""
  ) + $extraArgs
  Write-Host "[unity] $tag : $unity $($a -join ' ')"
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $unity -ArgumentList $a -PassThru -Wait
  $sw.Stop()
  Write-Host "[unity] $tag 退出码 $($p.ExitCode) 用时 $([math]::Round($sw.Elapsed.TotalSeconds))s"
  return $p.ExitCode
}

# --- pass 1: self-check (this also forces a script compile) ---
$code = Invoke-Unity @(
  '-executeMethod', 'UnityBridge.Checks.RunAll',
  '-bridgeReport', "`"$rep`"",
  '-bridgeGuidIndex', "`"$idx`"",
  '-bridgeProject', "`"$RepoPath`""
) 'self-check'

# Unity returns 1 on compile errors. Print the useful part of the log.
try {
  $errs = Select-String -Path $logFile -Pattern 'error CS' -ErrorAction SilentlyContinue | Select-Object -First 40
  if ($errs) {
    Write-Host "---- 编译错误 ----"
    $errs | ForEach-Object { Write-Host $_.Line }
    Write-Host "------------------"
  }
} catch { }

# --- optional pass 2: EditMode tests ---
if ($RunTests) {
  $results = Join-Path $OutDir 'test-results.xml'
  $tcode = Invoke-Unity @(
    '-runTests', '-testPlatform', 'EditMode',
    '-testResults', "`"$results`""
  ) 'editmode-tests'
  if ($code -eq 0 -and $tcode -ne 0) { $code = 1 }
  if (Test-Path $results) { Write-Host "[unity] 测试结果：$results" }
}

exit $code
