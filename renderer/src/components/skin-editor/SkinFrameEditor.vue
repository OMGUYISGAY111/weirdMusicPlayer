<script setup lang="ts">
import { FRAME_FIELDS, type SkinPart } from '@/skins/layout'

const { item } = defineProps<{ item: SkinPart }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
function update(event: Event, name: keyof typeof FRAME_FIELDS) {
  const input = event.target as HTMLInputElement
  const field = FRAME_FIELDS[name]
  const value = input.value
  input.value = String(item[name] ?? field.initial)
  if (value) emit('patch', { [field.key]: value })
}
</script>

<template>
  <details class="frames" :open="item.frameCount > 1 || !!item.frameMs">
    <summary>{{ item.kind === 'image' ? '分组开合动画' : '轨道序列帧' }}</summary>
    <div>
      <template v-for="(field, name) in FRAME_FIELDS" :key="field.key">
        <label v-if="item.kind === 'image' || name === 'frameCount'">{{ field.label }}
          <input type="number" :name="field.key" :value="item[name] ?? field.initial" :min="field.min" :max="field.max"
            :step="name === 'frameCount' ? 1 : 'any'" @change="update($event, name)" />
        </label>
      </template>
    </div>
    <p v-if="item.kind === 'image'">展开时播放图层图片，收起时播放收起动画，留空时倒放。GIF 沿用原帧间隔。延时从分组开关触发时计算。</p>
    <p v-else>设置灰度位置图后，帧数大于 1 时用横向等宽 PNG 轨道图显示进度或音量，位置图仅用于点击和拖动。轨道图缺失或无效时沿用填充色。</p>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.frames { margin-bottom: 14px; padding-bottom: 9px; border-bottom: 1px solid var(--mp-border); font-size: 12px; }
summary { cursor: pointer; font-weight: 600; font-size: 13px; }
div { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-top: 6px; }
label { display: grid; gap: 4px; }
input { width: 100%; height: 30px; }
p { margin: 5px 0; }
</style>
