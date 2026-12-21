<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { SkinAssets } from '@/skins/external'
import { PART_NAMES, type SkinPart } from '@/skins/layout'
import type { LayoutDocument } from '@/skins/layoutEdit'
import {
  COMPONENT_TEMPLATES, TEMPLATE_STORAGE, captureTemplate, insertTemplate, parseTemplate,
  readTemplates, type SavedTemplate,
} from '@/skins/editor/componentTemplates'

const { doc, item, assets } = defineProps<{ doc: LayoutDocument; item?: SkinPart; assets: SkinAssets }>()
const emit = defineEmits<{ insert: [text: string, key: string] }>()
const saved = shallowRef<SavedTemplate[]>([])
const unavailable = ref(false)
try {
  saved.value = readTemplates(localStorage.getItem(TEMPLATE_STORAGE))
} catch {
  unavailable.value = true
}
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

function insert() {
  if (!template.value) return
  message.value = ''
  try {
    const { text, key } = insertTemplate(doc, item, assets, template.value)
    emit('insert', text, key)
  } catch (error) {
    message.value = error instanceof Error ? error.message : '无法添加组件'
  }
}

function store(next: SavedTemplate[]) {
  try {
    localStorage.setItem(TEMPLATE_STORAGE, JSON.stringify(next))
    saved.value = next
    return true
  } catch {
    message.value = '未写入，请检查本机存储空间和权限。'
    return false
  }
}
function save() {
  const label = name.value.trim()
  if (!item || !label) return
  if ([...COMPONENT_TEMPLATES, ...saved.value].some(t => t.name === label)) {
    message.value = '已有同名模板，请换个名字。'
    return
  }
  try {
    const ini = captureTemplate(doc, item)
    if (!store([...saved.value, { name: label, ini }])) return
    name.value = ''
    choice.value = label
    message.value = '已存入本机模板。'
  } catch (error) {
    message.value = error instanceof Error ? error.message : '无法保存组件'
  }
}
function remove() {
  if (builtin.value || !store(saved.value.filter(t => t !== current.value))) return
  choice.value = COMPONENT_TEMPLATES[0].name
}
</script>

<template>
  <details class="templates">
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
      <p v-if="template.images.size">用当前皮肤的 {{ [...template.images].join('、') }} 图片。</p>
      <button class="insert" @click="insert">{{ item?.kind === 'container' ? '插入所选容器' : '插入组件' }}</button>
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
    <div v-else-if="item && item.kind !== 'play' && item.kind !== 'surface' && !item.target" class="capture">
      <label>保存所选{{ PART_NAMES[item.kind] }}
        <input v-model="name" placeholder="模板名称" maxlength="40" @keydown.enter.prevent.stop="save" />
      </label>
      <button class="save-template" :disabled="!name.trim()" @click="save">存为本机模板</button>
      <p>含可见子层，不含图片文件和 CSS。</p>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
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
