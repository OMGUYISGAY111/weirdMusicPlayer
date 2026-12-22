import { readFileSync, writeFileSync } from 'node:fs'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinLists(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/随身唱片架/skin.ini', import.meta.url), 'utf8')
  const args = [ini, '随身唱片架', 'external:pocket-shelf']
  await page.evaluate('(' + setupEditor.toString() + ')(...' + JSON.stringify(args) + ')')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('三种列表同屏预览，指定歌单、间距、方向、独立播放键和动作保存重开', await run(edit))
  const box = (name, selector) => page.box('.queue-dock [data-part="list.' + name + '"] ' + selector)
  const hit = async (name, selector) => {
    const target = await box(name, selector)
    if (!target) throw Error('找不到 ' + name + ' ' + selector)
    await page.clickAt(target.cx, target.cy)
  }
  check('空队列与歌单资料分开，目录显示真实数量', await run(() => {
    const { part } = window.meter
    return part('retro').querySelector('.empty')?.textContent === '暂无歌曲' &&
      part('directory').innerText.includes('12 首') && part('covers').querySelector('.art img')?.loading === 'lazy'
  }))
  await hit('covers', '[data-row-index="1"] .play-item')
  check('独立播放键从指定歌单播放本地 WAV，两个视图同步', await run(async () => {
    const { part, store, waitSong, source } = window.meter
    await waitSong('s1')
    return store.playerListId === source && part('retro').querySelector('.current [data-field=playing]').textContent === '♪' &&
      part('covers').querySelector('.current [data-field=title]').textContent === '曲目 2'
  }))
  await hit('retro', '[data-row-index="2"] .queue-row')
  check('双击模式单击选中，播放状态独立', await run(() =>
    window.meter.part('retro').querySelector('.selected [data-field=selected]')?.textContent === '✓' &&
    window.meter.store.state.currentId === 's1'))
  if (process.argv.includes('--screenshots')) {
    const clip = await run(() => {
      const { x, y, width, height } = window.meter.get('.queue-dock .layout-canvas').getBoundingClientRect()
      return { x, y, width, height, scale: 1 }
    })
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    writeFileSync('artifacts/ui-check/list-shelf.png', Buffer.from(data, 'base64'))
  }
  await hit('directory', '[data-row-index="2"] .queue-row')
  check('目录进入另一歌单不打断播放，相同歌曲 ID 不串高亮', await run(() => {
    const { store, part, source } = window.meter
    return store.playerListId === source && store.state.currentId === 's1' &&
      !part('directory').querySelector('.current') && part('directory').innerText.includes('另一首')
  }))
  await hit('directory', '.return')
  await hit('directory', '[data-row-index="2"] .play-item')
  check('歌单播放键播放第一首，指定歌单保持原来源', await run(async () => {
    const { waitSong, store, destination, part } = window.meter
    await waitSong('s1')
    return store.playerListId === destination && !part('covers').querySelector('.current')
  }))
  await hit('covers', '[data-row-index="0"] .queue-row')
  check('激活模板用当前项 ID 选曲并执行组合动作', await run(async () => {
    const { waitSong, get } = window.meter
    await waitSong('s0')
    return get('.queue-dock .mp-volume input').valueAsNumber === .33
  }))
  const target = await box('covers', '.custom-rows')
  await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: target.cx, y: target.cy, deltaX: 0, deltaY: 680 })
  await new Promise(resolve => setTimeout(resolve, 250))
  check('滚轮横向滚动，当前项可定位', await run(() => {
    const { part } = window.meter
    return part('covers').querySelector('.custom-rows').scrollLeft > 500 && !!part('covers').querySelector('.locate')
  }))
  await hit('covers', '.locate')
  check('返回正在播放的封面', await run(() => window.meter.part('covers').querySelector('.custom-rows').scrollLeft === 0))
  check('键盘 End 定位末项并聚焦，Home 回到首项', await run(async () => {
    const { part, tick } = window.meter
    const list = part('retro')
    list.querySelector('.queue-row').focus()
    for (const [key, expected] of [['End', 's11'], ['Home', 's0']]) {
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await tick()
      if (document.activeElement.closest('.entry')?.dataset.id !== expected) return false
    }
    return true
  }))
  const result = await run(large)
  check('万首歌双向窗口渲染和封面懒加载，前方删歌后锚点保持', result.ok, result)
  check('改名仍按 ID 取数，删除后显示错误且不退回队列', await run(async () => {
    const { part, store, source, tick } = window.meter
    store.rename(source, '改名后')
    await tick()
    if (part('covers').querySelector('.empty')) return false
    store.removePlaylist(source)
    await tick()
    return part('covers').innerText.includes('歌单不存在') && !part('covers').querySelector('.queue-row') && store.state.items.length > 0
  }))
}

async function edit() {
  const m = window.meter
  const { get, click, tick, folder, settings } = m
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = m.store = usePlaylistStore()
  const source = m.source = store.create('海边公路')
  const destination = m.destination = store.create('深夜电台')
  const file = createDemoTone(30)
  const cover = i => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="hsl(' + (i * 61 + 15) + ',45%,33%)"/><circle cx="60" cy="45" r="36" fill="#172933"/><circle cx="60" cy="45" r="15" fill="hsl(' + (i * 61 + 15) + ',70%,65%)"/></svg>')
  for (let i = 0; i < 12; i++) store.addTo(source, {
    id: 's' + i, title: '曲目 ' + (i + 1), artist: '海风乐队', cover: cover(i), source: { kind: 'audio', file },
  })
  store.addTo(destination, { id: 's1', title: '另一首', source: { kind: 'audio', file } })
  const set = async (name, value) => {
    const input = get('.inspect [name="' + name + '"]')
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  m.waitSong = async id => {
    for (let i = 0; i < 80; i++) {
      await tick()
      if (store.state.currentId === id && store.state.status === 'playing') return
    }
    throw Error('播放失败 ' + store.state.status)
  }
  m.part = key => get('.queue-dock [data-part="list.' + key + '"]')
  if (document.querySelectorAll('.design .collection').length !== 3) throw Error('列表预览')
  await click('[data-layer="list.covers"]')
  await set('DataSource', 'playlist')
  await set('PlaylistId', source)
  await set('Direction', 'vertical')
  await click('.layout-editor .undo')
  await set('RowGap', '6')
  await set('RowWidth', '125')
  await click('[name=RowButton]')
  if (document.querySelector('.design [data-part="list.covers"] .play-item')) throw Error('隐藏播放键')
  await click('.layout-editor .undo')
  await set('OnRowActivate', 'PickTrack')
  await set('OnRowActivate1', 'SetVolume')
  await set('OnRowActivate1Value', '33')
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="list.covers"]')
  if (get('[name=PlaylistId]').value !== source || get('[name=Direction]').value !== 'horizontal') throw Error('重载')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return folder.ini.includes('RowGap=6') && folder.ini.includes('RowWidth=125') && folder.ini.includes('PickTrack:@item.id')
}

async function large() {
  const { store, part, source, tick } = window.meter
  store.pause()
  const first = store.playlists.find(p => p.id === source).items[0]
  const items = Array.from({ length: 10000 }, (_, i) => ({ ...first, id: 's' + i, title: '歌曲' + i }))
  // 批量准备数据，避开一万次单独写盘，渲染和选曲仍走正式组件与队列。
  store.library = { ...store.library, playlists: store.playlists.map(p => p.id === source ? { ...p, items } : p) }
  await tick()
  await store.replaceQueueAndPlay(source)
  await tick()
  const horizontal = part('covers').querySelector('.collection')
  const vertical = part('retro').querySelector('.collection')
  const scale = part('covers').closest('.layout-canvas').getBoundingClientRect().width / 648
  horizontal.scrollLeft = 131 * scale * 3000 + 10
  vertical.scrollTop = 24 * scale * 6000
  await tick()
  const visible = () => Array.from(horizontal.querySelectorAll('.entry')).find(el =>
    el.getBoundingClientRect().right > horizontal.getBoundingClientRect().left + 1)?.dataset.id
  const before = visible()
  store.removeTrack('s10', source)
  await tick()
  const after = visible()
  const count = horizontal.querySelectorAll('img').length
  const rows = vertical.querySelectorAll('.queue-row').length
  await store.play('s9500')
  await tick()
  const located = [vertical, horizontal].every(el => el.querySelector('.current')?.parentElement.dataset.id === 's9500')
  store.pause()
  return { before, after, count, rows, located, ok: before === 's3000' && after === before &&
    count > 0 && count < 16 && rows > 0 && rows < 16 && located }
}
