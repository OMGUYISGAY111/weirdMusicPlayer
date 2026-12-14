<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import AudioPlayer from './AudioPlayer.vue'
import { useQueueFeatures } from '@/features/queueFeatures'
import { usePlaylistStore } from '@/stores/playlist'
import { statusView } from '@/playlist/presentation'
import { createHostMediaController } from '@/playback/hostMediaController'
import { host, hostBridge } from '@/bridge/host'

// 应用级播放端：路由页面卸载时仍保持同一个控制器。
// 播放核心只有一个（切列表只换内容），所以这里连接一次即可。
const settings = useSettingsStore()
const playlist = usePlaylistStore()
const features = useQueueFeatures()
const controller = createHostMediaController()
const disconnect = playlist.connectPlayer(controller)
// 先读取共享快照以跟踪队列、模式和历史变化，再向核心查询可用操作。
const canNext = computed(() => playlist.state.items.length > 0 && playlist.canNext())
const canPrevious = computed(() => playlist.state.currentId !== null && playlist.canPrevious())
/**
 * 队列里有歌、但还没解析出音源（重启后恢复的「已恢复列表」，或刚载入还没播）：
 * 大播放键点一下就直接 resume（解析音源再播），不用再去点上面那行的「播放」。
 * 解析中（resolving）不算，此时上面那行给的是「取消播放」。
 */
const canResume = computed(() => !playlist.state.source
  && playlist.state.items.length > 0
  && ['idle', 'paused'].includes(playlist.state.status))
/** 状态文案唯一来自 `presentation.ts`，这里不再自己判断 error / 重试 / 恢复列表 */
const status = computed(() => statusView(playlist.state))
onBeforeUnmount(() => { disconnect(); controller.dispose() })
</script>

<template>
  <div v-show="playlist.state.items.length" class="queue-dock">
    <div class="queue-controls">
      <button type="button" :disabled="!hostBridge.ready" @click="host.openLogFolder()">打开日志</button>
      <button v-if="status.resolving" type="button" @click="playlist.pause()">取消播放</button>
      <button v-if="playlist.state.status === 'error'" type="button" @click="playlist.play()">重试</button>
      <span role="status">{{ status.label }}</span>
    </div>
    <AudioPlayer
      :skin="settings.skin"
      :queue-features="playlist.state.items.length ? features : undefined"
      :controller="controller"
      :src="playlist.state.source?.url || (playlist.state.source?.file ? 'local-file' : '')"
      :file="playlist.state.source?.file"
      :title="playlist.currentTrack?.title || '播放列表'"
      :artist="playlist.currentTrack?.artist"
      :cover="playlist.currentTrack?.cover"
      transport
      :can-previous="canPrevious"
      :can-next="canNext"
      :can-resume="canResume"
      @previous="playlist.previous()"
      @next="playlist.next()"
      @resume="playlist.resume()"
    />
  </div>
</template>

<style scoped>
.queue-dock { position: fixed; z-index: 20; bottom: 0; left: 0; right: 0; padding: 10px 28px 20px; background: linear-gradient(to top, var(--mp-scrim) 85%, transparent); }
.queue-dock > * { max-width: 1080px; margin: 0 auto; }
.queue-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 8px 0; font-size: 12px; }
.queue-controls button { padding: 4px 9px; font-size: 12px; }
.queue-controls span { color: var(--mp-dim); overflow-wrap: anywhere; }
</style>
