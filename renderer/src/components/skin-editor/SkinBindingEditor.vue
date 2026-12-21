<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { BIND_SOURCES, BIND_TARGETS, bindingKeys, isMusicSource, musicFrameKey, resolvePose, type BindSource, type BindTarget } from '@/skins/bindings'
import type { SkinPart } from '@/skins/layout'
import type { SkinPlayer } from '@/skins/usePlayer'
import { resolveState } from '@/skins/states'
import { useProgress } from '@/skins/useProgress'

const { item, player } = defineProps<{ item: SkinPart; player: SkinPlayer }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
const { ratio } = useProgress(player)
const frame = inject(musicFrameKey)
const initial = BIND_TARGETS.find(t => item.motion?.bindings[t.name])
const selected = ref<BindTarget>(initial?.name ?? 'Rotation')
const target = computed(() => BIND_TARGETS.find(t => t.name === selected.value)!)
const keys = computed(() => bindingKeys(selected.value))
const binding = computed(() => item.motion?.bindings[selected.value])
const pose = computed(() => resolvePose(item, player, ratio, frame, resolveState(item, player).values))
const round = (value: number) => Number(value.toFixed(4))
const percent = (source: BindSource) => round(BIND_SOURCES[source].read(player, ratio, frame) * 100)
// 只接收编辑器的模拟播放器，调整预览不写入草稿。
const simulate = {
  progress: (value: number) => player.seekTo(value * player.duration),
  volume: (value: number) => player.setVolume(value),
} satisfies Partial<Record<BindSource, (value: number) => void>>

function changeSource(event: Event) {
  const input = event.target as HTMLSelectElement
  const source = input.value
  input.value = binding.value?.source ?? ''
  const k = keys.value
  if (!source) {
    emit('patch', Object.fromEntries(Object.values(k).map(key => [key, ''])))
  } else if (binding.value) {
    emit('patch', { [k.source]: source })
  } else {
    emit('patch', { [k.source]: source, [k.from]: String(target.value.from), [k.to]: String(target.value.to) })
  }
}

function editNumber(event: Event, key: string, previous: number, percent = false) {
  const input = event.target as HTMLInputElement
  const value = input.value
  input.value = String(previous)
  if (!value) return
  // 传给正式解析器校验。解析失败时保留原值和行号提示。
  const next = percent ? Number((Number(value) / 100).toFixed(12)) : Number(value)
  emit('patch', { [key]: String(next) })
}
</script>

<template>
  <details class="numeric" :open="!!initial">
    <summary>数值绑定 <span>{{ Object.keys(item.motion?.bindings ?? {}).length || '添加' }}</span></summary>
    <div class="pair targets">
      <button v-for="t in BIND_TARGETS" :key="t.name" type="button" :data-target="t.name"
        :aria-pressed="selected === t.name" @click="selected = t.name">
        {{ t.label }}<i v-if="item.motion?.bindings[t.name]" aria-label="已绑定" />
      </button>
    </div>
    <label>数据来源
      <select name="bindSource" :value="binding?.source ?? ''" @change="changeSource">
        <option value="">{{ binding ? '解除绑定' : '未绑定' }}</option>
        <option v-for="(source, name) in BIND_SOURCES" :key="name" :value="name">{{ source.label }}</option>
      </select>
    </label>
    <template v-if="binding">
      <!-- 读数每帧更新，参数只在切换目标或提交草稿后回填，保留正在输入的值。 -->
      <div class="pair" :key="selected" v-memo="[item, selected]">
        <label>输入起点 %<input type="number" min="0" max="100" step="any" :name="keys.inputFrom"
          :value="round(binding.inputFrom * 100)" @change="editNumber($event, keys.inputFrom, round(binding.inputFrom * 100), true)" /></label>
        <label>输入终点 %<input type="number" min="0" max="100" step="any" :name="keys.inputTo"
          :value="round(binding.inputTo * 100)" @change="editNumber($event, keys.inputTo, round(binding.inputTo * 100), true)" /></label>
        <label v-for="field in (['from', 'to'] as const)" :key="field">
          {{ field === 'from' ? '输出起点' : '输出终点' }} {{ target.unit }}
          <input type="number" :min="target.min" :max="target.max" step="any" :name="keys[field]"
            :value="binding[field]" @change="editNumber($event, keys[field], binding[field])" />
        </label>
        <template v-if="selected === 'Rotation' && item.motion">
          <label>支点 X<input name="OriginX" type="number" step="any" :value="item.motion.originX"
            @change="editNumber($event, 'OriginX', item.motion.originX)" /></label>
          <label>支点 Y<input name="OriginY" type="number" step="any" :value="item.motion.originY"
            @change="editNumber($event, 'OriginY', item.motion.originY)" /></label>
        </template>
      </div>
      <div class="result">
        <output>{{ percent(binding.source) }}% → {{ round(pose[selected]) }}{{ target.unit }}</output>
        <button type="button" class="reverse" @click="emit('patch', { [keys.from]: String(binding.to), [keys.to]: String(binding.from) })">反向</button>
      </div>
      <p v-if="isMusicSource(binding.source)">点「模拟播放」预览节拍。暂停、静音或减少动态效果时输入为 0。</p>
      <p v-if="selected === 'Rotation'">{{ item.motion?.playingRotation !== undefined ? '暂停归位，播放时叠加角度。' : '输出叠加到当前状态角度。' }}</p>
      <p v-else-if="selected === 'Opacity'">绑定覆盖基础和播放时的不透明度，条件属性优先。</p>
      <p v-else>偏移不移动选框或点击位置。</p>
    </template>
    <div class="simulation">
      <label v-for="(adjust, name) in simulate" :key="name">模拟{{ BIND_SOURCES[name].label }} {{ percent(name) }}%
        <input :name="'preview-' + name" type="range" min="0" max="100" step="0.1" :value="percent(name)"
          @input="adjust(($event.target as HTMLInputElement).valueAsNumber / 100)" />
      </label>
    </div>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.numeric { margin-bottom: 14px; padding-bottom: 9px; border-bottom: 1px solid var(--mp-border); font-size: 12px; }
summary { cursor: pointer; font-weight: 600; font-size: 13px; }
summary span { margin-left: 4px; font-weight: 400; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 6px; }
.targets { margin-top: 7px; row-gap: 5px; }
.targets i { display: inline-block; width: 5px; height: 5px; margin-left: 4px; border-radius: 50%; background: var(--mp-accent); vertical-align: middle; }
button { height: 28px; padding: 3px; }
label { display: grid; gap: 4px; margin-top: 6px; }
input, select { width: 100%; height: 30px; }
.result { display: flex; align-items: center; justify-content: space-between; margin-top: 7px; }
output { font-variant-numeric: tabular-nums; font-weight: 600; }
.reverse { padding-inline: 6px; }
p { margin: 5px 0; }
.simulation { margin-top: 7px; border-top: 1px solid var(--mp-border); }
.simulation input[type=range] { height: 16px; margin: 0; padding: 0; cursor: pointer; }
</style>
