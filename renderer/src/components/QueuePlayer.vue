<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import AudioPlayer from './AudioPlayer.vue'
import QueuePlaylistButton from './QueuePlaylistButton.vue'
import QueueModeButton from './QueueModeButton.vue'
import PlayerMenuButton from './PlayerMenuButton.vue'
import { usePlaylistStore } from '@/stores/playlist'
import { createHostMediaController } from '@/playback/hostMediaController'
import { host, hostBridge } from '@/bridge/host'

// 应用级播放端：路由页面卸载时仍保持同一个控制器。
// 播放核心只有一个（切列表只换内容），所以这里连接一次即可。
const playlist = usePlaylistStore()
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
const statusText = computed(() => {
  const status = playlist.state.status
  if (status === 'error') {
    const wait = playlist.state.autoRetryIn
    return wait > 0 ? `${playlist.state.error}（${wait} 秒后自动重试）` : playlist.state.error
  }
  if (status === 'paused' && !playlist.state.source) return '已恢复列表，点击播放'
  return { idle: '选择歌曲开始播放', resolving: '正在解析音频…', loading: '正在加载音频…', buffering: '缓冲中，网络恢复后继续播放…', playing: '正在播放', paused: '已暂停', ended: '列表播放完毕' }[status]
})
onBeforeUnmount(() => { disconnect(); controller.dispose() })
</script>

<template>
  <div v-show="playlist.state.items.length" class="queue-dock">
    <div class="queue-controls">
      <button type="button" :disabled="!hostBridge.ready" @click="host.openLogFolder()">打开日志</button>
      <button v-if="playlist.state.status === 'resolving'" type="button" @click="playlist.pause()">取消播放</button>
      <button v-if="playlist.state.status === 'error'" type="button" @click="playlist.play()">重试</button>
      <span role="status">{{ statusText }}</span>
    </div>
    <AudioPlayer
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
    >
      <!-- 上一首/下一首右边：播放模式（图标 + 点击切换） -->
      <template #mode>
        <QueueModeButton />
      </template>
      <!-- 音量右边：播放列表 + 更多（下载等低频操作） -->
      <template #actions>
        <div class="player-actions">
          <QueuePlaylistButton />
          <PlayerMenuButton />
        </div>
      </template>
    </AudioPlayer>
  </div>
</template>

<style scoped>
.queue-dock { position: fixed; z-index: 20; bottom: 0; left: 0; right: 0; padding: 10px 28px 20px; background: linear-gradient(to top, var(--mp-scrim) 85%, transparent); }
.queue-dock > * { max-width: 1080px; margin: 0 auto; }
.queue-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 8px 0; font-size: 12px; }
.queue-controls button { padding: 4px 9px; font-size: 12px; }
.queue-controls span { color: var(--mp-dim); overflow-wrap: anywhere; }
/* 音量右边两个图标按钮：播放列表 + 更多，挨紧一点，和音量按钮的间距一致 */
.player-actions { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; }
</style>
