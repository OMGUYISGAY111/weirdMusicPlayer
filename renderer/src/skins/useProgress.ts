import { computed } from 'vue'
import { formatTimecode } from '@/lib/format'
import { clamp01 } from '@/playback/levels'
import type { SkinPlayer } from './usePlayer'

// 在屏幕上的命中框内取值，横向从左至右，纵向从下至上。先采样再等待双击或长按。
export function pointerPosition(el: HTMLElement, event: MouseEvent) {
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  return {
    x: clamp01((event.clientX - rect.left) / rect.width),
    y: clamp01((rect.bottom - event.clientY) / rect.height),
  }
}

/** 同一份秒数和缓冲区间，供不同外观的滑杆使用。 */
export function useProgress(player: SkinPlayer) {
  const time = computed(() => formatTimecode(player.currentTime) + ' / ' + formatTimecode(player.duration))
  const ratio = computed(() => player.hasDuration ? clamp01(player.currentTime / player.duration) : 0)
  const bufferedSegments = computed(() => {
    if (!player.hasDuration) return []
    return player.buffered.filter(([, end]) => end > 0).map(([start, end]) => {
      const from = clamp01(start / player.duration)
      const to = clamp01(end / player.duration)
      return {
        left: `${(from * 100).toFixed(3)}%`,
        width: `${(Math.max(to - from, 0) * 100).toFixed(3)}%`,
      }
    })
  })
  function seek(event: Event) {
    player.seekTo((event.target as HTMLInputElement).valueAsNumber)
  }
  return { time, ratio, bufferedSegments, seek }
}
