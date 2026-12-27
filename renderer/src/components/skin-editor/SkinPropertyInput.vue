<script setup lang="ts">
import type { FieldControl } from '@/skins/propertyFields'
import SkinFontPicker from './SkinFontPicker.vue'

const { field, value, inherited = false, fallback, scale = 1 } = defineProps<{
  field: FieldControl
  value?: string | number | boolean
  name?: string
  inherited?: boolean
  fallback?: string
  scale?: number
  loadFonts: () => Promise<[string, string][]>
}>()
const emit = defineEmits<{ change: [value: string] }>()
function display() {
  if (value === undefined || value === '') return fallback ?? (field.type === 'color' ? '#222222' : '')
  if (typeof value === 'boolean') return String(Number(value))
  return scale === 1 ? String(value) : String(Number((Number(value) * scale).toFixed(10)))
}
function change(event: Event) {
  const input = event.target as HTMLInputElement | HTMLSelectElement
  const next = input.value
  // 校验失败时保持上一次的有效值，成功后由草稿刷新。
  input.value = display()
  emit('change', next && scale !== 1 ? String(Number((Number(next) / scale).toFixed(12))) : next)
}
</script>

<template>
  <SkinFontPicker v-if="field.type === 'font'" :label="field.label" :value="display()" :load="loadFonts"
    :inherit="inherited" @choose="emit('change', $event)" />
  <select v-else-if="field.options" :name="name" :aria-label="field.label" :value="display()" @change="change">
    <option v-if="inherited || field.optional" value="">{{ inherited ? '继承' : '默认' }}</option>
    <option v-for="(label, key) in field.options" :key="key" :value="key">{{ label }}</option>
  </select>
  <input v-else :type="field.type" :name="name" :aria-label="field.label" :value="display()"
    :min="field.min === undefined ? undefined : field.min * scale" :max="field.max === undefined ? undefined : field.max * scale"
    :step="scale === 1 ? field.step ?? 'any' : 'any'" :placeholder="inherited ? '继承' : field.optional ? '默认' : ''" @change="change" />
</template>

<style scoped src="./controls.css"></style>
<style scoped>
input, select { width: 100%; }
input[type=color] { padding: 2px; }
</style>
