# 单一所有者

一个概念**只能有一处声明**，其余位置一律 import。本节是唯一权威：`rules/pitfalls.md` 记坑，`pre-implementation-inventory` skill 记流程，都不重复这张表。

| # | 概念 | 唯一所有者 | 目标 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | 站点键集合 | `renderer/src/search/sourceKeys.ts` → `REMOTE_SOURCE_KEYS` | 1 处声明 | ✅ 已收编 |
| 2 | 站点差异（面板标题 / 角标 / matchId / 站内搜索页） | `renderer/src/search/sources.ts` → `SOURCE_INFOS` | 1 处声明 | ✅ 已收编 |
| 3 | 搜索模式的站点集合 | `renderer/src/search/modes.ts` → `SEARCH_MODES` | 1 处声明 | ✅ 已收编 |
| 4 | 播放模式集合与默认值 | `renderer/src/playlist/modes.ts` → `PLAYBACK_MODES` + `DEFAULT_PLAYBACK_MODE` | 1 处声明 | ✅ 已收编 |
| 5 | 归一化不变量 / 历史维护 | `renderer/src/playlist/library.ts` → `normalizeCursor` + `pushHistory` | 1 处实现 | ✅ 已收编 |
| 6 | 元信息合并（标题新值优先；作者 / 封面保留已有） | `renderer/src/playlist/library.ts` → `mergeTrackMetadata` | 1 处实现 | ✅ 已收编 |
| 7 | 「顺序是否变化」判定 | `renderer/src/playlist/library.ts` → `sameOrder` | 1 处实现 | ✅ 已收编 |
| 8 | 播放状态 → 文案 / 忙 / 是否解析中 | `renderer/src/playlist/presentation.ts` → `statusView` | 1 处实现 | ✅ 已收编 |
| 9 | 时长格式化 / 时间码 | `renderer/src/lib/format.ts` → `formatTimecode` + `formatDuration` | 1 处实现 | ✅ 已收编 |
| 10 | 搜索每站条数默认值 | `renderer/src/search/songVideoSearch.ts` → `DEFAULT_LIMIT` | 1 处声明 | ✅ 已收编 |
| 11 | 宿主方法名单 | `host/HostApi.cs`（源）→ `renderer/src/bridge/host.ts`（镜像） | 待 codegen | ⚠️ 待 codegen |
| 12 | 代理来源（显式 → 环境变量 → WinINET） | `host/ProxyResolver.cs` → `Resolve` | 1 处实现 | ✅ 已收编 |
| 13 | C# 站点分发 | `host/MediaSourceRegistry.cs` → `IMediaSource` + `CreateDefault` | 0 处内联分派 | ✅ 已收编 |
| 14 | 内置皮肤清单、默认皮肤及内置键校验 | `renderer/src/skins/registry.ts` → `PLAYER_SKINS` + `DEFAULT_SKIN` + `isBuiltinSkinId` | 1 处声明 | ✅ 已收编 |
| 15 | 播放器界面的状态订阅与公共操作 | `renderer/src/skins/usePlayer.ts` → `usePlayer` + `SkinPlayer` | 1 处实现 | ✅ 已收编 |
| 16 | 默认音量、进度与音量的比例限制 | `renderer/src/playback/levels.ts` → `DEFAULT_VOLUME` + `clamp01` | 1 处实现 | ✅ 已收编 |
| 17 | 皮肤偏好、本机存档与当前生效皮肤 | `renderer/src/stores/settings.ts` → `selectedSkinId` + `selectSkin` 管理存档，`selectedSkin` 解析已选主皮肤和子皮肤，`activeSkin` 优先使用第 61 项的临时 `desktopPreviewId` | 1 处存档 | ✅ 已收编 |
| 18 | 通用和队列播放功能及键类型 | `renderer/src/features/registry.ts` → `playerFeatures` + `FeatureId`，`PanelId` 按面板组件派生，`PANEL_LABELS` 和 `MODE_VIEWS` 共用面板短名与模式文案，队列专属项由 `features/queueFeatures.ts` 的 `useQueueFeatures` 注入，可被组件替代的功能在各自注册项声明 `componentProvider` | 每项 1 处注册 | ✅ 已收编 |
| 19 | 播放器功能占位、去重与更多入口 | `renderer/src/features/layout.ts` → `createLayout` | 1 处实现 | ✅ 已收编 |
| 20 | 播放器公共面板开关与焦点 | `renderer/src/features/context.ts` 的 `openPanel` 和 `toggle` 管理入口与状态，`components/FeaturePanel.vue` 处理外部点击与 Esc | 每播放器 1 处 | ✅ 已收编 |
| 21 | 搜索条件、请求和结果 | `renderer/src/stores/search.ts` → `useSearchStore`，`components/SearchBar.vue` 和 `skins/FormControl.vue` 共用输入，按次筛选站点 | 1 处实现 | ✅ 已收编 |
| 22 | 搜索结果的播放和加入歌单 | `renderer/src/search/useSearchActions.ts` → `onPlay` + `onAdd`，`SearchResults.vue` 和 `QueuePanel.vue` 共用。目标选项由 `useSearchActions` 的 `playlistOptions` 派生，`components/VideoParts.vue` 按视频管理勾选，`components/PlaylistTargetMenu.vue` 管理单首和批量加入的目标菜单，`stores/playlist.ts` 的 `addTo` 合并曲目并一次保存 | 1 处实现 | ✅ 已收编 |
| 23 | 皮肤播放操作契约与队列接线 | `renderer/src/playback/types.ts` → `PlayerPlayback`，`playlist/playbackAdapter.ts` → `createQueuePlayback`，独立实例由 `skins/usePlayer.ts` 提供默认实现 | 每种场景 1 处 | ✅ 已收编 |
| 24 | 队列播放键语义、失败处理和重试计时 | `renderer/src/playlist/playlist.ts` → `isPreparing`、`canPausePlayback`、`toggle`、`fail`、`scheduleAutoRetry` | 1 处实现 | ✅ 已收编 |
| 25 | 紧凑模式偏好、切换与仅播放器布局 | `renderer/src/stores/settings.ts` → `compact` + `canToggleCompact` + `toggleCompact`，`playerOnly` 供 `App.vue` 和 `QueuePlayer.vue` 共用 | 1 处实现 | ✅ 已收编 |
| 26 | 歌单管理界面 | `renderer/src/components/PlaylistSidebar.vue` 管理列表和导入导出，`PlaylistDetail.vue` 管理当前歌单和歌曲操作，`Playlist.vue` 提供排序落点，`playlist/library.ts` 的 `moveTrackBefore` 和 `orderQueueByList` 计算歌单和队列顺序，`stores/playlist.ts` 的 `moveTrack` 保存 | 页面与浮层各复用同一份组件 | ✅ 已收编 |
| 27 | 桌面皮肤尺寸与可见区域 | `renderer/src/desktop/useDesktopWindow.ts` 读取 `activeSkin.desktopWidth`，测量并转换为物理像素 | 1 处测量 | ✅ 已收编 |
| 28 | 桌面模式切换与窗口管理 | `renderer/src/stores/settings.ts` 管理模式、图钉存档与启动恢复，`host/DesktopWindow.cs` 管理原生裁切、定位、拖动、置顶维护和恢复，`host/SkinDragSurface.cs` 仅在缩放时捕获空白区域横拖，复用第 47 项的屏幕换边判定 | 1 处管理原生窗口 | ✅ 已收编 |
| 29 | 默认启动页面 | `renderer/src/router/index.ts` 的根路由指定默认页面，未知地址回到根路由 | 1 处声明 | ✅ 已收编 |
| 30 | 皮肤类型与运行时目录 | `renderer/src/skins/types.ts` 定义 `SkinId` 和 `Skin`，`renderer/src/skins/catalog.ts` 的 `isSkinId` 校验存档键，`useSkinCatalog` 统一查找、刷新和回退 | 1 处目录 | ✅ 已收编 |
| 31 | 皮肤视图分派和插槽透传 | `renderer/src/skins/SkinView.vue` 根据皮肤来源选择视图，`AudioPlayer.vue` 保持控制器和功能面板常驻 | 1 处分派 | ✅ 已收编 |
| 32 | 外部皮肤文件与素材协议 | `host/SkinLibrary.cs` → `Scan` 和 `Create` 共用当前数据目录的图片与短音效快照 | 1 处扫描 | ✅ 已收编 |
| 33 | 皮肤素材、配置和控件回退 | `renderer/src/skins/external.ts` 的 `ASSET_KEYS` 登记固定素材，`assetKeys` 汇总实际目录图片，`parseSkinFolders` 解析配置，`SkinView.vue` 通过 `artwork.ts` 的 `artworkSize` 按素材快照共享尺寸请求，再通过 `artwork.ts` 的 `useArtwork` 供按钮读取 | 每种素材 1 处登记 | ✅ 已收编 |
| 34 | 外部皮肤配色 | `renderer/src/skins/external.ts` 的 `COLOR_KEYS` 和 `parseSkinFolders` 校验颜色及不透明度，`SkinView.vue` 的 `skinStyle` 将变量限定在皮肤根节点 | 每个配置键 1 处登记 | ✅ 已收编 |
| 35 | 外部皮肤自由布局 | `renderer/src/skins/layout.ts` 的 `PART_DEFINITIONS` 登记组件能力与新建尺寸，滑杆配色复用第 79 项，`parseLayout` 校验画布、控件与裁切范围，`LayoutPlayer.vue` 按设计坐标绘制 | 1 处解析 | ✅ 已收编 |
| 36 | 皮肤播放进度与缓冲区间 | `renderer/src/skins/useProgress.ts` 的 `useProgress` 计算时间、进度比例和缓冲段，处理原生滑杆跳转，`skins/PositionMap.vue` 处理进度和音量的灰度点亮及序列帧显示，采样见第 72 项 | 1 处计算 | ✅ 已收编 |
| 37 | 皮肤按钮状态图 | `renderer/src/skins/artwork.ts` 的 `buttonKeys` 派生文件名，`ButtonArtwork.vue` 处理按下、悬停和普通图标的显示顺序 | 1 处选图 | ✅ 已收编 |
| 38 | 皮肤随播放旋转 | `renderer/src/skins/layout.ts` 校验 `SpinRPM`，`SkinView.vue` 根据 `player.playing` 统一控制 `mp-spin` | 1 处动画 | ✅ 已收编 |
| 39 | 皮肤缩放范围、按皮肤存档与拖动 | `renderer/src/stores/settings.ts` 的 `SKIN_SCALE`、`setSkinScale` 与 `skinFactor` 提供倍率，`components/QueuePlayer.vue` 的 `resizeSkin` 处理边缘拖动，`components/SkinScale.vue` 提供设置页和桌面工具条共用的滑杆与重置按钮 | 1 处存档和范围校验 | ✅ 已收编 |
| 40 | 皮肤制作模式和配置诊断 | `host/MainForm.cs` 的 `SetSkinPreview` 通知文件变化，`renderer/src/skins/catalog.ts` 合并刷新，`external.ts` 的 `IniSection` 记录实际读取的键和行号 | 1 处监听，沿用原扫描与解析 | ✅ 已收编 |
| 41 | 自由布局支点、状态过渡与数值绑定 | `renderer/src/skins/layout.ts` 的 `motion` 校验参数，`skins/bindings.ts` 的 `BIND_SOURCES`、`BIND_TARGETS`、`bindingKeys` 和 `resolvePose` 统一提供信号、目标、配置键与映射结果，绑定目标由第 79 项派生，`components/skin-editor/SkinBindingEditor.vue` 负责编辑和模拟调节 | 1 处校验和派生 | ✅ 已收编 |
| 42 | 外部皮肤 CSS | `renderer/src/skins/skinCss.ts` 的 `compileSkinCss` 校验规则并按组件图层筛选样式、隔离关键帧，`mapCssArt` 重映射组件样式中的图片变量，`useSkinCss` 隔离实例，`SkinView.vue` 提供播放数据 | 1 处编译与挂载 | ✅ 已收编 |
| 43 | CSS 编辑与模拟播放 | `renderer/src/components/SkinCssEditor.vue` 管理草稿与预设，`skins/useSkinPreview.ts` 提供独立快照，`skinCss.ts` 的 `partSelector` 从实际图层生成选择器 | 复用皮肤视图与播放状态派生 | ✅ 已收编 |
| 44 | 皮肤 CSS 与布局文件保存 | `host/SkinLibrary.cs` 的 `SaveFile` 检查目录、原文和大小，`skins/catalog.ts` 的 `saveDraft` 和 `createVariant` 通过 `writeDraft` 保存并检查扫描结果 | 1 处写入 | ✅ 已收编 |
| 45 | 复制文本 | `renderer/src/lib/clipboard.ts` 的 `copyText` 处理剪贴板和兼容回退 | 1 处实现 | ✅ 已收编 |
| 46 | 皮肤音乐响应 | `renderer/src/playback/music.ts` 的 `MUSIC_CHANNEL_NAMES` 派生 `MUSIC_CHANNELS` 和绑定来源，`musicSource` 与 `createMeter` 分析信号，`skins/skinCss.ts` 的 `useSkinCss` 按需供给 CSS、可视化与绑定 | 1 处分析 | ✅ 已收编 |
| 47 | 皮肤布局编辑 | `renderer/src/skins/layoutEdit.ts` 的 `dragBox`、`dragCanvas` 计算控件与画布边界，`selectionRoots` 排除已选父层的后代，`placePart` 和 `stretchContainer` 统一单层、多选平移与子树缩放，`editSection` 和 `removeLayers` 按 `readSections` 行号回写属性和删除子树，`layout.ts` 的 `isLayerSection` 区分图层和全局区块，`components/SkinLayoutEditor.vue` 管理选中项、层级筛选（`filterLevel`）与属性修改、保存，`skins/editor/useLayoutCanvas.ts` 管理重叠轮选（`hitStack`）、对齐线（`alignBox`）、画布缩放、拖动、框选和键盘微调，`components/skin-editor/SkinLayerTree.vue` 维护图层列表折叠状态（`collapsedLayers`）和拖放目标（`hit`），`skins/editor/useLayoutDocument.ts` 管理草稿、图片差异和撤销历史，`skins/editor/useNumberDrag.ts` 管理数值横拖，`host/HostApi.cs` 的 `WrapEditorPointer` 只在屏幕外沿换边 | 复用 `LAYOUT_PARTS`、`parseLayout` 和模拟播放 | ✅ 已收编 |
| 48 | 图层换图 | `renderer/src/skins/layoutEdit.ts` 的 `imageSlots` 从 `PART_DEFINITIONS` 和 `buttonKeys` 派生图片用途，`slotAsset` 解析实际素材，`skins/artwork.ts` 的 `readArtwork` 和 `decodeArtwork` 负责单图、批量导入与解码，`host/SkinLibrary.cs` 的 `ReadEdits` 校验图片变更，`host/SkinImage.cs` 统一检查 PNG/GIF 的格式、尺寸和帧数 | 复用扫描名单和布局保存 | ✅ 已收编 |
| 49 | 自由布局按钮点击补偿 | `renderer/src/skins/useLayoutTargets.ts` 的 `BUTTON_TARGET` 和 `fitButtonTargets` 按显示尺寸与相邻控件间距计算，`useLayoutTargets` 管理尺寸和容器裁切观察 | 1 处计算 | ✅ 已收编 |
| 50 | 高清素材检查 | `renderer/src/skins/layoutEdit.ts` 的 `checkArtwork` 复用 `imageSlots`、`SkinView.vue` 的解码尺寸和 `layout.ts` 的 `PROGRESS_THUMB` | 1 处估算 | ✅ 已收编 |
| 51 | 透明热区 | `renderer/src/skins/layout.ts` 的 `canHotspot` 和 `parseLayout` 校验控件，`useLayoutCanvas.ts` 框选并回写原区块，`LayoutLayer.vue` 隐藏视觉层 | 复用原按钮和滑杆 | ✅ 已收编 |
| 52 | 桌面测试临时目录 | `tools/playback-check/DesktopChecks.cs` 的 `Run` 创建和回收本次独立配置 | 1 处管理 | ✅ 已收编 |
| 53 | PNG 异形裁切 | `host/DesktopWindow.cs` 的 `AlphaRuns` 扫描透明度，`host/DesktopWindow.Edge.cs` 的 `PrepareEdge` 按桌面物理尺寸合成二值透明 PNG，`EdgeWindow` 只显示主窗以外的过渡像素 | 共用 `SkinLibrary.FindImage` 快照和桌面坐标 | ✅ 已收编 |
| 54 | 音乐可视化 | `layout.ts` 的 `VISUALIZERS` 登记效果，`MusicVisualizer.vue` 读取 `useSkinCss` 分发的音乐变量 | 1 处实现 | ✅ 已收编 |
| 55 | 图层分组与抽屉 | `layout.ts` 校验 Group、Target 和收起位置，`skins/useLayoutGroups.ts` 管理单个皮肤实例的开合、拖动行程和等待取消，`layout.ts` 的 `FRAME_FIELDS` 供解析和 `SkinFrameEditor.vue` 共用，`groupAnimation.ts` 的 `runGroupAnimation` 管理分层延时和反向播放 | 1 处实现 | ✅ 已收编 |
| 56 | WMP 皮肤导入 | `tools/import-wmp.py` 的 `convert` 按包识别固定映射，`half_life` 从指定 PNG、GIF 和 WAV 生成普通布局与素材，未知包仅提取 BMP。内嵌队列复用 `QueuePanel.vue` 的选曲逻辑 | 1 处实现 | ✅ 已收编 |
| 57 | 自由布局事件绑定 | `skins/interactions.ts` 的 `EVENTS`、`actions`、`actionOptions` 和 `readStep` 定义动作参数、默认值与校验，`components/skin-editor/SkinInteractionEditor.vue` 编排动作、条件和等待，`skins/gestures.ts` 的 `gestureDirective` 处理手势互斥，`skins/useLayoutActions.ts` 连接手势、连续输入、表单和行操作，步长沿用 `playback/levels.ts` | 复用已有播放、分组和效果操作 | ✅ 已收编 |
| 58 | 皮肤内置条件 | `skins/interactions.ts` 的 `CONDITIONS`、`matchesCondition`、`activeBindings` 从 `SkinPlayer` 派生可见性、单层展开和生效手势，`canOpenWhen` 限定适用图层 | 1 处判定 | ✅ 已收编 |
| 59 | 分组动作与动画串联 | `skins/interactions.ts` 的 `groupActions`、`runActions` 和 `WAIT_DRAWER` 定义动作顺序，`skins/useSkinMotion.ts` 的 `useSkinMotion` 按实例和分组管理过渡等待与取消 | 1 处执行 | ✅ 已收编 |
| 60 | 皮肤速查表与播放变量 | `skins/reference.ts` 的 `referenceSections` 汇总现有注册表，`referenceText` 从同一份分类生成 Markdown 和 TXT，`skinCss.ts` 的 `PLAYBACK_VARIABLES` 复用 `BIND_SOURCES` 提供变量说明与取值，`layout.ts` 的 `PART_NAMES` 共用组件名 | 两个编辑器共用 `SkinCheatSheet.vue` | ✅ 已收编 |
| 61 | 设置页和桌面皮肤卡片 | `components/SkinCarousel.vue` 的 `skinCards` 从皮肤目录和临时滑动位置派生，`DesktopBar.vue` 通过 `desktopSlide` 接入桌面横拖，按帧应用最新位移，居中卡片提供临时预览，`lensCards` 按皮肤复用中央、近侧与远侧预览，`mountedCards` 在打开滑杆时分帧预热，横拖时立即跟随 `lensCards` 更新缩略图，`PREVIEW_DWELL_MS` 只控制后方播放器的停留预览，`DesktopBar.vue` 的 `busy` 汇总预览准备、`SkinView.vue` 的 `loadingArtwork` 与第 27 项的窗口布局请求，中央名称沿用同一组卡位和横拖进度，`SkinThumbnail.vue` 测量缩略图实际宽度并使用第 88 项的缓存 | 滚轮和拖动吸附后通过 `selectSkin` 保存落点，不单独保存位置 | ✅ 已收编 |
| 62 | IRIS 实验与试听音频 | `experiments/Iris.vue` 的 `irisForm` 从播放与展开状态派生，`playback/demoTone.ts` 的 `createDemoTone` 生成试听文件 | 复用 `usePlayer` 与 `useProgress`，测试页共用琶音 | ✅ 已收编 |
| 63 | 抽屉拖动与行程 | `skins/useDrawerDrag.ts` 的 `useDrawerDrag` 管理指针与吸附，`skins/layout.ts` 的 `isDrawerHandle` 判定拨片，`LayoutPlayer.vue` 按组提供 `DRAWER_PROGRESS` | IRIS 和外部皮肤共用拖动逻辑 | ✅ 已收编 |
| 64 | 分组伸缩画布 | `skins/layout.ts` 的 `parseLayout` 校验 `SkinLayout.fold`，`skins/layoutGeometry.ts` 的 `partExtent` 计算控件边界，`LayoutPlayer.vue` 的 `canvasSize` 从 `groupProgress` 派生可见尺寸 | 共用分组行程与展开坐标系 | ✅ 已收编 |
| 65 | 皮肤容器与局部坐标 | `skins/layout.ts` 的 `parseLayout` 校验父级和裁切，`skins/layoutGeometry.ts` 的 `groupLayers`、`ancestors`、`subtree` 和 `canvasBox` 供 `LayoutLayer.vue` 递归绘制与编辑器换算，`layoutGeometry.ts` 的 `parentKey`、`parentName` 读写容器和独立表面标识，`layoutEdit.ts` 的 `canReparent` 和 `reparent` 检查并回写父级 | 编辑与播放共用层级和坐标 | ✅ 已收编 |
| 66 | 布局组件模板 | `skins/editor/componentTemplates.ts` 登记 `COMPONENT_TEMPLATES`、本机存档键、模板提取与插入，`captureTemplate` 和 `insertTemplate` 复用第 42 项处理组件样式，`SkinTemplatePicker.vue` 负责选择与组合，第 81 项管理组件资源库。`layoutEdit.ts` 的 `newLayerKey`、`layerPlacement`、`appendSection` 与普通添加共用 | 模板和组件共用 INI、图片重映射与撤销 | ✅ 已收编 |
| 67 | 自由布局文本来源 | `skins/textBindings.ts` 的 `TEXT_SOURCES` 和 `caption` 根据当前播放器与功能上下文读取文本，`features/queueFeatures.ts` 暴露来源歌单名 | 常规图层、Label、编辑器和速查表共用 | ✅ 已收编 |
| 68 | 内嵌歌单和队列行 | `skins/queueRows.ts` 的 `ROW_FIELDS`、`ROW_ACTIONS`、`ROW_COLORS`、`ROW_PRESETS` 和 `readQueueRows` 定义字段取值与配置，`features/QueueRows.vue` 管理当前视图的临时选中 | 编辑器与速查表共用，沿用 `QueuePanel.vue` 的 `onPick` | ✅ 已收编 |
| 69 | 动作参数来源 | `skins/interactions.ts` 的 `actionSources` 复用 `PLAYBACK_VARIABLES` 和当前实例的 `groupProgress`，`useProgress.ts` 的 `pointerPosition` 提供手势坐标，`QueuePanel.vue` 的 `activateRow` 向歌曲行事件传入当前项和选曲操作 | 由动作描述限制单位，编辑器、速查表与运行时共用 | ✅ 已收编 |
| 70 | 播放器生命周期事件 | `playback/types.ts` 定义 `PlaybackPhase` 和 `isPlaybackActive`，`skins/lifecycle.ts` 的 `LIFECYCLE_EVENTS`、`lifecycleChanges`、`lifecycleOptions` 和 `readLifecycle` 统一事件判定和视觉动作范围，`useLayoutLifecycle` 监听当前播放器 | 队列与独立播放共用判定，限时展开由 `useSkinMotion.ts` 按组取消 | ✅ 已收编 |
| 71 | 图层条件属性与优先级 | `skins/states.ts` 的 `STATE_FIELDS`、`readStates`、`resolveState` 复用第 78、79 项定义，逐属性选取条件，`bindings.ts` 的 `poseDetails` 计算角度与不透明度，`usePlayer.ts` 的 `volumeIcon` 提供音量分档 | 正式布局、条件手势和编辑器共用判定，状态图沿用装饰图槽 | ✅ 已收编 |
| 72 | 通用连续输入 | `skins/continuous.ts` 的 `INPUT_MODES`、`INPUT_HITS`、`readContinuous` 和 `dialRatio` 定义输入参数与角度映射，`interactions.ts` 的 `numericOutputs` 从数值动作派生，`ContinuousInput.vue` 处理捕获、键盘和取消，`positionMap.ts` 的 `readPixels` 和 `sampleGray` 共用灰度采样，`hitPath` 与 `alphaPath` 提取彩色热区，`layout.ts` 的 `canHitMap`、`PNG_MAPS` 限定图层和图片类型 | 滑杆和连续输入共用读图，动作沿用 `runActions` | ✅ 已收编 |
| 73 | 集合列表与滚动定位 | `skins/queueRows.ts` 的 `COLLECTIONS`、`ROW_DIRECTIONS`、`readCollection` 和 `playlistRow` 定义数据源、排列与歌单投影，`features/QueuePanel.vue` 解析视图来源，`features/useRowWindow.ts` 按可见范围渲染并按 ID 定位 | 沿用第 68 项的行模板和选曲入口，队列、歌单库仍由原 store 管理 | ✅ 已收编 |
| 74 | 组件局部状态与联动 | `skins/localState.ts` 的 `LOCAL_FIELDS`、`localConfigs`、`createLocalState`、`localVisible` 和 `selectLocalRow` 定义状态、可见性和行选择，`layout.ts` 按父容器确定归属，`skins/useLayoutState.ts` 按实例管理局部状态和所选站点，`stores/settings.ts` 的 `componentPreference` 按皮肤与容器保存勾选项 | 编辑器、列表和速查表共用，播放仍走原入口 | ✅ 已收编 |
| 75 | 皮肤表单和任务反馈 | `skins/forms.ts` 的 `FORM_FIELDS` 和 `readForm` 定义绑定与提交配置，`formDisabled` 统一表单和功能收纳的可用性，`features/tasks.ts` 的 `TASKS`、`TASK_STATES` 和 `taskText` 提供名称与反馈。`stores/search.ts` 派生搜索结果与状态，`stores/playlist.ts` 的 `transfer` 跟踪歌单文件操作，`features/queueFeatures.ts` 汇总下载等任务 | 表单、编辑器、文本绑定和速查表共用 | ✅ 已收编 |
| 76 | 自定义组件封装与实例参数 | `skins/components.ts` 的 `readComponent`、`exposures` 读取元数据，`componentProviders` 与 `providedBy` 从第 18 项派生可选能力和有效声明，`skins/editor/componentParts.ts` 的 `groupSelection`、`properties`、`overrideFields` 组合图层、生成可选属性和回写实例 | 复用第 66 项的存档和插入，`skins/useLayoutSupply.ts` 通过 `features/layout.ts` 的 `supply` 管理占位与释放 | ✅ 已收编 |
| 77 | 子皮肤归属与切换 | `skins/external.ts` 的 `variantKey`、`variantFolder` 和 `variantId` 供扫描和添加共用，`stores/settings.ts` 的 `switchSkin` 只切换当前包的临时形态 | 主皮肤偏好沿用第 17 项，`interactions.ts` 的 `returnsToMain` 识别返回动作，沿用第 19 项菜单去重 | ✅ 已收编 |
| 78 | 皮肤文字样式与本机字体 | `skins/typography.ts` 的 `FONT_FIELDS`、`readTypography` 和 `fontStack` 定义属性、校验与回退，`host/HostApi.cs` 的 `ListFontFamilies` 读取 Windows 字体清单 | 图层和组件共用 `SkinFontPicker.vue`，速查表复用属性定义 | ✅ 已收编 |
| 79 | 图层外观与公共属性输入 | `skins/propertyFields.ts` 的 `BASE_FIELDS`、`MOTION_FIELDS`、`SLIDER_COLORS` 和 `STATE_STYLE_FIELDS` 提供样式字段与数值范围，`skins/layout.ts` 的 `appearanceFields`、`partColorFields` 筛选图层可用项，`components/skin-editor/SkinPropertyInput.vue` 渲染通用输入 | 图层、组件、条件、绑定与速查表复用定义 | ✅ 已收编 |
| 80 | 动态素材目录和图片分配 | `skins/layout.ts` 的 `isAssetPath`、`isDecoration` 校验目录键与旧装饰图，`skins/editor/componentTemplates.ts` 的 `nextDecoration` 和 `reservedImage` 分配独立图片。宿主在 `host/SkinLibrary.cs` 的 `AcceptImage` 和 `ImagePath` 复核文件和目录 | 扫描与写入共用约束，换图和组件插入共用分配 | ✅ 已收编 |
| 81 | 组件资源库与离线分享 | `skins/editor/useComponentLibrary.ts` 管理本机索引、迁移和安装，`skins/editor/componentPackage.ts` 复用第 66、76 项检查布局、图片和能力，`host/ComponentLibrary.cs` 复用第 48 项校验图片并读写归档 | `SkinComponentLibrary.vue` 共用模板插入，库与导出共用包格式 | ✅ 已收编 |
| 82 | Windows 发布与数据路径 | `host/MusicPlayer.Host.csproj` 声明发布名、版本和 Velopack 版本，`tools/make-package.ps1` 打包，`tools/Setup.cs` 选择安装路径，`host/DataLocation.cs` 管理启动器根目录、路径存档与便携数据 | 1 处发布配置和路径解析 | ✅ 已收编 |
| 83 | 设置弹窗移动和尺寸 | `components/useSettingsWindow.ts` 的 `useSettingsWindow` 管理拖动、调整宽高与复位，`SettingsDialog.vue` 提供标题栏与边角 | 第 27 项同步位置，第 28 项固定工作区画布原点 | ✅ 已收编 |
| 84 | 播放器更新 | `host/PlayerUpdates.cs` 负责更新源、下载、校验和重启，`renderer/src/stores/settings.ts` 保存启动检查偏好并供设置页和入口共用状态 | 1 处更新流程 | ✅ 已收编 |
| 85 | 桌面动态透明裁切 | `skins/layout.ts` 的 `canDynamicClip` 限定图层，`skins/artwork.ts` 的 `openGif` 和 `drawStripFrame` 统一解码 GIF 和截取序列帧，`DynamicGif.vue` 和 `GroupAnimation.vue` 发布 GIF 帧号，`host/DesktopWindow.cs` 的 `GifMasks` 按素材快照和帧号缓存原图轮廓 | 复用第 27、53 项的坐标和透明度扫描，宿主不独立计时 | ✅ 已收编 |
| 86 | 播放与音源恢复的请求取消 | `renderer/src/playlist/playlist.ts` 的 `beginPlayback` 和 `playback/streamRecovery.ts` 各自持有操作信号，`renderer/src/bridge/host.ts` 的 `invokeMedia` 统一关联请求，`host/HostApi.cs` 登记和撤销请求 ID | 1 处跨进程取消 | ✅ 已收编 |
| 90 | 列表行拖放 | `renderer/src/components/useListDrag.ts` 管理指针捕获、边缘滚动与取消，移动阈值沿用 `skins/gestures.ts` 的 `DRAG_THRESHOLD` | 歌单与图层树共用 | ✅ 已收编 |
| 87 | B 站分 P 选曲与曲目标识 | `host/Bilibili.cs` 的 `ParseVideo` 按页码选取分 P 信息和音轨，`renderer/src/search/sources.ts` 的 `parts` 和 `remoteTrackId` 处理链接和曲目 ID，`stores/search.ts` 的 `loadParts` 和 `selectPart` 管理结果 | 搜索和链接共用，沿用第 5 项恢复存档 | ✅ 已收编 |
| 88 | 皮肤缩略图缓存与封面更新 | `renderer/src/skins/thumbnail.ts` 的 `useThumbnail` 按皮肤快照、CSS 开关和当前曲目元信息管理缓存及绘制归属，`components/SkinThumbnailView.vue` 复用 `useSkinPreview` 和 `SkinView` 绘制 PNG 或回退，`host/Program.cs` 启用画布能力 | 设置页和桌面轮播共用 | ✅ 已收编 |
| 89 | 皮肤交互音效 | `host/SkinLibrary.cs` 的 `IsCue` 校验短 PCM WAV，`skins/layout.ts` 的 `SOUND_FIELDS` 定义音效槽，`skins/useSkinSounds.ts` 按播放器管理音量和解码缓存 | 沿用第 32 项的素材协议 | ✅ 已收编 |
| 91 | 测试工具依赖复制 | `tools/Directory.Build.props` 的 `CreateHardLinksForCopyLocalIfPossible` 让 MSBuild 优先硬链接同盘依赖 | 只在工具目录配置 | ✅ 已收编 |

三种「⚠️」的区别，处理方式不同：

- **重复待收编**：所有者已存在，但还有别的地方自己实现了一遍。改造那个地方去调用所有者，**不要新建文件**。
- **待抽出**：所有者还不存在（表的「唯一所有者」列写的是计划位置）。这次任务如果用到它，顺手抽出来，然后把这行改成 ✅ 并更新命令。
- **待 codegen**：跨语言边界，人手写必然漂；只能靠生成。

**本表不写「现在有几处」也不写行号** —— 会失效。要现状就跑下面的命令。

### 查重命令

在项目根用 PowerShell 7 运行 [查重脚本](../tools/check-owners.ps1)，例如 `./tools/check-owners.ps1 -Id 8,9`。编号共用的检查只执行一次。人工区分声明和引用，第 13 项应为空。新增概念时同步登记脚本。

### 重构的完成定义

新建「更正确的层」的提交，必须**在同一次提交里**把旧实现改成调用新层，或删掉它。只加不减的重构一律视为未完成。

验收：先看这个实现历史上进过几个提交（多个说明已经重复过），再确认现在只剩一处。

```powershell
git log --format='%h %ad %s' --date=short -S '<旧实现的关键行>' -- <目录>
```
