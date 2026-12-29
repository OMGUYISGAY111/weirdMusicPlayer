# Windows PowerShell 5.1 与向导共用 .NET Framework，加载真实窗体，不触碰注册表和快捷方式。
param([Parameter(Mandatory)][string]$Setup, [string]$TempRoot = $env:TEMP, [switch]$Isolated)
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath $Setup).Path
$TempRoot = (Resolve-Path -LiteralPath $TempRoot).Path
if (!$Isolated) {
    # 在独立进程中验证本机构建，避免 CLR 锁住正式产物或受工作区路径影响。
    $source = Get-Item -LiteralPath $path
    if ($source.PSIsContainer -or $source.PSDrive.DisplayRoot -or $path.StartsWith('\\') -or
        (Get-Item -LiteralPath $path -Stream Zone.Identifier -ErrorAction SilentlyContinue)) {
        throw '仅支持检查本机生成的安装包。'
    }
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($TempRoot))
    if ($drive.AvailableFreeSpace -lt ($source.Length + 256MB)) { throw '测试盘可用空间不足。' }
    $dir = New-Item -ItemType Directory -Path (Join-Path $TempRoot ('setup-check-' + [guid]::NewGuid()))
    $copy = Join-Path $dir.FullName 'Setup.exe'
    try {
        Copy-Item -LiteralPath $path -Destination $copy
        if ((Get-FileHash -LiteralPath $copy).Hash -ne (Get-FileHash -LiteralPath $path).Hash) {
            throw '测试副本与原包不一致。'
        }
        & powershell.exe -NoProfile -File $PSCommandPath -Setup $copy -TempRoot $TempRoot -Isolated
        if ($LASTEXITCODE) { throw '安装向导检查失败。' }
    } finally {
        if (Test-Path -LiteralPath $copy) { Remove-Item -LiteralPath $copy -Force }
        Remove-Item -LiteralPath $dir.FullName
    }
    return
}
Add-Type -AssemblyName System.Windows.Forms
$assembly = [Reflection.Assembly]::LoadFile($path)
$dialog = [Activator]::CreateInstance($assembly.GetType('Setup'), $true)
try {
    $field = $dialog.Controls | Where-Object { $_ -is [Windows.Forms.TextBox] }
    $button = $dialog.AcceptButton
    $note = $dialog.Controls | Where-Object { $_ -is [Windows.Forms.Label] -and $_.Top -gt $field.Top }
    if (!$field -or !$button -or !$note) { throw '未找到安装控件' }
    $field.Text = (Resolve-Path -LiteralPath $PSScriptRoot).Path
    if ($button.Enabled) { throw '不应允许覆盖非空目录' }
    $field.Text = 'D:\'
    if ($button.Enabled) { throw '不应允许选择盘符根目录' }
    $field.Text = Join-Path $TempRoot ('音乐 播放器-' + [guid]::NewGuid())
    if (!$button.Enabled -or $note.Text -notmatch 'GiB') { throw "无法选择空目录 $($note.Text)" }
    Write-Host "PASS 路径校验 $($note.Text)"
    $payload = $assembly.GetManifestResourceStream('installer')
    try {
        if ($payload.ReadByte() -ne 77 -or $payload.ReadByte() -ne 90) { throw '安装资源异常' }
        Write-Host "PASS 内嵌安装程序 $($payload.Length) bytes"
    } finally { $payload.Dispose() }
} finally { $dialog.Dispose() }
