#requires -Version 5.1
<#
    Happy Pony Arena — 本地战绩读取器（只读）

    这是随平台软件一起安装的读取模块，玩家不需要额外下载任何东西。
    由 Electron 主进程调用，也可以单独运行做诊断。

    硬性安全边界：
      - 全程只读注册表。绝不 SetValue / 删除 / 修改任何键值。
      - 不读游戏进程内存、不抓 token、不调用任何游戏接口、不碰游戏文件。
      - 输出只包含【本人】那一行。同场其他玩家的 UID 与昵称一律丢弃，
        只保留人数、阵营集合这类聚合数字。

    实现要点：
      - 值名带 hash 后缀会随版本变化，一律按前缀查找，不硬编码全名。
      - 必须用 .NET RegistryKey.GetValue。Get-ItemProperty 在本机会对
        Int64 值抛 "Unable to cast Int64 to Int32"。
      - 兼容 Windows PowerShell 5.1（用户机器上一定有），不依赖 pwsh 7。

    输出：单个 JSON 对象写到 stdout。失败时 ok=false 并带 error。
#>
[CmdletBinding()]
param(
    # 只输出本人最近 N 场，默认全部（注册表本身只存最近 10 场）
    [int]$Limit = 0
)

$ErrorActionPreference = 'Stop'
$RegPath = 'Software\Pixel Gun Team\Pixel Gun 3D'

function Fail([string]$msg) {
    @{ ok = $false; error = $msg } | ConvertTo-Json -Depth 5 -Compress
    exit 0
}

try {
    $reg = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($RegPath)
} catch {
    Fail "Could not open the registry: $($_.Exception.Message)"
}
if (-not $reg) { Fail 'Game registry key not found. Launch Pixel Gun 3D and sign in at least once first.' }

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
    # 注意：ConvertFrom-Json 的 -Depth 参数是 PowerShell 6 才加的，
    # 5.1 上会直接抛异常。这里必须不带 -Depth。
    try { return $s | ConvertFrom-Json } catch { return $null }
}

function To-Int($v) {
    if ($null -eq $v) { return $null }
    try { return [int64]$v } catch { return $null }
}

# ---------- 本人身份 ----------

$uid = $null
foreach ($n in ($allNames | Where-Object { $_ -like 'Leaderboard2023.*.Data.*' })) {
    if ($n -match '\.Data\.(\d+)_h\d+$') { $uid = $Matches[1]; break }
}
$playerName = $null
$pj = Get-Json (Find-Name 'Player_Info_Slot_Key_Nov2018_*')
if ($pj -and $pj.n) { $playerName = [string]$pj.n }

if (-not $uid) {
    $reg.Close()
    Fail 'Could not identify your game account ID. Make sure you are signed in and have reached the main menu once.'
}

# ---------- 逐场历史（只取本人行） ----------

$histName = Find-Name 'slot_match_history_key_*'
$histJson = Get-Json $histName
$rows = @()

if ($histJson -and $histJson.h) {
    foreach ($m in $histJson.h) {
        $mine = $m.p | Where-Object { [string]$_.i -eq $uid } | Select-Object -First 1
        if (-not $mine) { continue }

        $teamSet = @($m.p | ForEach-Object { To-Int $_.t } | Sort-Object -Unique)

        $rows += [ordered]@{
            ts     = To-Int $m.t
            modeId = To-Int $m.m
            result = To-Int $m.r
            c      = To-Int $m.c
            rawP   = To-Int $mine.p
            score  = To-Int $mine.s
            kills  = To-Int $mine.k
            deaths = To-Int $mine.d
            team   = To-Int $mine.t
            rows   = @($m.p).Count
            teams  = $teamSet
        }
    }
}

$rows = @($rows | Sort-Object { $_.ts })
if ($Limit -gt 0 -and $rows.Count -gt $Limit) {
    $rows = @($rows | Select-Object -Last $Limit)
}

# ---------- 官方锦标赛档案（不含全球榜他人数据） ----------

$tournaments = @()
foreach ($n in ($allNames | Where-Object { $_ -like 'Leaderboard2023.*.Data.*' } | Sort-Object)) {
    $j = Get-Json $n
    if (-not $j) { continue }
    $tournaments += [ordered]@{
        key    = ($n -replace '_h\d+$', '')
        type   = if ($j.m) { [string]$j.m.type } else { $null }
        season = if ($j.m) { To-Int $j.m.season } else { $null }
        po     = if ($j.mp) { To-Int $j.mp.po } else { $null }
        maxPo  = if ($j.mp) { To-Int $j.mp.max_po } else { $null }
        pl     = if ($j.mp) { To-Int $j.mp.pl } else { $null }
        lg     = if ($j.mp) { To-Int $j.mp.lg } else { $null }
        pt     = if ($j.mp) { To-Int $j.mp.pt } else { $null }
        cfa    = To-Int $j.cfa
    }
}

# ---------- 奖杯之路 / 模式中心 ----------

$trophyRoad = Get-Json (Find-Name 'GMH_Tournament_Trophy_Road_Slot_FEB_2024_*')
$roadOut = $null
if ($trophyRoad) {
    $roadOut = [ordered]@{
        id = To-Int $trophyRoad.id
        tb = To-Int $trophyRoad.tb
        lp = To-Int $trophyRoad.lp
    }
}

# UtDiSl 里 [230] 是已参与赛季列表，[228] 是 gmh_local_* 条目，
# 二者可作为锦标赛参与的旁证。只取这两项，不搬整个数组。
$utName = Find-Name 'UtDiSl_2018_*'
$ut = Get-Json $utName
$utOut = $null
if ($ut) {
    # UtDiSl 的每个元素本身是「JSON 字符串」，不是数组，需要二次解析。
    $seasonsPlayed = @()
    $gmhEntries = @()
    foreach ($idx in @('230', '228')) {
        if (-not ($ut.PSObject.Properties.Name -contains $idx)) { continue }
        $raw = $ut.$idx
        $arr = $null
        if ($raw -is [string]) { try { $arr = $raw | ConvertFrom-Json } catch { $arr = $null } }
        else { $arr = $raw }
        if ($null -eq $arr) { continue }
        if ($idx -eq '230') { $seasonsPlayed = @($arr | ForEach-Object { To-Int $_ }) }
        else { $gmhEntries = @($arr | ForEach-Object { [string]$_ }) }
    }
    $utOut = [ordered]@{ seasonsPlayed = $seasonsPlayed; gmhEntries = $gmhEntries }
}

# ---------- 计数器（用于挂机/异常的辅助信号，不参与计分） ----------

$counters = [ordered]@{}
foreach ($pat in @('CountMatch_*', 'PlayTime_*', 'PlayTimeInMatch_*')) {
    $n = Find-Name $pat
    if ($n) { $counters[($n -replace '_h\d+$', '')] = Get-Raw $n }
}

$out = [ordered]@{
    ok           = $true
    reader       = 1
    capturedAt   = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    uid          = $uid
    playerName   = $playerName
    gameVersion  = Get-Raw (Find-Name 'VersionRegistrationKey*')
    historyKey   = $histName
    matches      = $rows
    tournaments  = $tournaments
    trophyRoad   = $roadOut
    modeHub      = $utOut
    counters     = $counters
}

$reg.Close()
$out | ConvertTo-Json -Depth 12 -Compress