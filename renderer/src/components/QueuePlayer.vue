<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import DesktopBar from './DesktopBar.vue'
import { useDesktopWindow } from '@/desktop/useDesktopWindow'
import { SKIN_SCALE, useSettingsStore } from '@/stores/settings'
import AudioPlayer from './AudioPlayer.vue'
import { useQueueFeatures } from '@/features/queueFeatures'
import { usePlaylistStore } from '@/stores/playlist'
import { statusView } from '@/playlist/presentation'
import { createHostMediaController } from '@/playback/hostMediaController'

// 应用级播放端：路由页面卸载时仍保持同一个控制器。
// 播放核心只有一个（切列表只换内容），所以这里连接一次即可。
const settings = useSettingsStore()
const dock = ref<HTMLElement | null>(null)
const { pointerX, sending } = useDesktopWindow(dock)

// 桌面窗口以底边中心为锚点，缩放时窗口本身也会移动，不能用 clientX 算位移。
function resizeSkin(event: PointerEvent) {
  const root = dock.value
  const edge = event.target
  if (!root || event.button !== 0 || !event.isPrimary || !(edge instanceof HTMLElement)
    || !edge.matches('.player-frame > :first-child:not(.layout-player), .layout-player [data-desktop-surface]')) return
  const rect = edge.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const zoom = Number(getComputedStyle(edge).zoom) || 1
  if (Math.min(x, rect.width - x) > 8 * zoom || Math.abs(y - rect.height / 2) > rect.height / 4) return

  const skin = settings.activeSkin
  const canvas = edge.closest('.layout-player') ?? edge
  const width = canvas.getBoundingClientRect().width
  const designWidth = settings.desktop || canvas !== edge ? skin.desktopWidth : width / settings.skinFactor
  const edgeFactor = canvas.classList.contains('folding') && edge.classList.contains('layout-canvas') ? width / rect.width : 1
  const direction = x < rect.width / 2 ? -1 : 1
  const start = pointerX(event)
  event.preventDefault()
  root.setPointerCapture(event.pointerId)
  root.classList.add('resizing')
  function move(e: PointerEvent) {
    if (e.pointerId !== event.pointerId || settings.activeSkin !== skin) return
    const delta = direction * (pointerX(e) - start)
    settings.setSkinScale((width + 2 * delta * edgeFactor) / designWidth * SKIN_SCALE.normal)
  }
  function end(e: PointerEvent) {
    if (e.pointerId !== event.pointerId) return
    root!.classList.remove('resizing')
    root!.removeEventListener('pointermove', move)
    root!.removeEventListener('lostpointercapture', end)
  }
  root.addEventListener('pointermove', move)
  root.addEventListener('lostpointercapture', end)
}
const playlist = usePlaylistStore()
const features = useQueueFeatures()
const controller = createHostMediaController()
const disconnect = playlist.connectPlayer(controller)
// 先读取共享快照以跟踪队列、模式和历史变化，再向核心查询可用操作。
const canNext = computed(() => playlist.state.items.length > 0 && playlist.canNext())
const canPrevious = computed(() => playlist.state.currentId !== null && playlist.canPrevious())
/** 状态文案由 presentation.ts 统一生成。 */
const status = computed(() => statusView(playlist.state))
onBeforeUnmount(() => { disconnect(); controller.dispose() })
</script>

<template>
  <div ref="dock" class="queue-dock" :class="{ compact: settings.playerOnly, desktop: settings.desktop }"
    :style="{ '--mp-skin-factor': settings.skinFactor, '--mp-template-width': settings.activeSkin.desktopWidth + 'px' }"
    @pointerdown.capture="resizeSkin">
    <div v-if="!settings.playerOnly" class="queue-controls">
      <button type="button" :disabled="features.logs.disabled" @click="features.logs.run()">{{ features.logs.label }}</button>
      <button v-if="status.resolving" type="button" @click="playlist.playback.pause()">取消播放</button>
      <button v-if="playlist.state.status === 'error'" type="button" @click="playlist.playback.play()">重试</button>
      <span role="status">{{ status.label }}</span>
    </div>
    <AudioPlayer
      :skin="settings.activeSkin.id"
      :queue-features="features"
      :controller="controller"
      :file="playlist.state.source?.file"
      :title="playlist.currentTrack?.title || '暂无播放内容'"
      :artist="playlist.currentTrack?.artist"
      :cover="playlist.currentTrack?.cover"
      transport
      :can-previous="canPrevious"
      :can-next="canNext"
      :playback="playlist.playback"
      @previous="playlist.previous()"
      @next="playlist.next()"
    >
      <template v-if="settings.desktop" #window="{ loading }">
        <DesktopBar :loading="loading || sending" :status="status.label" :failed="!!playlist.state.error" />
      </template>
    </AudioPlayer>
  </div>
</template>

<style scoped>
.queue-dock { position: fixed; z-index: 20; bottom: 0; left: 0; right: 0; padding: 10px 28px 20px; background: linear-gradient(to top, var(--mp-scrim) 85%, transparent); }
.queue-dock:has(.feature-panel) { z-index: 40; }
.queue-dock > * { max-width: 1080px; margin: 0 auto; }
.queue-dock > .player-frame { max-width: calc(1080px * max(1, var(--mp-skin-factor))); }
/* 模板使用原生布局缩放，画布皮肤自行换算设计坐标。面板和工具条不参与。 */
.queue-dock :deep(.player-frame > :first-child:not(.layout-player)) {
  zoom: var(--mp-template-zoom, var(--mp-skin-factor));
  width: min(100%, calc(100% * var(--mp-skin-factor)));
  margin-inline: auto;
}
.queue-dock.desktop :deep(.player-frame > :first-child:not(.layout-player)) {
  width: min(100%, var(--mp-template-width));
}
.queue-dock.resizing { cursor: ew-resize; user-select: none; }
.queue-dock :deep(:is(.player-frame > :first-child:not(.layout-player), .layout-player [data-desktop-surface])) {
  &::before, &::after {
    content: '';
    position: absolute;
    z-index: 1001;
    top: 25%;
    height: 50%;
    width: 8px;
    pointer-events: auto;
    cursor: ew-resize;
  }
  &::before { left: 0; }
  &::after { right: 0; }
}
.queue-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 8px 0; font-size: 12px; }
.queue-controls button { padding: 4px 9px; font-size: 12px; }
.queue-controls span { color: var(--mp-dim); overflow-wrap: anywhere; }
.queue-dock.compact {
  --mp-layout-limit: calc(100dvh - 90px);
  position: static;
  display: grid;
  place-items: center;
  min-height: 0;
  padding: 14px clamp(12px, 3vw, 28px);
  background: transparent;
}
.compact > .player-frame {
  width: min(100%, calc(820px * max(1, var(--mp-skin-factor))));
  min-width: 0;
  display: flex;
  flex-direction: column-reverse;
  gap: var(--panel-gap, 16px);
  max-height: 100%;
}
.compact :deep(.feature-panel) {
  position: static;
  align-self: flex-end;
  flex-shrink: 1;
  max-height: 54dvh;
}
.compact :deep(.large-panel) { max-height: min(540px, 72dvh); }
.compact :deep(.player-frame > :first-child) { flex: none; }
.compact:not(.desktop) { --mp-anchor-y: .5; }
.compact:not(.desktop):has(.feature-panel) { --mp-layout-limit: 40dvh; }
.queue-dock:has(.layout-player) :deep(.feature-panel) { align-self: center; }
.queue-dock:not(.compact):has(.layout-player) :deep(.feature-panel) {
  max-height: min(54dvh, calc(100dvh - 100% - var(--panel-gap, 6px) - 42px));
}
.queue-dock.desktop {
  --mp-layout-limit: var(--desktop-max-height);
  position: absolute;
  inset: 0 auto auto 0;
  width: var(--desktop-width);
  height: var(--desktop-height);
  padding: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}
.desktop > .player-frame { gap: 6px; max-height: none; max-width: none; width: 100%; flex: none; }
.desktop :deep(.feature-panel) { max-height: min(400px, var(--desktop-panel-height)); }
.desktop :deep(.large-panel) { max-height: var(--desktop-panel-height); }
.desktop.panel-overlay :deep(.feature-panel) {
  position: absolute;
  bottom: 0;
  left: 50%;
  right: auto;
  transform: translateX(-50%);
}
.desktop :deep(.library-panel) { height: 456px; }
.desktop :deep(.fallback) { position: static; align-self: end; }
.desktop :deep(.mode-hint) { top: auto; bottom: 100%; z-index: 3; }
/* 工具条已显示错误，重试时保持皮肤和原生裁切区域等高。 */
.desktop :deep(.mp-error), .desktop :deep(.aqua > [role="alert"]) { display: none; }
</style>
