<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { host } from '@/bridge/host'
import { copyText } from '@/lib/clipboard'
import { useSettingsStore } from '@/stores/settings'
import { useSkinCatalog } from '@/skins/catalog'
import { externalSkinId, type SkinAssets } from '@/skins/external'
import { PART_NAMES as names, VISUALIZERS, LAYOUT_PARTS, DECORATIONS, IMAGE_FIELDS, canAnimate, canHotspot, repeatablePart, textPart, type SkinPart } from '@/skins/layout'
import { type Slot, checkArtwork, dragBox, dragCanvas, editSection, layoutDocument, placePart, reparent, startLayout, type LayoutDocument, type Handle } from '@/skins/layoutEdit'
import { ancestors, canvasBox, groupLayers, parentKey, parentName } from '@/skins/layoutGeometry'
import type { ArtworkSizes } from '@/skins/artwork'
import type { Skin, ExternalSkin } from '@/skins/types'
import SkinCheatSheet from './SkinCheatSheet.vue'
import SkinView from '@/skins/SkinView.vue'
import SkinImagePicker from './SkinImagePicker.vue'
import { useSkinPreview } from '@/skins/useSkinPreview'
import {
  CONDITIONS, EVENTS, MAX_ACTIONS, WAIT_DRAWER, actionOptions, canBind, canHide, canOpenWhen, fixedClick,
  groupPrefix, groupsFor, type Gesture,
} from '@/skins/interactions'
import { HOLD_MS } from '@/skins/gestures'

const { skin } = defineProps<{ skin: Skin }>()
const emit = defineEmits<{ close: [] }>()
const settings = useSettingsStore()
const catalog = useSkinCatalog()
const { player, state } = useSkinPreview()
state.playing = false
const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const external = skin.kind === 'external' ? skin : undefined
const original = external?.source?.ini ?? ''
const folder = ref(external?.source?.folder ?? skin.label + ' · 自由布局')
const base: ExternalSkin = skin.kind === 'external' ? skin : {
  kind: 'external', label: skin.label, base: skin, id: externalSkinId(folder.value), desktopWidth: skin.desktopWidth,
}
const doc = shallowRef<LayoutDocument>()
const selected = ref('play')
const message = ref('')
const rejected = ref(false)
const discard = ref(false)
const saving = ref(false)
const visibleCss = ref(settings.skinCss)
const snap = ref(false)
const zoom = ref(0)
const zoomSteps = [.25, .5, .75, 1, 1.5, 2, 3, 4, 6, 8]
const board = ref<HTMLElement>()
const frame = ref<HTMLElement>()
const dialog = ref<HTMLElement>()
const reading = ref(false)
const edits = shallowRef<SkinAssets>({})
type Snapshot = { text: string; images: SkinAssets }
const past = ref<Snapshot[]>([])
const future = ref<Snapshot[]>([])
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
let initial = original
try {
  initial = startLayout(original)
  doc.value = layoutDocument(initial)
} catch (error) { message.value = errorText(error) }
const layout = computed(() => doc.value?.layout)
const assets = computed(() => ({ ...base.assets, ...edits.value }))
const preview = computed<ExternalSkin>(() => ({ ...base, assets: assets.value, layout: layout.value }))
const items = computed(() => [...(layout.value?.items ?? [])].reverse().sort((a, b) => b.zIndex - a.zIndex))
const item = computed(() => layout.value?.items.find(p => p.key === selected.value))
// 折叠只改变图层列表，画布、属性面板和草稿仍使用全部图层。
const collapsedLayers = ref(new Set<string>())
function toggleLayer(key: string) {
  if (collapsedLayers.value.delete(key)) return
  if (item.value && ancestors(items.value, item.value).some(p => p.key === key)) selected.value = key
  collapsedLayers.value.add(key)
}
// 直接点画布、添加图层或更换父级时，让选中项在列表中可见。
watch(item, current => {
  if (!current || !collapsedLayers.value.size) return
  for (const parent of ancestors(items.value, current)) collapsedLayers.value.delete(parent.key)
})
const rows = computed(() => {
  const children = groupLayers(items.value, p => p)
  const result: { p: SkinPart; depth: number; expanded?: boolean }[] = []
  function visit(parent?: string, depth = 0) {
    for (const p of children.get(parent) ?? []) {
      const expanded = children.has(p.key) ? !collapsedLayers.value.has(p.key) : undefined
      result.push({ p, depth, expanded })
      if (expanded) visit(p.key, depth + 1)
    }
  }
  visit()
  return result
})
const parents = computed(() => items.value.filter(p => p.kind === 'container' &&
  p !== item.value && !ancestors(items.value, p).some(owner => owner === item.value)))
function setParent(event: Event) {
  const input = event.target as HTMLSelectElement
  const parent = parents.value.find(p => p.key === input.value)
  input.value = item.value!.parent ?? ''
  change(reparent(doc.value!, item.value!, parent))
}
const actions = computed(() => actionOptions(items.value))
// 等待跟随前一项移动，避免重排产生悬空的 WaitDrawer。
type ActionRow = { key: string; wait: boolean }
const gestures = computed(() => (Object.keys(EVENTS) as Gesture[]).map(event => {
  const sequence = item.value?.bindings?.[event] ?? []
  const rows = sequence.flatMap((key, index): ActionRow[] =>
    key === WAIT_DRAWER ? [] : [{ key, wait: sequence[index + 1] === WAIT_DRAWER }])
  const fixed = !!item.value && fixedClick(item.value.kind, event)
  const canAdd = !rows.length || (!fixed && sequence.length < MAX_ACTIONS)
  return { event, rows, count: sequence.length, fixed, fields: canAdd ? [...rows, null] : rows }
}))

function saveActions(event: Gesture, rows: ActionRow[]) {
  const sequence = rows.flatMap(({ key, wait }, index) =>
    wait && groupPrefix(key) && index + 1 < rows.length ? [key, WAIT_DRAWER] : [key])
  const changes: Record<string, string> = { [event]: sequence.join(',') }
  if (!sequence.length && item.value?.when?.[event]) changes[event + 'When'] = ''
  change(editSection(doc.value!, selected.value, changes))
}

function selectAction(event: Gesture, rows: ActionRow[], index: number, input: Event) {
  const el = input.target as HTMLSelectElement
  const key = el.value
  // 先还原选择框，拒绝移除最后一个分组入口时也与草稿一致。
  el.value = rows[index]?.key ?? ''
  const next = rows.slice()
  if (key) next[index] = { key, wait: rows[index]?.wait ?? false }
  else next.splice(index, 1)
  saveActions(event, next)
}

function moveEarlier(event: Gesture, rows: ActionRow[], index: number) {
  const next = rows.slice()
  next.splice(index - 1, 2, rows[index]!, rows[index - 1]!)
  saveActions(event, next)
}

function setWait(event: Gesture, rows: ActionRow[], index: number) {
  saveActions(event, rows.map((row, i) => i === index ? { ...row, wait: !row.wait } : row))
}

const groups = computed(() => groupsFor(items.value))
const images = computed(() => DECORATIONS.filter(key => assets.value[key]))
const sizes = shallowRef<ArtworkSizes>({})
const dpr = ref(window.devicePixelRatio)
const check2x = ref(false)
function updateDpr() { dpr.value = window.devicePixelRatio }
onMounted(() => window.addEventListener('resize', updateDpr))
onUnmounted(() => window.removeEventListener('resize', updateDpr))
const quality = computed(() => layout.value
  ? checkArtwork(layout.value, sizes.value, settings.skinFactor, check2x.value ? 2 : dpr.value) : [])
const lowCount = computed(() => quality.value.filter(q => q.low).length)
const available = computed(() => LAYOUT_PARTS.filter(kind =>
  (kind !== 'image' || images.value.length) && (repeatablePart(kind) || !doc.value?.sections.has(kind))))
const hidden = computed(() => [...(doc.value?.sections ?? [])].flatMap(([key, section]) => {
  if (['skin', 'window', 'colors'].includes(key) || items.value.some(p => p.key === key)) return []
  const parent = parentKey(section.entries.get('parent')?.value)
  return parent && !items.value.some(p => p.key === parent) ? [] : [key]
}))
const hotspotKind = ref<SkinPart['kind'] | ''>('')
const drawing = ref<{ id: number; x: number; y: number; endX: number; endY: number }>()
const drawnBox = computed(() => {
  const d = drawing.value
  if (!d) return
  return { x: Math.min(d.x, d.endX), y: Math.min(d.y, d.endY),
    width: Math.abs(d.endX - d.x), height: Math.abs(d.endY - d.y) }
})
const selection = computed(() => {
  const canvas = layout.value
  const p = drawnBox.value ?? (item.value && canvasBox(items.value, item.value))
  if (!p || !canvas) return
  return { left: p.x / canvas.width * 100 + '%', top: p.y / canvas.height * 100 + '%',
    width: p.width / canvas.width * 100 + '%', height: p.height / canvas.height * 100 + '%' }
})
const imageCount = computed(() => Object.keys(edits.value).length)
const dirty = computed(() => doc.value && (doc.value.text !== initial || imageCount.value > 0))
const canSave = computed(() => doc.value && !reading.value && (doc.value.text !== original || imageCount.value) && !!folder.value.trim() &&
  host.canSaveSkinLayout && !catalog.scanning && !saving.value && !drag.value && !drawing.value)
onMounted(() => dialog.value?.focus())
function remember(text: string) {
  past.value.push({ text, images: edits.value })
  if (past.value.length > 80) past.value.shift()
  future.value = []
}
function change(text: string, key = selected.value, pictures = edits.value) {
  rejected.value = false
  if (saving.value || !doc.value || (text === doc.value.text && pictures === edits.value)) return
  try {
    const next = layoutDocument(text)
    remember(doc.value.text)
    edits.value = pictures
    doc.value = next
    selected.value = next.layout.items.some(p => p.key === key) ? key : 'window'
    message.value = ''
  } catch (error) {
    rejected.value = true
    message.value = errorText(error)
  }
}
function history(redo = false) {
  if (drag.value || drawing.value || saving.value || !doc.value) return
  const snapshot = (redo ? future : past).value.pop()
  if (!snapshot) return
  const destination = redo ? past : future
  destination.value.push({ text: doc.value.text, images: edits.value })
  edits.value = snapshot.images
  doc.value = layoutDocument(snapshot.text)
  if (!item.value) selected.value = 'window'
  message.value = ''
}
function chooseImage(slot: Slot, data?: string, existing?: SkinPart['source']) {
  const current = doc.value!
  const pictures = { ...edits.value }
  let text = current.text
  if (slot === 'source' || slot === 'positionMap') {
    // 多个图层或 CSS 共用图片时分配空槽，独用的图片可在原位替换。
    const old = item.value?.[slot]
    const reserved = (id: string) => base.css?.includes('--mp-art-' + id) ||
      [...current.sections].some(([key, section]) => IMAGE_FIELDS.some(field =>
        (key !== selected.value || field !== slot) &&
          section.entries.get(field.toLowerCase())?.value.toLowerCase().replace(/\.png$/, '') === id))
    const reusable = old && !reserved(old) ? old : undefined
    if (reusable) delete pictures[reusable]
    let key = existing
    if (!key && data) {
      key = DECORATIONS.find(k => assets.value[k] === data) ?? reusable ??
        DECORATIONS.find(k => !base.assets?.[k] && !pictures[k] && !reserved(k))
      if (!key) { message.value = '装饰图位置已满，请选用已有素材。'; return }
    }
    if (key && data && base.assets?.[key] !== data) pictures[key] = data
    if (key !== old) text = editSection(current, selected.value, { [slot === 'source' ? 'Source' : 'PositionMap']: key ? key + '.png' : '' })
  } else if (!data || data === base.assets?.[slot]) delete pictures[slot]
  else pictures[slot] = data
  change(text, selected.value, pictures)
}
function closedCoordinate(key: string) {
  return doc.value?.sections.get(selected.value)?.entries.get(key.toLowerCase())?.value ?? ''
}
function setCanvasGroup(event: Event) {
  const input = event.target as HTMLSelectElement
  const current = doc.value!
  change(editSection(current, 'window', input.value ? { Group: input.value } : { Group: '', ClosedWidth: '', ClosedHeight: '' }))
  if (doc.value === current) input.value = current.layout.fold?.group ?? ''
}
function update(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value
  const current = doc.value!
  const part = item.value
  if (part && ['x', 'y', 'width', 'height'].includes(key) && value !== '') {
    change(placePart(current, part, { ...part, [key]: Number(value) }))
  } else change(editSection(current, selected.value, { [key]: value }))
  if (doc.value === current) {
    if (key === 'clip') input.value = String(Number(part?.clip))
    else input.value = key.startsWith('Closed') ? closedCoordinate(key) : String(Reflect.get(part ?? current.layout, key) ?? '')
  }
}
function add(event: Event) {
  const el = event.target as HTMLSelectElement
  const key = el.value
  el.value = ''
  const current = doc.value!
  if (hidden.value.includes(key)) {
    const values = current.sections.get(key)!
    const patch: Record<string, number> = { Visible: 1 }
    if (Number(values.entries.get('opacity')?.value) === 0) patch.Opacity = 1
    change(editSection(current, key, patch), key)
    return
  }
  const kind = available.value.find(k => k === key)
  if (!kind) return
  let name = key
  if (repeatablePart(kind)) {
    let index = 1
    while (current.sections.has(key + '.' + index)) index++
    name += '.' + index
  }
  const canvas = current.layout
  const container = kind !== 'surface' && item.value?.kind === 'container' ? item.value : undefined
  const parent = container ?? canvas.items.find(p => p.kind === 'surface' && p.key === selected.value)
    ?? canvas.items.find(p => p.kind === 'surface')
  const area = parent ?? canvas
  const width = Math.min(area.width, kind === 'container' ? 160 : textPart(kind) || kind === 'progress' || kind === 'volume' ? 144 : 40)
  const height = Math.min(area.height, kind === 'container' ? 96 : kind === 'progress' ? 8 : textPart(kind) ? 28 : 40)
  const fields: Record<string, number | string> = {
    X: (container ? 0 : parent?.x ?? 0) + Math.floor((area.width - width) / 2),
    Y: (container ? 0 : parent?.y ?? 0) + Math.floor((area.height - height) / 2), Width: width, Height: height,
  }
  if (container) fields.Parent = parentName(container)
  if (kind === 'surface' && !parent) Object.assign(fields, { X: 0, Y: 0, Width: canvas.width, Height: canvas.height })
  if (kind === 'label') fields.Text = '新文本'
  if (kind === 'shape') fields.Background = '#9183ed'
  if (kind === 'image') fields.Source = images.value[0]
  change(editSection(current, name, fields), name)
}
function hide() {
  if (item.value && item.value.kind !== 'play')
    change(editSection(doc.value!, item.value.key, { Visible: 0 }), 'window')
}

type Anchor = { x: number; y: number; clientX: number; clientY: number }
const drag = shallowRef<{ id: number; x: number; y: number; factor: number; part?: SkinPart; handle: Handle; start: LayoutDocument; anchor: Anchor }>()
// 拖画布时锁定开始时的比例，松手后再恢复适应窗口。
const viewScale = computed(() => drag.value && !drag.value.part ? 1 / drag.value.factor : zoom.value)
function keepAnchor(anchor: Anchor) {
  void nextTick(() => {
    if (!board.value || !frame.value || !viewScale.value) return
    const rect = frame.value.getBoundingClientRect()
    board.value.scrollBy(rect.left + rect.width * anchor.x - anchor.clientX,
      rect.top + rect.height * anchor.y - anchor.clientY)
  })
}
function zoomAt(event: WheelEvent) {
  if (!event.deltaY || drag.value || drawing.value || !frame.value || !layout.value) return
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
function point(event: PointerEvent) {
  const rect = frame.value!.getBoundingClientRect()
  const step = snap.value && !event.altKey ? 8 : 1
  const limit = (position: number, max: number) => Math.max(0, Math.min(max, Math.round(position * max / step) * step))
  return { x: limit((event.clientX - rect.left) / rect.width, layout.value!.width),
    y: limit((event.clientY - rect.top) / rect.height, layout.value!.height) }
}
function begin(event: PointerEvent) {
  if (event.button !== 0 || saving.value || drag.value || drawing.value || !frame.value || !doc.value) return
  if (hotspotKind.value) {
    frame.value.focus({ preventScroll: true })
    frame.value.setPointerCapture(event.pointerId)
    const { x, y } = point(event)
    drawing.value = { id: event.pointerId, x, y, endX: x, endY: y }
    return
  }
  const target = event.target as HTMLElement
  const handle = target.dataset.handle as Handle | undefined
  if (!handle) selected.value = target.closest<HTMLElement>('.piece')?.dataset.part ?? 'window'
  frame.value.focus({ preventScroll: true })
  if (!item.value && !handle) return
  const rect = frame.value.getBoundingClientRect()
  const x = handle?.includes('w') ? 1 : 0
  const y = handle?.includes('n') ? 1 : 0
  frame.value.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, x: event.clientX, y: event.clientY, handle: handle ?? 'move',
    factor: doc.value.layout.width / rect.width, part: item.value, start: doc.value,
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
  const dx = (event.clientX - d.x) * d.factor, dy = (event.clientY - d.y) * d.factor
  const step = snap.value && !event.altKey ? 8 : 1
  try {
    const text = d.part ? placePart(d.start, d.part, dragBox(d.start.layout, d.part, d.handle, dx, dy, step))
      : dragCanvas(d.start, d.handle, dx, dy, step)
    if (text !== doc.value?.text) doc.value = layoutDocument(text)
    if (!d.part) keepAnchor(d.anchor)
    message.value = ''
  } catch (error) { message.value = errorText(error) }
}
function finish(cancel = false, event?: PointerEvent) {
  if (event && event.pointerId !== (drawing.value ?? drag.value)?.id) return
  if (drawing.value) {
    if (event && !cancel) move(event)
    const box = drawnBox.value!, kind = hotspotKind.value, id = drawing.value.id
    drawing.value = undefined
    if (frame.value?.hasPointerCapture(id)) frame.value.releasePointerCapture(id)
    if (cancel || !kind) return
    if (box.width < 1 || box.height < 1) { message.value = '请拖出有宽高的热区。'; return }
    const owner = parentKey(doc.value!.sections.get(kind)?.entries.get('parent')?.value)
    const parent = items.value.find(p => p.key === owner)
    if (parent) {
      const origin = canvasBox(items.value, parent)
      box.x -= origin.x
      box.y -= origin.y
    }
    change(editSection(doc.value!, kind, {
      X: box.x, Y: box.y, Width: box.width, Height: box.height, Hotspot: 1, Visible: 1, Opacity: 1, Rotation: 0,
    }), kind)
    if (!rejected.value) hotspotKind.value = ''
    return
  }
  const d = drag.value
  if (!d) return
  drag.value = undefined
  if (cancel) doc.value = d.start
  else if (doc.value?.text !== d.start.text) remember(d.start.text)
  if (!d.part && cancel) keepAnchor(d.anchor)
  if (frame.value?.hasPointerCapture(d.id)) frame.value.releasePointerCapture(d.id)
}
function keydown(event: KeyboardEvent) {
  if (discard.value || saving.value) return
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (ctrl && key === 's') {
    event.preventDefault()
    rejected.value = false
    if (event.target instanceof HTMLInputElement) event.target.blur()
    if (!rejected.value) void save()
    return
  }
  if ((event.target as HTMLElement).matches('input,select,textarea')) return
  if (ctrl && (key === 'z' || key === 'y')) {
    event.preventDefault()
    history(key === 'y' || event.shiftKey)
    return
  }
  const p = item.value
  if (!p || drag.value || drawing.value) return
  if (key === 'delete') { event.preventDefault(); hide(); return }
  const step = event.shiftKey ? 10 : 1
  const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
  const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
  if (!dx && !dy) return
  event.preventDefault()
  change(placePart(doc.value!, p, dragBox(layout.value!, p, 'move', dx, dy, 1)))
}
async function copyIni() {
  message.value = await copyText(doc.value!.text) ? '已复制 skin.ini' : '复制失败，请重试。'
}
async function save() {
  if (!canSave.value) return
  saving.value = true
  try {
    const result = await catalog.saveDraft(skin, folder.value, 'ini', doc.value!.text, edits.value)
    if (!result.id) { message.value = result.error; return }
    settings.selectSkin(result.id)
    emit('close')
  } finally { saving.value = false }
}
function requestClose() {
  if (saving.value || reading.value) return
  if (hotspotKind.value) { finish(true); hotspotKind.value = ''; return }
  if (drag.value) return finish(true)
  if (dirty.value) discard.value = !discard.value
  else emit('close')
}
defineExpose({ requestClose })
</script>

<template>
  <section ref="dialog" class="layout-editor" data-desktop-dialog tabindex="-1" role="dialog" aria-modal="true"
    aria-label="皮肤布局编辑器" @keydown="keydown">
    <header>
      <div class="heading"><strong>布局编辑器</strong><span>{{ skin.label }}{{ dirty ? ' · 未保存' : '' }}</span></div>
      <SkinCheatSheet :preview="frame" :items="items" :assets="assets" :selected="item?.key ?? ''" />
      <button class="undo" title="撤销 Ctrl+Z" :disabled="!past.length || saving" @click="history()">撤销</button>
      <button class="redo" title="重做 Ctrl+Y" :disabled="!future.length || saving" @click="history(true)">重做</button>
      <button class="back" @click="requestClose">返回设置</button>
    </header>
    <div v-if="layout && doc" class="body" :inert="saving || discard || reading">
      <aside class="layers">
        <div class="group"><strong>图层</strong><span>{{ items.length }}</span></div>
        <select class="add" aria-label="添加图层" @change="add">
          <option value="">＋ 添加图层</option>
          <optgroup v-if="hidden.length" label="恢复隐藏图层">
            <option v-for="key in hidden" :key="key" :value="key">{{ key }}</option>
          </optgroup>
          <option v-for="kind in available" :key="kind" :value="kind">{{ names[kind] }}</option>
        </select>
        <button data-layer="window" :aria-pressed="selected === 'window'" @click="selected = 'window'">画布<span>W × H</span></button>
        <div v-for="{ p, depth, expanded } in rows" :key="p.key" class="layer-row"
          :style="{ '--indent': depth * 10 + 'px' }">
          <button v-if="expanded !== undefined" class="disclosure" :aria-expanded="expanded"
            :aria-label="(expanded ? '折叠 ' : '展开 ') + p.key" :title="expanded ? '折叠' : '展开'"
            @click="toggleLayer(p.key)" />
          <button :data-layer="p.key" :title="p.key" :aria-pressed="selected === p.key" @click="selected = p.key">
            <b>{{ names[p.kind] }}{{ p.key.slice(p.kind.length) }}</b><span>{{ p.hotspot ? '热区' : p.zIndex }}</span>
          </button>
        </div>
        <details v-if="quality.length" class="quality">
          <summary>素材检查 · {{ lowCount ? lowCount + ' 项偏小' : '尺寸足够' }}</summary>
          <p>皮肤 {{ settings.skinScale }}% · 屏幕 {{ +dpr.toFixed(2) }}×</p>
          <label><input v-model="check2x" type="checkbox" />模拟 2× 屏幕</label>
          <button v-for="q in quality" :key="q.layer + ':' + q.key" :class="{ low: q.low }"
            @click="selected = q.layer">
            {{ q.key }}.png<br />{{ q.image.width }} × {{ q.image.height }} px<br />
            {{ q.low ? '偏小' : '足够' }} · 需 {{ q.w }} × {{ q.h }}
          </button>
        </details>
      </aside>
      <main>
        <div class="bar">
          <select :value="zoom" aria-label="画布缩放" title="在画布上滚动滚轮缩放" @change="chooseZoom">
            <option :value="0">适应窗口</option>
            <option v-if="zoom && !zoomSteps.includes(zoom)" :value="zoom">{{ Math.round(zoom * 1000) / 10 }}%</option>
            <option v-for="scale in zoomSteps" :key="scale" :value="scale">{{ scale * 100 }}%</option>
          </select>
          <label><input v-model="snap" type="checkbox" />吸附 8 px</label>
          <select v-model="hotspotKind" aria-label="框选透明热区" :disabled="!!drag || !!drawing">
            <option value="">框选热区…</option>
            <option v-for="kind in LAYOUT_PARTS.filter(kind => canHotspot(kind) && kind !== 'toggle')" :key="kind" :value="kind">
              {{ names[kind] }}{{ doc.sections.has(kind) ? ' · 重画' : '' }}
            </option>
          </select>
          <label v-if="base.css"><input v-model="visibleCss" type="checkbox" />CSS</label>
          <button :aria-pressed="state.playing" @click="state.playing = !state.playing">{{ state.playing ? '暂停模拟' : '模拟播放' }}</button>
        </div>
        <div ref="board" class="artboard" :class="{ free: viewScale }" @wheel.prevent.stop="zoomAt"
          @pointerdown.self="selected = 'window'">
          <div ref="frame" class="design" :class="{ marking: hotspotKind }" tabindex="0" aria-label="布局画布"
            :style="viewScale ? { width: layout.width * viewScale + 'px', height: layout.height * viewScale + 'px' }
              : { aspectRatio: layout.width / layout.height, width: 'min(100cqw, ' + (100 * layout.width / layout.height) + 'cqh)' }"
            @pointerdown.capture.prevent="begin" @pointermove="move"
            @pointerup="finish(false, $event)" @pointercancel="finish(true, $event)" @lostpointercapture="finish(true, $event)"
            @click.capture.prevent.stop @dragstart.prevent>
            <div class="drawing" aria-hidden="true">
              <SkinView editing :skin="preview" :player="player" :css-enabled="visibleCss" :draft-css="base.css ?? ''"
                @artwork-sizes="sizes = $event" />
            </div>
            <div v-if="snap" class="grid" :style="{ backgroundSize: (800 / layout.width) + '% ' + (800 / layout.height) + '%' }"></div>
            <div v-if="!hotspotKind || drawing" class="selection" :class="{ 'canvas-selection': !item && !drawing }" :style="selection">
              <i v-for="handle in drawing ? [] : handles" :key="handle" :data-handle="handle" :style="{ cursor: handle + '-resize' }"></i>
            </div>
          </div>
        </div>
        <div class="readout">
          <span>画布 {{ layout.width }} × {{ layout.height }}</span>
          <span v-if="hotspotKind">在画布拖出「{{ names[hotspotKind] }}」热区 · Esc 取消</span>
          <span v-else-if="item">X {{ item.x }}　Y {{ item.y }}　{{ item.width }} × {{ item.height }}</span>
          <span v-else>拖动外框调整大小 · 滚轮缩放视图</span>
        </div>
      </main>
      <aside class="inspect" @keydown.enter="($event.target as HTMLElement).blur()">
        <div class="group"><strong>{{ item ? names[item.kind] : '画布' }}</strong>
          <button v-if="item && item.kind !== 'play'" class="hide" @click="hide">隐藏</button>
        </div>
        <code>[{{ doc.sections.get(selected)?.header }}]</code>
        <details v-if="item && (canBind(item.kind) || canHide(item.kind))" class="interaction">
          <summary>交互 <span>{{ item.visibleWhen ? CONDITIONS[item.visibleWhen][0] + '显示' : '' }}
            {{ item.bindings ? Object.keys(item.bindings).length + ' 个手势' : '' }}</span></summary>
          <label v-if="canHide(item.kind)">显示条件
            <select name="VisibleWhen" :value="item.visibleWhen ?? ''" @change="update('visibleWhen', $event)">
              <option value="">始终显示</option>
              <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
            </select>
          </label>
          <template v-if="canBind(item.kind)">
            <fieldset v-for="{ event, rows, count, fixed, fields } in gestures" :key="event">
              <legend>{{ EVENTS[event] }} <span v-if="count > 1">{{ count }} / {{ MAX_ACTIONS }} 步</span></legend>
              <label v-if="count && !fixed" class="when">生效条件
                <select :name="event + 'When'" :value="item.when?.[event] ?? ''" @change="update(event + 'When', $event)">
                  <option value="">不限</option>
                  <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
                </select>
              </label>
              <template v-for="(row, index) in fields" :key="index">
                <div class="step">
                  <select :name="index ? event + index : event" :value="row?.key ?? ''" :disabled="fixed"
                    :aria-label="EVENTS[event] + (row ? '动作 ' + (index + 1) : count ? '追加动作' : '动作')"
                    :class="{ append: !row && count }" @change="selectAction(event, rows, index, $event)">
                    <option value="">{{ fixed ? '播放 / 暂停' : !row && count ? '＋ 追加动作' : rows.length > 1 ? '移除此动作' : '默认操作' }}</option>
                    <option v-for="action in actions" :key="action.key" :value="action.key">{{ action.label }}</option>
                  </select>
                  <button v-if="row && index" type="button" title="上移" :aria-label="'上移动作 ' + (index + 1)"
                    @click="moveEarlier(event, rows, index)">↑</button>
                </div>
                <label v-if="row && groupPrefix(row.key) && index + 1 < rows.length" class="wait">
                  <input type="checkbox" :checked="row.wait" :disabled="!row.wait && count >= MAX_ACTIONS"
                    @change="setWait(event, rows, index)" />等待抽屉动画结束
                </label>
              </template>
            </fieldset>
            <p>长按 {{ HOLD_MS }} 毫秒触发一次。条件不满足时保留默认操作。</p>
          </template>
          <p>编辑时显示所有条件图层。保存并应用后，在播放器上试用。</p>
        </details>
        <label v-if="item && canHotspot(item.kind)" class="hot-toggle">
          <input type="checkbox" :checked="item.hotspot"
            @change="change(editSection(doc, selected, { Hotspot: item.hotspot ? 0 : 1 }))" />透明热区
        </label>
        <p v-if="item?.hotspot">虚线仅供编辑，实际播放时保留操作和键盘焦点。{{ item.kind === 'volume' ? '横向拖动调节音量，静音需另画热区。' : '' }}</p>
        <SkinImagePicker :key="selected" :item="item" :assets="assets" :edits="edits" :layout="layout"
          @choose="chooseImage"
          @error="message = $event" @reading="reading = $event" />
        <div class="fields">
          <template v-if="item">
            <label v-if="item.kind !== 'surface' && parents.length" class="full">父容器
              <select name="parent" :value="item.parent ?? ''" @change="setParent">
                <option value="">根画布</option>
                <option v-for="p in parents" :key="p.key" :value="p.key">{{ p.key }}</option>
              </select>
            </label>
            <label v-if="item.kind === 'container'" class="full">裁切子图层
              <select name="clip" :value="Number(item.clip)" @change="update('clip', $event)">
                <option value="0">关闭</option><option value="1">开启</option>
              </select>
            </label>
            <label v-for="key in (['x', 'y'] as const)" :key="key">{{ key.toUpperCase() }}
              <input type="number" :name="key" :value="item[key]" @change="update(key, $event)" />
            </label>
          </template>
          <label v-for="key in (['width', 'height'] as const)" :key="key">{{ key === 'width' ? '宽度' : '高度' }}
            <input type="number" :name="key" :value="(item ?? layout)[key]" @change="update(key, $event)" />
          </label>
          <label v-if="!item">按背景裁切<select :value="Number(layout.alphaClip)" @change="update('alphaClip', $event)">
            <option value="0">关闭</option><option value="1">开启</option>
          </select></label>
          <template v-if="!item && groups.length && !layout.split">
            <label class="full">画布伸缩<select name="canvasGroup" :value="layout.fold?.group ?? ''" @change="setCanvasGroup">
              <option value="">固定尺寸</option>
              <option v-for="group in groups" :key="group" :value="group">跟随 {{ group }}</option>
            </select></label>
            <template v-if="layout.fold">
              <label v-for="key in (['Width', 'Height'] as const)" :key="key">{{ key === 'Width' ? '收起宽度' : '收起高度' }}
                <input type="number" :name="'Closed' + key" :value="closedCoordinate('Closed' + key)"
                  :placeholder="String(key === 'Width' ? layout.width : layout.height)" @change="update('Closed' + key, $event)" />
              </label>
              <p class="full">编辑时显示展开尺寸。留空的方向保持不变，控件大小不随画布伸缩。</p>
            </template>
          </template>
          <label>圆角<input type="number" name="radius" :value="(item ?? layout).radius" placeholder="默认" @change="update('radius', $event)" /></label>
          <label>背景<input type="color" name="background" :value="(item ?? layout).background ?? '#ffffff'" @change="update('background', $event)" /></label>
          <template v-if="item">
            <label v-if="item.kind === 'queue'">显示<select :value="Number(item.inline)" @change="update('inline', $event)">
              <option value="0">按钮</option><option value="1">内嵌队列</option>
            </select></label>
            <label v-if="item.kind === 'visualizer'">效果<select :value="item.effect" @change="update('effect', $event)">
              <option v-for="(label, id) in VISUALIZERS" :key="id" :value="id">{{ label }}</option>
            </select></label>
            <label v-if="item.kind !== 'play' && item.kind !== 'toggle'">分组<select :value="item.group ?? ''" @change="update('group', $event)">
              <option value="">常显</option>
              <option v-for="group in groups" :key="group" :value="group">{{ group }}</option>
            </select></label>
            <template v-if="item.target || item.group">
              <p v-if="layout.split && !item.parent" class="full">独立表面的滑动需要先开启画布的「按背景裁切」。</p>
              <template v-else>
                <p class="full">{{ item.target && (!item.group || item.group === item.target)
                  ? '开关控制「' + item.target + '」。填入不同的收起坐标，保存后可沿两点之间拖动。'
                  : '填写收起位置可随分组滑动。留空的轴沿用展开坐标。' }}</p>
                <label v-for="axis in ['X', 'Y']" :key="axis">收起 {{ axis }}
                  <input type="number" :name="'Closed' + axis" :value="closedCoordinate('Closed' + axis)"
                    :placeholder="String(axis === 'X' ? item.x : item.y)" @change="update('Closed' + axis, $event)" />
                </label>
                <label v-if="canOpenWhen(item)" class="full">单层保持展开
                  <select name="OpenWhen" :value="item.openWhen ?? ''" @change="update('OpenWhen', $event)">
                    <option value="">跟随分组</option>
                    <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
                  </select>
                </label>
              </template>
            </template>
            <label>层级<input type="number" name="zindex" :value="item.zIndex" @change="update('zIndex', $event)" /></label>
            <label>不透明度<input type="number" name="opacity" step=".05" :value="item.opacity" @change="update('opacity', $event)" /></label>
            <label v-if="item.kind !== 'surface' && item.kind !== 'container'">旋转角度<input type="number" name="rotation" :value="item.rotation" @change="update('rotation', $event)" /></label>
            <label v-if="canAnimate(item.kind)">转速 RPM<input type="number" name="spinrpm" :value="item.spinRPM" @change="update('spinRPM', $event)" /></label>
            <label v-if="textPart(item.kind)">字号<input type="number" name="fontsize" :value="item.fontSize" @change="update('fontSize', $event)" /></label>
            <label>颜色<input type="color" name="color" :value="item.color ?? '#222222'" @change="update('color', $event)" /></label>
            <label v-if="item.kind === 'label' || item.kind === 'toggle'" class="full">文本<input :value="item.text" @change="update('text', $event)" /></label>
          </template>
        </div>
        <p>{{ item ? '拖动图层移动，拖动选框调整大小。方向键微调，按住 Shift 每次移动 10 px。' : '拖动手柄调整画布宽高。缩小时会停在最外侧图层的边界。' }}</p>
      </aside>
    </div>
    <p v-else class="invalid">请先修正 skin.ini 中的错误，刷新皮肤后重新打开。</p>
    <footer>
      <template v-if="discard">
        <strong>放弃未保存的布局更改？</strong>
        <button @click="discard = false">继续编辑</button>
        <button class="discard" @click="emit('close')">放弃更改</button>
      </template>
      <template v-else>
        <label v-if="!external && host.canSaveSkinLayout">副本名称<input v-model="folder" maxlength="80" :disabled="saving" /></label>
        <span role="status" :class="{ notice: message }">{{ message || (!host.canSaveSkinLayout ? '可复制 INI，直接保存需要新版客户端。'
          : imageCount ? '将保存布局并写入 ' + imageCount + ' 张 PNG，同名图片会被替换。'
          : initial !== original ? (external ? '应用后将此皮肤转为自由布局，保留素材与 CSS。' : '从起始布局创建独立皮肤。') : '只更新 skin.ini，保留素材与 CSS。') }}</span>
        <button v-if="doc" @click="copyIni">复制 INI</button>
        <button v-if="doc" class="save-layout" :disabled="!canSave" @click="save">{{ external ? '保存并应用' : '另存并应用' }}</button>
      </template>
    </footer>
  </section>
</template>

<style scoped>
.layout-editor {
  display: flex; flex-direction: column; width: min(1160px, calc(100vw - 40px)); height: min(760px, calc(100dvh - 40px));
  overflow: hidden; border-radius: 18px; background: var(--mp-panel); box-shadow: var(--mp-shadow-lg);
  font-size: 13px; outline: none; color: var(--mp-text); accent-color: var(--mp-accent);
}
header, footer, .group, .bar, .readout, footer label, .bar label { display: flex; align-items: center; gap: 8px; }
header, footer { flex-wrap: wrap; padding: 12px 18px; }
header { border-bottom: 1px solid var(--mp-border); }
.heading, footer span, footer strong { flex: 1; min-width: 110px; }
.heading strong { font-size: 18px; }
.heading span { display: block; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
span, p, code { color: var(--mp-dim); font-size: 12px; }
button, input:not([type=checkbox]), select {
  background: var(--mp-bg); border: 1px solid var(--mp-border); color: inherit; font: inherit;
  min-width: 0; border-radius: 8px; padding: 6px 9px; height: 33px;
}
button:not(:disabled):hover, button[aria-pressed=true], .add { background: var(--mp-accent-soft); color: var(--mp-accent); }
button:disabled { opacity: .48; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--layer-width, 156px) minmax(0, 1fr) 210px; }
aside { min-width: 0; padding: 14px; overflow: auto; overscroll-behavior: contain; }
.layers { border-right: 1px solid var(--mp-border); padding-inline: 10px; }
.group, .layers button, .readout { justify-content: space-between; }
.layers button { display: flex; align-items: center; text-align: left; width: 100%; border: none; gap: 4px; }
.layers button:not(:hover):not([aria-pressed=true]) { background: transparent; }
.body:has(.disclosure) { --layer-width: clamp(160px, 21vw, 182px); }
.layers:has(.disclosure) { scrollbar-gutter: stable; scrollbar-width: thin; }
.layers:has(.disclosure) .layer-row [data-layer]:first-child { padding-left: 22px; }
.layer-row { display: flex; align-items: center; padding-left: min(var(--indent), 36%); border-radius: 8px; }
.layer-row:has([aria-pressed=true]) { background: var(--mp-accent-soft); color: var(--mp-accent); }
.layer-row button[aria-pressed=true] { background: transparent; }
.layer-row [data-layer] { flex: 1; }
.layers .disclosure { flex: 0 0 22px; padding: 0; justify-content: center; }
.disclosure + [data-layer] { padding-left: 0; }
.disclosure::before {
  content: ''; width: 6px; height: 6px; border-right: 1.5px solid; border-bottom: 1.5px solid;
  transform: rotate(-45deg);
}
.disclosure[aria-expanded=true]::before { transform: translateY(-1px) rotate(45deg); }
.layers b { font-weight: 400; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.layers button[aria-pressed=true] b { font-weight: 600; }
.add { width: 100%; margin: 12px 0 6px; }
.quality { margin-top: 12px; border-top: 1px solid var(--mp-border); padding-top: 12px; font-size: 12px; }
.quality summary { cursor: pointer; font-weight: 600; }
.quality button { display: block; height: auto; overflow-wrap: anywhere; line-height: 1.5; padding: 6px; }
.quality .low { color: var(--mp-danger); }
.hot-toggle { display: flex; align-items: center; gap: 4px; margin-bottom: 10px; }
main { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--mp-page); }
.bar, .readout { flex-wrap: wrap; padding: 10px 12px; }
.bar button { margin-left: auto; }
.bar label { gap: 4px; white-space: nowrap; }
.bar input { margin: 0; }
.artboard {
  container-type: size; display: flex; flex: 1; overflow: auto; padding: 26px; overflow-anchor: none; scrollbar-width: thin;
  background: radial-gradient(var(--mp-border) 1px, transparent 1px) 0 0 / 14px 14px;
  border-block: 1px solid var(--mp-border);
}
.design { flex: none; margin: auto; position: relative; outline: 1px solid var(--mp-border); touch-action: none; user-select: none; }
.free .design { margin: 50cqh 50cqw; }
.drawing, .grid { position: absolute; inset: 0; }
.drawing :deep(.layout-player) { width: 100%; height: 100%; transform: none !important; scale: none !important; rotate: none !important; translate: none !important; }
.drawing :deep(.piece) { pointer-events: auto; cursor: move; }
.drawing :deep(.piece:hover:not(:has(.piece:hover))) { outline: 1px dashed var(--mp-accent); }
.drawing :deep(.piece.hotspot), .marking .selection {
  outline: 1px dashed var(--mp-accent); background: color-mix(in srgb, var(--mp-accent) 15%, transparent);
  box-shadow: inset 0 0 0 1px var(--mp-panel);
}
.marking, .marking :deep(.piece) { cursor: crosshair; }
.drawing :deep(.piece > .visual), .drawing :deep(.piece > .visual *) { pointer-events: none !important; }
.grid { pointer-events: none; background-image: linear-gradient(#6482c638 1px, transparent 1px), linear-gradient(90deg,#6482c638 1px,transparent 1px); }
.selection { position: absolute; outline: 2px solid #3173ef; pointer-events: none; }
.canvas-selection { inset: 0; outline-style: dashed; }
.selection i {
  position: absolute; background: white; border: 1.5px solid #3173ef; border-radius: 2px;
  width: 10px; height: 10px; pointer-events: auto; transform: translate(-50%, -50%); left: 50%; top: 50%;
}
i[data-handle*=n] { top: 0; }
i[data-handle*=s] { top: 100%; }
i[data-handle*=e] { left: 100%; }
i[data-handle*=w] { left: 0; }
.inspect { border-left: 1px solid var(--mp-border); }
.interaction { margin-bottom: 14px; padding-block: 9px; border-block: 1px solid var(--mp-border); }
.interaction summary { font-weight: 600; cursor: pointer; }
.interaction summary span { margin-left: 4px; font-size: 12px; font-weight: 400; color: var(--mp-dim); }
.interaction label { display: grid; gap: 4px; margin-top: 8px; font-size: 12px; }
.interaction fieldset { margin: 12px 0 0; padding: 0; min-width: 0; border: 0; font-size: 12px; }
.interaction legend { font-weight: 600; padding: 0; }
.interaction .step, .interaction .when, .interaction .wait { display: flex; align-items: center; gap: 5px; margin-top: 5px; }
.interaction .when, .interaction .wait { color: var(--mp-dim); white-space: nowrap; }
.interaction .when select { flex: 1; }
.interaction .append { color: var(--mp-accent); border-style: dashed; }
.interaction .step button { flex: none; width: 30px; padding: 0; }
.interaction select { width: 100%; text-overflow: ellipsis; }
.interaction p { margin: 8px 0 0; font-size: 12px; color: var(--mp-dim); }
.hide { height: 26px; padding: 1px 8px; }
code { display: block; margin: 6px 0 16px; overflow-wrap: anywhere; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 8px; }
.fields label { display: grid; gap: 4px; font-size: 12px; }
.fields input, .fields select { width: 100%; }
.fields input[type=color] { padding: 2px; }
.full { grid-column: 1 / -1; }
p { line-height: 1.7; }
.invalid { margin: auto; }
footer { border-top: 1px solid var(--mp-border); }
footer input { width: 148px; }
.notice, .discard { color: var(--mp-danger); }
.save-layout, .save-layout:not(:disabled):hover { background: var(--mp-accent); color: white; border: none; font-weight: 600; }
@media(max-width: 820px) {
  .body { grid-template-columns: var(--layer-width, 126px) minmax(0, 1fr) 170px; }
  aside { padding: 10px; }
  .bar { gap: 5px; }
  header, footer { padding: 9px 12px; }
}
@media(max-width: 650px) {
  .body { grid-template-columns: 38% 62%; grid-template-rows: minmax(184px, 55%) minmax(120px, 1fr); overflow: auto; }
  main { grid-column: 1 / -1; grid-row: 1; }
  .artboard { padding: 14px; }
  .readout { padding-block: 4px; }
  .heading strong { font-size: 15px; }
}
</style>
