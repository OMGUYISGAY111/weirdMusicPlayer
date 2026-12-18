# 音乐播放器 · app端（CEF + TypeScript + Vue 3）

一句话：**CEF 内核（CefSharp 154 / Chromium 154）当容器，Vue 3 + TypeScript + Vite 写界面，C# WinForms 做宿主窗口和本地能力。**

启动后直接进入音乐搜索页。左侧管理歌单，顶部搜索歌曲，底部控制播放。已开启紧凑模式时，启动后仍只显示播放器。

## 目录结构

```
app端/
├─ renderer/                    # 前端：Vue 3 + TS + Vite
│  ├─ index.html               # 带 CSP
│  ├─ vite.config.ts           # base:'./'，为自定义协议/相对路径准备
│  └─ src/
│     ├─ main.ts               # 挂载前先完成宿主对象绑定
│     ├─ App.vue               # ★ 应用外壳：侧边栏 + 顶部搜索栏 + 内容区（RouterView）+ 底部播放条
│     ├─ router/index.ts       # hash 路由（app:// 与 file:// 下都可靠），meta.sidebar 决定要不要外壳
│     ├─ stores/search.ts      # ★ 搜索状态（关键词 / 模式 / 各站点结果），跨页面保留
│     ├─ stores/playlist.ts    # 多播放列表仓库（播放队列 + 歌单库 + 导入导出）
│     ├─ stores/settings.ts    # 设置面板状态
│     ├─ playlist/             # 播放核心 / 列表库 / 存档 / 播放适配
│     ├─ playlist/modes.ts     # ★ 播放模式的唯一声明：类型 / 校验 / 默认值（无 import 的叶子）
│     ├─ playlist/presentation.ts # ★ 播放状态 → 文案 / 忙 / 是否解析中（纯函数，有单测）
│     ├─ covers/coverUrl.ts    # ★ 封面地址 → 宿主 cover:// 缓存地址（纯函数，有单测）
│     ├─ lib/format.ts         # ★ 时长 / 时间码格式化：formatTimecode / formatDuration（纯函数，有单测）
│     ├─ search/               # ★ 站点注册表：sourceKeys.ts / sources.ts / modes.ts / hostSources.ts
│     ├─ components/PlaylistSidebar.vue # ★ 左侧「我的歌单」侧边栏（新建 / 导入导出 / 覆盖 · 追加播放队列）
│     ├─ components/Playlist.vue       # 歌单的歌曲行（播放 / 下一首播放 / 移除）
│     ├─ components/CoverImage.vue     # ★ 统一封面图（先读本地缓存，失败退回原始地址）
│     ├─ features/                # 播放器功能注册、布局、音量控件和队列面板
│     ├─ components/FeatureSlot.vue  # 皮肤内的功能位置和默认控件
│     ├─ components/FeaturePanel.vue # 更多操作与子面板
│     ├─ skins/                   # 内置注册表、运行时目录、视图和共用播放器状态
│     ├─ components/SettingsDialog.vue # ★ 设置面板（YouTube Cookie）
│     ├─ bridge/host.ts        # ★ 前端 ↔ C# 桥（类型 + 降级）
│     ├─ views/SearchView.vue  # 搜索页内容（搜索栏在外壳里，这里只有结果和提示）
│     └─ views/PlaylistView.vue # ★ 歌单详情页（/playlist/:id）
├─ host/                       # 宿主：C# / WinForms / CefSharp
│  ├─ Program.cs               # CEF 初始化和自定义协议注册
│  ├─ SkinLibrary.cs           # 本机皮肤目录和 skin:// 图片快照
│  ├─ MainForm.cs              # 主窗口 + 注册 hostApi
│  ├─ HostApi.cs               # ★ 暴露给 JS 的 C# 方法
│  ├─ MediaSourceRegistry.cs   # 媒体站点接口、内置站点与音轨恢复
│  ├─ ProxyResolver.cs         # 媒体代理选择
│  ├─ CoverCache.cs            # ★ 封面本地缓存 + cover:// 协议（去 YouTube 签名、按哈希落盘）
│  ├─ TrackDownloader.cs       # ★ 下载音频到本地（原始音轨 + 「歌手 - 标题」命名、重名加 (2)）
│  ├─ Settings.cs              # ★ settings.json 读写、Cookie 文件体检
│  ├─ DataLocation.cs          # ★ 数据目录解析（userdata.txt / portable.txt / 默认 / 兜底）
│  ├─ DataDirectoryDialog.cs   # ★ 首次启动「选择数据目录」对话框
│  ├─ BundledTools.cs          # ★ ffmpeg / yt-dlp 的查找顺序（便携包 bin\）
│  ├─ WebTarget.cs             # dev server / 本地 dist 的选择逻辑
│  ├─ StartupOptions.cs        # --dev / --url / --web-root
│  └─ app.manifest             # PerMonitorV2 DPI
├─ tools/make-package.ps1      # ★ 一键产出自包含便携包（dist/ + ZIP）
├─ tools/cover-check/          # ★ 封面缓存真实 CEF 回归（本地图片站 + cover://，可离线验证）
├─ tools/download-check/       # ★ 下载落盘回归（本地音频站：命名 / 重名 / 404 / 设置目录）
├─ tools/ui-check/searchBar.mjs # ★ 搜索栏真实点击回归（CDP，见「验证命令」）
├─ renderer/src/debug/uiTrace.ts # ★ UI 诊断时间线（--debug-ui / Ctrl+Shift+D）
├─ rules/pitfalls.md           # ★ 踩坑记录：现象 / 根因 / 解法 / 教训（修 bug 必须追加一条）
├─ package.json                # 一键脚本
└─ pnpm-workspace.yaml
```

## 环境要求

- Windows 10/11 x64
- **.NET 8 SDK**（含 WindowsDesktop 运行时）
- **Node 20+ / pnpm 10**
- VC++ 2015–2022 运行时（CefSharp 依赖，一般机器已带）

CEF 二进制由 NuGet 包 `CefSharp.WinForms.NETCore` 自带（约 300MB），**不需要自己下载或编译 CEF，也不需要 Visual Studio / MSVC**。

> 上面是**开发机**的要求。只想把成品给别人用，看下一节，目标机器**不需要**装 .NET。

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
- 想要「整个文件夹拷进 U 盘就走」的纯便携模式：在 exe 同目录放一个空文件 `portable.txt`，数据会落在该目录的 `data\`（详见「数据目录」一节）。
- 打包后建议在**没装 SDK 的机器**上双击验一次：首次启动可见搜索栏、歌单侧栏和播放条，能播本地文件、B站能播（有 ffmpeg 时）。
- 还想要 `setup.exe` 安装包（开始菜单 / 卸载项）？本仓库暂未做，`dist\` 可直接喂给 Inno Setup 或 WiX 生成。

> 2026-11-01 实测：`pnpm package` 跑通，`dist\MusicPlayer.Host.exe --user-data <可写目录>` 能正常出窗口、CEF profile 与 `logs\` 都自动建好。注意**数据目录必须可写**，不可写时启动会直接弹「无法创建数据目录 / 数据目录不可写」并退出，此时用 `--user-data` 指到可写位置。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 装前端依赖（宿主依赖由 `dotnet restore` 自动拉取） |
| `pnpm dev` | 同时起 Vite + CEF 宿主，改前端代码立即热更新 |
| `pnpm dev:web` | 只起 Vite，用浏览器预览页面（此时 `hostApi` 走降级模拟值） |
| `pnpm build` | 打包前端 + 编译宿主（Release） |
| `pnpm start` | 直接跑宿主，加载本地 `renderer/dist`，不需要 dev server |
| `pnpm package` | ★ 产出**便携包**（见下节）：`dist\` + `artifacts\music-player-<版本>-win-x64.zip`，自带 .NET 运行时 |
| `pnpm package:fast` | 旧行为：只发布到 `dist\`，依赖目标机器已装 .NET 8 桌面运行时 |
| `pnpm typecheck` | 只做 Vue/TS 类型检查 |
| `pnpm clean` | 清理构建产物 |

## 页面是怎么被加载的

宿主有两种加载方式，由 `host/WebTarget.cs` 决定：

1. **dev**：`--dev` 且 `http://127.0.0.1:5173` 可访问 → 直接打开 Vite dev server，热更新可用；同时在 dev 模式开放 `9222` 远程调试端口（Chrome 打开 `chrome://inspect` 可连）。9222 常被本机 Chrome 占用，被占用时宿主会自动关闭该端口，可用 `--debug-port <端口>` 换一个（如 `--debug-port 9333`）。
   - 走代理时加 `--proxy http://127.0.0.1:7897`：CEF 会用这个代理，并自动 bypass `127.0.0.1`/`localhost`（不影响 `app://`、dev server 和 `stream://` 本地文件）。不传时 CEF 使用系统代理。YouTube 媒体请求依次读取 `--proxy`、`MUSICPLAYER_PROXY` 和 WinINET，均未配置时直连。
2. **prod**：通过自定义标准协议 **`app://web/index.html`** 读取 `renderer/dist`（`FolderSchemeHandlerFactory`）。

> 为什么不用 `file://`？`file://` 下 ES module 会被 CORS 拦截，页面会白屏。自定义协议既解决这个问题，又能拿到 secure context，后续加本地媒体协议也照这个套路。

查找顺序：`--url` → dev server → 输出目录 `web/` → 从输出目录向上找仓库里的 `renderer/dist` → 当前工作目录。

## 前后端通信（核心）

CefSharp 154 起绑定是**异步**的，必须显式绑定，且方法返回 Promise：

```csharp
// host/MainForm.cs
_browser.JavascriptObjectRepository.Register("hostApi", new HostApi(this), BindingOptions.DefaultBinder);
```

```ts
// renderer/src/bridge/host.ts
await CefSharp.BindObjectAsync('hostApi')   // 之后 window.hostApi 才存在
const raw = await window.hostApi.getHostInfo()
```

约定：

- 方法名自动 PascalCase → camelCase：`GetHostInfo` → `getHostInfo`。
- 复杂结构统一返回 JSON 字符串，前端 `JSON.parse`，避免跨进程类型映射的坑。
- 浏览器里（`pnpm dev:web`）没有宿主，桥接层自动降级成模拟值，页面照常开发。
- UI 相关调用必须切到 WinForms 线程（`HostApi.OnUiThread`）。

可用方法以 [HostApi.cs](host/HostApi.cs) 的公开接口为准。[bridge/host.ts](renderer/src/bridge/host.ts) 维护对应的前端类型和调用封装。

### 新增一个宿主能力

1. `host/HostApi.cs` 加一个 `public` 方法（改 UI 的用 `OnUiThread` 封送）。
2. `renderer/src/bridge/host.ts`：在 `CefHostApi` 接口里加同名 camelCase 方法，并在 `host` 对象上加一层 Promise 包装。
3. 页面里 `await host.xxx()`。

### 新增一个页面

在 `renderer/src/views/` 新建 `XxxView.vue`，然后到 `renderer/src/router/index.ts` 的 `routes` 里注册即可（**保持 hash 路由**，`app://` 与 `file://` 下都可靠）。

想让页面用「左侧歌单栏 + 顶部搜索栏」这套外壳，就在路由 `meta` 里加 `sidebar: true`：

```ts
{ path: '/playlist/:id', name: 'playlist', component: () => import('@/views/PlaylistView.vue'), meta: { title: '播放列表', sidebar: true } }
```

加了之后页面只渲染**内容区**（`.shell-content`，自己滚动），外壳（侧边栏 / 搜索栏 / 播放条）由 `App.vue` 常驻，换页面时不会重建、也不会滚走。没加 `sidebar` 的页面（如播放器调试页）照旧占满整个窗口。

### 应用外壳（`App.vue`）

```
┌───────────┬─────────────────────────────┐
│           │  AppHeader（fixed，浮在上面）│  ← 常驻；展开时盖住内容，不推内容
│ 歌单侧栏  ├─────────────────────────────┤
│           │  RouterView（内容区，自己滚）│  ← 只有这里跟着路由换
└───────────┴─────────────────────────────┘
             QueuePlayer（底部播放器）
```

- `.app-shell.has-shell` 用 CSS Grid 分两列（`--mp-sidebar-w` + 剩余）。`.shell-content` 是唯一的滚动容器。滚动内容时，侧边栏、搜索栏和播放器保持原位。换页面时 `App.vue` 将内容区滚回顶部。
- **顶部搜索栏是 `position: fixed` 的覆盖层**，不参与布局：内容区只留一条固定的 `--mp-header-h: 84px`（收起时的高度）顶部留白。搜索栏展开（模式圆点 / 说明 / 歌手专辑）时是往下长、盖住内容，**内容区位置一点不动**；内容滚动时会滑到它下面。
- **只在它真的压住内容时才加阴影**：内容滚到栏下面（`.app-header.is-elevated`，`App.vue` 监听 `.shell-content` 的滚动）或搜索栏展开（`:has(.search-control.show-controls)`）时，栏底浮出一条**只有下边**的渐隐阴影带（`.app-header::after`，14px 高、从 10% 文字色渐变到透明、0.16s 过渡）；空页面上不画这条边，左右两侧也没有阴影。

  ![搜索栏展开时盖住内容、内容不动](docs/shell-search-overlay.png)
- 顶部栏和播放条共用 `stores/search.ts` 的输入、模式和结果。顶部栏提交后进入搜索页，播放条提交后留在当前页面。
- 内置模板的底部播放条使用 `position: fixed`，有侧边栏时让开左边一列。自由布局的播放器高度取决于画布比例，单独占右侧第二行，避免盖住歌单末尾。

## 播放器皮肤

在 Windows 客户端打开 **设置 → 播放器皮肤 → 制作模式**，保存 `skin.ini` 或 PNG 后即可预览。关闭设置仍会监听，取消勾选或重新启动后停止。默认使用手动刷新。制作模式仅在文件变动后合并刷新，沿用手动刷新的目录和图片校验。

设置页按文件夹列出配置提示，标明行号、区块、未知属性和缺少的装饰图。制作模式下，同一 ID 的自由布局未通过校验时，保留上次有效布局，方便对照修改。没有可用布局时沿用基础模板。详见[制作与排错](docs/skin-layout.md#制作与排错)。

在 **设置 → 播放器皮肤 → 皮肤缩放** 调整队列播放器大小（50%～200%），按 **重置** 回到 100%。也可以在完整、紧凑或桌面模式下，把鼠标移到播放器左边或右边的中段，出现双向箭头后向外拖动放大、向内拖动缩小。桌面工具条的六点手柄仍用来移动窗口。

每款皮肤按生效的 ID 在本机单独保存倍率。自由布局沿用原始设计宽高比和控件坐标，模板按可用宽度排版。空间不足时实际尺寸受窗口和屏幕限制，保存的倍率不变。桌面工具条和弹出面板保持原尺寸，窗口裁切跟随可见皮肤。无需修改已有的 `skin.ini` 或 PNG。

桌面模式下打开设置，卡片在上，实际播放器皮肤在下。拖动滑杆、重置或切换皮肤时可直接查看大小。此时设置卡片内可滚动，点击下方预览只会关闭设置。桌面窗口为最大可用倍率预留空间，让调节期间的滑杆位置保持稳定。

在 **设置 → 播放器皮肤** 选择「经典简约」或「蓝色随身听」。底部队列播放条和播放器调试页立即切换，关闭设置即可。队列为空时也能从播放条的放大镜开始搜索。蓝色随身听的液晶屏显示歌曲和时间，拖动屏内滑杆跳转，按 − / + 调音量，点击中间的音量表切换静音。

![蓝色随身听播放条](docs/player-aqua.png)

皮肤偏好由 [设置 store](renderer/src/stores/settings.ts) 保存到当前站点的 localStorage（`music-player.skin.v1`）。开发版与正式版分别保存。旧的内置皮肤键直接可用，存储不可用时仍可在当前会话切换。

### 用 skin.ini 自由摆放控件

在 Windows 客户端进入 **设置 → 播放器皮肤 → 打开皮肤目录**，复制 [示例目录](examples/skins/) 下的一个或多个文件夹进去，点击 **刷新皮肤**，再选中皮肤。文件应位于 `Skins/橘色磁带/skin.ini` 这一层。

| 示例 | 可以试着改什么 |
| --- | --- |
| [薄荷横条](examples/skins/薄荷横条/skin.ini) | 无需图片。调整两个圆角面板的间距，单独摆放静音键和音量条。 |
| [橘色磁带](examples/skins/橘色磁带/skin.ini) | 修改两只卷轴的转速，拖动音量滑杆或切换静音，观察音量表指针。 |
| [夜航唱片](examples/skins/夜航唱片/skin.ini) | 播放后拖动进度条，观察唱针向内移动。暂停后唱针归位，支点上的指示灯熄灭。 |

![橘色磁带播放预览](docs/layout-tape.png)

复制一份示例，改掉 `Id` 和 `Name`，调节 `[Play]` 的 `X`、`Y`，保存后刷新即可看到效果。参见 [自由布局制作指南](docs/skin-layout.md)，包含最小配置、控件表和三款实机预览。

在 `[Image.名称]`、`[Cover]` 或 `[Shape.名称]` 中设置 `SpinRPM = 8`，播放时每分钟顺时针旋转 8 圈。暂停时保持角度，恢复后继续。填负数反转，填 0 关闭。经典简约的封面和自由布局均尊重系统的减少动态效果偏好。

同一组图层支持[旋转支点、播放过渡和数值绑定](docs/skin-layout.md#旋转支点播放过渡和数值绑定)。用 `OriginX`、`OriginY` 定位支点，`PlayingRotation`、`PlayingOpacity` 指定播放时的角度和透明度。`Bind=Progress` 复用进度条的比例，`Bind=Volume` 读取静音后的实际音量。CSS 只对角度和透明度做过渡，既有控件的命中区域和桌面裁切保持固定。

### 用一张 PNG 制作皮肤

1. 启动 Windows 客户端（开发时可用 `pnpm dev`），进入 **设置 → 播放器皮肤 → 打开皮肤目录**。目录在当前用户数据目录下的 `Skins`。纯浏览器预览只显示内置皮肤。
2. 新建子文件夹，如 `晚霞`，放一张真正的 PNG，命名为 `background.png`。可以只放按钮图，其他部分自动沿用模板。
3. 点击 **刷新皮肤**，选择「晚霞」。以后直接覆盖同名图片并刷新即可。启动时也会扫描。移除文件夹后刷新会暂时使用默认皮肤，放回再刷新即可恢复。

| 模板 | 支持的文件名 |
| --- | --- |
| 两款内置模板共用 | `background.png`、`play.png`、`pause.png`、`previous.png`、`next.png`、`search.png`、`queue.png`、`more.png`、`cover-mask.png` |
| 经典简约额外支持 | `volume.png`、`mute.png`、`progress-track.png`、`progress-fill.png`、`progress-thumb.png` |

按钮图片可以加 `-hover`、`-pressed` 后缀，例如 `play-hover.png` 和 `pause-pressed.png`。允许只放其中一张。播放、切歌、音量和公共功能按钮共用 [按钮选图组件](renderer/src/skins/ButtonArtwork.vue)。详见[状态图片与转速](docs/skin-layout.md#状态图片与转速)。

背景居中铺满。经典简约默认在照片两端叠加较多底色，方便阅读曲目信息和识别按钮。按钮图建议用透明底正方形，封面遮罩按透明度裁切。随身听保留自己的音量表和进度滑杆。省略 `[Window]` 时，布局和点击范围由模板决定。

可选的 `skin.ini` 放在图片旁，使用 UTF-8。省略时名称和标识取文件夹名，模板为经典简约。指定稳定的 `Id` 后可以重命名文件夹。两个文件夹使用同一 ID 时按文件夹名排序保留第一项，设置页提示冲突。将 `Base` 改成 `aqua` 可使用蓝色随身听。

```ini
[Skin]
Id = sunset
Name = 晚霞
Base = default
```

只扫描直接子目录，忽略链接和未支持的素材。单个 INI 上限 16 KiB，PNG 每张最多 8 MiB、每边最多 4096 像素，单次扫描的图片快照预算为 64 MiB。超限或损坏的图片会被跳过。宿主只按图片内容哈希提供 `skin://images/` 地址，页面不传入文件路径。刷新会替换内存中的图片快照。

### 调整文字颜色和背景遮罩

在皮肤文件夹的 `skin.ini` 里加入可选的 `[Colors]` 段，保存后点 **设置 → 播放器皮肤 → 刷新皮肤**。以下示例适合深色照片。

```ini
[Colors]
Title = #FFFFFF
Artist = #DDDDDD
Icon = #FFFFFF
Accent = #FF6688
Overlay = #000000
OverlayOpacity = 30
```

- `Title` 和 `Artist` 分别控制歌名和歌手。只想改字色时可只写这两行和段名。
- `Icon` 控制播放条上的默认图标，PNG 保留原色。`Accent` 控制经典模板的播放键底色和进度填充，以及随身听的进度轨道和音量表。自带图片的控件优先显示图片。
- `Overlay` 控制背景图片上方的遮罩颜色。单独修改它会保留模板原有的不透明度分布。`OverlayOpacity` 为 0 到 100 的整数，设定后整张图片使用相同的不透明度。填 `0` 显示原图，填 `100` 完全遮住图片。省略 `Overlay` 时使用主题底色。没有背景图时遮罩不生效。
- 两款模板均支持这些设置，颜色使用 `#RRGGBB`。未设置的项目沿用模板默认值。格式错误的项目会在设置页提示，其他有效配置仍然生效。颜色只作用于当前皮肤，播放器面板和设置页保留原配色。

### 运行时皮肤目录

- [注册表](renderer/src/skins/registry.ts) 声明内置皮肤。[皮肤类型](renderer/src/skins/types.ts) 从表的键派生 `BuiltinSkinId`，运行时皮肤使用 `external:<标识>`，两者合为 `SkinId`。外部标识非空，不能含空白或额外的冒号。
- [目录](renderer/src/skins/catalog.ts) 的 `skins` 供设置列出选项，`getSkin` 和 `hasSkin` 只查当前目录，`resolveSkin` 在缺失时返回默认皮肤。设置的 `selectedSkinId` 保留用户选择，`activeSkin` 随目录派生。设置高亮、播放视图和桌面宽度跟随生效皮肤。临时回退不写存档，皮肤重新出现后自动恢复。
- `refresh(load)` 接收异步函数，返回完整的外部定义列表。目录按最后发起的请求整批更新，首次成功后 `ready` 为真。读取失败、重复 ID 或无效定义会拒绝该批并保留原目录。空列表只移除外部条目。
- [外部定义](renderer/src/skins/external.ts) 解析名称、模板和素材，把原始标识编码后加上 `external:` 前缀。[布局解析](renderer/src/skins/layout.ts) 校验画布和控件。桌面首选宽度取画布宽度，未提供布局时沿用模板。
- [SkinView](renderer/src/skins/SkinView.vue) 只为当前视图解码图片。有效的自由布局交给 [LayoutPlayer](renderer/src/skins/LayoutPlayer.vue)，它复用播放键、音量和公共功能入口。[useProgress](renderer/src/skins/useProgress.ts) 共享时间、进度和缓冲区计算。外部文件不能指定组件或脚本。[目录回归测试](renderer/tests/skinCatalog.test.mjs) 覆盖解析、刷新、模板回退和示例渲染。

### 增加内置皮肤

1. 在 [skins](renderer/src/skins/) 下新建 Vue 组件，接收 `player: SkinPlayer`。通过 [usePlayer](renderer/src/skins/usePlayer.ts) 提供的只读状态和操作绘制界面，可复用 `PlayerTransport.vue` 的切歌和播放按键。用 `FeatureSlot` 选择要直接放在皮肤上的功能，可按需保留 `mode` 和 `actions` 两个兼容插槽。
2. 在 [registry.ts](renderer/src/skins/registry.ts) 的 `PLAYER_SKINS` 中注册稳定键、显示名、组件和桌面模式首选宽度 `desktopWidth`（CSS 像素）。目录自动收录内置条目。组件配色沿用 [main.css](renderer/src/styles/main.css) 的 `--mp-*` 变量。
3. 换肤只替换 `AudioPlayer` 内部的视图。保持 `QueuePlayer`、`AudioPlayer` 及其控制器常驻，避免用皮肤键重建播放器。内置皮肤随应用构建，当前不加载外部脚本。
4. 桌面模式默认按皮肤根元素裁切。若皮肤有多个独立区域，给每块可见表面加 `data-desktop-surface`，使用四角一致的像素或百分比圆角。挂载到页面外层的模态对话框在卡片上加 `data-desktop-dialog`。

### 增加播放器功能

每个播放器拥有独立的功能表和面板。通用功能在 [features/registry.ts](renderer/src/features/registry.ts) 的 `common` 中声明，需要队列的功能在 [useQueueFeatures](renderer/src/features/queueFeatures.ts) 中声明。功能键由两张表派生，`more` 留给公共菜单。队列播放器注入播放模式、搜索、队列、歌单管理、设置、界面模式、下载、打开目录和日志。调试页的本地播放器不会控制后台队列。

按 [Feature 类型](renderer/src/features/types.ts) 选择形态。即时操作提供 `paths` 与 `run(player)`，可用 `closeOnRun: true` 在切换布局或打开对话框前收起菜单并恢复焦点。独立面板提供 `paths` 与 `panel`，内嵌控件提供接收 `player` 和 `inMenu` 的 `control`。面板可发出 `close` 事件。需要更多空间的面板可声明 `size: 'large'`，宽度上限为 820px，高度按播放器上方的可用空间限制。`data-initial-focus` 标记打开时接收焦点的元素。长期状态应存在功能层或 store 中，避免跟着皮肤控件销毁。

例如给通用功能表新增一个回到开头的动作，只需在 `common` 中增加以下条目。

```ts
restart: {
  label: '回到开头',
  paths: ['M5 5v14', 'M19 5 8 12l11 7Z'],
  run: player => player.seekTo(0),
},
```

- 皮肤可直接挂载 `<FeatureSlot name="volume" />` 使用默认控件，也可像 [AquaPlayer](renderer/src/skins/AquaPlayer.vue) 一样在标签内放自己的控件。作用域插槽提供 `feature`、`player` 和可绑定到点击事件的 `activate`。
- [布局分配](renderer/src/features/layout.ts) 以实际挂载的插槽为准。每个键只显示一次。未分配的功能自动进入 `more`，按 `priority` 降序排列，同优先级按注册顺序。没有更多插槽时由外层补按钮，菜单为空时不显示。响应式布局用 `v-if` 卸载位置，`v-show` 和 CSS 隐藏仍占位。
- [公共面板](renderer/src/components/FeaturePanel.vue) 随播放器常驻。点击外侧关闭，按 Esc 返回入口。换肤时收起面板，保留播放和下载状态。播放、切歌和进度仍是皮肤的基础界面，新功能要通过注册表接入才能自动回退。

## 音频播放器组件（`AudioPlayer.vue`）

[`AudioPlayer.vue`](renderer/src/components/AudioPlayer.vue) 管理控制器连接和皮肤切换。下面是默认的[经典简约播放条](renderer/src/skins/DefaultPlayer.vue)。

![播放器组件](docs/player.png)

演示页在 `/player`（`PlayerView.vue`）：可以选本地文件，也可以一键生成测试音频。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import AudioPlayer from '@/components/AudioPlayer.vue'

const file = ref<File | null>(null)

function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  file.value = input.files?.[0] ?? null
}
</script>

<template>
  <input type="file" accept="audio/*,.mp3" @change="onPick" />
  <AudioPlayer :file="file" :default-volume="0.8" @ended="下一首" />
</template>
```

| Props | 类型 | 说明 |
| --- | --- | --- |
| `skin` | `SkinId` | 注册的皮肤键，省略时使用默认皮肤 |
| `file` | `File \| null` | 本地选中的音频，优先于 `src`；内部 `createObjectURL`，卸载时自动释放 |
| `src` | `string` | 音频地址（`app://` / `blob:` / `http(s)` 都行） |
| `title` / `artist` | `string` | 不传时标题取文件名、副标题显示「本地文件」 |
| `cover` | `string` | 封面图；不传显示音符占位。http(s) 地址会先走宿主封面缓存（见上文「封面缓存」），缓存和原始地址都失败才退回占位 |
| `defaultVolume` | `number` | 初始音量 0~1，默认 0.8 |
| `autoplay` | `boolean` | 独立播放器的元数据就绪后自动播放 |
| `transport` | `boolean` | 播放按钮两侧显示「上一首 / 下一首」图标按钮（底部播放条打开；演示页不传就还是单个播放键） |
| `canPrevious` / `canNext` | `boolean` | 上一首 / 下一首是否可用；不可用时按钮半透明 |
| `playback` | `PlayerPlayback` | 播放条注入队列操作和状态。独立实例默认使用自己的控制器 |
| `canResume` | `boolean` | 独立实例兼容选项，允许无音源时通过播放键发出 `resume` |

| 事件 | 参数 | 说明 |
| --- | --- | --- |
| `play` / `pause` / `ended` | — | 播放状态变化 |
| `loaded` | `duration` | 元数据加载完成 |
| `timeupdate` | `currentTime, duration` | 进度变化（约 4 次/秒） |
| `error` | `message` | 解码/加载失败 |
| `previous` / `next` | — | 点「上一首 / 下一首」；切歌逻辑由调用方决定（播放队列调 `playlist.previous()/next()`） |
| `resume` | — | 独立实例启用 `canResume` 后，无音源时通知调用方准备音源 |

对外方法（通过 `ref` 调用）：`play()`、`pause()`、`toggle()`、`seekTo(seconds)`、`setVolume(0~1)`、`toggleMute()`。

| 插槽 | 说明 |
| --- | --- |
| `mode` | 兼容插槽，内置皮肤默认放播放模式 |
| `actions` | 兼容插槽，内置队列播放条默认放搜索、队列和更多操作。覆盖后未安排的功能会回到公共菜单 |

全站配色只走 [`renderer/src/styles/main.css`](renderer/src/styles/main.css) 里的 `--mp-*` 令牌：**组件里不允许再写死色值**，也不再保留 `--bg` / `--panel` / `--accent` 这类旧变量。默认是浅色（白底 + 主题红），换主题只在 `:root` 覆盖变量：

```css
:root {
  --mp-page: #0e0f13;   /* 页面底色 */
  --mp-bg: #1b1e27;     /* 卡片 / 面板底色 */
  --mp-text: #e8eaf2;
  --mp-dim: #9aa3b8;
  --mp-track: #2b3040;
  --mp-border: #343a4b;
}
```

| 令牌 | 作用 |
| --- | --- |
| `--mp-page` / `--mp-bg` / `--mp-panel` | 页面底色 / 卡片面 / 面板（= `--mp-bg`） |
| `--mp-text` / `--mp-dim` / `--mp-on-accent` | 主文字 / 次要文字 / 主题色底上的文字 |
| `--mp-accent` | 主题红：强调、进度、选中、链接都用它 |
| `--mp-track` / `--mp-border` | 轨道、弱背景块 / 描边、分隔线 |
| `--mp-ok` / `--mp-warn` / `--mp-danger` | 成功 / 警告 / 错误状态 |
| `--mp-hover` / `--mp-accent-soft` / `--mp-accent-ring` / `--mp-accent-glow` | 悬浮底色 / 主题色浅底、光圈、投影 |
| `--mp-scrim` / `--mp-shadow-sm` / `--mp-shadow` / `--mp-shadow-lg` | 底部渐隐遮罩 / 三档阴影 |

经典简约皮肤的进度线**紧贴卡片上沿**（顶部两角是直角，没有白边）。已播放段是实心主题红，未播放段是灰色轨道（`--mp-track`）。

只有可拖动时才显示时间标签和圆点。解析中或时长未知时保留轨道，避免零时长提示遮住封面。

**接触时**（hover / 拖动 / 键盘聚焦）圆点上方会浮出一个**垂直于进度条的红色竖标**，竖标两侧是时间：左边红色数字 = 已播放时长、右边灰色数字 = 总时长（13px 粗体）。时间码统一由 [`renderer/src/lib/format.ts`](renderer/src/lib/format.ts) 的 `formatTimecode` 生成：`m:ss`，**不显示小时**（超过一小时累加分钟，避免标签宽度跳变），无效值给 `0:00`；搜索结果里的视频时长用同文件的 `formatDuration`：`mm:ss`、满一小时 `h:mm:ss`，分钟补零让同一列对齐，未知时长返回空串不渲染。竖标与圆点严格同心（实测中心 x 完全一致），整组跟着圆点移动；贴近两端时按实测宽度整体夹紧，既不会溢出，也不会两个标签互相压住。

几何都能只用变量调（覆盖在 `.mp-player` 上）：

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `--mp-track-h` | `5px` | 进度线粗细（hover 用 `scaleY` 变粗，不改布局高度，圆点不跳） |
| `--mp-thumb-size` | `12px` | 圆点直径 |
| `--mp-progress-hit` | `20px` | 点击/拖拽热区高度（只管手感，不影响视觉） |
| `--mp-tick-w` | `2px` | 圆点上方红色竖标的粗细 |
| `--mp-tick-h` | `23px` | 圆点上方红色竖标的长度（调大只会向上变长，不影响布局） |

> 竖标的长度是**阈值切换**，不做连续渐变：
>
> - 点与竖线相距 ≤ 阈值（默认约 7px，即脱开程度 < 0.2）→ **全长**；
> - 超过阈值（已经脱开）→ **固定的短**（约为 `--mp-tick-h` 的 40%）；
> - 跨过阈值的那一下由 `transition: height .18s` 播放成动画，中间不会出现任何中间长度；
> - 颜色：**左侧已播放数字**恒为主题红（左端竖标会从灰渐变回红）；**右侧总时长数字**的颜色随整首歌的播放进度**从灰渐变到红**（`color-mix` 按播放百分比混合，配 `transition: color .25s linear`），放到结尾时两边都是红色。

例：想把竖标做得更醒目：

```vue
<AudioPlayer :file="file" style="--mp-tick-h: 26px; --mp-tick-w: 3px" />
```

想让时间**常显**（不只在接触时）就把这段删掉或改成 `opacity: 1`：

```css
/* DefaultPlayer.vue 里 .mp-time-group 默认 opacity: 0 */
.mp-time-group { opacity: 1; }
```

**进度交互**：整条进度线都可点、可拖（热区 20px 高），拖动时边拖边听；键盘支持 `←/→`（±5s，Shift ±15s）、`Home/End`；圆点在 hover / 拖动 / 聚焦时才出现，避免平时干扰视觉。

**内核编解码实测**（CEF 154 / Chromium 154）：`mp3` ✅、`wav` ✅、`ogg/opus` ✅、`flac` ✅；`m4a` / `aac` ❌（`canPlayType` 返回空）—— 这是 CEF 官方构建不含 AAC 专有编解码器导致的，要支持 m4a 得换带 proprietary codecs 的 CEF 构建。

### 播放实现分层（`renderer/src/playback/`）

组件不再直接操作 `<audio>`，媒体能力被抽到控制器接口后面，接新的播放形态（HTTP 直链 / HLS / YouTube）时**只新增实现，不动 UI**：

```
renderer/src/playback/
├─ types.ts                    # PlaybackController / PlaybackSnapshot / PlaybackCapabilities
└─ mediaElementController.ts   # 基于 <audio> 的实现（本地文件 / HTTP 直链 / app://）
```

| 契约 | 说明 |
| --- | --- |
| `load({ file, url })` | `file` 优先（内部 `createObjectURL`，自动释放）；否则用 `url`（http/https/app:// 都行） |
| `play / pause / seek / setVolume / setMuted` | 统一操作入口 |
| `snapshot()` | 只读快照：`playing / loading / currentTime / duration / buffered / volume / muted / error` |
| `on(event, handler)` | `loaded / timeupdate / play / pause / ended / statechange / error`，返回取消订阅函数 |
| `capabilities` | `seek / duration / buffered / volume / audioData`，UI 按它降级（例如 iframe 实现 `buffered=false` 就不画缓冲条、live 流 `duration=false` 显示 LIVE） |

[usePlayer](renderer/src/skins/usePlayer.ts) 通过 [PlayerPlayback](renderer/src/playback/types.ts) 执行播放、暂停、切换和跳转。独立播放器监听 `file` 和 `src`，自行加载和释放控制器。播放条由 [QueuePlayer](renderer/src/components/QueuePlayer.vue) 持有控制器，注入 [队列操作](renderer/src/playlist/playbackAdapter.ts)。音量和静音直接由控制器处理。

> 新增一种播放形态（以 HLS 为例）：实现同一个 `PlaybackController` 接口 → 用一个工厂按源的 `type` 选择实现即可，`AudioPlayer.vue` 的模板与样式完全不用改。

### 流式播放（HTTP 直链）

演示页 `/player` 里有一个「流式地址」输入框，填 `http(s)://…` 即可直接播（`file` 优先，所以切流式时会清空本地文件）。

已实现的部分：

| 能力 | 做法 |
| --- | --- |
| 二级进度条 | 已缓冲区间画在填充线下方一层（`--mp-buffered`，默认主题红 32% + 轨道色混合）；时长未知或实现不支持 `buffered` 时自动不画 |
| 缓冲高亮 | `loading` 为真时进度轨道上扫过一条高光（`waiting` / `loadstart` 置真，`canplay` / `playing` 置假；seek 不再误触发） |
| 元数据/错误 | `readyState / networkState / error.code` 直接显示在演示页，便于排流式问题 |
| CSP | `media-src` 与 `connect-src` 放开 `http://127.0.0.1:*`（本地流调试用） |

**实测结论（重要）**：

- **dev（页面 origin 是 `http://127.0.0.1:5173`）**：本地 http 直链播放完全正常 —— 时长解析 `159.9s`、`已缓冲区间 1 段`、seek 到 80% 精确命中 `128s`。
- **prod（页面 origin 是 `app://web`，属于 secure origin）**：加载 **`http://`** 媒体会被 Chromium 当**混合内容**处理 —— 请求会先被「自动升级成 https」再失败（CDP 里看到 `net::ERR_ABORTED`，服务端收不到请求），加 `--allow-running-insecure-content` 也救不回来。

所以 prod 下要播本地/自建流，有两条正路：

1. **媒体走 https**（正式 CDN 天然满足，当前实现直接可用）；
2. **宿主 `stream://` 代理**（已实现，见下节）。

### `stream://` 宿主代理（已实现）

宿主注册了一个 secure 的自定义协议 `stream://media/<id>`：页面只拿这个地址当 `src`，真正的 http(s) 请求由**宿主进程**发出，再把响应（含 206/Range）原样转给 CEF。这样既绕开混合内容限制，又能统一注入 `Referer` / `Authorization` / `Cookie` 等头。

```
页面                         宿主
─────────────────────────────────────────────────────
hostApi.registerStream(url, headersJson)
        │                        └─ 登记到内存表，返回 "stream://media/1"
        ▼
<audio src="stream://media/1">
        │                        ┌─ HttpClient 请求上游（转发 Range、注入自定义头）
        └────────────────────────┤   StreamProxyHandler 回写 206/200 + Content-Range
                                 └─ 分块 ReadResponse，内存占用与文件大小无关
```

宿主侧文件：[host/StreamProxy.cs](host/StreamProxy.cs)（注册表 + `IResourceHandler` 实现 + `ISchemeHandlerFactory`），协议在 [host/Program.cs](host/Program.cs) 里注册，JS 入口是 [host/HostApi.cs](host/HostApi.cs) 的 `RegisterStream`。

前端调用：

```ts
import { host } from '@/bridge/host'

const proxied = await host.registerStream('http://127.0.0.1:8787/audio1.mp3', {})
// -> "stream://media/1"，直接当 src 用
```

演示页 `/player` 里对应「走 stream:// 代理播放」按钮，原始 URL 会作为标题来源。

**实测（prod，页面 origin `app://web`）**：

| 检查项 | 结果 |
| --- | --- |
| 元素加载 `stream://media/1` | `readyState=4 networkState=1 err=0`（同一个 http 地址直连时是 `err=4`）✅ |
| 时长 / 缓冲 | `159.9s` / `已缓冲区间 1 段` ✅ |
| seek 到 80% | `128s`，期望 `128s` ✅ |
| 上游 Range 转发 | 日志显示 `bytes=0-`、`bytes=65536-` 等分段请求，逐段命中 ✅ |

> CefSharp 资源处理器的写法踩坑：`Open` 里返回 `true` + `handleRequest=false` 再异步 `callback.Continue()`，在本版本上**不会**继续走 `GetResponseHeaders`；改成**同步阻塞**取响应头（`handleRequest=true`）+ `Read`/`ReadResponse` 双实现后才稳定工作。

`stream://` 必须在所有启动模式下、`Cef.Initialize` 之前注册。原先将其放在 `target.UsesAppScheme` 分支内，导致 `pnpm dev` / `--url` 虽然能成功解析音频，媒体加载仍因未知协议报错误码 4；现已改为无条件注册，`app://` 的前端资源注册仍按加载方式决定。

真实 CEF 播放回归检查（静音，不操作现有播放器窗口；`dev`、`url` 要求 Vite 已启动）：

```powershell
dotnet run --project tools/playback-check -c Release -- dev D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
dotnet run --project tools/playback-check -c Release -- prod D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
dotnet run --project tools/playback-check -c Release -- url D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
```

测试复用宿主启动配置和 `StreamRegistry`，在新的独立 CEF 进程中按播放器的 `preload=metadata` 加载 MP3。检查普通播放 12 秒、前后 seek、暂停恢复，再以 8 倍速从头解码整首歌直到 `ended`；同时定时触发 .NET GC 检查回调资源生命周期。另按字节比较 Range 响应，防止重复跳过或丢失数据。

2026-10-28 曾在预加载元数据后复现约 2.6 秒卡住：CEF 从 `bytes=65536-` 续传时调用 `Skip`，旧实现直接返回失败。现已实现同步 `Skip`，并确认 `Open` 已经由本地 Seek 或上游 206 跳过的偏移，避免再跳一次；同步使用完毕的 CEF 回调及时释放。仅默认 `preload=auto` 的短时播放不足以覆盖这个问题。

### B站 / YouTube 在线音频（已实现）

卡顿、缓冲恢复和报错会自动记录到当前数据目录的 `logs` 文件夹；可从播放条的「打开日志」查看，详情见 [诊断日志说明](docs/playback-logs.md)。

现已使用流式播放，不再下载整首歌并转成 MP3 文件：

```text
视频原始链接 → 解析音轨和元数据 → 根据 CEF 实际解码能力选择：
  支持的编码 → HTTP 分块代理 → 播放器
  不支持的编码 → FFmpeg 内存管道实时转码 → 可按需 seek 的虚拟 WAV → 播放器
```

B站优先 AAC-LC 192K，当前 CEF 不支持时按需转码；YouTube 优先 WebM/Opus 直接流播放。视频解析器不写入音频文件，旧缓存保留但不再用于这条播放链路。播放列表仅保存原始页面地址，切歌和重试时重新解析临时流；**播放请求失败时按 5s / 10s / 20s 重试，主动暂停后停止自动重试**；正常切歌仍从 0 开始（`PlaylistPlayer.position/seek`，自动恢复 `stream://` 时则由 `streamRecovery` 负责 seek 回原位置）。

完整说明、限制和真实 CEF 验证命令见 [流式播放说明](docs/streaming-playback.md)。

| 项 | 说明 |
| --- | --- |
| JS 入口 | `host.resolveMedia(source, url)`（`source` 为 `bilibili` / `youtube`）→ `{ ok, title, artist, duration, streamUrl, playbackMode, cached: false, error }` |
| 宿主实现 | `Bilibili.cs` 取 DASH 音轨，`YoutubeStreamResolver.cs` 用 yt-dlp 仅取元数据，`StreamProxy.cs` 代理，`VirtualWaveStream.cs` 实时解码和跳转 |
| ffmpeg 查找 | `MUSICPLAYER_FFMPEG` → PATH → WinGet 的 `Gyan.FFmpeg*`；仅实时转码需要 |
| yt-dlp 查找 | `MUSICPLAYER_YTDLP` → PATH → Python313 用户脚本目录 → `python -m yt_dlp` |
| yt-dlp 安装 | `python -m pip install --user -U "yt-dlp[default]"`，含匹配的签名解析依赖 |
| JavaScript 运行时 | 自动启用 PATH 中的 Node 22+，可用 `MUSICPLAYER_NODE` 指定；未发现 Node 时使用 yt-dlp 默认运行时 |
| YouTube 登录 | 播放器「设置」里选择的 Cookie 文件 / 浏览器优先，未配置时回退 `MUSICPLAYER_YOUTUBE_COOKIES` / `MUSICPLAYER_YOUTUBE_COOKIES_BROWSER` |
| 网络 | B站 API/CDN 直连；YouTube 解析及媒体请求使用相同代理，沿用 `--proxy` / `MUSICPLAYER_PROXY` / WinINET 配置 |
| 播放模式 | 播放器只发出结束信号，列表决定顺序、列表循环、单曲循环或随机切歌 |

2026-10-28 验证：真实 CEF 中合成 WebM/Opus 的直接流播放、实时转码的前后跳转和结束事件通过；B站 `BV1GJ411x7h7` 约 212 秒音轨的在线转码播放、前后跳转及自然结束通过。YouTube 当前网络出口要求登录/人机验证，尚未完成本次真实平台播放验证。

### 封面缓存（`cover://`，已实现）

封面也会「过期」：站点返回的缩略图地址带签名（YouTube 的 `i.ytimg.com/vi/<id>/hq720.jpg?sqp=…&rs=…`），签名过期后直接 403；而浏览器的 HTTP 缓存按 URL 命中，换一次签名就是一条新地址，旧缓存用不上。于是重启后恢复「上次那首歌」时，界面只剩破图（alt 文本 + 破图图标）。

现在封面统一走宿主缓存：

```
页面                                        宿主
──────────────────────────────────────────────────────────────
<CoverImage :src="track.cover">
  └ coverUrl() → cover://media/?u=<urlencode(原始地址)>
        │                                     ┌─ 规范化地址（YouTube 去掉 sqp/rs/usqp）
        ▼                                     ├─ 按 SHA-256 找 covers\<hash>.<ext>
  <img src="cover://…">  ───────────────────►┤   命中 → 直接读本地文件，不走网络
                                              ├─ 没有 → HttpClient 下载（每次尝试 8s 超时，单张 ≤8MB）
                                              └─ 失败 → 404，前端退回原始地址
```

| 项 | 说明 |
| --- | --- |
| 前端入口 | `renderer/src/covers/coverUrl.ts`：只改写 http(s)，`file:` / `app:` / `data:` 原样返回；签名参数原样编码，交给宿主规范化（纯函数，单测 `renderer/tests/coverUrl.test.mjs`） |
| 组件 | `renderer/src/components/CoverImage.vue`：播放条、歌单行、搜索结果卡片统一用它；缓存和原始地址都失败才 `emit('error')`，由调用方显示占位 |
| 宿主实现 | `host/CoverCache.cs`（`cover://` scheme + 缓存目录 + 数量淘汰），协议在 `host/Program.cs` 里和 `stream://` 一起、`Cef.Initialize` 之前注册 |
| 缓存位置 | `<数据目录>\covers\<sha256>.<ext>`，按内容寻址；超过 600 张按最后使用时间删最旧的一批（`host/CoverCache.cs` 的 `MaxFiles` / `PruneBatch`） |
| 离线 / 重启 | 命中缓存完全不走网络；换数据目录、删掉 `covers\` 只是回到「重新下载」，不影响歌单和队列 |
| 失败兜底 | 下载失败（404 / 防盗链 / 网络不通）= 和没有缓存时一样：退回原始地址，再失败就显示占位（播放条是音符图标）。下载会先试「去掉签名」的稳定地址，不行再试原始地址（按签名取图的站点也能存下来） |
| CSP | `renderer/index.html` 的 `img-src` 已放行 `cover:` |

真实 CEF 回归（宿主起一个本地图片站，验证「首次走网络并落盘 → 源站停掉后仍能显示 → 404 不写缓存」）：

```powershell
pnpm build:web     # 页面用 renderer/dist 的正式产物，顺带验证 CSP 放行了 cover:
dotnet run --project tools/cover-check -c Release
```

> 为什么不在渲染进程里自己缓存（IndexedDB / localStorage）：封面是二进制，写 localStorage 会撑爆配额；交给宿主还能顺带绕开防盗链、`http://` 混合内容和签名过期，和 `stream://` 是同一套思路。

### 完整模式和紧凑模式

从播放条的 **⋯ → 紧凑模式** 进入，再用 **⋯ → 返回完整模式** 退出。两款皮肤都能从空队列开始搜索、管理歌单和打开设置。紧凑模式只保留居中的播放器，播放键在解析期间可取消，出错后可重试。窗口大小与系统边框保持原样。

- 搜索和队列仍在播放器上直接打开。**⋯ → 歌单管理** 提供歌单切换、新建、重命名、清空、删除、导入和导出。每份歌单右侧的 ⋯ 可覆盖或追加播放队列。
- **⋯ → 设置** 打开与页面共用的设置对话框。切换皮肤保持当前播放。下载和日志等宿主操作在浏览器预览中禁用。
- [App.vue](renderer/src/App.vue) 保持同一个队列播放器和路由内容实例。切换模式不重新创建音频控制器，搜索输入、队列和播放进度继续由原有状态管理。若删除原页面对应的歌单，详情页会切换到剩余歌单。
- [设置仓库](renderer/src/stores/settings.ts) 在本机记住布局偏好。首次使用默认完整模式，独立调试页不受影响。

### 桌面模式

用 `pnpm dev` 启动 Windows 客户端，从完整或紧凑模式选择 **⋯ → 桌面模式**。更改 C# 后需要重新启动宿主。单独在浏览器中预览时此入口禁用。

- 桌面模式临时只显示播放器，保留普通窗口的布局偏好。此时 **紧凑模式** 或 **返回完整模式** 会置灰。要切换布局，请先选择 **退出桌面模式**，再从 **⋯** 切换。
- 按住工具条左侧的六点手柄或状态文字拖动。图钉切换置顶，最小化可收进任务栏。**退出桌面模式** 恢复进入前的布局、窗口大小、位置和最大化状态。**关闭播放器** 会退出应用。退出桌面模式会清除置顶选择。
- 播放失败时，桌面工具条用红字显示错误，悬停可查看完整提示和重试信息。皮肤内不再另起一行，重试期间工具条和播放键保持原位。
- 当前窗口切换为无边框，沿用同一个 Chromium 实例、播放控制器、队列和搜索状态。换肤时可见轮廓跟随皮肤尺寸。播放器固定在浏览器底部，上方预留面板空间。展开和收起面板只调整可见区域，浏览器尺寸保持不变。预留的透明部分可以越过屏幕顶边。仅当可见内容放不下时窗口临时下移，收起后回到原位置。
- [useDesktopWindow.ts](renderer/src/desktop/useDesktopWindow.ts) 把可见区域换算为物理像素，[DesktopWindow.cs](host/DesktopWindow.cs) 将圆角矩形合并成 Windows 窗口区域。轮廓外可透视并点击下层窗口，边缘为硬裁切，不支持逐像素半透明阴影。

在项目根运行 `pnpm build:web`，再运行 `dotnet run --project tools/playback-check -c Release -- desktop`。回归检查使用独立临时配置和隐藏的 CefSharp 窗口。

### 下载音频（播放条「更多 → 下载这首曲子」）

播放条最右边的 `⋯`（[公共面板](renderer/src/components/FeaturePanel.vue)）展开一个小面板，放低频操作：

- **下载这首曲子**：宿主重新解析一次音轨（和播放同一条链路），把**原始音频**存到设置里的下载目录，**不转码**。B站是 m4a（AAC），YouTube 一般是 webm（Opus）；文件名「歌手 - 标题.ext」，Windows 不允许的字符换成空格，重名自动加 `(2)`、`(3)`。
- **打开下载文件夹**：用资源管理器打开；目录不存在会先建出来。
- 本地文件本来就在电脑里，菜单项会灰掉并写「本地文件不用下载」；浏览器预览没有宿主时两项都是灰的。
- 下载失败（404 / 风控 / 网络）会在面板里显示原因；写文件先落 `.part` 再改名，失败不留半个文件。

下载位置在 设置 → **下载** 区块里改（[`SettingsDialog.vue`](renderer/src/components/SettingsDialog.vue)）：

- 显示当前目录 + 「打开文件夹 / 更改… / 用默认」；改完**立刻生效**，不用重启。
- 默认是 `<数据目录>\downloads`，存在 `settings.json` 的 `downloadDirectory`（删掉这个字段就回到默认）。

| 项 | 说明 |
| --- | --- |
| JS 入口 | `host.downloadTrack({ source, url, title, artist })` → `{ ok, path, fileName, bytes, directory, error }` |
| 宿主实现 | [`TrackDownloader.cs`](host/TrackDownloader.cs)：按 MIME 定扩展名、清理文件名、`.part` 临时文件、重名避让；代理 / Cookie / 请求头跟着解析结果走 |
| 下载目录接口 | `host.pickDownloadFolder()`（弹框并保存）、`host.setDownloadFolder(dir)`（空串 = 默认）、`host.openDownloadFolder()` |
| 验证 | `dotnet run --project tools/download-check -c Release`（本地音频站，覆盖命名 / 重名 / 扩展名 / 字节一致 / 404 / 设置目录读写） |

> 为什么不直接截当前播放的 `stream://`：stream 代理为了播放做了 Range 和按需转码，下载要的是完整的原始音轨；重新解析一次（几秒）比从代理里截流更简单，暂停 / 恢复状态下也都能下。

#### YouTube 报 Requested format is not available

若 `--list-formats` 只列出 `sb0`～`sb3` 的 storyboard 图片，并出现 `Signature solving failed` 或 `n challenge solving failed`，说明签名解析未完成，不能据此认为原视频没有音轨。按 [yt-dlp EJS 官方说明](https://github.com/yt-dlp/yt-dlp/wiki/EJS)安装匹配的 `yt-dlp-ejs` 并启用支持的 JS 运行时。Node 已安装也需要传入 `--js-runtimes node`，宿主现在自动处理此参数；使用 Python 安装的 yt-dlp 可运行上表中的 `yt-dlp[default]` 安装命令。解析器保留警告用于诊断，不再用 `--no-warnings` 隐藏签名失败。

当前解析器在 CEF 支持时优先选择 WebM/Opus，否则选择可用音轨并实时转码。yt-dlp 使用 `--skip-download --dump-single-json`，仅解析元数据。可用以下命令检查取流结果（Cookie 路径按实际配置）：

```powershell
$env:MUSICPLAYER_YOUTUBE_COOKIES = 'D:\MusicPlayerData\youtube-cookies.txt'
dotnet run --project tools/media-search-check -- --resolve-youtube 'https://www.youtube.com/watch?v=-6NfPHeWxI4'
```

#### YouTube 要求登录或确认不是机器人

当 yt-dlp 返回 `Sign in to confirm you’re not a bot`，先在浏览器里使用与播放器相同的代理出口打开该视频，手动完成登录/人机验证并确认能播放。项目支持两种显式配置，搜索和解析共用；没有配置时不会自动提取浏览器登录信息。

方式一（推荐）：播放器内「设置」→ YouTube 登录。

- 点「设置」按钮（搜索页和歌单页在搜索栏右侧，播放器调试页在右上角），选「Cookie 文件」，点「选择文件…」挑导出的 cookies.txt，然后「保存」。也可以选「浏览器」（`edge` / `chrome` / `firefox`，支持 `edge:Default` 这种 profile 写法）直接读已登录浏览器的 Cookie。
- **保存后立即生效，不用重启**：每次解析 / 搜索 YouTube 时宿主都会把当前配置作为 `--cookies` / `--cookies-from-browser` 传给 yt-dlp。
- 面板会体检所选文件（是否存在、大小、修改时间、Netscape 格式、youtube.com / google.com 的 Cookie 条数、过期数量），路径不存在时拒绝保存。

方式二：环境变量。适合命令行、脚本或 CI，只影响从该终端启动的进程：

```powershell
$env:MUSICPLAYER_YOUTUBE_COOKIES_BROWSER = 'edge'                     # 读已登录浏览器
$env:MUSICPLAYER_YOUTUBE_COOKIES = 'D:\MusicPlayerData\youtube-cookies.txt'  # 或用导出的文件
pnpm dev
```

生效顺序：**设置面板 > 环境变量 > 未配置**；同一层里 Cookie 文件优先于浏览器。文件不存在会直接提示。设置面板勾选「同时写入当前用户的 `MUSICPLAYER_YOUTUBE_COOKIES` 环境变量」时，会把路径写进用户级环境变量，命令行工具（如 `tools/media-search-check`）也能直接用；清空 Cookie 文件时该变量会被一起删除。

Cookie 是登录凭据，不要上传或提交到仓库；过期后需重新导出。官方说明还提醒使用账号下载存在账号被限制的风险，按需使用，避免频繁请求。若配置后仍触发验证，应检查 Cookie 是否过期、profile 是否正确，以及浏览器与播放器的代理出口是否一致；Cookie 无法保证消除所有服务端限制。

#### 设置面板（右上角齿轮）

- 点击搜索栏右侧、播放条更多菜单或播放器调试页中的「设置」按钮打开；`Esc` 或点遮罩关闭。
- **播放器皮肤**在本机自动保存，浏览器预览也可切换。**数据目录**需重启后生效，**下载目录**改完立即生效，**YouTube 登录**可选择不配置、Cookie 文件或浏览器。
- 下载与登录设置保存在数据目录下的 `settings.json`（默认 `D:\MusicPlayerData\settings.json`）。
- 宿主接口：`host.getSettings()` / `host.pickYouTubeCookiesFile()` / `host.checkCookiesFile(path)` / `host.saveSettings({ youtubeCookiesFile, youtubeCookiesBrowser, persistToUserEnvironment })` / `host.getDataDirectory()` / `host.chooseDataDirectory()`，都返回 JSON 字符串，前端只渲染，不自己判断优先级。

**代理与「被 Google 拦」的排查顺序**（本机踩过的完整路径）：

| 现象 | 含义 | 处理 |
| --- | --- | --- |
| `google.com/sorry/index` 重定向 | 出口 IP 被 Google 判可疑（验证码） | 换节点后重试；或在**同一 IP 的浏览器里**解一次验证码，让该 IP 解除标记 |
| `iframe_api` 200 但 iframe 空白 | 代理能连通但大资源或子资源超时 | 换更稳的节点；或直接用 yt-dlp 路线（本仓库已实现） |
| `curl` 报 `SEC_E_UNTRUSTED_ROOT` / `CRYPT_E_REVOCATION_OFFLINE` | curl 走直连，没走系统代理 | 加 `--proxy http://127.0.0.1:7897`；证书吊销检查可 `--ssl-no-revoke` |
| yt-dlp 报超时 / 403 | Python 不读 WinINET 代理 | 传 `--proxy`（宿主已自动从注册表读取并传给 yt-dlp） |

## 按歌曲信息搜索视频

启动 `pnpm dev` 或构建后 `pnpm start`，根路由 `/` 会直接进入搜索页（`/#/search`）。在歌单详情页可点击侧栏的「搜索音乐」返回。**搜索栏在应用外壳里**（侧边栏上方那一行，歌单详情页也有），歌曲名必填，作者和专辑可选；两个平台各自显示结果，默认各 6 条，支持打开、复制视频链接。搜索只获取视频信息，点击「立即播放」会把它插到播放队列里正在播放的下一首并开始解析、在线接收音频（**不往任何歌单里加东西**），点击「加入列表」会让你选择加到哪个歌单（也可以现场新建一个）。

**从播放条搜索**。在搜索页或歌单详情页点击放大镜，输入歌名后按 Enter，可展开箭头补充歌手和专辑。点击小圆点切换到链接模式，粘贴 B 站或 YouTube 视频链接。结果中的「立即播放」和「加入列表」都在原地完成。点击外部、关闭按钮或按 Esc 收起面板，模式卡片和歌单菜单会优先处理 Esc。搜索面板不会挤动页面，窄窗口下结果按单列排列。

[搜索面板](renderer/src/features/SearchPanel.vue) 和搜索页复用 [SearchBar](renderer/src/components/SearchBar.vue) 与 [SearchResults](renderer/src/components/SearchResults.vue)。输入、模式、请求和结果保存在 [搜索 store](renderer/src/stores/search.ts) 中，关闭面板后再打开仍能接着看。两套内置皮肤都有直接入口，未放置 `search` 的皮肤可从「更多」进入。

`renderer/src/components/VideoSearch.vue` 只负责画结果面板、选「加入哪个歌单」：

```vue
<script setup lang="ts">
import VideoSearch from '@/components/VideoSearch.vue'
import type { MediaSearchItem } from '@/bridge/host'
import type { PlaylistOption } from '@/playlist/library'

defineProps<{ playlists: PlaylistOption[] }>()

function play(item: MediaSearchItem) {
  // 立即播放：页面自己决定怎么播（搜索页用的是 playlist.playNow）
}
function add(item: MediaSearchItem, playlistId: string | null) {
  // playlistId 为 null 表示用户点了「新建歌单并加入」
}
</script>

<template>
  <VideoSearch :limit="6" :playlists="playlists" @play="play" @add="add" />
</template>
```

| Props | 说明 |
| --- | --- |
| `limit` | 每个站点最多几条（1~30）。仅显式传值时覆盖 store 的设置，初始值来自 `DEFAULT_LIMIT` |
| `compact` | 播放条的紧凑布局，隐藏重复标题，歌单选择菜单保留在面板内 |
| `playlists` | 「加入列表」浮层里可选的目标歌单 |

| 事件 | 说明 |
| --- | --- |
| `play` | 用户点了「立即播放」，参数是选中的视频 |
| `add` | 加入歌单：`(item, playlistId)`，`playlistId` 为 `null` 表示新建并加入 |

面板里的条目结构见 `stores/search.ts` 的 `panels`：`items` 包含 `id`、`title`、`author`（UP 主或频道名）、`url`（视频页链接）、`thumbnail`、`duration`（秒）、`playCount`。组件也通过模板 ref 暴露 `search()` / `clear()`（内部转给 store）；「加入列表」浮层在点外面 / `Esc` 时收起。

仅调用搜索逻辑可使用 `renderer/src/search/songVideoSearch.ts` 的 `searchSongVideos`，传入歌曲信息和站点列表即可，无需渲染组件：

```ts
// targets 只要满足 { key, search }；SearchSource（hostSources.ts）天然满足
await searchSongVideos({ song: '晴天', artist: '周杰伦' }, sourcesForMode('song'), 6, (result) => {})
```

- B站搜索由 C# 宿主请求 Web 搜索接口，复用 WBI 签名。接口可能触发风控，失败时提供网页版搜索入口。
- YouTube 通过 [yt-dlp](https://github.com/yt-dlp/yt-dlp#usage-and-options) 的 `ytsearchN:` 与 `--flat-playlist` 获取结果，需要安装 yt-dlp；搜索无需 ffmpeg 或 YouTube API Key。搜索、视频信息和音轨解析共用 [ProxyResolver](host/ProxyResolver.cs) 选择代理。
- `pnpm dev:web` 只有浏览器页面，没有 C# 宿主，不能直接获取两站结果，会显示搜索页入口。

### 搜索模式圆点与焦点处理

点击搜索框后，点击当前模式的红点可展开模式菜单；点击旁边的小灰点可直接切换模式。收起只发生在「点到搜索面板之外」：第一次只收卡片/红点，第二次连搜索栏一起收；Esc 只关卡片。

`SearchBar.vue` 的失焦处理先用 `FocusEvent.relatedTarget` 判断焦点是否仍在搜索区内。目标为空时，用可取消的 `setTimeout(..., 0)` 等焦点转移完成后再检查 `document.activeElement`，并在重新获焦和卸载时清理定时器。不能在 `focusout` 中用 `queueMicrotask` 立即据 `activeElement` 收起：原生鼠标点击可能在新按钮获焦前执行微任务，此时焦点暂落 `body`，按钮会在 `click` 前被隐藏，表现为红点点不动。

另外两条和它配套的规矩：

- **切模式后要把焦点交回输入框**：`v-if="mode === 'song'"` 会重建输入框，旧输入框连同焦点一起销毁；焦点掉到 `body` 会走上面那条收起分支。`onModeClick` 里切完 `nextTick(() => mainInput.value?.focus())`。
- **圆点那一行按「面板内部」处理**：`.mode-button` 只有 28×44px，行内其余位置和下面的说明行（`.mode-caption`）都是空白。`MODE_ROW` 把这一行整行划进搜索面板：点在行内空白不会收起（也不会走到「点空白收起」），只有点到面板外面才收。这一行不可聚焦，点上去会让输入框失焦，所以 pointerdown 里记一笔 `blankInsideModeRow`，让随后的 `focusout` 跳过收起。

手动回归：输入框 → 红点打开菜单 → 选择链接模式 → 切回歌曲模式；小灰点直接切换；展开歌手/专辑；Tab 在内部移动与离开搜索区；Esc 关闭菜单；点外部第一次只关卡片、第二次收起；点圆点行空白保持展开。点击内部控件时，搜索栏应保持展开。自动化版本见下面「验证命令」里的 `tools/ui-check/searchBar.mjs`。

### UI 诊断模式（`--debug-ui` / `Ctrl+Shift+D`）

「只有别人的机器上才出问题」的交互 bug（焦点、时序、点不中）最省事的排查方式：让那人开一次诊断，点几下，把日志发回来。

| 开法 | 场景 |
| --- | --- |
| 宿主启动参数 `--debug-ui` | 现场最稳：桌面快捷方式后面加一个参数，或 `MusicPlayer.Host.exe --debug-ui` |
| `Ctrl+Shift+D` | 运行时开关，右下角出现「诊断中 · 已记录 N 条」小标签，再按一次关闭 |
| 地址栏 `?uitrace=1` | `pnpm dev:web` 浏览器预览时 |
| Console `__uiTrace.on()` / `.off()` / `.dump()` | 临时看一眼缓冲里的事件 |

记录内容（见 [`renderer/src/debug/uiTrace.ts`](renderer/src/debug/uiTrace.ts)）：

- 全局 `pointerdown` / `click` / `focusin` / `focusout`（带 `relatedTarget`、`activeElement`）和关键按键（Tab / Esc / Enter / 空格 / 方向键）；
- 组件主动上报的状态变更：`search.controls.open|close`（带 reason）、`search.picker.open|close`、`search.mode.change`、`search.focusout.keep`（谁把收起拦住了）、`search.mode-row-blank`；
- 开启时先写一条环境快照：`devicePixelRatio`、视口/屏幕尺寸、`prefers-reduced-motion`（他的机器是不是把动画关了）、宿主 DPI 与客户区尺寸 —— 页面缩放 ≈ `dpr ÷ (deviceDpi / 96)`，「他那边字怎么变小了」一眼就能看出来。

日志落在**数据目录的 `logs\playback.jsonl`**（按 2 MB 滚动），事件名为 `ui_trace` / `ui_trace_on` / `ui_trace_off`。让对端点播放条的「打开日志」把该目录发回来即可；`jq "select(.event==\"ui_trace\")"` 或直接搜 `ui_trace` 就能看到时间线。

> 诊断只写日志，不改任何交互行为；宿主没连上（浏览器预览）时 `recordPlaybackLog` 走降级空实现，`__uiTrace.dump()` 仍然可用。

### 前端与宿主的站点注册表

前端按站点描述渲染搜索入口和结果面板。

| 位置 | 作用 |
| --- | --- |
| [`renderer/src/search/sourceKeys.ts`](renderer/src/search/sourceKeys.ts) | 支持哪些站点（`REMOTE_SOURCE_KEYS`）+ 类型 + 校验；没有 import，桥/播放列表/搜索共用 |
| [`renderer/src/search/sources.ts`](renderer/src/search/sources.ts) | 每个站点的差异：面板标题、域名角标、平台名、站内搜索页、视频页链接识别、占位标题、`formatMeta` 展示差异 |
| [`renderer/src/search/modes.ts`](renderer/src/search/modes.ts) | 每个模式涉及哪些站点（结果面板和实际请求都按它来） |
| [`renderer/src/search/hostSources.ts`](renderer/src/search/hostSources.ts) | 描述表 × 宿主调用，得到 `SEARCH_SOURCES`；组件只依赖它 |
| [`renderer/src/components/VideoSearch.vue`](renderer/src/components/VideoSearch.vue) | 通用结果列表：按模式渲染站点面板，不出现 `=== 'bilibili'` 这类分支 |

宿主在 [MediaSourceRegistry.cs](host/MediaSourceRegistry.cs) 按键查找 `IMediaSource`。搜索和视频信息直接调用站点方法。播放、下载和断流恢复共用 `ResolveAsync`，由 `AudioRequest` 区分用途。注册表为音轨记录站点键和原始页面地址，恢复时可据此刷新临时音频链接。空键和重复键在注册时被拒绝，查询未知站点会明确报错。

新增站点时，前端在 `sourceKeys.ts` 增加键，在 `sources.ts` 填写描述，再在 `modes.ts` 选择使用它的模式。宿主用同一个区分大小写的键实现 `IMediaSource` 的搜索、视频信息、音轨解析，在 `MediaSourceRegistry.CreateDefault` 注册一次即可。若站点需要代理，可注入 `ProxyResolver`。平台特有的恢复错误由站点用 `AudioStreamException.Recoverable` 标记。沿用现有能力时无需改动 `HostApi` 和前端桥接方法。

验证命令：

```powershell
pnpm --filter renderer test # 测试使用 Node 22.18+ 的 TypeScript 类型擦除
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" # 从默认入口检查首屏和搜索栏点击（先 pnpm dev:web）
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" --compact # 临时配置和本地 WAV，检查两款皮肤、模式切换及歌单管理
dotnet run --project tools/media-search-check # 离线检查第三站点的五条路径、代理选择、错误分类、响应解析与设置
dotnet run --project tools/media-search-check -- --live # 实际请求所有注册站点，各取 3 条链接
dotnet run --project tools/media-search-check -- --resolve-bili https://www.bilibili.com/video/BV183DFBkEBV # 解析音轨地址及元数据，不保存媒体文件
```

2026-10-28 用「晴天 周杰伦 叶惠美」实测，两站均返回 3 条视频链接，YouTube 包含官方 MV。搜索结果受关键词和平台排序影响，不保证是原曲或官方版本。

## 多播放列表与导入导出

搜索页和歌单详情页的**左侧是「我的歌单」侧边栏**（[`PlaylistSidebar.vue`](renderer/src/components/PlaylistSidebar.vue)），竖排一列，像抽屉一样常驻：

![我的歌单侧边栏](docs/playlist-sidebar.png)

- 点其中一项就进 `/playlist/:id` 的**歌单详情页**（[`PlaylistView.vue`](renderer/src/views/PlaylistView.vue)）：单独一页展示这份歌单的歌曲，地址栏带列表 id，刷新 / 直达都行，id 不存在时跳回搜索页。
- 每项显示条目数，`♪` 标出**播放队列是从哪份歌单载入的**（只是来源标记，不代表队列等于它）；行右侧的 `⋯` 是这份歌单的操作（覆盖 / 追加播放队列、导出这个列表，见下表）。
- 底部是 `＋ 新建列表`、`导入` / `导出`。新建后：正在看歌单就直接进新歌单，在搜索页则留在原地（免得丢搜索结果）。**导出会先让你勾要导哪几份列表**（见下文「导出：自己挑要导哪几份列表」），导入则是选一个文件后合并进当前库。
- 详情页能做这份歌单的全部维护：重命名（回车提交、Esc 取消）、清空、删除（点一次变成「确认删除「XX」？」再确认；只剩一份时按钮是灰的）；歌曲行里可以「播放」「下一首播放」「移除」。

![歌单详情页](docs/playlist-page.png)

**播放队列是一份独立的列表**，和侧边栏里的歌单是两份数据（`music-player.queue.v1` / `music-player.playlists.v2`）：

- 点某首歌的「播放」、或侧边栏的「覆盖播放队列」= 把那份歌单的歌**复制**进队列再播；歌单本身一个字都不改，之后队列里怎么插队、追加都写不到歌单里。
- 「下一首播放」「立即播放」「追加到播放队列」只改队列。`♪` 只是「这次从哪份歌单载入的」标记：删掉那份歌单不会停播，只会让标记消失。
- 歌单这边的增删改（详情页的「移除」「清空列表」、搜索结果的「加入列表」）只改歌单存档，也不会动正在播的队列。
- 播放条上**不再写队列名 / 数量**：队列和来源都在右侧播放列表按钮的面板里（标题是 `播放队列（N 首）`，副标题「从「XX」载入 · 独立于歌单」），上面那一行只留操作和状态。
- 播放条里的「上一首 / 下一首」是**播放按钮两侧的 SVG 图标**（竖条 + 三角，跟设计稿一致），不在上面那行控件里：`AudioPlayer` 的 `transport` 打开时渲染，文字只在 `title` / `aria-label` 里保留（悬停显示「上一首 / 下一首」），不可用时半透明。
- 「播放模式」也是播放条里的图标按钮（[模式定义和切换操作](renderer/src/features/queueFeatures.ts)）：图标表示当前模式（顺序 = 列表+下箭头、列表循环 = 循环箭头、单曲循环 = 循环箭头+1、随机 = 交叉箭头），**点一下切到下一个**，切完在按钮下方浮出 1.2 秒的模式名，免得只看图标猜不出来；`title` / `aria-label` 也写着「播放模式：XX（点击切换）」。上面那行控件只剩「打开日志」（解析中时的「取消播放」、出错时的「重试」）和状态文案。
- **播放条和队列当前行共用播放键逻辑**。队列恢复后可直接播放，正在解析时可取消，暂停后继续会复用有效音源。暂停期间音源失效时保持暂停，等用户点击继续才重新解析并回到暂停位置。播放中出错后点击播放会取消倒计时并重新解析。切歌等待期间进度归零，拿到新时长后才能拖动。
- 老版本升级：第一次启动还没有队列存档时，按**当前选中的歌单**复制一份当队列，看起来和原来一致。

| 数据 | 存储键 | 谁在改 |
| --- | --- | --- |
| 歌单库 | `music-player.playlists.v2` | 侧边栏 / 详情页 / 搜索结果的「加入列表」 |
| 播放队列 | `music-player.queue.v1` | 播放、下一首播放、立即播放、覆盖 / 追加播放队列 |

**侧边栏每一项的 `⋯`**（`⋯` 的悬停提示是「操作：覆盖 / 追加播放队列、导出这个列表」）：

![侧边栏每一项的 ⋯ 菜单（播放队列操作 + 导出这个列表）](docs/playlist-queue-menu.png)

| 操作 | 效果 |
| --- | --- |
| 覆盖播放队列 | 队列变成这份歌单的副本，并从它记住的当前曲目（没有就从第一首）开始播；歌单本身不变，`♪` 移到它上面 |
| 追加到播放队列 | 把这份歌单的歌曲接到**队列**末尾；队列里已有的同一首不会重复插入，而是**移到新加的位置**，正在播的歌不受影响 |
| 导出这个列表 | **只导出这一份**，不用再弹勾选框：走 store 的 `exportToFile([id])` → 系统保存框；文件还是同一种整库 JSON（`playlists` 里只有它），导入时按列表合并。空列表也能导（保留名字）。 |

菜单框宽度固定（232px），里面的歌单名按 `overflow-wrap: anywhere` 折行 —— 名字是用户填的、最长 40 字且可能一整串都没有空格（中文按字断行，一串数字 / 英文只能按任意字符断），不这么处理就会从框里顶出去（见 [`rules/pitfalls.md`](rules/pitfalls.md) 10.1）。侧边栏那一行、导出对话框里的名字仍然单行省略号，因为它们是定宽列表行、可以裁。

追加规则（`playlist/library.ts` 的 `appendItems`）：先按原顺序保留队列里**不在**目标歌单的歌，再按目标歌单的顺序接在后面；重复条目的**作者 / 封面**沿用队列里已有的，只补全缺失字段；**标题允许被新值替换** —— 队列里那个可能是 `B站 视频 · BVxxx` 这类占位标题，解析出的真实标题应该能覆盖它。两个队列操作都只改队列，被引用的歌单不变；空歌单时两项是灰的。

手动回归：播放 A 载入的队列，点侧边栏里 B 那一行的 `⋯` → 追加 → B 的歌接在队列末尾、重复的移到末尾对应的位置、正在播的歌不中断、A 和 B 的存档都不变；再点一次追加 → 提示「顺序没有变化」；点覆盖 → 队列变成 B 的副本（`♪` 移到 B 上），从 B 记住的那首开始播；空歌单的 `⋯` 里两项队列操作是灰的；点导出这个列表 → 保存框 → 打开文件只有这一份歌单；点菜单外或按 `Esc` 收起。

**歌曲行里的「下一首播放」**（[`Playlist.vue`](renderer/src/components/Playlist.vue) 的行按钮，在歌单详情页里）：

![歌单行的「下一首播放」](docs/playlist-play-next.png)

- 把这首歌插到**队列**里正在播放的那首后面（`insertNext` → `library.ts` 的 `insertAfterCurrent`），正在播的歌不中断，**正在看的这份歌单顺序不变**；
- 队列里已经有同一首时把它**移过去**，不会出现两条；点的是当前正在播放的那首时提示「正在播放，队列没有变化」；
- 还没有在播的曲目（刚恢复列表、没点播放）时放到队列最前面；队列为空时它就成了新队列的第一首。
- 搜索结果的「立即播放」用的是同一套插队逻辑（`playNow`）：队列里没有就插到正在播放的下一首再立刻播，队列里已有就直接跳过去播；**不往任何歌单里加歌，也不切换队列来源**。想存进歌单请用「加入列表」。

手动回归：打开歌单 B 的详情页，点 B 里某首歌的「下一首播放」→ 队列条目数 +1、这首歌紧跟在正在播放的那首后面，B 的列表顺序和存档都不变；再点一次 → 提示「已经在…的下一首」；点当前曲目自己的「下一首播放」→ 提示「正在播放，队列没有变化」；在队列来源歌单里点别的歌的「下一首播放」→ 它在队列里被移到正在播放的那首后面（歌单顺序仍然不变）。

**三份状态，互不影响**：

- 选中歌单（`activeId`）：正在浏览 / 编辑的那份，切换它只改选中项，不碰播放器；详情页会把它同步到地址栏。
- 播放队列：播放器自己的一份列表（条目 / 当前曲目 / 播放模式 / 历史），独立持久化。换歌单只是把那份歌单**复制**进队列。
- 来源标记（`playerListId`）：队列从哪份歌单载入的，只用于侧边栏 `♪`、播放条「来源」和详情页的「♪ 队列来源」徽标。
- 删掉任意歌单都不会停播；删掉来源歌单只是摘掉标记。歌单里的「移除 / 清空」也不会影响正在播的队列。

**播放条的播放列表按钮**（[队列面板](renderer/src/features/QueuePanel.vue)，由 `queue` 功能提供）展开的就是这份**独立队列**：

![播放条上的播放列表按钮](docs/player-queue-panel.png)

- 面板标题是「播放队列」+ 条目数，下面一行写着来源（「从「XX」载入 · 独立于歌单」）；当前曲目高亮并标出状态（正在播放 / 已暂停 / 解析中 / 缓冲中 / `3s 后重试`）。
- 点任意一首 = 在队列里切到那首（`play`，队列顺序不变）；点当前曲目 = 暂停 / 继续。
- 每行右边的 `×` = **从播放队列移除这一首**（[`removeFromQueue`](renderer/src/stores/playlist.ts:326) → 播放核心的 `remove`）：只动队列，歌单和「来源」标记都不变；移除的是正在播的那首时，先停掉它，如果当时在播就接着播下一首（队列空了就停）。移除会立刻写进队列存档。
- 打开时会把当前曲目滚进可视区；队列长了自己滚动。点面板外面或按 `Esc` 收起（`Esc` 收起后焦点回到按钮）。
- 搜索页和歌单详情页始终显示播放条。队列为空时播放与切歌按钮禁用，搜索和队列入口仍可用。

手动回归：`pnpm dev` 后播一首歌，点放大镜右边的队列按钮 → 面板里应是「播放队列」+ 来源 + 条目；点别的歌能切歌（面板保持展开）、点当前曲目能暂停 / 继续；点某行右边的 `×` → 这一行消失、上方条目数 -1，重开面板仍然是少了一首（存档已更新）；移除正在播的那首 → 接着播下一首；点面板外面或按 `Esc` 收起；把窗口拖窄，浮层不应越出视口。

实现上是一个播放核心（[`playlist.ts`](renderer/src/playlist/playlist.ts)）+ 一份歌单库（[`library.ts`](renderer/src/playlist/library.ts)）+ 两份存档（[`persistence.ts`](renderer/src/playlist/persistence.ts) 的 `createPlaylistLibraryPersistence` / `createQueuePersistence`）：`playFrom(listId, trackId?)` 把某份歌单复制进队列并播放，`replaceQueueAndPlay` / `appendToQueue` / `insertNext` / `playNow` 都只碰队列。


**存档**：

| 项 | 说明 |
| --- | --- |
| 存储位置 | CEF profile 的 localStorage，key `music-player.playlists.v2`（随用户数据目录走） |
| 旧版升级 | 旧的单列表 `music-player.playlist.v1` 首次启动时升级成「我的音乐」，旧键保留不销毁 |
| 导出 | 先勾选要导出的列表（默认全选），再走系统保存框写 JSON 文件（UTF-8 无 BOM，文件名带时间戳），`HostApi.ExportPlaylists`；侧边栏 `⋯` 里的「导出这个列表」是同一套，只是 id 只有一份 |
| 导入 | 系统打开框读回文本，前端校验后**合并**进当前库：保留已有列表，新列表重新生成 id，同名自动追加「 2」 |
| 兼容格式 | 本程序导出的整库、旧版单列表存档、只有 `items` 的裸列表对象；坏 JSON / 空列表 / 未知格式会明确报错 |
| 校验 | 坏条目、重复 id、`File` / `blob:` / `stream:` 临时地址丢弃；`currentId` 必须存在，历史末尾对应当前项。**歌单存档和队列存档的读、写都走同一份 `normalizeCursor`**（历史维护另有 `pushHistory`，上限 100 只定义一次），不要在存储适配器里再写一遍 |

**导出：自己挑要导哪几份列表**

点侧边栏的「导出」不再直接弹保存框，而是先弹一个选择框（[`ExportPlaylistsDialog.vue`](renderer/src/components/ExportPlaylistsDialog.vue)）：

![导出播放列表：勾选要导出的列表](docs/export-dialog.png)

- 默认全选，可以逐份勾 / 取消，也有「全选 / 全不选」；底部写着「已选 3 / 4 个列表 · 17 首」，按钮是「导出所选（3 个）」，确认后才走系统保存框。
- **只想导一份**就不用开这个对话框：侧边栏那一行的 `⋯` 里直接有「导出这个列表」，走同一个 `exportToFile([id])`。
- **只导出勾中的列表**，文件格式不变（还是 `version: 2` 的整库 JSON，只是 `playlists` 里少了没勾的），所以老播放器、以前导出的文件照样能导入。
- 一份都没勾时「导出所选」是灰的；取消 / `Esc` / 点遮罩都只是关掉对话框，不写文件；宿主保存框里点取消也不会报错。
- 勾选逻辑是纯函数 [`selectPlaylists`](renderer/src/playlist/library.ts:266)（按原库顺序保留、不认识的 id 忽略、一份没有返回 `null`），有单测；store 的 [`exportToFile(ids?)`](renderer/src/stores/playlist.ts:400) 不传 ids 时仍然是整库导出。

手动回归：点「导出」→ 默认全选、底部计数和条目数对得上；取消勾一份 → 计数、首数、「导出所选（N 个）」同步 -1；点「导出所选」→ 系统保存框；打开导出的文件，`playlists` 里只有勾中的那几份；一份都不勾 → 按钮是灰的；`Esc` / 点遮罩 → 关掉且不写文件。

相关代码：[`playlist/library.ts`](renderer/src/playlist/library.ts)（数据层与校验，追加用的 `appendItems`、下一首用的 `insertAfterCurrent`、勾选导出用的 `selectPlaylists`、`mergeTrackMetadata`、判断一次操作有没有真的改变队列顺序的 `sameOrder`、歌单与队列共用的归一化 `normalizeCursor` 和历史维护 `pushHistory`）、[`playlist/persistence.ts`](renderer/src/playlist/persistence.ts)（存储与升级）、[`playlist/playlist.ts`](renderer/src/playlist/playlist.ts)（播放核心，追加 / 插队时用 `setItems` 只换顺序）、[`playlist/modes.ts`](renderer/src/playlist/modes.ts)（播放模式的唯一声明）、[`playlist/presentation.ts`](renderer/src/playlist/presentation.ts)（播放状态 → 文案 / 忙 / 是否解析中，纯函数）、[`stores/playlist.ts`](renderer/src/stores/playlist.ts)（列表管理、加入、`replaceQueueAndPlay` / `appendToQueue` / `insertNext`、导入导出）。单元测试见 `renderer/tests/library.test.mjs`、`playlistPersistence.test.mjs`、`playlist.test.mjs`、`presentation.test.mjs`。

## 数据目录（CEF profile / 缓存 / localStorage）

默认在 **`D:\MusicPlayerData`**，但**用户自己可以改**：第一次启动会弹框让你选位置，之后随时能在「设置 → 数据目录」里换。优先级从高到低：

| 优先级 | 方式 | 例子 |
| --- | --- | --- |
| 1 | 命令行 `--user-data <dir>` | `MusicPlayer.Host.exe --user-data E:\MusicPlayerData` |
| 2 | 环境变量 `MUSICPLAYER_USER_DATA` | `$env:MUSICPLAYER_USER_DATA='E:\MusicPlayerData'` |
| 3 | 用户在设置面板 / 首次启动时选过的目录（记在 exe 同目录 `userdata.txt`） | 双击启动的正常路径 |
| 4 | 便携模式：exe 同目录放一个 `portable.txt`（空文件也行） | 数据落在 `exe目录\data` |
| 5 | 默认 `D:\MusicPlayerData` | 已存在且可写时静默沿用，不弹框 |
| 6 | 兜底 `%LOCALAPPDATA%\MusicPlayer\ver2` | 没有 D 盘 / 默认目录不可写时 |

**第一次启动**（默认目录还不存在、也没配过）会弹这个框，选完记进 `userdata.txt`，以后不再问：

![首次启动选择数据目录](docs/datadir-picker.png)

- 弹框只在**真正需要**时出现：默认目录已存在且可写、或者已经记住过选择，都直接启动，不打扰。
- 想主动再选一次：`MusicPlayer.Host.exe --pick-user-data`；或者在「设置 → 数据目录」点「更改…」。
- 记住的选择存在 **exe 同目录的 `userdata.txt`**（带注释头，删掉它就回到默认位置）。相对路径、`%USERPROFILE%` 这类环境变量都支持。
- 改完要**重启播放器**才生效——CEF 的 profile 路径在进程启动时就定了。设置面板会直接提示这一点。
- 被 `--user-data` / 环境变量指定时（优先级 1、2），设置面板会显示黄色警告：那种情况下在界面里改目录不会生效，得先去掉参数/变量。
- 上次选的目录**失效**（U 盘拔了、盘符变了）不会直接启动失败，会重新弹框让你选；只是目录被删了、盘还在的话会自动重建，不打扰。
- **默认值的兜底**：D 盘不存在或目录不可写时，自动回退 `%LOCALAPPDATA%\MusicPlayer\ver2`，回退结果写在来源标签里（如「D:\MusicPlayerData 不可用，已回退 LOCALAPPDATA」）。而**显式指定**的路径（1、2 两种）不可用时会直接报错，不会偷偷换位置。连兜底都不可写时给出明确错误，让你用 `--user-data` 指定目录。
- **相对路径按 exe 所在目录解析**（不是当前工作目录），所以 `--user-data data` 就是 `exe目录\data`。
- 页面「运行环境」卡片会显示当前实际用的目录和它来自哪种配置（命令行 / 环境变量 / 自定义目录 / 便携模式 / 默认位置），排查时一眼就能看到：

  ![数据目录来源](docs/datadir.png)

- 设置面板里的「数据目录」区块（当前目录、来源、打开、更改）：

  ![设置面板·数据目录](docs/settings-datadir.png)

- 想搬走已有数据：先关掉应用，把旧目录整个拷到新位置，再用上面的方式指过去即可（缓存可以不清，CEF 会自己校验）。从旧版升级过来时，把 `%LOCALAPPDATA%\MusicPlayer\ver2` 里的内容拷进 `D:\MusicPlayerData` 即可延续登录态。
- 界面设置（目前是 YouTube Cookie 文件 / 浏览器、下载目录）存在目录里的 `settings.json`，与 CEF 缓存、`logs` 诊断日志放在一起；删掉它即回到「未配置」，拷到别的机器也能带走。
- 下载的音频默认落在同一目录的 `downloads\`（设置 → 下载里可以改到别处）；换机器时想连下载一起带走，把那个目录拷过去即可。
- 封面缓存在同一目录的 `covers\`（文件名是地址的 SHA-256）。删掉它只会让封面重新下载，不影响歌单和队列；换机器时想连封面一起带走，把整个目录拷过去即可。
- 播放列表存在同一目录里 CEF profile 的 localStorage（换目录 / 清站点数据会丢），跨机器搬家用搜索页的「导出 / 导入」。
- 注意事项：路径含中文没问题（已实测 `D:\code\项目\音乐播放器\...` 可用）；不要指向网络盘 / OneDrive 同步目录 / 只读盘，CEF 对缓存目录的写入要求较高，容易启动失败。目录不可写时会弹出带完整路径的中文错误提示，而不是 CEF 内部的报错。

## 为播放器预留的配置

- `autoplay-policy=no-user-gesture-required`：无需用户点击即可自动播放。
- 用户数据 / 缓存目录可配置（见上一节），登录态、播放列表可持久化。
- CSP 的 `media-src` 已放行 `file:` / `blob:` / `stream:` / dev server 与本地 http（`http://127.0.0.1:*`）；http 媒体走 `stream://` 宿主代理（已实现，见上文「`stream://` 宿主代理」）。`img-src` 额外放行 `cover:`，封面走宿主缓存（见上文「封面缓存」）。
- 窗口尺寸会按屏幕可用区域自适应，小屏也不会撑出屏幕。

## 踩过的坑

**清单在 [`rules/pitfalls.md`](rules/pitfalls.md)** —— 按领域分组：工具链与构建、CefSharp 集成、自定义协议与安全上下文、流式播放与转码、封面与浏览器缓存、外部工具与平台、前端交互时序、数据目录与打包、文档与代码的一致性。每条按**现象 / 根因 / 解法 / 教训**四段写，末尾有按编号的速查索引。

这份清单是**权威真源**：

- **修 bug 的提交必须在对应领域追加一条**（见 [`AGENTS.md`](AGENTS.md)），功能提交、重构提交不强制；
- 已修复的条目不删除，编号只增不减 —— 它的价值是防复发，不是待办；
- README 和 `docs/` 保留**设计理由**（例如为什么封面要在应用层按内容缓存、为什么 http 媒体必须走 `stream://`），`rules/pitfalls.md` 保留**排查路径**（看到什么现象 → 为什么会这样 → 怎么查）。两者冲突时以 `rules/pitfalls.md` 为准。
