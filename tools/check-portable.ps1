# 在一次性目录测试实际启动器与 CEF，禁止复用个人数据目录。
param([Parameter(Mandatory)][string]$Zip, [string]$TempRoot = $env:TEMP)
$ErrorActionPreference = 'Stop'
$TempRoot = (Resolve-Path -LiteralPath $TempRoot).Path
$root = Join-Path $TempRoot ('portable-check-' + [guid]::NewGuid())
$previous = $env:MUSICPLAYER_USER_DATA
$payload = Join-Path $root 'current\WeirdMusic.exe'
function Get-TestPlayer {
    Get-Process -Name WeirdMusic -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $payload }
}
try {
    $env:MUSICPLAYER_USER_DATA = $null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $Zip).Path, $root)
    if (!(Test-Path -LiteralPath "$root\.portable") -or !(Test-Path -LiteralPath $payload) -or
        (Test-Path -LiteralPath "$root\userdata.txt") -or (Get-ChildItem -LiteralPath $root -Filter *.dll)) {
        throw '便携包目录不符合要求'
    }
    foreach ($pass in 1,2) {
        $data = Join-Path $root "data"
        if ($pass -eq 2) {
            $data = Join-Path $root '自选数据目录'
            Set-Content -LiteralPath "$root\userdata.txt" -Value $data -Encoding utf8
        }
        Start-Process -FilePath "$root\WeirdMusic.exe" -WorkingDirectory $TempRoot -WindowStyle Hidden
        for ($i = 0; $i -lt 120; $i++) {
            Start-Sleep -Milliseconds 500
            $app = Get-TestPlayer | Select-Object -First 1
            if ($app.MainWindowHandle -and $app.MainWindowTitle -eq '音乐播放器' -and (Test-Path -LiteralPath "$data\Cache") -and
                (Get-Process CefSharp.BrowserSubprocess -ErrorAction SilentlyContinue | Where-Object Path -eq "$root\current\CefSharp.BrowserSubprocess.exe")) { break }
        }
        if ($i -eq 120) { throw "播放器启动或数据路径校验失败 $data" }
        Start-Sleep -Seconds 2
        $app.Refresh()
        Write-Host "启动成功 $($app.MainWindowTitle) $data"
        if (!$app.CloseMainWindow() -or !$app.WaitForExit(20000)) { throw '播放器未正常退出' }
    }
} finally {
    $env:MUSICPLAYER_USER_DATA = $previous
    if ((Split-Path -Parent $root) -eq $TempRoot -and (Split-Path -Leaf $root) -match '^portable-check-[0-9a-f-]{36}$' -and (Test-Path -LiteralPath $root)) {
        Get-TestPlayer | Stop-Process
        Start-Sleep -Seconds 1
        Remove-Item -LiteralPath $root -Recurse -Force
    }
}
