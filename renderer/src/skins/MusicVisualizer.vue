<script setup lang="ts">
import type { SkinPart } from './layout'
defineProps<{ effect: NonNullable<SkinPart['effect']> }>()
// 三个频带沿中心对称排列，用相邻频带插值，避免把三个采样值误作独立 FFT 频点。
const columns = Array.from({ length: 33 }, (_, i) => {
  const x = Math.abs(i - 16) / 8
  const t = x > 1 ? x - 1 : x
  const a = x > 1 ? 'mid' : 'bass'
  const b = x > 1 ? 'treble' : 'mid'
  return 'calc(.045 + .88 * (' + (1 - t) + ' * var(--mp-' + a + ', 0) + ' + t + ' * var(--mp-' + b + ', 0)))'
})
</script>

<template>
  <div class="display" :class="effect" aria-hidden="true">
    <template v-if="effect === 'bars'">
      <i v-for="(scale, i) in columns" :key="i" :style="{ scale: '1 ' + scale }" />
    </template>
    <template v-else>
      <b v-for="i in 12" :key="i" :style="{ '--ring': i }" />
    </template>
  </div>
</template>

<style scoped>
.display {
  position: absolute; inset: 0; overflow: hidden; border-radius: inherit;
  background: radial-gradient(ellipse, color-mix(in srgb, currentColor 22%, #090619), #03010b);
}
.bars { display: flex; gap: 1%; }
.bars i {
  flex: 1; border-radius: 999px;
  background: linear-gradient(currentColor, white 50%, currentColor);
  transition: scale 75ms linear;
}
.vortex { display: grid; place-items: center; }
.vortex b {
  position: absolute; width: calc(8% + var(--ring) * 11%); aspect-ratio: 2;
  border-radius: 50%; border-top: 2px solid; border-bottom: 2px solid;
  box-shadow: 0 0 7px currentColor, inset 0 0 9px currentColor;
  opacity: calc(.18 + var(--mp-mid, 0) * .48);
  scale: calc(.87 + var(--mp-bass, 0) * .28 + var(--mp-beat, 0) * .12);
  transform: rotate(calc(var(--ring) * (12deg + var(--mp-energy, 0) * 7deg)));
}
@media (prefers-reduced-motion: no-preference) {
  .is-playing[data-muted=false] .vortex b { animation: swirl 9s linear infinite; }
}
@keyframes swirl { to { rotate: 1turn; } }
</style>
