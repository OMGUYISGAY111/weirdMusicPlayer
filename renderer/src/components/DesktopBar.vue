<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import SkinScale from './SkinScale.vue'
import SkinCarousel from './SkinCarousel.vue'
import { useFeatures } from '@/features/context'
import { host } from '@/bridge/host'
import { useSettingsStore } from '@/stores/settings'

const props = defineProps<{ status: string; failed: boolean; loading: boolean }>()
const settings = useSettingsStore()
const { close: closeFeatures } = useFeatures()
const scaling = ref(false)
const panel = ref<HTMLDialogElement>()
const switching = ref(false)
const picker = ref<InstanceType<typeof SkinCarousel>>()

// 仅横拖期间开启，松手后若素材或窗口裁切还没就绪，在滑杆上继续提示。
const busy = ref(false)
watch([scaling, () => picker.value?.preparing, () => props.loading], ([open, preparing, loading], _, cleanup) => {
  if (!open) busy.value = false
  else if (preparing) busy.value = true
  else if (busy.value && !loading) {
    const frame = requestAnimationFrame(() => { busy.value = false })
    cleanup(() => cancelAnimationFrame(frame))
  }
}, { flush: 'post' })

watch(scaling, (open, _, cleanup) => {
  if (!open) return
  let frame = 0
  let distance = 0
  function dismiss() { panel.value?.close() }
  // 复杂皮肤加载期间可能积压移动消息，渲染前只消费最后一次累计位移。
  function preview() {
    frame = 0
    if (panel.value?.open && switching.value) picker.value?.desktopSlide(distance, false)
  }
  async function gesture(event: Event) {
    const { phase, dx } = (event as CustomEvent<{ phase: string; dx: number }>).detail
    if (!panel.value?.open) return
    if (phase === 'dismiss') return dismiss()
    if (phase === 'move') {
      switching.value = true
      distance = dx / window.devicePixelRatio
      if (!frame) frame = requestAnimationFrame(preview)
      return
    }
    cancelAnimationFrame(frame)
    frame = 0
    if (phase === 'commit') {
      switching.value = true
      await nextTick()
      if (!panel.value?.open || !switching.value) return
      picker.value?.desktopSlide(dx / window.devicePixelRatio, true)
    }
    switching.value = false
    await nextTick()
    panel.value?.querySelector('input')?.focus({ preventScroll: true })
  }
  window.addEventListener('desktop-skin-drag', gesture)
  window.addEventListener('blur', dismiss)
  cleanup(() => {
    cancelAnimationFrame(frame)
    switching.value = false
    window.removeEventListener('desktop-skin-drag', gesture)
    window.removeEventListener('blur', dismiss)
  })
})

async function openScale() {
  closeFeatures()
  scaling.value = true
  await nextTick()
  panel.value?.showModal()
}
</script>

<template>
  <div class="desktop-bar" :class="{ scaling }" data-desktop-surface role="group" aria-label="桌面播放器窗口">
    <div class="grip" title="按住拖动窗口" @mousedown.left.prevent="host.dragDesktopWindow()">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M5 3h.1M10 3h.1M5 8h.1M10 8h.1M5 13h.1M10 13h.1" stroke-width="2.6" />
      </svg>
      <span :class="{ failed }" :title="failed ? status : undefined" :role="failed ? 'alert' : undefined">{{ status }}</span>
    </div>
    <button type="button" class="mp-icon-btn" aria-label="皮肤缩放" aria-haspopup="dialog" :aria-expanded="scaling"
      :title="'皮肤缩放 · ' + settings.skinScale + '% · 在桌面空白处横拖换肤'" @click="openScale">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6M7 10h6m-3-3v6" />
      </svg>
    </button>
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
  <Teleport to="body">
    <dialog v-if="scaling" ref="panel" class="scale-panel" :class="{ switching }" data-desktop-dialog data-skin-preview data-align-toolbar
      :aria-label="switching ? '切换皮肤' : '皮肤缩放'" @keydown.stop @click.self="panel?.close()" @close="scaling = false">
      <SkinScale input-id="desktop-skin-scale">
        <span v-if="busy" class="skin-loading" role="status">加载皮肤中…</span>
        <span v-else class="switch-tip" title="按住桌面空白处左右拖动，松开选中皮肤">空白处横拖换肤</span>
        <button type="button" class="mp-icon-btn" aria-label="关闭皮肤缩放" title="关闭" @click="panel?.close()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </SkinScale>
      <SkinCarousel v-if="switching" ref="picker" desktop />
    </dialog>
  </Teleport>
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
/* 保留工具条的测量位置，避免按钮透过缩放面板。 */
.desktop-bar.scaling { opacity: 0; }
.grip { display: flex; align-items: center; gap: 6px; width: 142px; min-width: 0; height: 28px; cursor: move; }
.grip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grip .failed { color: var(--mp-danger); }
svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
button { width: 28px; height: 28px; flex: none; }
/* 由桌面窗口按打开前的工具条中心定位。 */
.scale-panel {
  position: fixed;
  inset: auto;
  margin: 0;
  width: min(800px, calc(100vw - 40px));
  padding: 0;
  border: 1px solid var(--mp-border);
  border-radius: 16px;
  background: color-mix(in srgb, var(--mp-panel) 66%, transparent);
  backdrop-filter: blur(2px);
  color: var(--mp-text);
}
.scale-panel:has(input[type=range]:active) {
  background: color-mix(in srgb, var(--mp-panel) 32%, transparent);
  text-shadow: 0 0 2px var(--mp-panel), 0 0 4px var(--mp-panel);
}
.scale-panel::backdrop { background: transparent; }
.scale-panel.switching { background: transparent; border-color: transparent; overflow: visible; backdrop-filter: none; }
.scale-panel.switching .skin-scale { visibility: hidden; }
.skin-loading {
  display: inline-flex; align-items: center; gap: 7px; font-size: 12px; white-space: nowrap;
  pointer-events: none; animation: show-loading 90ms step-end both;
}
.skin-loading::before {
  content: ""; width: 12px; height: 12px; border: 2px solid var(--mp-accent-soft);
  border-top-color: var(--mp-accent); border-right-color: var(--mp-accent); border-radius: 50%;
}
.switching .skin-loading {
  visibility: visible; position: fixed; z-index: 2;
  left: var(--picker-x, 50vw); top: var(--picker-y, 50vh); translate: -50% -50%;
  padding: 7px 12px; border-radius: 18px; background: var(--mp-panel);
  color: var(--mp-text); box-shadow: var(--mp-shadow-sm);
}
@keyframes show-loading { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) {
  .skin-loading::before { animation: mp-spin .75s linear infinite; }
}
.switch-tip { padding-left: 23px; font-size: 12px; background: url('./skin-editor/number-drag.svg') left center / 20px auto no-repeat; }
@media (max-width: 560px) { .switch-tip { display: none; } }
.scale-panel .skin-scale { padding: 6px 14px 6px 18px; }
.pin[aria-pressed=true] { background: var(--mp-accent-soft); color: var(--mp-accent); }
.quit:hover { color: var(--mp-danger); }
</style>
