# Windows 发布

> 返回 [项目 README](../README.md)

## 给用户的两个文件

| 文件 | 使用方式 |
| --- | --- |
| `WeirdMusic-win-Setup.exe` | 安装到当前账户，创建桌面与开始菜单快捷方式。通过 Windows「已安装的应用」卸载。 |
| `WeirdMusic-win-Portable.zip` | 全部解压到可写目录，双击根目录的 `WeirdMusic.exe`。右键该文件可以手动创建快捷方式。 |

目标平台为 Windows 10 / 11 x64，已内置 .NET 和 CEF。安装版声明 VC++ 运行库依赖。便携版若缺少 vcruntime140.dll，请安装 [微软 VC++ x64 运行库](https://aka.ms/vs/17/release/vc_redist.x64.exe)。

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
```

脚本优先使用 `MUSICPLAYER_FFMPEG` 和 `MUSICPLAYER_YTDLP`，也会检查 PATH。可用 `-FfmpegPath` 指定精简构建。省略 FFmpeg（`-NoFfmpeg`）会影响 AAC 转码。yt-dlp 只打包独立 exe，缺少时部分 YouTube 功能不可用。自行添加的外部工具请放在更新目录外，通过环境变量或 PATH 指向，避免升级时被覆盖。

打包命令只生成本地文件。对外分发前检查依赖许可、代码签名与目标机运行效果。
