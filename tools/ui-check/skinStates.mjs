import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinStates(page, check) {
  const read = file => readFileSync(new URL('../../examples/skins/状态唱机/' + file, import.meta.url))
  const sample = { css: read('skin.css').toString(), images: {}, assets: {} }
  for (let n = 1; n <= 6; n++) {
    const key = 'art-' + n, png = read(key + '.png')
    sample.assets[key] = 'skin://images/' + createHash('sha256').update(png).digest('hex')
    sample.images[key] = 'data:image/png;base64,' + png.toString('base64')
  }
  // 在示例副本上叠加旧播放角度、音量绑定、条件和 CSS，核对来源与实际绘制。
  const probe = `
[Shape.probe]
Width=8
Height=8
Rotation=5
PlayingRotation=10
Bind=Volume
RotationFrom=0
RotationTo=20
State1When=Playing
State1Rotation=30
State1Opacity=0.6
`
  sample.css += `
[data-part="shape.probe"] { animation: tilt 1s linear infinite; }
@keyframes tilt { from { transform: rotate(4deg); opacity: 0.5; } to { transform: rotate(4deg); opacity: 0.5; } }
`
  const args = [read('skin.ini').toString() + probe, '状态唱机', 'external:state-deck', sample]
  await page.evaluate('(' + setupEditor.toString() + ')(...' + JSON.stringify(args) + ')')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('模拟三档音量，静音和错误同时命中，按属性优先并恢复', await run(volume))
  check('解析、缓冲和错误指示灯，预览 CSS 动画', await run(lights))
  check('唱臂落下、中途暂停复位，模拟值与实际角度一致', await run(arm))
  if (process.argv.includes('--screenshots')) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync('artifacts/ui-check/state-deck.png', Buffer.from(data, 'base64'))
  }
  check('播放角度、条件、音量绑定与 CSS 动画的覆盖、叠加和实际合成值', await run(async () => {
    const { open, wait, get, part } = window.meter
    await open('shape.probe')
    await wait(300)
    const text = get('.states .result').innerText
    if (!['基础 5° → 播放 10° → 条件 30°', '有效音量绑定 16°', '当前合成角度 50°', '当前内外层不透明度 30%'].every(s => text.includes(s))) throw Error(text)
    return part('shape.probe').style.transform === 'rotate(46deg)'
  }))
  check('新增条件、禁用手势、撤销重做、保存重开', await run(edit))
  const click = async key => {
    const { cx, cy } = await page.box('.queue-dock [data-part="' + key + '"]')
    await page.clickAt(cx, cy)
  }
  await click('mute')
  check('正式静音按钮保留内核操作，状态禁用原生按钮', await run(async () => {
    const { dock, tick, folder } = window.meter
    await tick()
    return dock('label.state').style.left !== '' && dock('label.state').style.opacity === '0.45' &&
      dock('mute').querySelector('img')?.src === folder.images['art-3'] &&
      dock('more').querySelector('.visual').inert && dock('label.state').tabIndex === -1
  }))
  await click('more')
  await click('label.state')
  check('禁用后不能打开面板或执行手势', await run(() => !document.querySelector('.feature-panel') &&
    window.meter.dock('mute').querySelector('button').title === '取消静音'))
  await click('mute')
  await click('label.state')
  check('解除条件后手势和按钮恢复', await run(async () => {
    await window.meter.tick()
    return window.meter.dock('mute').querySelector('button').title === '取消静音'
  }))
  check('本地 WAV 实际开始和暂停时切换唱臂与指示灯', await run(play))
}

async function volume() {
  const m = window.meter
  const { get, tick, click, folder } = m
  const part = m.part = key => get('.design .piece[data-part="' + key + '"]')
  m.dock = key => get('.queue-dock .piece[data-part="' + key + '"]')
  m.wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const open = m.open = async key => {
    await click('[data-layer="' + key + '"]')
    if (!get('.states').open) await click('.states summary')
    await tick()
  }
  const set = m.stateSet = async (key, value) => {
    const field = get('.states [name="' + key + '"]')
    field.value = value
    field.dispatchEvent(new Event(field.type === 'range' ? 'input' : 'change', { bubbles: true }))
    await tick()
  }
  await open('mute')
  const verify = (index, opacity = 1) => {
    if (part('mute').querySelector('img')?.src !== folder.images['art-' + index] ||
      Number(part('mute').style.opacity) !== opacity) throw Error('状态图 ' + index + ' / ' + get('.states .result').innerText)
  }
  verify(1)
  await set('stateVolume', '25')
  verify(2)
  await set('stateVolume', '0')
  verify(3, .6)
  await set('stateVolume', '80')
  await click('[aria-label="模拟静音"]')
  verify(3, .6)
  await set('previewStatus', 'error')
  verify(4)
  if (!get('.states .result').innerText.includes('被第 1 条覆盖')) throw Error('缺少来源')
  await click('.states .toggle-gallery')
  await click('.states .gallery [title="art-2.png"]')
  verify(2)
  await click('.layout-editor .undo')
  verify(4)
  const button = Array.from(document.querySelectorAll('.states button')).find(b => b.innerText === '下移')
  button.click()
  await tick()
  verify(3, .6)
  await click('.layout-editor .undo')
  verify(4)
  await set('previewStatus', 'paused')
  verify(3, .6)
  await click('[aria-label="模拟静音"]')
  verify(1)
  return m.dock('mute').querySelector('button').title === '静音'
}

async function lights() {
  const { get, part, open, stateSet, wait } = window.meter
  await open('shape.lamp')
  for (const [status, color] of [['resolving', '#B099FF'], ['buffering', '#FFC465'], ['error', '#FF6E75'], ['playing', '#77DFBD']]) {
    await stateSet('previewStatus', status)
    if (part('shape.lamp').style.getPropertyValue('--mp-piece-bg') !== color) throw Error(status + ' / ' + get('.states .result').innerText)
  }
  await wait(270)
  return get('.states .result').innerText.includes('pulse')
}

async function arm() {
  const { get, part, open, stateSet, wait } = window.meter
  await open('image.arm')
  const arm = part('image.arm')
  await stateSet('previewStatus', 'paused')
  await wait(540)
  await stateSet('previewStatus', 'playing')
  await wait(100)
  const angle = () => new DOMMatrix(getComputedStyle(arm).transform).b
  if (!(angle() > 0 && angle() < .45)) throw Error('未过渡 ' + angle())
  await stateSet('previewStatus', 'paused')
  await wait(540)
  if (angle() !== 0) throw Error('未抬起')
  await stateSet('previewStatus', 'playing')
  await wait(540)
  get('.states').scrollIntoView({ block: 'start' })
  return arm.style.transform === 'rotate(27deg)' && get('.states .result').innerText.includes('旋转 27°')
}

async function edit() {
  const { folder, settings, get, open, stateSet, click, tick, catalog } = window.meter
  for (const key of ['more', 'label.state']) {
    await open(key)
    await stateSet('addState', 'Muted')
    await stateSet('stateEnabled', 'false')
    await stateSet('stateOffsetX', '3')
  }
  await stateSet('stateOpacity', '45')
  await click('.layout-editor .undo')
  if (get('[name=stateOpacity]').value !== '') throw Error('撤销')
  await click('.layout-editor .redo')
  await click('.save-layout')
  settings.selectSkin('default')
  await tick()
  Object.assign(catalog.getSkin('external:state-deck').assets, folder.images)
  settings.selectSkin('external:state-deck')
  await tick()
  await click('.edit-layout')
  await open('label.state')
  await click('.states .rule:last-of-type')
  if (get('[name=stateOpacity]').value !== '45') throw Error('重开')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return folder.ini.includes('State2Enabled=false') && folder.ini.includes('State2OffsetX=3')
}

async function play() {
  const { dock, wait } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = usePlaylistStore()
  const list = store.create('唱机')
  store.addTo(list, { id: 'tone', title: '唱机', source: { kind: 'audio', file: createDemoTone() } })
  await store.playFrom(list, 'tone')
  await wait(620)
  if (dock('image.arm').style.transform !== 'rotate(27deg)' || store.state.status !== 'playing') return false
  store.pause()
  await wait(550)
  return dock('image.arm').style.transform === 'rotate(0deg)' &&
    dock('shape.lamp').style.getPropertyValue('--mp-piece-bg') === '#627D89'
}
