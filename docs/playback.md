# 播放

> 返回 [项目 README](../README.md)

## 音频播放器组件（`AudioPlayer.vue`）

[`AudioPlayer.vue`](../renderer/src/components/AudioPlayer.vue) 管理控制器连接和皮肤切换。下面是默认的[经典简约播放条](../renderer/src/skins/DefaultPlayer.vue)。

![播放器组件](player.png)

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
| `cover` | `string` | 封面图；不传显示音符占位。http(s) 地址会先走宿主封面缓存（见下文「封面缓存」），缓存和原始地址都失败才退回占位 |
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

全站配色只走 [`renderer/src/styles/main.css`](../renderer/src/styles/main.css) 里的 `--mp-*` 令牌：**组件里不允许再写死色值**，也不再保留 `--bg` / `--panel` / `--accent` 这类旧变量。默认是浅色（白底 + 主题红），换主题只在 `:root` 覆盖变量：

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

**接触时**（hover / 拖动 / 键盘聚焦）圆点上方会浮出一个**垂直于进度条的红色竖标**，竖标两侧是时间：左边红色数字 = 已播放时长、右边灰色数字 = 总时长（13px 粗体）。时间码统一由 [`renderer/src/lib/format.ts`](../renderer/src/lib/format.ts) 的 `formatTimecode` 生成：`m:ss`，**不显示小时**（超过一小时累加分钟，避免标签宽度跳变），无效值给 `0:00`；搜索结果里的视频时长用同文件的 `formatDuration`：`mm:ss`、满一小时 `h:mm:ss`，分钟补零让同一列对齐，未知时长返回空串不渲染。竖标与圆点严格同心（实测中心 x 完全一致），整组跟着圆点移动；贴近两端时按实测宽度整体夹紧，既不会溢出，也不会两个标签互相压住。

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

[usePlayer](../renderer/src/skins/usePlayer.ts) 通过 [PlayerPlayback](../renderer/src/playback/types.ts) 执行播放、暂停、切换和跳转。独立播放器监听 `file` 和 `src`，自行加载和释放控制器。播放条由 [QueuePlayer](../renderer/src/components/QueuePlayer.vue) 持有控制器，注入 [队列操作](../renderer/src/playlist/playbackAdapter.ts)。音量和静音直接由控制器处理。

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

宿主侧文件：[host/StreamProxy.cs](../host/StreamProxy.cs)（注册表 + `IResourceHandler` 实现 + `ISchemeHandlerFactory`），协议在 [host/Program.cs](../host/Program.cs) 里注册，JS 入口是 [host/HostApi.cs](../host/HostApi.cs) 的 `RegisterStream`。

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

2026-10-28 曾在预加载元数据后复现约 2.6 秒卡住：CEF 从 `bytes=65536-` 续传时调用 `Skip`，旧实现直接返回失败。现已实现同步 `Skip`，并确认 `Open` 已经由本地 Seek 或上游 206 跳过的偏移，避免再跳一次；同步使用完毕的 CEF 回调及时释放。仅默认 `preload=auto` 的短时播放不足以覆盖这个问题。

真实 CEF 的静音播放、Range、资源释放和桌面模式回归见[开发与验证](development.md#流式播放)。

### B站 / YouTube 在线音频（已实现）

卡顿、缓冲恢复和报错会自动记录到当前数据目录的 `logs` 文件夹；可从播放条的「打开日志」查看，详情见 [诊断日志说明](playback-logs.md)。

现已使用流式播放，不再下载整首歌并转成 MP3 文件：

```text
视频原始链接 → 解析音轨和元数据 → 根据 CEF 实际解码能力选择：
  支持的编码 → HTTP 分块代理 → 播放器
  不支持的编码 → FFmpeg 内存管道实时转码 → 可按需 seek 的虚拟 WAV → 播放器
```

B站优先 AAC-LC 192K，当前 CEF 不支持时按需转码；YouTube 优先 WebM/Opus 直接流播放。视频解析器不写入音频文件，旧缓存保留但不再用于这条播放链路。播放列表仅保存原始页面地址，切歌和重试时重新解析临时流；**播放请求失败时按 5s / 10s / 20s 重试，主动暂停后停止自动重试**；正常切歌仍从 0 开始（`PlaylistPlayer.position/seek`，自动恢复 `stream://` 时则由 `streamRecovery` 负责 seek 回原位置）。

完整说明、限制和真实 CEF 验证命令见 [流式播放说明](streaming-playback.md)。

| 项 | 说明 |
| --- | --- |
| JS 入口 | `host.resolveMedia(source, url, signal)`（`source` 为 `bilibili` / `youtube`）→ `{ ok, title, artist, duration, streamUrl, playbackMode, cached: false, error }` |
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

> 为什么不在渲染进程里自己缓存（IndexedDB / localStorage）：封面是二进制，写 localStorage 会撑爆配额；交给宿主还能顺带绕开防盗链、`http://` 混合内容和签名过期，和 `stream://` 是同一套思路。

真实 CEF 封面缓存回归见[开发与验证](development.md#封面缓存)。

### 完整模式和紧凑模式

从播放条的 **⋯ → 紧凑模式** 进入，再用 **⋯ → 返回完整模式** 退出。两款皮肤都能从空队列开始搜索、管理歌单和打开设置。紧凑模式只保留居中的播放器，播放键在解析期间可取消，出错后可重试。窗口大小与系统边框保持原样。

- 搜索和队列仍在播放器上直接打开。**⋯ → 歌单管理** 提供歌单切换、新建、重命名、清空、删除、导入和导出。每份歌单右侧的 ⋯ 可覆盖或追加播放队列。
- **⋯ → 设置** 打开与页面共用的设置对话框。切换皮肤保持当前播放。下载和日志等宿主操作在浏览器预览中禁用。
- [App.vue](../renderer/src/App.vue) 保持同一个队列播放器和路由内容实例。切换模式不重新创建音频控制器，搜索输入、队列和播放进度继续由原有状态管理。若删除原页面对应的歌单，详情页会切换到剩余歌单。
- [设置仓库](../renderer/src/stores/settings.ts) 在本机记住布局偏好。首次使用默认完整模式，独立调试页不受影响。

### 桌面模式

**设置窗口**　按住「设置」标题栏拖动窗口，拖动四条边或四角调整宽高，双击标题栏恢复默认大小和位置。拖动中按 Esc 可取消这次调整。普通模式和紧凑模式下，设置窗口在播放器内移动。桌面模式下可在当前屏幕工作区内移动，移开后能看到下方的皮肤。窗口大小和皮肤缩放相互独立。关闭设置后再次打开会恢复默认布局。

用 `pnpm dev` 启动 Windows 客户端，从完整或紧凑模式选择 **⋯ → 桌面模式**。更改 C# 后需要重新启动宿主。单独在浏览器中预览时此入口禁用。

- 桌面模式临时只显示播放器，保留普通窗口的布局偏好。此时 **紧凑模式** 或 **返回完整模式** 会置灰。要切换布局，请先选择 **退出桌面模式**，再从 **⋯** 切换。
- 点击图钉左侧的 **皮肤缩放** 放大镜，长滑杆会在工具条原来的中心位置展开，靠边时会向内移动到能完整显示的位置。滑杆底板半透明，按住滑轨时进一步变淡，松开后恢复。打开滑杆或浮动设置时，皮肤保留原来的桌面位置。拖动时滑杆固定，皮肤以桌面窗口底边中心为基准实时缩放（通常为 50%～200%，桌面自由布局按工作区限制范围）。重叠处可以透出皮肤，窗口外的桌面内容不会透过底板。点击 **重置** 恢复 100% 或当前可显示的上限。桌面设置卡片可以覆盖皮肤，空间不足时功能面板也会浮在皮肤上。打开滑杆后会在后台分批准备当前皮肤和左右各两款的缩略图，最多五款。预热期间不会切换播放器或显示加载提示。点右侧关闭按钮、按 Esc 或点击滑杆外的皮肤预览即可收起滑杆，并释放卡片实例，[缩略图缓存](skins.md)留在内存供下次复用。每款皮肤单独记忆倍率，和设置页、边缘拖动同步。
- **桌面横拖换肤** 和缩放共用放大镜入口。展开滑杆后，将鼠标移到皮肤和滑杆以外的桌面空白处，看到左右双箭头后按住左键横拖。滑杆暂时隐藏，屏幕中央显示皮肤轮播。中央红框像放大镜，邻卡进入框内的部分放大，原卡移出框的部分缩小。两侧也按同样的方式衔接，预览越靠近中央越清晰，最外侧的模糊程度最高。红框下方的名称只在中央小范围内移动，左右边缘逐渐透明。拖动前段当前名称保持清晰，接近半张时才缩小淡出，相邻名称从另一侧进入。名称下方的指示线随拖动方向平移，两端先慢后快地收短，靠近切换点时放缓到只剩一个短点。反向拖回时线条逐渐变长。拖过半张时，指示线回到中央并恢复原长，新名称和缩略图从进入的一侧放大到中央。快速滑出预热范围时，中央和两侧卡片立即加载对应的缩略图，仍在画面中的皮肤沿用原预览。停在同一卡位约 120 毫秒后，后方的桌面播放器才预览该皮肤及上次保存的倍率。卡位内的轻微移动不会重置计时。松手直接选中落点，无需等待。开始加载后若超过约 90 毫秒，中央卡片显示「加载皮肤中…」。松手时如果仍在读取素材或更新窗口轮廓，提示会移到缩放滑杆，完成后自动消失。反向拖动会改为跟踪当前皮肤。系统开启减少动态效果时省略卡片过渡，加载提示保留文字并停止旋转。拖到屏幕外沿时光标从另一侧继续，相邻屏幕之间可以直接穿过。按住时可以来回拖动，停下查看卡片。松手才保存居中的皮肤并回到原位滑杆。再按住空白处横拖可以继续选。按 Esc 取消并退出缩放。取消或失去鼠标捕获时恢复拖动前的皮肤和倍率。
- 缩放期间，播放器所在屏幕的工作区空白处临时接收鼠标操作。显示滑杆时单击空白会收起滑杆，下一次点击才会到达下面的程序。退出后恢复鼠标穿透。
- 按住工具条左侧的六点手柄或状态文字拖动。点亮**图钉**后，其他置顶窗口盖住播放器时，播放器会尝试回到上层，不抢输入焦点。最小化时暂停检查。独占全屏、系统安全桌面或持续争抢置顶的窗口可能仍会遮挡播放器。
- 图钉亮着时直接**关闭播放器**，下次用同一份本机数据启动会恢复置顶桌面模式。再次点击图钉可取消置顶和自动恢复。
- **退出桌面模式** 会停止置顶，恢复进入前的布局、窗口大小、位置和最大化状态。下次启动保持普通窗口，手动进入桌面模式时沿用上次的图钉选择。
- 播放失败时，桌面工具条用红字显示错误，悬停可查看完整提示和重试信息。皮肤内不再另起一行，重试期间工具条和播放键保持原位。
- 当前窗口切换为无边框，沿用同一个 Chromium 实例、播放控制器、队列和搜索状态。换肤时可见轮廓跟随皮肤尺寸。播放器固定在浏览器底部，上方预留面板空间。展开和收起面板只调整可见区域，浏览器尺寸保持不变。预留的透明部分可以越过屏幕顶边。仅当可见内容放不下时窗口临时下移，收起后回到原位置。
- [useDesktopWindow.ts](../renderer/src/desktop/useDesktopWindow.ts) 把可见区域换算为物理像素，[DesktopWindow.cs](../host/DesktopWindow.cs) 将圆角矩形和可选的 [PNG 轮廓](skin-layout.md#png-异形裁切)合并成 Windows 窗口区域。轮廓外可透视并点击下层窗口，边缘为硬裁切，不支持逐像素半透明阴影。

桌面模式的真实 CEF 回归命令见[开发与验证](development.md#桌面模式)。

### 下载音频（播放条「更多 → 下载这首曲子」）

播放条最右边的 `⋯`（[公共面板](../renderer/src/components/FeaturePanel.vue)）展开一个小面板，放低频操作：

- **下载这首曲子**：宿主重新解析一次音轨（和播放同一条链路），把**原始音频**存到设置里的下载目录，**不转码**。B站是 m4a（AAC），YouTube 一般是 webm（Opus）；文件名「歌手 - 标题.ext」，Windows 不允许的字符换成空格，重名自动加 `(2)`、`(3)`。
- **打开下载文件夹**：用资源管理器打开；目录不存在会先建出来。
- 本地文件本来就在电脑里，菜单项会灰掉并写「本地文件不用下载」；浏览器预览没有宿主时两项都是灰的。
- 下载失败（404 / 风控 / 网络）会在面板里显示原因；写文件先落 `.part` 再改名，失败不留半个文件。

下载位置在 设置 → **下载** 区块里改（[`SettingsDialog.vue`](../renderer/src/components/SettingsDialog.vue)）：

- 显示当前目录 + 「打开文件夹 / 更改… / 用默认」；改完**立刻生效**，不用重启。
- 默认是 `<数据目录>\downloads`，存在 `settings.json` 的 `downloadDirectory`（删掉这个字段就回到默认）。

| 项 | 说明 |
| --- | --- |
| JS 入口 | `host.downloadTrack({ source, url, title, artist })` → `{ ok, path, fileName, bytes, directory, error }` |
| 宿主实现 | [`TrackDownloader.cs`](../host/TrackDownloader.cs)：按 MIME 定扩展名、清理文件名、`.part` 临时文件、重名避让；代理 / Cookie / 请求头跟着解析结果走 |
| 下载目录接口 | `host.pickDownloadFolder()`（弹框并保存）、`host.setDownloadFolder(dir)`（空串 = 默认）、`host.openDownloadFolder()` |
| 验证 | 见[音频下载验证](development.md#音频下载) |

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

**代理与「被 Google 拦」的排查顺序**（本机踩过的完整路径）：

| 现象 | 含义 | 处理 |
| --- | --- | --- |
| `google.com/sorry/index` 重定向 | 出口 IP 被 Google 判可疑（验证码） | 换节点后重试；或在**同一 IP 的浏览器里**解一次验证码，让该 IP 解除标记 |
| `iframe_api` 200 但 iframe 空白 | 代理能连通但大资源或子资源超时 | 换更稳的节点；或直接用 yt-dlp 路线（本仓库已实现） |
| `curl` 报 `SEC_E_UNTRUSTED_ROOT` / `CRYPT_E_REVOCATION_OFFLINE` | curl 走直连，没走系统代理 | 加 `--proxy http://127.0.0.1:7897`；证书吊销检查可 `--ssl-no-revoke` |
| yt-dlp 报超时 / 403 | Python 不读 WinINET 代理 | 传 `--proxy`（宿主已自动从注册表读取并传给 yt-dlp） |
