<script setup lang="ts">
import { host } from '@/bridge/host'
import { SKIN_SCALE, useSettingsStore } from '@/stores/settings'

defineProps<{ status: string; failed: boolean }>()
const settings = useSettingsStore()
const scaleStep = 5

function adjustScale(direction: number) {
  settings.setSkinScale(settings.skinScale + direction * scaleStep)
}

function scaleByWheel(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented ||
    !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
  event.preventDefault()
  event.stopPropagation()
  adjustScale(-Math.sign(event.deltaY))
}
</script>

<template>
  <div class="desktop-bar" data-desktop-surface role="group" aria-label="桌面播放器窗口">
    <div class="grip" title="按住拖动窗口" @mousedown.left.prevent="host.dragDesktopWindow()">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M5 3h.1M10 3h.1M5 8h.1M10 8h.1M5 13h.1M10 13h.1" stroke-width="2.6" />
      </svg>
      <span :class="{ failed }" :title="failed ? status : undefined" :role="failed ? 'alert' : undefined">{{ status }}</span>
    </div>
    <div class="bar-scale" role="group" aria-label="皮肤缩放">
      <button type="button" class="mp-icon-btn" aria-label="缩小皮肤" title="缩小皮肤"
        :disabled="settings.skinScale <= SKIN_SCALE.min" @click="adjustScale(-1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <button type="button" class="mp-icon-btn percent" :aria-label="`皮肤缩放 ${settings.skinScale}%，重置为 ${SKIN_SCALE.normal}%`"
        :title="`滚轮缩放，点击恢复 ${SKIN_SCALE.normal}%`"
        @wheel="scaleByWheel" @click="settings.setSkinScale(SKIN_SCALE.normal)">{{ settings.skinScale }}%</button>
      <button type="button" class="mp-icon-btn" aria-label="放大皮肤" title="放大皮肤"
        :disabled="settings.skinScale >= SKIN_SCALE.max" @click="adjustScale(1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
      </button>
    </div>
    <button type="button" class="mp-icon-btn pin" :aria-pressed="settings.pinned"
      aria-label="窗口置顶" :title="settings.pinned ? '取消置顶' : '始终置顶（被遮挡时自动恢复，重启后保留）'" @click="settings.pinned = !settings.pinned">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8m-7 0v6l-4 4v1h14v-1l-4-4V4m-3 11v6" /></svg>
    </button>
    <button type="button" class="mp-icon-btn" title="最小化" aria-label="最小化" @click="host.minimize()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16h14" /></svg>
    </button>
    <button type="button" class="mp-icon-btn" title="退出桌面模式" aria-label="退出桌面模式" @click="settings.setDesktop(false)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 9h16M9 9v10" /></svg>
    </button>
    <button type="button" class="mp-icon-btn quit" title="关闭播放器" aria-label="关闭播放器" @click="host.closeWindow()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
  </div>
</template>

<style scoped>
.desktop-bar {
  align-self: center;
  display: flex;
  align-items: center;
  max-width: 100%;
  padding: 2px 5px 2px 10px;
  border: 1px solid var(--mp-border);
  border-radius: 18px;
  background: var(--mp-panel);
  color: var(--mp-dim);
  font-size: 12px;
}
.grip { display: flex; align-items: center; gap: 6px; width: 142px; min-width: 0; height: 28px; cursor: move; }
.grip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grip .failed { color: var(--mp-danger); }
svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
button { width: 28px; height: 28px; flex: none; }
.bar-scale { display: flex; flex: none; align-items: center; margin-inline: 4px 8px; border-radius: 14px; background: var(--mp-hover); }
.bar-scale button:hover:not(:disabled) { background: var(--mp-accent-soft); transform: none; }
.percent { width: 44px; border-radius: 8px; font-variant-numeric: tabular-nums; font-weight: 600; cursor: ns-resize; }
.pin[aria-pressed=true] { background: var(--mp-accent-soft); color: var(--mp-accent); }
.quit:hover { color: var(--mp-danger); }
</style>
