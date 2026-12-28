import { computed, onBeforeUnmount, shallowRef, type Ref } from 'vue'

export const edges = ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'] as const
type Handle = typeof edges[number] | 'move'
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

// 每个方向都以按下时的边界为准，缩放时固定对边，移动时保留尺寸。
function axis(start: number, size: number, delta: number, limit: number, min: number,
  move: boolean, leading: boolean, trailing: boolean) {
  const end = start + size
  const minimum = Math.min(size, min)
  if (move) return [Math.max(0, Math.min(limit - size, start + delta)), size]
  if (leading) {
    const next = Math.max(0, Math.min(end - minimum, start + delta))
    return [next, end - next]
  }
  return [start, trailing ? Math.max(minimum, Math.min(limit - start, size + delta)) : size]
}

export function useSettingsWindow(card: Ref<HTMLElement | null>) {
  const box = shallowRef<Box>()
  let drag: { id: number; handle: Handle; x: number; y: number; rect: DOMRect; before?: Box } | undefined
  const windowStyle = computed(() => {
    const b = box.value
    if (!b) return
    return {
      position: 'fixed' as const, maxHeight: 'none',
      width: `min(${b.width}px, 100vw)`, height: `min(${b.height}px, 100dvh)`,
      left: `clamp(0px, ${b.left}px, 100vw - ${b.width}px)`,
      top: `clamp(0px, ${b.top}px, 100dvh - ${b.height}px)`,
    }
  })
  function begin(event: PointerEvent, handle: Handle) {
    if (drag || !card.value || event.button !== 0 || (event.target as Element).closest('button')) return
    event.preventDefault()
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, handle, x: event.clientX, y: event.clientY,
      rect: card.value.getBoundingClientRect(), before: box.value }
  }
  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return
    const { rect, handle, x, y } = drag
    const moving = handle === 'move'
    const [left, width] = axis(rect.left, rect.width, event.clientX - x, innerWidth,
      360, moving, handle.includes('w'), handle.includes('e'))
    const [top, height] = axis(rect.top, rect.height, event.clientY - y, innerHeight,
      260, moving, handle.includes('n'), handle.includes('s'))
    box.value = { left, top, width, height }
  }
  function finish(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return
    if (event.type !== 'pointerup') box.value = drag.before
    drag = undefined
  }
  function cancel() {
    if (!drag) return false
    box.value = drag.before
    drag = undefined
    return true
  }
  function reset(event: MouseEvent) {
    if (!(event.target as Element).closest('button')) box.value = undefined
  }
  window.addEventListener('blur', cancel)
  onBeforeUnmount(() => window.removeEventListener('blur', cancel))
  return { windowStyle, begin, move, finish, cancel, reset }
}
