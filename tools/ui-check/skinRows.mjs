import { setupEditor } from './skinBindings.mjs'

export async function checkSkinRows(page, check) {
  const ini = `[Skin]
Id=rows
Name=随身歌单
[Window]
Width=560
Height=172
Background=#24394B
[Colors]
Icon=#D5F7F0
Accent=#38BEA8
[Play]
X=40
Y=60
[Volume]
X=430
Y=64
Width=115`
  await page.evaluate('(' + setupEditor.toString() + ')(' + JSON.stringify(ini) + ', "随身歌单", "external:rows")')
  const run = fn => page.evaluate('(' + fn.toString() + ')()')
  check('双行歌单预览、字段调整、样式切换、撤销和状态配色', await run(editRows))
  if (process.argv.includes('--screenshots')) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/queue-rows.png', Buffer.from(data, 'base64'))
  }
  check('自定义歌曲行绑定当前列表项，支持重排和撤销', await run(bindRow))
  check('保存重开保留行配置和动作，空队列不显示预览歌曲', await run(saveRows))
  const volume = await page.box('.queue-dock [data-part="volume"] input')
  await page.clickAt(volume.cx, volume.cy)
  check('播放本地 WAV，当前曲目有时长和状态', await run(startQueue))
  const row = '.queue-dock .custom-rows .queue-row'
  const { cx: x, cy: y } = await page.box(row, 1)
  await page.clickAt(x, y)
  check('单击只选中，当前歌曲不变', await run(() => {
    const { store, get } = window.meter
    return store.state.currentId === 'first' && store.state.status === 'playing' &&
      get('.queue-dock .mp-volume input').valueAsNumber !== .33 &&
      get('.queue-dock .queue-row.selected [data-field=title]').textContent === '街角'
  }))
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 2 })
  }
  check('双击切歌一次，清除待选状态', await run(async () => {
    await window.meter.waitSong('second')
    return window.meter.picks === 1 && !document.querySelector('.queue-dock .selected.queue-row') &&
      window.meter.get('.queue-dock .mp-volume input').valueAsNumber === .33
  }))
  await page.clickAt(x, y)
  check('选中后切换歌单，清除待选并隔离同 ID 曲目的播放状态', await run(switchList))
  await page.clickAt(volume.cx, volume.cy)
  const other = await page.box(row, 0)
  await page.clickAt(other.cx, other.cy)
  for (const type of ['keyDown', 'keyUp']) {
    await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' })
  }
  check('回车从其他歌单播放并回到当前队列', await run(async () => {
    const { waitSong, store, get, destination } = window.meter
    await waitSong('third')
    return store.playerListId === destination && get('.queue-dock .embedded-queue select').value === '' &&
      get('.queue-dock .mp-volume input').valueAsNumber === .33
  }))
  check('切换为单击播放，取消选中配色，预览不影响真实歌曲', await run(singleMode))
  const last = await page.box(row, 1)
  await page.clickAt(last.cx, last.cy)
  check('单击直接播放', await run(async () => {
    await window.meter.waitSong('second')
    return !document.querySelector('.queue-dock .queue-row[aria-pressed]')
  }))
  await page.clickAt(last.cx, last.cy)
  check('当前曲目再次单击暂停', await run(() =>
    window.meter.get('.queue-dock .current [data-field=status]').textContent === '已暂停'))
  await page.clickAt(last.cx, last.cy)
  check('再单击当前曲目恢复播放', await run(async () => {
    await window.meter.waitSong('second')
    return window.meter.get('.queue-dock .current [data-field=status]').textContent === '正在播放'
  }))
}

async function editRows() {
  const { get, click, tick } = window.meter
  const set = window.meter.change = async (selector, value) => {
    const input = get(selector)
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await click('.templates summary')
  await set('.templates select', '双行歌单')
  await click('.templates .insert')
  const queue = '.design .custom-rows'
  const current = () => get(queue + ' .current')
  if (get(queue).children.length !== 3 || !current().querySelector('.art')) throw Error('示例歌曲')
  await click('[aria-label="右移序号"]')
  if (current().querySelector('.line span').dataset.field !== 'title') throw Error('调整顺序')
  await click('.layout-editor .undo')
  await click('[aria-label="歌手换行"]')
  if (!current().querySelector('.line:first-child [data-field=artist]')) throw Error('字段换行')
  await click('.layout-editor .undo')
  await click('[aria-label="移除播放状态"]')
  await set('[aria-label="第2行添加字段"]', 'status')
  await click('[name=RowCover]')
  if (current().querySelector('.art')) throw Error('隐藏封面')
  await click('[name=RowCover]')
  await set('[name=rowPreset]', '')
  if (document.querySelector(queue) || !get('.design .embedded-tracks')) throw Error('原始样式')
  await click('.layout-editor .undo')
  await set('[name=RowHeight]', '999')
  if (get('[name=RowHeight]').value !== '40') throw Error('越界行高未还原')
  await set('[name=RowHeight]', '39')
  await set('[name=SelectedBackground]', '#3b4869')
  await click('.layout-editor .undo')
  await click('.layout-editor .redo')
  await click('[aria-label="恢复默认选中底色"]')
  if (get('[name=SelectedBackground]').value === '#3b4869') throw Error('恢复默认配色')
  await click('.layout-editor .undo')
  get('.inspect').scrollTop = 0
  const selected = get(queue + ' .queue-row.selected')
  await Promise.all(selected.getAnimations().map(animation => animation.finished))
  const color = getComputedStyle(selected).backgroundColor
  if (color !== 'rgb(59, 72, 105)') throw Error('选中底色 ' + color)
  return current().querySelector('[data-field=status]').textContent && get('[name=RowHeight]').value === '39'
}

async function bindRow() {
  const { get, change, click } = window.meter
  await click('.interaction summary')
  if (document.querySelector('.interaction [name=OnClick]')) throw Error('队列不能绑定普通单击')
  await change('[name=OnRowActivate]', 'PickTrack')
  if (!get('.interaction .source-hint').textContent.includes('歌曲 ID')) throw Error('当前项来源')
  await change('[name=OnRowActivate1]', 'SetVolume')
  await change('[name=OnRowActivate1Value]', '33')
  await click('.interaction .step button')
  if (get('[name=OnRowActivate1]').value !== 'PickTrack') throw Error('歌曲 ID 随动作排序')
  await click('.layout-editor .undo')
  return get('[name=OnRowActivate]').value === 'PickTrack' && get('[name=OnRowActivate1Value]').value === '33'
}

async function saveRows() {
  const { get, click, settings, tick } = window.meter
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="queue"]')
  if (get('[name=OnRowActivate]').value !== 'PickTrack' || get('[name=OnRowActivate1Value]').value !== '33') throw Error('动作重开')
  if (get('[name=RowHeight]').value !== '39' || get('[name=SelectedBackground]').value !== '#3b4869') throw Error('保存重扫')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  return get('.queue-dock .custom-rows .empty').textContent === '暂无歌曲'
}

async function startQueue() {
  const { get, tick } = window.meter
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const store = window.meter.store = usePlaylistStore()
  const source = store.create('去程')
  const destination = window.meter.destination = store.create('回程')
  const add = (list, id, title) => store.addTo(list, { id, title, artist: '乐队', source: { kind: 'audio', file: createDemoTone(30) } })
  add(source, 'first', '车站')
  add(source, 'second', '街角')
  add(destination, 'third', '夜航')
  add(destination, 'second', '街角')
  const wait = window.meter.waitSong = async id => {
    for (let n = 0; n < 100; n++) {
      await tick()
      if (store.state.currentId === id && store.state.status === 'playing') return
    }
    throw Error(get('.queue-dock').innerText)
  }
  await store.playFrom(source, 'first')
  await wait('first')
  window.meter.picks = 0
  store.$onAction(({ name }) => { if (name === 'play') window.meter.picks++ })
  return get('.queue-dock .current [data-field=status]').textContent === '正在播放' &&
    get('.queue-dock .current [data-field=duration]').textContent === '0:30'
}

async function switchList() {
  if (!document.querySelector('.queue-dock .queue-row.selected')) throw Error('待选丢失')
  await window.meter.change('.queue-dock .embedded-queue select', window.meter.destination)
  return !document.querySelector('.queue-dock .queue-row:is(.current, .selected)') && window.meter.store.state.currentId === 'second'
}

async function singleMode() {
  const { settings, click, change, tick, store } = window.meter
  settings.open = true
  await tick()
  await click('.edit-layout')
  await click('[data-layer="queue"]')
  await change('[name=OnRowActivate1]', '')
  await change('[name=OnRowActivate]', '')
  await change('[name=RowAction]', 'single')
  if (document.querySelector('[name=SelectedBackground]')) throw Error('选中配色')
  await click('.save-layout')
  settings.hide()
  await tick()
  return store.state.currentId === 'third' && store.state.status === 'playing'
}
