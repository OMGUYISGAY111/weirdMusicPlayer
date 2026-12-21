import { readFileSync } from 'node:fs'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinActions(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/轻触/skin.ini', import.meta.url), 'utf8')
  await page.evaluate('(' + setupEditor.toString() + ')(' + JSON.stringify(ini) + ', "轻触", "external:touch")')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('轻触旧步长、清空恢复、校验、撤销重做与参数排序', await run(editActions))
  if (process.argv.includes('--screenshots')) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/skin-actions.png', Buffer.from(data, 'base64'))
  }
  check('保存重开保留快进、模式、音量和跳转参数，未编辑的事件不变', await run(saveActions))
  const part = key => '.queue-dock [data-part="' + key + '"]'
  const click = async (key, suffix = '') => {
    const { cx, cy } = await page.box(part(key) + suffix)
    await page.clickAt(cx, cy)
  }
  await click('volume', ' input')
  check('播放本地 WAV', await run(start))
  const wheel = async (key, deltaY) => {
    const { cx: x, cy: y } = await page.box(part(key))
    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY })
    await run(async () => { await window.meter.tick(); return true })
  }
  await wheel('label.tip', 100)
  await wheel('label.tip', 100)
  check('暂停动作重复执行保持暂停，跳到起点', await run(() =>
    window.meter.store.state.status === 'paused' && window.meter.get('.queue-dock .mp-progress input').valueAsNumber === 0))
  await click('title')
  check('单击标题快进 30 秒、切到单曲循环和设置音量', await run(() => {
    const { get, store } = window.meter
    return store.state.mode === 'repeat-one' && get('.queue-dock .mp-progress input').valueAsNumber === 30 &&
      get('.queue-dock .mp-volume input').valueAsNumber === .35 && store.state.status === 'paused'
  }))
  await click('time')
  check('按总时长比例跳转', await run(() => window.meter.get('.queue-dock .mp-progress input').valueAsNumber === 20))
  await wheel('cover', -100)
  check('封面滚轮使用自定义音量步长', await run(async () => {
    await window.meter.tick()
    return window.meter.get('.queue-dock .mp-volume input').valueAsNumber === .45
  }))
  await click('label.tip')
  check('打开播放队列面板', await run(() => !!document.querySelector('.feature-panel .queue-panel')))
  await click('label.tip')
  check('再次打开同一面板不会关闭', await run(() => !!document.querySelector('.feature-panel .queue-panel')))
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape' })
  check('Esc 关闭并把焦点还给触发图层', await run(async () => {
    await window.meter.tick()
    return !document.querySelector('.feature-panel') && document.activeElement.dataset.part === 'label.tip'
  }))
  await wheel('title', -100)
  check('滚轮打开搜索面板', await run(() => !!document.querySelector('.feature-panel .player-search')))
  await wheel('title', 100)
  check('切换到歌单管理时只保留一个面板', await run(() =>
    !!document.querySelector('.feature-panel .library-panel') && !document.querySelector('.feature-panel .player-search')))
  await run(async () => { await window.meter.click('.library-panel [aria-label="关闭歌单管理"]'); return true })
  await wheel('label.tip', -100)
  await wheel('label.tip', -100)
  check('播放动作重复执行保持播放', await run(async () => {
    const { store, tick } = window.meter
    for (let i = 0; i < 50 && store.state.status !== 'playing'; i++) await tick()
    return store.state.status === 'playing'
  }))
}

async function editActions() {
  const { get, click, tick } = window.meter
  const field = window.meter.actionField = name => get('.interaction [name="' + name + '"]')
  const set = window.meter.setAction = async (name, value) => {
    const el = field(name)
    el.value = value
    if (el.value !== value) throw Error(name + ' 无选项 ' + value)
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await click('[data-layer="cover"]')
  await click('.interaction summary')
  if (field('OnWheelUp0Value').value !== '5' || field('OnClick').value !== 'ToggleGroup:info') throw Error('旧绑定')
  await set('OnWheelUp0Value', '10')
  await click('[data-layer="next"]')
  if (field('OnLongPress0Value').value !== '5') throw Error('默认秒数')
  await set('OnLongPress0Value', '10')
  await set('OnLongPress0Value', '')
  if (field('OnLongPress0Value').value !== '5') throw Error('清空恢复步长')
  await click('[data-layer="time"]')
  await set('OnClick', 'SeekTo')
  await set('OnClick0Value', '25')
  await set('OnClick0Unit', '%')
  await set('OnClick0Value', '101')
  if (!get('.layout-editor footer').innerText.includes('0–100%') || field('OnClick0Value').value !== '25') throw Error('越界未拒绝')
  await set('OnClick0Value', '40')
  await click('[data-layer="label.tip"]')
  await set('OnClick', 'OpenPanel')
  if ([...field('OnClick0Value').options].some(o => o.value === 'download')) throw Error('面板列表包含宿主动作')
  await set('OnClick0Value', 'queue')
  await set('OnWheelDown', 'Pause')
  await set('OnWheelDown1', 'SeekTo')
  await set('OnWheelUp', 'Play')
  await click('[data-layer="title"]')
  await set('OnWheelUp', 'OpenPanel')
  await set('OnWheelUp0Value', 'search')
  await set('OnWheelDown', 'OpenPanel')
  await set('OnWheelDown0Value', 'library')
  await set('OnClick', 'SeekForward')
  await set('OnClick0Value', '30')
  await click('.layout-editor .undo')
  if (field('OnClick0Value').value !== '5') throw Error('撤销')
  await click('.layout-editor .redo')
  await set('OnClick1', 'SetMode')
  await set('OnClick1Value', 'repeat-one')
  await set('OnClick2', 'SetVolume')
  await set('OnClick2Value', '35')
  await click('.interaction .step button')
  if (field('OnClick0Value').value !== 'repeat-one' || field('OnClick1Value').value !== '30') throw Error('排序丢失参数')
  await click('.layout-editor .undo')
  get('.inspect').scrollTop = 0
  return field('OnClick0Value').value === '30' && !get('.save-layout').disabled
}

async function saveActions() {
  const { get, click, tick, folder, settings, actionField } = window.meter
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="title"]')
  if (actionField('OnClick0Value').value !== '30' || actionField('OnClick1Value').value !== 'repeat-one' ||
    actionField('OnClick2Value').value !== '35') throw Error('参数未保存')
  await click('[data-layer="time"]')
  if (actionField('OnClick0Unit').value !== '%' || actionField('OnClick0Value').value !== '40') throw Error('单位未保存')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return folder.ini.includes('OnLongPress=SeekForward') && folder.ini.includes('OnWheelDown=VolumeDown') &&
    folder.ini.includes('OnDoubleClick=NextMode') && get('.queue-dock [data-part="title"]')
      .getAttribute('role') === 'button'
}

async function start() {
  const { get, tick } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = window.meter.store = usePlaylistStore()
  const list = store.create('动作')
  store.addTo(list, { id: 'tone', title: '试音', source: { kind: 'audio', file: createDemoTone(50) } })
  await store.playFrom(list, 'tone')
  for (let i = 0; i < 80 && store.state.status !== 'playing'; i++) await tick()
  if (store.state.status !== 'playing') throw Error('试音未开始')
  return !get('.queue-dock .mp-progress input').disabled
}
