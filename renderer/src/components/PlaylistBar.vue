<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { PlaylistRecord } from '@/playlist/library'

/**
 * 播放列表栏：切换 / 新建 / 重命名 / 删除 / 导入 / 导出，以及「用这个列表覆盖 / 追加播放队列」。
 * 只负责交互和展示，数据与副作用都在 store 里，配色只用 --mp-* 令牌。
 */
const props = defineProps<{
  playlists: readonly PlaylistRecord[]
  activeId: string
  /** 播放队列对应的列表 id（切换选中不会改它） */
  playerId?: string
  /** 播放队列正在解析音频 */
  busy?: boolean
  /** 导入 / 导出进行中 */
  transferBusy?: boolean
}>()

const emit = defineEmits<{
  select: [id: string]
  create: []
  rename: [id: string, name: string]
  remove: [id: string]
  import: []
  export: []
  /** 用某个列表覆盖播放队列（并开始播放） */
  replaceQueue: [id: string]
  /** 把某个列表追加到播放队列末尾 */
  appendQueue: [id: string]
}>()

/** 菜单宽度，和 CSS 里的 .queue-menu 保持一致（用来判断往哪边展开） */
const MENU_WIDTH = 248

const editingId = ref('')
const deletingId = ref('')
const menuId = ref('')
/** 菜单在列表标签左边还是右边展开：靠右的标签往左弹，避免顶出可视区 */
const menuAlign = ref<'left' | 'right'>('left')
const draft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

function setNameInput(el: unknown): void {
  nameInput.value = el instanceof HTMLInputElement ? el : null
}

/** 点标签切换选中列表：顺手把队列菜单收掉 */
function selectTab(id: string): void {
  menuId.value = ''
  emit('select', id)
}

function toggleMenu(id: string, event: MouseEvent): void {
  if (menuId.value === id) {
    menuId.value = ''
    return
  }
  editingId.value = ''
  deletingId.value = ''
  const button = event.currentTarget as HTMLElement | null
  const rect = button?.getBoundingClientRect()
  menuAlign.value = rect && rect.left + MENU_WIDTH > window.innerWidth - 24 ? 'right' : 'left'
  menuId.value = id
}

function pickMenu(action: 'replace' | 'append'): void {
  const id = menuId.value
  menuId.value = ''
  if (!id) return
  if (action === 'replace') emit('replaceQueue', id)
  else emit('appendQueue', id)
}

async function startRename(id: string): Promise<void> {
  const record = props.playlists.find((playlist) => playlist.id === id)
  if (!record) return
  deletingId.value = ''
  menuId.value = ''
  editingId.value = id
  draft.value = record.name
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

function commitRename(): void {
  if (!editingId.value) return
  const id = editingId.value
  const name = draft.value.trim()
  editingId.value = ''
  if (!name) return
  if (name !== props.playlists.find((playlist) => playlist.id === id)?.name) emit('rename', id, name)
}

function cancelRename(): void {
  editingId.value = ''
}

function askDelete(id: string): void {
  editingId.value = ''
  menuId.value = ''
  deletingId.value = id
}

function confirmDelete(): void {
  const id = deletingId.value
  deletingId.value = ''
  if (id) emit('remove', id)
}

function cancelDelete(): void {
  deletingId.value = ''
}

function onWindowPointerDown(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  // 点别处时收起删除确认，避免误删按钮一直挂着
  if (deletingId.value && !target.closest('.tab-shell')) deletingId.value = ''
  // 队列菜单：点它自己那一格（含菜单本身）以外的地方就收起
  if (menuId.value && !target.closest('.tab-shell.has-menu')) menuId.value = ''
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  menuId.value = ''
  deletingId.value = ''
}

onMounted(() => {
  document.addEventListener('pointerdown', onWindowPointerDown, true)
  document.addEventListener('keydown', onWindowKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onWindowPointerDown, true)
  document.removeEventListener('keydown', onWindowKeydown)
})
</script>

<template>
  <section class="library" aria-label="我的播放列表">
    <div class="tabs">
      <div
        v-for="playlist in playlists"
        :key="playlist.id"
        class="tab-shell"
        :class="{
          current: playlist.id === activeId,
          deleting: playlist.id === deletingId,
          'has-menu': playlist.id === menuId,
        }"
      >
        <template v-if="editingId === playlist.id">
          <input
            :ref="setNameInput"
            v-model="draft"
            class="rename-input"
            maxlength="40"
            aria-label="播放列表名称"
            @keyup.enter="commitRename"
            @keyup.esc="cancelRename"
            @blur="commitRename"
          />
        </template>

        <template v-else-if="deletingId === playlist.id">
          <span class="confirm-text">删除「{{ playlist.name }}」？</span>
          <button type="button" class="mini danger" @click="confirmDelete">删除</button>
          <button type="button" class="mini" @click="cancelDelete">取消</button>
        </template>

        <template v-else>
          <button
            type="button"
            class="tab"
            :aria-current="playlist.id === activeId ? 'true' : undefined"
            :title="playlist.name"
            @click="selectTab(playlist.id)"
          >
            <span
              v-if="playlist.id === playerId"
              class="tab-queue"
              :class="{ busy }"
              :title="busy ? '正在解析音频' : '当前播放队列'"
              aria-label="当前播放队列"
            >{{ busy ? '·' : '♪' }}</span>
            <span class="tab-name">{{ playlist.name }}</span>
            <span class="tab-count">{{ playlist.items.length }}</span>
          </button>
          <button
            type="button"
            class="icon menu-trigger"
            aria-haspopup="menu"
            :aria-expanded="playlist.id === menuId ? 'true' : 'false'"
            :aria-label="`「${playlist.name}」的播放队列操作`"
            title="播放队列操作（覆盖 / 追加）"
            @click="toggleMenu(playlist.id, $event)"
          >⋯</button>
          <button
            v-if="playlist.id === activeId"
            type="button"
            class="icon"
            aria-label="重命名列表"
            title="重命名列表"
            @click="startRename(playlist.id)"
          >✎</button>
          <button
            v-if="playlist.id === activeId && playlists.length > 1"
            type="button"
            class="icon"
            aria-label="删除列表"
            title="删除列表"
            @click="askDelete(playlist.id)"
          >✕</button>

          <div
            v-if="playlist.id === menuId"
            class="queue-menu"
            :class="{ 'is-right': menuAlign === 'right' }"
            role="menu"
            :aria-label="`「${playlist.name}」的播放队列操作`"
          >
            <p class="queue-menu-note">
              {{ playlist.items.length }} 首
              <span v-if="playlist.id === playerId" class="queue-menu-tag">当前播放队列</span>
            </p>
            <button
              type="button"
              role="menuitem"
              class="queue-menu-item"
              :disabled="!playlist.items.length"
              @click="pickMenu('replace')"
            >
              <strong>覆盖播放队列</strong>
              <small>播放器换用这个列表，并从它记住的那首开始播</small>
            </button>
            <button
              type="button"
              role="menuitem"
              class="queue-menu-item"
              :disabled="!playlist.items.length"
              @click="pickMenu('append')"
            >
              <strong>追加到播放队列</strong>
              <small>接在当前队列末尾；重复的移到新位置，不打断播放</small>
            </button>
          </div>
        </template>
      </div>

      <button type="button" class="add" @click="emit('create')">＋ 新建列表</button>
    </div>

    <div class="actions">
      <button type="button" :disabled="transferBusy" @click="emit('import')">导入</button>
      <button type="button" :disabled="transferBusy" @click="emit('export')">导出</button>
    </div>
  </section>
</template>

<style scoped>
.library {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid var(--mp-border);
  border-radius: 14px;
  background: var(--mp-panel);
}

.tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.tab-shell {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 4px 2px 2px;
  border-radius: 10px;
  border: 1px solid transparent;
}

.tab-shell.current {
  border-color: var(--mp-border);
  background: var(--mp-accent-soft);
}

.tab-shell.deleting {
  gap: 6px;
  border-color: color-mix(in srgb, var(--mp-danger) 45%, transparent);
  background: color-mix(in srgb, var(--mp-danger) 10%, transparent);
}

.tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  padding: 5px 10px;
  font-size: 12.5px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-dim);
}

.tab:hover {
  background: var(--mp-hover);
  color: var(--mp-text);
  border-color: transparent;
  transform: none;
}

.tab-shell.current .tab {
  color: var(--mp-text);
  font-weight: 600;
}

.tab-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-count {
  font-size: 11px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

/* 播放队列标记：切换选中列表不会影响它 */
.tab-queue {
  color: var(--mp-accent);
  font-size: 11px;
  line-height: 1;
}

.tab-queue.busy {
  color: var(--mp-warn);
  animation: tab-queue-pulse 1s ease-in-out infinite;
}

@keyframes tab-queue-pulse {
  50% { opacity: 0.35; }
}

.icon {
  width: 22px;
  height: 22px;
  padding: 0;
  display: grid;
  place-items: center;
  font-size: 11px;
  line-height: 1;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mp-dim);
}

.icon:hover {
  background: var(--mp-track);
  color: var(--mp-text);
  border-color: transparent;
  transform: none;
}

/* 队列菜单的入口：平时淡一点，鼠标 / 键盘进到这一格才提亮 */
.menu-trigger {
  font-size: 14px;
  opacity: 0.5;
  transition: opacity 0.12s ease, background 0.12s ease;
}

.tab-shell:hover .menu-trigger,
.tab-shell.has-menu .menu-trigger,
.menu-trigger:focus-visible {
  opacity: 1;
}

.menu-trigger[aria-expanded='true'] {
  background: var(--mp-accent-soft);
  color: var(--mp-accent);
}

/* 覆盖 / 追加播放队列：贴在标签下面展开（靠右的标签往左弹） */
.queue-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  /* 与脚本里的 MENU_WIDTH 保持一致 */
  width: 248px;
  max-width: calc(100vw - 32px);
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border: 1px solid var(--mp-border);
  border-radius: 12px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  text-align: left;
}

.queue-menu.is-right {
  left: auto;
  right: 0;
}

.queue-menu-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 4px 4px;
  font-size: 11px;
  color: var(--mp-dim);
}

.queue-menu-tag {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--mp-accent-soft);
  color: var(--mp-accent);
  font-size: 10.5px;
}

.queue-menu-item {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  text-align: left;
}

.queue-menu-item:hover:not(:disabled) {
  background: var(--mp-hover);
  border-color: transparent;
  transform: none;
}

.queue-menu-item strong {
  font-size: 12.5px;
  font-weight: 600;
}

.queue-menu-item small {
  font-size: 11px;
  line-height: 1.35;
  color: var(--mp-dim);
  white-space: normal;
}

.queue-menu-item:disabled {
  opacity: 0.45;
  transform: none;
}

.add {
  padding: 5px 10px;
  font-size: 12.5px;
  border-radius: 8px;
  border: 1px dashed var(--mp-border);
  background: transparent;
  color: var(--mp-dim);
}

.add:hover {
  border-color: var(--mp-accent);
  color: var(--mp-accent);
  background: transparent;
}

.rename-input {
  width: 160px;
  padding: 4px 8px;
  font-size: 12.5px;
  border-radius: 8px;
}

.confirm-text {
  font-size: 12px;
  color: var(--mp-danger);
  white-space: nowrap;
}

.mini {
  padding: 3px 8px;
  font-size: 11.5px;
  border-radius: 6px;
}

.mini.danger {
  color: var(--mp-danger);
  border-color: color-mix(in srgb, var(--mp-danger) 45%, transparent);
}

.mini.danger:hover {
  background: color-mix(in srgb, var(--mp-danger) 12%, transparent);
  border-color: var(--mp-danger);
}

.actions {
  display: flex;
  gap: 6px;
}

.actions button {
  padding: 5px 12px;
  font-size: 12.5px;
  border-radius: 8px;
}
</style>
