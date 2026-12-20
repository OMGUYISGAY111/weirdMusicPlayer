import { onScopeDispose, shallowRef } from 'vue'
import { clamp01 } from '@/playback/levels'

// 行程向量与指针位置都用屏幕上的 CSS 像素。拖动期间不改写分组的开合状态。
export function useDrawerDrag(commit: (group: string, open?: boolean) => void) {
  const dragging = shallowRef<{ group: string; progress: number }>()
  let grip: { id: number; button: HTMLElement; group: string; start: number; x: number; y: number; dx: number; dy: number } | undefined

  function begin(e: PointerEvent, group: string, start: number, dx: number, dy: number) {
    if (!e.isPrimary || e.button || grip || (!dx && !dy)) return
    const button = e.currentTarget as HTMLElement
    button.setPointerCapture(e.pointerId)
    grip = { id: e.pointerId, button, group, start, x: e.clientX, y: e.clientY, dx, dy }
    window.addEventListener('blur', cancel)
    // 条件变化可能移除拨片，此时浏览器把捕获丢失事件发给 document。
    document.addEventListener('lostpointercapture', finish)
  }
  function move(e: PointerEvent) {
    if (grip?.id !== e.pointerId) return
    const { x, y, dx, dy, start, group } = grip
    const travel = ((e.clientX - x) * dx + (e.clientY - y) * dy) / (dx * dx + dy * dy)
    if (!dragging.value && Math.abs(travel) * Math.hypot(dx, dy) < 4) return
    dragging.value = { group, progress: clamp01(start + travel) }
  }
  function cancel() {
    if (!grip) return
    const { button, id } = grip
    grip = undefined
    dragging.value = undefined
    window.removeEventListener('blur', cancel)
    document.removeEventListener('lostpointercapture', finish)
    if (button.hasPointerCapture(id)) button.releasePointerCapture(id)
  }
  function cancelGroup(group: string) {
    if (grip?.group === group) cancel()
  }
  function finish(e: PointerEvent) {
    if (grip?.id !== e.pointerId) return
    if (e.type === 'pointerup') move(e)
    const { group } = grip
    const result = dragging.value
    cancel()
    if (e.type === 'pointerup') commit(group, result ? result.progress >= .5 : undefined)
  }
  onScopeDispose(cancel)
  return { dragging, begin, cancel, cancelGroup, events: { pointermove: move, pointerup: finish, pointercancel: finish } }
}
