import { readFileSync } from 'node:fs'

export async function checkPositionMap(page, check) {
  const read = file => readFileSync(new URL('../../examples/skins/双弧/' + file, import.meta.url))
  const args = [read('skin.ini').toString(), 'data:image/png;base64,' + read('art-1.png').toString('base64')]
  await page.evaluate(`(async () => {
    const { mount } = await import('/tests/positionMap.mjs')
    window.dropMap = await mount(...${JSON.stringify(args)})
    for (let i = 0; i < 150; i++) {
      if (document.querySelectorAll('#arc canvas.mapped').length === 2 &&
          document.querySelector('#arc .mp-progress input')?.max === '10') return
      await new Promise(requestAnimationFrame)
    }
    throw Error(document.querySelector('#arc')?.innerHTML.slice(0, 450))
  })()`)
  const box = async kind => page.evaluate(`(() => {
    const r = document.querySelector('#arc [data-part="${kind}"] canvas').getBoundingClientRect()
    return { x:r.x+r.width/2, y:r.y+r.height/2, radius:r.height*.42 }
  })()`)
  const value = kind => page.evaluate(`document.querySelector('#arc [data-part="${kind}"] input').valueAsNumber`)
  const progress = await box('progress')
  await page.clickAt(progress.x, progress.y - progress.radius)
  const time = await value('progress')
  check('点击弧顶跳至本地 WAV 中点', Math.abs(time - 5) < .2, time)
  check('播放进度点亮左半弧，右半弧保持低亮，圆心透明', await page.evaluate(`(() => {
    const el = document.querySelector('#arc [data-part="progress"] canvas')
    const alpha = x => el.getContext('2d').getImageData(x, 128, 1, 1).data[3]
    return alpha(20) === 255 && alpha(128) === 0 && alpha(236) > 0 && alpha(236) < 100
  })()`))
  await page.clickAt(progress.x, progress.y - progress.radius * .66)
  check('透明区不改变进度', await value('progress') === time)
  const { x, y, radius } = await box('volume')
  const mouse = (type, dx, dy) => page.send('Input.dispatchMouseEvent', {
    type, x: x + dx * radius, y: y + dy * radius, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  await mouse('mousePressed', -1, 0)
  const start = await value('volume')
  await mouse('mouseMoved', 0, -1)
  const middle = await value('volume')
  await mouse('mouseMoved', 1, 0)
  await mouse('mouseReleased', 1, 0)
  const end = await value('volume')
  check('音量沿弧拖动且不改变进度', Math.abs(start - .19) < .03 && Math.abs(middle - .5) < .03 &&
    Math.abs(end - .81) < .03 && await value('progress') === time, [start, middle, end])
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Home', windowsVirtualKeyCode: 36 })
  check('键盘 Home 调到零', await value('volume') === 0)
  await page.evaluate('window.dropMap()')
  check('移除位置图恢复直线滑杆', await page.evaluate(`!document.querySelector('#arc canvas') &&
    getComputedStyle(document.querySelector('#arc .mp-progress')).opacity === '1'`))
  const roundtrip = await page.evaluate('(' + editMap.toString() + ')(' + JSON.stringify(args[0]) + ')')
  check('编辑器选择已有位置图，保存重扫后还原，音量仍引用同一张图', roundtrip)
}

// 模拟宿主读写，走实际的编辑器和目录重扫。
async function editMap(ini) {
  const { hostBridge } = await import('/src/bridge/host.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const catalog = useSkinCatalog(), settings = useSettingsStore()
  const folder = { name: '双弧', ini: ini.replace('PositionMap=art-1.png', ''), assets: { 'art-1': 'skin://images/' + 'a'.repeat(64) } }
  window.hostApi = {
    listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }),
    saveSkinLayout: async (_, __, ___, text) => { folder.ini = text; return '' },
    getDataDirectory: async () => '{}', getSettings: async () => '',
  }
  hostBridge.ready = true
  await catalog.scan()
  settings.selectSkin('external:dual-arc')
  settings.open = true
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const click = async selector => {
    const el = document.querySelector(selector)
    if (!el) throw Error(selector)
    el.click()
    await tick()
  }
  await tick()
  for (const add of [true, false]) {
    await click('.edit-layout')
    await click('[data-layer="progress"]')
    const picker = document.querySelector('.picture select')
    picker.selectedIndex = [...picker.options].findIndex(o => o.textContent.includes('灰度位置图'))
    picker.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    if (add) {
      await click('.picture .toggle-gallery')
      await click('.picture .gallery button')
    } else await click('.picture .restore')
    await click('.save-layout')
    const item = kind => settings.activeSkin.layout.items.find(p => p.kind === kind)
    if (document.querySelector('.layout-editor') || item('progress').positionMap !== (add ? 'art-1' : undefined) ||
        item('volume').positionMap !== 'art-1' || catalog.messages.length) return false
  }
  return true
}
