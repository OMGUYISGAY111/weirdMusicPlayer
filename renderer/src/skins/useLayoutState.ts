import { computed, ref, watch } from 'vue'
import { componentPreference } from '@/stores/settings'
import { VISUALIZERS, type SkinLayout } from './layout'
import { ancestors } from './layoutGeometry'
import type { MediaSearchSource } from '@/bridge/host'
import type { SkinId } from './types'
import { createLocalState, localConfigs, type LocalState } from './localState'
import type { SkinPlayer } from './usePlayer'

export interface LayoutPlayerProps {
  sounds?: Record<string, string>
  skinId: SkinId
  layout: SkinLayout
  desktop?: boolean
  player: SkinPlayer
  editing?: boolean
  preview?: boolean
  editKey?: string
}

const effects = Object.keys(VISUALIZERS) as (keyof typeof VISUALIZERS)[]
// 状态属于布局实例。按容器键索引而非挂在 DOM 上，换页卸载子图层时仍保留。
export function useLayoutState(props: LayoutPlayerProps) {
  const locals = computed(() => {
    const map = new Map<string, LocalState>()
    for (const [scope, config] of localConfigs(props.layout)) {
      const saved = !props.editing && !props.preview && config.remember.length ? componentPreference(props.skinId, scope).read() : undefined
      map.set(scope, createLocalState(props.layout.items.filter(p => p.scope === scope), config, effects, saved))
    }
    // 通过图层树进入对应页面，避免编辑时多个页面重叠。导航按钮也预览其目的页。
    const focus = props.editing && props.layout.items.find(p => p.key === props.editKey)
    if (focus) {
      for (const p of [focus, ...ancestors(props.layout.items, focus)]) {
        const state = map.get(p.scope)!
        const jump = p.bindings?.OnClick?.find(a => a.startsWith('SetPage:'))
        if (p.page || jump) state.page = p.page ?? jump?.split(':')[1]
        if (p.detailWhen) state.details = p.detailWhen === 'open'
      }
    }
    return map
  })
  const local = (scope = 'window') => locals.value.get(scope)!
  watch(locals, (states, _, cleanup) => {
    if (props.editing || props.preview) return
    for (const [scope, { remember }] of localConfigs(props.layout)) {
      if (!remember.length) continue
      const state = states.get(scope)!
      const preference = componentPreference(props.skinId, scope)
      cleanup(watch(() => Object.fromEntries(remember.map(key => [key, state[key]])), preference.save, { flush: 'sync' }))
    }
  }, { immediate: true })
  function cycle(step: number, state = local()) {
    state.effect = effects[(effects.indexOf(state.effect) + step + effects.length) % effects.length]
  }

  const sites = ref<Record<string, MediaSearchSource | undefined>>({})
  watch(() => props.layout, () => { sites.value = {} })

  return { local, cycle, sites }
}
