import { computed, nextTick, ref, shallowRef, type Ref } from 'vue'
import { DRAG_THRESHOLD } from '../gestures'
import type { SkinPart } from '../layout'
import { dragBox, dragCanvas, editSection, placePart, selectionRoots, type Handle } from '../layoutEdit'
import { ancestors, canvasBox, parentKey } from '../layoutGeometry'
import { resolveState, statePosition } from '../states'
import type { SkinPlayer } from '../usePlayer'
import type { useLayoutDocument } from './useLayoutDocument'

type Anchor = { x: number; y: number; clientX: number; clientY: number }
const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const zoomSteps = [.25, .5, .75, 1, 1.5, 2, 3, 4, 6, 8]
const gridStep = 8
type Guides = { x?: number; y?: number }
type Box = ReturnType<typeof canvasBox>

function marks(start: number, size: number) {
  return [start, start + size / 2, start + size]
}

function nearest(points: number[], targets: number[], tolerance: number) {
  let delta = 0, line: number | undefined
  for (const point of points) {
    for (const target of targets) {
      const distance = Math.abs(target - point)
      if (distance > tolerance) continue
      tolerance = distance
      delta = target - point
      line = target
    }
  }
  return { delta, line }
}

function boxStyle(p: { x: number; y: number; width: number; height: number }, canvas: { width: number; height: number }) {
  const { x, y } = p
  return { left: x / canvas.width * 100 + '%', top: y / canvas.height * 100 + '%',
    width: p.width / canvas.width * 100 + '%', height: p.height / canvas.height * 100 + '%' }
}

// 画布只维护本次指针操作和视图倍率。连续预览、取消和单步撤销由同一份编辑文档处理。
export function useLayoutCanvas(draft: ReturnType<typeof useLayoutDocument>, player: SkinPlayer, editor: {
  board: Ref<HTMLElement | undefined>
  frame: Ref<HTMLElement | undefined>
  items: Readonly<Ref<SkinPart[]>>
  item: Readonly<Ref<SkinPart | undefined>>
  extra: Readonly<Ref<string[]>>
  saving: Readonly<Ref<boolean>>
  select(key: string, event?: MouseEvent): void
  change(text: string, key?: string | null): boolean
}) {
  const { doc, layout, message, beginEdit, previewEdit, finishEdit } = draft
  const { board, frame, items, item, extra, saving, select, change } = editor
  const stretch = ref(true)
  const snap = ref(false)
  const guides = shallowRef<Guides>({})
  let lastClick: { x: number; y: number; key: string } | undefined
  const zoom = ref(0)

  const hotspotKey = ref('')
  const drag = shallowRef<{ id: number; x: number; y: number; factor: number; moving: SkinPart[]; clickKey?: string; handle: Handle; anchor: Anchor; targets?: ReturnType<typeof alignmentTargets> }>()
  const drawing = ref<{ id: number; x: number; y: number; endX: number; endY: number }>()
  const interacting = computed(() => !!drag.value || !!drawing.value)
  const drawnBox = computed(() => {
    const d = drawing.value
    if (!d) return
    return { x: Math.min(d.x, d.endX), y: Math.min(d.y, d.endY),
      width: Math.abs(d.endX - d.x), height: Math.abs(d.endY - d.y) }
  })
  function displayBox(p: SkinPart) {
    const box = canvasBox(items.value, p)
    for (const layer of [p, ...ancestors(items.value, p)]) {
      Object.assign(box, statePosition(box, resolveState(layer, player).values))
    }
    return box
  }
  const selection = computed(() => {
    const canvas = layout.value
    const p = drawnBox.value ?? (item.value && displayBox(item.value))
    if (!p || !canvas) return
    return boxStyle(p, canvas)
  })

  function secondaryStyle(part: SkinPart) {
    return boxStyle(displayBox(part), layout.value!)
  }

  function movingRoots(current: SkinPart) {
    if (!extra.value.length) return [current]
    return selectionRoots(items.value, [current, ...items.value.filter(p => extra.value.includes(p.key))])
  }

  // 在按下时固定参考层，不将随选区一起移动的层当成目标。
  function alignmentTargets(moving: SkinPart[]) {
    const part = moving[0]
    const visible = new Set(Array.from(frame.value!.querySelectorAll<HTMLElement>('.piece:not(.off-level)'))
      .filter(el => el.getClientRects().length).map(el => el.dataset.part))
    const boxes = items.value.filter(p => visible.has(p.key) && !moving.includes(p) && !ancestors(items.value, p).some(a => moving.includes(a)))
      .map(displayBox)
    boxes.push({ x: 0, y: 0, width: layout.value!.width, height: layout.value!.height })
    const origin = displayBox(part)
    return {
      x: boxes.flatMap(b => marks(b.x, b.width)), y: boxes.flatMap(b => marks(b.y, b.height)),
      offsetX: origin.x - part.x, offsetY: origin.y - part.y,
    }
  }

  function alignBox(box: Box, handle: Handle, targets: ReturnType<typeof alignmentTargets>, tx: number, ty: number) {
    const xs = marks(box.x + targets.offsetX, box.width)
    const ys = marks(box.y + targets.offsetY, box.height)
    const x = nearest(handle === 'move' ? xs : handle.includes('w') ? [xs[0]] : handle.includes('e') ? [xs[2]] : [], targets.x, tx)
    const y = nearest(handle === 'move' ? ys : handle.includes('n') ? [ys[0]] : handle.includes('s') ? [ys[2]] : [], targets.y, ty)
    return { x, y }
  }

  // 拖画布时锁定开始时的比例，松手后再恢复适应窗口。
  const viewScale = computed(() => drag.value && !drag.value.moving.length ? 1 / drag.value.factor : zoom.value)
  function keepAnchor(anchor: Anchor) {
    void nextTick(() => {
      if (!board.value || !frame.value || !viewScale.value) return
      const rect = frame.value.getBoundingClientRect()
      board.value.scrollBy(rect.left + rect.width * anchor.x - anchor.clientX,
        rect.top + rect.height * anchor.y - anchor.clientY)
    })
  }
  function zoomAt(event: WheelEvent) {
    if (!event.deltaY || interacting.value || !frame.value || !layout.value) return
    const rect = frame.value.getBoundingClientRect()
    const current = rect.width / layout.value.width
    const ticks = event.deltaY / (event.deltaMode === 1 ? 3 : event.deltaMode === 2 ? 1 : 100)
    const ratio = 1.2 ** -Math.max(-3, Math.min(3, ticks))
    const scale = Math.min(Math.max(current, 8), Math.max(Math.min(current, .05), current * ratio))
    if (scale === current) return
    zoom.value = Math.round(scale * 1000) / 1000
    const clientX = Math.max(rect.left, Math.min(rect.right, event.clientX))
    const clientY = Math.max(rect.top, Math.min(rect.bottom, event.clientY))
    keepAnchor({ x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height, clientX, clientY })
  }
  function chooseZoom(event: Event) {
    if (!board.value || drag.value) return
    zoom.value = Number((event.target as HTMLSelectElement).value)
    const r = board.value.getBoundingClientRect()
    keepAnchor({ x: .5, y: .5, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })
  }
  function stepFor(event: PointerEvent) {
    return snap.value && !event.altKey ? gridStep : 1
  }
  function point(event: PointerEvent) {
    const rect = frame.value!.getBoundingClientRect()
    const step = stepFor(event)
    const limit = (position: number, max: number) => Math.max(0, Math.min(max, Math.round(position * max / step) * step))
    return { x: limit((event.clientX - rect.left) / rect.width, layout.value!.width),
      y: limit((event.clientY - rect.top) / rect.height, layout.value!.height) }
  }
  function hitStack(event: PointerEvent) {
    // 用浏览器的绘制顺序和裁切结果，避免把筛掉的层、被裁掉的部分也算进去。
    return document.elementsFromPoint(event.clientX, event.clientY)
      .filter((el): el is HTMLElement => el.matches('.piece[data-part]:not(.off-level)') && frame.value!.contains(el))
      .map(el => el.dataset.part!)
  }
  function begin(event: PointerEvent) {
    if (event.button !== 0 || saving.value || interacting.value || !frame.value || !doc.value) return
    const previous = lastClick
    lastClick = undefined
    if (hotspotKey.value) {
      frame.value.focus({ preventScroll: true })
      frame.value.setPointerCapture(event.pointerId)
      const { x, y } = point(event)
      drawing.value = { id: event.pointerId, x, y, endX: x, endY: y }
      return
    }
    const target = event.target as HTMLElement
    const handle = target.dataset.handle as Handle | undefined
    let clickKey: string | undefined
    let moving: SkinPart[] = []
    if (!handle) {
      const key = target.closest<HTMLElement>('.piece')?.dataset.part ?? 'window'
      if (event.ctrlKey || event.metaKey || event.shiftKey) return select(key, event)
      const stack = hitStack(event)
      const hit = items.value.find(p => p.key === key)
      const current = item.value
      const index = current ? stack.indexOf(current.key) : -1
      if (current && extra.value.length && hit) {
        const roots = movingRoots(current)
        const anchor = [hit, ...ancestors(items.value, hit)].find(p => roots.includes(p))
          ?? roots.find(p => stack.includes(p.key))
        if (anchor) moving = [anchor, ...roots.filter(p => p !== anchor)]
      }
      // 即便上面盖着别的图层，拖动仍操作已选层。只有原地单击才向下轮选。
      if (moving.length) {
        clickKey = key
      } else if (current && !extra.value.length && hit && (index >= 0 || ancestors(items.value, hit).includes(current))) {
        const repeat = previous?.key === current.key && Math.hypot(previous.x - event.clientX, previous.y - event.clientY) <= DRAG_THRESHOLD
        const next = repeat && index >= 0 ? stack[(index + 1) % stack.length] : key
        if (stack.length > 1 || next !== current.key) clickKey = next
      } else {
        select(key)
        if (stack.length > 1) clickKey = key
      }
    }
    frame.value.focus({ preventScroll: true })
    if (!item.value && !handle) return
    const rect = frame.value.getBoundingClientRect()
    const x = handle?.includes('w') ? 1 : 0
    const y = handle?.includes('n') ? 1 : 0
    frame.value.setPointerCapture(event.pointerId)
    beginEdit()
    if (!moving.length && item.value) moving = [item.value]
    drag.value = { id: event.pointerId, x: event.clientX, y: event.clientY, handle: handle ?? 'move',
      factor: doc.value.layout.width / rect.width, moving, clickKey,
      targets: moving.length ? alignmentTargets(moving) : undefined,
      anchor: { x, y, clientX: rect.left + x * rect.width, clientY: rect.top + y * rect.height } }
    if (!item.value) keepAnchor(drag.value.anchor)
  }
  function move(event: PointerEvent) {
    if (drawing.value?.id === event.pointerId) {
      const { x, y } = point(event)
      drawing.value.endX = x
      drawing.value.endY = y
      return
    }
    const d = drag.value
    if (!d || d.id !== event.pointerId) return
    if (d.clickKey) {
      if (Math.hypot(event.clientX - d.x, event.clientY - d.y) <= DRAG_THRESHOLD) return
      d.clickKey = undefined
    }
    const dx = (event.clientX - d.x) * d.factor, dy = (event.clientY - d.y) * d.factor
    const step = stepFor(event)
    guides.value = {}
    previewEdit(start => {
      if (!d.targets) return dragCanvas(start, d.handle, dx, dy, step)
      const part = d.moving[0]
      let box = dragBox(start.layout, d.moving, d.handle, dx, dy, step, stretch.value)
      if (!event.altKey) {
        const tolerance = snap.value ? 0 : 2 * d.factor
        const { x, y } = alignBox(box, d.handle, d.targets, dx ? tolerance : 0, dy ? tolerance : 0)
        if (x.delta || y.delta) {
          box = d.handle === 'move'
            ? dragBox(start.layout, d.moving, 'move', box.x - part.x + x.delta, box.y - part.y + y.delta, 0)
            : dragBox(start.layout, { ...part, ...box }, d.handle, x.delta, y.delta, 0, stretch.value)
        }
        // 再核对边界夹紧后的实际落点。
        const actual = alignBox(box, d.handle, d.targets, 1e-6, 1e-6)
        guides.value = { x: actual.x.line, y: actual.y.line }
      }
      return placePart(start, d.moving, box, stretch.value)
    })
    if (message.value) guides.value = {}
    if (!d.moving.length) keepAnchor(d.anchor)
  }
  function finish(cancel = false, event?: PointerEvent) {
    if (event && event.pointerId !== (drawing.value ?? drag.value)?.id) return
    if (drawing.value) {
      if (event && !cancel) move(event)
      const box = drawnBox.value!, key = hotspotKey.value, id = drawing.value.id
      drawing.value = undefined
      if (frame.value?.hasPointerCapture(id)) frame.value.releasePointerCapture(id)
      if (cancel || !key) return
      if (box.width < 1 || box.height < 1) { message.value = '请拖出有宽高的热区。'; return }
      const owner = parentKey(doc.value!.sections.get(key)?.entries.get('parent')?.value)
      const parent = items.value.find(p => p.key === owner)
      if (parent) {
        const origin = canvasBox(items.value, parent)
        box.x -= origin.x
        box.y -= origin.y
      }
      const applied = change(editSection(doc.value!, key, {
        X: box.x, Y: box.y, Width: box.width, Height: box.height, Hotspot: 1, Visible: 1, Opacity: 1, Rotation: 0,
      }), key)
      if (applied) hotspotKey.value = ''
      return
    }
    const d = drag.value
    if (!d) return
    if (event && !cancel && d.clickKey) move(event)
    drag.value = undefined
    guides.value = {}
    finishEdit(cancel)
    if (!cancel && d.clickKey) {
      select(d.clickKey)
      lastClick = { x: d.x, y: d.y, key: d.clickKey }
    }
    if (!d.moving.length && cancel) keepAnchor(d.anchor)
    if (frame.value?.hasPointerCapture(d.id)) frame.value.releasePointerCapture(d.id)
  }

  function nudge(event: KeyboardEvent) {
    const p = item.value
    if (!p || interacting.value) return
    const key = event.key.toLowerCase()
    const step = event.shiftKey ? 10 : 1
    const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
    const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
    if (!dx && !dy) return
    event.preventDefault()
    const moving = movingRoots(p)
    const box = dragBox(layout.value!, moving, 'move', dx, dy, 1)
    change(placePart(doc.value!, moving, box), null)
  }

  return {
    zoom, zoomSteps, viewScale, zoomAt, chooseZoom, snap, gridStep, stretch, guides,
    handles, selection, secondaryStyle, hotspotKey, begin, move, finish, nudge,
    interacting, drawing: computed(() => !!drawing.value), dragging: computed(() => !!drag.value),
  }
}
