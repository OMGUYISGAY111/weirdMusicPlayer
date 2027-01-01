<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { FeatureId } from '@/features/registry'
import { useFeatures } from '@/features/context'
import ButtonArtwork from '@/skins/ButtonArtwork.vue'
import { isButtonArt } from '@/skins/artwork'

const props = defineProps<{ name: FeatureId | 'more'; inMenu?: boolean; fallback?: boolean; customClick?: boolean }>()
const icon = computed(() => !props.inMenu && isButtonArt(props.name) ? props.name : undefined)
const { player, entries, claim, overflow, panel, trigger, toggle, close } = useFeatures()
const button = ref<HTMLButtonElement>()
const feature = computed(() => props.name === 'more' ? undefined : entries()[props.name])
const placement = shallowRef<ReturnType<typeof claim>>()
watch(() => [props.name, props.inMenu, props.fallback || props.customClick] as const, ([name, inMenu, fallback], _, cleanup) => {
  // 单击改作其他用途时，原功能仍要在菜单中可用。
  placement.value = inMenu || fallback ? undefined : claim(name)
  if (placement.value) cleanup(placement.value.release)
}, { immediate: true })
const active = computed(() => placement.value?.active.value ?? true)
watch(() => active.value && feature.value, item => {
  if (item) item.onShow?.()
}, { immediate: true })

const hint = ref('')
let timer: number | undefined
onBeforeUnmount(() => window.clearTimeout(timer))

function activate(event: MouseEvent) {
  const item = feature.value
  if (item?.disabled) return
  if (props.name === 'more' || (item && 'panel' in item)) return toggle(props.name, event)
  if (!item || !('run' in item)) return
  if (item.closeOnRun) close(true)
  const message = item.run(player)
  if (!props.inMenu && typeof message === 'string') {
    hint.value = message
    window.clearTimeout(timer)
    timer = window.setTimeout(() => { hint.value = '' }, 1200)
  }
}
</script>

<template>
  <template v-if="active">
    <button
      v-if="name === 'more' && (customClick || overflow.length)"
      ref="button" type="button" class="mp-icon-btn feature-btn more-btn"
      :aria-haspopup="customClick ? undefined : 'dialog'" :aria-expanded="customClick ? undefined : panel === name && trigger === button"
      aria-label="更多操作" title="更多操作" @click="activate"
    >
      <ButtonArtwork name="more">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle v-for="x in [5, 12, 19]" :key="x" :cx="x" cy="12" r="1.7" fill="currentColor" />
        </svg>
      </ButtonArtwork>
    </button>
    <slot v-else-if="feature" :feature="feature" :activate="activate" :player="player">
      <template v-if="'control' in feature">
        <span v-if="inMenu" class="control-label">{{ feature.label }}</span>
        <component :is="feature.control" :player="player" :in-menu="!!inMenu" />
      </template>
      <button
        v-else ref="button" type="button" :data-feature="name"
        :class="inMenu ? 'more-item' : ['mp-icon-btn', 'feature-btn', name + '-btn']"
        :aria-haspopup="!customClick && 'panel' in feature ? 'dialog' : undefined"
        :aria-expanded="!customClick && 'panel' in feature ? panel === name && trigger === button : undefined"
        :aria-label="feature.title || feature.label"
        :title="feature.title || feature.label"
        :disabled="feature.disabled" @click="activate"
      >
        <ButtonArtwork :name="icon">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path v-for="(path, index) in feature.paths" :key="index" :d="path" />
            </g>
          </svg>
        </ButtonArtwork>
        <span v-if="inMenu" class="more-text">
          <strong>{{ feature.label }}</strong>
          <small v-if="feature.hint">{{ feature.hint }}</small>
        </span>
        <span v-else-if="hint" class="mode-hint" role="status">{{ hint }}</span>
      </button>
      <p v-if="inMenu && feature.result" class="more-result" :class="feature.result.ok ? 'ok' : 'error'" role="status">
        <strong>{{ feature.result.text }}</strong>
        <span>{{ feature.result.detail }}</span>
      </p>
    </slot>
  </template>
</template>

<style scoped>
.feature-btn { position: relative; flex: none; }
.feature-btn[aria-expanded=true] { background: var(--mp-accent-soft); color: var(--mp-accent); }
.control-label { font-size: 12.5px; padding: 0 8px; }
.mode-hint {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--mp-text);
  color: var(--mp-bg);
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: var(--mp-shadow-sm);
}

.more-item {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  width: 100%;
  padding: 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-text);
  text-align: left;
  cursor: pointer;
}

.more-item:hover:not(:disabled) {
  background: var(--mp-hover);
  border-color: transparent;
  transform: none;
}

.more-item:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  transform: none;
}

.more-item svg { flex: none; color: var(--mp-accent); }

.more-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.more-text strong {
  font-size: 12.5px;
  font-weight: 600;
}

.more-text small {
  font-size: 11px;
  line-height: 1.4;
  color: var(--mp-dim);
  overflow-wrap: anywhere;
}

.more-result {
  margin: 2px 6px 4px;
  display: grid;
  gap: 2px;
  font-size: 11px;
  line-height: 1.45;
}

.more-result strong {
  font-size: 11.5px;
}

.more-result span {
  color: var(--mp-dim);
  overflow-wrap: anywhere;
}

.more-result.ok strong {
  color: var(--mp-ok);
}

.more-result.error strong {
  color: var(--mp-danger);
}
</style>
