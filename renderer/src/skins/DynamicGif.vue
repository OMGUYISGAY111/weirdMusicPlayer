<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { openGif } from './artwork'

// 仅真实桌面的动态裁切层使用。父级按快照 URL 重建组件，换图同时取消解码和计时。
const props = defineProps<{ src: string; playing: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const fallback = ref(false)
const abort = new AbortController()
let timer = 0
let resume: (() => void) | undefined

// 不使用条件图的 GIF 在暂停时停在当前帧，新挂载时至少显示首帧。
watch(() => props.playing, playing => {
  clearTimeout(timer)
  if (playing) resume?.()
})

onBeforeUnmount(() => {
  abort.abort()
  clearTimeout(timer)
})

onMounted(async () => {
  const el = canvas.value!
  const ctx = el.getContext('2d')
  const { signal } = abort
  function fail() {
    if (signal.aborted) return
    resume = undefined
    abort.abort()
    fallback.value = true
  }
  try {
    if (!ctx) return fail()
    const gif = await openGif(props.src, signal)
    const { frameCount, repetitionCount } = gif
    const painter = ctx
    let index = 0
    let loops = 0
    let deadline = performance.now()
    async function draw() {
      resume = undefined
      const ms = await gif.draw(painter, index)
      if (ms === undefined || signal.aborted) return
      el.dataset.desktopFrame = String(index)
      if (++index === frameCount) {
        if (frameCount === 1 || loops++ >= repetitionCount) return
        index = 0
      }
      const next = () => draw().catch(fail)
      resume = () => { deadline = performance.now(); next() }
      if (props.playing) {
        const now = performance.now()
        deadline = Math.max(now + 16, deadline + ms)
        timer = window.setTimeout(next, deadline - now)
      }
    }
    await draw()
  } catch { fail() }
})
</script>

<template>
  <img v-if="fallback" :src="src" alt="" draggable="false" data-desktop-frame="0" />
  <canvas v-else ref="canvas" :data-desktop-mask="src" aria-hidden="true" />
</template>
