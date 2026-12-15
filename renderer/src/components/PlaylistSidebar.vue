<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePlaylistStore } from '@/stores/playlist'
import { statusView } from '@/playlist/presentation'
import ExportPlaylistsDialog from './ExportPlaylistsDialog.vue'

/**
 * 左侧「我的歌单」侧边栏（搜索页 / 歌单详情页共用）：
 *
 *   - 竖排列表，点一项就进 `/playlist/:id` 的独立页面看这份歌单；
 *   - 每项右侧的 `⋯` 是播放队列操作：覆盖 / 追加（菜单 teleport 到 body，不会被侧边栏裁掉）；
 *   - 底部是新建、导入、导出，结果写在下面的提示行里。
 *
 * 只读 store + 调 store 的公开方法，配色只用 --mp-* 令牌。
 */
const props = defineProps<{ embedded?: boolean }>()
const playlist = usePlaylistStore()
const route = useRoute()
const router = useRouter()

const note = ref('')
const menuId = ref('')
const menuStyle = ref<Record<string, string>>({})
const menuEl = ref<HTMLElement | null>(null)
const sideEl = ref<HTMLElement | null>(null)
const transferBusy = ref(false)
/** 「导出」先弹选择框：勾哪些列表才导哪些 */
const exportOpen = ref(false)

const currentId = computed(() => props.embedded ? playlist.activeId
  : route.name === 'playlist' ? String(route.params.id ?? '') : '')

function selectList(id: string, event: MouseEvent): void {
  if (!props.embedded) return
  event.preventDefault()
  playlist.activate(id)
}
/** 队列状态的展示来自 presentation.ts；只有「正在解析」时把 ♪ 换成 · */
const queueView = computed(() => statusView(playlist.state))
const busy = computed(() => queueView.value.resolving)

function track(id: string): { name: string; count: number } {
  const record = playlist.playlists.find((item) => item.id === id)
  return { name: record?.name ?? '列表', count: record?.items.length ?? 0 }
}

/* ---------- 队列菜单 ---------- */

async function toggleMenu(id: string, event: MouseEvent): Promise<void> {
  if (menuId.value === id) {
    menuId.value = ''
    return
  }
  const button = event.currentTarget as HTMLElement | null
  const rect = button?.getBoundingClientRect()
  menuStyle.value = { left: '0px', top: '0px', visibility: 'hidden' }
  menuId.value = id
  await nextTick()
  const box = menuEl.value?.getBoundingClientRect()
  const width = box?.width ?? 232
  const height = box?.height ?? 150
  const anchor = rect ?? { right: 8, top: 8 }
  // 从侧边栏右沿之外展开，别压住侧边栏自己的边框
  const sideRight = sideEl.value?.getBoundingClientRect().right ?? 0
  const left = Math.min(Math.max(anchor.right + 8, sideRight + 8), window.innerWidth - width - 8)
  const top = Math.min(Math.max(8, anchor.top - 6), window.innerHeight - height - 8)
  menuStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, visibility: 'visible' }
}

async function pickMenu(action: 'replace' | 'append' | 'export'): Promise<void> {
  const id = menuId.value
  menuId.value = ''
  if (!id) return
  const target = track(id)
  if (action === 'export') {
    if (transferBusy.value) return
    transferBusy.value = true
    note.value = `正在导出「${target.name}」…`
    try {
      // 单份导出不用再弹勾选框，直接走 store；取消保存框时 message 为空，顺手清掉提示
      const result = await playlist.exportToFile([id])
      note.value = result.message
    } finally {
      transferBusy.value = false
    }
    return
  }
  if (action === 'append') {
    note.value = playlist.appendToQueue(id).message
    return
  }
  note.value = '正在切换播放队列…'
  const result = await playlist.replaceQueueAndPlay(id)
  note.value = result.message || `播放队列已换成「${target.name}」`
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!menuId.value) return
  const target = event.target
  if (target instanceof Node && menuEl.value?.contains(target)) return
  if (target instanceof Element && sideEl.value?.contains(target) && target.closest('.side-menu-btn')) return
  menuId.value = ''
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !menuId.value || event.isComposing) return
  event.preventDefault()
  sideEl.value?.querySelector<HTMLButtonElement>('.side-menu-btn[aria-expanded="true"]')?.focus()
  menuId.value = ''
}

/** 窗口尺寸变了，锚点会跑偏，直接收起 */
function onResize(): void {
  menuId.value = ''
}

// 换页面时把菜单收起，提示也清掉（避免「已新建 / 已追加」这类话挂在另一个歌单下面）
watch(() => route.fullPath, () => {
  menuId.value = ''
  note.value = ''
})

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown, true)
  window.removeEventListener('resize', onResize)
})

/* ---------- 新建 / 导入 / 导出 ---------- */

function onCreate(): void {
  const id = playlist.create()
  note.value = `已新建「${track(id).name}」`
  // 已经在看某个歌单时，新建后直接进新歌单；在搜索页则留在搜索页，免得丢结果
  if (!props.embedded && route.name === 'playlist') void router.push({ name: 'playlist', params: { id } })
}

async function onImport(): Promise<void> {
  if (transferBusy.value) return
  transferBusy.value = true
  note.value = ''
  try {
    const result = await playlist.importFromFile()
    if (result.message) note.value = result.message
  } finally {
    transferBusy.value = false
  }
}

function onExport(): void {
  if (transferBusy.value) return
  note.value = ''
  exportOpen.value = true
}

/** 导出对话框选完并写盘成功：收起对话框，把结果写到提示行 */
function onExported(message: string): void {
  exportOpen.value = false
  if (message) note.value = message
}
</script>

<template>
  <aside ref="sideEl" class="side" :class="{ embedded }" aria-label="我的歌单">
    <nav v-if="!embedded" class="side-nav">
      <RouterLink :to="{ name: 'search' }" exact-active-class="is-current">搜索音乐</RouterLink>
    </nav>

    <p v-if="!embedded" class="side-title">我的歌单 <span>{{ playlist.playlists.length }}</span></p>

    <ul class="side-list">
      <li v-for="record in playlist.playlists" :key="record.id" class="side-row" :class="{ current: record.id === currentId }">
        <component
          :is="embedded ? 'button' : 'RouterLink'"
          class="side-link"
          v-bind="embedded ? { type: 'button' } : { to: { name: 'playlist', params: { id: record.id } } }"
          @click="selectList(record.id, $event)"
          :title="record.name"
          :aria-current="record.id === currentId ? 'page' : undefined"
        >
          <span
            v-if="record.id === playlist.playerListId"
            class="side-queue"
            :class="{ busy }"
            :title="busy ? queueView.label : '播放队列是从这份歌单载入的'"
            aria-label="播放队列来源"
          >{{ busy ? '·' : '♪' }}</span>
          <span class="side-name">{{ record.name }}</span>
          <span class="side-count">{{ record.items.length }}</span>
        </component>
        <button
          type="button"
          class="side-menu-btn"
          aria-haspopup="menu"
          :aria-expanded="record.id === menuId ? 'true' : 'false'"
          :aria-label="`「${record.name}」的操作（播放队列 / 导出）`"
          title="操作：覆盖 / 追加播放队列、导出这个列表"
          @click="toggleMenu(record.id, $event)"
        >⋯</button>
      </li>
    </ul>

    <div class="side-foot">
      <button type="button" class="side-add" @click="onCreate">＋ 新建列表</button>
      <div class="side-transfer">
        <button type="button" :disabled="transferBusy" @click="onImport">导入</button>
        <button type="button" :disabled="transferBusy" @click="onExport">导出</button>
      </div>
      <p v-if="playlist.storageError" class="side-note danger">{{ playlist.storageError }}</p>
      <p v-if="note" class="side-note" role="status">{{ note }}</p>
    </div>
  </aside>

  <!-- 播放队列操作菜单：跟按钮定位，超出窗口时自动收进来 -->
  <Teleport to="body" :disabled="embedded">
    <div v-if="menuId" ref="menuEl" class="side-menu" data-desktop-surface :style="menuStyle" role="menu" aria-label="列表操作">
      <p class="side-menu-note">
        {{ track(menuId).count }} 首
        <span v-if="menuId === playlist.playerListId" class="side-menu-tag">队列来源</span>
      </p>
      <button type="button" role="menuitem" class="side-menu-item" :disabled="!track(menuId).count" @click="pickMenu('replace')">
        <strong>覆盖播放队列</strong>
        <small>播放器换用这个列表，并从它记住的那首开始播</small>
      </button>
      <button type="button" role="menuitem" class="side-menu-item" :disabled="!track(menuId).count" @click="pickMenu('append')">
        <strong>追加到播放队列</strong>
        <small>接在当前队列末尾；重复的移到新位置，不打断播放</small>
      </button>
      <span class="side-menu-sep" aria-hidden="true" />
      <button type="button" role="menuitem" class="side-menu-item" :disabled="transferBusy" @click="pickMenu('export')">
        <strong>导出「{{ track(menuId).name }}」</strong>
        <small>导入时按列表合并</small>
      </button>
    </div>
  </Teleport>
  <!-- 导出：先勾要导哪几份列表，再走宿主保存框 -->
  <ExportPlaylistsDialog
    v-if="exportOpen" :embedded="embedded"
    @close="exportOpen = false"
    @exported="onExported"
  />
</template>

<style scoped>
.side {
  /* 外壳网格的第一列（App.vue），自己一列一滚，不跟着内容区动 */
  height: 100%;
  min-height: 0;
  overflow: hidden;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 12px 16px;
  background: var(--mp-bg);
  border-right: 1px solid var(--mp-border);
  user-select: none;
}

.side-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 4px 4px;
  font-size: 12.5px;
}

.side-nav a {
  color: var(--mp-dim);
  text-decoration: none;
}

.side-nav a:hover,
.side-nav a.is-current {
  color: var(--mp-accent);
}

.side-title {
  margin: 0;
  padding: 0 4px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.4px;
  color: var(--mp-dim);
}

.side-title span {
  margin-left: 4px;
  font-weight: normal;
  font-variant-numeric: tabular-nums;
}

/* 竖排歌单：一行一个卡片，最多占满剩余高度，超出自己滚动 */
.side-list {
  flex: 1 1 auto;
  min-height: 0;
  list-style: none;
  margin: 0;
  padding: 0 2px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.side-list::-webkit-scrollbar {
  width: 6px;
}

.side-list::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: color-mix(in srgb, var(--mp-text) 18%, transparent);
}

.side-row {
  display: flex;
  align-items: center;
  gap: 2px;
  border: 1px solid var(--mp-border);
  border-radius: 12px;
  background: var(--mp-bg);
  transition: border-color 0.12s ease, background 0.12s ease;
}

.side-row:hover {
  background: var(--mp-hover);
  border-color: color-mix(in srgb, var(--mp-accent) 40%, var(--mp-border));
}

.side-row.current {
  background: var(--mp-accent-soft);
  border-color: color-mix(in srgb, var(--mp-accent) 45%, transparent);
}

.side-link {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 11px 4px 11px 11px;
  color: var(--mp-text);
  text-decoration: none;
  font-size: 13px;
}

.side-row.current .side-link {
  font-weight: 600;
}

.side.embedded { padding: 4px 12px 2px 0; gap: 8px; min-width: 0; overflow-y: auto; }
.embedded .side-link { text-align: left; padding: 9px 0 9px 8px; border: 0; background: transparent; transform: none; }
.embedded .side-list { min-height: 58px; gap: 6px; }
.embedded .side-foot { padding: 0 2px; }
.embedded .side-note { max-height: 60px; overflow: auto; }
.embedded .side-transfer button { white-space: nowrap; }

.side-queue {
  flex: 0 0 auto;
  font-size: 11px;
  line-height: 1;
  color: var(--mp-accent);
}

.side-queue.busy {
  color: var(--mp-warn);
  animation: side-queue-pulse 1s ease-in-out infinite;
}

@keyframes side-queue-pulse {
  50% {
    opacity: 0.35;
  }
}

.side-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side-count {
  flex: 0 0 auto;
  font-size: 11.5px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

.side-menu-btn {
  flex: 0 0 auto;
  width: 24px;
  height: 26px;
  margin-right: 6px;
  padding: 0;
  display: grid;
  place-items: center;
  font-size: 14px;
  line-height: 1;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mp-dim);
  opacity: 0.55;
}

.side-row:hover .side-menu-btn,
.side-menu-btn:focus-visible,
.side-menu-btn[aria-expanded='true'] {
  opacity: 1;
}

.side-menu-btn:hover {
  background: var(--mp-track);
  color: var(--mp-text);
  border-color: transparent;
  transform: none;
}

.side-foot {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px 4px 0;
}

.side-add {
  padding: 9px 10px;
  font-size: 12.5px;
  border-radius: 10px;
  border: 1px dashed var(--mp-border);
  background: transparent;
  color: var(--mp-dim);
}

.side-add:hover {
  border-color: var(--mp-accent);
  color: var(--mp-accent);
  background: transparent;
}

.side-transfer {
  display: flex;
  gap: 8px;
}

.side-transfer button {
  flex: 1 1 0;
  padding: 7px 8px;
  font-size: 12px;
  border-radius: 9px;
}

.side-note {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--mp-dim);
  overflow-wrap: anywhere;
}

.side-note.danger {
  color: var(--mp-danger);
}

/* 菜单：teleport 到 body 之后依然带着本组件的 scoped 标记，样式照常生效 */
.side-menu {
  position: fixed;
  z-index: 60;
  width: 232px;
  max-width: calc(100vw - 24px);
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

.side-menu-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 4px 4px;
  font-size: 11px;
  color: var(--mp-dim);
}

/* 队列操作和「导出这个列表」之间的分隔线 */
.side-menu-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--mp-border);
}

.side-menu-tag {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--mp-accent-soft);
  color: var(--mp-accent);
  font-size: 10.5px;
}

.side-menu-item {
  display: grid;
  gap: 2px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  text-align: left;
}

.side-menu-item:hover:not(:disabled) {
  background: var(--mp-hover);
  border-color: transparent;
  transform: none;
}

.side-menu-item strong {
  font-size: 12.5px;
  font-weight: 600;
  /* 歌单名是用户填的（最长 40 字），可能是一整串没有空格和中文的字符：
     默认只在空格 / 中文处断行，这种「一个超长单词」会直接顶出固定 232px 的菜单框。
     anywhere 让它按字符折行，min-content 也按一个字算（break-word 不参与 min-content 计算） */
  overflow-wrap: anywhere;
}

.side-menu-item small {
  font-size: 11px;
  line-height: 1.35;
  color: var(--mp-dim);
  white-space: normal;
  overflow-wrap: anywhere;
}

.side-menu-item:disabled {
  opacity: 0.45;
  transform: none;
}

@media (max-width: 960px) {
  .side {
    padding: 12px 8px 14px;
  }
}
</style>
