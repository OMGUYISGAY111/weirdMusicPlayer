# 播放列表（多列表）

分三层，各自不依赖对方的实现：

| 文件 | 职责 |
| --- | --- |
| `playlist.ts` | 无框架的**播放核心**：一个队列的播放、切歌、自动重试、播放模式。通过 `createPlaylist(resolveTrack)` 注入音频解析函数，`connect({ load, play, pause })` 接入播放器，`snapshot/subscribe` 对外提供状态 |
| `library.ts` | 多播放列表的**数据层**（纯函数）：列表记录、列表库、存档/导入导出格式、条目校验、同名处理、合并导入、`appendItems` / `insertAfterCurrent` |
| `persistence.ts` | 两份 localStorage 适配器：歌单库（含 v1 单列表存档升级）+ **独立的播放队列**（`music-player.queue.v1`） |
| `hostAdapter.ts` | 搜索结果 → 统一曲目；按站点注册表解析视频音频 |
| `playbackAdapter.ts` | `createQueuePlayback` 提供操作和响应式队列状态，`connectPlaylistPlayback` 转发媒体命令与事件 |

`stores/playlist.ts` 是唯一把三者拼起来的仓库：**一个播放核心 + 一份歌单库 + 一份队列存档**，三份状态分别保存：

- 选中歌单（`activeId`）：界面上正在浏览 / 编辑的那份，切换它只改选中项，**不碰播放器**；
- 播放队列（核心 + `music-player.queue.v1`）：播放器自己的一份歌曲列表，**独立于所有歌单**。「下一首播放」「立即播放」「追加到播放队列」只改它；
- 来源标记（`playerListId`）：队列是从哪份歌单载入的，用于侧边栏 `♪`、来源提示和手动排序。歌单内容永远不被播放操作改写；删掉来源歌单只是摘掉标记，播放不中断。

`playFrom(listId, trackId?)` 把某份歌单的歌**复制**进队列再播（歌单本身不变）；队列已经来自这份歌单时只切到（必要时先补进）那一首。`replaceQueueAndPlay(id)` 直接用这份歌单的副本重置队列并开播。播放端始终只连接一个核心，不会重连、也不会留下后台播放或幽灵重试定时器。

老版本升级：没有队列存档时，按「当前选中的歌单」复制一份当队列，所以升级后看起来和原来一样。

## 列表管理

搜索页和歌单详情页左侧是**侧边栏**（`components/PlaylistSidebar.vue`）：竖排显示所有歌单，点一项进 `/playlist/:id` 的**详情页**（`views/PlaylistView.vue`）看这份歌单的歌曲；`♪` 表示**队列是从这份歌单载入的**，当前打开的那份是另一种高亮。侧边栏底部是 `＋ 新建列表`（新建后如果正在看歌单就直接进新歌单，在搜索页则留在原地）和「导入 / 导出」。页面和播放器浮层共用 [PlaylistDetail.vue](../components/PlaylistDetail.vue) 处理重命名、清空、删除和歌曲操作。删除需要两步确认，最后一份歌单不能删除。

侧栏、导出对话框和[皮肤提交按钮](../../../docs/skin-layout.md#输入与异步任务)共用歌单文件操作。一次只打开一个导入或导出任务，取消选择会恢复空闲。

播放器的「更多 → 歌单管理」由 [LibraryPanel.vue](../features/LibraryPanel.vue) 组合侧栏和详情。浮层选中歌单只更新仓库的 `activeId`。页面按路由中的歌单 ID 显示内容，两处都按各自正在查看的歌单判断队列来源。删除后台详情页正在显示的歌单时，路由才会跟随切换。

在歌单页或管理浮层拖动歌曲时，`moveTrack` 按歌单 ID 和歌曲 ID 排序。`moveTrackBefore` 以目标位置之后的歌曲 ID 为锚点，末尾用 `null`。若拖动的是来源歌单中已在队列里的歌，`orderQueueByList` 按新歌单顺序排列共有歌曲，保留队列独有歌曲的位置和已有元信息，再用 `setItems` 更新队列，保留播放进度。

歌单的添加、移除和清空只写歌单库：`addTo`、`removeTrack(trackId, listId?)`、`clearActive(listId?)` 都能显式带歌单 id（详情页传地址栏里的那份，不依赖 `activeId`），它们**不会**动正在播的队列。

侧边栏每一项的 `⋯` 是两个**只影响播放队列**的操作：

- **覆盖播放队列** → `replaceQueueAndPlay(id)`：用这份歌单的副本重置队列，再按歌单记住的当前曲目开播，选中歌单跟着切过去；
- **追加到播放队列** → `appendToQueue(id)`：`appendItems()` 算出新顺序，再用核心的 `setItems()` **只换队列条目顺序** —— 不动当前曲目、播放状态、解析进度和播放端，所以正在播的歌不会中断。重复 id 不会重复插入，而是被移到新加的位置。

`setItems(items)` 是核心的最小接口：调用方保证当前曲目仍在 items 里（它不负责删歌 / 清空，那些走 `remove` / `clear`）。

详情页的歌曲行还有「下一首播放」→ `insertNext(track)`：`insertAfterCurrent()` 把这首歌插到**播放队列当前曲目**的下一个位置（队列里已有的移过去、不重复，当前曲目自己不动；没有当前曲目时放最前面），再走同一个 `setItems()` —— 同样不打断播放、也不改任何歌单。

搜索页和播放条的搜索面板共用 `components/SearchResults.vue`。它与皮肤内的搜索结果列表通过 [useSearchActions](../search/useSearchActions.ts) 处理播放和入单。皮肤列表的加号与搜索页共用[目标歌单菜单](../components/PlaylistTargetMenu.vue)，选择已有歌单或新建后才写入。分 P 多选沿用同一菜单。`playlist.addTo` 接受一首歌或一批曲目，保留已有曲目的位置，按传入顺序追加新曲目，返回 `added` 新增数，整批只保存一次。播放条在空队列时也提供搜索入口，搜索不会切换当前页面。

「加入列表」会弹出目标歌单菜单（搜索页挂到 body，公共搜索面板保留在面板内，皮肤搜索列表挂到播放条以避开列表裁切）：选任意歌单加入，或「＋ 新建列表并加入」（新歌单不会抢走当前播放）。同一首再次加入只补全标题/作者/封面，不会重复。`立即播放`（`playNow`）只进播放队列：没有就插到正在播放的下一首再立刻播，已有就跳过去播，不往任何歌单里加歌、也不切队列来源。

底部播放条的队列按钮（`features/queueFeatures.ts` 注册的 `queue`，由 `features/QueuePanel.vue` 展示，未分配位置时自动进入「更多」）：展开的是**独立队列**，面板上写着「播放队列」+ 来源歌单，当前曲目高亮并带状态标签；点别的歌走 `play(id)`（队列顺序不变），点当前曲目是暂停 / 继续。

## 存档与导入导出

- 歌单库 localStorage key：`music-player.playlists.v2`，格式 `{ version: 2, activeId, playlists: [...] }`。旧版单列表存档 `music-player.playlist.v1` 在首次启动时升级成「我的音乐」列表，旧键保留不销毁。
- 播放队列 localStorage key：`music-player.queue.v1`，格式 `{ version: 1, sourceListId, items, currentId, mode, history }`。`sourceListId` 只是「从哪份歌单载入」的来源标记，歌单被删了也不影响队列。
- 导出：整库写成 JSON 文件（`HostApi.ExportPlaylists` 弹系统保存框，UTF-8 无 BOM，文件名带时间戳）。**队列不参与导出**（它是播放器的工作副本）。
- 导入：`HostApi.ImportPlaylists` 读回文件文本，前端解析校验后**合并**进当前库（保留原列表）；新列表重新生成 id，同名自动追加「 2」。
- 兼容三种导入来源：本程序导出的整库、旧版单列表存档、只有 `items` 的裸列表对象；坏 JSON、空列表、未知格式明确报错，不影响当前列表。
- 校验规则与自动存档一致：坏条目、重复 id、运行期地址（`File` / `blob:` / `stream:`）会被丢弃；`currentId` 必须存在于条目列表，历史末尾必须对应当前项——歌单库和队列两份存档各校验一遍。

## 播放模式

底部「播放模式」可切换，也可调用 `playlist.setMode(mode)`：

| mode | 模式 | 自然播放结束 |
| --- | --- | --- |
| `sequential` | 顺序播放（默认） | 下一首，队尾停止 |
| `repeat-all` | 列表循环 | 下一首，队尾回到第一首 |
| `repeat-one` | 单曲循环 | 重播当前歌曲 |
| `shuffle` | 随机播放 | 随机选择另一首，仅一首时重播 |

模式**跟着队列走**（存在 `music-player.queue.v1`），从某份歌单载入时会采用那份歌单记住的模式。模式变更从下一次操作生效，不打断当前播放。单曲循环时手动上一首/下一首仍可切歌；随机模式的上一首返回最近播放记录（最多 100 条）。

## 播放条和队列操作

播放条、队列当前行和组件公开方法共用 `playlist.playback`。`toggle()` 在解析、加载、缓冲或播放中执行暂停，其余状态调用 `resume()`。`resume()` 会复用暂停的有效音源，缺少音源、出错或播完时重新解析。点另一首仍使用 `play(id)`。

队列的 `pause()` 会撤销播放意图并保存当前位置。暂停期间收到媒体错误只标记音源失效，不启动重试倒计时。用户点击继续时，队列重新解析失效的音源，回到暂停位置或暂停期间最后拖到的位置。单独的媒体 `pause` 事件只同步播放状态，因为播放端处理故障时也可能先暂停。

切歌时先通过 `load({})` 卸载旧媒体，再等待新音源。重试位置由队列保存，独立于控制器进度。每次播放请求有独立的 `AbortSignal`。切歌、暂停、移除当前项、清空、替换队列、卸载或首次媒体失败都会撤销该请求。旧解析结果不能加载音源或安排重试。只有定时器发起的尝试会沿用退避次数。集成测试见 [queuePlayback.test.mjs](../../tests/queuePlayback.test.mjs)。

## 在别的页面加入歌曲

```ts
const playlist = usePlaylistStore()
const track = {
  id: 'my-library:123',
  title: '歌曲名',
  artist: '作者',
  source: { kind: 'audio', url: 'https://example.com/song.mp3' },
}
// 加进当前选中的歌单
const added = playlist.addTo(playlist.activeId, track)
// 或加进指定歌单 / 新建歌单（第二个参数传 null）
playlist.addTo('某个歌单 id', track)
// 只加进播放队列（不动任何歌单）
await playlist.playNow(track)
```

B 站的站内视频 ID 仍为 BV 号。`search/sources.ts` 的 `remoteTrackId` 让默认分 P 和 P1 共用 `bilibili:BV号`，P2 起使用 `bilibili:BV号:p2` 等独立曲目 ID。播放、下载和音源恢复使用保存了分 P 的原链接。读取旧存档或导入时，`library.ts` 根据链接更新旧版自动生成的 ID，同步修正当前曲目和历史记录，保留自定义 ID。

ID 在歌单内唯一，重复添加返回原 ID 并补全元信息。解析或播放失败时保留当前项，支持重试或手动切歌；移除队列里的曲目会播放相邻曲目，暂停或切歌时，桥接层按请求 ID 通知宿主中止站点解析。独立的搜索和下载继续执行。

## 存储行为

应用使用当前站点的 localStorage，CEF 已配置磁盘缓存目录，数据随所选用户数据目录保留。开发服务器和正式版 origin 不同，分别保存；清除站点数据或更换用户数据目录会影响恢复。歌单库和队列各自写盘：序列化文本没变就跳过，所以暂停、缓冲这类状态变化不会反复写。存储被禁用、空间不足或存档损坏时不影响当前播放，搜索页和播放条搜索面板都会显示存储错误。

视频保存原始页面链接，恢复后播放时重新解析。不保存播放器临时解析地址、错误、播放进度或自动播放状态。文件选择器得到的 `File` 以及 `blob:`、`stream:` 临时条目仍可在本次会话播放，但不会持久化；需要再次选择文件。直接音频来源支持持久化有效的 http(s)、app 和 file URL（地址指向的资源仍需存在）。

运行 `pnpm --filter renderer test` 验证核心、数据层、存档与异步切换行为，`pnpm build:web` 验证类型及构建。
