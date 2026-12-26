<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useSearchStore } from '@/stores/search'
import { useSearchActions } from '@/search/useSearchActions'
import { taskText } from './tasks'
import { statusView } from '@/playlist/presentation'

import type { RowSelection } from '@/skins/interactions'
import type { SkinPlayer } from '@/skins/usePlayer'
import PlaylistTargetMenu from '@/components/PlaylistTargetMenu.vue'
import QueueRows from './QueueRows.vue'
import { type LocalState, directoryScope, playlistScope, queueScope } from '@/skins/localState'
import { playlistRow, type QueueRows as RowSettings } from '@/skins/queueRows'
import { formatTimecode } from '@/lib/format'

const props = defineProps<{
  local?: LocalState
  embedded?: SkinPlayer; preview?: boolean; rows?: RowSettings
  activateRow?: (row: RowSelection, event: MouseEvent) => void
}>()
const list = ref('')
const targetMenu = ref<InstanceType<typeof PlaylistTargetMenu>>()
const { playlist, playlistOptions, onPlay, onAdd, status: resultMessage } = useSearchActions()
const search = useSearchStore()
const searchingList = computed(() => collection.value?.source === 'search')
const searchMessage = computed(() => {
  if (!searchingList.value || props.preview) return ''
  if (resultMessage.value) return resultMessage.value
  if (search.feedback.state === 'idle') return '请输入关键词或链接'
  if (search.feedback.state === 'success' && search.results.size) return ''
  return taskText(search.feedback)
})
function choosePlaylist(id: string, event: MouseEvent) {
  const result = search.results.get(id)
  if (searchingList.value && result && !props.preview) targetMenu.value?.open(result.item, event)
}
const collection = computed(() => props.rows?.collection)
const directory = computed(() => collection.value?.source === 'playlists' && !list.value)
const linked = computed(() => collection.value?.source === 'local')
const listId = computed(() => linked.value ? props.local?.playlist : collection.value?.playlistId ?? list.value)
const awaitingPlaylist = computed(() => linked.value && !listId.value && !props.preview)
const selected = computed(() => playlist.playlists.find(p => p.id === listId.value))
const missing = computed(() => !!collection.value && !!listId.value && !selected.value && !props.preview)
const scope = computed(() => searchingList.value ? search.resultScope : directory.value ? directoryScope : listId.value ? playlistScope(listId.value) :
  queueScope(playlist.playerListId))
const rootEl = ref<HTMLElement | null>(null)
const items = computed(() => playlist.state.items)
const currentId = computed(() => playlist.state.currentId)
/** 解析 / 加载 / 缓冲都算「忙」，面板里的当前曲目会标出来（定义在 presentation.ts） */
const status = computed(() => statusView(playlist.state))
const busy = computed(() => status.value.busy)
const visibleTracks = computed(() => {
  if (searchingList.value) return Array.from(search.results.values(), row => row.track)
  if (directory.value) return playlist.playlists.map(playlistRow)
  if (missing.value || awaitingPlaylist.value) return []
  return selected.value?.items ?? items.value
})
const rowCurrent = computed(() => {
  if (directory.value) return currentId.value ? playlist.playerListId : null
  return !selected.value || selected.value.id === playlist.playerListId ? currentId.value : null
})

onMounted(() => {
  if (collection.value || (props.preview && props.rows)) return
  rootEl.value?.querySelector('.queue-row.current')?.scrollIntoView({ block: 'nearest' })
})

/** 点当前曲目 = 暂停 / 继续，点别的曲目 = 在队列里切过去（队列顺序不变） */
function onPick(id: string): void {
  if (props.preview) return
  if (missing.value || awaitingPlaylist.value) return
  if (searchingList.value) {
    const result = search.results.get(id)
    if (!result) return
    if (id === currentId.value) {
      resultMessage.value = ''
      void playlist.playback.toggle()
    } else void onPlay(result.item)
    return
  }
  if (directory.value) {
    const record = playlist.playlists.find(p => p.id === id)
    if (record?.items.length) void playlist.playFrom(id, record.items[0].id)
    return
  }
  if (selected.value && !(collection.value && id === rowCurrent.value)) {
    void playlist.playFrom(selected.value.id, id)
    if (!collection.value) list.value = ''
    return
  }
  if (id === currentId.value) {
    void playlist.playback.toggle()
    return
  }
  void playlist.play(id)
}

function activateRow(id: string, event: MouseEvent) {
  if (props.preview) return
  if (directory.value && !props.activateRow) {
    list.value = id
    return
  }
  if (!props.activateRow) return onPick(id)
  const origin = scope.value
  const valid = () => scope.value === origin && (!listId.value || !!selected.value) &&
    visibleTracks.value.some(track => track.id === id)
  props.activateRow({
    id, scope: origin, valid,
    pick(trackId) {
      // 等待抽屉期间可能已经切换列表或移除歌曲。不能用旧行 ID 操作新列表。
      if (trackId === id && valid()) onPick(trackId)
    },
  }, event)
}

/** 从队列移除一首（歌单不动）；移除当前曲目时由播放核心决定是否接着播下一首 */
function onRemove(id: string): void {
  playlist.removeFromQueue(id)
}

/** 当前曲目的状态角标；非当前曲目返回空串。文案来自 `presentation.ts` 的 `statusView` */
function currentLabel(id: string): string {
  if (id !== currentId.value) return ''
  return status.value.badge
}
</script>

<template>
  <div v-if="embedded" ref="rootEl" class="embedded-queue" :class="{ custom: rows }">
    <button v-if="collection && list" type="button" class="return" @click="list = ''">‹ 返回歌单目录 · {{ selected?.name }}</button>
    <select v-if="!collection" v-model="list" aria-label="播放列表">
      <option value="">{{ rows ? '当前队列' : 'Now Playing' }}</option>
      <option v-for="p in playlist.playlists" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
    <PlaylistTargetMenu v-if="searchingList && !preview" ref="targetMenu" :key="scope" :playlists="playlistOptions" @add="onAdd" />
    <div v-if="searchMessage" class="result-note" role="status" :title="searchMessage">{{ searchMessage }}</div>
    <QueueRows v-if="rows" :search-list="searchingList" @add="choosePlaylist" :key="collection ? 'collection' : list" :scope="scope" :directory="directory"
      :linked-id="local?.selection?.scope === scope ? local.selection.id : directory ? local?.playlist : undefined"
      :awaiting-playlist="awaitingPlaylist" :missing="missing" :config="rows" :tracks="visibleTracks" :player="embedded" :preview="preview"
      :current-id="rowCurrent" :badge="status.badge" @pick="activateRow" @play="onPick" />
    <div v-else class="embedded-tracks">
      <button v-for="track in visibleTracks" :key="track.id" type="button" class="queue-row"
        :class="{ current: !selected && track.id === currentId }" :title="track.title" @click="onPick(track.id)">
        <span>{{ track.title }}</span>
        <time v-if="track.id === currentId && embedded.hasDuration">{{ formatTimecode(embedded.duration) }}</time>
      </button>
    </div>
  </div>
  <div v-else ref="rootEl" class="queue-panel">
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
</template>

<style scoped>
.result-note { flex: none; padding: .25em .55em; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.embedded-queue { position: absolute; inset: 0; display: flex; flex-direction: column; pointer-events: auto; }
.embedded-queue select { width: 100%; font: inherit; letter-spacing: inherit; color: #111; background: white; padding: 0; border: 1px solid #777; }
.embedded-queue .return { color: inherit; font: inherit; letter-spacing: inherit; background: var(--mp-hover); text-align: left; padding: .35em .6em;
  border: 0; flex: none; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; }
.embedded-queue.custom { border-radius: inherit; overflow: hidden; }
.custom select { padding: .25em .55em; color: inherit; background: transparent; border: 0; }
.custom option { color: CanvasText; background-color: Canvas; }
.embedded-tracks { min-height: 0; overflow: auto; scrollbar-width: thin; }
.embedded-tracks .queue-row {
  display: flex; justify-content: space-between; gap: 3px; border-radius: 0; cursor: pointer;
  color: inherit; background: transparent; border: none; font: inherit; letter-spacing: inherit; padding: 0 2px; text-align: left;
  width: 100%; height: auto; min-height: 0;
}
.embedded-tracks .queue-row:is(.current, :hover) { background: #081409; color: #9df792; }
.embedded-tracks span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.queue-panel { min-height: 0; display: flex; flex-direction: column; gap: 2px; }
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
