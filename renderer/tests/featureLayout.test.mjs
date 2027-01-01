import test from 'node:test'
import assert from 'node:assert/strict'
import { ref } from 'vue'
import { createLayout } from '../src/features/layout.ts'

test('旧皮肤无需更新，新注册功能按优先级自动出现在更多中', () => {
  const entries = ref({ volume: {}, mode: {}, queue: {}, download: {} })
  const layout = createLayout(() => entries.value)
  const slots = ['mode', 'queue', 'volume', 'more'].map(name => layout.claim(name))
  assert.deepEqual(layout.overflow.value, ['download'])
  entries.value.speed = { priority: 20 }
  entries.value.lyrics = {}
  assert.deepEqual(layout.overflow.value, ['speed', 'download', 'lyrics'])
  assert.equal(layout.fallback.value, false)
  for (const slot of slots) slot.release()
  assert.deepEqual(layout.overflow.value, ['speed', 'volume', 'mode', 'queue', 'download', 'lyrics'])
  assert.equal(layout.fallback.value, true)
})

test('搜索随皮肤入口在播放条和更多之间切换，不影响独立播放器', () => {
  const queue = createLayout(() => ({ search: { size: 'large' }, queue: {} }))
  const standalone = createLayout(() => ({ volume: {} }))
  queue.claim('queue')
  queue.claim('more')
  assert.deepEqual(queue.overflow.value, ['search'])
  const search = queue.claim('search')
  assert.deepEqual(queue.overflow.value, [])
  search.release()
  assert.deepEqual(queue.overflow.value, ['search'])
  assert.deepEqual(standalone.overflow.value, ['volume'])
})

test('同功能多个入口同时展示，最后一个卸载后恢复公共入口', () => {
  const layout = createLayout(() => ({ volume: {} }))
  const first = layout.claim('volume')
  const second = layout.claim('volume')
  assert.equal(first.active.value, true)
  assert.equal(second.active.value, true)
  assert.deepEqual(layout.overflow.value, [])
  first.release()
  assert.equal(second.active.value, true)
  assert.equal(layout.fallback.value, false)
  second.release()
  assert.equal(layout.fallback.value, true)
  const more = layout.claim('more')
  assert.equal(layout.fallback.value, false)
  more.release()
  assert.equal(layout.fallback.value, true)
})

test('播放器之间独立，空菜单不生成公共入口', () => {
  const queue = createLayout(() => ({ volume: {}, queue: {} }))
  const standalone = createLayout(() => ({ volume: {} }))
  standalone.claim('volume')
  assert.equal(standalone.fallback.value, false)
  assert.deepEqual(standalone.overflow.value, [])
  assert.deepEqual(queue.overflow.value, ['volume', 'queue'])
  assert.equal(queue.fallback.value, true)
})

test('多个更多入口同时生效，释放最后一个才补兜底入口', () => {
  const layout = createLayout(() => ({ volume: {}, search: {} }))
  const first = layout.claim('more')
  const second = layout.claim('more')
  assert.equal(first.active.value, true)
  assert.equal(second.active.value, true)
  assert.deepEqual(layout.overflow.value, ['volume', 'search'])
  first.release()
  assert.equal(first.active.value, false)
  assert.equal(second.active.value, true)
  assert.equal(layout.fallback.value, false)
  second.release()
  assert.equal(layout.fallback.value, true)
})
