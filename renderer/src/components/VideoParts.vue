<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { MediaSearchItem, VideoPart } from '@/bridge/host'
import { formatDuration } from '@/lib/format'
import { findSourceInfo } from '@/search/sources'
import { useSearchStore, type SearchHit } from '@/stores/search'

const props = defineProps<{ item: SearchHit; compact?: boolean; copiedUrl?: string }>()
const emit = defineEmits<{
  play: [item: MediaSearchItem]
  add: [items: MediaSearchItem[], event: MouseEvent]
  open: [item: MediaSearchItem]
  copy: [item: MediaSearchItem]
}>()
const search = useSearchStore()
const expanded = ref(false)
const parts = computed(() => findSourceInfo(props.item.source)?.parts)
const page = computed(() => parts.value?.number(new URL(props.item.url)))
const count = computed(() => props.item.parts?.length ?? props.item.partCount)
// 未展开、无分 P 或读取失败时，仍提供原来的整条结果操作。
const visibleParts = computed(() => expanded.value && props.item.parts?.length ? props.item.parts : undefined)
const list = ref<HTMLElement>()

const checked = ref(new Set<number>())
const allChecked = computed(() => !!visibleParts.value && checked.value.size === visibleParts.value.length)
watch(() => props.item, () => checked.value.clear())

function toggleAll() {
  checked.value = allChecked.value ? new Set() : new Set(visibleParts.value?.map(part => part.page))
}

function addChecked(event: MouseEvent) {
  // 按原分 P 顺序生成独立快照，不改动当前选中的标题和链接。
  const items = visibleParts.value?.filter(part => checked.value.has(part.page)).map(part => {
    const item = { ...props.item }
    search.selectPart(item, part)
    return item
  })
  if (items?.length) emit('add', items, event)
}

function pick(part?: VideoPart) {
  if (part) search.selectPart(props.item, part)
  // 歌单菜单和复制可能稍后才完成，保留点击时这一段的链接和标题。
  return { ...props.item }
}

// 长合集重新展开时从当前分 P 附近开始，不挪动外层搜索结果。
watch(visibleParts, rows => {
  const el = list.value
  const current = rows && el?.querySelector<HTMLElement>('.part-row.selected')
  if (el && current) el.scrollTop = current.offsetTop - (el.clientHeight - current.offsetHeight) / 2
}, { flush: 'post' })

function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) void search.loadParts(props.item)
}
</script>

<template>
  <div v-if="parts && (expanded || (!item.parts && count !== 1) || item.parts?.length)" class="parts">
    <div class="parts-tools">
      <button type="button" class="parts-toggle" :aria-expanded="expanded" @click="toggle">
        {{ expanded ? '收起分 P' : '选分 P' }}<span v-if="count"> · {{ page }}/{{ count }}</span>
        <span aria-hidden="true">{{ expanded ? ' ▴' : ' ▾' }}</span>
      </button>
      <template v-if="visibleParts">
        <label class="check-all">
          <input type="checkbox" :checked="allChecked" :indeterminate="checked.size > 0 && !allChecked"
            @change="toggleAll" />{{ allChecked ? '取消全选' : '全选' }}
        </label>
        <span class="selection-count" aria-live="polite">已选 {{ checked.size }}/{{ visibleParts.length }}</span>
        <button type="button" class="batch-add" aria-haspopup="menu" :disabled="!checked.size"
          @click="addChecked">批量加入列表</button>
      </template>
    </div>
    <template v-if="expanded">
      <p v-if="item.loadingParts" role="status">正在读取分 P…</p>
      <p v-else-if="item.partsError" role="alert">{{ item.partsError }}
        <button type="button" @click="search.loadParts(item)">重试</button>
      </p>
      <p v-else-if="!item.parts?.length" role="status">这个视频只有 1 P</p>
    </template>
  </div>
  <slot v-if="!visibleParts" />
  <div ref="list" :class="{ 'parts-list': visibleParts, compact }" :role="visibleParts ? 'group' : undefined"
    :aria-label="visibleParts ? '选择分 P' : undefined">
    <div v-for="part in visibleParts ?? [undefined]" :key="part?.page ?? 0"
      :class="{ 'part-row': part, selected: part && page === part.page }"
      :role="part ? 'group' : undefined" :aria-label="part?.title">
      <input v-if="part" v-model="checked" type="checkbox" :value="part.page" :aria-label="'勾选 ' + part.title" />
      <button v-if="part" class="part-title" type="button" :aria-pressed="page === part.page"
        :title="part.title" @click="search.selectPart(item, part)">{{ part.title }}</button>
      <div class="vs-item-actions">
        <button type="button" class="vs-play" @click="emit('play', pick(part))">立即播放</button>
        <button type="button" class="vs-add" aria-haspopup="menu" @click="emit('add', [pick(part)], $event)">加入列表</button>
        <button type="button" class="vs-open" @click="emit('open', pick(part))">打开</button>
        <button v-if="copiedUrl !== undefined" type="button" @click="emit('copy', pick(part))">
          {{ copiedUrl === item.url && (!part || page === part.page) ? '已复制' : '复制链接' }}
        </button>
      </div>
      <time v-if="part">{{ formatDuration(part.duration) }}</time>
    </div>
  </div>
  <slot v-if="visibleParts" />
</template>

<style scoped>
.parts { min-width: 0; font-size: 12px; }
.parts button { font-size: inherit; padding: 4px 8px; border-radius: 7px; }
.parts-tools, .check-all { display: flex; align-items: center; gap: 8px; }
.parts-tools { flex-wrap: wrap; }
.check-all { cursor: pointer; gap: 5px; }
.selection-count { color: var(--mp-dim); font-variant-numeric: tabular-nums; }
input[type=checkbox] {
  width: 15px;
  height: 15px;
  margin: 0;
  cursor: pointer;
  accent-color: var(--mp-accent);
}
.batch-add:not(:disabled) { border-color: var(--mp-accent); color: var(--mp-accent); }
.parts-toggle { color: var(--mp-accent); background: var(--mp-accent-soft); border-color: transparent; }
.parts-list { container-type: inline-size; max-height: 220px; overflow-y: auto; overscroll-behavior: contain; position: relative; }
.part-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 2px 10px;
  padding: 4px 8px;
  border-radius: 8px;
  font-size: 12px;
}
.part-row:hover { background: var(--mp-hover); }
.part-row.selected { background: var(--mp-accent-soft); }
.part-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
  border: none;
  background: transparent;
  padding: 5px 0;
  font-size: inherit;
}
.part-title[aria-pressed=true], .part-title:hover { color: var(--mp-accent); }
time { color: var(--mp-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
p { margin: 6px 0; color: var(--mp-dim); }
[role=alert] { color: var(--mp-danger); }

.vs-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.vs-item-actions button {
  padding: 4px 9px;
  white-space: nowrap;
  font-size: 11.5px;
  border-radius: 8px;
}

.vs-item-actions button.vs-play {
  border-color: transparent;
  background: var(--mp-accent);
  color: var(--mp-on-accent);
  font-weight: 600;
}

.vs-item-actions button.vs-play:hover {
  border-color: transparent;
  background: color-mix(in srgb, var(--mp-accent) 88%, var(--mp-text));
}

.compact .vs-item-actions, .part-row .vs-item-actions { gap: 4px; }
.compact .vs-item-actions button, .part-row .vs-item-actions button { padding: 4px 6px; }
.part-row .vs-item-actions { margin-top: 0; }

@container (max-width: 480px) {
  .part-row { grid-template-columns: auto minmax(0, 1fr) auto; }
  .part-row .vs-item-actions { grid-area: 2 / 1 / 3 / -1; }
}
</style>
