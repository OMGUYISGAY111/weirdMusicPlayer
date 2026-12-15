<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { usePlaylistStore } from '@/stores/playlist'

/**
 * 「导出播放列表」对话框：勾选想导出的列表（默认全选），确认后只把勾中的写进文件。
 *
 * 文件格式不变（还是整库 JSON，只是 playlists 里少了没勾的），导入那边照常按列表合并，
 * 所以老版本的播放器 / 之前导出的文件都能继续用。配色只用 --mp-* 令牌。
 */
defineProps<{ embedded?: boolean }>()
const emit = defineEmits<{
  /** 取消 / 关闭（点遮罩、Esc、✕ 都走这里） */
  close: []
  /** 导出成功，参数是给侧边栏提示行看的一句话 */
  exported: [message: string]
}>()

const playlist = usePlaylistStore()

const card = ref<HTMLElement | null>(null)
const selected = ref<ReadonlySet<string>>(new Set(playlist.playlists.map((record) => record.id)))
const busy = ref(false)
const error = ref('')

const all = computed(() => playlist.playlists)
const chosen = computed(() => all.value.filter((record) => selected.value.has(record.id)))
const allChosen = computed(() => all.value.length > 0 && chosen.value.length === all.value.length)
const chosenItems = computed(() => chosen.value.reduce((sum, record) => sum + record.items.length, 0))

function toggle(id: string): void {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function toggleAll(): void {
  selected.value = allChosen.value ? new Set() : new Set(all.value.map((record) => record.id))
}

async function confirm(): Promise<void> {
  if (busy.value || !chosen.value.length) return
  busy.value = true
  error.value = ''
  try {
    const result = await playlist.exportToFile(chosen.value.map((record) => record.id))
    if (!result.ok) {
      // message 为空 = 用户在系统保存框点了取消，不算错误
      if (result.message) error.value = result.message
      return
    }
    emit('exported', result.message)
  } finally {
    busy.value = false
  }
}

function close(): void {
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  close()
}

let previousFocus: HTMLElement | null = null

onMounted(() => {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  window.addEventListener('keydown', onKeydown)
  void nextTick(() => card.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  previousFocus?.focus()
})
</script>

<template>
  <Teleport to="body" :disabled="embedded">
    <div class="export-layer" @pointerdown.self="close" @keydown.esc.stop.prevent="close">
      <section
        ref="card"
        class="export-card" data-desktop-dialog
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        tabindex="-1"
      >
        <header class="export-head">
          <div>
            <h2 id="export-title">导出播放列表</h2>
            <p>勾选要写进文件的列表，没勾的不会导出；文件格式和以前一样，导入时按列表合并。</p>
          </div>
          <button type="button" class="export-close" aria-label="关闭导出" title="关闭" @click="close">✕</button>
        </header>

        <div class="export-tools">
          <button type="button" @click="toggleAll">{{ allChosen ? '全不选' : '全选' }}</button>
          <span class="export-count">
            已选 {{ chosen.length }} / {{ all.length }} 个列表 · {{ chosenItems }} 首
          </span>
        </div>

        <ul class="export-list">
          <li v-for="record in all" :key="record.id">
            <label class="export-row" :class="{ 'is-on': selected.has(record.id) }">
              <input
                type="checkbox"
                :checked="selected.has(record.id)"
                :aria-label="`导出「${record.name}」`"
                @change="toggle(record.id)"
              />
              <span class="export-name" :title="record.name">{{ record.name }}</span>
              <span class="export-items">{{ record.items.length }} 首</span>
            </label>
          </li>
        </ul>

        <p v-if="error" class="export-error" role="alert">{{ error }}</p>

        <footer class="export-foot">
          <button type="button" @click="close">取消</button>
          <button type="button" class="primary" :disabled="busy || !chosen.length" @click="confirm">
            {{ busy ? '正在导出…' : `导出所选（${chosen.length} 个）` }}
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.export-layer {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 20px;
  background: color-mix(in srgb, var(--mp-text) 42%, transparent);
}

.export-card {
  display: flex;
  flex-direction: column;
  width: min(520px, calc(100vw - 40px));
  max-height: min(82vh, 640px);
  overflow: hidden;
  border: 1px solid var(--mp-border);
  border-radius: 16px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  outline: none;
}

.export-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px 10px;
}

.export-head h2 {
  margin: 0;
  font-size: 18px;
  letter-spacing: 0.2px;
}

.export-head p {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mp-dim);
}

.export-close {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  padding: 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  line-height: 1;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-dim);
}

.export-close:hover {
  border-color: var(--mp-border);
  background: var(--mp-track);
  color: var(--mp-text);
}

.export-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 22px 8px;
}

.export-tools button {
  padding: 4px 10px;
  font-size: 12px;
}

.export-count {
  font-size: 11.5px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

/* 列表自己滚动，标题和底部按钮始终可见 */
.export-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0 16px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.export-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 8px;
  border-radius: 8px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.12s ease;
}

.export-row:hover {
  background: var(--mp-hover);
}

.export-row.is-on {
  background: var(--mp-accent-soft);
}

.export-row input {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--mp-accent);
  cursor: pointer;
}

.export-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-items {
  flex: 0 0 auto;
  font-size: 11.5px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

.export-error {
  margin: 0 22px 6px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--mp-danger);
  overflow-wrap: anywhere;
}

.export-foot {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 12px 22px 18px;
  border-top: 1px solid var(--mp-border);
}

.export-foot button {
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 10px;
}
</style>
