import { ref, watch, type Ref } from 'vue'
import type { LayoutPlayerProps } from './useLayoutState'

const BUTTON_TARGET = 36

// 按实际 CSS 像素计算，滑杆的透明输入区也算障碍。每对控件在间距较大的轴上各取一半。
function fitButtonTargets(root: HTMLElement) {
  const targets = Array.from(root.querySelectorAll<HTMLElement>('button:not(.embedded-queue button), input, select, [data-interactive]:not(:has(button))'), el => ({
    el, rect: el.getBoundingClientRect(),
  })).filter(t => t.rect.width && t.rect.height)
  for (const { el, rect: r } of targets) {
    if (!(el instanceof HTMLButtonElement) || el.closest('.embedded-queue, .effect-selector')) continue
    let left = Math.max(0, (BUTTON_TARGET - r.width) / 2), right = left
    let top = Math.max(0, (BUTTON_TARGET - r.height) / 2), bottom = top
    for (const { rect: other } of targets) {
      if (other === r) continue
      const dx = Math.max(other.left - r.right, r.left - other.right)
      const dy = Math.max(other.top - r.bottom, r.top - other.bottom)
      if (dx < 0 && dy < 0) {
        left = right = top = bottom = 0
        break
      }
      if (dx >= dy) {
        if (other.left >= r.right) right = Math.min(right, dx / 2)
        else left = Math.min(left, dx / 2)
      } else if (other.top >= r.bottom) bottom = Math.min(bottom, dy / 2)
      else top = Math.min(top, dy / 2)
    }
    const inset = [top, right, bottom, left]
    const expand = inset.some(Boolean) && !el.closest('.hotspot, .rotated')
    el.toggleAttribute('data-expanded-hit', expand)
    el.style.setProperty('--mp-hit-inset', expand ? inset.map(n => -n + 'px').join(' ') : '')
  }
}

// 实际命中与功能占位复用同一份裁切结果。
export function useLayoutTargets(props: LayoutPlayerProps, canvas: Ref<HTMLElement | undefined>,
  visible: Readonly<Ref<readonly unknown[]>>) {
  const clipped = ref(new Set<string>())
  watch([canvas, () => props.layout], ([root], _, cleanup) => {
    if (!root) return
    const observer = new ResizeObserver(() => fitButtonTargets(root))
    observer.observe(root)
    cleanup(() => observer.disconnect())
  }, { flush: 'post' })

  function fitTargets() {
    if (canvas.value) fitButtonTargets(canvas.value)
  }
  watch([canvas, visible], ([root], _, cleanup) => {
    fitTargets()
    if (!root || props.editing || props.preview || !props.layout.items.some(p => p.clip)) return
    // overflow: clip 能挡住鼠标，但 Tab 仍能进入画框外的控件。由浏览器合并各级裁切和滑动。
    const parts = root.querySelectorAll<HTMLElement>('.clipped .piece:not([data-container], .drawer-leave-active)')
    const observer = new IntersectionObserver(entries => {
      for (const { target, intersectionRatio } of entries) {
        if (!(target instanceof HTMLElement) || target.classList.contains('drawer-leave-active')) continue
        target.inert = !intersectionRatio
        const key = target.dataset.part!
        if (target.inert) clipped.value.add(key)
        else clipped.value.delete(key)
      }
    }, { root, threshold: 0.001 })
    parts.forEach(el => observer.observe(el))
    cleanup(() => {
      observer.disconnect()
      clipped.value.clear()
      parts.forEach(el => { el.inert = false })
    })
  }, { flush: 'post' })

  return { clipped, fitTargets }
}
