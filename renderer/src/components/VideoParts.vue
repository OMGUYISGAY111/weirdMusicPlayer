<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatDuration } from '@/lib/format'
import { findSourceInfo } from '@/search/sources'
import { useSearchStore, type SearchHit } from '@/stores/search'

const props = defineProps<{ item: SearchHit }>()
const search = useSearchStore()
const expanded = ref(false)
const parts = computed(() => findSourceInfo(props.item.source)?.parts)
const page = computed(() => parts.value?.number(new URL(props.item.url)))
const count = computed(() => props.item.parts?.length ?? props.item.partCount)
const list = ref<HTMLElement>()
// 长合集重新展开时从当前分 P 附近开始，不挪动外层搜索结果。
watch(list, el => {
  const current = el?.querySelector<HTMLElement>('[aria-pressed=true]')
  if (el && current) el.scrollTop = current.offsetTop - (el.clientHeight - current.offsetHeight) / 2
}, { flush: 'post' })

function toggle() {
  expanded.value = !expanded.value
  if (expanded.value) void search.loadParts(props.item)
}
</script>

<template>
  <div v-if="parts && (expanded || (!item.parts && count !== 1) || item.parts?.length)" class="parts">
    <button type="button" class="parts-toggle" :aria-expanded="expanded" @click="toggle">
      {{ expanded ? '收起分 P' : '选分 P' }}<span v-if="count"> · {{ page }}/{{ count }}</span>
      <span aria-hidden="true">{{ expanded ? ' ▴' : ' ▾' }}</span>
    </button>
    <template v-if="expanded">
      <p v-if="item.loadingParts" role="status">正在读取分 P…</p>
      <p v-else-if="item.partsError" role="alert">{{ item.partsError }}
        <button type="button" @click="search.loadParts(item)">重试</button>
      </p>
      <p v-else-if="!item.parts?.length" role="status">这个视频只有 1 P</p>
      <div v-else ref="list" class="parts-list" role="group" aria-label="选择分 P">
        <button v-for="part in item.parts" :key="part.page" type="button"
          :aria-pressed="page === part.page" :title="part.title"
          @click="search.selectPart(item, part); expanded = false">
          <span>{{ part.title }}</span><time>{{ formatDuration(part.duration) }}</time>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.parts { min-width: 0; font-size: 12px; }
button { font-size: inherit; padding: 4px 8px; border-radius: 7px; }
.parts-toggle { color: var(--mp-accent); background: var(--mp-accent-soft); border-color: transparent; }
.parts-list { position: relative; margin-top: 4px; max-height: 175px; overflow-y: auto; overscroll-behavior: contain; }
.parts-list button { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; text-align: left; padding-block: 7px; }
.parts-list button[aria-pressed=true] { color: var(--mp-accent); background: var(--mp-accent-soft); }
.parts-list span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
time { margin-left: auto; color: var(--mp-dim); font-variant-numeric: tabular-nums; }
p { margin: 6px 0; color: var(--mp-dim); }
[role=alert] { color: var(--mp-danger); }
</style>
