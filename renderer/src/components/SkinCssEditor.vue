<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { host } from '@/bridge/host'
import { copyText } from '@/lib/clipboard'
import { useSettingsStore } from '@/stores/settings'
import { useSkinCatalog } from '@/skins/catalog'
import { CSS_STATES as states, compileSkinCss, musicChannels, partSelector, skinParts } from '@/skins/skinCss'
import SkinCheatSheet from './SkinCheatSheet.vue'
import SkinView from '@/skins/SkinView.vue'
import type { Skin } from '@/skins/types'
import { useSkinPreview } from '@/skins/useSkinPreview'
import { useProgress } from '@/skins/useProgress'

const { skin } = defineProps<{ skin: Skin }>()
const emit = defineEmits<{ close: [] }>()
const catalog = useSkinCatalog()
const settings = useSettingsStore()
const { player, state } = useSkinPreview()
const { ratio, time } = useProgress(player)
const stage = ref<HTMLElement>()
const code = ref<HTMLTextAreaElement>()
const parts = ref<string[]>([])
const part = ref('')
const selector = computed(() => partSelector(part.value))
const desktop = ref(settings.desktop)
const enabled = ref(true)
const original = skin.kind === 'external' ? skin.source?.css ?? '' : ''
const folder = ref(skin.kind === 'external' ? skin.source?.folder ?? '' : skin.label + ' · 自定义')
const draft = ref(original)
const dirty = computed(() => draft.value !== original)
const message = ref('')
const saving = ref(false)
const discard = ref(false)
const compiled = computed(() => {
  const issues: string[] = []
  try {
    const css = compileSkinCss(draft.value, text => issues.push(text))
    return { css, issues }
  } catch {
    return { css: '', issues: ['无法解析样式，请检查 CSS。'] }
  }
})
const hasMusic = computed(() => musicChannels(compiled.value.css).length > 0)
const canSave = computed(() => dirty.value && !!folder.value.trim() && !!compiled.value.css
  && !saving.value && !catalog.scanning && host.canSaveSkinCss)
watch(draft, () => { message.value = ''; discard.value = false })

function requestClose() {
  if (saving.value) return
  if (dirty.value) discard.value = true
  else emit('close')
}
defineExpose({ requestClose })

// 从实际渲染结果收集公开图层。装饰层和被遮挡的图层也可从下拉框选择。
onMounted(() => {
  parts.value = skinParts(stage.value)
  part.value = parts.value.includes('cover') ? 'cover' : ''
  code.value?.focus()
})
watch(part, name => {
  stage.value?.querySelector('[data-picked]')?.removeAttribute('data-picked')
  if (name && selector.value) stage.value?.querySelector(selector.value)?.setAttribute('data-picked', '')
  message.value = ''
})
function pick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const name = event.target.closest<HTMLElement>('[data-part]')?.dataset.part ?? ''
  if (name && !parts.value.includes(name)) {
    message.value = '这个图层的名称不符合 CSS 选择器规则。'
    return
  }
  part.value = name
}
const mode = ref<keyof typeof states>('playing')
watch(mode, value => {
  state.playing = value === 'playing'
  state.loading = value === 'loading'
  state.error = value === 'error' ? '无法播放此曲目' : null
})
async function copy(text: string, label: string) {
  message.value = await copyText(text) ? '已复制' + label : '无法访问剪贴板，请选中文字后手动复制。'
}

const presets = {
  glow: '呼吸光晕', hover: '悬停放大', progress: '进度变色', mute: '静音变灰',
  bass: '低音律动', beat: '节拍光圈',
}
function insert(kind: keyof typeof presets) {
  const target = selector.value
  const scoped = (condition: string) => target === '.skin' ? target + condition : condition + ' ' + target
  let index = 0
  while (draft.value.includes('pulse' + index)) index++
  const name = 'pulse' + index
  const block = {
    glow: `${scoped('[data-state="playing"]')} {
  animation: ${name} 2s ease-in-out infinite;
}
@keyframes ${name} {
  50% { filter: drop-shadow(0 0 8px #13bda6); }
}`,
    hover: `${target} { transition: scale .18s ease; }
${target}:hover { scale: 1.08; }`,
    progress: `${target} {
  filter: hue-rotate(calc(var(--mp-progress) * 240deg));
}`,
    mute: `${scoped('[data-muted="true"]')} {
  filter: grayscale(1) brightness(.65);
}`,
    bass: `${target} {
  scale: calc(1 + var(--mp-bass, 0) * .15);
}`,
    beat: `${target} {
  box-shadow: 0 0 calc(24px * var(--mp-beat, 0)) calc(8px * var(--mp-beat, 0)) #16d4c5aa;
}`,
  }[kind]
  const area = code.value!
  area.focus()
  area.setSelectionRange(area.value.length, area.value.length)
  const addition = (area.value ? '\n\n' : '') + block + '\n'
  insertText(addition)
  void nextTick(() => { area.scrollTop = area.scrollHeight })
}

// 预设插到末尾，速查表保留光标和选区。优先沿用浏览器的撤销栈。
let selection: [number, number] = [0, 0]
function rememberSelection() {
  const area = code.value!
  selection = [area.selectionStart, area.selectionEnd]
}
async function insertReference(text: string) {
  // 原生对话框关闭会恢复焦点，等待浏览器完成后再选回原文字。
  await nextTick()
  if (!code.value) return
  code.value.focus()
  code.value.setSelectionRange(...selection)
  insertText(text)
}

function insertText(text: string) {
  const area = code.value!
  if (saving.value) return
  area.focus()
  if (!document.execCommand('insertText', false, text)) {
    area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end')
    draft.value = area.value
  }
  enabled.value = true
}

async function save() {
  if (!canSave.value) return
  saving.value = true
  try {
    const result = await catalog.saveDraft(skin, folder.value, 'css', draft.value)
    if (!result.id) { message.value = result.error; return }
    settings.selectSkin(result.id)
    emit('close')
  } finally { saving.value = false }
}
</script>

<template>
  <section class="css-editor" data-desktop-dialog role="dialog" aria-modal="true" aria-labelledby="css-heading"
    @keydown.ctrl.s.prevent="save">
    <header>
      <div><h2 id="css-heading">皮肤 CSS 编辑器</h2><span class="file">{{ skin.label }} / skin.css{{ dirty ? ' · 未保存' : '' }}</span></div>
      <SkinCheatSheet css :selected="part" :preview="stage" :items="skin.kind === 'external' ? skin.layout?.items : undefined"
        :assets="skin.kind === 'external' ? skin.assets : undefined" @opening="rememberSelection" @insert="insertReference" />
      <button class="back" type="button" @click="requestClose">返回设置</button>
    </header>
    <div class="workspace">
      <div class="preview-head">
        <strong>{{ enabled && hasMusic ? '模拟播放 · 模拟节拍' : '模拟播放' }}</strong>
        <div class="modes">
          <button v-for="(label, key) in states" :key="key" :aria-pressed="mode === key" @click="mode = key">{{ label }}</button>
        </div>
        <label><input v-model="desktop" type="checkbox" />桌面状态</label>
        <label><input v-model="enabled" class="preview-css" type="checkbox" />预览 CSS</label>
      </div>
      <div ref="stage" class="stage" :class="{ desktop }"
        @click.capture.prevent.stop="pick" @pointerdown.capture.prevent.stop @mousedown.capture.prevent.stop
        @keydown.capture.enter.prevent.stop @keydown.capture.space.prevent.stop>
        <div class="surface" :style="{ maxWidth: desktop ? skin.desktopWidth + 'px' : undefined }">
          <SkinView :skin="skin" :player="player" :desktop="desktop" :css-enabled="enabled" :draft-css="compiled.css" />
        </div>
      </div>
      <div class="levels">
        <label>进度<input type="range" aria-label="模拟进度" min="0" :max="state.duration" step="0.1"
          :value="state.currentTime" @input="player.seekTo(($event.target as HTMLInputElement).valueAsNumber)" />
          <output :title="time">{{ Math.round(ratio * 100) }}%</output>
        </label>
        <label>音量<input type="range" aria-label="模拟音量" min="0" max="1" step=".01" :value="player.effectiveVolume"
          @input="player.setVolume(($event.target as HTMLInputElement).valueAsNumber)" />
          <output>{{ Math.round(player.effectiveVolume * 100) }}%</output>
        </label>
        <button class="mute" :aria-pressed="player.silent" @click="player.toggleMute">{{ player.muteLabel }}</button>
      </div>
      <div class="editing">
        <aside>
          <label for="css-part">点选预览图层</label>
          <select id="css-part" v-model="part">
            <option value="">整张皮肤</option>
            <option v-for="key in parts" :key="key" :value="key">{{ key }}</option>
          </select>
          <code>{{ selector }}</code>
          <button class="copy-selector" @click="copy(selector, '选择器')">复制选择器</button>
          <strong>插入动效</strong>
          <div class="presets">
            <button v-for="(label, key) in presets" :key="key" :disabled="saving" @click="insert(key)">{{ label }}</button>
          </div>
        </aside>
        <div class="source">
          <div><strong>skin.css</strong><span>Ctrl + S 保存</span><button @click="copy(draft, '代码')">复制代码</button></div>
          <textarea ref="code" v-model="draft" :readonly="saving" spellcheck="false" autocomplete="off" aria-label="皮肤 CSS"
            placeholder="选中图层，插入动效或在这里输入 CSS。"></textarea>
          <p v-for="issue in compiled.issues" :key="issue" class="warning">{{ issue }}</p>
        </div>
      </div>
    </div>
    <footer>
      <template v-if="discard">
        <strong>放弃未保存的修改？</strong>
        <button @click="discard = false">继续编辑</button><button class="discard" @click="emit('close')">放弃修改</button>
      </template>
      <template v-else>
        <label v-if="skin.kind === 'builtin' && host.canSaveSkinCss">副本名称<input v-model="folder" :disabled="saving" maxlength="80" /></label>
        <span role="status">{{ message || (!host.canSaveSkinCss ? '当前仅可预览和复制代码。保存文件需要新版桌面客户端。'
          : !settings.skinCss ? '全局 CSS 已关闭，保存后需在设置中开启。'
          : '预览不会控制实际播放。') }}</span>
        <button class="primary save-css" :disabled="!canSave" @click="save">{{ saving ? '保存中…' : skin.kind === 'builtin' ? '另存并应用' : '保存并应用' }}</button>
      </template>
    </footer>
  </section>
</template>

<style scoped>
.css-editor {
  width: min(960px, calc(100vw - 36px)); max-height: calc(100dvh - 36px);
  display: flex; flex-direction: column; overflow: hidden;
  border-radius: 18px; background: var(--mp-panel); box-shadow: var(--mp-shadow-lg);
  font-size: 13px; color: var(--mp-text); accent-color: var(--mp-accent);
}
header, footer, .preview-head, .levels, .source > div, label {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
}
header, footer { padding: 14px 22px; justify-content: space-between; }
header { border-bottom: 1px solid var(--mp-border); }
header div { min-width: 0; flex: 1; }
h2 { font-size: 18px; margin: 0 0 2px; }
.file, footer span, .source span, output { color: color-mix(in srgb, var(--mp-text) 60%, var(--mp-bg)); font-size: 12px; }
.file { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.workspace { overflow: auto; overscroll-behavior: contain; padding: 14px 22px 16px; }
button { font-size: 13px; padding: 7px 12px; border-radius: 8px; }
button[aria-pressed=true] { color: var(--mp-accent); border-color: var(--mp-accent-ring); background: var(--mp-accent-soft); font-weight: 600; }
label { gap: 5px; }
input[type=checkbox] { margin: 0; }
.modes { display: flex; gap: 3px; margin-right: auto; }
.modes button { padding: 5px 10px; border-color: transparent; }
.stage {
  --mp-layout-limit: min(34dvh, 280px);
  contain: paint; position: relative; display: grid; align-items: center;
  grid-template-columns: minmax(0, 1fr); padding: 22px; min-height: 122px;
  margin: 10px 0; border: 1px solid var(--mp-border); border-radius: 12px;
  background: radial-gradient(var(--mp-border) 1px, transparent 1px) 0 0 / 14px 14px var(--mp-page);
}
.surface { width: 100%; margin-inline: auto; }
.stage :deep([data-part]) { cursor: crosshair; pointer-events: auto; }
.stage :deep([data-picked]) { outline: 2px dashed var(--mp-accent); outline-offset: 3px; }
.levels { gap: 14px; }
.levels label { flex: 1; min-width: 145px; }
.levels label:first-child { flex: 2; }
.levels input { padding: 0; min-width: 45px; flex: 1; box-shadow: none; }
output { width: 34px; font-variant-numeric: tabular-nums; text-align: right; }
.mute { min-width: 80px; }
.editing { display: grid; grid-template-columns: 222px minmax(0, 1fr); gap: 18px; margin-top: 14px; }
aside, .source { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
aside label { font-weight: 600; }
select, footer input { padding: 7px; border: 1px solid var(--mp-border); border-radius: 8px; background: var(--mp-bg); color: inherit; }
aside strong { margin-top: 6px; }
code { user-select: text; font-size: 12px; overflow-wrap: anywhere; }
.presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.presets button { padding-inline: 4px; }
.source > div button { margin-left: auto; padding: 4px 10px; }
textarea {
  flex: 1; min-height: 190px; resize: none; padding: 12px 14px; tab-size: 2;
  border: 1px solid var(--mp-border); border-radius: 10px; user-select: text;
  font: 13px/1.55 Consolas, monospace; color: var(--mp-text); background: var(--mp-page);
}
textarea:focus { outline: 2px solid var(--mp-accent-ring); }
.warning { margin: 0; color: var(--mp-danger); overflow-wrap: anywhere; }
footer { border-top: 1px solid var(--mp-border); }
footer span { flex: 1; min-width: 110px; }
footer strong { margin-right: auto; }
footer input { width: 150px; }
.discard { color: var(--mp-danger); }
@media (max-width: 650px) {
  .workspace, header, footer { padding: 10px 14px; }
  .editing { grid-template-columns: 1fr; }
  .presets { grid-template-columns: repeat(auto-fit, minmax(70px, 1fr)); }
  .stage { padding: 14px 8px; }
}
@media (max-height: 680px) {
  header, footer { padding-block: 9px; }
  .stage { padding-block: 14px; min-height: 104px; }
  .workspace { padding-block: 10px; }
  aside { gap: 6px; }
  aside strong { margin-top: 2px; }
}
</style>
