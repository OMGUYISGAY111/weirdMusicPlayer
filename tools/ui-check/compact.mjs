import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { QUEUE_STORAGE_KEY, PLAYLIST_LIBRARY_STORAGE_KEY } from '../../renderer/src/playlist/persistence.ts'

// 只在 searchBar.mjs 创建的临时浏览器配置中执行。用本地静音 WAV 驱动真实 Audio。
function silentWave() {
  const bytes = 8000 * 60
  const wav = Buffer.alloc(44 + bytes, 128)
  wav.write('RIFF')
  wav.writeUInt32LE(bytes + 36, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(bytes, 40)
  return wav
}

export async function checkCompact(page, check) {
  const { evaluate, clickAt, box, send } = page
  const wait = async expression => {
    for (let i = 0; i < 60; i++) {
      if (await evaluate(expression)) return
      await sleep(100)
    }
    throw new Error('等待超时 ' + expression)
  }
  const click = async selector => {
    const point = await box(selector)
    if (!point) throw new Error('找不到 ' + selector)
    await clickAt(point.cx, point.cy)
  }
  const menu = async id => {
    await click('.queue-dock .more-btn')
    await click('.more-panel [data-feature="' + id + '"]')
  }
  const escape = async () => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape' })
    await sleep(120)
  }
  const visible = selector => evaluate('!!document.querySelector(' + JSON.stringify(selector) + ')?.getClientRects().length')
  const capture = async name => {
    if (!process.argv.includes('--screenshots')) return
    const { mkdir, writeFile } = await import('node:fs/promises')
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/' + name + '.png', Buffer.from(data, 'base64'))
  }
  const fits = () => evaluate(`[...document.querySelectorAll('.player-frame,.feature-panel,.library-content,.page.embedded')].every(el => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1
  })`)
  await menu('compact')
  check('空队列也能进入紧凑模式', await visible('.is-compact .mp-play:disabled') && !await visible('.shell-content'))
  const wave = silentWave()
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wave.length })
    response.end(wave)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const item = { id: 'sample', title: '本地测试曲目', artist: '音乐播放器',
      source: { kind: 'audio', url: 'http://127.0.0.1:' + server.address().port + '/sample.wav' } }
    const list = { id: 'sample-list', name: '测试歌单', items: [item], currentId: item.id, history: [item.id] }
    const set = (key, data) => evaluate(`localStorage.setItem('${key}', JSON.stringify(${JSON.stringify(data)}))`)
    await set(PLAYLIST_LIBRARY_STORAGE_KEY, { version: 2, activeId: list.id, playlists: [list] })
    await set(QUEUE_STORAGE_KEY, { ...list, version: 1, sourceListId: list.id })
    await send('Page.reload')
    await sleep(500)
    await wait('!!document.querySelector(".is-compact .mp-play:enabled")')
    await click('.mp-play')
    await wait('document.querySelector(".mp-play").ariaLabel === "暂停"')
    await wait('Number(document.querySelector(".mp-progress").ariaValueNow) > 0')
    const before = await evaluate('Number(document.querySelector(".mp-progress").ariaValueNow)')
    await capture('compact')
    await click('.search-btn')
    await send('Input.insertText', { text: '保留搜索词' })
    await click('[aria-label="关闭搜索"]')
    await menu('library')
    await capture('compact-library')
    check('歌单面板显示原有曲目且未超出窗口', await visible('.library-panel .playlist li.current') && await fits())
    await click('.library-panel .side-add')
    await click('.library-panel .actions button')
    await send('Input.insertText', { text: '新名字' })
    await click('.library-panel h2')
    check('新建和重命名不跳转页面', await evaluate('document.querySelector(".library-panel h1").textContent === "新名字" && location.hash.startsWith("#/search")'))
    await click('.library-panel .side-menu-btn')
    await click('.library-panel .side-menu-item:nth-of-type(2)')
    check('追加到队列后歌单浮层保留', await visible('.library-panel .side-note') && !await visible('.side-menu'))
    await click('.library-panel .side-transfer button:last-child')
    check('导出对话框能在浮层内打开', await visible('.export-card'))
    await escape()
    check('Esc 仅关闭最上层导出框', !await visible('.export-card') && await visible('.library-panel'))
    await escape()
    await menu('settings')
    await click('.settings-card .mode-picker button:last-child')
    await click('.settings-close')
    check('紧凑模式能切换随身听皮肤', await visible('.is-compact .aqua'))
    await menu('compact')
    check('返回完整页面，搜索词仍在', await visible('.app-header') && await visible('.side') &&
      await evaluate('document.querySelector(".app-header input").value === "保留搜索词"'))
    const after = await evaluate('document.querySelector(".lcd input").valueAsNumber')
    check('切换模式和皮肤后仍连续播放', after > before && await evaluate('document.querySelector(".mp-play").ariaLabel === "暂停"'), { before, after })
    await click('.side-link')
    await wait('!!document.querySelector(".shell-content .page")')
    await send('Emulation.setDeviceMetricsOverride', { width: 760, height: 520, deviceScaleFactor: 1, mobile: false })
    await menu('library')
    await capture('full-library-small')
    check('最小宿主窗口内仍可管理歌单', await visible('.library-panel') && await fits())
    await escape()
    await menu('compact')
    await click('.queue-btn')
    check('紧凑模式仍能打开同一播放队列', await visible('.queue-row.current') && await fits())
    await escape()
    await menu('compact')
    check('返回之前的歌单详情页', await visible('.shell-content .playlist') && await evaluate('location.hash.includes("/playlist/sample-list")'))
    await menu('compact')
    await menu('library')
    await click('.library-panel .side-link')
    await click('.library-panel .danger-outline')
    await click('.library-panel .danger')
    await escape()
    await menu('compact')
    check('删除当前页对应歌单时切换到有效页面，队列仍在播放',
      await evaluate('document.querySelector(".shell-content h1")?.textContent === "新名字" && document.querySelector(".mp-play").ariaLabel === "暂停"'))
    await click('.side-nav a')
    await wait('location.hash === "#/search" && !!document.querySelector(".shell-content .results")')
    check('从歌单返回搜索页后队列仍在播放', await evaluate('document.querySelector(".mp-play").ariaLabel === "暂停"'))
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
