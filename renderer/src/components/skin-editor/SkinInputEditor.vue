<script setup lang="ts">
import { DRAG_THRESHOLD } from '@/skins/gestures'
import { INPUT_HITS, INPUT_MODES } from '@/skins/continuous'
import { numericOutputs } from '@/skins/interactions'
import type { SkinPart } from '@/skins/layout'

const { item } = defineProps<{ item: SkinPart }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
function change(event: Event) {
  const el = event.target as HTMLInputElement | HTMLSelectElement
  const changes: Record<string, string> = { [el.name]: el.value }
  if (el.name === 'Input') {
    if (el.value !== 'Map') changes.PositionMap = ''
    if (el.value !== 'Circular') changes.InputStart = changes.InputEnd = ''
    if (el.value !== 'Relative') changes.InputGain = ''
    if (!el.value || el.value === 'Map') changes.InputHit = ''
    if (!el.value) changes.Output = changes.OutputMax = changes.InputStep = ''
  }
  if (el.name === 'Output') changes.OutputMax = ''
  const config = item.input
  if (config && el instanceof HTMLInputElement) {
    const current: Record<string, number> = {
      InputStart: config.start, InputEnd: config.end, InputGain: config.gain,
      InputStep: +(config.step * 100).toFixed(6), OutputMax: config.maximum,
    }
    el.value = String(current[el.name])
  }
  emit('patch', changes)
}
</script>

<template>
  <details class="continuous">
    <summary>连续输入 <span>{{ item.input ? INPUT_MODES[item.input.mode] : '添加' }}</span></summary>
    <div class="body" @change="change">
      <label>输入方式
        <select name="Input" :value="item.input?.mode ?? ''">
          <option value="">关闭</option>
          <option v-for="(label, key) in INPUT_MODES" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <template v-if="item.input">
        <div v-if="item.input.mode === 'Circular'" class="angles">
          <label>起始角度 °<input name="InputStart" type="number" :value="item.input.start" min="-360" max="360" /></label>
          <label>结束角度 °<input name="InputEnd" type="number" :value="item.input.end" min="-360" max="360" /></label>
        </div>
        <p v-if="item.input.mode === 'Circular'">正上方为 0°，顺时针为正。要让旋钮跟随数值转动，在数值绑定里设置同一角度范围。</p>
        <label v-if="item.input.mode === 'Relative'">横拖一整宽的变化比例
          <input name="InputGain" type="number" min=".01" max="10" step=".01" :value="item.input.gain" />
        </label>
        <label>输出目标
          <select name="Output" :value="item.input.output.name">
            <option v-for="o in numericOutputs" :key="o.name" :value="o.name">{{ o.label }}</option>
          </select>
        </label>
        <template v-if="item.input.output.incremental">
          <label>单次上限（{{ item.input.output.unit }}）<input name="OutputMax" type="number" min=".01" step="any" :value="item.input.maximum" /></label>
          <p>拖动松手后执行一次。滚轮和键盘按上限的指定比例执行。</p>
        </template>
        <label>滚轮与方向键步长（%）<input name="InputStep" type="number" min=".01" max="100" step="any" :value="+(item.input.step * 100).toFixed(6)" /></label>
        <p v-if="item.input.mode === 'Map'">{{ item.positionMap ? '黑色为最小值，白色为最大值，透明处穿透。' : '请在下方图片素材中选择灰度位置图。' }}</p>
        <label v-else>命中区域
          <select name="InputHit" :value="item.input.hit">
            <option v-for="(label, key) in INPUT_HITS" :key="key" :value="key" :disabled="key === 'Alpha' && !item.source">{{ label }}</option>
          </select>
        </label>
        <p v-if="item.bindings">已配置的点击、长按和滚轮手势优先。拖动超过 {{ DRAG_THRESHOLD }} 像素后取消点击。</p>
      </template>
    </div>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.continuous { margin: 10px 0; font-size: 12px; }
summary { cursor: pointer; padding: 8px 0; font-weight: 600; }
summary span { float: right; }
.body, label, .angles { display: grid; gap: 6px; min-width: 0; }
.angles { grid-template-columns: 1fr 1fr; }
p { margin: 0 0 4px; }
</style>
