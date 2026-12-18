# 打包

> 返回 [项目 README](../README.md)

## 导出给别的电脑用（便携包）

一条命令：

```powershell
pnpm package        # = tools/make-package.ps1
```

它会依次做四件事：

1. `pnpm --filter renderer build` —— 构建前端；
2. `dotnet publish -c Release -r win-x64 --self-contained true` —— **自包含发布**，.NET 运行时和 CEF 一起进 `dist\`；
3. 把 `ffmpeg.exe` 拷进 `dist\bin\`（B站 AAC 音轨必须靠它实时转码），找到**独立版** `yt-dlp.exe` 也一并拷进去；
4. 写一份 `dist\使用说明.txt`，然后压缩成 `artifacts\music-player-<版本>-win-x64.zip`。

产物两份，二选一给人都行：

| 产物 | 用法 | 实测体积 |
| --- | --- | --- |
| `dist\` | 整个目录拷走（或在别的机器上直接运行），双击 `MusicPlayer.Host.exe` | 766 MB |
| `artifacts\music-player-<版本>-win-x64.zip` | 发给别人；资源管理器「全部解压缩」后双击 exe | 321 MB |

> 体积大头是 CEF（约 500 MB）和 ffmpeg full build（217 MB）。想瘦身见下方 `-FfmpegPath`。

常用参数：

```powershell
pwsh -File tools/make-package.ps1 -NoZip      # 只出 dist\，本地先验一遍
pwsh -File tools/make-package.ps1 -NoWebBuild # 前端已构建过，省掉一次
pwsh -File tools/make-package.ps1 -NoFfmpeg   # 不打 ffmpeg（包小一点，B站 AAC 播不了）
pwsh -File tools/make-package.ps1 -FfmpegPath D:\ffmpeg-essentials\ffmpeg.exe  # 换精简 ffmpeg
```

`ffmpeg` 只需要 **AAC 解码 + WAV 输出**，装 `ffmpeg-release-essentials` 一类的精简构建就够，体积能小一半以上。

**目标机器要求**（包里已含 .NET 运行时，只有两条）：

- Windows 10 / 11 x64；
- VC++ 2015–2022 可再发行组件 x64（CefSharp 依赖，绝大多数机器已有；缺了会提示 `vcruntime140.dll`，装 [vc_redist.x64.exe](https://aka.ms/vs/17/release/vc_redist.x64.exe) 即可）。

**外部工具怎么被找到**（`host/BundledTools.cs`）——按顺序命中：

1. 环境变量 `MUSICPLAYER_FFMPEG` / `MUSICPLAYER_YTDLP`；
2. exe 同目录；
3. exe 同目录的 `bin\`；
4. `PATH`；
5. 安装位置兜底（WinGet 的 `Gyan.FFmpeg*`、`%APPDATA%\Python\Python313\Scripts`、`python -m yt_dlp`）。

所以给别人的包只要把 `ffmpeg.exe` / `yt-dlp.exe` 丢进 exe 旁边或 `bin\` 就行，**不用改 PATH、不用重启**。

| 依赖 | 是否内置 | 不装的后果 |
| --- | --- | --- |
| `ffmpeg` | 自动带上（本机找得到时） | B站音轨（AAC）无法转码，播不了 |
| `yt-dlp` | 只认独立 exe（≥ 2 MB），本机没装就不内置 | YouTube 搜索 / 播放不可用，B站不受影响 |
| .NET 8 桌面运行时 | 已随包（自包含发布） | — |

> **yt-dlp 有个坑**：`pip install --user` 装出来的 `%APPDATA%\Python\Python313\Scripts\yt-dlp.exe` 只有 0.1 MB，是个「启动垫片」——它靠本机 Python 跑 `yt_dlp` 模块，打进包里到没装 Python 的机器上直接不能用。脚本已经按体积把它过滤掉了；要内置就用独立 exe 版（约 17 MB）：
>
> ```powershell
> Invoke-WebRequest https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe -OutFile dist\bin\yt-dlp.exe
> ```
>
> 或者干脆不内置，让使用者自己丢进 `bin\`；`dist\使用说明.txt` 里已经把这条写好了。

**别忘了这几件事**：

- 不能只把 exe 拷走：`web\`（前端产物）、`libcef.dll`、`CefSharp.BrowserSubprocess.exe`、`locales\` 等必须跟 exe 同目录。
- 别放在 `C:\Program Files` 之类无写权限的目录：程序目录没写权限时连 `userdata.txt` 都存不下。
- **第一次启动会让使用者选数据目录**（默认 `D:\MusicPlayerData`），选择记在 exe 同目录的 `userdata.txt`；整个文件夹拷走时这个选择跟着走，到了新机器如果那个盘没有，会自动重新弹框。没有 D 盘又不选的话回退 `%LOCALAPPDATA%\MusicPlayer\ver2`。
- 想要「整个文件夹拷进 U 盘就走」的纯便携模式：在 exe 同目录放一个空文件 `portable.txt`，数据会落在该目录的 `data\`（详见[数据与设置](data-directory.md)）。
- 打包后建议在**没装 SDK 的机器**上双击验一次：首次启动可见搜索栏、歌单侧栏和播放条，能播本地文件、B站能播（有 ffmpeg 时）。
- 还想要 `setup.exe` 安装包（开始菜单 / 卸载项）？本仓库暂未做，`dist\` 可直接喂给 Inno Setup 或 WiX 生成。

> 2026-11-01 实测：`pnpm package` 跑通，`dist\MusicPlayer.Host.exe --user-data <可写目录>` 能正常出窗口、CEF profile 与 `logs\` 都自动建好。注意**数据目录必须可写**，不可写时启动会直接弹「无法创建数据目录 / 数据目录不可写」并退出，此时用 `--user-data` 指到可写位置。
