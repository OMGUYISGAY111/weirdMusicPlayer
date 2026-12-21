<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { PART_NAMES as names, type SkinLayout, type SkinPart } from '@/skins/layout'
import { ancestors, groupLayers } from '@/skins/layoutGeometry'
import { checkArtwork } from '@/skins/layoutEdit'
import type { ArtworkSizes } from '@/skins/artwork'

const { items, item, available, hidden, layout, sizes } = defineProps<{
  items: SkinPart[]
  item?: SkinPart
  available: SkinPart['kind'][]
  hidden: string[]
  layout: SkinLayout
  sizes: ArtworkSizes
}>()
const emit = defineEmits<{ select: [key: string]; add: [key: string] }>()
const selected = computed(() => item?.key ?? 'window')
function add(event: Event) {
  const select = event.target as HTMLSelectElement
  const key = select.value
  select.value = ''
  emit('add', key)
}

// 折叠只改变图层列表，画布、属性面板和草稿仍使用全部图层。
const collapsedLayers = ref(new Set<string>())
function toggleLayer(key: string) {
  if (collapsedLayers.value.delete(key)) return
  if (item && ancestors(items, item).some(p => p.key === key)) emit('select', key)
  collapsedLayers.value.add(key)
}
// 直接点画布、添加图层或更换父级时，让选中项在列表中可见。
watch(() => item, current => {
  if (!current || !collapsedLayers.value.size) return
  for (const parent of ancestors(items, current)) collapsedLayers.value.delete(parent.key)
})
const rows = computed(() => {
  const children = groupLayers(items, p => p)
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

const settings = useSettingsStore()
const dpr = ref(window.devicePixelRatio)
const check2x = ref(false)
function updateDpr() { dpr.value = window.devicePixelRatio }
onMounted(() => window.addEventListener('resize', updateDpr))
onUnmounted(() => window.removeEventListener('resize', updateDpr))
const quality = computed(() => checkArtwork(layout, sizes, settings.skinFactor, check2x.value ? 2 : dpr.value))
const lowCount = computed(() => quality.value.filter(q => q.low).length)
</script>

<template>
  <aside class="layers">
    <div class="group"><strong>图层</strong><span>{{ items.length }}</span></div>
    <select class="add" aria-label="添加图层" @change="add">
      <option value="">＋ 添加图层</option>
      <optgroup v-if="hidden.length" label="恢复隐藏图层">
        <option v-for="key in hidden" :key="key" :value="key">{{ key }}</option>
      </optgroup>
      <option v-for="kind in available" :key="kind" :value="kind">{{ names[kind] }}</option>
    </select>
    <slot />
    <button data-layer="window" :aria-pressed="selected === 'window'" @click="emit('select', 'window')">画布<span>W × H</span></button>
    <div v-for="{ p, depth, expanded } in rows" :key="p.key" class="layer-row"
      :style="{ '--indent': depth * 10 + 'px' }">
      <button v-if="expanded !== undefined" class="disclosure" :aria-expanded="expanded"
        :aria-label="(expanded ? '折叠 ' : '展开 ') + p.key" :title="expanded ? '折叠' : '展开'"
        @click="toggleLayer(p.key)" />
      <button :data-layer="p.key" :title="p.key" :aria-pressed="selected === p.key" @click="emit('select', p.key)">
        <b>{{ names[p.kind] }}{{ p.key.slice(p.kind.length) }}</b><span>{{ p.hotspot ? '热区' : p.zIndex }}</span>
      </button>
    </div>
    <details v-if="quality.length" class="quality">
      <summary>素材检查 · {{ lowCount ? lowCount + ' 项偏小' : '尺寸足够' }}</summary>
      <p>皮肤 {{ settings.skinScale }}% · 屏幕 {{ +dpr.toFixed(2) }}×</p>
      <label><input v-model="check2x" type="checkbox" />模拟 2× 屏幕</label>
      <button v-for="q in quality" :key="q.layer + ':' + q.key" :class="{ low: q.low }"
        @click="emit('select', q.layer)">
        {{ q.key }}.png<br />{{ q.image.width }} × {{ q.image.height }} px<br />
        {{ q.low ? '偏小' : '足够' }} · 需 {{ q.w }} × {{ q.h }}
      </button>
    </details>
  </aside>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.layers { border-right: 1px solid var(--mp-border); padding-inline: 10px; }
.group { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.layers button { display: flex; justify-content: space-between; align-items: center; text-align: left; width: 100%; border: none; gap: 4px; }
.layers button:not(:hover):not([aria-pressed=true]) { background: transparent; }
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
.add { background: var(--mp-accent-soft); color: var(--mp-accent); width: 100%; margin: 12px 0 6px; }
.quality { margin-top: 12px; border-top: 1px solid var(--mp-border); padding-top: 12px; font-size: 12px; }
.quality summary { cursor: pointer; font-weight: 600; }
.quality button { display: block; height: auto; overflow-wrap: anywhere; line-height: 1.5; padding: 6px; }
.quality .low { color: var(--mp-danger); }
</style>
