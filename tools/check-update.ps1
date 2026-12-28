# 真实的两版 Velopack 包，离线验证校验失败、增量下载、下次启动升级与用户数据保留。
param([string]$VpkPath, [string]$TempRoot = $env:TEMP)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$proj = ([xml](Get-Content "$repo\host\MusicPlayer.Host.csproj" -Raw -Encoding UTF8)).Project
$version = ($proj.ItemGroup.PackageReference | Where-Object Include -eq Velopack).Version
if (!$VpkPath) { $VpkPath = Join-Path $repo "artifacts\tools\vpk-$version\vpk.exe" }
$TempRoot = (Resolve-Path -LiteralPath $TempRoot).Path
$test = Join-Path $TempRoot ('update-check-' + [guid]::NewGuid())
$null = New-Item -ItemType Directory $test
Push-Location $test
try {
    Copy-Item -LiteralPath "$repo\host\PlayerUpdates.cs" -Destination .
    Copy-Item -LiteralPath "$PSScriptRoot\UpdateProbe.cs" -Destination .
    @"
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework><OutputType>Exe</OutputType>
    <ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup><PackageReference Include="Velopack" Version="$version" /></ItemGroup>
</Project>
"@ | Set-Content Probe.csproj -Encoding utf8
    foreach ($v in '1.0.0','1.0.1') {
        dotnet publish Probe.csproj -c Release "-p:Version=$v" -o app
        if ($LASTEXITCODE) { throw '发布测试程序失败' }
        & $VpkPath pack --skip-updates --noInst -r win-x64 -u Probe -v $v -p app -e Probe.exe -o feed
        if ($LASTEXITCODE) { throw '打包测试程序失败' }
        if ($v -eq '1.0.0') {
            Expand-Archive -LiteralPath feed\Probe-win-Portable.zip -DestinationPath client
        }
    }
    $full = 'feed\Probe-1.0.1-full.nupkg'
    if (!(Test-Path feed\Probe-1.0.1-delta.nupkg)) { throw '没有生成增量包' }
    $null = New-Item -ItemType Directory client\data
    Set-Content client\data\marker.txt 'untouched'
    Set-Content client\fail '1'
    Rename-Item $full 'saved-full'
    Set-Content $full 'broken'
    & .\client\current\Probe.exe
    if ($LASTEXITCODE) { throw '损坏包验证失败' }
    Remove-Item -LiteralPath client\fail
    $null = New-Item -ItemType Directory client\packages -Force
    Copy-Item feed\Probe-1.0.0-full.nupkg client\packages
    # 完整包仍被破坏，只有增量还原成功才会通过。
    & .\client\current\Probe.exe
    if ($LASTEXITCODE) { throw '增量下载失败' }
    & .\client\current\Probe.exe
    for ($i = 0; $i -lt 120 -and !(Test-Path client\done); $i++) { Start-Sleep -Milliseconds 500 }
    if (!(Test-Path client\done) -or (Get-Content client\data\marker.txt) -ne 'untouched') { throw '重启升级检查失败' }
    Write-Host 'PASS 1.0.0 -> 1.0.1'
} finally {
    Pop-Location
    Start-Sleep -Seconds 2
    if ((Split-Path -Parent $test) -eq $TempRoot -and (Split-Path -Leaf $test) -match '^update-check-[0-9a-f-]{36}$') {
        Remove-Item -LiteralPath $test -Recurse -Force
    }
}
