# Windows 发布

> 返回 [项目 README](../README.md)

## 给用户的两个文件

| 文件 | 使用方式 |
| --- | --- |
| `WeirdMusic-win-Setup.exe` | 中文向导优先选择本机固定 D 盘，显示安装预留与剩余空间。点「浏览」可换上级目录。安装到当前账户后创建桌面与开始菜单快捷方式，通过 Windows「已安装的应用」卸载。 |
| `WeirdMusic-win-Portable.zip` | 全部解压到可写目录，双击根目录的 `WeirdMusic.exe`。右键该文件可以手动创建快捷方式。 |

目标平台为 Windows 10 / 11 x64，已内置 .NET 和 CEF。向导使用 Windows 自带的 .NET Framework，将内嵌的 Velopack 安装程序临时放在目标目录的上一级，调用 `--installto` 安装。目标必须为空，且上级目录可写。已有版本请从设置页更新。安装版声明 VC++ 运行库依赖。便携版若缺少 vcruntime140.dll，请安装 [微软 VC++ x64 运行库](https://aka.ms/vs/17/release/vc_redist.x64.exe)。

启动器始终在根目录，DLL、网页和随附工具位于 `current`。请保留隐藏的 `.portable` 和 `Update.exe`。部分解压工具会显示隐藏文件。便携版使用旁边的 `data`，安装版的数据目录独立于程序。旧版自定义路径可以在「设置 → 数据目录」重新指定，重启生效。切换路径不会搬移文件，详见[数据目录](data-directory.md)。

## 构建

在 Windows 项目根目录执行 `pnpm package`。脚本从 [宿主项目](../host/MusicPlayer.Host.csproj) 读取版本、名称和 Velopack 版本，首次运行会安装匹配的 vpk 到 `artifacts/tools`。前端和宿主从全新暂存目录打包，不使用旧的 `dist`。产物位于 `artifacts/releases`。本地验收请使用单独的输出目录，正式版不要复用版本号。

```powershell
pnpm package
# 只生成便携版及更新包
pnpm package:portable -ReleaseDir D:\DevTemp\portable-build
# 已有工具时可指定路径，跳过前端构建前先确保 renderer/dist 为最新
pwsh -File tools/make-package.ps1 -VpkPath D:\DevTools\vpk.exe -NoWebBuild -ReleaseDir D:\DevTemp\test-build
pwsh -File tools/check-portable.ps1 -Zip artifacts\releases\WeirdMusic-win-Portable.zip -TempRoot D:\DevTemp
powershell -NoProfile -File tools/check-setup.ps1 -Setup artifacts\releases\WeirdMusic-win-Setup.exe -TempRoot D:\DevTemp
```

脚本优先使用 `MUSICPLAYER_FFMPEG` 和 `MUSICPLAYER_YTDLP`，也会检查 PATH。可用 `-FfmpegPath` 指定精简构建。省略 FFmpeg（`-NoFfmpeg`）会影响 AAC 转码。yt-dlp 只打包独立 exe，缺少时部分 YouTube 功能不可用。自行添加的外部工具请放在更新目录外，通过环境变量或 PATH 指向，避免升级时被覆盖。

打包命令只生成本地文件。对外分发前检查依赖许可、代码签名与目标机运行效果。

## 发布更新

安装版默认启动后异步检查，便携版默认手动检查。「设置 → 软件更新」可切换自动检查，查看版本、完整包大小与更新说明。用户点击下载后，Velopack 优先尝试增量，有需要时回退到完整包。首次便携更新通常需要完整包。下载完成可立即重启，或正常退出，等下次启动自动安装。网络故障和下载校验失败不影响当前版本的使用。开发模式及自定义前端不提供更新入口。

1. 修改 `host/MusicPlayer.Host.csproj` 的 `Version`。在原发布目录保留上一正式版的完整 nupkg 与索引，执行 `pnpm package -ReleaseNotes 更新说明.md`。首版无需旧包。
2. 在 [GitHub Releases](https://github.com/OMGUYISGAY111/weirdMusicPlayer/releases) 创建对应版本的草稿，附上安装包、便携 ZIP、`releases.win.json`、本版完整 nupkg 和本版生成的 delta nupkg。保留原文件名。完整包必须始终可下载。
3. 核对产物后发布为最新正式版。客户端通过 `releases/latest/download/` 获取清单和包，不需要仓库令牌。未发布清单时会显示暂时无法读取。请保护仓库发布权限并使用受信任的签名流程，包校验本身不能证明发布者身份。

离线回归可运行 `pwsh -File tools/check-update.ps1 -TempRoot D:\DevTemp`。脚本使用小型测试程序和本地源，验证损坏包拒绝、增量升级、重启和数据保留。界面回归在 Vite 开发服务上运行 `node tools/ui-check/searchBar.mjs --updates --chrome "<Chrome 路径>"`，使用模拟宿主。
