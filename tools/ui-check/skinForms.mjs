import { readFileSync } from 'node:fs'
import { setupEditor } from './skinBindings.mjs'

export async function checkSkinForms(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/寻声/skin.ini', import.meta.url), 'utf8')
  const run = (fn, ...args) => page.evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  await run(setupEditor, ini, '寻声', 'external:seekradio', { images: {} })
  check('编辑输入与反馈，保存重开，预览不执行任务', await run(edit))
  const hit = async (part, selector = 'button') => {
    const box = await page.box('.queue-dock [data-part="' + part + '"] ' + selector)
    if (!box) throw Error(part + ' ' + selector)
    await page.clickAt(box.cx, box.cy)
    await new Promise(r => setTimeout(r, 230))
  }
  await hit('field.quiet', 'input')
  check('复选框控制静音', await run(() => window.meter.part('field.quiet', 'input').checked))
  await hit('field.quiet', 'input')
  check('音量输入生效，越界恢复，每站条数拒绝小数', await run(async () => {
    const { change, part } = window.meter
    await change('field.level', 'input', '42')
    await change('field.level', 'input', '101')
    await change('field.count', 'input', '7')
    await change('field.count', 'input', '1.5')
    return part('field.level', 'input').value === '42' && part('field.count', 'input').value === '7'
  }))
  await hit('field.query', 'input')
  await page.send('Input.insertText', { text: '晚风' })
  await run(async () => {
    const { change } = window.meter
    await change('field.site', 'select', 'bilibili')
    await change('field.count', 'input', '4')
  })
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await new Promise(r => setTimeout(r, 330))
  check('回车只搜选中站点、展开抽屉、执行中禁止连点', await run(() => {
    const { part, state, requests } = window.meter
    return JSON.stringify(requests) === JSON.stringify([['bilibili', '晚风', 4]]) &&
      state('find') === 'running' && part('submit.find', 'button').disabled && !!part('list.results')
  }))
  check('搜索成功，结果来自共用搜索状态', await run(async () => {
    const { resolve, part, state, tick, song, search } = window.meter
    resolve({ ok: true, items: [song, { ...song, id: 'y', title: '风从海面来', author: '北岸' },
      { ...song, id: 'z', title: '晚风与星光', author: '海风乐队' }] })
    await tick()
    return state('find') === 'success' && search.results.size === 3 && part('list.results').innerText.includes(song.title)
  }))
  async function screenshot(name) {
    if (!process.argv.includes('--screenshots')) return
    const clip = await run(() => {
      const canvas = document.querySelector('.queue-dock .layout-canvas').getBoundingClientRect()
      const menu = document.querySelector('.queue-dock .add-menu')?.getBoundingClientRect()
      if (!menu) return { x: canvas.x, y: canvas.y, width: canvas.width, height: canvas.height, scale: 1 }
      const x = Math.min(canvas.left, menu.left) - 8
      const y = Math.min(canvas.top, menu.top) - 8
      return { x, y, width: Math.max(canvas.right, menu.right) - x + 8, height: Math.max(canvas.bottom, menu.bottom) - y + 8, scale: 1 }
    })
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/' + name + '.png', Buffer.from(data, 'base64'))
  }
  await screenshot('skin-forms')
  await run(async () => {
    const m = window.meter
    m.target = m.store.create('通勤收藏')
    m.current = m.store.create('工作音乐')
    await m.tick()
  })
  const choose = async selector => {
    const box = await page.box('.queue-dock .add-menu ' + selector)
    if (!box) throw Error('找不到目标歌单 ' + selector)
    await page.clickAt(box.cx, box.cy)
    await new Promise(r => setTimeout(r, 150))
  }
  await hit('list.results', '.add-item')
  check('加号打开目标选择菜单，未选之前不写入', await run(() => {
    const menu = document.querySelector('.queue-dock .add-menu')
    return menu?.innerText.includes('通勤收藏') && menu.innerText.includes('工作音乐') &&
      menu.contains(document.activeElement) && window.meter.store.playlists.every(p => !p.items.length)
  }))
  await screenshot('playlist-target')
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  check('Esc 取消并返回加号，歌单不变', await run(async () => {
    const { store, tick } = window.meter
    await tick()
    return !document.querySelector('.add-menu') && document.activeElement.matches('.add-item') && store.playlists.every(p => !p.items.length)
  }))
  await hit('list.results', '.add-item')
  const target = '.add-menu-item:has([title="通勤收藏"])'
  await choose(target)
  check('加入非当前歌单，不切换、不播放', await run(() => {
    const { store, target, current, song, part } = window.meter
    return store.playlists.find(p => p.id === target).items[0]?.title === song.title &&
      store.activeId === current && !store.active.items.length && !store.currentTrack &&
      part('list.results').innerText.includes('已加入「通勤收藏」')
  }))
  await hit('list.results', '.add-item')
  await choose(target)
  check('重复加入只提示已有，不重复写入', await run(() => {
    const { store, target, part } = window.meter
    return store.playlists.find(p => p.id === target).items.length === 1 && part('list.results').innerText.includes('里已有')
  }))
  await hit('list.results', '[data-row-index="1"] .add-item')
  await choose('.add-menu-new')
  check('新建歌单只加入点击的第二首，保留当前选择', await run(() => {
    const { store, current } = window.meter
    return store.playlists.at(-1).items[0]?.title === '风从海面来' && store.activeId === current && !store.currentTrack
  }))
  await hit('list.results', '.play-item')
  check('立即播放后可以下载当前歌曲', await run(async () => {
    const { store, part, tick } = window.meter
    for (let i = 0; i < 50 && store.state.status !== 'playing'; i++) await tick()
    return store.state.status === 'playing' && !part('submit.save', 'button').disabled
  }))
  await hit('submit.save')
  check('下载等待、失败、重试、成功，不显示模拟百分比', await run(async () => {
    const m = window.meter
    const button = m.part('submit.save', 'button')
    if (m.state('save') !== 'running' || button.innerText.includes('%') || !button.disabled) return false
    m.resolve({ ok: false, error: '模拟失败' })
    await m.tick()
    if (m.state('save') !== 'failure' || button.innerText !== '再次下载') return false
    button.click()
    m.resolve({ ok: true, fileName: '晚风.wav', path: 'test' })
    await m.tick()
    return m.state('save') === 'success' && button.title.includes('晚风.wav')
  }))
  check('导入取消恢复空闲，导出期间互斥，文件错误可见', await run(async () => {
    const m = window.meter
    m.part('submit.read', 'button').click()
    await m.tick()
    if (m.state('read') !== 'running' || !m.part('submit.write', 'button').disabled) return false
    m.resolve({ ok: true, canceled: true })
    await m.tick()
    if (m.state('read') !== 'idle') return false
    m.part('submit.write', 'button').click()
    await m.tick()
    if (!m.part('submit.read', 'button').disabled) return false
    m.resolve({ ok: false, error: '文件占用' })
    await m.tick()
    return m.state('write') === 'failure' && m.part('submit.write', 'button').title.includes('文件占用')
  }))
  await hit('toggle.results')
  await hit('submit.find')
  check('再次展开，失败不显示旧行，链接模式切换', await run(async () => {
    const m = window.meter
    m.resolve({ ok: false, items: [], error: '连接失败' })
    await m.tick()
    if (m.state('find') !== 'failure' || m.part('list.results', '.queue-row')) return false
    await m.change('field.method', 'select', 'link')
    const input = m.part('field.query', 'input')
    input.value = 'https://www.bilibili.com/video/BV1xx411c7mD'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await m.tick()
    m.part('submit.find', 'button').click()
    await m.tick()
    return m.state('find') === 'success' && m.part('list.results').innerText.includes('链接曲目')
  }))
  await hit('list.results', '.add-item')
  await hit('field.query', 'input')
  check('点菜单外取消，不写入歌曲', await run(() =>
    !document.querySelector('.add-menu') && !window.meter.store.active.items.length))
  check('普通搜索页仍可在菜单中选择目标歌单', await run(async () => {
    const { click, store } = window.meter
    await click('.results.page .vs-add')
    await click('body > .add-menu .add-menu-item:has([title="工作音乐"])')
    return store.active.items[0]?.title === '链接曲目'
  }))
  check('播放器搜索面板选择歌单后保留面板', await run(async () => {
    const { click, tick } = window.meter
    await click('.queue-dock .more-btn')
    await click('.more-panel [data-feature="search"]')
    await click('.feature-panel .vs-add')
    const target = document.querySelector('.feature-panel .add-menu-item:has([title="通勤收藏"])')
    if (!target) return false
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    target.click()
    await tick()
    const { store, target: id } = window.meter
    return document.querySelector('.feature-panel')?.innerText.includes('已加入「通勤收藏」') &&
      store.playlists.find(p => p.id === id).items[1]?.title === '链接曲目'
  }))
}

async function edit() {
  const m = window.meter
  const { click, tick, get, settings } = m
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { useSearchStore } = await import('/src/stores/search.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  m.store = usePlaylistStore()
  m.search = useSearchStore()
  m.requests = []
  m.song = { source: 'bilibili', id: 'x', title: '晚风电台', author: '远方乐团', url: 'https://www.bilibili.com/video/BV1xx411c7mD' }
  const streamUrl = URL.createObjectURL(createDemoTone(35))
  const wait = () => new Promise(resolve => { m.resolve = data => resolve(JSON.stringify(data)) })
  Object.assign(window.hostApi, {
    searchMedia(...args) { m.requests.push(args); return wait() },
    resolveMedia: async () => JSON.stringify({ ok: true, streamUrl }),
    getVideoInfo: async () => JSON.stringify({ ok: true, item: { ...m.song, title: '链接曲目' } }),
    downloadTrack: wait, importPlaylists: wait, exportPlaylists: wait,
  })
  const change = async (el, value) => {
    el.value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await click('[data-layer="field.count"]')
  await change(get('.inspect [name=fieldBind]'), 'artist')
  await click('.layout-editor .undo')
  await click('[data-layer="submit.save"]')
  await change(get('.inspect [name=failureText]'), '再次下载')
  await click('.save-layout')
  await click('.edit-layout')
  await click('[data-layer="submit.save"]')
  const saved = get('.inspect [name=failureText]').value === '再次下载' &&
    get('.design [data-part="submit.read"] button').disabled && m.folder.ini.includes('FieldBind=limit')
  await click('.layout-editor .back')
  settings.hide()
  await tick()
  m.part = (key, selector = '') => document.querySelector('.queue-dock [data-part="' + key + '"] ' + selector)
  m.change = (key, selector, value) => change(m.part(key, selector), value)
  m.state = key => m.part('submit.' + key, 'button').dataset.taskState
  return saved && !m.requests.length && !m.resolve && !m.part('list.results')
}
