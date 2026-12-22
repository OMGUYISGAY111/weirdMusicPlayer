import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch, type Ref } from 'vue'
import type { RowTrack } from '@/skins/queueRows'

type Read<T> = Readonly<Ref<T>>
const overscan = 3

export function rowRange(length: number, start: number, extent: number, step: number) {
  if (!step) return { first: 0, end: Math.min(length, overscan) }
  return {
    first: Math.max(0, Math.floor(start / step) - overscan),
    end: Math.min(length, Math.ceil((start + extent) / step) + overscan),
  }
}

// 换歌时定位当前项，增删、重排或缩放时保留首个可见 ID 及行内偏移。
export function anchoredOffset(before: readonly RowTrack[], after: readonly RowTrack[], offset: number, step: number) {
  if (!step || !before.length || !after.length) return 0
  const index = Math.min(before.length - 1, Math.floor(offset / step))
  const id = before[index]?.id
  const next = after[index]?.id === id ? index : after.findIndex(item => item.id === id)
  return (next < 0 ? Math.min(index, after.length - 1) : next) * step + offset % step
}

export function useRowWindow(tracks: Read<readonly RowTrack[]>, current: Read<string | null>, horizontal: Read<boolean>,
  scope: Read<string>, enabled: boolean) {
  const viewport = useTemplateRef<HTMLElement>('viewport')
  const spacer = useTemplateRef<HTMLElement>('spacer')
  const start = ref(0)
  const extent = ref(0)
  const step = ref(0)
  const range = computed(() => enabled
    ? rowRange(tracks.value.length, start.value, extent.value, step.value)
    : { first: 0, end: tracks.value.length })
  if (!enabled) return { range }

  function scroll() {
    const el = viewport.value
    if (el) start.value = Math.max(0, horizontal.value ? el.scrollLeft : el.scrollTop)
  }
  function setOffset(offset: number) {
    const el = viewport.value
    if (!el) return
    if (horizontal.value) el.scrollLeft = offset
    else el.scrollTop = offset
    scroll()
  }
  function reveal(index: number) {
    if (index < 0 || !step.value) return
    const pos = index * step.value
    if (pos < start.value) setOffset(pos)
    else if (pos + step.value > start.value + extent.value) setOffset(pos + step.value - extent.value)
  }
  const currentIndex = computed(() => current.value ? tracks.value.findIndex(item => item.id === current.value) : -1)
  const offscreen = computed(() => {
    const pos = currentIndex.value * step.value
    return currentIndex.value >= 0 && step.value > 0 && (pos + step.value <= start.value || pos >= start.value + extent.value)
  })
  function locate() { reveal(currentIndex.value) }
  function measure() {
    const el = viewport.value
    if (!el || !spacer.value || !tracks.value.length) return
    const horizontalAxis = horizontal.value
    const size = horizontalAxis ? el.clientWidth : el.clientHeight
    if (!size) return
    // 读取布局像素，避免编辑器外层 transform 以及桌面 DPI 被重复换算。
    const css = getComputedStyle(spacer.value)
    const length = parseFloat(horizontalAxis ? css.width : css.height)
    const stride = (length + parseFloat(css.columnGap)) / tracks.value.length
    if (!stride) return
    const previous = step.value
    extent.value = size
    step.value = stride
    if (!previous) locate()
    else if (Math.abs(previous - stride) > .01) setOffset(start.value * stride / previous)
  }
  let observer: ResizeObserver | undefined
  onMounted(() => {
    observer = new ResizeObserver(measure)
    observer.observe(viewport.value!)
    observer.observe(spacer.value!)
    measure()
  })
  onBeforeUnmount(() => observer?.disconnect())

  let directoryOffset = 0
  watch([tracks, scope, current, horizontal], ([items, id, active, axis], [old, previous, last, oldAxis]) => {
    const changed = id !== previous || axis !== oldAxis
    if (changed && previous === 'playlists') directoryOffset = start.value
    const offset = changed ? (id === 'playlists' ? directoryOffset : 0) :
      anchoredOffset(old, items, start.value, step.value)
    void nextTick(() => {
      if (!viewport.value) return
      measure()
      setOffset(offset)
      if (changed ? id !== 'playlists' : active !== last) locate()
    })
  })
  function navigate(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || !tracks.value.length) return
    const row = (event.target as Element).closest<HTMLElement>('[data-row-index]')
    const index = Number(row?.dataset.rowIndex ?? 0)
    let target: number
    if (event.key === 'Home') target = 0
    else if (event.key === 'End') target = tracks.value.length - 1
    else if (event.key === (horizontal.value ? 'ArrowLeft' : 'ArrowUp')) target = index - 1
    else if (event.key === (horizontal.value ? 'ArrowRight' : 'ArrowDown')) target = index + 1
    else return
    event.preventDefault()
    event.stopPropagation()
    if (target < 0 || target >= tracks.value.length) return
    reveal(target)
    void nextTick(() => viewport.value?.querySelector<HTMLElement>(`[data-row-index="${target}"] .queue-row`)?.focus({ preventScroll: true }))
  }
  function wheel(event: WheelEvent) {
    if (!horizontal.value || event.ctrlKey || event.deltaX || !event.deltaY || !viewport.value) return
    const scale = event.deltaMode === 1 ? step.value : event.deltaMode === 2 ? extent.value : 1
    event.preventDefault()
    setOffset(start.value + event.deltaY * scale)
  }
  return { range, scroll, navigate, wheel, locate, offscreen }
}
