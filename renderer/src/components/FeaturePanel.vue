<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useFeatures } from '@/features/context'
import FeatureSlot from './FeatureSlot.vue'

const { panel, close, trigger, overflow, entries, player } = useFeatures()
const root = ref<HTMLElement | null>(null)
const current = computed(() => {
  const id = panel.value
  return id && id !== 'more' ? entries()[id] : undefined
})
const content = computed(() => {
  const item = current.value
  return item && 'panel' in item ? item.panel : null
})

watch(panel, (id, _, cleanup) => {
  if (!id) return
  root.value?.focus({ preventScroll: true })
  function outside(event: PointerEvent) {
    const target = event.target
    if (target instanceof Node && !root.value?.contains(target) && !trigger.value?.contains(target)) close()
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') close(true)
  }
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('keydown', escape)
  cleanup(() => {
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', escape)
  })
}, { flush: 'post' })
</script>

<template>
  <div
    v-if="panel" ref="root" tabindex="-1" role="dialog"
    class="feature-panel" :class="{ 'more-panel': panel === 'more' }"
    :aria-label="current?.label || '更多操作'"
  >
    <template v-if="panel === 'more'">
      <p class="more-head">更多</p>
      <FeatureSlot v-for="id in overflow" :key="id" :name="id" in-menu />
    </template>
    <component :is="content" v-else-if="content" :player="player" @close="close(true)" />
  </div>
</template>

<style scoped>
.feature-panel {
  position: absolute;
  bottom: calc(100% + 6px);
  right: 0;
  z-index: 10;
  width: min(340px, 100%, calc(100vw - 64px));
  max-height: min(360px, 56vh);
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px;
  outline: none;
  border: 1px solid var(--mp-border);
  border-radius: 14px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  color: var(--mp-text);
  text-align: left;
}
.more-panel { width: min(300px, 100%); padding: 8px; }
.more-panel > * { flex: none; }
.more-head { margin: 2px 6px 4px; font-size: 11px; color: var(--mp-dim); }
</style>
