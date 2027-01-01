# 架构

> 返回 [项目 README](../README.md)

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
├─ tools/ui-check/searchBar.mjs # ★ 搜索栏真实点击回归（CDP，命令见 docs/development.md）
├─ renderer/src/debug/uiTrace.ts # ★ UI 诊断时间线（--debug-ui / Ctrl+Shift+D）
├─ README.md                  # 简介、导航、环境要求、常用命令和踩坑入口
├─ README.original.md         # 拆分前的 README 全文备份
├─ docs/                      # 按主题拆分的说明文档
├─ rules/pitfalls.md           # ★ 踩坑记录：现象 / 根因 / 解法 / 教训（修 bug 必须追加一条）
├─ package.json                # 一键脚本
└─ pnpm-workspace.yaml
```

## 皮肤布局编辑器

自由布局在 `skins/layout.ts` 的 `PART_DEFINITIONS` 登记名称、文本、旋转、热区和图片要求。全部图层可用独立区块名重复放置。`skins/artwork.ts` 的 `LOCAL_IMAGES` 把图层字段对应到皮肤默认素材，供渲染、检查、编辑和打包共用。添加菜单、参数校验、素材面板和速查表共用这些声明。`imageSlots` 结合组件的 `images`、按钮状态、透明热区及独立静音键生成可选用途。图片选择器和高清检查通过 `slotAsset` 共用图层引用与固定文件名的解析。新建尺寸只用于放入画布，旧 INI 缺省尺寸继续按原规则解析。功能类组件仍由 `FeatureSlot` 实际挂载时占位，纯视觉图层不影响更多菜单。


每次打开 `SkinLayoutEditor.vue` 都创建一份独立的 [useLayoutDocument](../renderer/src/skins/editor/useLayoutDocument.ts) 草稿。INI 原文和图片差异共同参与撤销，最多保留 80 步。选中项、缩放和模拟播放状态由界面管理。

属性修改通过 `apply` 校验后生效。拖动从按下时的文档计算每一帧，越界保留最近的有效预览，松手只记一步，取消或回到起点不清空重做记录。保存沿用皮肤目录的 `saveDraft`，继续检查外部修改。

[SkinLayerTree](../renderer/src/components/skin-editor/SkinLayerTree.vue) 按现有图层顺序和父子关系生成可见行，维护折叠状态及素材检查视图。选择和添加请求由编辑器处理，画布选中子图层后，列表只展开对应的祖先。按层级筛选时，布局编辑器从完整布局派生列表和画布共用的匹配项。画布保留容器的几何关系，仅隐藏未匹配图层的外观并排除其命中。

[组件模板](../renderer/src/skins/editor/componentTemplates.ts) 复用图层区块。以前要复用一个音量表，需要手抄多段 INI、检查重名并重写父级。现在内置片段和本机保存的片段都用 `parseLayout` 在临时画布上检查，按有效键保留图层属性。插入时先为每个图层分配名称，再重写内部父级，允许子层在原文件中排在父级之前。最终文本通过现有草稿一次提交和校验。播放器加载时不依赖模板库。普通添加与模板共用图层命名和居中放置。模板按原尺寸放置，以保持内部几何与动画参数一致。

[组件资源库](../renderer/src/skins/editor/useComponentLibrary.ts) 管理旧模板迁移、本机索引和安装。以前仅靠浏览器存档，分享时无法保证接收方拥有同名图片和兼容能力。[组件包检查](../renderer/src/skins/editor/componentPackage.ts) 在模板解析基础上拒绝未知或重复的字段、失效的图层关系、无效的默认值、缺失或多余的图片和不支持的能力。所需能力从实际图层和包声明合并得到，临时禁用不等于能力缺失。预览使用模拟播放器，导入经确认后才写入库。

[宿主组件库](../host/ComponentLibrary.cs) 将每份组件保存在当前数据目录的 `Components/pkg-<id>.mpcomponent`。格式 1 是 ZIP，只读取 UTF-8 的 `manifest.json`、`component.ini`、可选 `preview.png` 和 `assets/<完整素材键>.png`。保留完整键以区分 `assets/art-1.png` 和 `assets/assets/art-1.png`。宿主按白名单读取流，不按包内路径解压，不接受链接、脚本或附加文件。列表先读描述、布局和缩略图，打开时校验并解码完整素材。更新与删除会核对磁盘版本，保存经同目录临时文件复读后再替换。

单包上限 32 MiB，最多 256 个条目，解压合计 64 MiB。描述上限 16 KiB，布局 256 KiB，缩略图 512 KiB，单张 PNG 8 MiB、宽高各不超过 4096，含缩略图合计不超过 33,554,432 像素。

[SkinBindingEditor](../renderer/src/components/skin-editor/SkinBindingEditor.vue) 按组件的动画资格显示。数据来源、目标、配置键与最终值均取自 [bindings.ts](../renderer/src/skins/bindings.ts)，正式播放器和编辑器共用同一套映射。调整来源、反向或解绑时，相关字段作为一次修改提交。预览滑杆只操作 `useSkinPreview` 的播放器。新增归一化信号时，在来源表提供读法、补齐模拟操作并检查 CSS 变量和速查表。列表和指令保留各自的交互语义。

[SkinInteractionEditor](../renderer/src/components/skin-editor/SkinInteractionEditor.vue) 根据 `interactions.ts` 提供的手势、动作和条件生成编辑项。等待标记跟随前一个分组动作移动。重排、删除动作和清除关联条件产生的字段变化一次提交，统一校验和撤销。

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
_browser.JavascriptObjectRepository.Register("hostApi", _host, BindingOptions.DefaultBinder);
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
- 在创建浏览器前开启 `CefSharpSettings.ConcurrentTaskExecution`。音轨解析、断流恢复、搜索、视频信息和下载直接返回 `Task<string>`，相互独立。需要顺序的操作由调用方逐次等待，例如桌面布局一次只发送一帧。
- 播放与恢复共用 `invokeMedia`。并发调用可能乱序，页面先通过 `BeginMediaRequest` 取得请求 ID，再传给解析或恢复。取消时调用 `CancelMediaRequest`，已撤销的 ID 即使晚到也不会启动解析。刷新页面或关闭窗口时回收未完成的请求。
- UI 相关调用必须切到 WinForms 线程（`HostApi.OnUiThread`）。

可用方法以 [HostApi.cs](../host/HostApi.cs) 的公开接口为准。[bridge/host.ts](../renderer/src/bridge/host.ts) 维护对应的前端类型和调用封装。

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

  ![搜索栏展开时盖住内容、内容不动](shell-search-overlay.png)
- 顶部栏和播放条共用 `stores/search.ts` 的输入、模式和结果。顶部栏提交后进入搜索页，播放条提交后留在当前页面。
- 内置模板的底部播放条使用 `position: fixed`，有侧边栏时让开左边一列。自由布局的播放器高度取决于画布比例，单独占右侧第二行，避免盖住歌单末尾。

## 为播放器预留的配置

- `autoplay-policy=no-user-gesture-required`：无需用户点击即可自动播放。
- 用户数据 / 缓存目录可配置（见[数据与设置](data-directory.md)），登录态、播放列表可持久化。
- CSP 的 `media-src` 已放行 `file:` / `blob:` / `stream:` / dev server 与本地 http（`http://127.0.0.1:*`）；http 媒体走 `stream://` 宿主代理（已实现，见[播放文档](playback.md)的 `stream://` 宿主代理一节）。`img-src` 额外放行 `cover:`，封面走宿主缓存（见[播放文档](playback.md)的封面缓存一节）。
- 窗口尺寸会按屏幕可用区域自适应，小屏也不会撑出屏幕。
