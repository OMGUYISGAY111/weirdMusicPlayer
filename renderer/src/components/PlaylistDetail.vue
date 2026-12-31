<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import Playlist from '@/components/Playlist.vue'
import { usePlaylistStore } from '@/stores/playlist'
import { statusView } from '@/playlist/presentation'

const props = defineProps<{ listId: string; embedded?: boolean }>()
const playlist = usePlaylistStore()
const status = ref('')
const renaming = ref(false)
const deleting = ref(false)
const draft = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

const listId = computed(() => props.listId)
const record = computed(() => playlist.playlists.find((item) => item.id === listId.value) ?? null)
const items = computed(() => record.value?.items ?? [])
const isPlayer = computed(() => listId.value === playlist.playerListId)
/** 当前曲目正在解析时，行内标出角标（文案来自 presentation.ts）而不是「当前曲目」 */
const resolvingLabel = computed(() => {
  const view = statusView(playlist.state)
  return isPlayer.value && view.resolving ? view.badge : ''
})
const onlyOne = computed(() => playlist.playlists.length <= 1)

watch(listId, () => {
  renaming.value = false
  deleting.value = false
  status.value = ''
}, { immediate: true })

function onPlay(trackId: string): void {
  const track = items.value.find((item) => item.id === trackId)
  void playlist.playFrom(listId.value, trackId)
  status.value = track ? `正在播放：${track.title}` : ''
}

function onPlayNext(trackId: string): void {
  const track = items.value.find((item) => item.id === trackId)
  if (!track) return
  status.value = playlist.insertNext(track).message
}

function onMove(id: string, before: string | null) {
  playlist.moveTrack(listId.value, id, before)
  status.value = ''
}

function onRemove(trackId: string): void {
  const track = items.value.find((item) => item.id === trackId)
  playlist.removeTrack(trackId, listId.value)
  status.value = track ? `已从「${record.value?.name ?? '列表'}」移除：${track.title}` : ''
}

function onClear(): void {
  const name = record.value?.name ?? '列表'
  playlist.clearActive(listId.value)
  status.value = `已清空「${name}」`
}

/* ---------- 重命名 ---------- */

async function startRename(): Promise<void> {
  draft.value = record.value?.name ?? ''
  deleting.value = false
  renaming.value = true
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}

function commitRename(): void {
  if (!renaming.value) return
  const name = draft.value.trim()
  renaming.value = false
  if (!name || !record.value) return
  playlist.rename(listId.value, name)
  const finalName = playlist.playlists.find((item) => item.id === listId.value)?.name
  status.value = finalName === name ? `已重命名为「${name}」` : `已重命名为「${finalName}」（有同名列表，自动加了序号）`
}

function cancelRename(): void {
  renaming.value = false
}

/* ---------- 删除 ---------- */

function askDelete(): void {
  renaming.value = false
  deleting.value = true
}

function confirmDelete(): void {
  const name = record.value?.name ?? '列表'
  playlist.removePlaylist(listId.value)
  deleting.value = false
  status.value = `已删除「${name}」`
}
</script>

<template>
  <section v-if="record" class="page" :class="{ embedded }">
    <header class="head">
      <div class="title-row">
        <template v-if="renaming">
          <input
            ref="nameInput"
            v-model="draft"
            class="rename-input"
            maxlength="40"
            aria-label="歌单名称"
            @keyup.enter="commitRename"
            @keydown.esc.stop.prevent="cancelRename"
            @blur="commitRename"
          />
        </template>
        <template v-else>
          <h1>{{ record.name }}</h1>
          <span class="count">{{ items.length }} 首</span>
          <span v-if="isPlayer" class="badge" title="拖动排序时，播放队列里的共有歌曲也会调整顺序">♪ 队列来源</span>
        </template>

        <div class="actions">
          <template v-if="deleting">
            <button type="button" class="danger" @click="confirmDelete">确认删除「{{ record.name }}」？</button>
            <button type="button" @click="deleting = false">取消</button>
          </template>
          <template v-else-if="!renaming">
            <button type="button" @click="startRename">重命名</button>
            <button type="button" :disabled="!items.length" @click="onClear">清空列表</button>
            <button type="button" class="danger-outline" :disabled="onlyOne" :title="onlyOne ? '只剩一份歌单时不能删' : '删除这份歌单'" @click="askDelete">删除歌单</button>
          </template>
        </div>
      </div>
      <p v-if="!embedded" class="tip">
        拖动歌曲可调整顺序。点某首歌的「播放」会把播放队列换成这份歌单的副本并从这首开始；「下一首播放」只插到播放队列里（播放条右边的队列按钮能看到），
        这份歌单的顺序和内容不会变。
      </p>
    </header>

    <p v-if="status" class="hint" role="status">{{ status }}</p>

    <Playlist
      :heading="false"
      :items="items"
      :current-id="isPlayer ? playlist.state.currentId : null"
      :status-label="resolvingLabel"
      @play="onPlay"
      @play-next="onPlayNext"
      @move="onMove"
      @remove="onRemove"
      @clear="onClear"
    />
  </section>
</template>

<style scoped>
.page {
  max-width: 980px;
  margin: 0 auto;
  padding: 26px 28px 150px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.head {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

h1 {
  margin: 0;
  font-size: 24px;
  letter-spacing: 0.2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 48%;
}

.count {
  font-size: 12.5px;
  color: var(--mp-dim);
  font-variant-numeric: tabular-nums;
}

.badge {
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--mp-accent-soft);
  color: var(--mp-accent);
  font-size: 11.5px;
}

.actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

.actions button {
  padding: 7px 12px;
  font-size: 12.5px;
  border-radius: 9px;
}

.actions .danger {
  color: var(--mp-on-accent);
  background: var(--mp-danger);
  border-color: transparent;
}

.actions .danger:hover {
  background: color-mix(in srgb, var(--mp-danger) 85%, var(--mp-text));
  border-color: transparent;
}

.actions .danger-outline {
  color: var(--mp-danger);
  border-color: color-mix(in srgb, var(--mp-danger) 40%, transparent);
}

.actions .danger-outline:hover:not(:disabled) {
  background: color-mix(in srgb, var(--mp-danger) 10%, transparent);
  border-color: var(--mp-danger);
}

.rename-input {
  width: 260px;
  padding: 7px 10px;
  font-size: 15px;
}

.tip {
  margin: 0;
  max-width: 760px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--mp-dim);
  user-select: text;
}

.hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mp-dim);
  user-select: text;
  word-break: break-word;
}

@media (max-width: 960px) {
  .page {
    padding: 20px 16px 150px;
  }

  h1 {
    max-width: 100%;
  }

  .actions {
    margin-left: 0;
  }
}

.page.embedded {
  max-width: none;
  width: 100%;
  min-width: 0;
  padding: 4px 2px 8px 14px;
  gap: 12px;
  overflow: auto;
  overscroll-behavior: contain;
}
.embedded h1 { font-size: 18px; max-width: 100%; }
.embedded .title-row { gap: 8px; }
.embedded .actions { flex-wrap: wrap; margin-left: 0; width: 100%; }
.embedded .actions button { padding: 5px 9px; overflow-wrap: anywhere; }
.embedded .rename-input { max-width: 100%; }
.embedded :deep(.playlist) { padding: 0; box-shadow: none; border: 0; }
.embedded :deep(li) { flex-wrap: wrap; gap: 6px; }
.embedded :deep(.info) { min-width: min(120px, 65%); }
.embedded :deep(li button) { padding: 5px 7px; }
.embedded :deep(.cover) { width: 34px; height: 34px; }
.embedded :deep(.empty) { margin: 30px 0; line-height: 1.7; text-align: center; }
</style>
