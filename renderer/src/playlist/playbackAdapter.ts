import type { PlaybackController, PlayerPlayback } from '../playback/types'
import { canPausePlayback, isPreparing, type createPlaylist, type PlaylistState } from './playlist.ts'

type Queue = ReturnType<typeof createPlaylist>

/** 读取 store 订阅的快照，避免用旧媒体的 playing / error 决定下一次操作。 */
export function createQueuePlayback(queue: Queue, snapshot: () => PlaylistState): PlayerPlayback {
  return {
    get canPlay() { return snapshot().items.length > 0 },
    get canPause() { return canPausePlayback(snapshot().status) },
    get playing() {
      const { status } = snapshot()
      return status === 'playing' || status === 'buffering'
    },
    get loading() { return isPreparing(snapshot().status) },
    get hasSource() { return !!snapshot().source },
    get error() { return snapshot().error },
    play: queue.resume,
    pause: queue.pause,
    toggle: queue.toggle,
    seek: queue.seek,
  }
}

/** 连接播放端的命令与事件。播放器本身无需知道队列或播放模式。 */
export function connectPlaylistPlayback(queue: Queue, controller: PlaybackController): () => void {
  const disconnect = queue.connect({
    load: (source) => controller.load(source),
    pause: () => controller.pause(),
    // 控制器通过 error 通知媒体失败。真正拒绝的 Promise 由队列处理。
    play: () => controller.play(),
    // 读 <audio> 的真实时间（快照里的 currentTime 在 seek 后会先被乐观地改掉）。
    position: () => controller.element?.currentTime ?? controller.snapshot().currentTime,
    seek: (seconds) => controller.seek(seconds),
  })
  const off = [
    controller.on('statechange', () => {
      const state = controller.snapshot()
      queue.syncBuffering(state.loading, state.playing)
    }),
    controller.on('ended', () => { void queue.ended() }),
    controller.on('play', () => queue.syncPlaying(true)),
    controller.on('pause', () => {
      // HTML 媒体自然结束可能先发 pause 再发 ended，避免将其当成用户暂停。
      if (!controller.element?.ended) queue.syncPlaying(false)
    }),
    controller.on('error', () => queue.fail(controller.snapshot().error ?? '音频播放失败')),
  ]
  return () => { off.forEach((unsubscribe) => unsubscribe()); disconnect() }
}
