<#
.SYNOPSIS
  EasyMarkdownReview の通信状況を確認します（外部への接続が無いことの確認用）。

.DESCRIPTION
  実行中の EasyMarkdownReview と、その子プロセス（WebView2: msedgewebview2.exe）が持つ
  TCP 接続・UDP エンドポイントを一覧表示し、ループバック（127.0.0.1 / ::1）以外への
  接続があれば警告します。外部への接続が見つかった場合は終了コード 1 を返します。

  ファイル共有（SMB）の接続は Windows の System プロセスが持つため、アプリのプロセスには
  出てきません。監視中に新しく現れた SMB の接続（445・139 番）も「要確認」として表示します。

  アプリを起動し、ファイルを開く・比較する・Mermaid 図を表示するなどの操作をしながら
  -Watch を付けて実行すると、操作中に外部通信が発生しないことを確認できます。

.PARAMETER Watch
  指定した秒数のあいだ 1 秒ごとに監視を続けます（0 の場合は 1 回だけ確認）。

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\check-network.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\check-network.ps1 -Watch 120
#>
[CmdletBinding()]
param(
  [int]$Watch = 0,
  [string[]]$ProcessName = @('easy-markdown-review', 'EasyMarkdownReview')
)

$ErrorActionPreference = 'Stop'

function Get-AppProcessTree {
  $all = Get-CimInstance Win32_Process
  $roots = @($all | Where-Object { $ProcessName -contains [IO.Path]::GetFileNameWithoutExtension($_.Name) })
  if ($roots.Count -eq 0) { return @() }
  $result = New-Object System.Collections.Generic.List[object]
  $queue = New-Object System.Collections.Generic.Queue[object]
  foreach ($r in $roots) { $queue.Enqueue($r) }
  $seen = @{}
  while ($queue.Count -gt 0) {
    $p = $queue.Dequeue()
    if ($seen.ContainsKey([int]$p.ProcessId)) { continue }
    $seen[[int]$p.ProcessId] = $true
    $result.Add($p)
    foreach ($c in ($all | Where-Object { $_.ParentProcessId -eq $p.ProcessId })) { $queue.Enqueue($c) }
  }
  return $result
}

function Test-LocalAddress([string]$addr) {
  if ([string]::IsNullOrEmpty($addr)) { return $true }
  if ($addr -eq '0.0.0.0' -or $addr -eq '::' -or $addr -eq '*') { return $true }
  if ($addr -like '127.*' -or $addr -eq '::1' -or $addr -like '::ffff:127.*') { return $true }
  return $false
}

function Invoke-Check {
  $procs = @(Get-AppProcessTree)
  if ($procs.Count -eq 0) {
    Write-Host "EasyMarkdownReview が起動していません。アプリを起動してから実行してください。" -ForegroundColor Yellow
    return $null
  }
  $pids = @($procs | ForEach-Object { [int]$_.ProcessId })
  $names = @{}
  foreach ($p in $procs) { $names[[int]$p.ProcessId] = $p.Name }

  $tcp = @(Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { $pids -contains [int]$_.OwningProcess })
  $udp = @(Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $pids -contains [int]$_.OwningProcess })

  $rows = @()
  foreach ($c in $tcp) {
    $external = -not (Test-LocalAddress $c.RemoteAddress)
    $rows += [pscustomobject]@{
      判定     = $(if ($external) { '外部' } else { 'ローカル' })
      種別     = 'TCP'
      状態     = [string]$c.State
      プロセス = '{0} ({1})' -f $names[[int]$c.OwningProcess], $c.OwningProcess
      ローカル = '{0}:{1}' -f $c.LocalAddress, $c.LocalPort
      接続先   = '{0}:{1}' -f $c.RemoteAddress, $c.RemotePort
    }
  }
  foreach ($u in $udp) {
    # UDP は接続先を持たないため、ループバック以外で待ち受けている場合のみ注意として表示
    $external = -not (Test-LocalAddress $u.LocalAddress)
    $rows += [pscustomobject]@{
      判定     = $(if ($external) { '要確認' } else { 'ローカル' })
      種別     = 'UDP'
      状態     = '-'
      プロセス = '{0} ({1})' -f $names[[int]$u.OwningProcess], $u.OwningProcess
      ローカル = '{0}:{1}' -f $u.LocalAddress, $u.LocalPort
      接続先   = '-'
    }
  }
  return [pscustomobject]@{ Processes = $procs; Rows = $rows }
}

function Get-SmbConnections {
  @(Get-NetTCPConnection -OwningProcess 4 -ErrorAction SilentlyContinue |
    Where-Object { ($_.RemotePort -eq 445 -or $_.RemotePort -eq 139) -and -not (Test-LocalAddress $_.RemoteAddress) } |
    ForEach-Object { '{0}:{1}' -f $_.RemoteAddress, $_.RemotePort })
}

$found = $false
$smbBefore = @{}
foreach ($k in (Get-SmbConnections)) { $smbBefore[$k] = $true }
$deadline = (Get-Date).AddSeconds([Math]::Max(0, $Watch))
$reported = @{}
do {
  $r = Invoke-Check
  if ($null -eq $r) { exit 2 }
  if (-not $reported.ContainsKey('procs')) {
    $reported['procs'] = $true
    Write-Host "対象プロセス:" -ForegroundColor Cyan
    $r.Processes | ForEach-Object { Write-Host ("  {0,-28} PID {1}" -f $_.Name, $_.ProcessId) }
    Write-Host ""
  }
  $ext = @($r.Rows | Where-Object { $_.判定 -eq '外部' })
  if ($Watch -le 0) {
    if ($r.Rows.Count -eq 0) {
      Write-Host "通信は見つかりませんでした（TCP 接続・UDP エンドポイントなし）。" -ForegroundColor Green
    } else {
      $r.Rows | Sort-Object 判定, 種別 | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
    }
  }
  foreach ($e in $ext) {
    $key = "$($e.プロセス)|$($e.接続先)"
    if (-not $reported.ContainsKey($key)) {
      $reported[$key] = $true
      Write-Host ("[警告] 外部への接続: {0} → {1}（{2}）" -f $e.プロセス, $e.接続先, $e.状態) -ForegroundColor Red
    }
  }
  if ($ext.Count -gt 0) { $found = $true }
  foreach ($k in (Get-SmbConnections)) {
    if (-not $smbBefore.ContainsKey($k) -and -not $reported.ContainsKey("smb|$k")) {
      $reported["smb|$k"] = $true
      $found = $true
      Write-Host ("[警告] 新しいファイル共有（SMB）の接続: System → {0}（ほかのアプリの可能性もあります）" -f $k) -ForegroundColor Red
    }
  }
  if ($Watch -gt 0) { Start-Sleep -Seconds 1 }
} while ($Watch -gt 0 -and (Get-Date) -lt $deadline)

Write-Host ""
if ($found) {
  Write-Host "外部への接続が検出されました。上記の接続先を確認してください。" -ForegroundColor Red
  exit 1
}
Write-Host "外部への接続はありません。" -ForegroundColor Green
exit 0
