import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, shallowRef, watch } from 'vue'
import { createPlaylist } from '../src/playlist/playlist.ts'
import { connectPlaylistPlayback, createQueuePlayback } from '../src/playlist/playbackAdapter.ts'
import { createMediaElementController } from '../src/playback/mediaElementController.ts'
import { usePlayer } from '../src/skins/usePlayer.ts'

const flush = () => new Promise(resolve => setImmediate(resolve))

// 只替换浏览器的 Audio。失败、命令、队列和皮肤订阅都走生产实现。
class TestAudio extends EventTarget {
  src = ''
  currentTime = 0
  duration = 0
  buffered = { length: 0 }
  attempts = 0
  reject = false
  load() {
    this.currentTime = 0
    this.duration = this.src ? 120 : 0
    if (this.src) this.dispatchEvent(new Event('loadedmetadata'))
  }
  async play() {
    this.attempts++
    if (this.reject) throw new Error('播放失败')
    this.dispatchEvent(new Event('play'))
  }
  pause() { this.dispatchEvent(new Event('pause')) }
  removeAttribute(name) { if (name === 'src') this.src = '' }
  remove() {}
}

function mount(t, resolve = async item => ({ url: item.source.url })) {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const original = globalThis.Audio
  globalThis.Audio = TestAudio
  const controller = createMediaElementController()
  const queue = createPlaylist(resolve)
  const state = shallowRef(queue.snapshot())
  const off = queue.subscribe(value => { state.value = value })
  const disconnect = connectPlaylistPlayback(queue, controller)
  const scope = effectScope()
  t.after(() => {
    scope.stop()
    off()
    disconnect()
    queue.dispose()
    controller.dispose()
    if (original === undefined) delete globalThis.Audio
    else globalThis.Audio = original
  })
  const playback = createQueuePlayback(queue, () => state.value)
  const player = scope.run(() => usePlayer(controller, {
    playback, get src() { return state.value.source?.url },
  }, () => {}))
  for (const id of ['a', 'b']) queue.add({ id, title: id, source: { kind: 'audio', url: id + '.mp3' } })
  return { player, queue, controller, audio: controller.element }
}

test('一次播放拒绝只排一次重试，重复媒体错误不消耗下一档', async t => {
  const { queue, audio } = mount(t)
  const delays = []
  queue.subscribe(s => { if (s.autoRetryIn) delays.push(s.autoRetryIn) })
  audio.reject = true
  await queue.play()
  assert.deepEqual(delays, [5])
  audio.dispatchEvent(new Event('error'))
  assert.deepEqual(delays, [5])
  for (const [seconds, next] of [[5, 10], [10, 20], [20, 0]]) {
    t.mock.timers.tick(seconds * 1000)
    await flush()
    assert.equal(queue.snapshot().autoRetryIn, next)
  }
  assert.equal(audio.attempts, 4)
})

test('主动暂停后迟到的媒体错误不会重播，手动继续才刷新失效音源', async t => {
  let resolves = 0
  const { queue, player, audio } = mount(t, async () => ({ url: 'track-' + ++resolves }))
  await player.play()
  player.seekTo(37)
  await player.toggle()
  assert.equal(queue.snapshot().status, 'paused')

  audio.currentTime = 0 // 失效的媒体可能已无法提供原来的时间
  audio.dispatchEvent(new Event('error'))
  audio.dispatchEvent(new Event('error'))
  assert.equal(queue.snapshot().status, 'paused')
  assert.equal(queue.snapshot().autoRetryIn, 0)
  assert.equal(player.errorMessage, '')
  assert.equal(player.currentTime, 37)
  t.mock.timers.tick(60000)
  await flush()
  assert.equal(queue.snapshot().status, 'paused')
  assert.equal(resolves, 1)
  assert.equal(audio.attempts, 1)

  await player.toggle()
  assert.equal(audio.src, 'track-2')
  assert.equal(player.currentTime, 37)
  assert.equal(player.playing, true)
  audio.dispatchEvent(new Event('error'))
  assert.equal(queue.snapshot().autoRetryIn, 5)
})

test('暂停中失效的音源不会影响新歌，切歌从头开始且仍可自动重试', async t => {
  const { queue, player, audio } = mount(t)
  await queue.play('a')
  player.seekTo(42)
  player.pause()
  audio.dispatchEvent(new Event('error'))
  await queue.play('b')
  assert.equal(audio.src, 'b.mp3')
  assert.equal(audio.currentTime, 0)
  audio.dispatchEvent(new Event('error'))
  assert.equal(queue.snapshot().autoRetryIn, 5)
  t.mock.timers.tick(5000)
  await flush()
  assert.equal(queue.snapshot().currentId, 'b')
  assert.equal(queue.snapshot().status, 'playing')
  assert.equal(audio.attempts, 3)
})

test('底部键重试经队列重新解析，恢复进度并取消原倒计时', async t => {
  let resolves = 0
  const { queue, audio, player } = mount(t, async () => ({ url: 'track-' + ++resolves }))
  await queue.play()
  player.seekTo(37)
  audio.dispatchEvent(new Event('error'))
  assert.equal(queue.snapshot().autoRetryIn, 5)
  await player.onPlayButton()
  await flush()
  assert.equal(queue.snapshot().status, 'playing')
  assert.equal(player.playing, true)
  assert.equal(player.errorMessage, '')
  assert.equal(audio.src, 'track-2')
  assert.equal(audio.currentTime, 37)
  assert.equal(queue.snapshot().autoRetryIn, 0)
  t.mock.timers.tick(60000)
  await flush()
  assert.equal(audio.attempts, 2)
})

test('切歌解析中立即清掉旧媒体、进度和缓冲，禁用拖动，暂停能取消解析', async t => {
  const pending = Promise.withResolvers()
  const { queue, audio, player, controller } = mount(t, item => item.id === 'a' ? Promise.resolve({ url: 'a' }) : pending.promise)
  await queue.play('a')
  audio.buffered = { length: 1, start: () => 0, end: () => 98 }
  audio.currentTime = 80
  audio.dispatchEvent(new Event('timeupdate'))
  assert.equal(player.currentTime, 80)
  const changing = queue.play('b')
  assert.equal(queue.snapshot().status, 'resolving')
  assert.equal(player.currentTime, 0)
  assert.equal(player.duration, 0)
  assert.equal(player.hasDuration, false)
  assert.deepEqual(player.buffered, [])
  assert.equal(controller.snapshot().currentTime, 0)
  assert.equal(audio.src, '')
  player.seekTo(55)
  assert.equal(audio.currentTime, 0)
  assert.equal(player.loading, true)
  assert.equal(player.canPause, true)
  player.toggle()
  pending.resolve({ url: 'b' })
  await changing
  assert.equal(queue.snapshot().status, 'paused')
  assert.equal(audio.attempts, 1)
  await player.play()
  assert.equal(audio.src, 'b')
  assert.equal(player.playing, true)
})

test('移除、清空、替换队列和卸载都会中止未完成的解析，不触发重试', async t => {
  for (const action of ['remove', 'clear', 'replace', 'dispose']) {
    await t.test(action, async t => {
      let current
      const { queue, audio } = mount(t, (item, signal) => {
        current = signal
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
      })
      queue.remove('b')
      const pending = queue.play('a')
      assert.equal(current.aborted, false)
      if (action === 'remove') queue.remove('a')
      else if (action === 'replace') queue.replace({ ...queue.snapshot(), items: [], currentId: null, history: [] })
      else queue[action]()
      assert.equal(current.aborted, true)
      await pending
      assert.equal(queue.snapshot().autoRetryIn, 0)
      assert.equal(audio.attempts, 0)
    })
  }
})

test('没有可用音源时底部键仍能重试，暂停后继续复用当前音源', async t => {
  let resolves = 0
  const { queue, audio, player } = mount(t, async () => {
    if (++resolves === 1) throw new Error('解析失败')
    return { url: 'new' }
  })
  await queue.play()
  assert.equal(player.canPlay, true)
  await player.play()
  assert.equal(queue.snapshot().status, 'playing')
  player.pause()
  assert.equal(queue.snapshot().status, 'paused')
  audio.reject = true
  await player.play()
  assert.equal(queue.snapshot().autoRetryIn, 5)
  audio.reject = false
  await player.play()
  assert.equal(queue.snapshot().status, 'playing')
  assert.equal(queue.snapshot().autoRetryIn, 0)
  assert.equal(resolves, 3)
})

test('自动重试正在解析时手动切歌，新歌从 5 秒开始，旧结果不能覆盖', async t => {
  const pending = Promise.withResolvers()
  let calls = 0
  const { queue, audio } = mount(t, async item => {
    if (item.id === 'a' && ++calls === 2) return pending.promise
    throw new Error(item.id + ' 解析失败')
  })
  await queue.play('a')
  t.mock.timers.tick(5000)
  assert.equal(queue.snapshot().status, 'resolving')
  await queue.play('b')
  pending.resolve({ url: 'a' })
  await flush()
  assert.equal(queue.snapshot().error, 'b 解析失败')
  assert.equal(queue.snapshot().autoRetryIn, 5)
  assert.equal(audio.attempts, 0)
})

test('同一请求既发 error 又拒绝 Promise，保留第一次通知和一次倒计时', async t => {
  const { queue, controller } = mount(t)
  controller.play = async () => {
    controller.element.dispatchEvent(new Event('error'))
    throw new Error('迟到的拒绝')
  }
  await queue.play()
  assert.equal(queue.snapshot().error, '音频加载失败')
  assert.equal(queue.snapshot().autoRetryIn, 5)
})

test('取消失败倒计时再继续，会重新解析并回到原进度', async t => {
  let resolves = 0
  const { queue, audio, player } = mount(t, async () => ({ url: 'track-' + ++resolves }))
  await player.play()
  player.seekTo(44)
  audio.dispatchEvent(new Event('error'))
  player.pause()
  t.mock.timers.tick(30000)
  assert.equal(audio.attempts, 1)
  assert.equal(player.errorMessage, '')
  assert.equal(queue.snapshot().status, 'paused')
  await player.play()
  assert.equal(audio.src, 'track-2')
  assert.equal(player.currentTime, 44)
  assert.equal(player.playing, true)
})

test('缓冲中媒体失败直接进入错误状态，不产生中间暂停', async t => {
  const { audio, player } = mount(t)
  await player.play()
  const statuses = []
  const stop = watch(() => player.phase.status, status => statuses.push(status), { flush: 'sync' })
  audio.dispatchEvent(new Event('waiting'))
  audio.dispatchEvent(new Event('waiting'))
  audio.dispatchEvent(new Event('error'))
  t.mock.timers.tick(2000)
  stop()
  assert.deepEqual(statuses, ['buffering', 'error'])
})
