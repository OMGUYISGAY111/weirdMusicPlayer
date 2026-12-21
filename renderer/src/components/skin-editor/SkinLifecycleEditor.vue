<script setup lang="ts">
import { computed } from 'vue'
import { LIFECYCLE_EVENTS, lifecycleOptions, SHOW_SECONDS } from '@/skins/lifecycle'
import type { SkinLayout } from '@/skins/layout'

const { layout } = defineProps<{ layout: SkinLayout }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
const choices = computed(() => lifecycleOptions(layout.items))
const rows = computed(() => (Object.keys(LIFECYCLE_EVENTS) as (keyof typeof LIFECYCLE_EVENTS)[]).map(event =>
  ({ event, label: LIFECYCLE_EVENTS[event], action: layout.lifecycle?.[event] })))

function change(event: keyof typeof LIFECYCLE_EVENTS, input: Event) {
  const field = input.target as HTMLSelectElement | HTMLInputElement
  const previous = layout.lifecycle?.[event]
  const seconds = field.type === 'number' && previous?.kind === 'show'
  const action = seconds ? previous : choices.value.find(a => a.key === field.value)
  const value = action?.kind === 'show' ? action.key + ':' + (seconds ? field.value : action.seconds) : action?.key
  field.value = seconds ? String(previous.seconds) : previous?.key ?? ''
  emit('patch', { [event]: value ?? '' })
}
</script>

<template>
  <section class="lifecycle">
    <strong>播放器事件</strong>
    <p>每次状态变化只执行一次。只影响当前皮肤的分组和可视化效果。</p>
    <p v-if="!choices.length">先添加分组开关或音乐可视化图层。</p>
    <template v-for="{ event, label, action } in rows" :key="event">
      <label>{{ label }}
        <select :name="event" :value="action?.key ?? ''" :disabled="!choices.length" @change="change(event, $event)">
          <option value="">无动作</option>
          <option v-for="option of choices" :key="option.key" :value="option.key">{{ option.label }}</option>
        </select>
      </label>
      <label v-if="action?.kind === 'show'">显示秒数
        <input type="number" :name="event + 'Seconds'" :value="action.seconds" step="any"
          :min="SHOW_SECONDS.min" :max="SHOW_SECONDS.max" @change="change(event, $event)" />
      </label>
    </template>
  </section>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.lifecycle { display: grid; gap: 10px; border-top: 1px solid var(--mp-border); padding-top: 12px; }
p { margin: 0; }
label { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px; align-items: center; }
</style>
