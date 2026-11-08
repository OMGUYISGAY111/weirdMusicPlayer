<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePlaylistStore } from '@/stores/playlist'

/**
 * 播放条音量右边的「播放队列」按钮：展开的是播放器**自己那份队列**
 * （独立于所有歌单，`music-player.queue.v1`），不是正在浏览的歌单。
 *
 * 只读 store：条目、当前曲目都来自核心状态；点一首歌 = 在队列里切过去（`play`），
 * 点当前曲目 = 暂停 / 继续。面板挂载在播放条内部（不 teleport），配色只用 --mp-* 令牌。
 */
const playlist = usePlaylistStore()

const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)
const buttonEl = ref<HTMLButtonElement | null>(null)

const items = computed(() => playlist.state.items)
const currentId = computed(() => playlist.state.currentId)
const status = computed(() => playlist.state.status)
/** 解析 / 加载 / 缓冲都算「忙」，面板里的当前曲目会标出来 */
const busy = computed(() => ['resolving', 'loading', 'buffering'].includes(status.value))

const buttonTitle = computed(() => `播放队列（${items.value.length} 首）${playlist.queueSource ? ` · 从「${playlist.queueSource}」载入` : ''}`)

async function toggle(): Promise<void> {
  if (open.value) {
    close()
    return
  }
  await show()
}

async function show(): Promise<void> {
  open.value = true
  await nextTick()
  // 队列很长时把当前曲目滚进可视区，打开就能看到自己在听哪首
  rootEl.value?.querySelector('.queue-row.current')?.scrollIntoView({ block: 'nearest' })
}

function close(returnFocus = false): void {
  open.value = false
  if (returnFocus) buttonEl.value?.focus()
}

/** 点当前曲目 = 暂停 / 继续，点别的曲目 = 在队列里切过去（队列顺序不变） */
function onPick(id: string): void {
  if (id === currentId.value) {
    if (['playing', 'loading', 'buffering', 'resolving'].includes(status.value)) {
      playlist.pause()
      return
    }
    void playlist.resume()
    return
  }
  void playlist.play(id)
}

/** 从队列移除一首（歌单不动）；移除当前曲目时由播放核心决定是否接着播下一首 */
function onRemove(id: string): void {
  playlist.removeFromQueue(id)
}

/** 当前曲目的状态标签；非当前曲目返回空串 */
function currentLabel(id: string): string {
  if (id !== currentId.value) return ''
  switch (status.value) {
    case 'resolving': return '解析中'
    case 'loading': return '加载中'
    case 'buffering': return '缓冲中'
    case 'playing': return '正在播放'
    case 'paused': return '已暂停'
    case 'ended': return '已播完'
    case 'error': return playlist.state.autoRetryIn > 0 ? `${playlist.state.autoRetryIn}s 后重试` : '播放失败'
    default: return ''
  }
}

/* ---------- 收起：点面板外面 / Esc ---------- */

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const target = event.target
  if (target instanceof Node && rootEl.value?.contains(target)) return
  open.value = false
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!open.value || event.key !== 'Escape') return
  close(true)
}

// 队列被清空时面板没有内容可展示，直接收起
watch(() => items.value.length, (length) => {
  if (!length) open.value = false
})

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
  <div ref="rootEl" class="queue-wrap">
    <button
      ref="buttonEl"
      class="queue-btn"
      :class="{ 'is-open': open }"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-label="buttonTitle"
      :title="buttonTitle"
      @click="toggle"
    >
      <!-- 播放列表图标：三条横线 + 播放三角 -->
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M4 6.6h11.2M4 12h11.2M4 17.4h6.6"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
        />
        <path fill="currentColor" d="M15.6 14.4c0-.5.5-.8 1-.6l4 2.4c.4.3.4.9 0 1.2l-4 2.4c-.5.3-1 0-1-.6v-4.8Z" />
      </svg>
    </button>

    <div v-if="open" class="queue-panel" role="dialog" :aria-label="buttonTitle">
      <header class="queue-head">
        <span class="queue-name">{{ playlist.queueName }}</span>
        <span class="queue-count">{{ items.length }} 首</span>
      </header>
      <p class="queue-hint">
        <template v-if="playlist.queueSource">从「{{ playlist.queueSource }}」载入 · 独立于歌单 · </template>
        点歌曲切换，× 移除
      </p>

      <ol v-if="items.length" class="queue-list">
        <li
          v-for="(item, index) in items"
          :key="item.id"
          class="queue-row"
          :class="{ current: item.id === currentId }"
        >
          <button
            type="button"
            class="queue-item"
            :aria-current="item.id === currentId ? 'true' : undefined"
            :title="item.artist ? `${item.title} · ${item.artist}` : item.title"
            @click="onPick(item.id)"
          >
            <span class="queue-index" aria-hidden="true">{{ item.id === currentId ? '♪' : index + 1 }}</span>
            <span class="queue-text">
              <strong>{{ item.title }}</strong>
              <small>{{ item.artist || '未知作者' }}</small>
            </span>
            <span v-if="currentLabel(item.id)" class="queue-flag" :class="{ busy }">{{ currentLabel(item.id) }}</span>
          </button>
          <button
            type="button"
            class="queue-remove"
            :aria-label="`从播放队列移除 ${item.title}`"
            title="从播放队列移除"
            @click="onRemove(item.id)"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="m6.5 6.5 11 11M17.5 6.5l-11 11"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </li>
      </ol>
      <p v-else class="queue-empty">播放队列是空的。</p>
    </div>
  </div>
</template>

<style scoped>
.queue-wrap {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
}

.queue-btn {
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

.queue-btn:hover {
  background: var(--mp-hover);
}

.queue-btn.is-open {
  background: var(--mp-accent-soft);
  color: var(--mp-accent);
}

.queue-btn:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: 2px;
}

/* 浮层贴着按钮向上展开，底边落在播放条上沿之外：宽度不超出视口，列表自己滚动 */
.queue-panel {
  position: absolute;
  right: 0;
  /* 26px = 按钮中心到播放条上沿的距离 + 4px 间隙 */
  bottom: calc(100% + 26px);
  z-index: 10;
  width: min(340px, calc(100vw - 64px));
  max-height: min(360px, 60vh);
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 10px 8px;
  border: 1px solid var(--mp-border);
  border-radius: 14px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  color: var(--mp-text);
  text-align: left;
  animation: queue-panel-in 0.14s ease-out;
}

@keyframes queue-panel-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .queue-panel {
    animation: none;
  }
}

.queue-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 2px 4px 0;
}

.queue-name {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-count {
  flex: 0 0 auto;
  font-size: 11.5px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

.queue-hint {
  margin: 0;
  padding: 0 4px 6px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--mp-dim);
}

.queue-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 队列很长时才出现滚动条：做细一点，展开时行宽几乎不跳 */
.queue-list::-webkit-scrollbar {
  width: 6px;
}

.queue-list::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: color-mix(in srgb, var(--mp-text) 18%, transparent);
}

.queue-list::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--mp-text) 30%, transparent);
}

/* 一行 = 「切歌按钮」+「移除按钮」：整行负责 hover / 当前曲目的底色 */
.queue-row {
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: 8px;
  transition: background 0.12s ease;
}

.queue-row:hover {
  background: var(--mp-hover);
}

.queue-row.current {
  background: var(--mp-accent-soft);
}

.queue-item {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 6px 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-text);
  text-align: left;
  cursor: pointer;
}

/* 底色交给整行，按钮自己不再叠一层 */
.queue-item:hover {
  background: transparent;
  border-color: transparent;
  transform: none;
}

.queue-remove {
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--mp-dim);
  cursor: pointer;
  transition: color 0.12s ease, background 0.12s ease;
}

.queue-remove:hover {
  color: var(--mp-danger);
  background: color-mix(in srgb, var(--mp-danger) 12%, transparent);
  border-color: transparent;
  transform: none;
}

.queue-remove:focus-visible {
  outline: 2px solid var(--mp-danger);
  outline-offset: 0;
}

.queue-index {
  flex: 0 0 auto;
  width: 18px;
  font-size: 11.5px;
  color: var(--mp-dim);
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.queue-row.current .queue-index {
  color: var(--mp-accent);
  font-size: 12.5px;
}

.queue-text {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  gap: 1px;
}

.queue-text strong,
.queue-text small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-text strong {
  font-size: 12.5px;
  font-weight: 600;
}

.queue-row.current .queue-text strong {
  color: var(--mp-accent);
}

.queue-text small {
  font-size: 11px;
  color: var(--mp-dim);
}

.queue-flag {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--mp-accent);
  white-space: nowrap;
}

.queue-flag.busy {
  color: var(--mp-warn);
}

.queue-empty {
  margin: 6px 4px 8px;
  font-size: 12px;
  color: var(--mp-dim);
}
</style>
