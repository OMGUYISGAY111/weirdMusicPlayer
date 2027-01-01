<script setup lang="ts">
import { nextTick, ref, shallowRef, watch } from 'vue'
import type { MediaSearchItem } from '@/bridge/host'
import type { PlaylistOption } from '@/playlist/library'

const props = defineProps<{ playlists: readonly PlaylistOption[]; compact?: boolean }>()
const emit = defineEmits<{ add: [items: MediaSearchItem[], playlistId: string | null] }>()

const addMenu = shallowRef<{ items: MediaSearchItem[]; trigger: HTMLElement } | null>(null)
const addMenuEl = ref<HTMLElement | null>(null)
const addMenuStyle = ref<{ left: string; top: string; visibility: 'hidden' | 'visible' }>({
  left: '0px',
  top: '0px',
  visibility: 'hidden',
})

async function open(item: MediaSearchItem | MediaSearchItem[], event: MouseEvent): Promise<void> {
  const items = Array.isArray(item) ? item : [item]
  if (!items.length) return
  const trigger = event.currentTarget
  if (!(trigger instanceof HTMLElement)) return
  if (addMenu.value?.trigger === trigger) {
    addMenu.value = null
    return
  }
  const anchor = trigger.getBoundingClientRect()
  addMenuStyle.value = { left: `${Math.round(anchor.left)}px`, top: `${Math.round(anchor.bottom + 6)}px`, visibility: 'hidden' }
  addMenu.value = { items, trigger }
  await nextTick()
  const box = addMenuEl.value?.getBoundingClientRect()
  if (!box || addMenu.value?.trigger !== trigger) return
  const left = Math.min(Math.max(8, anchor.left), Math.max(8, window.innerWidth - box.width - 8))
  const below = anchor.bottom + 6
  const above = anchor.top - box.height - 6
  const edge = window.innerHeight - box.height - 8
  const top = Math.max(8, below > edge && above >= 8 ? above : Math.min(below, edge))
  addMenuStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, visibility: 'visible' }
  await nextTick()
  addMenuEl.value?.querySelector('button')?.focus({ preventScroll: true })
}

function chooseTarget(playlistId: string | null): void {
  const current = addMenu.value
  if (!current) return
  current.trigger.focus({ preventScroll: true })
  addMenu.value = null
  if (current.trigger.isConnected && (playlistId === null || props.playlists.some(p => p.id === playlistId))) {
    emit('add', current.items, playlistId)
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!addMenu.value) return
  const target = event.target
  if (target instanceof Node && addMenuEl.value?.contains(target)) return
  if (target instanceof Node && addMenu.value.trigger.contains(target)) return
  addMenu.value = null
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.isComposing || !addMenu.value) return
  event.preventDefault()
  addMenu.value.trigger.focus({ preventScroll: true })
  addMenu.value = null
}

/** 页面滚动 / 缩放后锚点会跑偏，直接收起浮层 */
function onViewportChange(event: Event): void {
  if (event.target instanceof Node && addMenuEl.value?.contains(event.target)) return
  if (addMenu.value) addMenu.value = null
}

watch(addMenu, (current, _, cleanup) => {
  if (!current) return
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  document.addEventListener('pointerdown', onDocumentPointerDown, options)
  document.addEventListener('keydown', onDocumentKeydown, options)
  document.addEventListener('scroll', onViewportChange, options)
  window.addEventListener('resize', onViewportChange, options)
  cleanup(() => controller.abort())
})

defineExpose({ open })
</script>

<template>
  <!-- 公共面板内保留父子关系。皮肤列表跳出裁切容器，仍在桌面窗口测量的播放条内。 -->
  <Teleport v-if="addMenu" :to="addMenu.trigger.closest('.queue-dock') ?? 'body'" :disabled="compact">
    <div
      ref="addMenuEl"
      data-desktop-surface
      class="add-menu"
      :style="addMenuStyle"
      role="menu"
      aria-label="选择播放列表"
    >
      <p class="add-menu-title">{{ addMenu.items.length > 1 ? '将 ' + addMenu.items.length + ' 首加入播放列表' : '加入播放列表' }}</p>
      <button
        v-for="option in playlists"
        :key="option.id"
        type="button"
        role="menuitem"
        class="add-menu-item"
        @click="chooseTarget(option.id)"
      >
        <span class="add-menu-name" :title="option.name">{{ option.name }}</span>
        <span class="add-menu-meta">{{ option.count }} 首<template v-if="option.active"> · 选中</template></span>
      </button>
      <p v-if="!playlists.length" class="add-menu-empty">还没有播放列表</p>
      <button type="button" role="menuitem" class="add-menu-item add-menu-new" @click="chooseTarget(null)">
        ＋ 新建列表并加入
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
/* 「加入列表」浮层：跟着按钮定位，超出屏幕时自动收进来 */
.add-menu {
  position: fixed;
  pointer-events: auto;
  z-index: 70;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: min(200px, 100vw - 16px);
  max-width: min(280px, 100vw - 16px);
  max-height: min(360px, 70vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  border: 1px solid var(--mp-border);
  border-radius: 12px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
}

.add-menu-title {
  margin: 2px 8px 4px;
  font-size: 11.5px;
  color: var(--mp-dim);
}

.add-menu-item {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 7px 10px;
  font-size: 12.5px;
  text-align: left;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-text);
}

.add-menu-item:hover {
  background: var(--mp-hover);
  border-color: transparent;
  transform: none;
}

.add-menu-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.add-menu-meta {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

.add-menu-new {
  justify-content: flex-start;
  color: var(--mp-accent);
  border-top: 1px solid var(--mp-border);
  border-radius: 0 0 8px 8px;
  margin-top: 2px;
  padding-top: 8px;
}

.add-menu-empty {
  margin: 4px 8px 6px;
  font-size: 11.5px;
  color: var(--mp-dim);
}
</style>
