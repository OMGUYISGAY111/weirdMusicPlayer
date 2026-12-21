import { nextTick, onScopeDispose, type Ref } from 'vue'
import { DRAWER_PROGRESS } from './layout'

// 只等待布局自带的有限过渡。自定义样式、循环旋转和音乐信号不阻塞动作序列。
const properties = new Set(['filter', 'translate', DRAWER_PROGRESS, 'width', 'height'])

export function useSkinMotion(canvas: Ref<HTMLElement | undefined>) {
  const pending = new Map<string, () => void>()

  function cancel(group: string) {
    pending.get(group)?.()
  }
  function cancelAll() {
    for (const stop of pending.values()) stop()
  }
  onScopeDispose(cancelAll)

  function scheduleClose(group: string, seconds: number, close: () => void) {
    cancel(group)
    const timer = setTimeout(() => {
      if (pending.get(group) !== stop) return
      pending.delete(group)
      close()
    }, seconds * 1000)
    function stop() {
      clearTimeout(timer)
      pending.delete(group)
    }
    pending.set(group, stop)
  }

  function waitDrawer(group: string): Promise<boolean> {
    cancel(group)
    return new Promise(resolve => {
      let frame: number | undefined
      const stop = () => finish(false)
      function finish(completed: boolean) {
        // 旧过渡可能在反向或重开之后才结束，不能清掉新等待。
        if (pending.get(group) !== stop) return
        pending.delete(group)
        if (frame !== undefined) cancelAnimationFrame(frame)
        resolve(completed)
      }
      function collect() {
        frame = undefined
        const root = canvas.value
        if (!root) return finish(false)
        const elements = [root, ...root.querySelectorAll<HTMLElement>('.piece[data-group]')]
        const transitions = elements.filter(el => el.dataset.group === group)
          .flatMap(el => el.getAnimations())
          .filter(a => a instanceof CSSTransition && properties.has(a.transitionProperty))
        // 取消等待不强停 CSS，让浏览器从当前位置平滑反向。无过渡时直接继续。
        Promise.all(transitions.map(a => a.finished)).then(() => finish(true), () => finish(false))
      }

      pending.set(group, stop)
      // Vue 更新 DOM 后，TransitionGroup 在第二帧切换进出场类。
      void nextTick(() => {
        if (pending.get(group) !== stop) return
        frame = requestAnimationFrame(() => { frame = requestAnimationFrame(collect) })
      })
    })
  }

  return { waitDrawer, scheduleClose, cancel, cancelAll }
}
