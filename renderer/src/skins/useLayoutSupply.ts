import { computed, watch, type Ref } from 'vue'
import type { useFeatures } from '@/features/context'
import type { FeatureId } from '@/features/registry'
import { componentProviders, providedBy } from './components'
import { activeBindings, returnsToMain } from './interactions'
import type { Layer } from './LayoutLayer.vue'
import { ancestors } from './layoutGeometry'
import type { LayoutPlayerProps } from './useLayoutState'

// 只为本实例的可用图层申请占位，重算和卸载时释放旧占位。
export function useLayoutSupply(props: LayoutPlayerProps, features: Pick<ReturnType<typeof useFeatures>, 'entries' | 'supply'>,
  visible: Readonly<Ref<readonly Pick<Layer, 'item' | 'disabled' | 'bindings'>[]>>, clipped: Readonly<Ref<ReadonlySet<string>>>) {
  const providers = computed(() => componentProviders(features.entries()))
  watch(() => {
    if (props.editing || props.preview) return []
    const entries = features.entries()
    const checkReturn = !!entries.returnMain
    if (!checkReturn && !props.layout.items.some(p => p.component?.provides.length)) return []
    const active = new Set(visible.value.filter(p => !p.disabled && !clipped.value.has(p.item.key)).map(p => p.item.key))
    const ids = new Set<FeatureId>()
    for (const { item, bindings } of visible.value) {
      if (!active.has(item.key)) continue
      const home = checkReturn && returnsToMain(item.rows ? activeBindings(item, props.player) : bindings)
      if (!home && !item.parent) continue
      const path = ancestors(props.layout.items, item)
      if (!path.every(p => active.has(p.key))) continue
      if (home) ids.add('returnMain')
      const declared = path.find(p => p.component)?.component?.provides
      if (declared?.length) {
        for (const provider of providedBy(item, providers.value, declared)) ids.add(provider.id)
      }
    }
    return ids
  }, (ids, _, cleanup) => {
    const release = [...ids].map(id => features.supply(id))
    cleanup(() => release.forEach(fn => fn()))
  }, { immediate: true })
}
