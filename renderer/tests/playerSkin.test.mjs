import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope, nextTick, reactive, watch } from 'vue'
import { usePlayer } from '../src/skins/usePlayer.ts'

function mount(props) {
  const events = []
  const listeners = new Map()
  let state = {
    playing: true, currentTime: 16, duration: 60, volume: 0.75, muted: false,
    loading: false, error: null, buffered: [[0, 45]],
  }
  function update(patch, event = 'statechange') {
    state = { ...state, ...patch }
    listeners.get(event)?.()
  }
  const controller = {
    element: { ended: false },
    snapshot: () => state,
    capabilities: { seek: true, buffered: true },
    on(event, handler) {
      assert(!listeners.has(event))
      listeners.set(event, handler)
      return () => listeners.delete(event)
    },
    play: async () => update({ playing: true }),
    pause: () => update({ playing: false }),
    seek: currentTime => update({ currentTime }),
    setVolume: volume => update({ volume, muted: false }),
    setMuted: muted => update({ muted }),
    load: () => assert.fail('皮肤不能换源'),
    dispose: () => assert.fail('皮肤不能释放播放端'),
  }
  const scope = effectScope()
  const player = scope.run(() => usePlayer(controller, props, (...args) => events.push(args)))
  return { player, update, events, listeners, scope, controller }
}

test('常驻播放条在空队列时禁用播放，首次加载音源后沿用同一份订阅', () => {
  const props = reactive({ transport: true, src: '', canResume: false, title: '暂无播放内容' })
  const { player, update, events, scope } = mount(props)
  update({ playing: false, currentTime: 0, duration: 0 })
  assert.equal(player.canPlay, false)
  assert.equal(player.hasDuration, false)
  player.onPlayButton()
  assert.deepEqual(events, [])
  props.src = 'first.wav'
  props.title = '第一首歌'
  assert.equal(player.canPlay, true)
  assert.equal(player.displayTitle, '第一首歌')
  scope.stop()
})

test('界面订阅已有播放进度，更新元数据保留播放状态，卸载后取消所有订阅', () => {
  const props = reactive({ src: 'demo.wav', title: '' })
  const { player, update, events, listeners, scope } = mount(props)
  assert.equal(player.displayTitle, 'demo')
  assert.equal(player.currentTime, 16)
  props.title = '新标题'
  assert.equal(player.displayTitle, '新标题')
  assert.deepEqual(player.buffered, [[0, 45]])
  assert.equal(player.playing, true)
  update({ currentTime: 17 }, 'timeupdate')
  assert.equal(player.currentTime, 17)
  assert.deepEqual(events, [['timeupdate', 17, 60]])
  scope.stop()
  assert.equal(listeners.size, 0)
})

test('皮肤共用播放、进度、静音和音量边界，恢复队列由调用方处理', async () => {
  const props = reactive({ src: 'demo.wav', canResume: true })
  const { player, events, scope } = mount(props)
  player.onPlayButton()
  assert.equal(player.playing, false)
  await player.play()
  assert.equal(player.playing, true)
  player.seekTo(100)
  assert.equal(player.currentTime, 60)
  player.toggleMute()
  assert.equal(player.effectiveVolume, 0)
  player.toggleMute()
  assert.equal(player.effectiveVolume, 0.75)
  player.setVolume(-1)
  assert.equal(player.volume, 0)
  player.setVolume(1.5)
  assert.equal(player.volume, 1)
  props.src = ''
  player.onPlayButton()
  assert.deepEqual(events, [['resume']])
  scope.stop()
})

test('独立播放按音源识别切歌，忽略同一状态刷新和自然结束前的暂停', async () => {
  const props = reactive({ src: 'a.wav', title: '标题' })
  const { player, update, controller, scope } = mount(props)
  const phases = []
  scope.run(() => watch(() => player.phase, ({ track, status }) => phases.push([track, status]), { flush: 'sync' }))
  props.title = '更新标题'
  update({ currentTime: 17 })
  update({ loading: true })
  update({ loading: true })
  update({ loading: false })
  update({ playing: false }, 'pause')
  update({ playing: true }, 'play')
  controller.element.ended = true
  update({ playing: false }, 'pause')
  update({}, 'ended')
  props.src = 'b.wav'
  await nextTick()
  update({ error: '媒体失败' })
  update({}, 'error')
  assert.deepEqual(phases, [
    ['a.wav', 'buffering'], ['a.wav', 'playing'], ['a.wav', 'paused'], ['a.wav', 'playing'],
    ['a.wav', 'ended'], ['b.wav', 'idle'], ['b.wav', 'error'],
  ])
  scope.stop()
})
