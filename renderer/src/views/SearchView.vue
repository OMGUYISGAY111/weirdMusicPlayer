<script setup lang="ts">
import { computed, ref } from 'vue'
import VideoSearch from '@/components/VideoSearch.vue'
import type { MediaSearchItem } from '@/bridge/host'
import type { PlaylistOption } from '@/playlist/library'
import { usePlaylistStore } from '@/stores/playlist'
import { trackFromSearch } from '@/playlist/hostAdapter'

/**
 * 搜索页：只负责把搜索结果转换成列表 / 播放操作。
 * 歌单本身在左侧侧边栏（`PlaylistSidebar.vue`）里，点一份歌单会进 `/playlist/:id` 的详情页。
 */

const playlist = usePlaylistStore()
const status = ref('搜索视频后可以加入列表，或立即播放。')
const searchDockHeight = ref(92)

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
  <main class="page" :style="{ paddingTop: `${searchDockHeight + 24}px` }">
    <header class="head">
      <h1>搜视频 · 找链接 · 直接听</h1>
      <p>
        输入歌曲名 / 歌手 / 专辑，同时搜索 B站 和 YouTube；也可以切换为视频链接模式。
        点「立即播放」会把它插到播放队列里正在播放的下一首并马上播（不往歌单里加东西），
        要存进歌单请点「加入列表」；播完自动接下一首。左边是我的歌单，点一份进去看详细列表。
      </p>
    </header>

    <VideoSearch
      :playlists="playlistOptions"
      @play="onPlay"
      @add="onAdd"
      @dock-resize="searchDockHeight = $event"
    />

    <p class="hint" role="status">{{ status }}</p>
    <p v-if="playlist.storageError" class="hint" role="status">{{ playlist.storageError }}</p>
  </main>
</template>

<style scoped>
.page {
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 28px 150px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.head h1 {
  margin: 10px 0 8px;
  font-size: 22px;
  letter-spacing: 0.2px;
}

.head p {
  margin: 0;
  max-width: 760px;
  color: var(--mp-dim);
  font-size: 13px;
  line-height: 1.7;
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
</style>
