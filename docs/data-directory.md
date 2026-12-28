# 数据与设置

> 返回 [项目 README](../README.md)

## 数据目录（CEF profile / 缓存 / localStorage）

安装版优先使用 **`D:\MusicPlayerData`**，便携版默认使用启动器旁的 **`data`**。随时可在「设置 → 数据目录」里更改。优先级从高到低如下。

| 优先级 | 方式 | 例子 |
| --- | --- | --- |
| 1 | 命令行 `--user-data <dir>` | `MusicPlayer.Host.exe --user-data E:\MusicPlayerData` |
| 2 | 环境变量 `MUSICPLAYER_USER_DATA` | `$env:MUSICPLAYER_USER_DATA='E:\MusicPlayerData'` |
| 3 | 用户在设置面板 / 首次启动时选过的目录（`userdata.txt`） | 双击启动的正常路径 |
| 4 | 便携包，或旧版程序旁有 `portable.txt` | 数据落在 `启动器目录\data` |
| 5 | 默认 `D:\MusicPlayerData` | 已存在且可写时静默沿用，不弹框 |
| 6 | 兜底 `%LOCALAPPDATA%\MusicPlayer\ver2` | 没有 D 盘 / 默认目录不可写时 |

**第一次启动**（默认目录还不存在、也没配过）会弹这个框，选完记进 `userdata.txt`，以后不再问：

![首次启动选择数据目录](datadir-picker.png)

- 弹框只在**真正需要**时出现：默认目录已存在且可写、或者已经记住过选择，都直接启动，不打扰。
- 想主动再选一次：`MusicPlayer.Host.exe --pick-user-data`；或者在「设置 → 数据目录」点「更改…」。
- 安装版把 `userdata.txt` 记在 `%LOCALAPPDATA%\MusicPlayer\ver2`，便携版记在启动器旁，开发版仍在宿主旁。支持相对启动器的路径和 `%USERPROFILE%` 等环境变量。请勿把数据存入会被替换的 `current` 或 `packages`。
- 改完要**重启播放器**才生效——CEF 的 profile 路径在进程启动时就定了。设置面板会直接提示这一点。
- 被 `--user-data` / 环境变量指定时（优先级 1、2），设置面板会显示黄色警告：那种情况下在界面里改目录不会生效，得先去掉参数/变量。
- 上次选的目录**失效**（U 盘拔了、盘符变了）不会直接启动失败，会重新弹框让你选；只是目录被删了、盘还在的话会自动重建，不打扰。
- **默认值的兜底**：D 盘不存在或目录不可写时，自动回退 `%LOCALAPPDATA%\MusicPlayer\ver2`，回退结果写在来源标签里（如「D:\MusicPlayerData 不可用，已回退 LOCALAPPDATA」）。而**显式指定**的路径（1、2 两种）不可用时会直接报错，不会偷偷换位置。连兜底都不可写时给出明确错误，让你用 `--user-data` 指定目录。
- **相对路径按 exe 所在目录解析**（不是当前工作目录），所以 `--user-data data` 就是 `exe目录\data`。
- 页面「运行环境」卡片会显示当前实际用的目录和它来自哪种配置（命令行 / 环境变量 / 自定义目录 / 便携模式 / 默认位置），排查时一眼就能看到：

  ![数据目录来源](datadir.png)

- 设置面板里的「数据目录」区块（当前目录、来源、打开、更改）：

  ![设置面板·数据目录](settings-datadir.png)

- 想搬走已有数据：先关掉应用，把旧目录整个拷到新位置，再用上面的方式指过去即可（缓存可以不清，CEF 会自己校验）。从旧版升级过来时，把 `%LOCALAPPDATA%\MusicPlayer\ver2` 里的内容拷进 `D:\MusicPlayerData` 即可延续登录态。
- 界面设置（目前是 YouTube Cookie 文件 / 浏览器、下载目录）存在目录里的 `settings.json`，与 CEF 缓存、`logs` 诊断日志放在一起；删掉它即回到「未配置」，拷到别的机器也能带走。
- 下载的音频默认落在同一目录的 `downloads\`（设置 → 下载里可以改到别处）；换机器时想连下载一起带走，把那个目录拷过去即可。
- 封面缓存在同一目录的 `covers\`（文件名是地址的 SHA-256）。删掉它只会让封面重新下载，不影响歌单和队列；换机器时想连封面一起带走，把整个目录拷过去即可。
- 播放列表存在同一目录里 CEF profile 的 localStorage（换目录 / 清站点数据会丢），跨机器搬家用搜索页的「导出 / 导入」。
- 注意事项：路径含中文没问题（已实测 `D:\code\项目\音乐播放器\...` 可用）；不要指向网络盘 / OneDrive 同步目录 / 只读盘，CEF 对缓存目录的写入要求较高，容易启动失败。目录不可写时会弹出带完整路径的中文错误提示，而不是 CEF 内部的报错。

## 设置面板（右上角齿轮）

- 点击搜索栏右侧、播放条更多菜单或播放器调试页中的「设置」按钮打开；`Esc` 或点遮罩关闭。
- **播放器皮肤**在本机自动保存，浏览器预览也可切换。**数据目录**需重启后生效，**下载目录**改完立即生效，**YouTube 登录**可选择不配置、Cookie 文件或浏览器。
- 下载与登录设置保存在数据目录下的 `settings.json`（默认 `D:\MusicPlayerData\settings.json`）。
- 宿主接口：`host.getSettings()` / `host.pickYouTubeCookiesFile()` / `host.checkCookiesFile(path)` / `host.saveSettings({ youtubeCookiesFile, youtubeCookiesBrowser, persistToUserEnvironment })` / `host.getDataDirectory()` / `host.chooseDataDirectory()`，都返回 JSON 字符串，前端只渲染，不自己判断优先级。
