# setup-once.ps1 — one-time: connect the local Unity project to a private GitHub repo.
# Run:  powershell -ExecutionPolicy Bypass -File .\setup-once.ps1 -RemoteUrl "https://github.com/<you>/inevitable-unity.git"
param(
  [Parameter(Mandatory=$true)][string]$RemoteUrl,
  [string]$RepoPath = 'E:\Inevitable_Unity',
  [string]$GitCmd   = 'E:\Inevitable_Unity_work\tools\git.cmd',
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
function Say($m) { Write-Host "[setup] $m" }

# 1. git
$git = if (Test-Path $GitCmd) { $GitCmd } else { 'git' }
try { & $git --version | Out-Null } catch { throw "找不到 git。检查 -GitCmd 路径，或装 PortableGit。" }
Say "git = $git"

# 2. repo
if (-not (Test-Path (Join-Path $RepoPath '.git'))) { throw "$RepoPath 不是 git 仓库（没有 .git）。先按工具链清单里的初始快照确认。" }
Push-Location $RepoPath
try {
  # 3. .gitignore sanity: never push Unity generated dirs
  $ign = Join-Path $RepoPath '.gitignore'
  $must = @('Library/','Temp/','obj/','Logs/','UserSettings/','Build/','Builds/')
  $text = if (Test-Path $ign) { Get-Content $ign -Raw } else { '' }
  $missing = $must | Where-Object { $text -notmatch [regex]::Escape($_) }
  if ($missing) {
    Say "警告：.gitignore 缺少这些条目 -> $($missing -join ', ')"
    Say "现在补上，避免把几 GB 的 Library 推上去。"
    if (-not $DryRun) {
      $add = "`n# Unity generated`n" + (($missing | ForEach-Object { if ($_ -match '/$') { $_ } else { "$_/" } }) -join "`n") + "`n"
      Add-Content -Path $ign -Value $add -Encoding UTF8
    }
  } else { Say ".gitignore 检查通过" }

  # 4. what would actually be committed (size sanity)
  $status = & $git status --porcelain
  Say "待提交文件数：$((($status | Measure-Object).Count))"
  $branch = (& $git rev-parse --abbrev-ref HEAD | Select-Object -First 1).Trim()
  Say "当前分支：$branch"

  # 5. remote
  $remotes = & $git remote
  if ($remotes -contains 'origin') {
    $cur = (& $git remote get-url origin | Select-Object -First 1).Trim()
    if ($cur -ne $RemoteUrl) {
      Say "origin 已存在且指向 $cur；改成 $RemoteUrl"
      if (-not $DryRun) { & $git remote set-url origin $RemoteUrl }
    } else { Say "origin 已正确" }
  } else {
    Say "添加 origin = $RemoteUrl"
    if (-not $DryRun) { & $git remote add origin $RemoteUrl }
  }

  if ($status) {
    Say "提交当前快照"
    if (-not $DryRun) {
      & $git add -A
      & $git commit -m "setup: connect local Unity project to private remote" | Out-Null
    }
  }

  Say "推送（第一次可能要几十秒）"
  if (-not $DryRun) {
    & $git push -u origin $branch
    if ($LASTEXITCODE -ne 0) { throw "push 失败。常见原因：远端不是空仓库 / 认证没配好。把输出发给我。" }
  }
  Say "完成。以后只需要跑 apply.ps1。"
}
finally { Pop-Location }
