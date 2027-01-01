<script setup lang="ts">
import { computed, nextTick, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { host } from '@/bridge/host'
import { FONT_FIELDS, fontValue } from '@/skins/typography'
import SkinPropertyInput from './skin-editor/SkinPropertyInput.vue'
import { BASE_FIELDS } from '@/skins/propertyFields'
import { copyText } from '@/lib/clipboard'
import { useSettingsStore } from '@/stores/settings'
import { useSkinCatalog } from '@/skins/catalog'
import { externalSkinId, variantId, type SkinAssets } from '@/skins/external'
import { SOUND_FIELDS, isLayerSection, supportsPositionMap, PART_DEFINITIONS, PART_NAMES as names, VISUALIZERS, LAYOUT_PARTS, isDecoration, isAssetPath, type ImageField, layerImage, canAnimate, canDynamicClip, canHotspot, appearanceFields, partColorFields, hasTypography, type SkinPart } from '@/skins/layout'
import { useNumberDrag } from '@/skins/editor/useNumberDrag'
import { type LayoutDocument, startLayout, isImageField, type Slot, editSection, removeLayers, layerPlacement, newLayerKey, placePart, canReparent, reparent } from '@/skins/layoutEdit'
import { useLayoutCanvas } from '@/skins/editor/useLayoutCanvas'
import { ancestors, editLayerKeys, parentKey } from '@/skins/layoutGeometry'
import type { ArtworkSizes } from '@/skins/artwork'
import type { Skin, ExternalSkin, SkinFamily } from '@/skins/types'
import { nextDecoration, reservedImage, type SavedTemplate } from '@/skins/editor/componentTemplates'
import { capabilities, instanceFields, overrideFields, type Property } from '@/skins/editor/componentParts'
import SkinTemplatePicker from './skin-editor/SkinTemplatePicker.vue'
import SkinLayerTree from './skin-editor/SkinLayerTree.vue'
import SkinCheatSheet from './SkinCheatSheet.vue'
import SkinView from '@/skins/SkinView.vue'
import SkinImagePicker from './SkinImagePicker.vue'
import { ARTWORK_ACCEPT, TRACK_IMAGES, artworkFile, artworkStem, readArtwork } from '@/skins/artwork'
import { useLayoutDocument } from '@/skins/editor/useLayoutDocument'
import { musicFrameKey } from '@/skins/bindings'
import type { MusicLevels } from '@/playback/music'
import { TEXT_SOURCES } from '@/skins/textBindings'
import { useSkinPreview } from '@/skins/useSkinPreview'
import { CONDITIONS, canOpenWhen, groupsFor } from '@/skins/interactions'
import { canUseStates } from '@/skins/states'
import { canInput } from '@/skins/continuous'
import { FORM_FIELDS } from '@/skins/forms'
import { TASKS } from '@/features/tasks'
import SkinInputEditor from './skin-editor/SkinInputEditor.vue'
import SkinStateEditor from './skin-editor/SkinStateEditor.vue'
import SkinBindingEditor from './skin-editor/SkinBindingEditor.vue'
import SkinFrameEditor from './skin-editor/SkinFrameEditor.vue'
import { supportsRows } from '@/skins/queueRows'
import SkinLocalEditor from './skin-editor/SkinLocalEditor.vue'
import SkinQueueEditor from './skin-editor/SkinQueueEditor.vue'
import SkinLifecycleEditor from './skin-editor/SkinLifecycleEditor.vue'
import SkinInteractionEditor from './skin-editor/SkinInteractionEditor.vue'
import SkinHitMapEditor from './skin-editor/SkinHitMapEditor.vue'

const { skin } = defineProps<{ skin: Skin }>()
const emit = defineEmits<{ close: []; edit: [skin: ExternalSkin] }>()
const settings = useSettingsStore()
const catalog = useSkinCatalog()
const { player, state, simulate, entries: previewFeatures } = useSkinPreview()
state.playing = false
provide(musicFrameKey, shallowRef<MusicLevels>())
const external = skin.kind === 'external' ? skin : undefined
const folder = ref(external?.source?.folder ?? skin.label + ' · 自由布局')
const base: ExternalSkin = skin.kind === 'external' ? skin : {
  kind: 'external', label: skin.label, base: skin, id: externalSkinId(folder.value), desktopWidth: skin.desktopWidth,
}
const draft = useLayoutDocument(external?.source?.ini ?? '', base.assets, external?.family)
const {
  doc, layout, edits, assets, imageCount, dirty, hasChanges, message, isStarter, canUndo, canRedo,
  apply, updateFamily, history: restoreHistory,
} = draft
const isVariant = !!external?.family && external.family.root !== external.id
const selected = ref((isVariant ? layout.value?.items[0] : layout.value?.items.find(p => p.kind === 'play'))?.key ?? 'window')
const rejected = ref(false)
const family = computed(() => doc.value?.family ?? external?.family)
const adding = ref(false)
const newName = ref('')
const nameInput = ref<HTMLInputElement>()
const addButton = ref<HTMLButtonElement>()
const createError = ref('')
type Destination = 'close' | SkinFamily['options'][number]
const pending = ref<Destination>()
const saving = ref(false)
const visibleCss = ref(settings.skinCss)
const board = ref<HTMLElement>()
const frame = ref<HTMLElement>()
const dialog = ref<HTMLElement>()
const reading = ref(false)
const preview = computed<ExternalSkin>(() => ({ ...base, assets: assets.value, layout: layout.value }))
const items = computed(() => [...(layout.value?.items ?? [])].reverse().sort((a, b) => b.zIndex - a.zIndex))
const item = computed(() => layout.value?.items.find(p => p.key === selected.value))
const picker = ref<InstanceType<typeof SkinTemplatePicker>>()
const library = shallowRef<SavedTemplate[]>([])
const extra = ref<string[]>([])
const chosen = computed(() => item.value ? [...extra.value, item.value.key] : [])
const context = ref<{ left: string; top: string }>()
const level = ref<number | ''>('')
const levels = computed(() => [...new Set(items.value.map(p => p.zIndex))])
const shown = computed(() => level.value === '' ? items.value : items.value.filter(p => p.zIndex === level.value))
const shownKeys = computed(() => level.value === '' ? undefined : new Set(shown.value.map(p => p.key)))
provide(editLayerKeys, shownKeys)
function filterLevel(value: number | '') {
  level.value = value
  const keys = shownKeys.value
  if (!keys) return
  if (!keys.has(selected.value)) select('window')
  else extra.value = extra.value.filter(key => keys.has(key))
}
// 改层级、选父层、插入或撤销后，跟随当前图层，不让键盘继续操作看不见的对象。
watch([item, items], ([current]) => {
  if (level.value === '') return
  if (current) level.value = current.zIndex
  else if (!shown.value.length) level.value = ''
})
function select(key: string, event?: MouseEvent, order?: string[]) {
  context.value = undefined
  const keys = new Set(chosen.value)
  if (!event || key === 'window' || !(event.ctrlKey || event.metaKey || event.shiftKey)) {
    extra.value = []
    selected.value = key
    return
  }
  if (event.shiftKey && order && order.includes(selected.value)) {
    const start = order.indexOf(selected.value), end = order.indexOf(key)
    for (const id of order.slice(Math.min(start, end), Math.max(start, end) + 1)) keys.add(id)
  } else if (keys.has(key)) keys.delete(key)
  else keys.add(key)
  selected.value = keys.has(key) ? key : [...keys].at(-1) ?? 'window'
  extra.value = [...keys].filter(k => k !== selected.value)
}
function menu(key: string, event: MouseEvent) {
  if (!chosen.value.includes(key)) select(key)
  if (!chosen.value.length) return
  context.value = { left: Math.min(event.clientX, window.innerWidth - 184) + 'px',
    top: Math.min(event.clientY, window.innerHeight - 96) + 'px' }
}
function pack() {
  context.value = undefined
  picker.value?.open(chosen.value)
}
function insert(text: string, key: string, additions?: SkinAssets) {
  change(text, key, { ...edits.value, ...additions })
}
const instance = computed(() => {
  if (!item.value?.component || !doc.value) return
  try {
    const { fields, members } = instanceFields(doc.value, item.value)
    return { fields, ...capabilities(members, previewFeatures) }
  } catch { return undefined }
})
let installedFonts: ReturnType<typeof host.listFontFamilies> | undefined
function loadFonts() {
  return installedFonts ??= host.listFontFamilies()
}
function override(fields: Property[], value?: string) {
  const current = doc.value!
  const pictures = { ...edits.value }
  for (const f of fields) {
    if (f.type !== 'image') continue
    const old = layerImage(f.item, f.field as ImageField)
    if (old && !reservedImage(current, base.css, old, f.item.key, f.field)) delete pictures[old]
  }
  change(overrideFields(current, fields, value), selected.value, pictures)
}
const parents = computed(() => item.value ? items.value.filter(p => canReparent(items.value, [item.value!], p)) : [])
function moveLayers(moving: SkinPart[], parent?: SkinPart) {
  if (busy.value || !doc.value || !moving.length) return
  try {
    const text = reparent(doc.value, moving, parent)
    if (text !== doc.value.text && change(text, moving.at(-1)!.key))
      extra.value = moving.slice(0, -1).map(p => p.key)
  } catch (error) {
    message.value = (error as Error).message
  }
}
function setParent(event: Event) {
  const input = event.target as HTMLSelectElement
  const parent = parents.value.find(p => p.key === input.value)
  input.value = item.value!.parent ?? ''
  moveLayers([item.value!], parent)
}
function patchLayer(changes: Record<string, string>) {
  const docNow = doc.value!
  const entries = docNow.sections.get(selected.value)?.entries
  const fields = Object.entries(changes).filter(([key, value]) => value || entries?.has(key.toLowerCase()))
  change(editSection(docNow, selected.value, Object.fromEntries(fields)))
}

const groups = computed(() => groupsFor(items.value))
const images = computed(() => Object.keys(assets.value).filter(isDecoration).filter(key => assets.value[key]))
const sizes = shallowRef<ArtworkSizes>({})
const inheritedStyle = () => getComputedStyle(frame.value?.querySelector('.layout-player') ?? document.documentElement)
const canvasFields = BASE_FIELDS.filter(f => f.key === 'Radius' || f.key === 'Background')
const appearance = computed(() => item.value && layout.value ? appearanceFields(item.value, layout.value) : [])
function setProperty(key: string, value: string) {
  change(editSection(doc.value!, selected.value, { [key]: value || null }))
}
const iconColor = computed(() => base.colors?.Icon ?? inheritedStyle().getPropertyValue('--mp-text').trim())
const colorFields = computed(() => {
  const part = item.value
  if (!part) return []
  const theme = inheritedStyle()
  return partColorFields(part).map(field => {
    const custom = part.colors?.[field.key]
    const fallback = 'fallback' in field ? field.fallback : undefined
    const value = custom ?? fallback ?? theme.getPropertyValue(field.variable).trim()
    const inherited = field.key === 'FillColor' && base.colors?.Accent ? '继承皮肤强调色' : '继承应用主题'
    const source = custom ? '独立设置' : fallback ? '默认' : inherited
    return { ...field, value, source, custom, reset: fallback ? '恢复默认' : '恢复继承' }
  })
})
const slider = computed(() => item.value && supportsPositionMap(item.value.kind))
const sliderImages = computed(() => slider.value
  ? TRACK_IMAGES.filter(({ name, key }) => {
      const local = item.value?.localImages?.[key]
      return name === item.value?.kind && ((local && sizes.value[local]) || sizes.value[key])
    }).map(({ label }) => label)
  : undefined)
const available = computed(() => LAYOUT_PARTS.filter(kind =>
  !PART_DEFINITIONS[kind].requiresImage || images.value.length))
const hotspotOptions = computed(() => {
  const used = new Set(doc.value?.sections.keys())
  return LAYOUT_PARTS.filter(kind => canHotspot(kind) && kind !== 'toggle').flatMap(kind => {
    const existing = items.value.filter(p => p.kind === kind && !p.inline).map(p => ({
      key: p.key, label: names[kind] + p.key.slice(kind.length) + ' · 重画',
    }))
    return [...existing, { key: newLayerKey(used, kind), label: names[kind] + (existing.length ? ' · 新增' : '') }]
  })
})
const hidden = computed(() => [...(doc.value?.sections ?? [])].flatMap(([key, section]) => {
  if (!isLayerSection(key) || items.value.some(p => p.key === key)) return []
  const parent = parentKey(section.entries.get('parent')?.value)
  return parent && !items.value.some(p => p.key === parent) ? [] : [key]
}))
const {
  zoom, zoomSteps, viewScale, zoomAt, chooseZoom, snap, gridStep, stretch, guides,
  handles, selection, secondaryStyle, hotspotKey, drawing, dragging, interacting, begin, move, finish, nudge,
} = useLayoutCanvas(draft, player, { board, frame, items, item, extra, saving, select, change })
// 新增、删除或撤销可能使待画热区的名字指向另一个图层。
watch(doc, () => { if (!drawing.value) hotspotKey.value = '' })
const { cursor: numberCursor, start: startNumberDrag } = useNumberDrag(draft, propertyText)
const busy = computed(() => !!numberCursor.value || saving.value || reading.value || catalog.scanning || interacting.value)
const canSave = computed(() => hasChanges.value && !!folder.value.trim() && host.canSaveSkinLayout && !busy.value)
onMounted(() => dialog.value?.focus())
// 方向键微调传入 null，保留多选以便连续移动。
function change(text: string, key: string | null = selected.value, pictures = edits.value) {
  if (saving.value) return false
  rejected.value = !apply(text, pictures)
  if (!rejected.value && key !== null) select(layout.value!.items.some(p => p.key === key) ? key : 'window')
  return !rejected.value
}
function history(redo = false) {
  if (reading.value || interacting.value || saving.value) return
  imported.value = ''
  extra.value = []
  restoreHistory(redo)
  if (!item.value) selected.value = 'window'
}
const importFolder = ref('')
const importFiles = ref<HTMLInputElement>()
const imported = ref('')
async function importPictures(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  const current = doc.value
  if (!current || !files.length || busy.value) return
  const folder = importFolder.value.trim().toLowerCase()
  const prefix = 'assets/' + (folder ? folder + '/' : '')
  const pictures = { ...edits.value }
  imported.value = ''
  reading.value = true
  try {
    if (files.reduce((total, file) => total + file.size, 0) > 64 * 1024 * 1024)
      throw Error('本批素材超过 64 MiB，请减少图片或压缩后导入。')
    for (const file of files) {
      const stem = prefix + artworkStem(file.name)
      let key = stem
      for (let n = 2; ; n++) {
        if (!isAssetPath(key)) throw Error('素材路径无效：' + file.name + '。请使用中英文、数字、短横线或下划线。')
        if (!assets.value[key] && !pictures[key]) break
        key = stem + '-' + n
      }
      pictures[key] = await readArtwork(file)
    }
    change(current.text, selected.value, pictures)
    imported.value = '已导入 ' + files.length + ' 张，保存后写入 ' + prefix
  } catch (error) {
    message.value = (error as Error).message
  } finally { reading.value = false }
}
function chooseImage(slot: Slot, data?: string, existing?: SkinPart['source'], target = item.value) {
  const current = doc.value!
  const pictures = { ...edits.value }
  let text = current.text
  if (isImageField(slot)) {
    // 多个图层或 CSS 共用图片时分配空槽，独用的图片可在原位替换。
    const old = layerImage(target, slot)
    const reserved = (id: string) => reservedImage(current, base.css, id, target?.key, slot)
    const reusable = old && !reserved(old) ? old : undefined
    if (reusable) delete pictures[reusable]
    let key = existing
    if (!key && data) {
      key = images.value.find(k => assets.value[k] === data) ?? reusable ??
        nextDecoration(base.assets ?? {}, pictures, reserved)
    }
    if (key && data && base.assets?.[key] !== data) pictures[key] = data
    if (key !== old || (key && artworkFile(key, data) !== artworkFile(key, assets.value[key])))
      text = editSection(current, target!.key, { [slot[0].toUpperCase() + slot.slice(1)]: key ? artworkFile(key, data) : '' })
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
function propertyText(current: LayoutDocument, key: string, value: string) {
  const part = current.layout.items.find(p => p.key === selected.value)
  if (part && ['x', 'y', 'width', 'height'].includes(key) && value !== '')
    return placePart(current, part, { ...part, [key]: Number(value) }, stretch.value)
  return editSection(current, selected.value, { [key]: value })
}
function update(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const current = doc.value!
  const part = item.value
  change(propertyText(current, key, input.value))
  if (doc.value === current) {
    if (key === 'clip') input.value = String(Number(part?.clip))
    else input.value = key.startsWith('Closed') ? closedCoordinate(key) : String(Reflect.get(part ?? current.layout, key) ?? '')
  }
}
function add(key: string) {
  const current = doc.value!
  if (hidden.value.includes(key)) {
    const values = current.sections.get(key)!
    const patch: Record<string, number> = { Visible: 1 }
    if (Number(values.entries.get('opacity')?.value) === 0) patch.Opacity = 1
    change(editSection(current, key, patch), key)
    return
  }
  const kind = available.value.find(k => k === key.replace(/^new:/, ''))
  if (!kind) return
  const name = newLayerKey(new Set(current.sections.keys()), kind)
  const initial = PART_DEFINITIONS[kind]
  const [w, h] = initial.size ?? (initial.text ? [144, 28] : [40, 40])
  const fields = layerPlacement(current.layout, item.value, kind, w, h)
  if (kind === 'container' && !fields.Parent) fields.LocalState = 1
  if (kind === 'label') fields.Text = '新文本'
  if (kind === 'shape') fields.Background = '#9183ed'
  if (initial.requiresImage) fields.Source = images.value[0]
  change(editSection(current, name, fields), name)
}
function hide() {
  if (item.value && !protectsPlay.value)
    change(editSection(doc.value!, item.value.key, { Visible: 0 }), 'window')
}

const protectsPlay = computed(() => {
  if (isVariant || !chosen.value.length) return false
  const removing = new Set(chosen.value)
  return !items.value.some(p => p.kind === 'play' && !removing.has(p.key) &&
    !ancestors(items.value, p).some(parent => removing.has(parent.key)))
})
function deleteSelection() {
  context.value = undefined
  if (!doc.value || busy.value || !chosen.value.length) return
  if (protectsPlay.value) {
    message.value = '主皮肤至少要保留一个可见的播放键，请将一个播放键移出所选图层。'
    return
  }
  const { text, count } = removeLayers(doc.value, chosen.value)
  if (change(text, 'window')) {
    message.value = '已删除 ' + count + ' 个图层，可按 Ctrl+Z 撤销。'
    dialog.value?.focus()
  }
}
// Esc 和点击遮罩都可能先于输入框的 change，退出前先提交正在编辑的值。
function commitField() {
  const field = document.activeElement
  if (field instanceof HTMLElement && dialog.value?.contains(field) && field.matches('input,textarea,select'))
    field.blur()
  if (!rejected.value) return true
  rejected.value = false
  return false
}
function keydown(event: KeyboardEvent) {
  if (pending.value || saving.value || adding.value) return
  if (context.value && event.key === 'Escape') {
    event.stopPropagation()
    context.value = undefined
    return
  }
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (ctrl && key === 's') {
    event.preventDefault()
    if (commitField()) void save()
    return
  }
  if ((event.target as HTMLElement).matches('input,select,textarea')) return
  if (ctrl && (key === 'z' || key === 'y')) {
    event.preventDefault()
    history(key === 'y' || event.shiftKey)
    return
  }
  if (!item.value || interacting.value) return
  if (key === 'delete') { event.preventDefault(); if (!event.repeat) deleteSelection(); return }
  nudge(event)
}
async function copyIni() {
  message.value = await copyText(doc.value!.text) ? '已复制 skin.ini' : '复制失败，请重试。'
}
// 仅切换正在编辑的文档。真正应用到播放器仍由「保存并应用」负责。
function leave(destination: Destination) {
  pending.value = undefined
  if (destination === 'close') return emit('close')
  if (!family.value) return
  const target = catalog.getSkin(variantId(family.value.root, destination.value))
  if (target?.kind !== 'external') {
    message.value = '目标皮肤已移除，请返回设置刷新皮肤。'
    return
  }
  emit('edit', target)
}
function requestEdit(key: string) {
  const target = family.value?.options.find(o => o.value === key)
  if (!target || target.value === family.value?.current) return
  if (dirty.value) pending.value = target
  else leave(target)
}
function changeSkin(event: Event) {
  if (!family.value) return
  const picker = event.target as HTMLSelectElement
  const key = picker.value
  picker.value = family.value.current
  requestEdit(key)
}
function showAdd(open: boolean) {
  adding.value = open
  newName.value = createError.value = ''
  void nextTick(() => (open ? nameInput : addButton).value?.focus())
}
async function addVariant() {
  if (!external || busy.value || !newName.value.trim()) return
  saving.value = true
  try {
    const result = await catalog.createVariant(external, newName.value, startLayout(''))
    if (!('updated' in result)) { createError.value = result.error; return }
    if (!dirty.value) return emit('edit', result.updated)
    const current = catalog.getSkin(external.id)
    if (current?.kind !== 'external' || !current.family || !result.updated.family) {
      createError.value = '已创建子皮肤，当前目录已变化，请返回设置刷新皮肤。'
      return
    }
    updateFamily(current.family)
    adding.value = false
    requestEdit(result.updated.family.current)
  } finally { saving.value = false }
}
async function save(destination: Destination | undefined = pending.value) {
  if (!canSave.value) return
  saving.value = true
  try {
    const result = await catalog.saveDraft(skin, folder.value, 'ini', doc.value!.text, edits.value)
    if (!result.id) { pending.value = undefined; message.value = result.error; return }
    // 退出时保存当前文档，不因查看其他子皮肤而切换播放器。内置模板另存后打开新副本。
    if (!destination || !external) settings.selectSkin(result.id)
    leave(destination ?? 'close')
  } catch (error) {
    pending.value = undefined
    message.value = error instanceof Error ? error.message : '保存布局失败，请重试。'
  } finally { saving.value = false }
}
function requestClose() {
  if (saving.value || reading.value || numberCursor.value) return
  if (adding.value) return showAdd(false)
  if (pending.value) { pending.value = undefined; return }
  if (context.value) { context.value = undefined; return }
  if (hotspotKey.value) { finish(true); hotspotKey.value = ''; return }
  if (dragging.value) return finish(true)
  if (!commitField()) return
  if (!dirty.value) return emit('close')
  if (!host.canSaveSkinLayout) { pending.value = 'close'; return }
  if (!folder.value.trim()) { message.value = '请填写副本名称后再退出。'; return }
  if (catalog.scanning) { message.value = '正在刷新皮肤，请稍后再退出。'; return }
  void save('close')
}
defineExpose({ requestClose })
</script>

<template>
  <section ref="dialog" class="layout-editor" :class="{ 'adjusting-number': numberCursor }" data-desktop-dialog tabindex="-1" role="dialog" aria-modal="true"
    aria-label="皮肤布局编辑器" @keydown="keydown">
    <div v-if="context" class="context" @pointerdown.self="context = undefined" @contextmenu.prevent="context = undefined">
      <div class="layer-menu" :style="context">
        <button class="pack-menu" @click="pack">组合为组件 · {{ chosen.length }} 层</button>
        <button class="delete-layer" :disabled="busy || protectsPlay" @click="deleteSelection">删除所选图层 · Delete</button>
      </div>
    </div>
    <header :inert="!!pending || adding">
      <div class="heading"><strong>布局编辑器</strong><span>{{ skin.label }}{{ dirty ? ' · 未保存' : '' }}</span></div>
      <select v-if="family && family.options.length > 1" class="edit-variant" aria-label="切换编辑的皮肤"
        :value="family.current" :disabled="busy" @change="changeSkin">
        <option v-for="option in family.options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <button v-if="external?.source && host.canSaveSkinLayout" ref="addButton" class="add-variant"
        :disabled="busy" @click="showAdd(true)">＋ 添加子皮肤</button>
      <SkinCheatSheet :preview="frame" :items="items" :assets="assets" :selected="item?.key ?? ''" />
      <button class="undo" title="撤销 Ctrl+Z" :disabled="!canUndo || saving" @click="history()">撤销</button>
      <button class="redo" title="重做 Ctrl+Y" :disabled="!canRedo || saving" @click="history(true)">重做</button>
      <button class="back" :disabled="saving || reading" @click="requestClose">
        {{ saving ? '保存中…' : dirty && host.canSaveSkinLayout ? '保存并返回设置' : '返回设置' }}
      </button>
    </header>
    <div v-if="layout && doc" class="body" :inert="saving || !!pending || adding || reading">
      <SkinLayerTree :items="shown" :level="level" :levels="levels" @filter="filterLevel"
        :item="item" :available="available" :hidden="hidden"
         :layout="layout" :sizes="sizes" :library="library" :selection="chosen"
        @move="moveLayers" @select="select" @add="add" @menu="menu" @pack="pack" @insert="picker?.insertSaved($event)">
        <SkinTemplatePicker ref="picker" :doc="doc" :item="item" :assets="assets" :skin="base"
          @library="library = $event" @insert="insert" />
        <details class="asset-import">
          <summary>导入素材 · {{ images.length }} 张</summary>
          <label>assets/ 下的目录
            <input v-model="importFolder" placeholder="可选，如 knob" aria-label="素材子目录" />
          </label>
          <input ref="importFiles" type="file" hidden multiple :accept="ARTWORK_ACCEPT" @change="importPictures" />
          <button type="button" @click="importFiles?.click()">批量选择 PNG/GIF</button>
          <small>{{ imported || '同名自动编号。导入后可在「已有素材」中选用。' }}</small>
        </details>
      </SkinLayerTree>
      <main>
        <div class="bar">
          <select :value="zoom" aria-label="画布缩放" title="在画布上滚动滚轮缩放" @change="chooseZoom">
            <option :value="0">适应窗口</option>
            <option v-if="zoom && !zoomSteps.includes(zoom)" :value="zoom">{{ Math.round(zoom * 1000) / 10 }}%</option>
            <option v-for="scale in zoomSteps" :key="scale" :value="scale">{{ scale * 100 }}%</option>
          </select>
          <label><input v-model="snap" type="checkbox" />吸附 {{ gridStep }} px</label>
          <select v-model="hotspotKey" aria-label="框选透明热区" :disabled="interacting">
            <option value="">框选热区…</option>
            <option v-for="option in hotspotOptions" :key="option.key" :value="option.key">{{ option.label }}</option>
          </select>
          <label v-if="base.css || layout.componentCss"><input v-model="visibleCss" type="checkbox" />CSS</label>
          <button :aria-pressed="state.playing" @click="simulate(state.playing ? 'paused' : 'playing')">{{ state.playing ? '暂停模拟' : '模拟播放' }}</button>
        </div>
        <div ref="board" class="artboard" :class="{ free: viewScale }" @wheel.prevent.stop="zoomAt"
          @pointerdown.self="select('window')">
          <div ref="frame" class="design" :class="{ marking: hotspotKey, positioning: dragging }" tabindex="0" aria-label="布局画布"
            title="在同一位置重复单击可轮选重叠图层，拖动操作已选图层"
            :style="viewScale ? { width: layout.width * viewScale + 'px', height: layout.height * viewScale + 'px' }
              : { aspectRatio: layout.width / layout.height, width: 'min(100cqw, ' + (100 * layout.width / layout.height) + 'cqh)' }"
            @contextmenu.prevent="menu(($event.target as HTMLElement).closest('.piece')?.getAttribute('data-part') ?? selected, $event)"
            @pointerdown.capture.prevent="begin" @pointermove="move"
            @pointerup="finish(false, $event)" @pointercancel="finish(true, $event)" @lostpointercapture="finish(true, $event)"
            @click.capture.prevent.stop @dragstart.prevent>
            <div class="drawing" aria-hidden="true">
              <SkinView editing :edit-key="selected" :skin="preview" :player="player" :css-enabled="visibleCss" :draft-css="base.css ?? ''"
                @artwork-sizes="sizes = $event" />
            </div>
            <div v-if="snap" class="grid" :style="{ backgroundSize: (gridStep * 100 / layout.width) + '% ' + (gridStep * 100 / layout.height) + '%' }"></div>
            <div v-if="guides.x !== undefined" class="guide vertical" :style="{ left: guides.x / layout.width * 100 + '%' }" />
            <div v-if="guides.y !== undefined" class="guide horizontal" :style="{ top: guides.y / layout.height * 100 + '%' }" />
            <div v-for="p in items.filter(p => extra.includes(p.key))" :key="p.key" class="selection secondary"
              :style="secondaryStyle(p)" />
            <div v-if="!hotspotKey || drawing" class="selection" :class="{ 'canvas-selection': !item && !drawing }" :style="selection">
              <i v-for="handle in drawing ? [] : handles" :key="handle" :data-handle="handle" :style="{ cursor: handle + '-resize' }"></i>
            </div>
          </div>
        </div>
        <div class="readout">
          <span>画布 {{ layout.width }} × {{ layout.height }}</span>
          <span v-if="hotspotKey">在画布拖出「{{ hotspotOptions.find(o => o.key === hotspotKey)?.label }}」热区 · Esc 取消</span>
          <span v-else-if="item">X {{ item.x }}　Y {{ item.y }}　{{ item.width }} × {{ item.height }}</span>
          <span v-else>拖动外框调整大小 · 滚轮缩放视图</span>
        </div>
      </main>
      <span v-if="numberCursor" :style="numberCursor" class="number-cursor" aria-hidden="true"></span>
      <aside class="inspect" @keydown.enter="($event.target as HTMLElement).blur()">
        <div class="group"><strong>{{ item ? names[item.kind] : '画布' }}</strong>
          <button v-if="item?.parent" class="select-parent" :title="item.parent" @click="select(item.parent)">选父层</button>
          <button v-if="item && !extra.length && !protectsPlay" class="hide" @click="hide">隐藏</button>
          <button v-if="item" class="delete-layer" :disabled="busy || protectsPlay"
            :title="protectsPlay ? '主皮肤至少要保留一个可见的播放键' : '删除所选图层及全部子层，Ctrl+Z 撤销'"
            @click="deleteSelection">{{ extra.length ? '删除所选 ' + chosen.length + ' 层' : '删除' }}</button>
        </div>
        <code>[{{ doc.sections.get(selected)?.header }}]</code>
        <p v-if="extra.length" class="drag-tip">已选 {{ chosen.length }} 层，拖动任一选中层或按方向键一起移动。按住 Shift + 方向键移动 10 像素。</p>
        <p v-else-if="item?.kind === 'container'" class="drag-tip">拖动内部可整体移动，单击可选中子层。</p>
        <section v-if="item && hasTypography(item)" :key="item.key" class="fields typography" @pointerdown="!busy && startNumberDrag($event)">
          <strong class="full">文字样式</strong>
          <div v-for="f in FONT_FIELDS" :key="f.key" class="property" :class="{ full: f.type === 'font' }" :title="f.hint">
            <span v-if="f.type !== 'font'">{{ f.label }}</span>
            <SkinPropertyInput :field="f" :value="fontValue(item, f)" :load-fonts="loadFonts"
              :name="f.key === 'FontSize' ? 'fontsize' : f.name" @change="setProperty(f.key, $event)" />
          </div>
        </section>
        <section v-if="item?.component && instance" class="instance">
          <strong>{{ item.component.name }}</strong> · {{ item.component.category }}
          <p v-if="instance.dependencies.length">{{ instance.dependencies.join(' · ') }}</p>
          <p v-for="id in item.component.provides" :key="id">{{ instance.provides.get(id) ?? id }} · {{ instance.provides.has(id) ? '已匹配，可用时从更多收起' : '当前输出不匹配' }}</p>
          <div v-for="f in instance.fields" :key="f.item.key + ':' + f.field" class="parameter">
            <div class="group"><b :title="f.item.key + ' · ' + f.field">{{ f.label }}</b>
              <button @click="override([f])">恢复</button></div>
            <SkinImagePicker v-if="f.type === 'image'" :single="[f.field as ImageField, f.label]" :item="f.item"
              :assets="assets" :edits="edits" :layout="layout" @reading="reading = $event" @error="message = $event"
              @choose="(slot, data, existing) => data ? chooseImage(slot, data, existing, f.item) : override([f])" />
            <SkinPropertyInput v-else :field="f" :value="f.value" :load-fonts="loadFonts" @change="override([f], $event)" />
          </div>
          <button v-if="instance.fields.length" class="reset-component" @click="override(instance.fields)">全部恢复默认</button>
        </section>
        <div v-if="item?.field || item?.submit" class="fields">
          <label v-if="item.field" class="full">输入绑定
            <select name="fieldBind" :value="item.field" @change="update('FieldBind', $event)">
              <option v-for="(name, key) in FORM_FIELDS" :key="key" :value="key">{{ name }}</option>
            </select>
          </label>
          <template v-if="item.submit">
            <label class="full">提交任务
              <select name="task" :value="item.submit.task" @change="update('Task', $event)">
                <option v-for="(name, key) in TASKS" :key="key" :value="key">{{ name }}</option>
              </select>
            </label>
            <label class="full">提交时展开
              <select name="openGroup" :value="item.submit.openGroup ?? ''" @change="update('OpenGroup', $event)">
                <option value="">不展开</option>
                <option v-for="group in groups.filter(g => items.some(p => p.group === g))" :key="group">{{ group }}</option>
              </select>
            </label>
            <label>执行中<input name="runningText" :value="item.submit.running" @change="update('RunningText', $event)" /></label>
            <label>成功<input name="successText" :value="item.submit.success" @change="update('SuccessText', $event)" /></label>
            <label>失败<input name="failureText" :value="item.submit.failure" @change="update('FailureText', $event)" /></label>
          </template>
          <label class="full">{{ item.submit ? '按钮文字' : '提示或标签' }}
            <input name="text" :value="item.text" placeholder="自动" @change="update('Text', $event)" />
          </label>
          <p v-if="item.submit?.task === 'search' || item.field === 'keyword'" class="full">添加列表并选择「搜索结果」。回车或点搜索按钮时展开指定分组。</p>
        </div>
        <details v-if="item && (base.source?.sounds || item.sounds)" class="sound-fields">
          <summary>交互音效</summary>
          <template v-for="(label, field) in SOUND_FIELDS" :key="field">
            <label v-if="field === 'ClickSound' || item.kind === 'image' && item.group">{{ label }}
              <select :name="field" :value="item.sounds?.[field] ?? ''" @change="update(field, $event)">
                <option value="">无</option>
                <option v-for="(_, file) in base.source?.sounds" :key="file" :value="file">{{ file }}</option>
              </select>
            </label>
          </template>
        </details>
        <SkinQueueEditor v-if="item && supportsRows(item.kind)" :item="item" @patch="patchLayer" />
        <SkinInputEditor v-if="item && canInput(item.kind)" :key="'input-' + item.key" :item="item" @patch="patchLayer" />
        <SkinLocalEditor :item="item" :layout="layout" @patch="patchLayer" />
        <SkinHitMapEditor v-if="item" :key="'hit-' + item.key" :item="item" :images="images" :assets="assets" @patch="patchLayer" />
        <SkinInteractionEditor v-if="item" :family="family" :item="item" :items="items" @patch="patchLayer" />
        <SkinStateEditor :load-fonts="loadFonts" v-if="item && canUseStates(item.kind)" :key="'state-' + item.key"
          :item="item" :layout="layout" :player="player" :assets="assets" :edits="edits" :preview="frame"
          @patch="patchLayer" @simulate="simulate" @choose="chooseImage" @reading="reading = $event" @error="message = $event" />
        <SkinFrameEditor v-if="item && (slider || item.kind === 'image' && item.closed)" :key="'frames-' + item.key" :item="item" @patch="patchLayer" />
        <SkinBindingEditor v-if="item && canAnimate(item.kind)" :key="item.key" :item="item" :player="player" @patch="patchLayer" />
        <div v-if="item?.kind === 'label'" class="fields text-binding">
          <label class="full">文本来源
            <select name="textBind" :value="item.textBind ?? ''" @change="update('textBind', $event)">
              <option value="">固定文本</option>
              <option v-for="(source, key) in TEXT_SOURCES" :key="key" :value="key">{{ source.name }}</option>
            </select>
          </label>
          <label class="full">{{ item.textBind ? '无数据时显示' : '文本' }}
            <input name="text" :value="item.text" @change="update('text', $event)" />
          </label>
          <p v-if="item.source" class="full">已设置图层图片，显示图片时会遮住文本。</p>
          <p v-else-if="item.textBind === 'queuesource'" class="full">显示播放队列来自哪个歌单，浏览其他歌单不会改变这里。</p>
        </div>
        <label v-if="item && canDynamicClip(item.kind)" class="hot-toggle">
          <input type="checkbox" name="dynamicClip" :checked="item.dynamicClip"
            @change="change(editSection(doc, selected, { DynamicClip: item.dynamicClip ? 0 : 1 }))" />动态透明裁切
        </label>
        <p v-if="item?.dynamicClip">桌面模式下需开启画布的「按背景裁切」，并在 background.png 留出透明区域。静图和 GIF 当前帧都会计入窗口轮廓。</p>
        <label v-if="item && canHotspot(item.kind)" class="hot-toggle">
          <input type="checkbox" :checked="item.hotspot"
            @change="change(editSection(doc, selected, { Hotspot: item.hotspot ? 0 : 1 }))" />透明热区
        </label>
        <p v-if="item?.hotspot">虚线仅供编辑，实际播放时保留操作和键盘焦点。{{ item.kind === 'volume' ? '横向拖动调节音量，静音需另画热区。' : '' }}</p>
        <section v-if="item && colorFields.length" class="part-colors">
          <div v-for="field in colorFields" :key="field.key">
            <label>
              <input type="color" :name="field.key" :value="field.value" @change="update(field.key, $event)" />
              <span>{{ field.label }}<small>{{ field.value }} · {{ field.source }}</small></span>
            </label>
            <button v-if="field.custom" type="button" :aria-label="field.reset + field.label"
              @click="change(editSection(doc, selected, { [field.key]: '' }))">{{ field.reset }}</button>
          </div>
          <p v-if="item.positionMap">灰度位置图 {{ item.positionMap }}.png 沿用填充色，未点亮处降低透明度。轨道颜色仅用于直线滑杆。</p>
          <p v-if="sliderImages?.length">直线滑杆的{{ sliderImages.join('、') }}使用图片，优先显示原图。</p>
        </section>
        <label v-if="item?.kind === 'volume' && !item.hotspot && !item.positionMap">自带静音键
          <select name="showMute" :value="item.showMute === undefined ? '' : Number(item.showMute)" @change="update('ShowMute', $event)">
            <option value="">自动（有独立静音键时隐藏）</option>
            <option value="1">显示</option>
            <option value="0">隐藏</option>
          </select>
        </label>
        <SkinImagePicker :key="selected" :item="item" :assets="assets" :edits="edits" :layout="layout"
          @choose="chooseImage"
          @error="message = $event" @reading="reading = $event" />
        <p class="drag-tip">左右拖动数字或标题调节，单击可输入。Esc 取消拖动。</p>
        <div class="fields geometry" @pointerdown="!busy && startNumberDrag($event)">
          <template v-if="item">
            <label v-if="item.kind !== 'surface' && parents.length" class="full">父容器或独立表面
              <select name="parent" :value="item.parent ?? ''" @change="setParent">
                <option value="">根画布</option>
                <option v-for="p in parents" :key="p.key" :value="p.key">{{ p.key }}</option>
              </select>
            </label>
            <label v-if="item.kind === 'container'" class="full stretch"><input v-model="stretch" type="checkbox" />调整宽高时缩放子图层</label>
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
          <template v-if="!item">
            <component v-for="f in canvasFields" :key="f.key" :is="f.key === 'Background' ? 'div' : 'label'"
              class="property" :class="{ full: f.key === 'Background' }">{{ f.label }}
              <SkinPropertyInput reset-background :field="f" :name="f.name" :value="layout[f.name]" :load-fonts="loadFonts"
                :fallback="f.type === 'color' ? '#ffffff' : undefined" @change="setProperty(f.key, $event)" />
            </component>
          </template>
          <template v-if="item">
            <label v-if="item.kind === 'visualizer'">效果<select :value="item.effect" @change="update('effect', $event)">
              <option v-for="(label, id) in VISUALIZERS" :key="id" :value="id">{{ label }}</option>
            </select></label>
            <label v-if="item.kind !== 'play' && item.kind !== 'toggle'">分组<select :value="item.group ?? ''" @change="update('group', $event)">
              <option value="">常显</option>
              <option v-for="group in groups" :key="group" :value="group">{{ group }}</option>
            </select></label>
            <label v-if="item.target" class="full">
              <input type="checkbox" name="autoOpen" :checked="item.autoOpen"
                @change="change(editSection(doc, selected, { AutoOpen: item.autoOpen ? 0 : 1 }))" />加载后自动展开
            </label>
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
            <component v-for="f in appearance" :key="f.key" :is="f.key === 'Background' ? 'div' : 'label'"
              class="property" :class="{ full: f.key === 'Background' }">
              {{ slider && f.key === 'Background' ? '图层底色' : slider && f.key === 'Color' ? '喇叭颜色' : f.label }}
              <SkinPropertyInput reset-background :field="f" :name="f.key.toLowerCase()" :value="item[f.name]" :load-fonts="loadFonts"
                :fallback="f.key === 'Background' ? '#ffffff' : slider && f.key === 'Color' ? iconColor : undefined"
                @change="setProperty(f.key, $event)" />
            </component>
            <label v-if="item.kind === 'toggle'" class="full">文本<input :value="item.text" @change="update('text', $event)" /></label>
          </template>
        </div>
        <SkinLifecycleEditor v-if="!item" :layout="layout" @patch="patchLayer" />
        <p>{{ item ? '拖动图层移动，拖动选框调整大小。方向键微调，按住 Shift 每次移动 10 px。' : '拖动手柄调整画布宽高。缩小时会停在最外侧图层的边界。' }}</p>
      </aside>
    </div>
    <p v-else class="invalid">请先修正 skin.ini 中的错误，刷新皮肤后重新打开。</p>
    <footer>
      <form v-if="adding" class="new-variant" @submit.prevent="addVariant">
        <label>子皮肤名称<input ref="nameInput" v-model="newName" maxlength="80" :disabled="saving"
          placeholder="例如 mini 或 迷你版" @input="createError = ''" /></label>
        <span role="status" :class="{ notice: createError }">{{ createError || '名称同时用作 ID。从起始布局创建，支持中文、字母、数字、短横线和下划线。' }}</span>
        <button type="button" :disabled="saving" @click="showAdd(false)">取消</button>
        <button type="submit" class="save-layout" :disabled="busy || !newName.trim()">{{ saving ? '正在创建…' : '创建子皮肤' }}</button>
      </form>
      <template v-else-if="pending">
        <strong role="status">{{ pending === 'close' ? '放弃未保存的布局更改？' : '切换到「' + pending.label + '」前保存当前更改？' }}</strong>
        <button class="resume" :disabled="saving" @click="pending = undefined">继续编辑</button>
        <button class="discard" :disabled="saving" @click="leave(pending)">{{ pending === 'close' ? '放弃更改' : '放弃并切换' }}</button>
        <button v-if="pending !== 'close'" class="save-layout" :disabled="!canSave" @click="save()">保存并切换</button>
      </template>
      <template v-else>
        <label v-if="!external && host.canSaveSkinLayout">副本名称<input v-model="folder" maxlength="80" :disabled="saving" /></label>
        <span role="status" :class="{ notice: message }">{{ message || (!host.canSaveSkinLayout ? '可复制 INI，直接保存需要新版客户端。'
          : imageCount ? '将保存布局并写入 ' + imageCount + ' 张图片，同名图片会被替换。'
          : isStarter ? (external ? '应用后将此皮肤转为自由布局，保留素材与 CSS。' : '先另存为独立皮肤，重新打开布局编辑器即可添加子皮肤。') : '只更新 skin.ini，保留素材与 CSS。') }}</span>
        <button v-if="dirty && host.canSaveSkinLayout" class="discard-layout" :disabled="busy"
          @click="pending = 'close'">放弃更改…</button>
        <button v-if="doc" @click="copyIni">复制 INI</button>
        <button v-if="doc" class="save-layout" :disabled="!canSave" @click="save()">{{ external ? '保存并应用' : '另存并应用' }}</button>
      </template>
    </footer>
  </section>
</template>

<style scoped src="./skin-editor/controls.css"></style>
<style scoped>
.layout-editor {
  --number-arrow: url('./skin-editor/number-drag.svg');
  display: flex; flex-direction: column; width: min(1160px, calc(100vw - 40px)); height: min(760px, calc(100dvh - 40px));
  overflow: hidden; border-radius: 18px; background: var(--mp-panel); box-shadow: var(--mp-shadow-lg);
  font-size: 13px; outline: none; color: var(--mp-text); accent-color: var(--mp-accent);
}
header, footer, .group, .bar, .readout, footer label, .bar label { display: flex; align-items: center; gap: 8px; }
header, footer { flex-wrap: wrap; padding: 12px 18px; }
.asset-import { margin: 8px 0; overflow-wrap: anywhere; }
.asset-import summary { cursor: pointer; color: var(--mp-accent); }
.asset-import label, .asset-import small { display: block; margin-block: 6px; font-size: 12px; }
.asset-import input, .asset-import button { width: 100%; box-sizing: border-box; }
.add-variant { color: var(--mp-accent); }
.new-variant { width: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.edit-variant { max-width: min(220px, 28vw); text-overflow: ellipsis; }
header { border-bottom: 1px solid var(--mp-border); }
.heading, footer span, footer strong { flex: 1; min-width: 110px; }
.heading strong { font-size: 18px; }
.heading span { display: block; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }
.body { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--layer-width, 156px) minmax(0, 1fr) var(--inspect-width, 210px); }
.group, .readout { justify-content: space-between; }
.body:has(.states[open]) { --inspect-width: clamp(210px, 25vw, 292px); }
.body:has(.layers.nested) { --layer-width: clamp(160px, 21vw, 182px); }
aside { min-width: 0; padding: 14px; overflow: auto; overscroll-behavior: contain; }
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
.positioning :deep(.piece[data-states]) { transition: none !important; }
.drawing :deep(.piece.off-level) { visibility: hidden !important; pointer-events: none !important; }
.drawing :deep(.piece.off-level > .piece:not(.off-level)) { visibility: visible; }
.drawing :deep(.piece:hover:not(:has(.piece:hover))) { outline: 1px dashed var(--mp-accent); }
.drawing :deep(.piece.hotspot), .marking .selection {
  outline: 1px dashed var(--mp-accent); background: color-mix(in srgb, var(--mp-accent) 15%, transparent);
  box-shadow: inset 0 0 0 1px var(--mp-panel);
}
.marking, .marking :deep(.piece) { cursor: crosshair; }
.drawing :deep(.piece > .visual), .drawing :deep(.piece > .visual *) { pointer-events: none !important; }
.grid { pointer-events: none; background-image: linear-gradient(#6482c638 1px, transparent 1px), linear-gradient(90deg,#6482c638 1px,transparent 1px); }
.context { position: fixed; inset: 0; z-index: 2000; }
.layer-menu { position: fixed; display: grid; gap: 4px; width: 172px; padding: 6px; border-radius: 10px; background: var(--mp-panel); box-shadow: var(--mp-shadow-lg); }
.delete-layer { color: var(--mp-danger); }
.instance { font-size: 13px; padding: 12px 0; border-bottom: 1px solid var(--mp-border); overflow-wrap: anywhere; }
.parameter { margin: 10px 0; }
.parameter > input, .parameter > select { width: 100%; height: 34px; margin-top: 4px; }
.parameter button { font-size: 12px; }
.selection.secondary { outline: 2px dashed #3173ef; }
.guide { pointer-events: none; position: absolute; background: var(--mp-accent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--mp-panel) 40%, transparent); }
.guide.vertical { inset-block: 0; width: 1px; }
.guide.horizontal { inset-inline: 0; height: 1px; }
.selection { position: absolute; outline: 2px solid #3173ef; pointer-events: none; }
.canvas-selection { inset: 0; outline-style: dashed; }
.selection i {
  position: absolute; background: white; border: 1.5px solid #3173ef; border-radius: 2px;
  width: 10px; height: 10px; pointer-events: auto; transform: translate(-50%, -50%); left: 50%; top: 50%;
}
/* 小选框的手柄向外让开，中心至少留出 10px 供移动。 */
i[data-handle*=n] { top: min(0px, 50% - 10px); }
i[data-handle*=s] { top: max(100%, 50% + 10px); }
i[data-handle*=e] { left: max(100%, 50% + 10px); }
i[data-handle*=w] { left: min(0px, 50% - 10px); }
.inspect { border-left: 1px solid var(--mp-border); }
.inspect > .group { flex-wrap: wrap; }
.select-parent, .hide, .inspect .delete-layer { height: 26px; padding: 1px 6px; }
.select-parent { margin-left: auto; }
.drag-tip { margin: -6px 0 14px; font-size: 12px; }
code { display: block; margin: 6px 0 16px; overflow-wrap: anywhere; }
.part-colors { display: grid; gap: 10px; margin: 12px 0; }
.part-colors div, .part-colors label { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.inspect .stretch { display: flex; flex-direction: row; gap: 6px; align-items: center; }
.part-colors label { flex: 1; cursor: pointer; }
.part-colors input { width: 32px; height: 32px; padding: 2px; }
.part-colors small { display: block; color: var(--mp-dim); font-size: 11px; }
.part-colors button { font-size: 12px; padding: 2px 6px; }
.fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 8px; }
.text-binding { margin-bottom: 14px; }
.text-binding p { margin: 0; }
.typography { margin-bottom: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--mp-border); }
.fields label, .property { display: grid; gap: 4px; font-size: 12px; }
.fields input, .fields select { width: 100%; }
.fields input[type=color] { padding: 2px; }
:is(.geometry, .typography) :is(label, .property):has(input[type=number]) { cursor: ew-resize; user-select: none; }
:is(.geometry, .typography) :deep(input[type=number]) { appearance: textfield; }
:is(.geometry, .typography) :deep(input[type=number]::-webkit-inner-spin-button),
:is(.geometry, .typography) :deep(input[type=number]::-webkit-outer-spin-button) { appearance: none; margin: 0; }
:is(.geometry, .typography) :deep(input[type=number]:not(:focus, :placeholder-shown, :disabled, [readonly])) {
  cursor: ew-resize;
  padding-right: 26px;
  background: var(--mp-bg) var(--number-arrow) right 6px center / 17px auto no-repeat;
}
.adjusting-number, .adjusting-number :deep(*) { cursor: var(--number-arrow) 14 10, ew-resize !important; }
.number-cursor {
  position: fixed; z-index: 2500; pointer-events: none; transform: translate(-50%, -50%);
  width: 28px; height: 20px; background: var(--number-arrow) center / contain no-repeat;
}
.full { grid-column: 1 / -1; }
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
