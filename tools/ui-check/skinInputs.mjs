import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinInputs(page, check) {
  const read = file => readFileSync(new URL('../../examples/skins/调音台/' + file, import.meta.url))
  const sample = { images: {}, assets: {} }
  for (let n = 1; n <= 2; n++) {
    const key = 'art-' + n, png = read(key + '.png')
    sample.assets[key] = 'skin://images/' + createHash('sha256').update(png).digest('hex')
    sample.images[key] = 'data:image/png;base64,' + png.toString('base64')
  }
  const probes = ['Horizontal\nOnClick=SetVolume:11%', 'Relative', 'Wheel',
    'Map\nPositionMap=art-2.png', 'Horizontal\nOutput=VolumeDown\nOutputMax=20']
    .map((input, i) => '\n[Shape.test' + i + ']\nX=158\nY=' + (i * 26 + 8) + '\nWidth=110\nHeight=24\nZIndex=6\nInput=' + input)
  const args = [read('skin.ini').toString() + probes.join(''), '调音台', 'external:control-deck', sample]
  await page.evaluate('(' + setupEditor.toString() + ')(...' + JSON.stringify(args) + ')')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('布局编辑器设置角度、步长和动作，撤销重做，保存重载', await run(edit))
  const selector = id => '.queue-dock [data-input="' + id + '"]'
  const box = async id => {
    const b = await page.box(selector(id))
    if (!b) throw Error('缺少输入框 ' + id)
    return { x: b.cx, y: b.cy, r: b.cx - b.left }
  }
  const wait = () => run(() => window.meter.tick())
  const volume = async () => {
    await wait()
    return Number(await page.evaluate('document.querySelector(\'' + selector('image.knob') + '\').ariaValueNow'))
  }
  const mouse = async (type, x, y) => {
    await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
    await wait()
  }
  const down = (x, y) => mouse('mousePressed', x, y)
  const move = (x, y) => mouse('mouseMoved', x, y)
  const up = (x, y) => mouse('mouseReleased', x, y)
  const key = async key => {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key })
    await wait()
  }
  const k = await box('image.knob')
  await down(k.x, k.y - k.r * .7)
  await move(k.x + k.r * 1.5, k.y)
  await up(k.x + k.r * 1.5, k.y)
  const angle = await run(() => window.meter.get('.queue-dock [data-part="image.knob"]').style.transform)
  check('缩放后旋钮拖到框外，命中框固定，输入 ±130° 映射到绑定 ±135°', Math.abs(await volume() - 84.62) < 1 && Math.abs(parseFloat(angle.slice(7)) - 93.46) < 2, angle)
  const f = await box('shape.volume')
  const original = await volume()
  await down(f.x, f.y)
  await move(f.x, f.y - 65)
  const max = await volume()
  await key('Escape')
  await move(f.x, f.y + 55)
  await up(f.x, f.y + 55)
  check('纵向拖出上界到满量程，Esc 恢复起始音量并停止输入', max === 100 && await volume() === original)
  await key('End')
  await key('ArrowDown')
  check('键盘步长', await volume() === 98)
  await key('Home')
  const w = await box('shape.test2')
  await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: w.x, y: w.y, deltaX: 0, deltaY: -100 })
  await new Promise(resolve => setTimeout(resolve, 150))
  check('Home 归零后滚轮按步长调节', await volume() === 5)
  const h = await box('shape.test0')
  await page.clickAt(h.x, h.y)
  const clicked = await volume()
  await down(h.x, h.y)
  await move(h.x + h.r / 2, h.y)
  await up(h.x + h.r / 2, h.y)
  const dragged = await volume()
  check('同一图层单击和拖动互斥', clicked === 11 && Math.abs(dragged - 75) < 2, { clicked, dragged })
  const r = await box('shape.test1')
  await down(r.x, r.y)
  await move(r.x - r.r * 2, r.y)
  await up(r.x - r.r * 2, r.y)
  check('相对拖动一个组件宽度微调 25%', Math.abs(await volume() - 50) < 2)
  const inc = await box('shape.test4')
  await down(inc.x, inc.y)
  await move(inc.x - inc.r * .4, inc.y)
  await move(inc.x + inc.r, inc.y)
  const before = await volume()
  await up(inc.x + inc.r, inc.y)
  check('增量动作只提交一次', Math.abs(before - 50) < 2 && Math.abs(await volume() - 30) < 2)
  const map = await box('shape.test3')
  await key('End')
  await page.clickAt(map.x - map.r * .8, map.y)
  const gray = await volume()
  check('灰度位置图按非透明像素取值', Math.abs(gray - 30.59) < 3, gray)
  check('本地 WAV 播放后进度环可用，中心透明处命中播放键', await run(play))
  const p = await box('image.seek')
  await down(p.x - p.r * .81, p.y)
  await move(p.x, p.y - p.r * .82)
  await up(p.x, p.y - p.r * .82)
  await new Promise(resolve => setTimeout(resolve, 250))
  const progress = await run(() => window.meter.get('.queue-dock [data-input="image.seek"]').ariaValueNow)
  check('环形进度调至本地 WAV 中点', Math.abs(Number(progress) - 50) < 2, progress)
  await down(f.x, f.y)
  await run(async () => { window.meter.settings.selectSkin('default'); await window.meter.tick() })
  await up(f.x, f.y + 60)
  check('拖动换肤后旧控件卸载', await run(() => !document.querySelector('.queue-dock [data-input]')))
}

async function edit() {
  const { get, click, tick, settings, folder, catalog } = window.meter
  const open = async () => {
    await click('[data-layer="image.knob"]')
    await click('.continuous summary')
  }
  const field = key => get('.continuous [name="' + key + '"]')
  async function set(key, value) {
    const el = field(key)
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await open()
  await set('InputStart', 135)
  if (field('InputStart').value !== '-135' || !get('.layout-editor footer').innerText.includes('角度跨度')) throw Error('无效角度未回退')
  await set('Output', 'SeekTo')
  await set('Output', 'SetVolume')
  await set('InputStart', -130)
  await click('.layout-editor .undo')
  if (field('InputStart').value !== '-135') throw Error('撤销')
  await click('.layout-editor .redo')
  await set('InputEnd', 130)
  await set('InputStep', 3)
  await click('.save-layout')
  settings.selectSkin('default')
  await tick()
  Object.assign(catalog.getSkin('external:control-deck').assets, folder.images)
  settings.selectSkin('external:control-deck')
  settings.setSkinScale(75)
  await tick()
  await click('.edit-layout')
  await open()
  if (field('InputStart').value !== '-130' || field('InputStep').value !== '3') throw Error('重载')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return folder.ini.includes('InputEnd=130') && folder.ini.includes('RotationFrom=-135')
}

async function play() {
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = usePlaylistStore()
  const list = store.create('调音台')
  store.addTo(list, { id: 'tone', title: '调音', source: { kind: 'audio', file: createDemoTone(20) } })
  await store.playFrom(list, 'tone')
  await new Promise(resolve => setTimeout(resolve, 420))
  store.pause()
  await window.meter.tick()
  const el = window.meter.get('.queue-dock [data-input="image.seek"]')
  const b = el.getBoundingClientRect()
  return el.querySelector('path') && !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('.mp-play')
}
