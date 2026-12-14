import { computed, shallowReactive } from 'vue'

/** 以实际挂载的插槽为准。多个插槽申请同一个功能时，只有最早挂载的一个展示。 */
export function createLayout<K extends string>(entries: () => Partial<Record<K, { priority?: number }>>) {
  const slots = shallowReactive(new Map<symbol, K | 'more'>())

  function claim(id: K | 'more') {
    const token = Symbol()
    slots.set(token, id)
    const active = computed(() => {
      for (const [key, name] of slots) {
        if (name === id) return key === token
      }
      return false
    })
    return { active, release: () => slots.delete(token) }
  }

  const placed = computed(() => new Set(slots.values()))
  const overflow = computed(() => {
    const features = entries()
    return (Object.keys(features) as K[])
      .filter(id => features[id] && !placed.value.has(id))
      .sort((a, b) => (features[b]?.priority ?? 0) - (features[a]?.priority ?? 0))
  })
  const fallback = computed(() => overflow.value.length > 0 && !placed.value.has('more'))
  return { claim, overflow, fallback }
}
