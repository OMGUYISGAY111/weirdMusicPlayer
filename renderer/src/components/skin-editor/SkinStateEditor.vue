<script setup lang="ts">
import { computed, ref } from 'vue'
import { BADGES } from '@/playlist/presentation'
import type { PlaybackStatus } from '@/playback/types'
import type { SkinAssets } from '@/skins/external'
import { EASINGS, showVolumeButton, type SkinLayout, type SkinPart } from '@/skins/layout'
import type { Slot } from '@/skins/layoutEdit'
import type { SkinPlayer } from '@/skins/usePlayer'
import { CONDITIONS, type Condition } from '@/skins/interactions'
import { stateColors, stateNumbers, stateFonts, STATE_SLOTS, resolveState, stateChanges, stateKey, supportsState, type StateField } from '@/skins/states'
import SkinImagePicker from '../SkinImagePicker.vue'
import SkinPropertyInput from './SkinPropertyInput.vue'
import SkinStateResult from './SkinStateResult.vue'

const { item, layout, player, assets, edits, preview, loadFonts } = defineProps<{
  loadFonts: () => Promise<[string, string][]>
  item: SkinPart; layout: SkinLayout; player: SkinPlayer; assets: SkinAssets; edits: SkinAssets; preview?: HTMLElement
}>()
const emit = defineEmits<{
  patch: [changes: Record<string, string>]
  simulate: [status: PlaybackStatus]
  choose: [slot: Slot, data?: string, existing?: SkinPart['source']]
  error: [message: string]
  reading: [value: boolean]
}>()
const modes = ['paused', 'playing', 'resolving', 'loading', 'buffering', 'error'] as const
const rules = computed(() => item.states ?? [])
const current = ref(0)
const selected = computed(() => rules.value[Math.min(current.value, rules.value.length - 1)])
const resolved = computed(() => resolveState(item, player))
const opened = ref(false)
const supported = (key: StateField) => supportsState(item.kind, key, item.inline) && (key !== 'Source' ||
  (!item.hotspot && !item.inline && (item.kind !== 'volume' || showVolumeButton(layout, item))))
const input = (e: Event) => (e.target as HTMLInputElement).value
function add(event: Event) {
  const select = event.target as HTMLSelectElement
  const when = select.value as Condition
  if (!when) return
  select.value = ''
  current.value = rules.value.length
  emit('patch', stateChanges([...rules.value, { when, index: STATE_SLOTS[current.value], values: {} }], assets))
}
function move(delta?: number) {
  const list = [...rules.value]
  const i = list.indexOf(selected.value)
  const [rule] = list.splice(i, 1)
  if (delta) list.splice(i + delta, 0, rule)
  current.value = Math.max(0, Math.min(list.length - 1, i + (delta ?? 0)))
  emit('patch', stateChanges(list, assets))
}
function patch(field: StateField | 'When', value: string) {
  emit('patch', { [stateKey(selected.value.index, field)]: value })
}
function transition(event: Event) {
  const el = event.target as HTMLInputElement
  const value = el.value || '0'
  el.value = String(item.motion?.transition ?? 0)
  emit('patch', { Transition: value })
}
</script>

<template>
  <details class="states" @toggle="opened = ($event.target as HTMLDetailsElement).open">
    <summary>条件属性 <span>{{ rules.length ? resolved.active.length + ' / ' + rules.length + ' 生效' : '添加' }}</span></summary>
    <div v-if="opened" class="body">
      <strong>模拟状态</strong>
      <div class="row">
        <select name="previewStatus" :value="player.phase.status" @change="emit('simulate', input($event) as PlaybackStatus)">
          <option v-for="mode of modes" :key="mode" :value="mode">{{ BADGES[mode] }}</option>
        </select>
        <button type="button" aria-label="模拟静音" :aria-pressed="player.muted" @click="player.toggleMute">静音</button>
      </div>
      <label>模拟音量 {{ Math.round(player.volume * 100) }}%
        <input type="range" name="stateVolume" min="0" max="100" :value="player.volume * 100"
          @input="player.setVolume(Number(input($event)) / 100)" />
      </label>
      <SkinStateResult :item="item" :player="player" :preview="preview" :resolved="resolved" />
      <strong>状态优先级</strong>
      <p>靠前的条件优先。每项属性单独取值，留空沿用下一条或默认值。</p>
      <button v-for="(rule, i) in rules" :key="rule.index" type="button" class="rule" :aria-pressed="selected === rule"
        @click="current = i">{{ rule.index }} · {{ CONDITIONS[rule.when][0] }}<b v-if="resolved.active.includes(rule)">命中</b></button>
      <select v-if="rules.length < STATE_SLOTS.length" name="addState" @change="add">
        <option value="">＋ 添加条件</option>
        <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
      </select>
      <template v-if="selected">
        <div class="row">
          <button type="button" :disabled="selected === rules[0]" @click="move(-1)">上移</button>
          <button type="button" :disabled="selected === rules.at(-1)" @click="move(1)">下移</button>
          <button type="button" @click="move()">删除</button>
        </div>
        <label>当以下条件成立
          <select name="stateWhen" :value="selected.when" @change="patch('When', input($event))">
            <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <SkinImagePicker v-if="supported('Source')" :key="selected.index" :item="item" :layout="layout" :assets="assets" :edits="edits"
          :single="[stateKey(selected.index, 'Source'), '状态图片']" @choose="(slot, data, existing) => emit('choose', slot, data, existing)"
          @error="emit('error', $event)" @reading="emit('reading', $event)" />
        <template v-for="f in stateColors" :key="f.key">
          <div v-if="supported(f.key)" class="row">
            <div class="color">{{ f.label }}
              <SkinPropertyInput :field="f" :name="'state' + f.key" :value="selected.values[f.key]" fallback="#000000"
                :load-fonts="loadFonts" @change="patch(f.key, $event)" />
            </div>
            <button v-if="selected.values[f.key]" type="button" @click="patch(f.key, '')">清除</button><span v-else>继承</span>
          </div>
        </template>
        <div class="pair">
          <template v-for="f in stateNumbers" :key="f.key">
            <label v-if="supported(f.key)">{{ f.label }} {{ f.key === 'Opacity' ? '%' : f.unit }}
              <SkinPropertyInput :field="f" :name="'state' + f.key" :value="selected.values[f.key]" inherited
                :scale="f.key === 'Opacity' ? 100 : 1" :load-fonts="loadFonts" @change="patch(f.key, $event)" />
            </label>
          </template>
          <template v-for="f in stateFonts" :key="f.key">
            <div v-if="supported(f.key)" :class="{ full: f.type === 'font' }" :title="f.hint">
              {{ f.label }}
              <SkinPropertyInput :field="f" :name="'state' + f.key" :value="selected.values[f.key]" inherited
                :load-fonts="loadFonts" @change="patch(f.key, $event)" />
            </div>
          </template>
        </div>
        <label v-if="supported('Enabled')">交互
          <select name="stateEnabled" :value="String(selected.values.Enabled ?? '')" @change="patch('Enabled', input($event))">
            <option value="">继承</option><option value="false">禁用</option><option value="true">允许原有操作</option>
          </select>
        </label>
      </template>
      <div class="pair">
        <label>过渡 ms<input name="Transition" type="number" min="0" max="60000" :value="item.motion?.transition ?? 0" @change="transition" /></label>
        <label>缓动<select name="Easing" :value="item.motion?.easing ?? 'ease'" @change="emit('patch', { Easing: input($event) })">
          <option v-for="value of EASINGS" :key="value">{{ value }}</option>
        </select></label>
      </div>
      <p>过渡作用于整个图层。图片和可用性即时切换。</p>
    </div>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.states { margin: 10px 0; border-block: 1px solid var(--mp-border); font-size: 12px; }
summary { cursor: pointer; padding: 10px 0; font-weight: 600; }
summary span, b { float: right; }
.body, label { display: grid; min-width: 0; gap: 6px; }
.body { padding-bottom: 12px; gap: 9px; grid-template-columns: minmax(0, 1fr); }
.row, .color { display: flex; align-items: center; gap: 5px; }
.color { flex-wrap: wrap; }
.row > :first-child { flex: 1; }
.row button { padding-inline: 6px; }
.color input { width: 48px; padding: 2px; }
.color :deep(.background-control input) { width: 36px; }
.pair .full { grid-column: 1 / -1; }
.pair { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; }
.rule { text-align: left; height: auto; }
b { color: var(--mp-accent); }
p { margin: 0; }
</style>
