<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import VideoSearch from '@/components/VideoSearch.vue'
import type { MediaSearchItem } from '@/bridge/host'
import type { PlaylistOption } from '@/playlist/library'
import { useSearchStore } from '@/stores/search'
import { usePlaylistStore } from '@/stores/playlist'
import { trackFromSearch } from '@/playlist/hostAdapter'

/** 搜索页与播放器共用同一套结果操作，播放和写入歌单相互独立。 */
defineProps<{ compact?: boolean }>()

const playlist = usePlaylistStore()
const search = useSearchStore()
const status = ref('')
watch([() => search.mode, () => search.searching], () => { status.value = '' })

const playlistOptions = computed<PlaylistOption[]>(() => playlist.playlists.map((record) => ({
  id: record.id,
  name: record.name,
  count: record.items.length,
  active: record.id === playlist.activeId,
})))

function onAdd(item: MediaSearchItem, playlistId: string | null): void {
  const track = trackFromSearch(item)
  const result = playlist.addTo(playlistId, track)
  status.value = result.existing
    ? `「${result.playlistName}」里已有：${item.title}`
    : `已加入「${result.playlistName}」：${item.title}`
}

/**
 * 搜索结果的「立即播放」：只动播放队列 —— 队列里没有就按「下一首播放」插到正在播放的
 * 那首后面再立刻播，已经在队列里就直接跳过去播；不往正在浏览的列表里加东西，也不切队列。
 */
async function onPlay(item: MediaSearchItem): Promise<void> {
  const track = trackFromSearch(item)
  const result = await playlist.playNow(track)
  status.value = result.message
}
</script>

<template>
  <div class="results" :class="{ compact }">
    <VideoSearch
      :compact="compact"
      :playlists="playlistOptions"
      @play="onPlay"
      @add="onAdd"
    />

    <p v-if="status || !compact" class="hint" role="status">{{ status || '搜索视频后可以加入列表，或立即播放。' }}</p>
    <p v-if="playlist.storageError" class="hint" role="status">{{ playlist.storageError }}</p>
  </div>
</template>

<style scoped>
.results {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.compact { min-height: 0; gap: 6px; }
.compact :deep(.vs) { overflow-y: auto; overscroll-behavior: contain; }
.compact .hint { flex: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--mp-dim);
  user-select: text;
  word-break: break-word;
}
</style>
