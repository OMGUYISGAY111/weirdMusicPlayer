<script setup lang="ts">
import PlaylistSidebar from '@/components/PlaylistSidebar.vue'
import PlaylistDetail from '@/components/PlaylistDetail.vue'
import { usePlaylistStore } from '@/stores/playlist'

defineEmits<{ close: [] }>()
const playlist = usePlaylistStore()
</script>

<template>
  <section class="library-panel">
    <header>
      <h2>我的歌单</h2>
      <span>{{ playlist.playlists.length }} 份</span>
      <button type="button" class="mp-icon-btn" aria-label="关闭歌单管理" @click="$emit('close')">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
    </header>
    <div class="library-content">
      <PlaylistSidebar embedded />
      <PlaylistDetail :key="playlist.activeId" :list-id="playlist.activeId" embedded />
    </div>
  </section>
</template>

<style scoped>
.library-panel {
  min-height: 0;
  display: flex;
  flex-direction: column;
  height: min(456px, 62dvh);
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: -4px 0 12px;
  padding: 0 0 8px 4px;
  border-bottom: 1px solid var(--mp-border);
}
h2 { font-size: 15px; margin: 0; }
header span { font-size: 12px; color: var(--mp-dim); }
header button { margin-left: auto; }
.library-content {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: clamp(144px, 26%, 210px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}
@media (max-width: 540px) {
  .library-content { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; overflow: auto; }
  .library-content :deep(.side.embedded) { height: auto; padding: 0 0 8px; border: 0; }
  .library-content :deep(.side-list) { flex-direction: row; min-height: 44px; overflow-x: auto; }
  .library-content :deep(.side-row) { flex: none; max-width: 75%; }
  .library-content :deep(.side-foot) { flex-direction: row; flex-wrap: wrap; }
  .library-content :deep(.side-transfer) { flex: 1; }
  .library-content :deep(.page.embedded) { padding: 8px 0; overflow: visible; }
}
</style>
