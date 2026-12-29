# 发布目录只放可分发产物。用全新的暂存目录，避免打入旧版 DLL、用户数据和凭据。
[CmdletBinding()]
param(
    [ValidateSet('Release','Debug')][string]$Configuration = 'Release',
    [ValidateSet('win-x64')][string]$Runtime = 'win-x64',
    [switch]$NoWebBuild,
    [switch]$NoFfmpeg,
    [string]$FfmpegPath,
    [switch]$PortableOnly,
    [string]$ReleaseDir,
    [string]$ReleaseNotes,
    [string]$VpkPath
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$project = Join-Path $repo 'host\MusicPlayer.Host.csproj'
$artifacts = Join-Path $repo 'artifacts'
if (!$ReleaseDir) { $ReleaseDir = Join-Path $artifacts 'releases' }
$ReleaseDir = [IO.Path]::GetFullPath($ReleaseDir)
$proj = ([xml](Get-Content -LiteralPath $project -Raw -Encoding UTF8)).Project
$name = $proj.PropertyGroup.ReleaseName
$version = $proj.PropertyGroup.Version
$toolVersion = ($proj.ItemGroup.PackageReference | Where-Object Include -eq Velopack).Version
$icon = Join-Path $repo "host\$name.ico"
if (!$name -or !$version -or !$toolVersion) { throw '项目缺少发布名、版本或 Velopack 依赖。' }
if (Test-Path (Join-Path $ReleaseDir "$name-$version-full.nupkg")) {
    throw "此目录已有 $version，请提升项目版本或用 -ReleaseDir 指向新的测试目录。"
}
if ($ReleaseNotes) { $ReleaseNotes = (Resolve-Path -LiteralPath $ReleaseNotes).Path }
foreach ($drive in @('C:\', $artifacts, $ReleaseDir) | ForEach-Object { [IO.Path]::GetPathRoot($_) } | Sort-Object -Unique) {
    $free = [IO.DriveInfo]::new($drive).AvailableFreeSpace
    Write-Host "$drive 剩余 $([Math]::Round($free / 1GB, 1)) GiB"
    if ($free -lt 5GB -and $drive -in @([IO.Path]::GetPathRoot($artifacts),[IO.Path]::GetPathRoot($ReleaseDir))) {
        throw '打包盘可用空间不足 5 GiB，已停止。'
    }
}
function Write-Step($text) {
    Write-Host ''
    Write-Host "==> $text" -ForegroundColor Cyan
}

function Get-FfmpegPath {
    $fromEnv = $env:MUSICPLAYER_FFMPEG
    if ($fromEnv -and (Test-Path -LiteralPath $fromEnv)) { return (Resolve-Path -LiteralPath $fromEnv).Path }

    foreach ($dir in ($env:PATH -split ';')) {
        if (-not $dir) { continue }
        $candidate = Join-Path $dir.Trim() 'ffmpeg.exe'
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }

    $winget = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
    if (Test-Path -LiteralPath $winget) {
        foreach ($pkg in (Get-ChildItem -LiteralPath $winget -Directory -Filter 'Gyan.FFmpeg*' -ErrorAction SilentlyContinue)) {
            $found = Get-ChildItem -LiteralPath $pkg.FullName -Recurse -Filter 'ffmpeg.exe' -File -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }

    return $null
}

function Get-YtDlpPath {
    # 只认独立 exe（官方 release 约 17MB）。pip 安装出来的
    # %APPDATA%\Python\...\Scripts\yt-dlp.exe 只是个 0.1MB 启动垫片，
    # 换台没装 Python 的机器就跑不起来，绝不能打进便携包。
    $minBytes = 2MB

    $fromEnv = $env:MUSICPLAYER_YTDLP
    if ($fromEnv -and (Test-Path -LiteralPath $fromEnv) -and (Get-Item -LiteralPath $fromEnv).Length -ge $minBytes) {
        return (Resolve-Path -LiteralPath $fromEnv).Path
    }

    foreach ($dir in ($env:PATH -split ';')) {
        if (-not $dir) { continue }
        $candidate = Join-Path $dir.Trim() 'yt-dlp.exe'
        if ((Test-Path -LiteralPath $candidate) -and (Get-Item -LiteralPath $candidate).Length -ge $minBytes) {
            return $candidate
        }
    }

    # 本机是 pip 版（找到的只是垫片）时返回 null，交给下面的引导提示
    return $null
}


$stage = Join-Path $artifacts ('stage-' + [guid]::NewGuid())
$dist = Join-Path $stage 'payload'
$null = New-Item -ItemType Directory -Path $stage
$oldTemp = $env:TEMP
$oldTmp = $env:TMP
Push-Location $repo
try {
    $env:TEMP = $env:TMP = $stage
    if (!$VpkPath) {
        $toolDir = Join-Path $artifacts "tools\vpk-$toolVersion"
        $VpkPath = Join-Path $toolDir 'vpk.exe'
        if (!(Test-Path -LiteralPath $VpkPath)) {
            & dotnet tool install vpk --version $toolVersion --tool-path $toolDir
            if ($LASTEXITCODE) { throw '无法安装 Velopack CLI' }
        }
    }
    # ---------- 1. 前端 ----------
    if ($NoWebBuild) {
        Write-Step '跳过前端构建（-NoWebBuild）'
        if (-not (Test-Path -LiteralPath (Join-Path $repo 'renderer\dist\index.html'))) {
            throw 'renderer/dist/index.html 不存在，不能跳过前端构建。'
        }
    }
    else {
        Write-Step '构建前端（renderer → dist）'
        & pnpm --filter renderer build
        if ($LASTEXITCODE -ne 0) { throw "前端构建失败（exit $LASTEXITCODE）" }
    }

    # ---------- 2. 自包含发布 ----------
    Write-Step "发布宿主到 临时发布目录\（自包含 $Runtime，目标机器无需安装 .NET）"

    & dotnet publish $project `
        "-p:AssemblyName=$name" `
        -c $Configuration `
        -r $Runtime `
        --self-contained true `
        -p:SelfContained=true `
        -p:PublishSingleFile=false `
        -p:DebugType=none `
        -o $dist
    if ($LASTEXITCODE -ne 0) { throw "dotnet publish 失败（exit $LASTEXITCODE）" }

    # ---------- 3. 随包命令行工具 ----------
    $binDir = Join-Path $dist 'bin'
    $bundled = @()

    if (-not $NoFfmpeg) {
        Write-Step '放入 ffmpeg（B站 AAC 音轨实时转码需要）'
        $ffmpeg = if ($FfmpegPath) { $FfmpegPath } else { Get-FfmpegPath }
        if ($ffmpeg -and (Test-Path -LiteralPath $ffmpeg)) {
            New-Item -ItemType Directory -Path $binDir -Force | Out-Null
            Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $binDir 'ffmpeg.exe') -Force
            $sizeMb = [math]::Round((Get-Item -LiteralPath (Join-Path $binDir 'ffmpeg.exe')).Length / 1MB, 1)
            Write-Host "    已内置 ffmpeg.exe（$sizeMb MB）← $ffmpeg" -ForegroundColor DarkGray
            if ($sizeMb -gt 150) {
                Write-Host '    提示：这是 ffmpeg full build，占了包体大头。想瘦身可换精简构建（只需 AAC 解码 + WAV 输出），' -ForegroundColor DarkGray
                Write-Host '          先下载 ffmpeg-release-essentials 一类的 exe，再用 -FfmpegPath <路径> 指定。' -ForegroundColor DarkGray
            }
            $bundled += 'ffmpeg'
        }
        else {
            Write-Warning ' 没找到 ffmpeg.exe，本包将无法播放 B站（AAC）音轨；装好 ffmpeg 后重跑本脚本即可。'
        }
    }

    Write-Step '检查 yt-dlp（YouTube 搜索 / 播放需要，可选）'
    $ytdlp = Get-YtDlpPath
    if ($ytdlp) {
        New-Item -ItemType Directory -Path $binDir -Force | Out-Null
        Copy-Item -LiteralPath $ytdlp -Destination (Join-Path $binDir 'yt-dlp.exe') -Force
        Write-Host "    已内置 yt-dlp.exe ← $ytdlp" -ForegroundColor DarkGray
        $bundled += 'yt-dlp'
    }
    else {
        Write-Host '    本包不含 yt-dlp（pip 版只是 0.1MB 启动垫片，换台没装 Python 的机器跑不起来，不能随包）。' -ForegroundColor DarkGray
        Write-Host '    要支持 YouTube：将独立 exe 加入 PATH 后重新打包：' -ForegroundColor DarkGray
        Write-Host '    https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -ForegroundColor DarkGray
    }
    foreach ($file in @("$name.exe",'CefSharp.Core.dll','libcef.dll','CefSharp.BrowserSubprocess.exe','web\index.html')) {
        if (!(Test-Path -LiteralPath (Join-Path $dist $file))) { throw "缺少发布文件 $file" }
    }
    $options = @('pack','--skip-updates','--packId',$name,'--packVersion',$version,'--runtime',$Runtime,
        '--packTitle',$name,'--mainExe',"$name.exe",'--icon',$icon,'--outputDir',$ReleaseDir,
        '--packDir',$dist,'--shortcuts','Desktop,StartMenuRoot','--framework','vcredist143-x64')
    if ($ReleaseNotes) { $options += @('--releaseNotes',$ReleaseNotes) }
    if ($PortableOnly) { $options += '--noInst' }
    & $VpkPath @options
    if ($LASTEXITCODE) { throw "Velopack 打包失败，退出码 $LASTEXITCODE" }

    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $portable = Join-Path $ReleaseDir "$name-win-Portable.zip"
    $zip = [IO.Compression.ZipFile]::Open($portable, [IO.Compression.ZipArchiveMode]::Update)
    try {
        foreach ($file in @("$name.exe",'.portable','Update.exe',"current/$name.exe",'current/web/index.html')) {
            if (!$zip.GetEntry($file)) { throw "便携包缺少 $file" }
        }
        # Explorer 默认隐藏升级工具，启动器始终可见。解压软件忽略属性也不影响升级。
        foreach ($file in 'Update.exe','.portable') {
            $entry = $zip.GetEntry($file)
            $entry.ExternalAttributes = $entry.ExternalAttributes -bor 2
        }
    } finally { $zip.Dispose() }
    if (!$PortableOnly) {
        # 原生 Setup 只通过 --installto 接受路径。将它作为资源嵌入选盘向导，用户只需下载一个文件。
        $setup = Join-Path $ReleaseDir "$name-win-Setup.exe"
        $wizard = Join-Path $stage 'Setup.exe'
        $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
        & $compiler /nologo /target:winexe /platform:x64 "/win32icon:$icon" "/resource:$setup,installer" "/out:$wizard" "$PSScriptRoot\Setup.cs"
        if ($LASTEXITCODE) { throw '安装向导编译失败' }
        Copy-Item -LiteralPath $wizard -Destination $setup -Force
    }
    Write-Step "发布完成 $ReleaseDir"
} finally {
    Pop-Location
    $env:TEMP = $oldTemp
    $env:TMP = $oldTmp
    if ((Split-Path -Parent $stage) -eq $artifacts -and (Split-Path -Leaf $stage) -match '^stage-[0-9a-f-]{36}$') {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
