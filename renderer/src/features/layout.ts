import { computed, shallowReactive } from 'vue'

/** 以实际挂载的插槽为准。普通功能只显示第一个插槽，「更多」允许多个入口共用菜单。 */
export function createLayout<K extends string>(entries: () => Partial<Record<K, { priority?: number }>>) {
  const slots = shallowReactive(new Map<symbol, K | 'more'>())

  function claim(id: K | 'more') {
    const token = Symbol()
    slots.set(token, id)
    const active = computed(() => {
      if (id === 'more') return slots.has(token)
      for (const [key, name] of slots) {
        if (name === id) return key === token
      }
      return false
    })
    return { active, release: () => slots.delete(token) }
  }

  // 自定义组件只参与「更多」去重，不争抢原生控件的显示位置。
  const provided = shallowReactive(new Map<symbol, K>())
  function supply(id: K) {
    const token = Symbol()
    provided.set(token, id)
    return () => provided.delete(token)
  }
  const placed = computed(() => new Set([...slots.values(), ...provided.values()]))
  const overflow = computed(() => {
    const features = entries()
    return (Object.keys(features) as K[])
      .filter(id => features[id] && !placed.value.has(id))
      .sort((a, b) => (features[b]?.priority ?? 0) - (features[a]?.priority ?? 0))
  })
  const fallback = computed(() => overflow.value.length > 0 && !placed.value.has('more'))
  return { claim, supply, overflow, fallback }
}
