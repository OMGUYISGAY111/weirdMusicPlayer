# 音乐播放器 · app端（CEF + TypeScript + Vue 3）

一句话：**CEF 内核（CefSharp 154 / Chromium 154）当容器，Vue 3 + TypeScript + Vite 写界面，C# WinForms 做宿主窗口和本地能力。**

启动后直接进入音乐搜索页。左侧管理歌单，顶部搜索歌曲，底部控制播放。音频解析期间可继续搜索、切歌、换肤和操作窗口，按暂停会取消本次解析。已开启紧凑模式时，启动后仍只显示播放器。

[下载 Windows 版](https://github.com/OMGUYISGAY111/weirdMusicPlayer/releases/latest) · [0.2.0 更新说明](docs/releases/0.2.0.md) · 已安装的版本可在「设置 → 软件更新」中检查更新。

## 文档导航

项目说明按主题放在 `docs/`，README 只保留简介、环境要求、常用命令和踩坑入口。

| 文档 | 内容 |
| --- | --- |
| [架构](docs/architecture.md) | 目录结构、[组件定义、布局草稿、图层树与层级筛选、容器整体拉伸、双箭头横拖调数、交互编辑](docs/architecture.md#皮肤布局编辑器)、页面加载、前后端通信、应用外壳、预留配置 |
| [皮肤引擎设计约束](rules/skin-engine.md) | [布局渲染、实例与编辑画布](docs/skins.md#布局渲染与实例管理)、[能力组合表](docs/skin-combinations.md)、[九款示例与绑定定位回归](docs/skin-combinations.md#示例回归)、[抽屉动画回归](docs/skin-combinations.md#抽屉动画回归)、配置扩展边界与兼容性验收 |
| [播放](docs/playback.md) | AudioPlayer、播放分层、`stream://`、B站 / YouTube、封面缓存、播放器布局、[设置窗口拖动与调整大小、桌面横拖换肤、带当前封面的缩略图缓存与停留预览、随行程收短的指示线、分级放大预览与名称渐隐、原位缩放与持久置顶](docs/playback.md#桌面模式)及下载 |
| [搜索](docs/search.md) | 搜索流程、B 站分 P 逐行播放、多选和全选加入歌单、搜索模式圆点、UI 诊断、站点注册表 |
| [歌单](docs/playlists.md) | 拖动歌曲调整播放顺序、多播放列表、独立播放队列、导入导出 |
| [组件资源库与离线分享](docs/skin-layout.md#组件资源库与离线分享) | 搜索、分类、收藏、预览，导出和导入 `.mpcomponent`，按 ID 管理更新、降级和独立副本。翻页组件可保留切歌和皮肤跳转动作，插入时检查目标页面 |
| [进度与音量配色](docs/skin-layout.md#滑杆配色) | 布局编辑器显示继承颜色，可独立调整填充和轨道，恢复继承或查看灰度位置图 |
| [分组开关状态图](docs/skin-layout.md#给组件换图) | 展开图与收起图可以分别选择、检查尺寸和还原。省略收起图时沿用展开图 |
| [Headspace 皮肤](docs/wmp.md#headspace) | 左右抽屉可独立拖动，开关图片随拨片缩放并跟随目标组切换，固定位置的控件只在抽屉展开后显示 |
| [IRIS 01 · 鸢尾机械播放器](docs/iris.md) | [安装外部皮肤](docs/iris.md#安装外部皮肤)，用播放键和拨片切换三种形态，也可打开独立试听台 |
| [伸缩画布 · 游标](docs/skin-layout.md#伸缩画布) | 拖动拨片改变外框宽高，按钮保持原尺寸。可在布局编辑器选择分组和收起尺寸 |
| [容器嵌套](docs/skin-layout.md#容器嵌套) | [机芯示例](examples/skins/机芯/skin.ini) 演示嵌套定位。在左侧图层列表里将组件拖到容器或独立表面，拖回画布可移出。选中容器可整体移动和拉伸。重复单击可轮选重叠图层，拖动和拉伸时显示[对齐线](docs/skin-layout.md#可视化布局编辑器) |
| [布局退出自动保存](docs/skin-layout.md#操作) | 返回设置、按 Esc 或点击编辑器外部时保存布局和图片。文件冲突时保留草稿，可手动放弃 |
| [编辑背景色](docs/skin-layout.md#操作) | 画布和图层可选 **透明**，也可以点 **默认** 恢复皮肤原有的配色规则 |
| [删除交互动作](docs/skin-layout.md#事件绑定) | 点动作右侧的删除按钮移除这一步，保留同一手势的其他动作，支持撤销。 |
| [多选移动](docs/skin-layout.md#操作) | 按住 Ctrl 多选，拖动任一选中图层即可一起移动。方向键可微调，Ctrl+Z 可整批撤销。 |
| [删除组件](docs/skin-layout.md#操作) | 选中图层或容器，点 **删除** 或按 Delete，整组可一次撤销。**隐藏** 仍保留配置 |
| [GIF 动图](docs/skin-layout.md#给组件换图) | [樱音](examples/skins/樱音) 播放时跳舞。[发条星夜](examples/skins/发条星夜) 在 SSP 风格对话框里用 ASCII 按键控制播放，人物和日文台词随播放状态切换。两款暂停时都恢复静图。布局编辑器可为装饰图开启[动态透明裁切](docs/skin-layout.md#动态透明裁切)，让桌面窗口跟随 GIF 当前帧，透明处可点到下方窗口。批量导入和组件分享保留动画 |
| [彩色热区](docs/skin-layout.md#彩色热区) | 多个按钮可叠放在同一张图上，每个按钮只响应自己选中的颜色。 |
| [帧动画](docs/skin-layout.md#帧动画) | 进度和音量按比例显示序列帧，分组可分层延时开合 |
| [交互音效](docs/skin-layout.md#交互音效) | 给点击、展开和收起动作配本地 WAV 音效 |
| [灰度图滑杆](docs/skin-layout.md#灰度图滑杆) | [双弧示例](examples/skins/双弧/skin.ini) 用一张 PNG 同时定义进度和音量的弧形轨道与点击位置 |
| [音乐欣赏课](docs/skins.md#我们的音乐会) | [我们的音乐会](examples/skins/我们的音乐会) 用七页互动课件带你听《茉莉花》、打节拍、比较音色和编排歌单，每页都配有独立的欣赏版式，点击黄色喇叭播放或暂停，常态、悬停和按下均显示同一张 PowerPoint 2007 喇叭图，翻页联动切歌。布局编辑器可直接选择各页 |
| [导出组件样式](docs/skin-layout.md#组件资源库与离线分享) | 组件包保留内部图层的 CSS、关键帧和装饰图。旧组件可从来源皮肤的画布补导。 |
| [重复添加原生控件](docs/skin-layout.md#重复添加原生控件) | 同一种按钮、文字、滑杆和面板入口可以放在多处。每个图层独立设置素材、位置、样式和手势，共用播放数据。组件包携带单独指定的图片 |
| [多个播放键](docs/skin-layout.md#操作) | 同一皮肤可放置多个播放键，同步播放状态。每个按钮可独立设置位置、尺寸和六张状态图，支持随自定义组件重复插入 |
| [多个「更多」按钮](docs/skin-layout.md#操作) | 同一皮肤可在不同位置放置多个「更多」，共用一个菜单。已有入口时仍可插入带「更多」的组件 |
| [子皮肤切换](docs/skin-layout.md#同一款皮肤的多种形态) | [三态电台](examples/skins/三态电台) 演示主界面、迷你横条和看板互切。布局编辑器顶部可以直接添加和切换子皮肤，缺少返回手势时可用「更多 → 回到主皮肤」 |
| [皮肤输入与异步任务](docs/skin-layout.md#输入与异步任务) | [寻声示例](examples/skins/寻声/skin.ini) 演示站点选择、回车搜索、结果抽屉、选择或新建目标歌单、下载和歌单文件操作。布局编辑器可插入「搜索与下载」组件 |
| [皮肤速查表](docs/skin-css.md#皮肤速查表) | 在 CSS 和布局编辑器中搜索、复制变量和事件，按当前皮肤生成选择器与分组动作，可另存完整 Markdown 或 TXT |
| [皮肤](docs/skins.md) | [卡片预览与滑动吸附](docs/skins.md#播放器皮肤)、内置与外部皮肤、[L3 拖拽布局与画布缩放](docs/skin-layout.md#可视化布局编辑器)、[多图层封装与实例参数](docs/skin-layout.md#组合为组件)、[组件模板与跨皮肤复用](docs/skin-layout.md#组件模板)、[系统字体、条件文字样式与组件参数](docs/skin-layout.md#字体与文字样式)、[曲目信息卡与文本来源](docs/skin-layout.md#文本来源)、[局部状态、三页切换与双栏歌单](docs/skin-layout.md#局部状态与组件联动)和[双舱电台示例](examples/skins/双舱电台)、[集合列表与列表项模板](docs/skin-layout.md#集合列表与列表项模板)和[随身唱片架示例](examples/skins/随身唱片架/skin.ini)、[自定义歌单列表行](docs/skin-layout.md#自定义歌单列表行)、[歌曲行动作](docs/skin-layout.md#用当前列表项选曲)、[进度、音量与音乐频段绑定](docs/skin-layout.md#编辑数值绑定)与[仪表示例](examples/skins/仪表/skin.ini)、[批量导入素材与目录管理](docs/skin-layout.md#动态素材目录)、[给组件换图](docs/skin-layout.md#给组件换图)、[小按钮点击范围](docs/skin-layout.md#小按钮点击范围)、[高清素材检查](docs/skin-layout.md#高清素材检查)、[框选透明热区](docs/skin-layout.md#框选透明热区)、[自动按钮反馈](docs/skin-layout.md#状态图片与转速)、[L4.1 皮肤 CSS 编辑器](docs/skin-css.md#在播放器里编辑)、[L4.2 音乐响应](docs/skin-css.md#音乐响应)、[声浪](examples/skins/声浪/skin.css)与[潮汐](examples/skins/潮汐/skin.css)示例、[PNG 异形裁切](docs/skin-layout.md#png-异形裁切)、[音乐可视化](docs/skin-layout.md#音乐可视化)、[图层分组与抽屉](docs/skin-layout.md#图层分组与抽屉)、[可拖动抽屉与游标示例](docs/skin-layout.md#可拖动抽屉)、[L5.4 可视化交互编辑](docs/skin-layout.md#可视化交互编辑)、[动作参数与功能面板](docs/skin-layout.md#动作参数)、[动作参数来源](docs/skin-layout.md#动作参数来源)、[播放器生命周期事件](docs/skin-layout.md#播放器生命周期事件)与[切歌提示和缓冲灯示例](examples/skins/事件/skin.ini)、[L5.3 抽屉动画串联与分组独立等待](docs/skin-layout.md#抽屉动画串联)、[条件属性与优先级](docs/skin-layout.md#条件属性与优先级)和[状态唱机](examples/skins/状态唱机/skin.ini)、[连续输入与自制旋钮](docs/skin-layout.md#连续输入)和[调音台示例](examples/skins/调音台/skin.ini)、[L5.2 内置状态条件](docs/skin-layout.md#内置状态条件)、[L5.1 事件绑定与组合动作](docs/skin-layout.md#事件绑定)与[轻触示例](examples/skins/轻触/skin.ini)、[WMP 皮肤导入](docs/wmp.md)（含 [Half-Life 2](docs/wmp.md#half-life-2)）、[功能注册与组件自动收纳](docs/skins.md#增加播放器功能) |
| [打包](docs/packaging.md) | Windows 安装向导支持选择路径并检查可用空间，便携版解压后双击 WeirdMusic.exe |
| [软件更新](docs/packaging.md#发布更新) | 设置中检查 GitHub Releases、下载增量包并选择重启时机，便携版默认手动检查 |
| [数据与设置](docs/data-directory.md) | 数据目录优先级、迁移、设置面板 |
| [开发与验证](docs/development.md) | 验证命令、自定义组件跨皮肤存档、画布拖动与撤销模拟、布局编辑器轮选、对齐与横拖调数、文字图层恢复与保存、[透明热区](docs/skin-layout.md#框选透明热区)四角点击回归、桌面测试临时数据清理、踩坑记录入口 |
| [其他](docs/misc.md) | 尚未归入专题的章节兜底 |

拆分前的全文保存在 [README.original.md](README.original.md)。

## 环境要求

- Windows 10/11 x64
- **.NET 8 SDK**（含 WindowsDesktop 运行时）
- **Node 20+ / pnpm 10**
- VC++ 2015–2022 运行时（CefSharp 依赖，一般机器已带）

CEF 二进制由 NuGet 包 `CefSharp.WinForms.NETCore` 自带（约 300MB），**不需要自己下载或编译 CEF，也不需要 Visual Studio / MSVC**。

> 上面是**开发机**的要求。只想把成品给别人用，请看[便携包](docs/packaging.md)；目标机器**不需要**装 .NET。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm install` | 装前端依赖（宿主依赖由 `dotnet restore` 自动拉取） |
| `pnpm dev` | 同时起 Vite + CEF 宿主，改前端代码立即热更新 |
| `pnpm dev:web` | 只起 Vite，用浏览器预览页面（此时 `hostApi` 走降级模拟值） |
| `pnpm build` | 打包前端 + 编译宿主（Release） |
| `pnpm start` | 直接跑宿主，加载本地 `renderer/dist`，不需要 dev server |
| `pnpm package` | 在 `artifacts/releases` 生成 [Windows 安装版和便携版](docs/packaging.md)，自带 .NET 和 CEF。启动入口为 `WeirdMusic.exe` |
| `pnpm package:portable` | 只生成便携版和更新文件 |
| `pnpm package:fast` | 旧行为：只发布到 `dist\`，依赖目标机器已装 .NET 8 桌面运行时 |
| `pnpm typecheck` | 只做 Vue/TS 类型检查 |
| `pnpm clean` | 清理构建产物 |

命令行构建 [测试工具](tools/Directory.Build.props) 时，MSBuild 优先用硬链接复用同盘的 CEF 等依赖，跨盘时自动复制。资源管理器仍会在每个目录显示完整文件大小。请勿原地修改测试输出里的依赖文件，改动会同步到链接的缓存。若要独立副本，先用 `dotnet clean tools/cover-check -c Release` 清理对应项目和配置，再构建时加 `-p:CreateHardLinksForCopyLocalIfPossible=false`。宿主与发布包不受此设置影响。

## 开发与验证

从[全局约定](AGENTS.md)进入[前端](renderer/AGENTS.md)、[宿主](host/AGENTS.md)或[测试工具](tools/AGENTS.md)的局部规则。前端按行为关联跨目录的组件和 store。各模块列出适用的测试，实际操作见[验证命令](docs/development.md)。

例如只改时间格式时可先在仓库根运行 `node --test renderer/tests/format.test.mjs`，再核对播放器里的显示。该测试直接导入 TypeScript 源码，需使用支持直接运行 `.ts` 的 Node 环境。

共享逻辑按关键词查[单一所有者表](rules/owners.md)。用 PowerShell 7 运行 `./tools/check-owners.ps1 -Id 8,9` 可定位播放状态和时间格式化的实现，其他概念换成对应编号。

运行[封面和播放检查](docs/development.md)时，工具会像宿主一样先初始化 Velopack，再用临时数据目录启动 CEF。

## 踩过的坑

**清单在 [`rules/pitfalls.md`](rules/pitfalls.md)** —— 按领域分组：工具链与构建、CefSharp 集成、自定义协议与安全上下文、流式播放与转码、封面与浏览器缓存、外部工具与平台、前端交互时序、数据目录与打包、文档与代码的一致性。每条按**现象 / 根因 / 解法 / 教训**四段写，末尾有按编号的速查索引。

这份清单是**权威真源**：

- **修 bug 的提交必须在对应领域追加一条**（见 [`AGENTS.md`](AGENTS.md)），功能提交、重构提交不强制；
- 已修复的条目不删除，编号只增不减 —— 它的价值是防复发，不是待办；
- README 和 `docs/` 保留**设计理由**（例如为什么封面要在应用层按内容缓存、为什么 http 媒体必须走 `stream://`），`rules/pitfalls.md` 保留**排查路径**（看到什么现象 → 为什么会这样 → 怎么查）。两者冲突时以 `rules/pitfalls.md` 为准。
