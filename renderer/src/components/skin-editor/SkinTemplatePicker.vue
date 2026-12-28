<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useFeatures } from '@/features/context'
import type { SkinAssets } from '@/skins/external'
import { PART_NAMES, repeatablePart, type SkinPart } from '@/skins/layout'
import { groupSelection, properties, defineComponent, capabilities, type Property } from '@/skins/editor/componentParts'
import type { LayoutDocument } from '@/skins/layoutEdit'
import {
  COMPONENT_TEMPLATES, captureTemplate, insertTemplate, parseTemplate,
  packageImages, type SavedTemplate,
} from '@/skins/editor/componentTemplates'

import { useComponentLibrary } from '@/skins/editor/useComponentLibrary'
import SkinComponentLibrary from './SkinComponentLibrary.vue'

const { doc, item, assets, css } = defineProps<{ doc: LayoutDocument; item?: SkinPart; assets: SkinAssets; css?: string }>()
const emit = defineEmits<{ insert: [text: string, key: string, additions?: SkinAssets]; library: [saved: SavedTemplate[]] }>()
const { entries } = useFeatures()
const library = useComponentLibrary(entries)
const { saved, unavailable, loading, notice, native } = library
const browsing = ref(false)
watch(saved, value => emit('library', value), { immediate: true })
const choice = ref(COMPONENT_TEMPLATES[0].name)
const name = ref('')
const message = ref('')
const removing = ref(false)
const builtin = computed(() => COMPONENT_TEMPLATES.find(t => t.name === choice.value))
const current = computed(() => builtin.value ?? saved.value.find(t => t.name === choice.value))
const template = computed(() => {
  try { return parseTemplate(current.value!.ini) }
  catch { return undefined }
})
watch([choice, () => item?.key], () => {
  removing.value = false
  message.value = ''
}, { flush: 'sync' })

async function insert() {
  const t = current.value
  const parsed = template.value
  if (!t || !parsed || busy.value) return false
  message.value = ''
  busy.value = true
  const start = doc
  const parent = item?.component ? undefined : item
  try {
    const record = saved.value.find(s => s.name === t.name)
    const pictures = record?.pack ? (await library.load(record, assets)).pictures as SkinAssets : record?.pictures
    if (doc !== start) throw Error('布局已改变，请重新插入。')
    const { text, key, additions } = insertTemplate(start, parent, assets, parsed, pictures, css)
    emit('insert', text, key, additions)
    return true
  } catch (error) {
    message.value = error instanceof Error ? error.message : '无法添加组件'
    return false
  } finally { busy.value = false }
}

async function save() {
  const label = name.value.trim()
  if (!item || !label || busy.value || loading.value) return
  if ([...COMPONENT_TEMPLATES, ...saved.value].some(t => t.name === label)) {
    message.value = '已有同名模板，请换个名字。'
    return
  }
  try {
    const ini = captureTemplate(doc, item)
    busy.value = true
    await library.saveTemplate({ name: label, ini }, assets)
    name.value = ''
    choice.value = label
    message.value = '已存入本机模板。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '无法保存组件'
  } finally { busy.value = false }
}
const panel = ref<HTMLDetailsElement>()
const dialog = ref<HTMLDialogElement>()
const group = shallowRef<ReturnType<typeof groupSelection>>()
const fields = ref<Property[]>([])
const provides = ref<string[]>([])
const category = ref('控制器')
const title = ref('')
const busy = ref(false)
const problem = ref('')
const info = computed(() => capabilities(group.value?.members ?? [], entries()))
function open(keys: string[]) {
  group.value = undefined
  problem.value = ''
  provides.value = []
  title.value = ''
  category.value = '控制器'
  try {
    const g = groupSelection(doc, keys)
    group.value = g
    fields.value = g.members.flatMap(p => properties(g.doc, p))
  } catch (error) { problem.value = String(error) }
  dialog.value?.showModal()
}
async function pack() {
  const label = title.value.trim()
  if (!group.value || busy.value || loading.value || unavailable.value || !label) return
  if ([...COMPONENT_TEMPLATES, ...saved.value].some(t => t.name === label)) {
    problem.value = '已有同名组件，请换个名字。'
    return
  }
  busy.value = true
  try {
    const next = defineComponent(group.value, label, category.value, provides.value, fields.value)
    const root = next.layout.items.find(p => p.key === group.value!.key)!
    const ini = captureTemplate(next, root)
    const pictures = native ? undefined : await packageImages(parseTemplate(ini), assets)
    await library.saveTemplate({ name: label, category: root.component!.category, ini, pictures }, assets)
    choice.value = label
    emit('insert', next.text, root.key)
    dialog.value?.close()
  } catch (error) {
    problem.value = error instanceof Error ? error.message : '无法封装组件'
  } finally { busy.value = false }
}
async function insertSaved(label: string) {
  choice.value = label
  if (!template.value) {
    message.value = '组件内容无效，请检查本机模板。'
    if (panel.value) panel.value.open = true
    return
  }
  await insert()
  if (message.value && panel.value) panel.value.open = true
}
defineExpose({ open, insertSaved })

async function remove() {
  if (builtin.value || busy.value || !current.value) return
  busy.value = true
  try {
    await library.remove(current.value)
    choice.value = COMPONENT_TEMPLATES[0].name
  } catch (e) { message.value = String(e) }
  finally { busy.value = false }
}
async function insertFromLibrary(label: string) {
  choice.value = label
  if (!await insert()) throw Error(message.value || '组件无法插入')
  browsing.value = false
}
</script>

<template>
  <dialog ref="dialog" class="package" aria-label="组合为组件" @keydown.stop @cancel="busy && $event.preventDefault()">
    <header><strong>组合为组件</strong><span>{{ group?.members.length }} 个内部图层</span></header>
    <main v-if="group">
      <div class="pair">
        <label>组件名称<input v-model="title" name="componentName" autofocus placeholder="机械音量旋钮" maxlength="40" /></label>
        <label>组件分类<input v-model="category" name="category" maxlength="24" placeholder="未分类" /></label>
      </div>
      <p v-if="info.dependencies.length">依赖 · {{ info.dependencies.join('、') }}</p>
      <p v-if="group.members.some(p => !repeatablePart(p.kind))">含单例控件，目标皮肤已有同类控件时无法重复插入。</p>
      <fieldset v-if="info.provides.size">
        <legend>提供功能</legend>
        <label v-for="[id, label] in info.provides" :key="id"><input v-model="provides" type="checkbox" :value="id" />{{ label }} · 可见且可用时从更多收起</label>
      </fieldset>
      <h4>对外暴露属性</h4>
      <p>勾选并修改对外名称。当前值作为默认值，装饰图随组件保存在本机。</p>
      <details v-for="part in group.members" :key="part.key" class="member" :open="group.members.length < 4">
        <summary>{{ PART_NAMES[part.kind] }} · {{ part.key }}</summary>
        <div class="pair" v-for="prop in fields.filter(f => f.item.key === part.key)" :key="prop.field">
          <label><input v-model="prop.checked" type="checkbox" :data-expose="part.key + ':' + prop.field" />{{ prop.field }}</label>
          <input v-model="prop.label" :aria-label="prop.field + ' 对外名称'" :disabled="!prop.checked" maxlength="32" />
        </div>
      </details>
    </main>
    <p v-if="problem || unavailable" role="alert">{{ problem || '本机模板存储不可用' }}</p>
    <div class="actions"><button :disabled="busy" @click="dialog?.close()">取消</button>
      <button class="pack" :disabled="busy || unavailable || !group || !title.trim()" @click="pack">{{ busy ? '保存中…' : '保存并组合' }}</button>
    </div>
  </dialog>
  <button v-if="native" class="library-open" :disabled="loading || busy" @click="browsing = true">
    {{ loading ? '读取组件库…' : '组件资源库' }}
  </button>
  <SkinComponentLibrary v-if="browsing" :library="library" :assets="assets" :css="css" :initial="choice"
    :insert="insertFromLibrary" @close="browsing = false" @choose="choice = $event" />
  <p v-if="notice" class="notice">{{ notice }}</p>
  <details ref="panel" class="templates">
    <summary>组件模板</summary>
    <select v-model="choice" aria-label="选择组件模板">
      <optgroup label="内置">
        <option v-for="t in COMPONENT_TEMPLATES" :key="t.name" :value="t.name">{{ t.name }}</option>
      </optgroup>
      <optgroup v-if="saved.length" label="本机">
        <option v-for="t in saved" :key="t.name" :value="t.name">{{ t.name }}</option>
      </optgroup>
    </select>
    <template v-if="template">
      <p>{{ template.root.width }} × {{ template.root.height }} · {{ template.items.length }} 层</p>
      <p v-if="builtin">{{ builtin.tip }}</p>
      <p v-if="template.images.size && !template.root.component">用当前皮肤的 {{ [...template.images].join('、') }} 图片。</p>
      <button class="insert" :disabled="busy" @click="insert">{{ item?.kind === 'container' && !item.component ? '插入所选容器' : '插入组件' }}</button>
    </template>
    <p v-else>模板内容无效。</p>
    <template v-if="!builtin">
      <div v-if="removing" class="confirm">
        <button @click="removing = false">取消</button>
        <button class="remove" @click="remove">确认删除</button>
      </div>
      <button v-else class="forget" @click="removing = true">删除本机模板</button>
    </template>
    <p v-if="unavailable">无法读取本机模板，已保留原存档。</p>
    <div v-else-if="item && !item.component && item.kind !== 'play' && item.kind !== 'surface' && !item.target" class="capture">
      <label>保存所选{{ PART_NAMES[item.kind] }}
        <input v-model="name" placeholder="模板名称" maxlength="40" @keydown.enter.prevent.stop="save" />
      </label>
      <button class="save-template" :disabled="busy || loading || !name.trim()" @click="save">存为本机模板</button>
      <p>{{ native ? '含可见子层和引用的装饰图，不含皮肤 CSS。' : '含可见子层，不含图片文件和 CSS。' }}</p>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.package { width: min(520px, 92vw); padding: 0; color: var(--mp-text); background: var(--mp-panel); border: 1px solid var(--mp-border); border-radius: 16px; }
.package[open] { display: flex; flex-direction: column; max-height: 85dvh; }
.package::backdrop { background: #10192666; }
.package header, .package .actions { display: flex; align-items: center; justify-content: space-between; padding: 14px 20px; gap: 10px; }
.package header { border-bottom: 1px solid var(--mp-border); }
.package header strong { font-size: 18px; }
.package main { padding: 14px 20px; overflow: auto; min-height: 0; }
.package .pair { display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 12px; }
.package label { overflow-wrap: anywhere; font-size: 13px; }
.package input[type=checkbox] { display: inline; width: 15px; height: 15px; vertical-align: middle; margin: 0 8px 0 0; }
.package .member, .package fieldset { padding: 10px 12px; margin: 8px 0; border: 1px solid var(--mp-border); border-radius: 8px; }
.package h4 { margin: 16px 0 4px; }
.package p { color: var(--mp-dim); font-size: 12px; }
.package [role=alert] { color: var(--mp-danger); margin: 8px 20px; }
.package .actions { border-top: 1px solid var(--mp-border); justify-content: flex-end; }
.package .actions button { width: auto; margin: 0; padding: 0 16px; }
.package .pack { color: white; background: var(--mp-accent); }

.library-open { border-color: var(--mp-border); font-size: 13px; }
.notice { font-size: 12px; max-height: 72px; overflow: auto; }
.templates { padding: 6px 0 10px; margin-bottom: 6px; border-bottom: 1px solid var(--mp-border); font-size: 12px; }
summary { font-weight: 600; font-size: 13px; cursor: pointer; }
select, input, button { display: block; width: 100%; height: 30px; margin-top: 6px; padding: 3px 5px; text-overflow: ellipsis; }
select { margin-top: 10px; }
p { margin: 4px 0; overflow-wrap: anywhere; line-height: 1.5; }
.insert { color: var(--mp-accent); background: var(--mp-accent-soft); border-color: transparent; font-weight: 600; }
.capture { border-top: 1px solid var(--mp-border); padding-top: 8px; margin-top: 10px; }
.confirm { display: flex; gap: 4px; }
.forget { border: none; color: var(--mp-dim); background: transparent; }
.remove, [role=status] { color: var(--mp-text); font-weight: 600; }
</style>
