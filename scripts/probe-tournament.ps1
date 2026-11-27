#requires -Version 7.0
<#
.SYNOPSIS
    PG3D 锦标赛数据链路 —— 只读探针。

.DESCRIPTION
    用途：在打一局官方锦标赛的前后各跑一次，比对注册表快照，
    从而确认三件事：
      1. 锦标赛结束后，奖杯 po / pt 是否变化，何时变化；
      2. 这一局是否进入 slot_match_history，进入后 m / c / r 是什么值；
      3. Battle_Statistic、Player_Stats、TrophyRoad 是否同步变化。

    安全边界（硬性）：
      - 全程只读注册表，绝不 SetValue / 删除 / 修改任何键值。
      - 不读进程内存、不抓 token、不调用任何游戏接口。
      - 不触碰项目数据库、不触碰生产服务。

    隐私警告：
      快照文件含同场其他玩家的 UID 与昵称，仅供本机诊断。
      默认输出目录在项目仓库之外，禁止提交到 Git、禁止上传到服务端。
      控制台只打印本人行与聚合数字。

.PARAMETER OutDir
    快照输出目录。默认在本会话交付目录，不在 pg3d-competitive 仓库内。

.PARAMETER Baseline
    传入上一次快照的 json 路径，则本次捕获后自动做差分并打印变化。

.EXAMPLE
    pwsh -File scripts\probe-tournament.ps1
    # 打一局锦标赛……
    pwsh -File scripts\probe-tournament.ps1 -Baseline <上次快照路径>
#>
[CmdletBinding()]
param(
    [string]$OutDir = 'C:\Users\Colorful\DoubaoWork\chats\2026-11-27\new-chat-2\probe-out',
    [string]$Baseline
)

$ErrorActionPreference = 'Stop'
$RegPath = 'Software\Pixel Gun Team\Pixel Gun 3D'

# ---------- 基础读取（用 .NET GetValue，避免 Get-ItemProperty 的 Int64 转换异常） ----------

$reg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($RegPath)
if (-not $reg) { throw "注册表键不存在：HKCU\$RegPath（游戏是否至少启动过一次？）" }
$allNames = $reg.GetValueNames()

function Find-Name([string]$Pattern) {
    $allNames | Where-Object { $_ -like $Pattern } | Select-Object -First 1
}

function Get-Raw([string]$Name) {
    if (-not $Name) { return $null }
    $v = $reg.GetValue($Name)
    if ($null -eq $v) { return $null }
    if ($v -is [byte[]]) { return [System.Text.Encoding]::UTF8.GetString($v).TrimEnd([char]0) }
    return [string]$v
}

function Get-Json([string]$Name) {
    $s = Get-Raw $Name
    if ([string]::IsNullOrWhiteSpace($s)) { return $null }
    try { return $s | ConvertFrom-Json -Depth 30 }
    catch { Write-Warning "解析失败：$Name —— $($_.Exception.Message)"; return $null }
}

function Get-Sha([string]$Name) {
    if (-not $Name) { return $null }
    $v = $reg.GetValue($Name)
    if ($v -isnot [byte[]]) { $v = [System.Text.Encoding]::UTF8.GetBytes([string]$v) }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($v)) -replace '-', '').Substring(0, 16) }
    finally { $sha.Dispose() }
}

function Fmt-Ts($unix) {
    if ($null -eq $unix) { return $null }
    try { return [DateTimeOffset]::FromUnixTimeSeconds([int64]$unix).ToLocalTime().ToString('yyyy-MM-dd HH:mm:ss') }
    catch { return $null }
}

# ---------- 自动识别本人 UID（不硬编码） ----------

$uid = $null
$lbNames = $allNames | Where-Object { $_ -like 'Leaderboard2023.*.Data.*' }
foreach ($n in $lbNames) {
    if ($n -match '\.Data\.(\d+)_h\d+$') { $uid = $Matches[1]; break }
}
if (-not $uid) {
    $pn = Find-Name 'Player_Info_Slot_Key_Nov2018_*'
    $pj = Get-Json $pn
    if (-not $pj) { Write-Warning '未能自动识别 UID，本人行将为空；可用 -Uid 之外的方式手动核对。' }
}

# ---------- 1. 逐场对局历史 ----------

$histName = Find-Name 'slot_match_history_key_*'
$histJson = Get-Json $histName
$matches = @()
if ($histJson -and $histJson.h) {
    foreach ($m in $histJson.h) {
        $mine = $m.p | Where-Object { $_.i -eq $uid } | Select-Object -First 1
        $matches += [pscustomobject]@{
            t          = [int64]$m.t
            time       = Fmt-Ts $m.t
            m          = $m.m
            r          = $m.r
            c          = $m.c
            rows       = @($m.p).Count
            my_raw_p   = if ($mine) { $mine.p } else { $null }
            my_score   = if ($mine) { $mine.s } else { $null }
            my_kills   = if ($mine) { $mine.k } else { $null }
            my_team    = if ($mine) { $mine.t } else { $null }
            teams      = @($m.p | ForEach-Object { $_.t } | Sort-Object -Unique)
            opponents  = @($m.p | Where-Object { $_.i -ne $uid } | ForEach-Object {
                [pscustomobject]@{ i = $_.i; n = $_.n; t = $_.t; p = $_.p; s = $_.s; k = $_.k }
            })
        }
    }
}

# ---------- 2. 官方锦标赛档案 ----------

$tournaments = @()
foreach ($n in ($allNames | Where-Object { $_ -like 'Leaderboard2023.*.Data.*' } | Sort-Object)) {
    $j = Get-Json $n
    if (-not $j) { continue }
    $tournaments += [pscustomobject]@{
        key      = ($n -replace '_h\d+$', '')
        type     = $j.m.type
        season   = $j.m.season
        cfa      = $j.cfa
        cfa_time = Fmt-Ts $j.cfa
        po       = if ($j.mp) { $j.mp.po } else { $null }
        max_po   = if ($j.mp) { $j.mp.max_po } else { $null }
        pl       = if ($j.mp) { $j.mp.pl } else { $null }
        lg       = if ($j.mp) { $j.mp.lg } else { $null }
        pt       = if ($j.mp) { $j.mp.pt } else { $null }
        pt_time  = if ($j.mp) { Fmt-Ts $j.mp.pt } else { $null }
        board_n  = if ($j.p) { @($j.p).Count } else { 0 }
    }
}

# ---------- 3. 奖杯之路 / 模式中心 ----------

$trophyRoad = Get-Json (Find-Name 'GMH_Tournament_Trophy_Road_Slot_FEB_2024_*')
$gmhRewards = Get-Json (Find-Name 'gmh_rewards_slot_*')

# ---------- 4. 战斗统计 ----------

$bsName = Find-Name 'Battle_Statistic_Slot_Key_SPT_2021_*'
$bs = Get-Json $bsName
$bsFlow = @()
$bsK = [ordered]@{}
if ($bs) {
    foreach ($e in $bs.h) {
        foreach ($p in $e.PSObject.Properties) {
            $bsFlow += [pscustomobject]@{ t = [int64]$p.Name; v = $p.Value; time = Fmt-Ts $p.Name }
        }
    }
    if ($bs.k) { foreach ($p in $bs.k.PSObject.Properties) { $bsK[$p.Name] = @{ w = $p.Value.w; d = $p.Value.d } } }
}

# ---------- 5. 逐日统计 ----------

$psJson = Get-Json (Find-Name 'Player_Stats_Slot_V2_Key_*')
$daily = [ordered]@{}
if ($psJson -and $psJson.ds) {
    foreach ($p in $psJson.ds.PSObject.Properties) {
        $daily[$p.Name] = @{
            m = $p.Value.m; w = $p.Value.w
            k = $p.Value.k.t.k; d = $p.Value.k.t.d
            hds = $p.Value.hds
        }
    }
}

# ---------- 6. 计数器 ----------

$counters = [ordered]@{}
foreach ($pat in @('CountMatch_*', 'PlayTime_*', 'PlayTimeInMatch_*', 'keyGameShoot_*', 'keyGameHit_*', 'KilledPlayerCharactersCount_*')) {
    $n = Find-Name $pat
    if ($n) { $counters[($n -replace '_h\d+$', '')] = Get-Raw $n }
}

# ---------- 组装快照 ----------

$snap = [pscustomobject]@{
    probe_version = 1
    captured_at   = (Get-Date).ToString('o')
    uid           = $uid
    game_version  = Get-Raw (Find-Name 'VersionRegistrationKey*')
    history_key   = $histName
    history_sha   = Get-Sha $histName
    history_count = $matches.Count
    matches       = $matches
    tournaments   = $tournaments
    trophy_road   = $trophyRoad
    gmh_rewards   = $gmhRewards
    battle_flow   = $bsFlow
    battle_k      = $bsK
    battle_total  = if ($bs) { $bs.t } else { $null }
    daily         = $daily
    counters      = $counters
}

if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$outFile = Join-Path $OutDir "snapshot-$stamp.json"
$snap | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $outFile -Encoding utf8

# ---------- 控制台摘要（只打印本人行与聚合数字） ----------

Write-Host ''
Write-Host "快照已保存：$outFile" -ForegroundColor Cyan
Write-Host "UID=$uid  逐场记录=$($matches.Count) 场  history_sha=$($snap.history_sha)"
Write-Host ''
Write-Host '--- 锦标赛档案 ---'
$tournaments | Where-Object { $_.type -like '*Tournament*' } |
    Format-Table type, season, po, pl, lg, pt_time, cfa_time, board_n -AutoSize | Out-String -Width 200 | Write-Host

Write-Host '--- 最近逐场（本人行） ---'
$matches | Select-Object -Last 10 time, m, r, c, rows, my_raw_p, my_score, my_kills, my_team |
    Format-Table -AutoSize | Out-String -Width 200 | Write-Host

# ---------- 差分 ----------

if ($Baseline) {
    if (-not (Test-Path -LiteralPath $Baseline)) { throw "基线文件不存在：$Baseline" }
    $old = Get-Content -LiteralPath $Baseline -Raw | ConvertFrom-Json -Depth 30

    Write-Host '================ 差分结果 ================' -ForegroundColor Yellow
    Write-Host ("基线时间 {0}  →  本次 {1}" -f $old.captured_at, $snap.captured_at)
    Write-Host ''

    # A. 新增对局
    $oldT = @($old.matches | ForEach-Object { [int64]$_.t })
    $new = @($snap.matches | Where-Object { $oldT -notcontains [int64]$_.t })
    Write-Host "[A] 新增对局：$($new.Count) 场" -ForegroundColor Green
    foreach ($m in $new) {
        Write-Host ("    {0}  m={1} r={2} c={3} 行数={4} 我方raw_p={5} 分={6} 杀={7} 队伍标记={8}" -f `
            $m.time, $m.m, $m.r, $m.c, $m.rows, $m.my_raw_p, $m.my_score, $m.my_kills, $m.my_team)
        Write-Host ("    本局出现过的阵营值：{0}" -f ($m.teams -join ','))
    }
    if ($new.Count -eq 0) { Write-Host '    （无新增 —— 锦标赛局可能不进逐场历史，这是关键结论）' -ForegroundColor Red }
    Write-Host ''

    # B. 奖杯变化
    Write-Host '[B] 锦标赛奖杯 / 名次变化' -ForegroundColor Green
    $anyPo = $false
    foreach ($t in $snap.tournaments) {
        $o = $old.tournaments | Where-Object { $_.key -eq $t.key } | Select-Object -First 1
        if (-not $o) { continue }
        if ($o.po -ne $t.po -or $o.pt -ne $t.pt -or $o.pl -ne $t.pl -or $o.season -ne $t.season) {
            $anyPo = $true
            Write-Host ("    {0}" -f $t.key)
            Write-Host ("      po {0} → {1} | pl {2} → {3} | season {4} → {5}" -f $o.po, $t.po, $o.pl, $t.pl, $o.season, $t.season)
            Write-Host ("      pt {0} → {1}" -f $o.pt_time, $t.pt_time)
        }
        if ($o.cfa -ne $t.cfa) { Write-Host ("      cfa(缓存刷新) {0} → {1}" -f $o.cfa_time, $t.cfa_time) }
    }
    if (-not $anyPo) { Write-Host '    （奖杯无变化 —— 这局可能不是锦标赛，或缓存未刷新）' -ForegroundColor Red }
    Write-Host ''

    # C. 战斗统计流水
    $oldFlow = @($old.battle_flow | ForEach-Object { [int64]$_.t })
    $newFlow = @($snap.battle_flow | Where-Object { $oldFlow -notcontains [int64]$_.t })
    Write-Host "[C] Battle_Statistic 新增流水：$($newFlow.Count) 条" -ForegroundColor Green
    $newFlow | ForEach-Object { Write-Host ("    {0}  值={1}" -f $_.time, $_.v) }
    foreach ($k in $snap.battle_k.Keys) {
        $o = $old.battle_k.$k
        $n = $snap.battle_k.$k
        if ($o -and ($o.w -ne $n.w -or $o.d -ne $n.d)) {
            Write-Host ("    条目 {0}: 胜 {1}→{2}  负 {3}→{4}" -f $k, $o.w, $n.w, $o.d, $n.d)
        }
    }
    Write-Host ''

    # D. 当日统计
    Write-Host '[D] 当日统计变化' -ForegroundColor Green
    foreach ($d in $snap.daily.Keys) {
        $o = $old.daily.$d
        $n = $snap.daily.$d
        if (-not $o) { Write-Host ("    新日期 {0}: 场次={1} 胜={2} 杀={3} 死={4}" -f $d, $n.m, $n.w, $n.k, $n.d); continue }
        if ($o.m -ne $n.m -or $o.w -ne $n.w -or $o.k -ne $n.k) {
            Write-Host ("    {0}: 场次 {1}→{2}  胜 {3}→{4}  杀 {5}→{6}  死 {7}→{8}" -f $d, $o.m, $n.m, $o.w, $n.w, $o.k, $n.k, $o.d, $n.d)
        }
    }
    Write-Host ''

    # E. 奖杯之路 / 计数器
    Write-Host '[E] 奖杯之路 / 计数器' -ForegroundColor Green
    $oTr = $old.trophy_road | ConvertTo-Json -Compress -Depth 10
    $nTr = $snap.trophy_road | ConvertTo-Json -Compress -Depth 10
    if ($oTr -ne $nTr) { Write-Host "    TrophyRoad 旧: $oTr"; Write-Host "    TrophyRoad 新: $nTr" }
    else { Write-Host '    TrophyRoad 无变化' }
    foreach ($c in $snap.counters.Keys) {
        if ($old.counters.$c -ne $snap.counters.$c) {
            Write-Host ("    {0}: {1} → {2}" -f $c, $old.counters.$c, $snap.counters.$c)
        }
    }
    Write-Host ''
    Write-Host '==========================================' -ForegroundColor Yellow
}

$reg.Close()
Write-Host ''
Write-Host '下一步：pwsh -File scripts\probe-tournament.ps1 -Baseline "' -NoNewline
Write-Host $outFile -NoNewline -ForegroundColor Cyan
Write-Host '"'