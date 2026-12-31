<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import type { SavedTemplate } from '@/skins/editor/componentTemplates'
import { isLayoutFeature, PART_NAMES as names, type SkinLayout, type SkinPart } from '@/skins/layout'
import { ancestors, groupLayers } from '@/skins/layoutGeometry'
import { DRAG_THRESHOLD } from '@/skins/gestures'
import { canReparent, checkArtwork } from '@/skins/layoutEdit'
import type { ArtworkSizes } from '@/skins/artwork'

const { items, item, level, levels, available, hidden, layout, sizes, library, selection } = defineProps<{
  items: SkinPart[]
  level: number | ''
  levels: number[]
  item?: SkinPart
  available: SkinPart['kind'][]
  hidden: string[]
  layout: SkinLayout
  sizes: ArtworkSizes
  library: SavedTemplate[]
  selection: string[]
}>()
const emit = defineEmits<{ move: [moving: SkinPart[], parent?: SkinPart]; filter: [level: number | '']; select: [key: string, event?: MouseEvent, order?: string[]]; add: [key: string]; menu: [key: string, event: MouseEvent]; pack: []; insert: [name: string] }>()
const selected = computed(() => item?.key ?? 'window')
function filter(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  emit('filter', value === '' ? '' : Number(value))
}
function add(event: Event) {
  const select = event.target as HTMLSelectElement
  const key = select.value
  select.value = ''
  if (key.startsWith('custom:')) emit('insert', key.slice(7))
  else emit('add', key)
}

const tree = ref<HTMLElement>()
const moving = shallowRef<SkinPart[]>([])
const target = ref('')
let start: { id: number; button: HTMLElement; x: number; y: number; parts: SkinPart[] } | undefined
let scrollFrame = 0
let suppressClick = false
function startDrag(e: PointerEvent, part: SkinPart) {
  if (e.button !== 0 || !e.isPrimary || start) return
  suppressClick = false
  const parts = selection.includes(part.key) ? layout.items.filter(p => selection.includes(p.key)) : [part]
  if (!canReparent(layout.items, parts)) return
  const button = e.currentTarget as HTMLElement
  button.setPointerCapture(e.pointerId)
  start = { id: e.pointerId, button, x: e.clientX, y: e.clientY, parts }
}
function hit(x: number, y: number) {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')
  const key = row && tree.value?.contains(row) ? row.dataset.drop : undefined
  if (!key) return ''
  const parent = layout.items.find(p => p.key === key)
  if (!parent && key !== 'window') return ''
  return canReparent(layout.items, moving.value, parent) &&
    moving.value.some(p => p.parent !== parent?.key) ? key : ''
}
function track(x: number, y: number) {
  cancelAnimationFrame(scrollFrame)
  target.value = hit(x, y)
  const panel = tree.value!
  const box = panel.getBoundingClientRect()
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return
  const dy = y < box.top + 24 ? -8 : y > box.bottom - 24 ? 8 : 0
  if (dy && (dy < 0 ? panel.scrollTop > 0 : panel.scrollTop + panel.clientHeight < panel.scrollHeight))
    scrollFrame = requestAnimationFrame(() => { panel.scrollTop += dy; track(x, y) })
}
function drag(e: PointerEvent) {
  if (!start || e.pointerId !== start.id) return
  if (!moving.value.length) {
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= DRAG_THRESHOLD) return
    moving.value = start.parts
    suppressClick = true
  }
  track(e.clientX, e.clientY)
}
function cancelDrag() {
  const old = start
  start = undefined
  cancelAnimationFrame(scrollFrame)
  moving.value = []
  target.value = ''
  if (old?.button.hasPointerCapture(old.id)) old.button.releasePointerCapture(old.id)
}
function drop(e: PointerEvent) {
  if (!start || e.pointerId !== start.id) return
  const parts = moving.value
  const key = parts.length && hit(e.clientX, e.clientY)
  cancelDrag()
  if (key) emit('move', parts, layout.items.find(p => p.key === key))
}
function escape(e: KeyboardEvent) {
  if (!start || e.key !== 'Escape') return
  e.stopPropagation()
  cancelDrag()
}
function pick(e: MouseEvent, part: SkinPart) {
  if (!suppressClick || !e.detail) emit('select', part.key, e, rows.value.map(r => r.p.key))
  suppressClick = false
}
watch(() => layout, cancelDrag)
onMounted(() => window.addEventListener('blur', cancelDrag))
onUnmounted(() => {
  window.removeEventListener('blur', cancelDrag)
  cancelDrag()
})

const groups = computed(() => {
  const result: Record<string, SkinPart['kind'][]> = { 基础组件: [], 播放组件: [], 列表组件: [] }
  for (const kind of available) {
    const category = ['list', 'queue', 'library'].includes(kind) ? '列表组件'
      : isLayoutFeature(kind) || ['play', 'previous', 'next', 'progress', 'mute', 'stop'].includes(kind) ? '播放组件' : '基础组件'
    result[category].push(kind)
  }
  return result
})

// 折叠只改变图层列表，画布、属性面板和草稿仍使用全部图层。
const collapsedLayers = ref(new Set<string>())
function toggleLayer(key: string) {
  if (collapsedLayers.value.delete(key)) return
  if (item && ancestors(items, item).some(p => p.key === key)) emit('select', key)
  collapsedLayers.value.add(key)
}
// 直接点画布、添加图层或更换父级时，让选中项在列表中可见。
watch([() => item, () => level], ([current]) => {
  if (!current || level !== '' || !collapsedLayers.value.size) return
  for (const parent of ancestors(layout.items, current)) collapsedLayers.value.delete(parent.key)
})
const rows = computed(() => {
  const result: { p: SkinPart; depth: number; expanded?: boolean }[] = []
  // 匹配项可能没有同层级的父节点，筛选时平铺展示，不改写折叠状态。
  if (level !== '') {
    for (const p of items) result.push({ p, depth: 0 })
    return result
  }
  const children = groupLayers(items, p => p)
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

const settings = useSettingsStore()
const dpr = ref(window.devicePixelRatio)
const check2x = ref(false)
function updateDpr() { dpr.value = window.devicePixelRatio }
onMounted(() => window.addEventListener('resize', updateDpr))
onUnmounted(() => window.removeEventListener('resize', updateDpr))
const quality = computed(() => checkArtwork(layout, sizes, settings.skinFactor, check2x.value ? 2 : dpr.value)
  .filter(q => level === '' || items.some(p => p.key === q.layer)))
const lowCount = computed(() => quality.value.filter(q => q.low).length)
</script>

<template>
  <aside ref="tree" class="layers" :class="{ nested: layout.items.some(p => p.parent), moving: moving.length }"
    @keydown="escape" @pointermove="drag" @pointerup="drop" @pointercancel="cancelDrag" @lostpointercapture="cancelDrag">
    <div class="group"><strong>图层</strong><span>{{ items.length }}<template v-if="level !== ''"> / {{ layout.items.length }}</template></span></div>
    <select class="level-filter" :class="{ active: level !== '' }" :value="level" aria-label="按层级筛选图层"
      title="只在图层列表和画布显示指定层级，不影响保存" @change="filter">
      <option value="">全部层级</option>
      <option v-for="z in levels" :key="z" :value="z">层级 {{ z }}</option>
    </select>
    <select class="add" aria-label="添加图层" @change="add">
      <option value="">＋ 添加组件</option>
      <optgroup v-if="hidden.length" label="恢复隐藏图层">
        <option v-for="key in hidden" :key="key" :value="key">{{ key }}</option>
      </optgroup>
      <optgroup v-for="(kinds, label) in groups" :key="label" :label="String(label)">
        <option v-for="kind in kinds" :key="kind" :value="kind">{{ names[kind] }}</option>
      </optgroup>
      <optgroup v-if="library.length" label="我的组件">
        <option v-for="t in library" :key="t.name" :value="'custom:' + t.name">{{ t.category ? t.category + ' · ' : '' }}{{ t.name }}</option>
      </optgroup>
    </select>
    <button v-if="selection.length > 1" class="combine" @click="emit('pack')">组合为组件 · {{ selection.length }} 层</button>
    <small v-else>拖到容器、独立表面或画布。Ctrl / Shift 多选，右键组合</small>
    <slot />
    <button data-layer="window" data-drop="window" :class="{ destination: target === 'window' }" :aria-pressed="selected === 'window'" @click="emit('select', 'window')">画布<span>W × H</span></button>
    <div v-for="{ p, depth, expanded } in rows" :key="p.key" class="layer-row" :data-drop="p.key"
      :class="{ source: moving.includes(p), destination: target === p.key }"
      :style="{ '--indent': depth * 10 + 'px' }">
      <button v-if="expanded !== undefined" class="disclosure" :aria-expanded="expanded"
        :aria-label="(expanded ? '折叠 ' : '展开 ') + p.key" :title="expanded ? '折叠' : '展开'"
        @click="toggleLayer(p.key)" />
      <button :data-layer="p.key" :title="p.key" :aria-pressed="selection.includes(p.key)"
        @pointerdown="startDrag($event, p)" @click="pick($event, p)"
        @contextmenu.prevent="emit('menu', p.key, $event)">
        <b>{{ p.component?.name ?? names[p.kind] + p.key.slice(p.kind.length) }}</b><span>{{ p.hotspot ? '热区' : p.zIndex }}</span>
      </button>
    </div>
    <details v-if="quality.length" class="quality">
      <summary>素材检查 · {{ lowCount ? lowCount + ' 项偏小' : '尺寸足够' }}</summary>
      <p>皮肤 {{ settings.skinScale }}% · 屏幕 {{ +dpr.toFixed(2) }}×</p>
      <label><input v-model="check2x" type="checkbox" />模拟 2× 屏幕</label>
      <button v-for="q in quality" :key="q.layer + ':' + q.key" :class="{ low: q.low }"
        @click="emit('select', q.layer)">
        {{ q.image.file ?? q.key }}<br />{{ q.image.width }} × {{ q.image.height }} px<br />
        {{ q.low ? '偏小' : '足够' }} · 需 {{ q.w }} × {{ q.h }}
      </button>
    </details>
  </aside>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.layers small { font-size: 11px; color: var(--mp-dim); }
.layers .combine { background: var(--mp-accent-soft); color: var(--mp-accent); }
.layers { border-right: 1px solid var(--mp-border); padding-inline: 10px; }
.group { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.layers button { display: flex; justify-content: space-between; align-items: center; text-align: left; width: 100%; border: none; gap: 4px; }
.layers button:not(:hover):not([aria-pressed=true]) { background: transparent; }
.layers.nested { scrollbar-gutter: stable; scrollbar-width: thin; }
.layers:has(.disclosure) .layer-row [data-layer]:first-child { padding-left: 22px; }
.layer-row { display: flex; align-items: center; padding-left: min(var(--indent), 36%); border-radius: 8px; }
.layer-row:has([aria-pressed=true]) { background: var(--mp-accent-soft); color: var(--mp-accent); }
.layer-row button[aria-pressed=true] { background: transparent; }
.layer-row [data-layer] { flex: 1; user-select: none; touch-action: pan-y; }
.layer-row:not([data-drop^="surface"]) [data-layer] { cursor: grab; }
.layers.moving [data-layer] { cursor: grabbing; }
.layer-row.source { opacity: .52; }
.layers .destination {
  outline: 2px solid var(--mp-accent); outline-offset: -2px; color: var(--mp-accent);
  background: var(--mp-accent-soft);
}
.destination :is(b, span) { font-weight: 600; }
.layers .disclosure { flex: 0 0 22px; padding: 0; justify-content: center; }
.disclosure + [data-layer] { padding-left: 0; }
.disclosure::before {
  content: ''; width: 6px; height: 6px; border-right: 1.5px solid; border-bottom: 1.5px solid;
  transform: rotate(-45deg);
}
.disclosure[aria-expanded=true]::before { transform: translateY(-1px) rotate(45deg); }
.layers b { font-weight: 400; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.layers button[aria-pressed=true] b { font-weight: 600; }
.level-filter { width: 100%; margin-top: 10px; }
.level-filter.active { border-color: var(--mp-accent); color: var(--mp-accent); }
.add { background: var(--mp-accent-soft); color: var(--mp-accent); width: 100%; margin: 12px 0 6px; }
.quality { margin-top: 12px; border-top: 1px solid var(--mp-border); padding-top: 12px; font-size: 12px; }
.quality summary { cursor: pointer; font-weight: 600; }
.quality button { display: block; height: auto; overflow-wrap: anywhere; line-height: 1.5; padding: 6px; }
.quality .low { color: var(--mp-danger); }
</style>
