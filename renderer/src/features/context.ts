import { inject, provide, ref, type InjectionKey } from 'vue'
import type { SkinPlayer } from '../skins/usePlayer'
import type { FeatureId, FeatureMap } from './registry'
import { createLayout } from './layout.ts'

function createContext(player: SkinPlayer, entries: () => FeatureMap) {
  const layout = createLayout<FeatureId>(entries)
  const panel = ref<FeatureId | 'more' | null>(null)
  const trigger = ref<HTMLElement | null>(null)

  function close(restoreFocus = false) {
    panel.value = null
    if (restoreFocus) trigger.value?.focus()
    trigger.value = null
  }

  function openPanel(id: FeatureId | 'more', source: HTMLElement) {
    if (id !== 'more') {
      const entry = entries()[id]
      if (!entry || !('panel' in entry) || entry.disabled) return
    }
    // 从菜单进入子面板时保留原来的入口，Esc 后焦点仍有落点。
    if (!source.closest('.feature-panel')) trigger.value = source
    panel.value = id
  }

  function toggle(id: FeatureId | 'more', event: MouseEvent) {
    if (panel.value === id && (id !== 'more' || trigger.value === event.currentTarget)) return close(true)
    openPanel(id, event.currentTarget as HTMLElement)
  }

  return { player, entries, ...layout, panel, trigger, openPanel, toggle, close }
}

const key: InjectionKey<ReturnType<typeof createContext>> = Symbol('player-features')

export function provideFeatures(player: SkinPlayer, entries: () => FeatureMap) {
  const features = createContext(player, entries)
  provide(key, features)
  return features
}

export function useFeatures() {
  const features = inject(key)
  if (!features) throw new Error('功能插槽需要在 AudioPlayer 内使用')
  return features
}
