# apply.ps1 — the daily loop. Pull my work, compile, self-check, collect a report.
#   powershell -ExecutionPolicy Bypass -File .\apply.ps1
#   powershell -ExecutionPolicy Bypass -File .\apply.ps1 -NoUnity
#   powershell -ExecutionPolicy Bypass -File .\apply.ps1 -RunTests -DriveCopy
param(
  [string]$RepoPath   = 'E:\Inevitable_Unity',
  [string]$GitCmd     = 'E:\Inevitable_Unity_work\tools\git.cmd',
  [string]$UnityExe   = '',
  [string]$ReportRoot = 'E:\Inevitable_Delivery\Bridge',
  [string]$Branch     = '',            # empty = newest arena/* branch, else main
  [switch]$NoUnity,
  [switch]$RunTests,
  [switch]$Stash,
  [switch]$DriveCopy,                  # copy report into the Google Drive synced folder
  [string]$DriveFolder = ''            # e.g. "G:\My Drive\Inevitable\Bridge"
)

$ErrorActionPreference = 'Stop'
$log = New-Object System.Collections.Generic.List[string]
function Say($m) { $line = "[{0}] {1}" -f (Get-Date -f 'HH:mm:ss'), $m; Write-Host $line; $log.Add($line) }

$git = if (Test-Path $GitCmd) { $GitCmd } else { 'git' }

# ---------- 0. sanity ----------
if (-not (Test-Path (Join-Path $RepoPath '.git'))) { throw "$RepoPath 不是 git 仓库。先跑 setup-once.ps1。" }
Push-Location $RepoPath
try {
  if ((Test-Path '.\Temp\UnityLockfile') -or (Get-Process Unity -ErrorAction SilentlyContinue)) {
    throw "Unity 正在打开这个工程。批处理模式会被文件锁挡住，请先关掉 Unity 再跑。"
  }

  # ---------- 1. working tree ----------
  $dirty = & $git status --porcelain
  if ($dirty) {
    if ($Stash) {
      Say "工作区有 $(($dirty | Measure-Object).Count) 个改动，先 stash"
      & $git stash push -u -m ("apply.ps1 auto-stash " + (Get-Date -f s))
      if ($LASTEXITCODE -ne 0) { throw "stash 失败" }
    } else {
      Say "工作区不干净（$(($dirty | Measure-Object).Count) 个文件）。"
      Say "为免冲突直接退出。你的改动没被动过。"
      Say "想先存起来再合：apply.ps1 -Stash"
      exit 2
    }
  }

  # ---------- 2. pull ----------
  Say "fetch"
  & $git fetch --all --prune | Out-Null
  if (-not $Branch) {
    # 最新的 arena/* 分支优先；没有就 main。用 git 自己排序，别在 PowerShell 里解析日期。
    $cand = & $git for-each-ref --sort=-committerdate --format='%(refname:short)' 'refs/remotes/origin/arena/*'
    $Branch = if ($cand) { ($cand | Select-Object -First 1) -replace '^origin/','' } else { 'main' }
  }
  Say "目标分支：$Branch"
  & $git checkout $Branch 2>&1 | ForEach-Object { Say $_ }
  if ($LASTEXITCODE -ne 0) { throw "切不到分支 $Branch（本地可能有未跟踪冲突文件）" }

  & $git merge --ff-only "origin/$Branch" 2>&1 | ForEach-Object { Say $_ }
  if ($LASTEXITCODE -ne 0) {
    & $git merge --abort 2>$null | Out-Null
    throw "无法快进合并 origin/$Branch。你的本地分支可能自己有过提交。把输出发我，我给你一条干净的补救命令，别自己乱 reset。"
  }
  Say "已同步到 $( & $git rev-parse --short HEAD )"

  if ($NoUnity) { Say "跳过 Unity（-NoUnity）"; exit 0 }

  # ---------- 3. compile + self-check ----------
  $report = Join-Path $ReportRoot 'unity'
  New-Item -ItemType Directory -Force -Path $report | Out-Null
  $reportJson = Join-Path $report 'bridge-report.json'
  $guidIndex  = Join-Path $report 'guid-index.tsv'
  $editorLog  = Join-Path $report 'editor.log'

  $batch = Join-Path $PSScriptRoot 'unity-batch.ps1'
  $args2 = @('-RepoPath', $RepoPath, '-OutDir', $report)
  if ($UnityExe) { $args2 += @('-UnityExe', $UnityExe) }
  if ($RunTests) { $args2 += '-RunTests' }

  Say "启动 Unity 批处理（首次会慢，几分钟）"
  & powershell -ExecutionPolicy Bypass -File $batch @args2
  $unityExit = $LASTEXITCODE
  Say "Unity 退出码：$unityExit（0=干净，2=有诊断，1=编译/运行失败）"

  # ---------- 4. summary + handoff ----------
  $summary = @()
  $summary += "# Unity 自检报告"
  $summary += ""
  $summary += "- 仓库：$RepoPath"
  $summary += "- 分支：$Branch"
  $summary += "- 提交：$(& $git rev-parse --short HEAD)"
  $summary += "- 时间：$(Get-Date -f 'yyyy-MM-dd HH:mm:ss')"
  $summary += "- Unity 退出码：$unityExit"
  $summary += ""
  $summary += "## apply.ps1 日志"
  $summary += '```'
  $summary += $log.ToArray()
  $summary += '```'
  if (Test-Path $reportJson) { $summary += ""; $summary += "## 诊断摘要"; $summary += '```json'; $summary += (Get-Content $reportJson -Raw); $summary += '```' }
  $summary += ""
  $summary += "## 编译器输出（节选）"
  $summary += '```'
  if (Test-Path $editorLog) { $summary += (Get-Content $editorLog -Tail 120) }
  $summary += '```'

  $summaryPath = Join-Path $report 'README.md'
  Set-Content -Path $summaryPath -Value $summary -Encoding UTF8
  Say "报告：$summaryPath"

  if ($DriveCopy) {
    if (-not $DriveFolder) { throw "-DriveCopy 需要 -DriveFolder，例如 'G:\My Drive\Inevitable\Bridge'" }
    New-Item -ItemType Directory -Force -Path $DriveFolder | Out-Null
    Copy-Item (Join-Path $report '*') -Destination $DriveFolder -Recurse -Force
    Say "已复制到 Drive 同步目录：$DriveFolder。等同步完成告诉我一声，我直接读。"
  } else {
    Say "把 $report 里整个文件夹丢进 Drive（或加 -DriveCopy -DriveFolder ...）"
  }

  exit $unityExit
}
finally { Pop-Location }
