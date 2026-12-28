<script setup lang="ts">
import { SKIN_SCALE, useSettingsStore } from '@/stores/settings'

defineProps<{ inputId: string }>()
const settings = useSettingsStore()
</script>

<template>
  <div class="skin-scale">
    <label :for="inputId">皮肤缩放</label>
    <input :id="inputId" type="range" :min="settings.scaleMin" :max="settings.scaleMax"
      :title="settings.scaleMax < SKIN_SCALE.max ? '当前屏幕最多显示 ' + settings.scaleMax + '%' : undefined"
      :value="settings.skinScale" :aria-valuetext="settings.skinScale + '%'"
      @input="settings.setSkinScale(($event.target as HTMLInputElement).valueAsNumber)" />
    <output :for="inputId">{{ settings.skinScale }}%</output>
    <button type="button" :disabled="settings.skinScale === Math.min(SKIN_SCALE.normal, settings.scaleMax)"
      @click="settings.setSkinScale(SKIN_SCALE.normal)">重置</button>
    <slot />
    <span v-if="settings.scaleSaveFailed" class="warning" role="status">无法保存缩放比例，本次运行仍可使用。</span>
  </div>
</template>

<style scoped>
.skin-scale { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 13px; }
.skin-scale input { flex: 1; min-width: 0; padding: 0; accent-color: var(--mp-accent); cursor: pointer; }
.skin-scale output { min-width: 5ch; text-align: right; font-variant-numeric: tabular-nums; }
.skin-scale button { padding: 5px 10px; font-size: inherit; }
.warning { flex-basis: 100%; color: var(--mp-danger); }
</style>
