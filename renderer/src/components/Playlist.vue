<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useListDrag } from './useListDrag'
import type { PlaylistTrack } from '@/playlist/playlist'
import { findSourceInfo } from '@/search/sources'
import CoverImage from './CoverImage.vue'

const props = defineProps<{
  items: readonly PlaylistTrack[]
  currentId: string | null
  /** 当前曲目的状态角标（如「解析中」，来自 `playlist/presentation.ts`）；不传就显示「当前曲目」 */
  statusLabel?: string
  /** 当前播放列表的名字；不传时显示「播放列表」 */
  title?: string
  /** 外层自己画标题和操作时传 false：只渲染歌曲行，列表跟着页面滚动 */
  heading?: boolean
}>()
const emit = defineEmits<{
  move: [id: string, before: string | null]
  play: [id: string]
  /** 插到播放队列里正在播放的下一首 */
  playNext: [id: string]
  remove: [id: string]
  clear: []
}>()

/** 平台名来自站点注册表，新增站点不用改这里 */
function kindLabel(item: PlaylistTrack): string {
  if (item.source.kind === 'audio') return '音频'
  return findSourceInfo(item.source.kind)?.kindLabel ?? item.source.kind
}

const flat = computed(() => props.heading === false)
const list = ref<HTMLOListElement>()
const sortable = computed(() => props.items.length > 1)
const { start, cancel, moving, target } = useListDrag<number, number>(hit, move)
watch(() => props.items, cancel, { flush: 'sync' })

function begin(event: PointerEvent, index: number) {
  if (!sortable.value || (event.target as Element).closest('button')) return
  start(event, index)
}

// 目标是两行之间的空隙。落在行中央时按拖动方向决定前后，方便相邻两首交换。
function hit(x: number, y: number, from: number) {
  const rows = list.value
  if (!rows) return
  const row = document.elementFromPoint(x, y)?.closest('li')
  if (!row || row.parentElement !== rows) return
  const index = Number(row.dataset.index)
  const rect = row.getBoundingClientRect()
  const after = y > rect.top + rect.height * (from < index ? .4 : .6)
  const gap = index + Number(after)
  if (gap !== from && gap !== from + 1) return gap
}

function move(from: number, gap: number) {
  const item = props.items[from]
  if (item && gap >= 0 && gap <= props.items.length) emit('move', item.id, props.items[gap]?.id ?? null)
}
</script>

<template>
  <section class="playlist" :class="{ 'is-flat': flat }" aria-label="播放列表">
    <header v-if="!flat">
      <h2>{{ title || '播放列表' }} <small>{{ items.length }} 首</small></h2>
      <button type="button" :disabled="!items.length" @click="emit('clear')">清空列表</button>
    </header>
    <p v-if="!items.length" class="empty">还没有歌曲，可以从搜索结果加入列表。</p>
    <ol v-else ref="list" :class="{ sortable, dragging: moving !== undefined }">
      <li v-for="(item, index) in items" :key="item.id" :data-index="index"
        :class="{ current: item.id === currentId, moving: moving === index,
          before: target === index, after: target === items.length && index === items.length - 1 }"
        @pointerdown="begin($event, index)">
        <span class="number" :tabindex="sortable ? 0 : undefined"
          :title="sortable ? '拖动歌曲排序，或按 Alt + ↑ / ↓ 移动' : undefined"
          :aria-label="sortable ? '调整 ' + item.title + ' 的顺序' : undefined"
          @keydown.alt.up.prevent.stop="move(index, index - 1)"
          @keydown.alt.down.prevent.stop="move(index, index + 2)">
          <span>{{ index + 1 }}</span>
          <svg v-if="sortable" width="14" height="18" viewBox="0 0 14 18" fill="currentColor" aria-hidden="true">
            <circle v-for="n in 6" :key="n" :cx="n % 2 ? 4 : 10" :cy="3 + 6 * Math.floor((n - 1) / 2)" r="1.6" />
          </svg>
        </span>
        <CoverImage v-if="item.cover" class="cover" :src="item.cover" alt="" loading="lazy" />
        <div class="info">
          <strong>{{ item.title }}</strong>
          <small>{{ item.artist || '未知作者' }} · {{ kindLabel(item) }}</small>
        </div>
        <span v-if="item.id === currentId" class="current-label">{{ statusLabel || '当前曲目' }}</span>
        <button
          type="button"
          class="next"
          :aria-label="`把 ${item.title} 插到正在播放的下一首`"
          title="插到播放队列里正在播放的下一首"
          @click="emit('playNext', item.id)"
        >下一首播放</button>
        <button type="button" :aria-label="`播放 ${item.title}`" @click="emit('play', item.id)">播放</button>
        <button type="button" :aria-label="`移除 ${item.title}`" @click="emit('remove', item.id)">移除</button>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.playlist { padding: 18px; background: var(--mp-panel); border: 1px solid var(--mp-border); border-radius: 14px; box-shadow: var(--mp-shadow-sm); }
/* 详情页用：标题和操作由页面自己画，列表直接铺开、跟着页面滚 */
.playlist.is-flat { padding: 6px 10px; }
.playlist.is-flat ol { margin-top: 0; max-height: none; overflow: visible; }
header, li { display: flex; align-items: center; gap: 12px; }
header { justify-content: space-between; }
h2 { margin: 0; font-size: 17px; }
small, .empty, .number { color: var(--mp-dim); font-size: 12px; }
h2 small { margin-left: 8px; font-weight: normal; }
ol { list-style: none; padding: 0; margin: 12px 0 0; max-height: 380px; overflow: auto; }
li { padding: 10px 6px; border-radius: 8px; }
li.current { background: var(--mp-accent-soft); }
.number { width: 22px; text-align: center; flex: none; }
.number svg, .sortable li:hover .number span, .moving .number span { display: none; }
.sortable li:hover .number svg, .moving .number svg { display: block; margin: auto; }
.sortable li { position: relative; cursor: grab; user-select: none; touch-action: pan-y; }
.dragging li { cursor: grabbing; }
.moving { opacity: .55; }
.before::before, .after::after {
  content: ''; position: absolute; left: 4px; right: 4px; height: 3px; border-radius: 3px;
  background: var(--mp-accent); pointer-events: none; z-index: 1;
}
.before::before { top: 0; }
.after::after { bottom: 0; }
.cover { width: 42px; height: 42px; object-fit: cover; border-radius: 6px; flex-shrink: 0; background: var(--mp-track); }
.info { flex: 1; min-width: 0; display: grid; gap: 5px; }
strong { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button { padding: 6px 10px; font-size: 12px; flex-shrink: 0; }
.current-label { color: var(--mp-accent); font-size: 12px; }
@media (max-width: 600px) { .current-label { display: none; } li { gap: 6px; } }
</style>
