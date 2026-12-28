import { watch, type Ref } from 'vue'
import { host } from '@/bridge/host'
import { SKIN_SCALE, useSettingsStore } from '@/stores/settings'

/** 读取与皮肤相同的 CSS 椭圆圆角。原生窗口坐标统一用物理像素。 */
function surface(el: Element, scale: number) {
  const rect = el.getBoundingClientRect()
  const [rx, ry = rx] = getComputedStyle(el).borderTopLeftRadius.split(' ')
  // 百分比基于已缩放的矩形，像素圆角仍是模板的局部 CSS 尺寸。
  const zoom = el instanceof HTMLElement && el.offsetWidth ? rect.width / el.offsetWidth : 1
  const radius = (css: string, length: number) =>
    Math.round(parseFloat(css) * (css.endsWith('%') ? length / 100 : zoom) * scale)
  const x = Math.round(rect.left * scale)
  const y = Math.round(rect.top * scale)
  return {
    x, y, width: Math.round(rect.right * scale) - x, height: Math.round(rect.bottom * scale) - y,
    mask: el.getAttribute('data-desktop-mask') ?? undefined,
    radiusX: radius(rx, rect.width), radiusY: radius(ry, rect.height),
  }
}

export function useDesktopWindow(dock: Ref<HTMLElement | null>) {
  const settings = useSettingsStore()
  let screenScale = 0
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
    let anchor: { dialog: HTMLElement; x: number; y: number } | undefined
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const observer = new ResizeObserver(schedule)
    // 平移只改变位置，ResizeObserver 不会触发。
    const position = new MutationObserver(schedule)
    let tracked: HTMLElement | null = null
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
      const maxHeight = Math.floor(screen.availHeight * screenScale / scale)
      const activeSkin = settings.activeSkin
      const dialog = document.querySelector<HTMLElement>('[data-desktop-dialog]')
      const preview = dialog && dialog.hasAttribute('data-skin-preview')
      if (tracked !== dialog) {
        position.disconnect()
        tracked = dialog
        if (dialog) position.observe(dialog, { attributes: true, attributeFilter: ['style'] })
      }
      const bar = root.querySelector('.desktop-bar')
      const skin = root.querySelector('.player-frame > :first-child')
      if (!bar || !skin) return
      // 打开预览会改变原生窗口的大小和原点。只在首次测量、改变画布之前记住工具条的屏幕位置。
      if (dialog?.hasAttribute('data-align-toolbar')) {
        if (anchor?.dialog !== dialog) {
          const rect = bar.getBoundingClientRect()
          anchor = {
            dialog,
            x: window.screenX * screenScale + (rect.left + rect.width / 2) * scale,
            y: window.screenY * screenScale + (rect.top + rect.height / 2) * scale,
          }
        }
        const { width, height } = dialog.getBoundingClientRect()
        const x = (anchor.x - window.screenX * screenScale) / scale - width / 2
        // 原生窗口的透明部分可以超出工作区。先限制屏幕位置，避免碰到顶边时反复推移窗口。
        const { availTop = 0 } = screen as Screen & { availTop?: number }
        const top = Math.max(availTop * screenScale, anchor.y - height * scale / 2)
        // 预览画布沿窗口底边向上扩展，首帧先补上尚未生效的高度差。
        const y = (top - window.screenY * screenScale) / scale + maxHeight - innerHeight
        dialog.style.left = Math.max(0, Math.min(x, innerWidth - width)) + 'px'
        dialog.style.top = Math.max(0, Math.min(y, maxHeight - height)) + 'px'
      } else anchor = undefined
      // 调整倍率时固定画布和滑杆，只有皮肤的可见轮廓随倍率变化。
      const frameEl = bar.parentElement!
      const gap = parseFloat(getComputedStyle(frameEl).rowGap)
      const layoutSkin = activeSkin.kind === 'external' && activeSkin.layout
      const room = maxHeight - Math.ceil(bar.getBoundingClientRect().height + gap)
      settings.desktopScaleLimit = layoutSkin
        ? Math.max(1, Math.min(SKIN_SCALE.max, Math.floor(SKIN_SCALE.normal *
            Math.min(maxWidth / layoutSkin.width, room / layoutSkin.height))))
        : SKIN_SCALE.max
      const factor = Math.min(settings.skinFactor, maxWidth / activeSkin.desktopWidth)
      const width = preview && !anchor ? maxWidth : preview
        ? Math.min(maxWidth, Math.max(720, activeSkin.desktopWidth * SKIN_SCALE.max / SKIN_SCALE.normal))
        : Math.min(dialog && root.clientWidth || Math.max(activeSkin.desktopWidth * factor, 600), maxWidth)
      root.style.setProperty('--mp-template-zoom', String(factor))
      root.style.setProperty('--desktop-width', width + 'px')
      root.style.setProperty('--desktop-max-height', room + 'px')
      // 按皮肤和最大面板预留画布。面板开关只更新裁切区域，避免 CEF 在点击时重建渲染表面。
      const base = Array.from(frameEl.children)
        .filter(el => !el.matches('.feature-panel'))
        .reduce((sum, el) => sum + el.getBoundingClientRect().height + gap, 0)
      // 提前给展开高度留位置。拖动只改变 Region，窗口底边和指针坐标系保持稳定。
      const aspect = skin.matches('.layout-player.folding') ? Number(getComputedStyle(skin).getPropertyValue('--mp-aspect')) : 0
      const rect = skin.getBoundingClientRect()
      const reserved = aspect ? base - rect.height + rect.width / aspect : base
      const panelLimit = 540
      const height = preview ? maxHeight : Math.min(maxHeight, dialog && root.clientHeight || Math.max(680, Math.ceil(reserved) + panelLimit))
      root.style.setProperty('--desktop-height', height + 'px')
      // 只有面板放不下时才浮在皮肤内，避免始终为未打开的面板占用高度。
      const overlap = height - base < 200
      root.classList.toggle('panel-overlay', overlap)
      root.style.setProperty('--desktop-panel-height', Math.min(panelLimit, overlap ? room : height - base) + 'px')
      const elements = [...root.querySelectorAll('[data-desktop-surface]')]
      if (!skin.matches('[data-desktop-surface]') && !skin.querySelector('[data-desktop-surface]')) elements.push(skin)
      syncObservers([root, skin, ...elements, ...(dialog ? [dialog] : [])])
      const visible = dialog ? [dialog, ...(preview ? elements.filter(el => skin.contains(el)) : [])] : elements
      // CSS 平移不改变尺寸，ResizeObserver 无法感知中间帧。
      if (visible.some(el => el.hasAttribute('data-slide') &&
        el.getAnimations().some(a => a instanceof CSSTransition && a.transitionProperty === 'translate'))) schedule()
      const parts = visible.map(el => surface(el, scale)).filter(p => p.width && p.height)
      const layout = JSON.stringify({
        width: Math.ceil(width * scale),
        height: Math.ceil(height * scale),
        pinned: settings.pinned,
        fullWorkArea: !!preview && !anchor,
        parts,
      })
      if (layout === previous) return
      previous = layout
      // 高皮肤贴近屏幕顶边时，宿主可能只移动窗口而不触发 resize。
      void send(layout).then(() => { if (anchor && lastScale) schedule() })
    }

    const changes = new MutationObserver(schedule)
    changes.observe(root, { childList: true, subtree: true, attributeFilter: ['data-desktop-mask', 'data-desktop-surface', 'data-slide'] })
    changes.observe(document.body, { childList: true })
    const off = watch(() => [settings.activeSkin, settings.skinFactor, settings.pinned, settings.open], schedule, { flush: 'post' })
    window.addEventListener('resize', schedule)
    schedule()
    cleanup(() => {
      lastScale = 0
      screenScale = 0
      off()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      changes.disconnect()
      observer.disconnect()
      position.disconnect()
      settings.desktopScaleLimit = SKIN_SCALE.max
      root.classList.remove('panel-overlay')
      root.style.removeProperty('--desktop-width')
      root.style.removeProperty('--mp-template-zoom')
      root.style.removeProperty('--desktop-max-height')
      root.style.removeProperty('--desktop-height')
      root.style.removeProperty('--desktop-panel-height')
      void send('')
    })
  }, { flush: 'post' })

  // CEF 注入的鼠标事件可能以物理像素报告 screenX。用客户区坐标叠加窗口的逻辑位置，
  // 同时补偿页面缩放，避免等比调整窗口时把窗口自身的移动算作鼠标位移。
  return (event: PointerEvent) => event.clientX + window.screenX * (screenScale || window.devicePixelRatio) / window.devicePixelRatio
}
