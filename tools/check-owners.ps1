# PowerShell 7. Show candidate declarations for the requested rows in rules/owners.md.
param([Parameter(Mandatory)][ValidateRange(1,91)][int[]]$Id)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    # 1、2 站点键集合与站点差异
    if ($Id -contains 1 -or $Id -contains 2) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "'bilibili'","'youtube'"
    }
    # 3 搜索模式的站点集合
    if ($Id -contains 3) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "'song'","'link'"
    }
    # 4 播放模式集合与默认值（只匹配声明点和 UI 那张 satisfies 表，排除比较用的字面量）
    if ($Id -contains 4) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'PLAYBACK_MODES','satisfies Record<PlaybackMode'
    }
    # 5 归一化不变量与历史维护
    if ($Id -contains 5) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'history\.at\(-1\)'
    }
    # 6 元信息合并（只匹配「字段赋值里的 ||」，排除显示兜底）
    if ($Id -contains 6) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'title: .*\|\|'
    }
    # 7 顺序是否变化
    if ($Id -contains 7) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'every\(\(item, index\)'
    }
    # 8 播放状态文案（两份文案表都该在 presentation.ts 里）
    if ($Id -contains 8) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'satisfies Record<PlaylistState'
    }
    # 9 时长格式化
    if ($Id -contains 9) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'padStart'
    }
    # 10 搜索每站条数默认值（写死 6 的地方只该有声明这一处）
    if ($Id -contains 10) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'ref\(6\)','DEFAULT_LIMIT = 6','limit = 6','limit: 6'
    }
    # 11 宿主方法名单（对照 bridge/host.ts 的 CefHostApi 接口）
    if ($Id -contains 11) {
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'public .*\('
    }
    # 12 媒体代理选择（读取点只在 ProxyResolver.cs）
    if ($Id -contains 12) {
        Get-ChildItem host/*.cs,tools/*.cs,tools/*/*.cs -File | Select-String -Pattern 'class ProxyResolver','GetEnvironmentVariable\("MUSICPLAYER_PROXY"\)','GetValue\("Proxy(Server|Enable)"\)','SystemProxy\.Detect'
    }
    # 13 C# 站点分发（应为空）
    if ($Id -contains 13) {
        Select-String -Path host/HostApi.cs -Pattern 'IsKnownSource','(Bilibili|Youtube)(Source|Resolver|Search)','(source|SourceKind)\s*(==|is|switch)','"bilibili"','"youtube"'
    }
    # 14、15 皮肤清单和共用界面操作
    if ($Id -contains 14 -or $Id -contains 15) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const PLAYER_SKINS','const DEFAULT_SKIN','function isBuiltinSkinId','function usePlayer\(','function toggleMute\('
    }
    # 16、17 默认值、比例与皮肤存档
    if ($Id -contains 16 -or $Id -contains 17) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function clamp01','DEFAULT_VOLUME =','initialVolume = 0.8','defaultVolume: 0.8','music-player\.skin\.','function selectSkin'
    }
    # 18、19、20 播放功能注册、回退与公共面板
    if ($Id -contains 18 -or $Id -contains 19 -or $Id -contains 20) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function playerFeatures','function useQueueFeatures','type FeatureId =','function createLayout','const MODE_VIEWS','type PanelId =','const PANEL_LABELS =','function openPanel\(','host\.downloadTrack\(','<FeaturePanel','function provideFeatures'
    }
    # 21、22 搜索入口与结果操作
    if ($Id -contains 21 -or $Id -contains 22) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "defineStore\('search'",'storeToRefs\(useSearchStore','trackFromSearch\(item\)','playlist\.playNow\(','playlist\.addTo\(','function addTo\(','function addChecked\(','const playlistOptions =','function chooseTarget\(','<PlaylistTargetMenu'
    }
    # 23、24 队列操作 / 失败处理。直接操作控制器只在独立播放器和队列适配器中出现。
    if ($Id -contains 23 -or $Id -contains 24) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'interface PlayerPlayback','function createQueuePlayback','function isPreparing','function canPausePlayback','function toggle\(','function scheduleAutoRetry','queue\.fail\(','controller\.(play|pause|seek)\('
    }
    # 25、26 紧凑模式和歌单管理
    if ($Id -contains 25 -or $Id -contains 26) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'music-player\.compact\.','function toggleCompact','const canToggleCompact','compact(\.value)? \|\| (settings\.)?desktop','<QueuePlayer','<SettingsDialog','function confirmDelete','function commitRename','function pickMenu','playlist\.importFromFile\('
    }
    # 27、28 桌面模式尺寸、位置与窗口裁切
    if ($Id -contains 27 -or $Id -contains 28) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'desktopWidth:', 'function useDesktopWindow', 'function setDesktop\(', 'host\.setDesktopLayout\(', 'function restoreDesktop\(', 'music-player\.desktop-pin\.'
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'class DesktopWindow','class SkinDragSurface','EditorPointerTarget\(','FormBorderStyle\.None','\.Region = ','\.TopMost = ','void KeepOnTop\(','SetWindowPos\('
    }
    # 29 默认启动页面与路由回退
    if ($Id -contains 29) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "path: '/'",'redirect:', 'HomeView'
    }
    # 30、31 皮肤目录与视图分派。PLAYER_SKINS 仅供 registry、types 和 catalog 使用。
    if ($Id -contains 30 -or $Id -contains 31) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'PLAYER_SKINS','type SkinId =','function isSkinId','const useSkinCatalog','const selectedSkinId','const selectedSkin =','const desktopPreviewId','skin\.kind','<SkinView'
    }
    # 32、33 外部皮肤扫描、图片和配置
    if ($Id -contains 32 -or $Id -contains 33) {
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'class SkinLibrary','class SkinImage','"Skins"','"skin\.ini"','ListSkins\('
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const ASSET_KEYS','function artworkSize\(','function parseSkinFolders','function useArtwork','host\.listSkins\(','image\.decode\('
    }
    # 34 外部皮肤配色
    if ($Id -contains 34) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const COLOR_KEYS','type SkinColors','const skinStyle','OverlayOpacity'
    }
    # 35、36 外部布局、进度与缓冲
    if ($Id -contains 35 -or $Id -contains 36) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function readSections\(','function parseLayout\(','const DECORATIONS =','function useProgress\(','const bufferedSegments =','function seek\(event','<PositionMap','const IMAGE_FIELDS =','\.getImageData\('
    }
    # 37、38 按钮状态和旋转动画
    if ($Id -contains 37 -or $Id -contains 38) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function buttonKeys\(','const BUTTON_ASSETS','art\.pause','art\.volume','mp-art-pressed','@keyframes mp-spin','animation-play-state','const spinRPM'
    }
    # 39 皮肤倍率与拖动
    if ($Id -contains 39) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const SKIN_SCALE =','music-player\.skin-scale\.','function setSkinScale\(','const skinFactor =','function resizeSkin\(','<SkinScale ','function openScale\('
    }
    # 40 制作模式与诊断
    if ($Id -contains 40) {
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'new FileSystemWatcher','SetSkinPreview\('
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'class IniSection','function scheduleScan\(','function togglePreview\('
    }
    # 41 支点、状态过渡和数值绑定
    if ($Id -contains 41) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function motion\(','function pose\(','const EASINGS =','const BIND_SOURCES =','const BIND_TARGETS =','function bindingKeys\(','function resolvePose\(','<SkinBindingEditor','function patchLayer\('
    }
    # 42 外部皮肤 CSS
    if ($Id -contains 42) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function compileSkinCss','function mapCssArt','function useSkinCss','adoptedStyleSheets\.push'
    }
    # 43–45 编辑器、保存和复制文本
    if ($Id -contains 43 -or $Id -contains 44 -or $Id -contains 45) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function useSkinPreview','function partSelector','const externalSkinId =','function copyText','navigator\.clipboard\.writeText','host\.saveSkinCss\('
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'string SaveFile\(','string SaveCss\(','string SaveSkinCss\(','string SaveLayout\(','string SaveSkinLayout\('
    }
    # 46 皮肤音乐响应
    if ($Id -contains 46) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const MUSIC_CHANNEL_NAMES =','const MUSIC_CHANNELS =','function usesMusic\(','const musicFrameKey','function musicSource','function createMeter','\.createAnalyser\(','function musicChannels'
    }
    # 47 布局编辑与保存
    if ($Id -contains 47) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const SLIDER_COLORS', 'const PART_DEFINITIONS', 'const LAYOUT_PARTS','function selectionRoots\(','function placePart\(','function stretchContainer\(','function dragBox\(','function dragCanvas\(','function useNumberDrag\(','function useLayoutCanvas\(','function zoomAt\(','function hitStack\(','function alignBox\(','const collapsedLayers =','function filterLevel\(','const editLayerKeys:','const shownKeys = computed\(','function useLayoutDocument\(','function remember\(before:','function editSection\(','function removeLayers\(','function isLayerSection\(','function saveDraft\(','host\.saveSkinLayout\('
    }
    # 48 图层换图
    if ($Id -contains 48) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function isImageField\(','function slotAsset\(','function chooseImage\(','function decodeArtwork\(','function buttonKeys\('
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'byte\[\]> ReadEdits\(','string SaveSkinLayoutWithImages\('
    }
    # 49 自由布局按钮点击补偿
    if ($Id -contains 49) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const BUTTON_TARGET','function useLayoutTargets\(','function fitButtonTargets'
    }
    # 50 高清素材检查
    if ($Id -contains 50) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function imageSlots','function checkArtwork','const PROGRESS_THUMB'
    }
    # 51 透明热区
    if ($Id -contains 51) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function canHotspot',"flag\('hotspot'",'const hotspotKind'
    }
    # 52 桌面测试临时目录
    if ($Id -contains 52) {
        Get-ChildItem tools/playback-check -File -Filter *.cs | Select-String -Pattern 'MusicPlayerDesktopCheck','profile\.Delete\('
    }
    # 53 PNG 异形裁切
    if ($Id -contains 53) {
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'Rectangle\[\]\? AlphaRuns','byte\[\]\? FindImage','EdgeWindow\? PrepareEdge','class EdgeWindow'
    }
    # 54 音乐可视化
    if ($Id -contains 54) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const VISUALIZERS','<MusicVisualizer','function useSkinCss'
    }
    # 55 图层分组与抽屉
    if ($Id -contains 55) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function isClosed\(item','const expanded = ref\(new Set','function switchArt'
    }
    # 56 WMP 皮肤导入
    if ($Id -contains 56) {
        Get-ChildItem tools -File -Filter *.py | Select-String -Pattern 'def convert\(','def headspace\(','def davinci\(','def half_life\('
    }
    # 57 自由布局事件绑定
    if ($Id -contains 57) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const EVENTS =','const actions = \{','function readStep\(','function parameterHint\(','function actionOptions\(','function readInteractions\(','function saveActions\(','function useLayoutActions\(','function gestureDirective\(','const VOLUME_STEP =','const SEEK_SECONDS ='
    }
    # 58 皮肤内置条件
    if ($Id -contains 58) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const CONDITIONS =','function matchesCondition\(','function activeBindings\(','function canOpenWhen\('
    }
    # 59 分组动作与动画串联
    if ($Id -contains 59) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const groupActions =','function runActions\(','const WAIT_DRAWER =','function useSkinMotion\(','function waitDrawer\(','drawerRevision'
    }
    # 60 皮肤速查表与播放变量
    if ($Id -contains 60) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function referenceSections\(','function referenceText\(','const REFERENCE_FORMATS =','const PLAYBACK_VARIABLES =','const PART_NAMES =','function skinParts\(','const CSS_STATES =','const CSS_PROPERTIES:','const CSS_FUNCTIONS:','const COLOR_VARIABLES ='
    }
    # 61 设置页皮肤卡片
    if ($Id -contains 61) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern '<SkinCarousel','<SkinThumbnail','const skinCards =','const lensCards =','const mountedCards =','const PREVIEW_DWELL_MS','const loadingArtwork =','class="skin-loading"','function desktopSlide\(','function turnByWheel\('
    }
    # 62 IRIS 实验与试听音频
    if ($Id -contains 62) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const irisForm =','function createDemoTone\('
    }
    # 63 抽屉拖动与行程
    if ($Id -contains 63) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function useLayoutGroups\(','function useDrawerDrag\(','function isDrawerHandle\(','const DRAWER_PROGRESS ='
    }
    # 64 分组伸缩画布
    if ($Id -contains 64) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function partExtent\(','function groupProgress\(','const canvasSize =','fold\?: \{ group:'
    }
    # 65 皮肤容器与局部坐标
    if ($Id -contains 65) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function groupLayers<','function subtree\(','function ancestors\(','function canvasBox\(','function reparent\(','const MAX_CONTAINERS =','class="piece"'
    }
    # 66 布局组件模板及普通添加
    if ($Id -contains 66) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const COMPONENT_TEMPLATES =','music-player\.component-templates','function parseTemplate\(','function captureTemplate\(','function insertTemplate\(','function newLayerKey\(','function layerPlacement\(','function appendSection\(','function parentName\(','<SkinTemplatePicker'
    }
    # 81 组件资源库与离线分享
    if ($Id -contains 81) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function useComponentLibrary','function inspectPackage','function makePackage','<SkinComponentLibrary'
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'class ComponentLibrary','public string (ListComponents|ImportComponent|ExportComponent|SaveComponent|ReadComponent|DeleteComponent)'
    }
    # 67 文本来源和队列数据
    if ($Id -contains 67) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const TEXT_SOURCES =','function caption\(','get sourcePlaylist\(','const queueSource ='
    }
    # 68 内嵌歌单和队列行
    if ($Id -contains 68) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const ROW_FIELDS =','const ROW_ACTIONS =','const ROW_COLORS =','const ROW_PRESETS =','function readQueueRows\(','function onPick\(','<QueueRows '
    }
    # 69 动作参数来源
    if ($Id -contains 69) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function actionSources\(','function validAmount\(','function canBindEvent\(','function activateRow\(','function pointerPosition\(','function groupProgress\(','const PLAYBACK_VARIABLES ='
    }
    # 70 播放器生命周期事件
    if ($Id -contains 70) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'interface PlaybackPhase','type PlaybackStatus =','function isPlaybackActive\(','function groupOptions\(','const LIFECYCLE_EVENTS =','function useLayoutLifecycle\(','function lifecycleChanges\(','function lifecycleOptions\(','function readLifecycle\(','function scheduleClose\('
    }
    # 71 图层条件属性与优先级
    if ($Id -contains 71) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const STATE_FIELDS =','const STATE_SLOTS =','function readStates\(','function resolveState\(','function poseDetails\(','function stateChanges\(','function statePosition\(','function canUseStates\(','const volumeIcon =','function conditionNamed\(','function layerImage\('
    }
    # 72 连续输入与灰度像素
    if ($Id -contains 72) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const INPUT_MODES =','const INPUT_HITS =','const numericOutputs =','function canInput\(','function readContinuous\(','function dialRatio\(','function readPixels\(','function sampleGray\(','function canHitMap\(','const PNG_MAPS =','function hitPath\(','function alphaPath\(','const DRAG_THRESHOLD ='
    }
    # 73 集合、列表项与可见范围
    if ($Id -contains 73) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const COLLECTIONS =','const ROW_DIRECTIONS =','function supportsRows\(','function readCollection\(','function playlistRow\(','function useRowWindow\(','function rowRange\(','function anchoredOffset\('
    }
    # 74 组件局部状态与联动
    if ($Id -contains 74) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const LOCAL_FIELDS =','const DETAIL_WHEN =','function readLocalConfig\(','function useLayoutState\(','function localConfigs\(','function pagesFor\(','function createLocalState\(','function localVisible\(','function selectLocalRow\(','function componentPreference\(','music-player\.component\.v1','const directoryScope =','const playlistScope =','const queueScope ='
    }
    # 75 表单和任务反馈
    if ($Id -contains 75) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const FORM_FIELDS =','function readForm\(','function formDisabled\(','const TASKS =','const TASK_STATES =','function taskText\(','function transfer\(','function useSearchActions\(','function onPlay\(item: MediaSearchItem','function onAdd\(item: MediaSearchItem'
    }
    # 76 自定义组件封装及参数
    if ($Id -contains 76) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function readComponent\(','function exposures\(','function componentProviders\(','function providedBy\(','componentProvider:','function groupSelection\(','function properties\(','function overrideFields\(','function packageImages\(','function useLayoutSupply\(','function supply\('
    }
    # 77 子皮肤归属与切换
    if ($Id -contains 77) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'interface SkinFamily','const MAIN_SKIN =','const variantId =','function variantKey\(','const variantFolder =','function createVariant\(','function writeDraft\(','function switchSkin\(','SwitchSkin: \{','function returnsToMain\('
    }
    # 78 文字样式和系统字体
    if ($Id -contains 78) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const FONT_FIELDS','function readTypography\(','function fontStack\(','function hasTypography\(','function validFont\('
        Get-ChildItem host -File -Filter *.cs | Select-String -Pattern 'InstalledFontCollection','string ListFontFamilies\('
    }
    # 79 图层外观与公共属性输入
    if ($Id -contains 79) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const BASE_FIELDS','const MOTION_FIELDS','const STATE_STYLE_FIELDS','function appearanceFields\(','function partColorFields\(','<SkinPropertyInput'
    }
    # 83 设置弹窗移动和尺寸
    if ($Id -contains 83) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function useSettingsWindow\(','<SettingsDialog',':data-resize="edge"'
    }
    # 89 皮肤交互音效
    if ($Id -contains 89) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'function useSkinSounds|const SOUND_FIELDS|bool IsCue'
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'function useSkinSounds|const SOUND_FIELDS|bool IsCue'
    }
    # 88 皮肤缩略图缓存与封面更新
    if ($Id -contains 88) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'function useThumbnail\(|const maxThumbnails =|ctx\.drawElementImage\(|CanvasDrawElement"|function useSkinPreview\('
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'function useThumbnail\(|const maxThumbnails =|ctx\.drawElementImage\(|CanvasDrawElement"|function useSkinPreview\('
    }
    # 87 B 站分 P 选曲与曲目标识
    if ($Id -contains 87) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'int RequestedPage\(|record VideoPart\(|function remoteTrackId\(|function loadParts\(|function selectPart\('
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'int RequestedPage\(|record VideoPart\(|function remoteTrackId\(|function loadParts\(|function selectPart\('
    }
    # 86 播放与音源恢复的请求取消
    if ($Id -contains 86) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'function beginPlayback\(|function invokeMedia\(|string BeginMediaRequest\(|Task CancelMediaRequest\(|class MediaSourceRegistry'
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'function beginPlayback\(|function invokeMedia\(|string BeginMediaRequest\(|Task CancelMediaRequest\(|class MediaSourceRegistry'
    }
    # 85 桌面动态透明裁切
    if ($Id -contains 85) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'function canDynamicClip\(|new ImageDecoder\(|function drawStripFrame|function runGroupAnimation|const FRAME_FIELDS|class GifMasks\b'
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'function canDynamicClip\(|new ImageDecoder\(|function drawStripFrame|function runGroupAnimation|const FRAME_FIELDS|class GifMasks\b'
    }
    # 84 播放器更新
    if ($Id -contains 84) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -CaseSensitive -Pattern 'class PlayerUpdates|const string Feed =|function initUpdates\(|function toggleAutoCheck\(|string PlayerUpdate\('
        Select-String -Path host/*.cs -CaseSensitive -Pattern 'class PlayerUpdates|const string Feed =|function initUpdates\(|function toggleAutoCheck\(|string PlayerUpdate\('
    }
    # 82 发布入口与数据路径
    if ($Id -contains 82) {
        Select-String -Path host/*.cs,host/*.csproj,tools/make-package.ps1,tools/Setup.cs -CaseSensitive -Pattern 'class Setup : Form|ReleaseName>|VelopackApp.Build|static string (ConfigPath|LaunchRoot|PortableDataPath)|--packId'
    }
    # 80 动态素材和目录
    if ($Id -contains 80) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function isAssetPath\(','function isDecoration\(','function assetKeys\(','function nextDecoration\(','function reservedImage\(','function readArtwork\(','const DECORATIONS ='
        Select-String -Path host/SkinLibrary.cs -Pattern 'bool AcceptImage\(','string ImagePath\(','bool SafeStem\(','const int IniLimit'
    }
    # 90 列表行拖放
    if ($Id -contains 90) {
        Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function useListDrag','const DRAG_THRESHOLD ='
    }
    # 91 测试工具依赖复制
    if ($Id -contains 91) {
        Select-String -Path tools/*.props,tools/*/*.csproj,host/*.csproj -Pattern '<CreateHardLinksForCopyLocalIfPossible>'
    }
} finally {
    Pop-Location
}
