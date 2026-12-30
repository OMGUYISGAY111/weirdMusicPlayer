<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRefs, watch } from 'vue'
import { createHostMediaController } from '@/playback/hostMediaController'
import { usePlayer, type PlayerEvents, type PlayerProps } from '@/skins/usePlayer'
import { useSettingsStore } from '@/stores/settings'
import { useSkinCatalog } from '@/skins/catalog'
import SkinView from '@/skins/SkinView.vue'
import { MAIN_SKIN, type SkinId } from '@/skins/types'
import { provideFeatures } from '@/features/context'
import { playerFeatures } from '@/features/registry'
import type { QueueFeatures } from '@/features/queueFeatures'
import FeatureSlot from './FeatureSlot.vue'
import FeaturePanel from './FeaturePanel.vue'

const props = defineProps<PlayerProps & { skin?: SkinId; queueFeatures?: QueueFeatures }>()
const catalog = useSkinCatalog()
const settings = useSettingsStore()
const skinView = ref<InstanceType<typeof SkinView>>()
const activeSkin = computed(() => catalog.resolveSkin(props.skin))
const emit = defineEmits<PlayerEvents>()
const controller = props.controller ?? createHostMediaController(props.defaultVolume)
const player = usePlayer(controller, props, emit)
const entries = computed(() => {
  const skin = activeSkin.value
  const child = skin.kind === 'external' && skin.family && skin.family.root !== skin.id && settings.activeSkin.id === skin.id
  return playerFeatures(props.queueFeatures, child ? () => settings.switchSkin(MAIN_SKIN) : undefined)
})
const { fallback, close } = provideFeatures(player, () => entries.value)
watch([activeSkin, entries], () => close())

// 只给独立播放器换源。队列的音源和控制器生命周期由 QueuePlayer 管理。
if (!props.controller) {
  watch([() => props.file, () => props.src], () => {
    controller.load({ file: props.file, url: props.src })
  }, { immediate: true })
  onBeforeUnmount(() => controller.dispose())
}

const { playing, currentTime, duration, volume, muted, loading } = toRefs(player)
const { play, pause, toggle, seekTo, setVolume, toggleMute } = player
defineExpose({
  play,
  pause,
  toggle,
  seekTo,
  setVolume,
  toggleMute,
  controller,
  // 只读状态，方便宿主页面观察
  playing,
  currentTime,
  duration,
  volume,
  muted,
  loading,
})
</script>

<template>
  <div class="player-frame">
    <SkinView ref="skinView" :css-enabled="settings.skinCss" :desktop="settings.desktop" :skin="activeSkin" :player="player">
      <template v-if="$slots.mode" #mode><slot name="mode" /></template>
      <template v-if="$slots.actions" #actions><slot name="actions" /></template>
    </SkinView>
    <div v-if="fallback" class="fallback" data-desktop-surface>
      <FeatureSlot name="more" fallback />
    </div>
    <slot name="window" :loading="skinView?.loadingArtwork" />
    <FeaturePanel />
  </div>
</template>

<style scoped>
.player-frame { position: relative; }
.fallback {
  position: absolute;
  bottom: 100%;
  right: 0;
  background: var(--mp-panel);
  border-radius: 50%;
  box-shadow: var(--mp-shadow-sm);
}
.player-frame:has(.fallback) { --panel-gap: 42px; }
</style>
