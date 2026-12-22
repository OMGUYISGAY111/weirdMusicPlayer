import { setupEditor } from './skinBindings.mjs'
import { writeFileSync } from 'node:fs'

export async function checkSkinLocal(page, check) {
  const ini = '[Skin]\nId=local-demo\nName=联动\n[Window]\nWidth=852\nHeight=366\nBackground=#0B1928\n[Play]\nX=670\nY=72\n[More]\nX=738\nY=78\n'
  const run = (fn, ...args) => page.evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  await run(setupEditor, ini, '联动', 'external:local-demo')
  check('编辑器插入两组模板，编辑页面与偏好、保存并重开', await run(edit))
  const hit = async selector => {
    const box = await page.box('.queue-dock ' + selector)
    if (!box) throw Error('未找到 ' + selector)
    await page.clickAt(box.cx, box.cy)
    await new Promise(r => setTimeout(r, 220))
  }
  const click = (name, child = '') => hit('[data-part="' + name + '"] ' + child)
  const row = (name, index, button = '.queue-row') => click('list.' + name, '[data-row-index="' + index + '"] ' + button)
  await click('effects.switch', 'button:last-child')
  await click('label.infotab')
  await click('label.details')
  check('封面与歌曲信息分属两页，展开详情不改变另一实例', await run(() => {
    const { part } = window.meter
    return !!part('label.clock') && !part('cover.art') && !!part('cover.art-1') && !part('label.clock-1')
  }))
  await click('label.listtab')
  check('歌单页独立显示，换页后不残留详情', await run(() => {
    const { part } = window.meter
    return !!part('list.library') && !part('label.clock') && !!part('cover.art-1')
  }))
  await click('label.arttab')
  check('本组件恢复效果，另一实例仍为原效果', await run(() => {
    const { part } = window.meter
    return part('effects.switch').innerText.includes('旋涡') && part('effects.switch-1').innerText.includes('律动条')
  }))
  await click('label.infotab')
  await row('directory', 1)
  await row('songs', 0)
  await row('directory-1', 2)
  await row('songs-1', 0)
  check('两份双栏歌单选择同 ID 的不同歌曲，未改动播放队列或全局选中歌单', await run(() => {
    const { part, store, before } = window.meter
    return part('label.chosen').innerText.includes('晴天') && part('label.chosen-1').innerText.includes('夜曲') &&
      !!part('list.directory').querySelector('.selected') && !!part('list.songs-1').querySelector('.selected') &&
      store.state.items.length === 0 && store.activeId === before
  }))
  if (process.argv.includes('--screenshots')) {
    const clip = await run(() => {
      const { x, y, width, height } = document.querySelector('.queue-dock .layout-canvas').getBoundingClientRect()
      return { x, y, width, height, scale: 1 }
    })
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    writeFileSync('artifacts/ui-check/local-state.png', Buffer.from(data, 'base64'))
  }
  await row('songs-1', 0, '.play-item')
  check('独立播放按钮从所浏览歌单播放真实 WAV', await run(async () => {
    const { store, tick, b } = window.meter
    for (let i = 0; i < 80 && store.state.status !== 'playing'; i++) await tick()
    return store.state.status === 'playing' && store.playerListId === b
  }))
  check('换肤恢复明确勾选的页面和歌单，详情、效果、选中项和第二实例重置', await run(async () => {
    const { settings, tick, part } = window.meter
    settings.selectSkin('default')
    await tick()
    settings.selectSkin('external:local-demo')
    await tick()
    return !!part('label.details') && !part('label.clock') && !!part('cover.art-1') &&
      part('list.songs').innerText.includes('晴天') && !part('list.songs').querySelector('.selected') &&
      part('list.songs-1').innerText.includes('请选择歌单') && !part('label.chosen').innerText.includes('晴天')
  }))
  await click('label.arttab')
  check('未记住的可视化效果重置', await run(() => window.meter.part('effects.switch').innerText.includes('律动条')))
  await row('songs', 0)
  await row('directory', 2)
  check('切换歌单清除旧选择，不打断播放，删除后不退到队列', await run(async () => {
    const { store, part, b, tick } = window.meter
    if (part('list.songs').querySelector('.selected') || store.state.status !== 'playing') return false
    store.removePlaylist(b)
    await tick()
    return part('list.songs').innerText.includes('歌单不存在') && !part('list.songs').querySelector('.entry')
  }))
}

async function edit() {
  const m = window.meter
  const { click, get, tick, settings, folder } = m
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = m.store = usePlaylistStore()
  const file = createDemoTone(30)
  const a = store.create('我喜欢的')
  m.b = store.create('工作音乐')
  store.addTo(a, { id: 'shared', title: '晴天', source: { kind: 'audio', file } })
  store.addTo(m.b, { id: 'shared', title: '夜曲', source: { kind: 'audio', file } })
  m.before = store.activeId
  const change = async (selector, value) => {
    const el = get(selector)
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  const set = (name, val) => change('.inspect [name=' + name + ']', val)
  await click('.templates summary')
  for (const [name, x, y, remember] of [
    ['三页播放器', 10, 8, 'page'], ['三页播放器', 292, 8],
    ['双栏歌单', 10, 192, 'playlist'], ['双栏歌单', 430, 192],
  ]) {
    await click('[data-layer=window]')
    await change('.templates select', name)
    await click('.templates .insert')
    await set('x', x)
    await set('y', y)
    if (remember) await click('[name=Remember-' + remember + ']')
  }
  await click('[data-layer="label.clock"]')
  if (!get('.design [data-part="label.clock"]')) return false
  await set('DetailWhen', 'closed')
  await click('.layout-editor .undo')
  await click('[data-layer="label.infotab"]')
  await set('OnClick0Value', 'lists')
  await click('.layout-editor .undo')
  await click('[data-layer="list.directory"]')
  if (get('[name=OnRowActivate]').value !== 'BrowsePlaylist') throw Error('歌单动作')
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="container.deck"]')
  const saved = get('[name=Remember-page]').checked && !get('[name=Remember-details]').checked &&
    get('[name=InitialPage]').value === 'cover' && folder.ini.includes('Remember=playlist')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  m.part = key => document.querySelector('.queue-dock [data-part="' + key + '"]')
  return saved && !!m.part('cover.art') && !m.part('label.clock')
}
