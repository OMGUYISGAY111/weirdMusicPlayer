import { watch, type Ref } from 'vue'
import { host } from '@/bridge/host'
import { useSettingsStore } from '@/stores/settings'

/** 读取与皮肤相同的 CSS 椭圆圆角。原生窗口坐标统一用物理像素。 */
function surface(el: Element, scale: number) {
  const rect = el.getBoundingClientRect()
  const [rx, ry = rx] = getComputedStyle(el).borderTopLeftRadius.split(' ')
  const radius = (css: string, length: number) =>
    Math.round(parseFloat(css) * (css.endsWith('%') ? length / 100 : 1) * scale)
  const x = Math.round(rect.left * scale)
  const y = Math.round(rect.top * scale)
  return {
    x, y, width: Math.round(rect.right * scale) - x, height: Math.round(rect.bottom * scale) - y,
    radiusX: radius(rx, rect.width), radiusY: radius(ry, rect.height),
  }
}

export function useDesktopWindow(dock: Ref<HTMLElement | null>) {
  const settings = useSettingsStore()
  // 同时只发一个请求。尺寸快速变化或退出时，只留下最后一份布局。
  let pending: string | undefined
  let sending = false
  async function send(layout: string) {
    pending = layout
    if (sending) return
    sending = true
    try {
      while (pending !== undefined) {
        const current = pending
        pending = undefined
        const ok = await host.setDesktopLayout(current)
        if (!ok && current && pending === undefined) settings.setDesktop(false)
      }
    } finally { sending = false }
  }

  watch(() => settings.desktop, (active, _, cleanup) => {
    const root = dock.value
    if (!root || !active) return
    let previous = ''
    let frame = 0
    let lastScale = 0
    let screenScale = 0
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const observer = new ResizeObserver(schedule)
    const observed = new Set<Element>()
    const syncObservers = (elements: Element[]) => {
      for (const el of observed) {
        if (!elements.includes(el)) { observer.unobserve(el); observed.delete(el) }
      }
      for (const el of elements) {
        if (!observed.has(el)) { observer.observe(el); observed.add(el) }
      }
    }
    function measure() {
      frame = 0
      if (!root || !settings.desktop) return
      const scale = window.devicePixelRatio
      // screen.avail* 使用系统逻辑像素，页面缩放只影响 CSS 像素与物理像素的比例。
      if (lastScale !== scale) {
        lastScale = scale
        screenScale = 0
        void host.info().then(({ deviceDpi }) => {
          if (lastScale !== scale) return
          screenScale = deviceDpi ? deviceDpi / 96 : scale
          schedule()
        })
        return
      }
      if (!screenScale) return
      const maxWidth = Math.floor(screen.availWidth * screenScale / scale)
      const activeSkin = settings.activeSkin
      // 窄画布两侧给设置和歌单预留透明空间，原生裁切仍按实际可见表面。
      const minWidth = activeSkin.kind === 'external' && activeSkin.layout ? 600 : 0
      const width = Math.min(Math.max(activeSkin.desktopWidth, minWidth), maxWidth)
      const dialog = document.querySelector('[data-desktop-dialog]')
      const maxHeight = Math.floor(screen.availHeight * screenScale / scale)
      root.style.setProperty('--desktop-width', width + 'px')
      root.style.setProperty('--desktop-max-height', maxHeight + 'px')
      const bar = root.querySelector('.desktop-bar')
      const skin = root.querySelector('.player-frame > :first-child')
      if (!bar || !skin) return
      // 按皮肤和最大面板预留画布。面板开关只更新裁切区域，避免 CEF 在点击时重建渲染表面。
      const frameEl = bar.parentElement!
      const gap = parseFloat(getComputedStyle(frameEl).rowGap)
      const base = Array.from(frameEl.children)
        .filter(el => !el.matches('.feature-panel'))
        .reduce((sum, el) => sum + el.getBoundingClientRect().height + gap, 0)
      const panelLimit = 540
      const height = Math.min(maxHeight, Math.max(680, Math.ceil(base) + panelLimit))
      root.style.setProperty('--desktop-height', height + 'px')
      root.style.setProperty('--desktop-panel-height', Math.max(0, Math.min(panelLimit, height - base)) + 'px')
      const elements = [...root.querySelectorAll('[data-desktop-surface]')]
      if (!skin.matches('[data-desktop-surface]') && !skin.querySelector('[data-desktop-surface]')) elements.push(skin)
      syncObservers([root, skin, ...elements, ...(dialog ? [dialog] : [])])
      const parts = elements.map(el => surface(el, scale)).filter(p => p.width && p.height)
      const layout = JSON.stringify({
        width: Math.ceil(width * scale),
        height: Math.ceil(height * scale),
        pinned: settings.pinned,
        parts: dialog ? [surface(dialog, scale)] : parts,
      })
      if (layout === previous) return
      previous = layout
      void send(layout)
    }

    const changes = new MutationObserver(schedule)
    changes.observe(root, { childList: true, subtree: true })
    changes.observe(document.body, { childList: true })
    const off = watch(() => [settings.activeSkin, settings.pinned, settings.open], schedule, { flush: 'post' })
    window.addEventListener('resize', schedule)
    schedule()
    cleanup(() => {
      lastScale = 0
      off()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      changes.disconnect()
      observer.disconnect()
      root.style.removeProperty('--desktop-width')
      root.style.removeProperty('--desktop-max-height')
      root.style.removeProperty('--desktop-height')
      root.style.removeProperty('--desktop-panel-height')
      void send('')
    })
  }, { flush: 'post' })
}
