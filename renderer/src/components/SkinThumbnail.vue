<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import SkinView from '@/skins/SkinView.vue'
import type { Skin } from '@/skins/types'
import { useSkinPreview } from '@/skins/useSkinPreview'

defineProps<{ skin: Skin; css: boolean }>()
// 每张卡片独立占用功能插槽。暂停模拟时间轴，不连接真实播放控制器。
const { player, state } = useSkinPreview()
state.playing = false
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
      <SkinView :skin="skin" :player="player" :css-enabled="css" :draft-css="skin.kind === 'external' ? skin.css ?? '' : ''" />
    </div>
  </div>
</template>

<style scoped>
.thumbnail { position: relative; min-width: 0; min-height: 0; pointer-events: none; }
.model { position: absolute; left: 50%; top: 50%; --mp-skin-factor: 1; }
.model :deep(.layout-player) { width: 100%; }
</style>
