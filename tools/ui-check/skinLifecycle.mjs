import { readFileSync } from 'node:fs'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinLifecycle(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/事件/skin.ini', import.meta.url), 'utf8')
  await page.evaluate('(' + setupEditor.toString() + ')(' + JSON.stringify(ini) + ', "事件", "external:events")')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  const click = async key => {
    const { cx, cy } = await page.box('.queue-dock [data-part="' + key + '"]')
    await page.clickAt(cx, cy)
  }
  check('画布七类事件仅允许视觉动作，修改秒数、撤销、重做、保存重开', await run(edit))
  await click('progress')
  check('本地 WAV 播放时显示歌手，计时结束收起', await run(start))
  await click('label.pause')
  await click('label.pause')
  check('独立暂停键重复点击仍暂停，暂停提示亮起', await run(async () => {
    const { store, audio, until, shown } = window.meter
    await until(() => shown('label.paused'))
    window.meter.position = audio.currentTime
    return store.state.status === 'paused' && audio.paused
  }))
  await click('label.skip')
  check('独立快进键将实际媒体位置前移 30 秒', await run(() =>
    Math.abs(window.meter.audio.currentTime - window.meter.position - 30) < .2))
  await click('label.start')
  await click('label.start')
  check('独立播放键恢复播放并关闭暂停提示', await run(async () => {
    const { store, audio, until, shown } = window.meter
    await until(() => !shown('label.paused'))
    return !audio.paused && store.state.status === 'playing'
  }))
  check('模拟媒体等待和恢复，指示灯点亮再熄灭', await run(async () => {
    const { audio, until, shown, store } = window.meter
    audio.dispatchEvent(new Event('waiting'))
    audio.dispatchEvent(new Event('waiting'))
    await until(() => shown('shape.lamp'))
    if (store.state.status !== 'buffering') return false
    audio.dispatchEvent(new Event('playing'))
    await until(() => !shown('shape.lamp'))
    return store.state.status === 'playing'
  }))
  check('实际播完自动切歌，同时显示结束提示和新歌手，无暂停误报', await run(async () => {
    const { audio, until, shown, store } = window.meter
    audio.currentTime = audio.duration - .3
    await until(() => store.state.currentId === 'b' && store.state.status === 'playing')
    return shown('label.finished') && shown('artist') && !shown('label.paused')
  }))
  check('连续切歌延长显示时间，旧计时到期不收起新信息', await run(async () => {
    const { wait, store, shown } = window.meter
    await wait(650)
    await store.play('a')
    await wait(650)
    return shown('artist')
  }))
  await click('title')
  await click('title')
  check('手动收起再展开取消自动收起', await run(async () => {
    const { wait, shown } = window.meter
    await wait(1100)
    return shown('artist')
  }))
  check('切歌后换肤再切回不回放旧事件', await run(async () => {
    const { store, settings, tick, shown } = window.meter
    await store.play('b')
    settings.selectSkin('default')
    await tick()
    settings.selectSkin('external:events')
    await tick()
    return !shown('artist') && !shown('label.finished')
  }))
  await click('title')
  check('旧皮肤的延迟动作不影响新实例', await run(async () => {
    const { wait, shown } = window.meter
    await wait(1200)
    return shown('artist')
  }))
  check('无法解码的本地文件触发失败提示', await run(async () => {
    const { store, until, shown } = window.meter
    await store.play('bad')
    await until(() => shown('label.failed') && !shown('shape.lamp'))
    return store.state.status === 'error'
  }))
}

async function edit() {
  const { click, get, tick, settings, folder } = window.meter
  await click('[data-layer="window"]')
  const field = key => get('.lifecycle [name="' + key + '"]')
  const set = async (key, value) => {
    const el = field(key)
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  if (document.querySelectorAll('.lifecycle select').length !== 7 ||
    Array.from(field('OnPlay').options).some(o => o.value && !o.value.includes('Group:'))) throw Error('视觉动作范围')
  await set('OnTrackChange', 'OpenGroup:info')
  await set('OnTrackChange', 'ShowGroup:info')
  await set('OnTrackChangeSeconds', '1')
  await click('.layout-editor .undo')
  if (field('OnTrackChangeSeconds').value !== '3') throw Error('撤销')
  await click('.layout-editor .redo')
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="window"]')
  if (field('OnTrackChangeSeconds').value !== '1') throw Error('秒数未保存')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return folder.ini.includes('OnClick=SeekForward:30') && folder.ini.includes('OnTrackChange=ShowGroup:info:1')
}

async function start() {
  const { tick } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = window.meter.store = usePlaylistStore()
  const list = store.create('事件')
  const shown = window.meter.shown = key => !!document.querySelector('.queue-dock [data-part="' + key + '"]')
  window.meter.wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = window.meter.until = async condition => {
    for (let i = 0; i < 125; i++) {
      await tick()
      if (condition()) return
    }
    throw Error(condition.toString() + ' / ' + store.state.status + ' / ' + store.state.currentId + ' / ' + store.state.error)
  }
  for (const id of ['a', 'b', 'bad']) store.addTo(list, {
    id, title: '试音 ' + id, artist: '歌手 ' + id,
    source: { kind: 'audio', file: id === 'bad' ? new File(['invalid'], 'bad.wav') : createDemoTone(50) },
  })
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () { window.meter.audio = this; return play.call(this) }
  try { await store.playFrom(list, 'a') } finally { HTMLMediaElement.prototype.play = play }
  await until(() => store.state.status === 'playing' && shown('artist'))
  await until(() => !shown('artist'))
  return !shown('shape.lamp') && !shown('label.paused')
}
