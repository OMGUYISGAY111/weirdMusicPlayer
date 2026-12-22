import type { ObjectDirective } from 'vue'
import { pointerPosition } from './useProgress'
import type { Bindings, Sequence } from './interactions'

export const DRAG_THRESHOLD = 8
export const HOLD_MS = 550
const DOUBLE_MS = 300
export type GestureInput = ReturnType<typeof pointerPosition>

function listen(el: HTMLElement, bindings: Bindings, dispatch: (action: Sequence, input?: GestureInput) => void) {
  const controller = new AbortController()
  const { signal } = controller
  const { OnClick, OnDoubleClick, OnLongPress, OnWheelUp, OnWheelDown } = bindings
  let pending: number | undefined
  let hold: number | undefined
  let suppressClick = false

  function cancel() {
    window.clearTimeout(pending)
    pending = undefined
    window.clearTimeout(hold)
  }
  window.addEventListener('blur', cancel, { signal })
  el.addEventListener('pointercancel', cancel, { signal })
  if (OnLongPress) {
    let x = 0, y = 0
    function release() { window.clearTimeout(hold) }
    el.addEventListener('pointerdown', e => {
      if (e.button || !e.isPrimary) return
      release()
      suppressClick = false
      const input = pointerPosition(el, e)
      x = e.clientX
      y = e.clientY
      hold = window.setTimeout(() => {
        cancel()
        suppressClick = true
        dispatch(OnLongPress, input)
      }, HOLD_MS)
    }, { signal })
    el.addEventListener('pointermove', e => {
      if (Math.hypot(e.clientX - x, e.clientY - y) > DRAG_THRESHOLD) release()
    }, { signal })
    el.addEventListener('pointerleave', release, { signal })
    el.addEventListener('lostpointercapture', release, { signal })
    el.addEventListener('pointerup', release, { signal })
  }

  // 捕获阶段先决定是否交给原按钮。键盘和延迟重放的 click 不参与双击计时。
  if (OnClick || OnDoubleClick || OnLongPress) {
    el.addEventListener('click', e => {
      if (!OnClick && (!e.detail || (!OnDoubleClick && !suppressClick))) return
      e.stopPropagation()
      e.preventDefault()
      if (e.detail && suppressClick) {
        suppressClick = false
        return
      }
      const input = e.detail ? pointerPosition(el, e) : undefined
      if (!OnDoubleClick || !e.detail) {
        if (OnClick) dispatch(OnClick, input)
        return
      }
      if (pending !== undefined) {
        cancel()
        dispatch(OnDoubleClick, input)
        return
      }
      const button = (e.target as Element).closest('button')
      pending = window.setTimeout(() => {
        pending = undefined
        if (OnClick) dispatch(OnClick, input)
        else button?.click()
      }, DOUBLE_MS)
    }, { capture: true, signal })
    if (OnClick && el.matches('[role=button], [role=slider]')) {
      el.addEventListener('keydown', e => {
        if (e.key !== ' ' && e.key !== 'Enter') return
        e.preventDefault()
        if (!e.repeat) dispatch(OnClick)
      }, { signal })
    }
  }
  if (OnWheelUp || OnWheelDown) {
    el.addEventListener('wheel', e => {
      if (!e.deltaY || e.ctrlKey) return
      const action = e.deltaY < 0 ? OnWheelUp : OnWheelDown
      if (!action) return
      e.preventDefault()
      e.stopPropagation()
      dispatch(action, pointerPosition(el, e))
    }, { passive: false, signal })
  }
  return () => { cancel(); controller.abort() }
}

// 每个图层独立计时。换肤、收起图层和卸载都要撤销尚未执行的动作。
export function gestureDirective(dispatch: (action: Sequence, source: HTMLElement, input?: GestureInput) => void): ObjectDirective<HTMLElement, Bindings | undefined> {
  const active = new WeakMap<HTMLElement, () => void>()
  function reset(el: HTMLElement, bindings?: Bindings) {
    active.get(el)?.()
    active.delete(el)
    if (bindings) active.set(el, listen(el, bindings, (action, input) => dispatch(action, el, input)))
  }
  return {
    mounted: (el, { value }) => reset(el, value),
    updated(el, { value, oldValue }) { if (value !== oldValue) reset(el, value) },
    beforeUnmount: el => reset(el),
  }
}
