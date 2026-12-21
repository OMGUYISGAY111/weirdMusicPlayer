import { readFileSync } from 'node:fs'

export async function checkSkinBindings(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/仪表/skin.ini', import.meta.url), 'utf8')
  const run = fn => page.evaluate('(' + fn.toString() + ')(' + JSON.stringify(ini) + ')')
  check('读取旧旋转键、模拟音量与进度、保留原始命中框', await run(openMeter))
  if (process.argv.includes('--screenshots')) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/meter-bindings.png', Buffer.from(data, 'base64'))
  }
  check('越界回退、反向、支点、撤销重做、保存重扫和单项解除', await run(editMeter))
  const { cx, cy } = await page.box('.queue-dock [data-part="volume"] input')
  await page.clickAt(cx, cy)
  check('正式播放器加载本地 WAV 后，进度游标随定位移动', await run(playMeter))
}

async function openMeter(ini) {
  const { hostBridge } = await import('/src/bridge/host.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const settings = useSettingsStore(), catalog = useSkinCatalog()
  const folder = { name: '仪表', ini, assets: {} }
  const playback = []
  window.hostApi = {
    recordPlaybackLog: async json => { playback.push(JSON.parse(json)) },
    listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }),
    saveSkinLayout: async (_, __, previous, text) => {
      if (previous !== folder.ini) throw Error('原文不匹配')
      folder.ini = text
      return ''
    },
    getDataDirectory: async () => '{}', getSettings: async () => '',
  }
  hostBridge.ready = true
  await catalog.scan()
  settings.selectSkin('external:meter')
  settings.open = true
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const get = selector => {
    const el = document.querySelector(selector)
    if (!el) throw Error(selector + ' ' + document.querySelector('.layout-editor footer')?.innerText)
    return el
  }
  const click = async selector => { get(selector).click(); await tick() }
  const field = key => get('.numeric [name="' + key + '"]')
  const set = async (key, value) => {
    const el = field(key)
    el.value = value
    el.dispatchEvent(new Event(el.type === 'range' ? 'input' : 'change', { bubbles: true }))
    await tick()
  }
  window.meter = { playback, folder, get, click, field, set, settings, catalog, tick }
  await tick()
  await click('.edit-layout')
  await click('[data-layer="shape.needle"]')
  const needle = '[data-part="shape.needle"]'
  const real = get('.queue-dock ' + needle).style.transform
  if (field('bindSource').value !== 'volume' || field('RotationFrom').value !== '-60') throw Error('旧角度未识别')
  await set('preview-volume', 25)
  if (get('.design ' + needle).style.transform !== 'rotate(-30deg)' || !get('.numeric output').textContent.includes('-30°') ||
      get('.queue-dock ' + needle).style.transform !== real) throw Error('模拟音量隔离')
  await click('[data-layer="shape.cursor"]')
  const cursor = get('.design [data-part="shape.cursor"]')
  const left = cursor.getBoundingClientRect().left
  await set('preview-progress', 75)
  const offset = cursor.querySelector('.visual').getBoundingClientRect().left - left
  return get('.layout-editor .undo').disabled && get('.save-layout').disabled &&
    Math.abs(offset - get('.design .layout-canvas').getBoundingClientRect().width * 297 / 600) < 1 &&
    cursor.getBoundingClientRect().left === left && get('.numeric output').textContent.includes('297px')
}

async function editMeter(ini) {
  const { folder, get, click, field, set, settings, catalog, tick } = window.meter
  await set('OffsetXInputFrom', 100)
  if (!get('.layout-editor footer').innerText.includes('不能相同') || field('OffsetXInputFrom').value !== '0')
    throw Error('等值输入没有回退')
  await set('OffsetXInputFrom', 50)
  if (!get('.numeric output').textContent.includes('198px')) throw Error('输入范围')
  await click('.numeric [data-target="OffsetY"]')
  await set('bindSource', 'volume')
  await set('OffsetYTo', -16)
  await click('.numeric .reverse')
  if (field('OffsetYFrom').value !== '-16') throw Error('反向')
  await click('.layout-editor .undo')
  if (field('OffsetYFrom').value !== '0') throw Error('撤销')
  await click('.layout-editor .redo')
  if (!get('.numeric output').textContent.includes('-12px')) throw Error('重做')
  await click('[data-layer="shape.dial"]')
  await click('.numeric summary')
  await click('.numeric [data-target="Opacity"]')
  await set('bindSource', 'progress')
  if (get('.design [data-part="shape.dial"]').style.opacity !== '0.75') throw Error('新绑定')
  await set('bindSource', 'volume')
  if (get('.design [data-part="shape.dial"]').style.opacity !== '0.25') throw Error('更换来源')
  await set('OpacityTo', 2)
  if (field('OpacityTo').value !== '1') throw Error('输出越界没有回退')
  await set('bindSource', '')
  if (get('.design [data-part="shape.dial"]').style.opacity !== '1') throw Error('解除后没有恢复基础值')
  await click('[data-layer="shape.needle"]')
  await set('OriginY', 53)
  await click('.save-layout')
  if (catalog.messages.length || !folder.ini.includes('OriginY=53') ||
      !folder.ini.includes(ini.slice(ini.indexOf('[Shape.lamp]'), ini.indexOf('[Shape.cursor]'))))
    throw Error('保存或无关区块')
  await click('.edit-layout')
  await click('[data-layer="shape.cursor"]')
  if (field('OffsetXInputFrom').value !== '50') throw Error('重开')
  await click('.numeric [data-target="OffsetY"]')
  if (field('OffsetYFrom').value !== '-16') throw Error('重开后第二个绑定丢失')
  await set('bindSource', '')
  await click('.save-layout')
  const { bindings } = settings.activeSkin.layout.items.find(p => p.key === 'shape.cursor').motion
  settings.hide()
  await tick()
  return !bindings.OffsetY && bindings.OffsetX.inputFrom === .5 && !catalog.messages.length
}

async function playMeter() {
  const { get, tick, playback } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  await usePlaylistStore().playNow({ id: 'meter-tone', title: 'Meter', source: { kind: 'audio', file: createDemoTone(20) } })
  const seek = get('.queue-dock .mp-progress input')
  const playing = () => Number(seek.max) === 20 && playback.some(log => log.event === 'media_playing')
  for (let i = 0; i < 90 && !playing(); i++) await tick()
  if (!playing()) throw Error('本地音频未开始播放')
  seek.value = 15
  seek.dispatchEvent(new Event('input', { bubbles: true }))
  const cursor = get('.queue-dock [data-part="shape.cursor"]')
  for (let i = 0; i < 30; i++) {
    await tick()
    const dx = cursor.querySelector('.visual').getBoundingClientRect().left - cursor.getBoundingClientRect().left
    const width = get('.queue-dock .layout-canvas').getBoundingClientRect().width
    if (Math.abs(dx / width * 600 - 198) < 14 &&
        playback.some(log => log.event === 'seek_requested' && log.data.targetTime === 15)) return true
  }
  return false
}
