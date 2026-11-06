<script setup lang="ts">
import { computed } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import QueuePlayer from '@/components/QueuePlayer.vue'
import PlaylistSidebar from '@/components/PlaylistSidebar.vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import { usePlaylistStore } from '@/stores/playlist'
import { useSettingsStore } from '@/stores/settings'

const playlist = usePlaylistStore()
// 设置按钮在任意页面都能打开同一个对话框，对话框只挂一次
const settings = useSettingsStore()
const route = useRoute()
/** 搜索页 / 歌单详情页共用左侧「我的歌单」侧边栏 */
const withSidebar = computed(() => route.meta.sidebar === true)
</script>

<template>
  <div
    class="app-shell"
    :class="{ 'has-queue': playlist.state.items.length, 'has-sidebar': withSidebar }"
  >
    <PlaylistSidebar v-if="withSidebar" />
    <RouterView />
    <QueuePlayer />
    <SettingsDialog v-if="settings.open" />
  </div>
</template>

<style>
.app-shell.has-queue {
  padding-bottom: 190px;
}

/* 侧边栏占住左边一整列：页面内容、固定搜索栏、底部播放条都往右让开 */
.app-shell.has-sidebar {
  padding-left: var(--mp-sidebar-w);
}

.app-shell.has-sidebar .app-header {
  left: var(--mp-sidebar-w);
}

.app-shell.has-sidebar .queue-dock {
  left: var(--mp-sidebar-w);
}
</style>
