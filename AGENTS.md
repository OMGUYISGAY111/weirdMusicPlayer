## Conventions

- **开始任何新增功能 / 组件 / store / 播放逻辑 / 宿主能力的编码任务，或做重构分层之前，先加载 `pre-implementation-inventory` skill 并按其产出盘点表**（全仓盘点已有的共享词汇 → 判定唯一真源 / 派生 / 重复 → 再实现）。目标不是「不要写重复」，是让重复活不过一个提交。
- 代码修改后同步对应的 README。
- **修 bug 的提交必须在 [`rules/pitfalls.md`](rules/pitfalls.md) 追加一条踩坑记录**，四段缺一不可：现象（看到什么）/ 根因（机制上为什么会这样）/ 解法（现在怎么做的，指到文件）/ 教训（下次该先怀疑什么）。功能提交、重构提交不强制。
- 已修复的坑不删除，编号只增不减 —— 它的价值是防复发，不是待办。同一个坑复发时在原条目下补一行，不新开条目。
- 坑的「现象 / 根因 / 解法」以 `rules/pitfalls.md` 为准；README 和 `docs/` 只写设计理由，不重复排查过程。

## 单一所有者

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
| 12 | 代理来源（显式 → 环境变量 → WinINET） | `host/ProxyResolver.cs` | 1 处实现 | ⚠️ 待抽出 |
| 13 | C# 站点分发 | `host` 侧站点注册表（`IMediaSource`） | 0 处内联分派 | ⚠️ 待抽出 |
| 14 | 内置皮肤清单、默认皮肤及键校验 | `renderer/src/skins/registry.ts` → `PLAYER_SKINS` + `DEFAULT_SKIN` + `isSkinId` | 1 处声明 | ✅ 已收编 |
| 15 | 播放器界面的状态订阅与公共操作 | `renderer/src/skins/usePlayer.ts` → `usePlayer` + `SkinPlayer` | 1 处实现 | ✅ 已收编 |
| 16 | 默认音量、进度与音量的比例限制 | `renderer/src/playback/levels.ts` → `DEFAULT_VOLUME` + `clamp01` | 1 处实现 | ✅ 已收编 |
| 17 | 当前皮肤选择与本机存档 | `renderer/src/stores/settings.ts` → `skin` + `selectSkin` | 1 处实现 | ✅ 已收编 |
| 18 | 通用和队列播放功能及键类型 | `renderer/src/features/registry.ts` → `playerFeatures` + `FeatureId`，队列专属项由 `features/queueFeatures.ts` 的 `useQueueFeatures` 注入 | 每项 1 处注册 | ✅ 已收编 |
| 19 | 播放器功能占位、去重与更多入口 | `renderer/src/features/layout.ts` → `createLayout` | 1 处实现 | ✅ 已收编 |
| 20 | 播放器公共面板开关与焦点 | `renderer/src/features/context.ts` 管理状态，`components/FeaturePanel.vue` 处理外部点击与 Esc | 每播放器 1 处 | ✅ 已收编 |

三种「⚠️」的区别，处理方式不同：

- **重复待收编**：所有者已存在，但还有别的地方自己实现了一遍。改造那个地方去调用所有者，**不要新建文件**。
- **待抽出**：所有者还不存在（表的「唯一所有者」列写的是计划位置）。这次任务如果用到它，顺手抽出来，然后把这行改成 ✅ 并更新命令。
- **待 codegen**：跨语言边界，人手写必然漂；只能靠生成。

**本表不写「现在有几处」也不写行号** —— 会失效。要现状就跑下面的命令。

### 查重命令

在项目根执行。判据：输出里**声明 / 实现点**应只剩一处（引用不算，需人工分辨）；第 13 行应为空。编号对应上表。

```powershell
# 1、2 站点键集合与站点差异
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "'bilibili'","'youtube'"
# 3 搜索模式的站点集合
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern "'song'","'link'"
# 4 播放模式集合与默认值（只匹配声明点和 UI 那张 satisfies 表，排除比较用的字面量）
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'PLAYBACK_MODES','satisfies Record<PlaybackMode'
# 5 归一化不变量与历史维护
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'history\.at\(-1\)'
# 6 元信息合并（只匹配「字段赋值里的 ||」，排除显示兜底）
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'title: .*\|\|'
# 7 顺序是否变化
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'every\(\(item, index\)'
# 8 播放状态文案（两份文案表都该在 presentation.ts 里）
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'satisfies Record<PlaylistState'
# 9 时长格式化
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'padStart'
# 10 搜索每站条数默认值（写死 6 的地方只该有声明这一处）
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'ref\(6\)','DEFAULT_LIMIT = 6'
# 11 宿主方法名单（对照 bridge/host.ts 的 CefHostApi 接口）
Get-ChildItem host -Recurse -File -Include *.cs | Select-String -Pattern 'public .*\('
# 12 代理来源
Get-ChildItem host -Recurse -File -Include *.cs | Select-String -Pattern 'Options\.Proxy'
# 13 C# 站点分发（应为空）
Get-ChildItem host -Recurse -File -Include *.cs | Select-String -Pattern 'source == "bilibili"'
# 14、15 皮肤清单和共用界面操作
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'const PLAYER_SKINS','const DEFAULT_SKIN','function isSkinId','function usePlayer\(','function toggleMute\('
# 16、17 默认值、比例与皮肤存档
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function clamp01','DEFAULT_VOLUME =','initialVolume = 0.8','defaultVolume: 0.8','music-player\.skin\.','function selectSkin'
# 18、19、20 播放功能注册、回退与公共面板
Get-ChildItem renderer/src -Recurse -File -Include *.ts,*.vue | Select-String -Pattern 'function playerFeatures','function useQueueFeatures','type FeatureId =','function createLayout','const MODE_VIEWS','host\.downloadTrack\(','<FeaturePanel','function provideFeatures'
```

### 重构的完成定义

新建「更正确的层」的提交，必须**在同一次提交里**把旧实现改成调用新层，或删掉它。只加不减的重构一律视为未完成。

验收：先看这个实现历史上进过几个提交（多个说明已经重复过），再确认现在只剩一处。

```powershell
git log --format='%h %ad %s' --date=short -S '<旧实现的关键行>' -- <目录>
```
