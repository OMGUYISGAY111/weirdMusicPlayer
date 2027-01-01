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
const panelFeature = computed(() => {
  const item = current.value
  return item && 'panel' in item ? item : null
})

watch([panel, trigger], ([id], _, cleanup) => {
  if (!id) return
  const target = root.value?.querySelector<HTMLElement>('[data-initial-focus]') ?? root.value
  target?.focus({ preventScroll: true })
  function outside(event: PointerEvent) {
    const target = event.target
    // 操作桌面工具条时保留面板，避免窗口在按下和松开之间改变位置。
    if (target instanceof Element && target.closest('.desktop-bar')) return
    // 同一播放器换入口时保留菜单，避免桌面窗口收起后第二个按钮移出鼠标下方。
    if (target instanceof Element && target.closest('.feature-btn[aria-haspopup="dialog"]:enabled') &&
        target.closest('.player-frame') === root.value?.closest('.player-frame')) return
    if (target instanceof Node && !root.value?.contains(target) && !trigger.value?.contains(target)) close()
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) close(true)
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
    v-if="panel" ref="root" tabindex="-1" role="dialog" data-desktop-surface
    class="feature-panel" :class="{ 'more-panel': panel === 'more', 'large-panel': panelFeature?.size === 'large' }"
    :aria-label="current?.label || '更多操作'"
  >
    <template v-if="panel === 'more'">
      <p class="more-head">更多</p>
      <FeatureSlot v-for="id in overflow" :key="id" :name="id" in-menu />
    </template>
    <component :is="panelFeature.panel" v-else-if="panelFeature" :player="player" @close="close(true)" />
  </div>
</template>

<style scoped>
.feature-panel {
  position: absolute;
  bottom: calc(100% + var(--panel-gap, 6px));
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
.large-panel {
  width: min(820px, 100%);
  /* 百分比以播放条实际高度为基准，切换皮肤后仍留出上下边距。 */
  max-height: min(540px, calc(100dvh - 100% - var(--panel-gap, 6px) - 42px));
  padding: 14px;
  border-radius: 18px;
}
.more-panel { width: min(300px, 100%); padding: 8px; }
.more-panel > * { flex: none; }
.more-head { margin: 2px 6px 4px; font-size: 11px; color: var(--mp-dim); }
</style>
