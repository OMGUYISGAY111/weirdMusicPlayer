<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { createDemoTone } from '@/playback/demoTone'
import AudioPlayer from '@/components/AudioPlayer.vue'
import SettingsButton from '@/components/SettingsButton.vue'
import { host, type MediaSearchSource } from '@/bridge/host'

const settings = useSettingsStore()
const player = ref<InstanceType<typeof AudioPlayer> | null>(null)

const file = ref<File | null>(null)
/** 流式地址（http/https）。file 优先，所以切到流式时要清空 file */
const src = ref('')
const urlInput = ref('')
const status = ref('')
/** 显示标题：代理地址（stream://media/1）本身没有文件名，用原始来源推一个 */
const title = ref('')
/** 歌手/作者（B站 解析结果里带） */
const artist = ref('')
/** 远端音轨解析中 */
const pending = shallowRef<AbortController>()
function cancelRemote() {
  pending.value?.abort()
  pending.value = undefined
}
onUnmounted(cancelRemote)
const currentTime = ref(0)
const duration = ref(0)
const bufferedCount = ref(0)
const isLoading = ref(false)
/** 媒体元素底层状态，流式排错用 */
const mediaInfo = ref('')

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement | null
  const picked = input?.files?.[0] ?? null
  if (!picked) return
  cancelRemote()
  src.value = ''
  file.value = picked
  title.value = picked.name.replace(/\.[a-z0-9]+$/i, '')
  status.value = `已载入：${picked.name}（${(picked.size / 1024 / 1024).toFixed(1)} MB）`
}

function titleFromUrl(url: string): string {
  const segment = url.split('?')[0].split('/').filter(Boolean).pop() ?? url
  return decodeURIComponent(segment).replace(/\.[a-z0-9]+$/i, '') || url
}

function playUrl(): void {
  const url = urlInput.value.trim()
  if (!url) return
  cancelRemote()
  file.value = null
  src.value = url
  title.value = titleFromUrl(url)
  status.value = `流式播放：${url}`
}

/**
 * 让宿主代理这个地址（stream://）：prod 下页面是 secure origin，
 * 直接加载 http 媒体会被混合内容拦掉，走代理就没这个问题；
 * 以后接 B站这类需要 Referer 的源也走这里。
 */
async function playViaProxy(): Promise<void> {
  const url = urlInput.value.trim()
  if (!url) return
  cancelRemote()
  const proxied = await host.registerStream(url, {})
  if (!proxied || proxied === url) {
    status.value = '宿主未连接（浏览器预览模式），无法使用 stream:// 代理'
    return
  }
  file.value = null
  src.value = proxied
  title.value = titleFromUrl(url)
  status.value = `代理播放：${proxied} ← ${url}`
}

/** B站 地址：直接流播放，不兼容时按需实时转码 */
async function playBilibili(): Promise<void> {
  await playRemote('bilibili', 'B站')
}

/** YouTube 地址：yt-dlp 仅解析地址，不下载音频文件 */
async function playYouTube(): Promise<void> {
  await playRemote('youtube', 'YouTube')
}

/** 站点共用流程：解析 -> 取 stream:// 地址 -> 播放 -> 更新标题歌手 */
async function playRemote(kind: MediaSearchSource, label: string): Promise<void> {
  const input = urlInput.value.trim()
  if (!input) return
  cancelRemote()
  const task = new AbortController()
  pending.value = task
  status.value = `正在获取 ${label} 音频流…`
  try {
    const result = await host.resolveMedia(kind, input, task.signal)
    if (task.signal.aborted) return
    if (!result.ok || !result.streamUrl) {
      status.value = `${label} 解析失败：${result.error ?? '未知错误'}`
      return
    }

    file.value = null
    src.value = result.streamUrl
    title.value = result.title ?? result.bvid ?? `${label} 音频`
    artist.value = result.artist ?? ''
    status.value = `${label} 播放：${result.title}（${result.playbackMode === 'direct' ? '直接流播放' : '实时转码'}）`
  } finally {
    if (pending.value === task) pending.value = undefined
  }
}

function useDemo(): void {
  cancelRemote()
  src.value = ''
  file.value = createDemoTone()
  title.value = 'demo-arpeggio'
  status.value = '已生成 8 秒测试音频（C-E-G-C 琶音）'
}

/** 媒体状态每 500ms 刷新一次（加载失败时 timeupdate 会停，靠这个兜住） */
function refreshMediaInfo(): void {
  const el = player.value?.controller.element
  const source = file.value ? `file:${file.value.name}` : src.value ? `src:${src.value.slice(-28)}` : '-'
  mediaInfo.value = el
    ? `${source} | readyState=${el.readyState} networkState=${el.networkState} err=${el.error?.code ?? 0}`
    : `${source} | no element`
}

function onTimeupdate(time: number, total: number): void {
  currentTime.value = time
  duration.value = total
  const snapshot = player.value?.controller.snapshot()
  bufferedCount.value = snapshot?.buffered.length ?? 0
  isLoading.value = snapshot?.loading ?? false
  refreshMediaInfo()
}

onMounted(() => {
  useDemo()
  window.setInterval(refreshMediaInfo, 500)
})
</script>

<template>
  <main class="page">
    <header class="head">
      <div class="head-top">
        <h1>音频播放器组件</h1>
        <SettingsButton />
      </div>
      <p>
        只实现了播放/暂停、进度条、音量；封面、标题、歌手来自 <code>file</code> /
        <code>title</code> / <code>artist</code> 属性。播放实现走
        <code>src/playback/</code> 的控制器，本地文件和 http 直链都支持。
      </p>
    </header>

    <section class="card">
      <label class="picker">
        <input type="file" accept="audio/*,.mp3" @change="onFileChange" />
        <span>选择一个本地音频文件（mp3 / wav / m4a 均可）</span>
      </label>
      <div class="row">
        <button type="button" @click="useDemo">换成测试音频</button>
        <button type="button" @click="player?.toggle()">toggle()</button>
        <button type="button" @click="player?.seekTo(4)">seekTo(4s)</button>
        <button type="button" @click="player?.setVolume(0.3)">setVolume(0.3)</button>
      </div>
      <div class="row">
        <input
          v-model="urlInput"
          class="url-input"
          placeholder="流式地址 / B站 视频地址 / BV 号，例：https://www.bilibili.com/video/BV1GJ411x7h7"
          @keyup.enter="playUrl"
        />
        <button class="primary" type="button" @click="playUrl">以流式地址播放</button>
        <button type="button" @click="playViaProxy">走 stream:// 代理播放</button>
        <button type="button" :disabled="!!pending" @click="playBilibili">
          {{ pending ? '解析中…' : '解析 B站 音频' }}
        </button>
        <button type="button" :disabled="!!pending" @click="playYouTube">解析 YouTube 音频</button>
      </div>
      <p class="hint">{{ status }}</p>
      <p class="hint">
        进度：{{ currentTime.toFixed(1) }}s / {{ duration.toFixed(1) }}s · 已缓冲区间
        {{ bufferedCount }} 段 · {{ isLoading ? '缓冲中…' : '就绪' }} —— 数据来自
        <code>timeupdate</code> 与 <code>controller.snapshot()</code>。
      </p>
      <p class="hint">媒体状态：<code>{{ mediaInfo }}</code></p>
    </section>

    <div class="dock">
      <AudioPlayer
        ref="player"
        :file="file"
        :src="src"
        :title="title"
        :artist="artist"
        :skin="settings.activeSkin.id"
        autoplay
        @timeupdate="onTimeupdate"
        @ended="status = '播放结束'"
        @error="status = $event"
      />
    </div>
  </main>
</template>

<style scoped>
.page {
  max-width: 1080px;
  margin: 0 auto;
  padding: 28px 28px 140px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.head {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.head h1 {
  margin: 0 0 8px;
  font-size: 24px;
}

.head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.head-top h1 {
  margin: 0;
}

.head p {
  margin: 0;
  color: var(--mp-dim);
  font-size: 13.5px;
  line-height: 1.7;
  user-select: text;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px 20px;
  border: 1px solid var(--mp-border);
  border-radius: 16px;
  background: var(--mp-panel);
}

.picker {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  color: var(--mp-dim);
}

.picker input {
  color: var(--mp-text);
  font-size: 12.5px;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.url-input {
  flex: 1;
  min-width: 0;
}

.hint {
  margin: 0;
  font-size: 12.5px;
  color: var(--mp-dim);
  user-select: text;
}

.dock {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 16px 28px 20px;
  background: linear-gradient(to top, var(--mp-scrim), transparent);
}

.dock > * {
  max-width: 1080px;
  margin: 0 auto;
}
</style>
