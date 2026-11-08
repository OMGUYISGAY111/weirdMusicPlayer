<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { host, hostBridge } from '@/bridge/host'
import { usePlaylistStore } from '@/stores/playlist'
import { useSettingsStore } from '@/stores/settings'

/**
 * 播放条最右边的「更多」按钮（⋯）：展开一个小面板放低频操作。
 *
 * 目前只有「下载这首曲子」和「打开下载文件夹」：
 *   - 下载由宿主重新解析音轨、原样保存到设置里的下载目录（不转码），
 *     所以和当前播放用的临时 stream:// 地址无关，暂停 / 恢复后下载都没问题；
 *   - 保存位置在「设置 → 下载」里改，这里只显示当前目录。
 */
const playlist = usePlaylistStore()
const settings = useSettingsStore()

const open = ref(false)
const downloading = ref(false)
const result = ref<{ ok: boolean; text: string; detail: string } | null>(null)
const rootEl = ref<HTMLElement | null>(null)
const buttonEl = ref<HTMLButtonElement | null>(null)

const inHost = computed(() => hostBridge.ready)
const track = computed(() => playlist.currentTrack)
const downloadDirectory = computed(() => settings.snapshot?.download?.directory ?? '')

/** 本地文件本来就在电脑里，不用下载 */
const isLocalFile = computed(() => track.value?.source.kind === 'audio')
const canDownload = computed(() => Boolean(track.value) && !isLocalFile.value && inHost.value)

const hint = computed(() => {
  if (!track.value) return '先播放一首歌'
  if (isLocalFile.value) return '本地文件不用下载'
  if (!inHost.value) return '浏览器预览模式不支持下载'
  if (!downloadDirectory.value) return '保存到设置里的下载目录'
  return `保存到 ${downloadDirectory.value}`
})

const buttonTitle = computed(() => track.value ? `更多（下载「${track.value.title}」）` : '更多')

async function toggle(): Promise<void> {
  if (open.value) {
    open.value = false
    return
  }
  result.value = null
  open.value = true
  // 下载目录在设置面板里改；打开菜单时顺手取一次快照，显示的就是最新目录
  if (!settings.snapshot) void settings.refresh()
}

async function download(): Promise<void> {
  const current = track.value
  if (!current || downloading.value || !canDownload.value) return
  const kind = current.source.kind
  if (kind === 'audio') return

  downloading.value = true
  result.value = null
  try {
    const saved = await host.downloadTrack({
      source: kind,
      url: current.source.url,
      title: current.title,
      artist: current.artist ?? '',
    })
    if (!saved.ok) {
      result.value = { ok: false, text: '下载失败', detail: saved.error || '未知错误' }
      return
    }
    result.value = { ok: true, text: `已保存：${saved.fileName}`, detail: saved.path }
  } finally {
    downloading.value = false
  }
}

async function openFolder(): Promise<void> {
  await host.openDownloadFolder()
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target
  if (target instanceof Node && rootEl.value?.contains(target)) return
  open.value = false
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!open.value || event.key !== 'Escape') return
  open.value = false
  buttonEl.value?.focus()
}

// 换歌时把上一次的下载结果清掉，免得张冠李戴
watch(() => track.value?.id, () => { result.value = null })

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <div ref="rootEl" class="more-wrap">
    <button
      ref="buttonEl"
      type="button"
      class="more-btn"
      :class="{ 'is-open': open }"
      aria-haspopup="menu"
      :aria-expanded="open ? 'true' : 'false'"
      aria-label="更多操作"
      :title="buttonTitle"
      @click="toggle"
    >
      <!-- 省略号：三个点 -->
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="5" cy="12" r="1.7" fill="currentColor" />
        <circle cx="12" cy="12" r="1.7" fill="currentColor" />
        <circle cx="19" cy="12" r="1.7" fill="currentColor" />
      </svg>
    </button>

    <div v-if="open" class="more-panel" role="menu" aria-label="更多操作">
      <p class="more-head">更多</p>

      <button
        type="button"
        role="menuitem"
        class="more-item"
        :disabled="!canDownload || downloading"
        @click="download"
      >
        <span class="more-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="17" height="17">
            <path
              d="M12 4.5v10m0 0 3.8-3.8M12 14.5l-3.8-3.8M5.5 16.5v1.2a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1.2"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="more-text">
          <strong>{{ downloading ? '正在下载…' : '下载这首曲子' }}</strong>
          <small>{{ hint }}</small>
        </span>
      </button>

      <button type="button" role="menuitem" class="more-item" :disabled="!inHost" @click="openFolder">
        <span class="more-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="17" height="17">
            <path
              d="M4 7.5a2 2 0 0 1 2-2h3l1.6 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="more-text">
          <strong>打开下载文件夹</strong>
          <small>{{ downloadDirectory || '保存位置在设置里改' }}</small>
        </span>
      </button>

      <p v-if="result" class="more-result" :class="result.ok ? 'ok' : 'error'" role="status">
        <strong>{{ result.text }}</strong>
        <span>{{ result.detail }}</span>
      </p>
    </div>
  </div>
</template>

<style scoped>
.more-wrap {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

.more-btn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--mp-text);
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}

.more-btn:hover,
.more-btn.is-open {
  background: var(--mp-hover);
}

.more-btn.is-open {
  color: var(--mp-accent);
}

.more-btn:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: 2px;
}

/* 面板贴着按钮向上展开，别超出视口 */
.more-panel {
  position: absolute;
  right: 0;
  bottom: calc(100% + 26px);
  z-index: 10;
  width: min(300px, calc(100vw - 64px));
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--mp-border);
  border-radius: 12px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  color: var(--mp-text);
  text-align: left;
}

.more-head {
  margin: 2px 6px 4px;
  font-size: 11px;
  color: var(--mp-dim);
}

.more-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  padding: 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-text);
  text-align: left;
  cursor: pointer;
}

.more-item:hover:not(:disabled) {
  background: var(--mp-hover);
  border-color: transparent;
  transform: none;
}

.more-item:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  transform: none;
}

.more-icon {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  color: var(--mp-accent);
}

.more-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.more-text strong {
  font-size: 12.5px;
  font-weight: 600;
}

.more-text small {
  font-size: 11px;
  line-height: 1.4;
  color: var(--mp-dim);
  overflow-wrap: anywhere;
}

.more-result {
  margin: 2px 6px 4px;
  display: grid;
  gap: 2px;
  font-size: 11px;
  line-height: 1.45;
}

.more-result strong {
  font-size: 11.5px;
}

.more-result span {
  color: var(--mp-dim);
  overflow-wrap: anywhere;
}

.more-result.ok strong {
  color: var(--mp-ok);
}

.more-result.error strong {
  color: var(--mp-danger);
}
</style>
