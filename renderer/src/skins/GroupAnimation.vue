<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { runGroupAnimation, type GroupAnimationProps } from './groupAnimation'

const props = defineProps<GroupAnimationProps>()
const emit = defineEmits<{ cue: [open: boolean] }>()
const canvas = ref<HTMLCanvasElement>()
const failed = ref(false)
const mask = ref<string>()
const frame = ref<number>()

onMounted(() => {
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) { failed.value = true; return }
  watch([() => props.item, () => props.src, () => props.closedSrc], (_, __, cleanup) => {
    failed.value = false
    mask.value = undefined
    frame.value = undefined
    cleanup(runGroupAnimation(props, ctx, (src, index) => {
      mask.value = src
      frame.value = index
    }, open => emit('cue', open), () => { failed.value = true }))
  }, { immediate: true })
})
</script>

<template>
  <canvas v-show="!failed" ref="canvas" v-bind="$attrs" :data-pending-frame="!failed && frame === undefined ? '' : undefined"
    :data-desktop-mask="clip && !failed ? mask : undefined"
    :data-desktop-frame="clip && !failed ? frame : undefined" aria-hidden="true" />
  <img v-if="failed" v-bind="$attrs" :src="open ? src : closedSrc ?? src" alt="" draggable="false" />
</template>
