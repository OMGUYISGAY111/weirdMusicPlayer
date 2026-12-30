<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Skin } from '@/skins/types'
import { useThumbnail } from '@/skins/thumbnail'
import SkinThumbnailView from './SkinThumbnailView.vue'

const props = defineProps<{ skin: Skin; css: boolean }>()
const { entry, capture } = useThumbnail(props)
const frame = ref<HTMLElement>()
const model = ref<HTMLElement>()
const factor = ref(0)
let observer: ResizeObserver | undefined
onMounted(() => {
  const box = frame.value!
  const content = model.value!
  observer = new ResizeObserver(() => {
    // 用未变换尺寸计算，邻卡的缩放和滑动不会再次缩小皮肤。
    factor.value = Math.min(box.clientWidth / content.offsetWidth, box.clientHeight / content.offsetHeight)
  })
  observer.observe(box)
  observer.observe(content)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="thumbnail" inert aria-hidden="true"
    :style="{ '--preview-width': skin.desktopWidth * factor + 'px' }">
    <div ref="model" class="model" :style="{ width: skin.desktopWidth + 'px', transform: 'translate(-50%, -50%) scale(' + factor + ')' }">
      <img v-if="entry.image && !entry.failed" class="snapshot" :src="entry.image.src" :height="entry.image.height" alt="" />
      <SkinThumbnailView v-if="capture || entry.failed" :key="entry.key" :skin="skin" :css="css" :capture="capture"
        @snapshot="entry.image = $event" @fallback="entry.failed = true" />
    </div>
  </div>
</template>

<style scoped>
.thumbnail { position: relative; min-width: 0; min-height: 0; pointer-events: none; }
.model { position: absolute; left: 50%; top: 50%; --mp-skin-factor: 1; }
.snapshot { display: block; width: 100%; }
</style>
