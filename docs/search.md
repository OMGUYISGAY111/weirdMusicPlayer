# 搜索

> 返回 [项目 README](../README.md)

## 按歌曲信息搜索视频

启动 `pnpm dev` 或构建后 `pnpm start`，根路由 `/` 会直接进入搜索页（`/#/search`）。在歌单详情页可点击侧栏的「搜索音乐」返回。**搜索栏在应用外壳里**（侧边栏上方那一行，歌单详情页也有），歌曲名必填，作者和专辑可选；两个平台各自显示结果，默认各 6 条，支持打开、复制视频链接。搜索只获取视频信息，点击「立即播放」会把它插到播放队列里正在播放的下一首并开始解析、在线接收音频（**不往任何歌单里加东西**），点击「加入列表」会让你选择加到哪个歌单（也可以现场新建一个）。

**选择 B 站分 P**。在关键词或链接搜索结果中点「选分 P」，每行都能直接「立即播放」「加入列表」或「打开」，关键词结果还可逐行复制链接。点标题只选中这一段。操作后列表保持展开，可以连续加入多段，点「收起分 P」才折叠。收起后卡片下方的按钮操作当前选中的分 P。同一视频的不同分 P 可以分别加入歌单。搜索时只读取站点提供的分 P 数量，首次展开才加载详情，同一条结果再次展开会复用详情。若站点没有提供数量，展开后才能确认是否只有一段。

**批量加入歌单**。展开分 P 后，勾选各行左侧的复选框，或点「全选」选中当前视频的所有分 P（包括滚动区域外的分 P）。点「批量加入列表」，选择已有歌单或新建一份。已有曲目保持原位置，新增曲目按视频顺序追加。操作完成后保留展开状态和勾选，方便加入另一份歌单。点「取消全选」可清空勾选。勾选不切换当前分 P，也不改动播放队列。

粘贴带 `?p=2` 的 B 站视频链接会直接选中 P2，未指定时默认 P1。切换分 P 会保留链接中的其他参数。分 P 无效或不存在时会显示错误，避免误播第一段。

**从播放条搜索**。在搜索页或歌单详情页点击放大镜，输入歌名后按 Enter，可展开箭头补充歌手和专辑。点击小圆点切换到链接模式，粘贴 B 站或 YouTube 视频链接。结果中的「立即播放」和「加入列表」都在原地完成。点击外部、关闭按钮或按 Esc 收起面板，模式卡片和歌单菜单会优先处理 Esc。搜索面板不会挤动页面，窄窗口下结果按单列排列。

[搜索面板](../renderer/src/features/SearchPanel.vue) 和搜索页复用 [SearchBar](../renderer/src/components/SearchBar.vue) 与 [SearchResults](../renderer/src/components/SearchResults.vue)。输入、模式、请求和结果保存在 [搜索 store](../renderer/src/stores/search.ts) 中，关闭面板后再打开仍能接着看。两套内置皮肤都有直接入口，未放置 `search` 的皮肤可从「更多」进入。

[自由布局的搜索组件](skin-layout.md#输入与异步任务)也可以直接提交。选择站点只限制本次请求，面板显示本次查询的站点。下次从顶部或公共面板搜索时，恢复该模式的完整站点集合。结果列表沿用 [useSearchActions](../renderer/src/search/useSearchActions.ts) 播放和加入歌单。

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
- YouTube 通过 [yt-dlp](https://github.com/yt-dlp/yt-dlp#usage-and-options) 的 `ytsearchN:` 与 `--flat-playlist` 获取结果，需要安装 yt-dlp；搜索无需 ffmpeg 或 YouTube API Key。搜索、视频信息和音轨解析共用 [ProxyResolver](../host/ProxyResolver.cs) 选择代理。
- `pnpm dev:web` 只有浏览器页面，没有 C# 宿主，不能直接获取两站结果，会显示搜索页入口。

### 搜索模式圆点与焦点处理

点击搜索框后，点击当前模式的红点可展开模式菜单；点击旁边的小灰点可直接切换模式。收起只发生在「点到搜索面板之外」：第一次只收卡片/红点，第二次连搜索栏一起收；Esc 只关卡片。

`SearchBar.vue` 的失焦处理先用 `FocusEvent.relatedTarget` 判断焦点是否仍在搜索区内。目标为空时，用可取消的 `setTimeout(..., 0)` 等焦点转移完成后再检查 `document.activeElement`，并在重新获焦和卸载时清理定时器。不能在 `focusout` 中用 `queueMicrotask` 立即据 `activeElement` 收起：原生鼠标点击可能在新按钮获焦前执行微任务，此时焦点暂落 `body`，按钮会在 `click` 前被隐藏，表现为红点点不动。

另外两条和它配套的规矩：

- **切模式后要把焦点交回输入框**：`v-if="mode === 'song'"` 会重建输入框，旧输入框连同焦点一起销毁；焦点掉到 `body` 会走上面那条收起分支。`onModeClick` 里切完 `nextTick(() => mainInput.value?.focus())`。
- **圆点那一行按「面板内部」处理**：`.mode-button` 只有 28×44px，行内其余位置和下面的说明行（`.mode-caption`）都是空白。`MODE_ROW` 把这一行整行划进搜索面板：点在行内空白不会收起（也不会走到「点空白收起」），只有点到面板外面才收。这一行不可聚焦，点上去会让输入框失焦，所以 pointerdown 里记一笔 `blankInsideModeRow`，让随后的 `focusout` 跳过收起。

手动回归：输入框 → 红点打开菜单 → 选择链接模式 → 切回歌曲模式；小灰点直接切换；展开歌手/专辑；Tab 在内部移动与离开搜索区；Esc 关闭菜单；点外部第一次只关卡片、第二次收起；点圆点行空白保持展开。点击内部控件时，搜索栏应保持展开。自动化版本见[开发与验证](development.md#搜索与界面)里的 `tools/ui-check/searchBar.mjs`。

### UI 诊断模式（`--debug-ui` / `Ctrl+Shift+D`）

「只有别人的机器上才出问题」的交互 bug（焦点、时序、点不中）最省事的排查方式：让那人开一次诊断，点几下，把日志发回来。

| 开法 | 场景 |
| --- | --- |
| 宿主启动参数 `--debug-ui` | 现场最稳：桌面快捷方式后面加一个参数，或 `MusicPlayer.Host.exe --debug-ui` |
| `Ctrl+Shift+D` | 运行时开关，右下角出现「诊断中 · 已记录 N 条」小标签，再按一次关闭 |
| 地址栏 `?uitrace=1` | `pnpm dev:web` 浏览器预览时 |
| Console `__uiTrace.on()` / `.off()` / `.dump()` | 临时看一眼缓冲里的事件 |

记录内容（见 [`renderer/src/debug/uiTrace.ts`](../renderer/src/debug/uiTrace.ts)）：

- 全局 `pointerdown` / `click` / `focusin` / `focusout`（带 `relatedTarget`、`activeElement`）和关键按键（Tab / Esc / Enter / 空格 / 方向键）；
- 组件主动上报的状态变更：`search.controls.open|close`（带 reason）、`search.picker.open|close`、`search.mode.change`、`search.focusout.keep`（谁把收起拦住了）、`search.mode-row-blank`；
- 开启时先写一条环境快照：`devicePixelRatio`、视口/屏幕尺寸、`prefers-reduced-motion`（他的机器是不是把动画关了）、宿主 DPI 与客户区尺寸 —— 页面缩放 ≈ `dpr ÷ (deviceDpi / 96)`，「他那边字怎么变小了」一眼就能看出来。

日志落在**数据目录的 `logs\playback.jsonl`**（按 2 MB 滚动），事件名为 `ui_trace` / `ui_trace_on` / `ui_trace_off`。让对端点播放条的「打开日志」把该目录发回来即可；`jq "select(.event==\"ui_trace\")"` 或直接搜 `ui_trace` 就能看到时间线。

> 诊断只写日志，不改任何交互行为；宿主没连上（浏览器预览）时 `recordPlaybackLog` 走降级空实现，`__uiTrace.dump()` 仍然可用。

### 前端与宿主的站点注册表

前端按站点描述渲染搜索入口和结果面板。

| 位置 | 作用 |
| --- | --- |
| [`renderer/src/search/sourceKeys.ts`](../renderer/src/search/sourceKeys.ts) | 支持哪些站点（`REMOTE_SOURCE_KEYS`）+ 类型 + 校验；没有 import，桥/播放列表/搜索共用 |
| [`renderer/src/search/sources.ts`](../renderer/src/search/sources.ts) | 每个站点的差异：面板标题、域名角标、平台名、站内搜索页、视频页链接识别、占位标题、`formatMeta` 展示差异 |
| [`renderer/src/search/modes.ts`](../renderer/src/search/modes.ts) | 每个模式涉及哪些站点（结果面板和实际请求都按它来） |
| [`renderer/src/search/hostSources.ts`](../renderer/src/search/hostSources.ts) | 描述表 × 宿主调用，得到 `SEARCH_SOURCES`；组件只依赖它 |
| [`renderer/src/components/VideoSearch.vue`](../renderer/src/components/VideoSearch.vue) | 通用结果列表：按模式渲染站点面板，不出现 `=== 'bilibili'` 这类分支 |

宿主在 [MediaSourceRegistry.cs](../host/MediaSourceRegistry.cs) 按键查找 `IMediaSource`。搜索和视频信息直接调用站点方法。播放、下载和断流恢复共用 `ResolveAsync`，由 `AudioRequest` 区分用途。注册表为音轨记录站点键和原始页面地址，恢复时可据此刷新临时音频链接。空键和重复键在注册时被拒绝，查询未知站点会明确报错。

新增站点时，前端在 `sourceKeys.ts` 增加键，在 `sources.ts` 填写描述，再在 `modes.ts` 选择使用它的模式。宿主用同一个区分大小写的键实现 `IMediaSource` 的搜索、视频信息、音轨解析，在 `MediaSourceRegistry.CreateDefault` 注册一次即可。若站点需要代理，可注入 `ProxyResolver`。平台特有的恢复错误由站点用 `AudioStreamException.Recoverable` 标记。沿用现有能力时无需改动 `HostApi` 和前端桥接方法。

搜索与界面回归命令见[开发与验证](development.md#搜索与界面)。
