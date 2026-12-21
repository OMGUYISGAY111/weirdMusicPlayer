import { setupEditor } from './skinBindings.mjs'

export async function checkSkinSources(page, check) {
  const ini = `[Skin]
Id=sources
Name=随身听
[Window]
Width=560
Height=140
Background=#152537
[Colors]
Icon=#D5F7F0
Accent=#38BEA8
[Play]
X=38
Y=46
[Volume]
X=410
Y=52
Width=135`
  await page.evaluate('(' + setupEditor.toString() + ')(' + JSON.stringify(ini) + ', "随身听", "external:sources")')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('曲目信息卡能编辑文本来源、撤销、解除绑定并保存重开', await run(editText))
  const { cx, cy } = await page.box('.queue-dock [data-part="volume"] input')
  await page.clickAt(cx, cy)
  check('切歌、暂停、重命名和切换浏览中的歌单时，显示实际队列来源与歌曲信息', await run(playTracks))
  check('编辑器播放模拟节拍、切换音乐来源、静音和暂停归位，正式播放器不受影响', await run(editPulse))
  check('本地 WAV 驱动真实频段，静音和暂停都回到初始位置', await run(playPulse))
  check('皮肤 CSS 和数值绑定共享信号，关闭 CSS 后灯光仍响应', await run(combineCss))
  const motion = value => page.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }],
  })
  try {
    await motion('reduce')
    check('减少动态效果时音乐绑定复位', await page.evaluate(`(async () => {
      await window.meter.tick()
      return window.meter.offset('.queue-dock') === 0
    })()`))
  } finally {
    await motion('no-preference')
  }
  check('恢复动态效果后重新响应，切换皮肤停止采样', await run(switchSkin))
}

async function editText() {
  const { get, click, tick, settings, catalog } = window.meter
  const set = async (selector, value) => {
    const el = get(selector)
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  const text = key => get('.design [data-part="label.' + key + '"] .caption').textContent
  const source = '.inspect select[name=textBind]'
  await click('.templates summary')
  await set('.templates select', '曲目信息卡')
  await click('.templates .insert')
  await click('[data-layer="label.singer"]')
  await set('.inspect input[name=text]', '没有歌手')
  await set(source, '')
  if (text('singer') !== '没有歌手') throw Error('固定文本')
  await set(source, 'title')
  if (text('singer') !== text('song')) throw Error('多个图层共用标题')
  await click('.layout-editor .undo')
  if (get(source).value !== '') throw Error('撤销来源修改')
  await set(source, 'artist')
  await click('.bar button[aria-pressed]')
  if (text('state') !== '播放') throw Error('模拟播放状态')
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="label.singer"]')
  const ok = get(source).value === 'artist' && get('.inspect input[name=text]').value === '没有歌手'
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return ok && !catalog.messages.length
}

async function playTracks() {
  const { get, tick, click } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = usePlaylistStore()
  const source = store.create('出发')
  for (const [id, title, artist] of [['first', '车站', '乐队'], ['second', '街角', '二重奏']]) {
    store.addTo(source, { id, title, artist, source: { kind: 'audio', file: createDemoTone(30) } })
  }
  const text = key => get('.queue-dock [data-part="label.' + key + '"] .caption').textContent
  const wait = async (song, state) => {
    for (let n = 0; n < 100; n++) {
      await tick()
      if (text('song') === song && text('state') === state) return
    }
    throw Error(get('.queue-dock').innerText)
  }
  await store.playFrom(source, 'first')
  await wait('车站', '播放')
  if (text('singer') !== '乐队' || text('list') !== '出发') throw Error('首曲数据')
  store.create('正在浏览')
  store.rename(source, '返程')
  await tick()
  if (text('list') !== '返程') throw Error('浏览歌单覆盖队列来源')
  await store.play('second')
  await wait('街角', '播放')
  await click('.queue-dock [data-part="play"] button')
  await wait('街角', '暂停')
  return text('singer') === '二重奏' && text('list') === '返程'
}

async function editPulse() {
  const { get, click, tick, set, field, settings, catalog } = window.meter
  settings.open = true
  await tick()
  await click('.edit-layout')
  await click('.templates summary')
  const choose = get('.templates select')
  choose.value = '节拍灯'
  choose.dispatchEvent(new Event('change', { bubbles: true }))
  await tick()
  await click('.templates .insert')
  await click('[data-layer="shape.pulse3"]')
  if (field('bindSource').value !== 'energy') throw Error('未加载能量绑定')
  await set('bindSource', 'mid')
  await click('.layout-editor .undo')
  if (field('bindSource').value !== 'energy') throw Error('音乐通道撤销')
  const key = '[data-part="shape.pulse3"]'
  const offset = root => parseFloat(getComputedStyle(get(root + ' ' + key + ' .visual')).top)
  window.meter.offset = offset
  const play = '.bar button[aria-pressed]'
  await click(play)
  for (let i = 0; i < 30 && !offset('.design'); i++) await tick()
  if (!(offset('.design') < 0) || get('.numeric output').textContent.startsWith('0%') ||
      document.querySelector('.queue-dock ' + key)) throw Error('预览信号未隔离或没有输出')
  const input = field('OffsetYTo')
  input.focus()
  input.value = '-18'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  for (let i = 0; i < 5; i++) await tick()
  if (input.value !== '-18') throw Error('动态读数覆盖了正在输入的数值')
  input.value = '-32'
  input.blur()
  await set('preview-volume', 0)
  if (offset('.design') !== 0) throw Error('静音没有归位')
  await set('preview-volume', 60)
  await click(play)
  if (offset('.design') !== 0) throw Error('暂停没有归位')
  await click('.save-layout')
  settings.hide()
  await tick()
  return offset('.queue-dock') === 0 && !catalog.messages.length
}

async function playPulse() {
  const { click, tick, get, offset } = window.meter
  const play = '.queue-dock [data-part="play"] button'
  const mute = '.queue-dock [data-part="volume"] button'
  const moves = async () => {
    const values = new Set()
    for (let i = 0; i < 120; i++) {
      await tick()
      const y = offset('.queue-dock')
      if (y < 0) values.add(y)
      if (values.size >= 2) return
    }
    throw Error('本地 WAV 无能量输出 ' + get('.queue-dock').innerText)
  }
  window.meter.moves = moves
  await click(play)
  await moves()
  await click(mute)
  if (offset('.queue-dock') !== 0) throw Error('正式静音未归位')
  await click(mute)
  await moves()
  await click(play)
  return offset('.queue-dock') === 0
}

async function combineCss() {
  const { get, click, folder, catalog, settings, tick, moves } = window.meter
  folder.css = '[data-part="shape.pulse3"] { scale: calc(1 + var(--mp-energy, 0) * .1) }'
  if (!settings.skinCss) settings.toggleSkinCss()
  await catalog.scan()
  await tick()
  const original = HTMLMediaElement.prototype.captureStream
  window.meter.streams = []
  window.meter.restore = () => { HTMLMediaElement.prototype.captureStream = original }
  HTMLMediaElement.prototype.captureStream = function (...args) {
    const stream = original.apply(this, args)
    window.meter.streams.push(stream)
    return stream
  }
  await click('.queue-dock [data-part="play"] button')
  await moves()
  const element = get('.queue-dock [data-part="shape.pulse3"] .visual')
  const both = parseFloat(getComputedStyle(element).scale) > 1
  settings.toggleSkinCss()
  await tick()
  await moves()
  return both && window.meter.streams.length === 1 && getComputedStyle(element).scale === 'none' && !catalog.messages.length
}

async function switchSkin() {
  const { settings, tick, moves } = window.meter
  const { DEFAULT_SKIN } = await import('/src/skins/registry.ts')
  await moves()
  settings.selectSkin(DEFAULT_SKIN)
  await tick()
  window.meter.restore()
  return !document.querySelector('.queue-dock [data-part="shape.pulse3"]') &&
    window.meter.streams.every(s => s.getTracks().every(t => t.readyState === 'ended'))
}
