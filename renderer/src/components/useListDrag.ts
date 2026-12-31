import { onBeforeUnmount, shallowRef } from 'vue'
import { DRAG_THRESHOLD } from '@/skins/gestures'

// 详情页、浮层和图层树的滚动容器不同。只滚动当前列表所属的面板。
function scrollPanel(row: HTMLElement) {
  for (let el = row.parentElement; el; el = el.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el
  }
}

export function useListDrag<T, U>(
  hit: (x: number, y: number, source: T) => U | undefined,
  commit: (source: T, destination: U) => void,
) {
  const moving = shallowRef<T>()
  const target = shallowRef<U>()
  let cleanup: (() => void) | undefined
  let suppressClick = false

  function cancel() {
    cleanup?.()
    cleanup = undefined
    moving.value = undefined
    target.value = undefined
  }
  onBeforeUnmount(cancel)

  function start(e: PointerEvent, source: T) {
    if (e.button !== 0 || !e.isPrimary || cleanup) return
    suppressClick = false
    const row = e.currentTarget as HTMLElement
    const panel = scrollPanel(row)
    const id = e.pointerId
    const session = new AbortController()
    const { signal } = session
    let frame = 0
    row.setPointerCapture(id)
    cleanup = () => {
      session.abort()
      cancelAnimationFrame(frame)
      if (row.hasPointerCapture(id)) row.releasePointerCapture(id)
    }
    function track(x: number, y: number) {
      cancelAnimationFrame(frame)
      target.value = hit(x, y, source)
      if (!panel) return
      const box = panel.getBoundingClientRect()
      if (x < box.left || x > box.right || y < box.top || y > box.bottom) return
      // 主页面的固定搜索栏和播放条会遮住滚动区域的上下边缘。
      const shell = panel.classList.contains('shell-content') ? panel.parentElement : null
      const top = shell?.querySelector(':scope > .app-header')?.getBoundingClientRect().bottom ?? box.top
      const bottom = shell?.querySelector(':scope > .queue-dock')?.getBoundingClientRect().top ?? box.bottom
      const dy = y < top + 24 ? -8 : y > bottom - 24 ? 8 : 0
      if (dy && (dy < 0 ? panel.scrollTop > 0 : panel.scrollTop + panel.clientHeight < panel.scrollHeight))
        frame = requestAnimationFrame(() => { panel.scrollTop += dy; track(x, y) })
    }
    row.addEventListener('pointermove', event => {
      if (event.pointerId !== id) return
      if (moving.value === undefined) {
        if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) <= DRAG_THRESHOLD) return
        moving.value = source
        suppressClick = true
      }
      track(event.clientX, event.clientY)
    }, { signal })
    row.addEventListener('pointerup', event => {
      if (event.pointerId !== id) return
      const dest = moving.value === undefined ? undefined : hit(event.clientX, event.clientY, source)
      cancel()
      if (dest !== undefined) commit(source, dest)
    }, { signal })
    row.addEventListener('pointercancel', cancel, { signal })
    row.addEventListener('lostpointercapture', cancel, { signal })
    window.addEventListener('blur', cancel, { signal })
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      cancel()
    }, { capture: true, signal })
  }

  function wasDrag(e: MouseEvent) {
    const dragged = suppressClick && !!e.detail
    suppressClick = false
    return dragged
  }
  return { start, cancel, moving, target, wasDrag }
}
