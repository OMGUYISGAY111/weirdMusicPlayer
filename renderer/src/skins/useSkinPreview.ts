import { reactive, watch } from 'vue'
import { usePlaylistStore } from '@/stores/playlist'
import { provideFeatures } from '@/features/context'
import { playerFeatures } from '@/features/registry'
import { useQueueFeatures } from '@/features/queueFeatures'
import { isPreparing } from '@/playlist/playlist'
import { DEFAULT_VOLUME } from '@/playback/levels'
import { isPlaybackActive, type PlaybackController, type PlaybackSnapshot, type PlaybackStatus } from '@/playback/types'
import { usePlayer } from './usePlayer'

// 编辑时需要随意跳转、切换错误/加载状态，不能改动真实音源和队列。
// 只模拟控制器的快照，沿用 usePlayer 的静音、时长和播放键语义。
export function useSkinPreview() {
  const playlist = usePlaylistStore()
  const state = reactive<PlaybackSnapshot & { resolving: boolean }>({
    resolving: false,
    playing: true, loading: false, error: null, muted: false, volume: DEFAULT_VOLUME,
    currentTime: 45, duration: 180, buffered: [[0, 120]],
  })
  const controller: PlaybackController = {
    element: null, capabilities: { seek: true, duration: true, volume: true, buffered: true, audioData: false },
    snapshot: () => state,
    on: (event, handler) => event === 'statechange' ? watch(() => state.error, handler) : () => {},
    load() {}, dispose() {},
    async play() { state.playing = true },
    pause() { state.playing = false },
    seek(value) { state.currentTime = value },
    setVolume(value) { state.volume = value; state.muted = false },
    setMuted(value) { state.muted = value },
  }
  const status = (): PlaybackStatus => state.error ? 'error' : state.resolving ? 'resolving'
    : state.loading ? (state.playing ? 'buffering' : 'loading') : state.playing ? 'playing' : 'paused'
  function simulate(value: PlaybackStatus) {
    state.resolving = value === 'resolving'
    state.playing = isPlaybackActive(value)
    state.loading = isPreparing(value)
    state.error = value === 'error' ? '无法播放此曲目' : null
  }
  const player = usePlayer(controller, {
    src: 'preview',
    get title() { return playlist.currentTrack?.title || '潮起时分' },
    get artist() { return playlist.currentTrack?.artist || '播放器预览' },
    get cover() { return playlist.currentTrack?.cover },
    transport: true, canPrevious: true, canNext: true,
  }, () => {}, status)
  const entries = playerFeatures(useQueueFeatures())
  provideFeatures(player, () => entries)
  watch(() => state.playing, (playing, _, cleanup) => {
    if (!playing) return
    const timer = window.setInterval(() => { state.currentTime = (state.currentTime + .25) % state.duration }, 250)
    cleanup(() => window.clearInterval(timer))
  }, { immediate: true })
  return { player, state, simulate, entries }
}
