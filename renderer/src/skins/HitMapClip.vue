<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import { isGif } from './artwork'
import { hitPath } from './positionMap'

const props = defineProps<{ clipId: string; url?: string; color: string }>()
const mask = shallowRef<Awaited<ReturnType<typeof hitPath>>>()
watch([() => props.url, () => props.color], async ([url, color], _, cleanup) => {
  mask.value = undefined
  if (!url || isGif(url)) return
  let stale = false
  cleanup(() => { stale = true })
  try {
    const result = await hitPath(url, color)
    if (!stale) mask.value = result
  } catch { /* 保持空裁切，避免损坏的色图让整个矩形抢占指针。 */ }
}, { immediate: true })
</script>

<template>
  <svg width="0" height="0" style="position: absolute; pointer-events: none" aria-hidden="true">
    <clipPath :id="clipId" clipPathUnits="objectBoundingBox">
      <path v-if="mask?.path" :d="mask.path" :transform="mask.transform" />
    </clipPath>
  </svg>
</template>
