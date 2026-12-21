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
