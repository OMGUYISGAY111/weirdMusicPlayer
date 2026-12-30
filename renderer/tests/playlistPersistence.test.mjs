import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LEGACY_PLAYLIST_STORAGE_KEY,
  PLAYLIST_LIBRARY_STORAGE_KEY,
  QUEUE_STORAGE_KEY,
  createPlaylistLibraryPersistence,
  createQueuePersistence,
  libraryFileText,
} from '../src/playlist/persistence.ts'
import { createLibrary, createRecord, parseLibraryText } from '../src/playlist/library.ts'

const track = (id) => ({
  id, title: `歌曲 ${id}`, artist: '作者', cover: 'https://example.com/cover.jpg',
  source: { kind: 'youtube', url: `https://www.youtube.com/watch?v=${id}` },
})

function memoryStorage() {
  const values = new Map()
  return {
    writes: 0,
    getItem(key) { return values.get(key) ?? null },
    setItem(key, value) { values.set(key, value); this.writes++ },
    has(key) { return values.has(key) },
  }
}

test('多列表存档：保存后读回名称、条目、模式、当前曲目、历史和当前列表', () => {
  const storage = memoryStorage()
  const persistence = createPlaylistLibraryPersistence(() => storage)
  const library = {
    activeId: 'p2',
    playlists: [
      createRecord('p1', '通勤', { items: [track('a'), track('b')], mode: 'shuffle' }),
      createRecord('p2', '学习', { items: [track('c')], currentId: 'c', mode: 'repeat-one', history: ['c'] }),
    ],
  }
  persistence.save(library)

  const restored = persistence.load()
  assert.deepEqual(restored.playlists.map((playlist) => playlist.name), ['通勤', '学习'])
  assert.equal(restored.activeId, 'p2')
  assert.deepEqual(restored.playlists[0].items.map((item) => item.id), ['a', 'b'])
  assert.equal(restored.playlists[0].mode, 'shuffle')
  assert.equal(restored.playlists[1].mode, 'repeat-one')
  assert.equal(restored.playlists[1].currentId, 'c')
  assert.deepEqual(restored.playlists[1].history, ['c'])
})

test('旧版单列表存档自动升级成一个「我的音乐」列表，并写成新键', () => {
  const storage = memoryStorage()
  storage.setItem(LEGACY_PLAYLIST_STORAGE_KEY, JSON.stringify({
    version: 1,
    items: [track('a')],
    currentId: 'a',
    mode: 'repeat-all',
    history: ['a'],
  }))
  const persistence = createPlaylistLibraryPersistence(() => storage)

  const library = persistence.load()
  assert.equal(library.playlists.length, 1)
  assert.equal(library.playlists[0].name, '我的音乐')
  assert.deepEqual(library.playlists[0].items.map((item) => item.id), ['a'])
  assert.equal(library.playlists[0].mode, 'repeat-all')
  assert.ok(storage.has(PLAYLIST_LIBRARY_STORAGE_KEY), '升级后应写入新键，避免每次都重新迁移')
  assert.ok(storage.has(LEGACY_PLAYLIST_STORAGE_KEY), '旧键保留，不销毁用户数据')
})

test('存档损坏时报告一次并使用空库，不阻止启动', () => {
  for (const text of ['{broken', 'null', '{"version":2}']) {
    const storage = memoryStorage()
    storage.setItem(PLAYLIST_LIBRARY_STORAGE_KEY, text)
    const reports = []
    const library = createPlaylistLibraryPersistence(() => storage, (message) => reports.push(message)).load()
    assert.equal(library.playlists.length, 1)
    assert.deepEqual(library.playlists[0].items, [])
    assert.equal(reports.length, 1)
    assert.equal(storage.getItem(PLAYLIST_LIBRARY_STORAGE_KEY), text, '损坏存档不覆盖')
  }
})

test('存储不可访问时不抛错；写失败上报错误，后续保存可恢复', () => {
  const inaccessible = createPlaylistLibraryPersistence(() => { throw new Error('SecurityError') })
  assert.doesNotThrow(() => inaccessible.load())

  const storage = memoryStorage()
  let full = true
  const access = () => ({
    getItem: (key) => storage.getItem(key),
    setItem(key, value) { if (full) throw new Error('QuotaExceededError'); storage.setItem(key, value) },
  })
  const reports = []
  const persistence = createPlaylistLibraryPersistence(access, (message) => reports.push(message))
  persistence.save(createLibrary('我的音乐'))
  assert.ok(reports.at(-1).includes('保存失败'))
  full = false
  persistence.save(createLibrary('我的音乐'))
  assert.equal(reports.at(-1), '')
  assert.equal(storage.writes, 1)
})

test('导出文件带版本号和时间戳，能被导入解析', () => {
  const library = {
    activeId: 'p1',
    playlists: [createRecord('p1', '通勤', { items: [track('a')] })],
  }
  const text = libraryFileText(library)
  const file = JSON.parse(text)
  assert.equal(file.version, 2)
  assert.equal(typeof file.exportedAt, 'string')
  const parsed = parseLibraryText(text)
  assert.equal(parsed.playlists[0].name, '通勤')
  assert.deepEqual(parsed.playlists[0].items.map((item) => item.id), ['a'])
})

// ── 播放队列（独立于歌单） ──────────────────────────────────────────────

test('播放队列存档：条目、当前曲目、模式、历史和来源都能读回，且用独立键', () => {
  const storage = memoryStorage()
  const persistence = createQueuePersistence(() => storage)
  persistence.save({
    sourceListId: 'p1',
    items: [track('a'), track('b')],
    currentId: 'b',
    mode: 'shuffle',
    history: ['a', 'b'],
  })
  assert.ok(storage.has(QUEUE_STORAGE_KEY))

  const restored = persistence.load()
  assert.equal(restored.sourceListId, 'p1')
  assert.deepEqual(restored.items.map((item) => item.id), ['a', 'b'])
  assert.equal(restored.currentId, 'b')
  assert.equal(restored.mode, 'shuffle')
  assert.deepEqual(restored.history, ['a', 'b'])
})

test('播放队列存档：扔掉运行期地址、补正当前曲目与历史', () => {
  const storage = memoryStorage()
  storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify({
    version: 1,
    sourceListId: 'p1',
    items: [
      track('a'),
      { id: 'blob', title: '临时', source: { kind: 'audio', url: 'blob:http://x/1' } },
      { id: 'stream', title: '代理', source: { kind: 'audio', url: 'stream://media/1' } },
      { id: 'file', title: '本地文件', source: { kind: 'audio', file: {} } },
    ],
    currentId: 'missing',
    mode: 'nope',
    history: ['a', 'missing', 42],
  }))
  const restored = createQueuePersistence(() => storage).load()
  assert.deepEqual(restored.items.map((item) => item.id), ['a'])
  assert.equal(restored.currentId, null)
  assert.equal(restored.mode, 'sequential')
  assert.deepEqual(restored.history, ['a'])
})

test('播放队列存档：save 也走同一套归一化，历史末尾一定补上当前曲目', () => {
  const storage = memoryStorage()
  const persistence = createQueuePersistence(() => storage)
  // 故意给一个「历史末尾不是当前曲目」的队列 —— 旧实现会原样写下去，只有读回来才被补正
  persistence.save({ sourceListId: null, items: [track('a'), track('b')], currentId: 'b', mode: 'shuffle', history: ['a'] })
  assert.deepEqual(JSON.parse(storage.getItem(QUEUE_STORAGE_KEY)).history, ['a', 'b'])

  const restored = persistence.load()
  assert.equal(restored.currentId, 'b')
  assert.deepEqual(restored.history, ['a', 'b'])
})

test('播放队列存档：内容没变不重复写盘，坏存档不阻止启动', () => {
  const storage = memoryStorage()
  const persistence = createQueuePersistence(() => storage)
  const queue = { sourceListId: null, items: [track('a')], currentId: 'a', mode: 'sequential', history: ['a'] }
  persistence.save(queue)
  persistence.save(queue)
  assert.equal(storage.writes, 1)

  const broken = memoryStorage()
  broken.setItem(QUEUE_STORAGE_KEY, '{broken')
  const reports = []
  const loaded = createQueuePersistence(() => broken, (message) => reports.push(message)).load()
  assert.equal(loaded, null)
  assert.ok(reports.at(-1).includes('无法读取'))
  assert.equal(broken.getItem(QUEUE_STORAGE_KEY), '{broken', '损坏存档不覆盖')
})

test('没有队列存档时返回 null（由仓库按当前歌单种一份）', () => {
  const storage = memoryStorage()
  assert.equal(createQueuePersistence(() => storage).load(), null)
})

test('旧分 P 存档按链接恢复曲目、当前项和历史，保留自定义 ID', () => {
  const storage = memoryStorage()
  const id = 'bilibili:BV1GJ411x7h7'
  const source = { kind: 'bilibili', url: 'https://www.bilibili.com/video/BV1GJ411x7h7/?p=2' }
  const items = [{ id, title: '第二段', source }, { id: 'custom', title: '自定义', source }]
  const old = { items, currentId: id, history: ['custom', id], mode: 'shuffle' }
  storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(old))
  storage.setItem(LEGACY_PLAYLIST_STORAGE_KEY, JSON.stringify(old))
  const queue = createQueuePersistence(() => storage)
  const saved = queue.load()
  const list = createPlaylistLibraryPersistence(() => storage).load().playlists[0]
  for (const data of [saved, list]) {
    assert.deepEqual(data.items.map(item => item.id), [id + ':p2', 'custom'])
    assert.equal(data.currentId, id + ':p2')
    assert.deepEqual(data.history, ['custom', id + ':p2'])
  }
  queue.save({ ...saved, items: [...saved.items, { id, title: '第一段', source: { ...source, url: source.url.split('?')[0] } }] })
  assert.deepEqual(queue.load().items.map(item => item.id), [id + ':p2', 'custom', id])
})
