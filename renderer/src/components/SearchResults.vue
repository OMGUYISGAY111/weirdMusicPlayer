<script setup lang="ts">
import { computed } from 'vue'
import VideoSearch from '@/components/VideoSearch.vue'
import type { PlaylistOption } from '@/playlist/library'
import { useSearchActions } from '@/search/useSearchActions'

defineProps<{ compact?: boolean }>()

const { playlist, status, onPlay, onAdd } = useSearchActions()
const playlistOptions = computed<PlaylistOption[]>(() => playlist.playlists.map((record) => ({
  id: record.id,
  name: record.name,
  count: record.items.length,
  active: record.id === playlist.activeId,
})))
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
