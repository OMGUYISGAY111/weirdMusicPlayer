<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { host, type ComponentPackage } from '@/bridge/host'
import type { FeatureId } from '@/features/registry'
import { readArtwork } from '@/skins/artwork'
import { externalSkinId, type SkinAssets } from '@/skins/external'
import { useSkinPreview } from '@/skins/useSkinPreview'
import SkinView from '@/skins/SkinView.vue'
import type { ExternalSkin } from '@/skins/types'
import type { LayoutDocument } from '@/skins/layoutEdit'
import type { SkinPart } from '@/skins/layout'
import { COMPONENT_TEMPLATES, TEMPLATE_STORAGE, captureTemplate, parseTemplate, type SavedTemplate } from '@/skins/editor/componentTemplates'
import { componentId, compareVersions, inspectPackage, makePackage } from '@/skins/editor/componentPackage'
import type { ComponentLibrary } from '@/skins/editor/useComponentLibrary'

const { library, initial, assets, skin, doc, item, insert } = defineProps<{
  library: ComponentLibrary
  initial: string
  assets: SkinAssets
  skin: ExternalSkin
  doc: LayoutDocument
  item?: SkinPart
  insert: (name: string) => Promise<void>
}>()
const emit = defineEmits<{ close: []; choose: [name: string] }>()
const dialog = ref<HTMLDialogElement>()
const { entries, player, state } = useSkinPreview()
state.playing = false
const selected = shallowRef<SavedTemplate>()
const pack = shallowRef<ComponentPackage>()
const details = shallowRef<ReturnType<typeof inspectPackage>>()
const previewSkin = computed<ExternalSkin | undefined>(() => {
  const current = pack.value
  if (!current || !details.value) return
  return {
    kind: 'external', base: skin.base, id: externalSkinId(current.manifest.id), label: current.manifest.name,
    layout: details.value.template.layout, desktopWidth: details.value.template.root.width, assets: current.pictures as SkinAssets,
  }
})
const fromCanvas = ref(false)
const importing = ref(false)
const exporting = ref(false)
const removing = ref(false)
const busy = ref(false)
const message = ref('')
const problem = ref('')
const query = ref('')
const category = ref('')
const source = ref('')
const favoritesKey = TEMPLATE_STORAGE + '.favorites'
const favorites = ref(new Set<string>())
try {
  const ids = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
  if (Array.isArray(ids)) favorites.value = new Set(ids.filter(x => typeof x === 'string'))
} catch { problem.value = '无法读取收藏。' }
const builtin: SavedTemplate[] = COMPONENT_TEMPLATES.map(t => ({ ...t, category: '内置' }))
const all = computed(() => [...library.saved.value, ...builtin])
const categories = computed(() => [...new Set(all.value.map(t => t.category || '未分类'))])
const idOf = (t: SavedTemplate) => t.pack?.manifest.id ?? (builtin.includes(t) ? 'builtin:' : 'legacy:') + t.name
const options = computed(() => all.value.filter(t => {
  if (source.value === 'builtin' && !builtin.includes(t)) return false
  if (source.value === 'mine' && builtin.includes(t)) return false
  if (source.value === 'star' && !favorites.value.has(idOf(t))) return false
  if (category.value && category.value !== (t.category || '未分类')) return false
  const m = t.pack?.manifest
  return [t.name, t.category, m?.author, m?.description].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())
}))
const conflict = computed(() => importing.value && pack.value
  ? library.saved.value.find(t => t.pack?.manifest.id === pack.value!.manifest.id)?.pack : undefined)
const direction = computed(() => !conflict.value || !pack.value ? 0 :
  compareVersions(pack.value.manifest.version, conflict.value.manifest.version))
const draft = ref({ version: '', author: '', license: '', description: '', id: '', preview: '' })

function star(t: SavedTemplate) {
  const next = new Set(favorites.value)
  if (!next.delete(idOf(t))) next.add(idOf(t))
  try {
    localStorage.setItem(favoritesKey, JSON.stringify([...next]))
    favorites.value = next
  } catch { problem.value = '无法保存收藏。' }
}
async function run(work: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  message.value = problem.value = ''
  try { await work() }
  catch (e) { problem.value = e instanceof Error ? e.message : String(e) }
  finally { busy.value = false }
}
function display(next: ComponentPackage, t?: SavedTemplate) {
  const check = inspectPackage(next, entries)
  details.value = check
  selected.value = t
  importing.value = !t
  pack.value = next
  removing.value = exporting.value = false
}
async function select(t?: SavedTemplate) {
  selected.value = t
  pack.value = details.value = undefined
  importing.value = exporting.value = removing.value = false
  if (!t) return
  const next = await library.load(t, assets)
  if (builtin.includes(t)) {
    next.manifest.description = COMPONENT_TEMPLATES.find(b => b.name === t.name)!.tip
    next.manifest.id = 'builtin.' + parseTemplate(t.ini).root.key.replace(/[^a-z0-9_-]/g, '-')
  }
  display(next, t)
}
onMounted(() => {
  dialog.value?.showModal()
  void run(() => select(all.value.find(t => t.name === initial) ?? all.value[0]))
})
function pickFile() {
  void run(async () => {
    const next = await host.importComponent()
    if (!next) return
    display(next)
  })
}
function install(copy = false) {
  void run(async () => {
    const current = pack.value!
    let next = current
    if (copy) {
      const base = current.manifest.name.slice(0, 54)
      let i = 2
      while (all.value.some(t => t.name === base + ' (' + i + ')')) i++
      next = { ...current, manifest: { ...current.manifest, id: componentId(), name: base + ' (' + i + ')' } }
    }
    const t = await library.install(next, copy ? undefined : conflict.value)
    query.value = category.value = source.value = ''
    emit('choose', t.name)
    display({ ...next, revision: t.pack!.revision }, t)
    message.value = '已存入资源库，现有皮肤保持不变。'
  })
}
function forget() {
  void run(async () => {
    await library.remove(selected.value!)
    emit('choose', builtin[0].name)
    await select(options.value[0])
    message.value = '已从资源库删除，不影响已插入的实例。'
  })
}
function editExport() {
  fromCanvas.value = false
  const { author, description, version, license, id } = pack.value!.manifest
  draft.value = { author, description, version, license, id, preview: pack.value!.preview ?? '' }
  removing.value = false
  exporting.value = true
  problem.value = message.value = ''
}
function cover(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  el.value = ''
  if (file) void run(async () => {
    if (file.size > 512 * 1024) throw Error('缩略图不能超过 512 KiB。')
    draft.value.preview = await readArtwork(file, true)
  })
}
function saveFile() {
  void run(async () => {
    const { preview, ...meta } = draft.value
    const saved = pack.value!
    const current = fromCanvas.value && item?.component?.name === saved.manifest.name
      ? await makePackage({ name: saved.manifest.name, ini: captureTemplate(doc, item, skin.source?.css) },
        assets, entries, saved.manifest.id)
      : saved
    const check = inspectPackage(current, entries)
    const data = { ...current, preview: preview || null, manifest: { ...saved.manifest, ...meta,
      requires: check.requires, provides: check.provides } }
    inspectPackage(data, entries)
    const path = await host.exportComponent(data)
    if (path) {
      exporting.value = false
      message.value = '已导出到 ' + path
    }
  })
}
</script>

<template>
  <dialog ref="dialog" class="component-library" aria-label="组件资源库" @keydown.stop
    @cancel.prevent="!busy && emit('close')" @click.self="!busy && emit('close')">
    <section>
      <header>
        <strong>组件资源库</strong>
        <button v-if="!importing && !exporting" class="import-pack" :disabled="busy" @click="pickFile">导入组件包</button>
        <button :disabled="busy" aria-label="关闭资源库" @click="emit('close')">关闭</button>
      </header>
      <div class="columns" :aria-busy="busy">
        <nav :inert="busy || importing || exporting">
          <input v-model="query" type="search" aria-label="搜索组件" placeholder="搜索名称、作者或描述" />
          <div class="filters">
            <select v-model="source" aria-label="组件来源">
              <option value="">全部组件</option><option value="builtin">内置</option>
              <option value="mine">我的组件</option><option value="star">已收藏</option>
            </select>
            <select v-model="category" aria-label="组件分类">
              <option value="">全部分类</option><option v-for="c in categories" :key="c">{{ c }}</option>
            </select>
          </div>
          <p v-if="!options.length">没有匹配的组件</p>
          <button v-for="t in options" :key="idOf(t)" class="record" :aria-pressed="selected === t"
            @click="run(() => select(t))">
            <img v-if="t.pack?.preview" :src="t.pack.preview" alt="" loading="lazy" />
            <span class="initial" v-else>{{ t.name[0] }}</span>
            <span>{{ t.name }}<small>{{ t.category ?? '本机' }} {{ t.pack?.manifest.version }}</small></span>
            <span v-if="favorites.has(idOf(t))">★</span>
          </button>
        </nav>
        <main :key="pack?.manifest.id + String(importing) + String(exporting)" :inert="busy">
          <strong v-if="importing">导入预览 · 尚未写入</strong>
          <div class="title">
            <h3>{{ selected?.name ?? pack?.manifest.name }}</h3>
            <button v-if="selected" :aria-pressed="favorites.has(idOf(selected))" @click="star(selected)">
              {{ favorites.has(idOf(selected)) ? '★ 已收藏' : '☆ 收藏' }}
            </button>
          </div>
          <template v-if="pack && details">
            <form v-if="exporting" id="export-component" @submit.prevent="saveFile">
              <label v-if="item?.component?.name === pack.manifest.name" class="from-canvas">
                <input v-model="fromCanvas" type="checkbox" />使用画布中的当前版本（含 CSS），不修改组件库
              </label>
              <label>组件 ID<input v-model.trim="draft.id" required maxlength="80" /></label>
              <div class="filters">
                <label>版本<input v-model.trim="draft.version" required placeholder="1.0.0" /></label>
                <label>作者<input v-model.trim="draft.author" maxlength="80" /></label>
              </div>
              <label>授权说明<input v-model.trim="draft.license" maxlength="100" /></label>
              <label>描述<input v-model.trim="draft.description" maxlength="500" /></label>
              <label>分享缩略图（PNG，最多 512 KiB）<input type="file" accept="image/png" @change="cover" /></label>
              <img v-if="draft.preview" :src="draft.preview" alt="缩略图" />
              <p>导出布局、图层 CSS 和引用的装饰图。整款皮肤的样式、字体文件和本机数据不会打包。请确认有权分享这些内容。</p>
            </form>
            <template v-else>
              <p v-if="importing" class="ok">格式、布局、素材和能力检查通过</p>
              <p v-if="conflict" class="warning">已安装「{{ conflict.manifest.name }}」v{{ conflict.manifest.version }}。
                {{ direction > 0 ? '更新会替换库中原件。' : direction < 0 ? '正在导入较早版本，降级会替换库中原件。' : '相同版本已安装，可另存副本。' }}
              </p>
              <small>{{ pack.manifest.category }} · v{{ pack.manifest.version }} · {{ pack.manifest.author || '未署名' }}</small>
              <p v-if="pack.manifest.description">{{ pack.manifest.description }}</p>
              <div class="preview" inert>
                <SkinView v-if="previewSkin" :key="pack.manifest.id" :skin="previewSkin" :player="player" css-enabled draft-css="" />
              </div>
              <small>模拟预览 · {{ details.template.root.width }} × {{ details.template.root.height }} ·
                {{ details.template.items.length }} 层 · {{ details.template.images.size }} 张图</small>
              <p>组件 ID　{{ pack.manifest.id }}</p>
              <p v-if="pack.manifest.license">授权　{{ pack.manifest.license }}</p>
              <p v-if="details.requires.length">所需能力　{{ details.requires.map(k => entries[k as FeatureId]?.label ?? k).join('、') }}</p>
              <p v-if="details.provides.length">提供功能　{{ details.provides.map(k => details!.info.provides.get(k)).join('、') }}</p>
              <p v-if="details.fields.length">可调属性　{{ details.fields.map(f => f.label).join('、') }}</p>
              <details v-if="details.info.dependencies.length"><summary>绑定与操作</summary>
                <p v-for="dep in details.info.dependencies" :key="dep">{{ dep }}</p>
              </details>
            </template>
            <p v-for="tip in details.warnings" :key="tip" class="warning">{{ tip }}</p>
            <p v-if="details.template.layout.componentCss">包含图层 CSS。预览仅使用组件自带的样式。</p>
          </template>
        </main>
      </div>
      <div v-if="problem || message || busy" class="feedback" :role="problem ? 'alert' : 'status'">{{ busy ? '正在处理…' : problem || message }}</div>
      <footer :inert="busy">
        <template v-if="importing">
          <button @click="run(() => select(library.saved.value[0] ?? builtin[0]))">取消导入</button>
          <button v-if="conflict" class="copy" @click="install(true)">另存副本</button>
          <button v-if="!conflict || direction" class="primary install" @click="install()">
            {{ !conflict ? '导入资源库' : direction > 0 ? '确认更新' : '确认降级' }}
          </button>
        </template>
        <template v-else-if="exporting">
          <button @click="exporting = false">取消</button><button class="primary save-file" form="export-component" type="submit">另存为组件包</button>
        </template>
        <template v-else-if="removing">
          <span>已插入的实例会保留</span>
          <button @click="removing = false">取消</button><button class="danger" @click="forget">确认删除</button>
        </template>
        <template v-else-if="selected">
          <button v-if="!builtin.includes(selected)" class="danger" @click="removing = true">删除</button>
          <button class="export-pack" :disabled="!pack" @click="editExport">导出组件包</button>
          <button class="primary add-pack" :disabled="!pack" @click="run(() => insert(selected!.name))">插入组件</button>
        </template>
      </footer>
    </section>
  </dialog>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.component-library { width: min(800px, 94vw); padding: 0; border: 1px solid var(--mp-border); color: var(--mp-text); background: var(--mp-panel); border-radius: 18px; font-size: 14px; }
.component-library::backdrop { background: color-mix(in srgb, var(--mp-text) 40%, transparent); }
section { display: flex; flex-direction: column; height: min(620px, 88dvh); }
header, footer, .title, .filters { display: flex; align-items: center; gap: 8px; }
header, footer { padding: 12px 18px; flex-wrap: wrap; }
header { border-bottom: 1px solid var(--mp-border); }
header strong { font-size: 18px; margin-right: auto; }
footer { justify-content: flex-end; border-top: 1px solid var(--mp-border); }
.columns { min-height: 0; flex: 1; display: grid; grid-template-columns: minmax(172px, 34%) 1fr; }
nav, main { padding: 14px; overflow: auto; overflow-wrap: anywhere; }
nav { background: var(--mp-page); border-right: 1px solid var(--mp-border); }
main { padding: 16px 22px; }
.filters { margin: 8px 0; }
.filters > * { flex: 1; min-width: 0; }
input, label { display: block; width: 100%; }
label { margin: 10px 0; font-size: 13px; }
label input { margin-top: 5px; }
.from-canvas { display: flex; align-items: center; gap: 6px; }
.from-canvas input { width: auto; margin: 0; }
.record { width: 100%; height: auto; display: flex; align-items: center; gap: 10px; text-align: left; margin: 4px 0; border-color: transparent; }
.record span { color: inherit; font-size: 13px; }
.record small { display: block; margin-top: 3px; }
.initial, .record img { flex: none; width: 48px; height: 36px; object-fit: contain; border-radius: 6px; background: var(--mp-track); display: grid; place-items: center; }
form img { max-width: 160px; max-height: 96px; }
small { color: var(--mp-dim); font-size: 12px; }
.title { justify-content: space-between; margin-bottom: 6px; }
h3 { margin: 0; }
.preview { display: grid; place-items: center; height: 170px; overflow: hidden; margin: 12px 0; background: var(--mp-page); border: 1px solid var(--mp-border); border-radius: 12px; --mp-layout-limit: 152px; }
.preview > :deep(.layout-player) { grid-area: 1 / 1; --mp-skin-factor: 1; }
p { line-height: 1.6; margin: 9px 0; color: var(--mp-text); font-size: 13px; }
summary { cursor: pointer; }
button.primary { background: var(--mp-accent); color: var(--mp-on-accent); border-color: transparent; }
.feedback { padding: 8px 18px; border-top: 1px solid var(--mp-border); max-height: 70px; overflow: auto; overflow-wrap: anywhere; font-size: 13px; }
.danger, [role=alert] { color: var(--mp-danger); }
.warning { color: var(--mp-warn); }
.ok, [role=status] { color: var(--mp-ok); }
</style>
