<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useFeatures } from '@/features/context'
import { host } from '@/bridge/host'
import { copyText } from '@/lib/clipboard'
import type { SkinAssets } from '@/skins/external'
import type { SkinPart } from '@/skins/layout'
import { partSelector, skinParts } from '@/skins/skinCss'
import { REFERENCE_FORMATS, referenceFile, referenceSections, referenceText, type ReferenceFormat } from '@/skins/reference'

const props = defineProps<{
  css?: boolean
  items?: SkinPart[]
  preview?: HTMLElement
  assets?: SkinAssets
  selected: string
}>()
const emit = defineEmits<{ opening: []; insert: [text: string] }>()
const panel = ref<HTMLDialogElement>()
const results = ref<HTMLElement>()
const query = ref('')
const active = ref(props.css ? 'CSS 变量' : '组件')
const message = ref('')
const format = ref<ReferenceFormat>('md')
const saving = ref(false)
const open = ref(false)
const parts = ref<string[]>([])
const computedVars = ref<Record<string, string>>({})
const { entries } = useFeatures()
const sections = computed(() => referenceSections(props.items ?? [], parts.value, props.assets ?? {}, props.selected,
  computedVars.value, entries()))
const matches = computed(() => {
  const words = query.value.toLowerCase().trim().split(/\s+/)
  if (!words[0]) return sections.value.filter(s => s.title === active.value)
  return sections.value.map(section => ({
    ...section,
    rows: section.rows.filter(row => {
      const text = [section.title, row.code, row.hint].join(' ').toLowerCase()
      return words.every(word => text.includes(word))
    }),
  })).filter(section => section.rows.length)
})
watch([query, active], () => {
  message.value = ''
  results.value?.scrollTo(0, 0)
})

function show() {
  emit('opening')
  const root = props.preview?.querySelector<HTMLElement>('[data-state]')
  parts.value = skinParts(root ?? undefined)
  const selector = partSelector(props.selected)
  const layer = selector && props.selected ? root?.querySelector(selector) : null
  const style = root && getComputedStyle(layer?.querySelector(':scope > .visual') ?? layer ?? root)
  computedVars.value = style ? Object.fromEntries(Array.from(style)
    .filter(key => key.startsWith('--mp-')).map(key => [key, style.getPropertyValue(key).trim()])) : {}
  const dialog = panel.value!
  const editor = dialog.closest<HTMLElement>('[data-desktop-dialog]')!
  // 桌面模式只保留编辑器范围，弹窗需要落在可见区域内。
  dialog.style.maxWidth = editor.clientWidth + 'px'
  dialog.style.maxHeight = editor.clientHeight + 'px'
  query.value = ''
  message.value = ''
  open.value = true
  dialog.showModal()
}
async function saveReference() {
  if (saving.value) return
  saving.value = true
  message.value = ''
  try {
    const result = await host.exportSkinReference(referenceText(sections.value, format.value), format.value)
    if (result.canceled) message.value = '已取消保存'
    else if (!result.ok) message.value = result.error || '速查表保存失败'
    else message.value = result.path ? '已保存到 ' + result.path : '已请求浏览器下载完整速查表'
  } catch {
    message.value = '速查表保存失败，请重试'
  } finally {
    saving.value = false
  }
}
async function copy(code: string) {
  message.value = await copyText(code) ? '已复制 ' + code.split('\n')[0] : '请选中代码后手动复制'
}
function insert(code: string) {
  panel.value?.close()
  emit('insert', code)
}
</script>

<template>
  <button type="button" class="open-reference" aria-haspopup="dialog" @click="show">速查表</button>
  <dialog ref="panel" class="skin-reference" aria-label="皮肤速查表" @close="open = false"
    @keydown.stop @keydown.esc.prevent="panel?.close()" @keydown.ctrl.s.prevent @click.self="panel?.close()">
    <div class="sheet">
      <div class="top">
        <strong>皮肤速查表</strong>
        <input v-model="query" type="search" autofocus aria-label="搜索全部分类" placeholder="搜索进度、--mp-progress、OnClick…" />
        <button type="button" aria-label="关闭速查表" @click="panel?.close()">关闭</button>
      </div>
      <div v-if="open" class="content">
        <nav aria-label="速查分类">
          <button v-for="section in sections" :key="section.title" type="button"
            :aria-pressed="!query.trim() && active === section.title"
            @click="query = ''; active = section.title">{{ section.title }}</button>
        </nav>
        <div ref="results" class="results">
          <p v-if="!matches.length">没找到匹配项。试试「封面」「静音」或「beat」。</p>
          <section v-for="section in matches" :key="section.title">
            <h3>{{ section.title }} <small>{{ referenceFile(section.css) }}</small></h3>
            <p>{{ section.note }}</p>
            <div v-for="row in section.rows" :key="row.code" class="entry">
              <div><code>{{ row.code }}</code><span v-if="row.hint">{{ row.hint }}</span></div>
              <button type="button" @click="copy(row.code)">复制</button>
              <button v-if="css && section.css" type="button" class="insert" @click="insert(row.code)">插入</button>
            </div>
          </section>
        </div>
      </div>
      <div class="bottom">
        <div class="status" role="status" :title="message">
          {{ message || (query.trim() ? '另存为包含全部分类，不受搜索影响。' : css ? '插入会替换选中的文字，可用 Ctrl + Z 撤销。' : '复制后可粘贴到对应的皮肤文件。') }}
        </div>
        <select v-model="format" aria-label="速查表文件格式" :disabled="saving">
          <option v-for="(label, key) in REFERENCE_FORMATS" :key="key" :value="key">{{ label }}</option>
        </select>
        <button type="button" class="save-reference" :disabled="saving" title="另存全部分类、代码和说明" @click="saveReference">
          {{ saving ? '保存中…' : '另存为…' }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.skin-reference {
  margin: auto; padding: 0; border: 1px solid var(--mp-border); border-radius: 16px;
  width: min(760px, 96vw); height: min(590px, 94dvh); background: var(--mp-panel);
  color: var(--mp-text); box-shadow: var(--mp-shadow-lg); font: inherit; overflow: hidden;
}
.skin-reference::backdrop { background: rgb(10 18 30 / 34%); }
.sheet { display: grid; height: 100%; grid-template-rows: auto minmax(0, 1fr) auto; }
.top, .entry, .bottom { display: flex; align-items: center; gap: 8px; }
.top { padding: 14px 16px; border-bottom: 1px solid var(--mp-border); }
.top strong { font-size: 16px; margin-right: 6px; }
.top input { min-width: 0; flex: 1; padding: 8px 12px; border-radius: 9px; }
.content { display: grid; grid-template-columns: 132px minmax(0, 1fr); min-width: 0; }
nav, .results { overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
nav { padding: 10px 8px; border-right: 1px solid var(--mp-border); }
.sheet button { font: inherit; padding: 6px 10px; border-radius: 7px; flex: none; }
nav button { display: block; margin-bottom: 2px; text-align: left; width: 100%; background: transparent; border-color: transparent; }
.sheet button:hover, nav button[aria-pressed=true], .insert { color: var(--mp-accent); background: var(--mp-accent-soft); }
.results { padding: 4px 18px 16px; }
h3 { margin: 14px 0 6px; font-size: 15px; }
small { font: 12px monospace; color: var(--mp-dim); margin-left: 6px; }
p, .entry span, .status { color: var(--mp-dim); font-size: 12px; line-height: 1.6; }
p { margin: 0 0 10px; }
.entry { padding: 10px 0; border-top: 1px solid var(--mp-border); }
.entry > div { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.entry span { display: block; margin-top: 3px; }
code { white-space: pre-wrap; user-select: text; font: 13px/1.5 Consolas, monospace; }
.bottom { padding: 8px 16px; border-top: 1px solid var(--mp-border); min-width: 0; }
.bottom select { font: inherit; padding: 6px 8px; border: 1px solid var(--mp-border); border-radius: 7px; background: var(--mp-bg); color: inherit; }
.save-reference { background: var(--mp-accent-soft); color: var(--mp-accent); }
.status { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 600px) {
  .content { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  nav { display: flex; border: none; padding: 5px; }
  nav button { width: auto; }
  .top, .bottom { flex-wrap: wrap; padding: 10px; }
  .bottom { justify-content: flex-end; }
  .status { flex-basis: 100%; }
  .top input { flex-basis: 100%; order: 1; }
  .top strong { flex: 1; }
  .entry { flex-wrap: wrap; }
  .entry > div { flex-basis: 100%; }
}
</style>
