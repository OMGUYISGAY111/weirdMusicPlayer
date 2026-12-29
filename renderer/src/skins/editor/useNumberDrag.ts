import { onBeforeUnmount, ref } from 'vue'
import { host } from '@/bridge/host'
import { DRAG_THRESHOLD } from '../gestures'
import type { LayoutDocument } from '../layoutEdit'
import type { useLayoutDocument } from './useLayoutDocument'

// 浏览器锁定期间使用相对移动量，屏幕边界不会截断拖动。未授权时仍可用指针捕获。
export function useNumberDrag(draft: ReturnType<typeof useLayoutDocument>,
  build: (doc: LayoutDocument, key: string, value: string) => string) {
  const cursor = ref<{ left: string; top: string; visibility?: 'hidden' }>()
  let cancel: (() => void) | undefined
  onBeforeUnmount(() => cancel?.())

  function start(event: PointerEvent) {
    if (event.button || event.pointerType !== 'mouse' || cancel) return
    const target = event.target as HTMLElement
    const input = target.closest('label,.property')?.querySelector<HTMLInputElement>('input[type=number]')
    if (!input?.name || input.disabled || input.readOnly || !Number.isFinite(input.valueAsNumber)) return
    // 右侧箭头只是背景，整框可拖。聚焦后仍允许拖选文字。
    if (target === input && document.activeElement === input) return
    const native = host.canWrapEditorPointer
    const initial = input.valueAsNumber
    const step = Number(input.step) || 1
    const min = input.min ? Number(input.min) : -Infinity
    const max = input.max ? Number(input.max) : Infinity
    const controller = new AbortController()
    const options = { signal: controller.signal, capture: true }
    let distance = 0
    let wrapFrame = 0
    let locked = false
    let last = initial
    // pointerdown 可以带小数，mousemove 的 clientX 取整。统一原点并计入越过阈值前的位移。
    const origin = Math.floor(event.clientX)
    let at = origin

    const finish = (rollback: boolean) => {
      if (controller.signal.aborted) return
      controller.abort()
      cancelAnimationFrame(wrapFrame)
      cancel = undefined
      if (document.pointerLockElement === input) document.exitPointerLock()
      if (input.hasPointerCapture(event.pointerId)) input.releasePointerCapture(event.pointerId)
      if (!cursor.value) return
      cursor.value = undefined
      draft.finishEdit(rollback)
    }
    cancel = () => finish(true)
    const move = (e: MouseEvent) => {
      if (!(e.buttons & 1)) return finish(true)
      const dx = locked ? e.movementX : e.clientX - at
      if (!cursor.value) {
        if (Math.abs(e.clientX - origin) <= DRAG_THRESHOLD) return
        input.blur()
        draft.beginEdit()
        input.setPointerCapture(event.pointerId)
        // 在拖动形成后再请求，点击和键盘输入保持原样。
        if (!native) try {
          input.requestPointerLock()?.then(() => {
            if (controller.signal.aborted && document.pointerLockElement === input) document.exitPointerLock()
          }).catch(() => {})
        } catch { /* 部分宿主仅支持捕获 */ }
      }
      // CEF 的锁定请求可能被拒绝。由宿主只在物理屏幕边缘换边，忽略那一次跳跃。
      at = e.clientX
      if (native && cursor.value && Math.abs(dx) > screen.width / 2) return
      if (native && !wrapFrame && (e.clientX <= 1 || e.clientX >= innerWidth - 2)) {
        wrapFrame = requestAnimationFrame(() => {
          wrapFrame = 0
          void host.wrapEditorPointer()
        })
      }
      distance += dx
      const wrap = (event.clientX + distance) % innerWidth
      cursor.value = { left: (wrap < 0 ? wrap + innerWidth : wrap) + 'px', top: event.clientY + 'px', visibility: locked ? undefined : 'hidden' }
      const value = Math.max(min, Math.min(max, +(initial + Math.trunc(distance / 3) * step).toFixed(6)))
      if (last === value) return
      last = value
      draft.previewEdit(doc => value === initial ? doc.text : build(doc, input.name, String(value)))
    }
    document.addEventListener('mousemove', move, options)
    document.addEventListener('mouseup', e => { if (!e.button) finish(false) }, options)
    document.addEventListener('pointercancel', e => { if (e.pointerId === event.pointerId) finish(true) }, options)
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === input) {
        locked = true
        // 只有真正锁定后，系统光标才会消失，此时改用同图的虚拟光标。
        if (cursor.value) cursor.value.visibility = undefined
      } else if (locked) finish(true)
    }, options)
    window.addEventListener('blur', cancel, { signal: controller.signal })
    window.addEventListener('keydown', e => {
      if (!cursor.value) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.key === 'Escape') finish(true)
    }, options)
  }
  return { cursor, start }
}
