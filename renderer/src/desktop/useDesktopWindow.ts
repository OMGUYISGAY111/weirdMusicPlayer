import { ref, watch, type Ref } from 'vue'
import { host, type HostInfo } from '@/bridge/host'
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
    frame: el.hasAttribute('data-desktop-frame') ? Number(el.getAttribute('data-desktop-frame')) : undefined,
    radiusX: radius(rx, rect.width), radiusY: radius(ry, rect.height),
  }
}

export function useDesktopWindow(dock: Ref<HTMLElement | null>) {
  const settings = useSettingsStore()
  let screenScale = 0
  // 同时只发一个请求。尺寸快速变化或退出时，只留下最后一份布局。
  let pending: string | undefined
  const sending = ref(false)
  async function send(layout: string) {
    pending = layout
    if (sending.value) return
    sending.value = true
    try {
      while (pending !== undefined) {
        const current = pending
        pending = undefined
        const ok = await host.setDesktopLayout(current)
        if (!ok && current && pending === undefined) settings.setDesktop(false)
      }
    } finally { sending.value = false }
  }

  watch(() => settings.desktop, (active, _, cleanup) => {
    const root = dock.value
    if (!root || !active) return
    let previous = ''
    let frame = 0
    let lastScale = 0
    let preview: { dialog: HTMLElement; position?: HostInfo['desktopPosition']; bar: DOMRect } | undefined
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    const observer = new ResizeObserver(schedule)
    // 平移只改变位置，ResizeObserver 不会触发。
    const dialogMoves = new MutationObserver(schedule)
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
      const activeSkin = settings.activeSkin
      const dialog = document.querySelector<HTMLElement>('[data-desktop-dialog]')
      if (tracked !== dialog) {
        dialogMoves.disconnect()
        tracked = dialog
        if (dialog) {
          // 只跟踪窗口移动和滑杆/轮播切换。卡片内部的预览变化不影响原生轮廓。
          dialogMoves.observe(dialog, { attributeFilter: ['style', 'class'] })
        }
      }
      const bar = root.querySelector('.desktop-bar')
      const skin = root.querySelector('.player-frame > :first-child')
      if (!bar || !skin) return
      // 只在进入预览时读一次。此时工具条仍在原窗口内，原生锚点不受面板和贴边限制影响。
      if (dialog?.hasAttribute('data-skin-preview')) {
        if (preview?.dialog !== dialog) {
          const opened = { dialog, bar: bar.getBoundingClientRect() }
          preview = opened
          void host.info().then(({ desktopPosition }) => {
            if (preview !== opened || !lastScale) return
            const { availLeft = 0, availTop = 0 } = screen as Screen & { availLeft?: number; availTop?: number }
            const left = (window.screenX - availLeft) * screenScale
            const top = (window.screenY - availTop) * screenScale
            preview.position = desktopPosition ?? {
              left, top, x: left + innerWidth * scale / 2, y: top + innerHeight * scale,
              width: screen.availWidth * screenScale, height: screen.availHeight * screenScale,
            }
            schedule()
          })
        }
        if (!preview.position) return
      } else preview = undefined
      const position = preview?.position
      const maxWidth = Math.floor((position?.width ?? screen.availWidth * screenScale) / scale)
      const maxHeight = Math.floor((position?.height ?? screen.availHeight * screenScale) / scale)
      if (preview && position && dialog?.hasAttribute('data-align-toolbar')) {
        const rect = preview.bar
        const { width, height } = dialog.getBoundingClientRect()
        const x = position.left / scale + rect.left + (rect.width - width) / 2
        const y = position.top / scale + rect.top + (rect.height - height) / 2
        dialog.style.left = Math.max(0, Math.min(x, maxWidth - width)) + 'px'
        dialog.style.top = Math.max(0, Math.min(y, maxHeight - height)) + 'px'
        dialog.style.setProperty('--picker-x', (position.centerX ?? position.width / 2) / scale + 'px')
        dialog.style.setProperty('--picker-y', (position.centerY ?? position.height / 2) / scale + 'px')
      }
      const frameEl = bar.parentElement!
      const gap = parseFloat(getComputedStyle(frameEl).rowGap)
      const layoutSkin = activeSkin.kind === 'external' && activeSkin.layout
      const room = maxHeight - Math.ceil(bar.getBoundingClientRect().height + gap)
      settings.desktopScaleLimit = layoutSkin
        ? Math.max(1, Math.min(SKIN_SCALE.max, Math.floor(SKIN_SCALE.normal *
            Math.min(maxWidth / layoutSkin.width, room / layoutSkin.height))))
        : SKIN_SCALE.max
      const factor = Math.min(settings.skinFactor, maxWidth / activeSkin.desktopWidth)
      const playerWidth = Math.min(maxWidth, Math.max(600, activeSkin.desktopWidth * factor))
      const width = position ? maxWidth : Math.min(maxWidth, dialog && root.clientWidth || playerWidth)
      // 原生画布覆盖工作区，播放器仍按普通窗口的宽度和底边中心定位。
      frameEl.style.width = position ? playerWidth + 'px' : ''
      if (position) {
        // 与 DesktopWindow.Place 一样，先得到物理宽度，奇数宽度的中心向下取整。
        const pixels = Math.ceil(playerWidth * scale)
        const left = Math.max(0, Math.min(position.x - Math.floor(pixels / 2), position.width - pixels))
        frameEl.style.left = (left / scale - (width - playerWidth) / 2) + 'px'
      } else frameEl.style.left = ''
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
      frameEl.style.bottom = position
        ? Math.max(0, Math.min(height - position.y / scale, height - frameEl.getBoundingClientRect().height)) + 'px' : ''
      const elements = [...root.querySelectorAll('[data-desktop-surface]')]
      if (!skin.matches('[data-desktop-surface]') && !skin.querySelector('[data-desktop-surface]')) elements.push(skin)
      syncObservers([root, skin, ...elements, ...(dialog ? [dialog] : [])])
      const cards = dialog?.querySelectorAll('[data-desktop-card]')
      const overlay = cards?.length ? [...cards] : dialog ? [dialog] : []
      const visible = dialog ? [...overlay, ...(preview ? elements.filter(el => skin.contains(el)) : [])] : elements
      // CSS 平移不改变尺寸，ResizeObserver 无法感知中间帧。
      if (visible.some(el => el.hasAttribute('data-slide') &&
        el.getAnimations().some(a => a instanceof CSSTransition && a.transitionProperty === 'translate'))) schedule()
      // 动画只扩展当前播放器的区域，不纳入设置卡片、缩略图或窗口尺寸测量。
      const parts = visible.map(el => surface(el, scale)).filter(p => p.width && p.height)
      if (!dialog || preview) {
        for (const el of skin.querySelectorAll('[data-desktop-frame]')) {
          if (parts.length >= 24) break
          const part = surface(el, scale)
          if (part.width && part.height) parts.push(part)
        }
      }
      const layout = JSON.stringify({
        width: position?.width ?? Math.ceil(width * scale),
        height: position?.height ?? Math.ceil(height * scale),
        pinned: settings.pinned,
        fullWorkArea: !!position,
        skinDrag: !!position && dialog?.hasAttribute('data-align-toolbar'),
        parts,
      })
      if (layout === previous) return
      previous = layout
      void send(layout)
    }

    const changes = new MutationObserver(records => {
      if (!frame && records.some(r => r.attributeName === 'data-desktop-frame')) measure()
      else schedule()
    })
    changes.observe(root, { childList: true, subtree: true, attributeFilter: ['data-desktop-mask', 'data-desktop-surface', 'data-desktop-frame', 'data-slide'] })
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
      dialogMoves.disconnect()
      settings.desktopScaleLimit = SKIN_SCALE.max
      const frameEl = root.querySelector<HTMLElement>('.player-frame')
      if (frameEl) frameEl.style.width = frameEl.style.left = frameEl.style.bottom = ''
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
  const pointerX = (event: PointerEvent) => event.clientX + window.screenX * (screenScale || window.devicePixelRatio) / window.devicePixelRatio
  return { pointerX, sending }
}
