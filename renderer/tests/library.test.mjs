import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PLAYLIST_NAME,
  activeRecord,
  appendItems,
  createLibrary,
  createRecord,
  insertAfterCurrent,
  mergeLibrary,
  mergeTrackMetadata,
  moveTrackBefore,
  orderQueueByList,
  normalizeCursor,
  normalizeLibrary,
  normalizeName,
  normalizeRecord,
  parseLibraryText,
  pushHistory,
  sameOrder,
  selectPlaylists,
  serializeLibrary,
  toPlaylistData,
  uniqueName,
} from '../src/playlist/library.ts'

const track = (id, kind = 'youtube') => ({
  id,
  title: `歌曲 ${id}`,
  artist: '作者',
  cover: 'https://example.com/cover.jpg',
  source: kind === 'audio'
    ? { kind: 'audio', url: `https://example.com/${id}.mp3` }
    : { kind, url: `https://www.bilibili.com/video/BV1GJ411x7h7` },
})

test('空库自带一个可用的默认列表', () => {
  const library = createLibrary()
  assert.equal(library.playlists.length, 1)
  assert.equal(library.playlists[0].name, DEFAULT_PLAYLIST_NAME)
  assert.equal(activeRecord(library).id, library.activeId)
  assert.deepEqual(library.playlists[0].items, [])
})

test('名称去空格、限长，重名自动加序号', () => {
  assert.equal(normalizeName('  我的  音乐 '), '我的 音乐')
  assert.equal(normalizeName('   ', '兜底'), '兜底')
  assert.equal(normalizeName('x'.repeat(80)).length, 40)
  assert.equal(uniqueName(['通勤'], '通勤'), '通勤 2')
  assert.equal(uniqueName(['通勤', '通勤 2'], '通勤'), '通勤 3')
  assert.equal(uniqueName([], '通勤'), '通勤')
})

test('pushHistory：当前曲目已在末尾就不重复追加，并且始终截到 100 条以内', () => {
  assert.deepEqual(pushHistory(['a'], 'b'), ['a', 'b'])
  assert.deepEqual(pushHistory(['a', 'b'], 'b'), ['a', 'b'])
  assert.deepEqual(pushHistory([], 'a'), ['a'])
  assert.deepEqual(pushHistory(['a'], null), ['a'])

  const long = Array.from({ length: 150 }, (_, index) => `t${index}`)
  assert.equal(pushHistory(long, 't149').length, 100) // 已在末尾也要受上限约束
  assert.equal(pushHistory(long, 'new').at(-1), 'new')
})

test('normalizeCursor：当前曲目必须在条目里，历史只留存在的 id 且末尾等于当前曲目', () => {
  const { items, currentId, history } = normalizeCursor(
    [track('a'), track('b'), track('a')], // 重复 id 丢掉
    'missing', // 不在条目里 → null
    ['a', 'missing', 42], // 坏值丢掉
  )
  assert.deepEqual(items.map((item) => item.id), ['a', 'b'])
  assert.equal(currentId, null)
  assert.deepEqual(history, ['a'])

  // 历史末尾不是当前曲目时补上 —— 随机播放的「上一首」靠这个不变量
  const kept = normalizeCursor([track('a'), track('b')], 'a', ['b'])
  assert.equal(kept.currentId, 'a')
  assert.deepEqual(kept.history, ['b', 'a'])
})

test('normalizeCursor：历史最多保留 100 条，补上当前曲目后仍不超过', () => {
  const many = Array.from({ length: 120 }, (_, index) => track(`t${index}`))
  const { history } = normalizeCursor(many, 't119', many.map((item) => item.id))
  assert.equal(history.length, 100)
  assert.equal(history.at(-1), 't119')
})

test('单条列表：修正模式、当前曲目和历史，丢弃坏条目与重复条目', () => {
  const record = normalizeRecord({
    id: 'p1',
    name: '通勤',
    items: [null, {}, track('a'), track('a'), { ...track('bad'), source: { kind: 'unknown', url: 'https://example.com' } }, track('b')],
    currentId: 'missing',
    mode: 'unknown',
    history: ['missing', 'a', 42, 'b'],
  }, '兜底', 'fallback-id')
  assert.deepEqual(record.items.map((item) => item.id), ['a', 'b'])
  assert.equal(record.name, '通勤')
  assert.equal(record.currentId, null)
  assert.equal(record.mode, 'sequential')
  assert.deepEqual(record.history, ['a', 'b'])

  const withCurrent = normalizeRecord({ items: [track('a'), track('b')], currentId: 'b', history: ['a'] }, 'x', 'y')
  assert.equal(withCurrent.currentId, 'b')
  assert.deepEqual(withCurrent.history, ['a', 'b']) // 历史末尾必须对应当前项
})

test('列表库：去重 id、补默认 activeId、没有列表时补一个', () => {
  const library = normalizeLibrary({
    activeId: 'missing',
    playlists: [
      { id: 'p1', name: 'A', items: [track('a')] },
      { id: 'p1', name: 'A', items: [] },
    ],
  })
  assert.equal(library.playlists.length, 2)
  assert.notEqual(library.playlists[0].id, library.playlists[1].id)
  assert.notEqual(library.playlists[0].name, library.playlists[1].name)
  assert.equal(library.activeId, library.playlists[0].id)

  assert.equal(normalizeLibrary({ playlists: [] }).playlists.length, 1)
  assert.equal(normalizeLibrary({ playlists: 'nope' }), null)
})

test('存档序列化：运行期 File / blob / stream 地址不写入，示例字段保持稳定', () => {
  const library = {
    activeId: 'p1',
    playlists: [
      createRecord('p1', '我的音乐', {
        items: [
          track('video'),
          { ...track('local'), source: { kind: 'audio', file: new File(['a'], 'test.wav') } },
          { ...track('blob'), source: { kind: 'audio', url: 'blob:https://example.com/1' } },
          { ...track('stream'), source: { kind: 'audio', url: 'stream://media/1' } },
          { ...track('direct', 'audio') },
        ],
        currentId: 'local',
        history: ['video', 'local'],
      }),
    ],
  }
  const text = serializeLibrary(library)
  assert.ok(!text.includes('blob:') && !text.includes('stream:') && !text.includes('test.wav'))
  const parsed = parseLibraryText(text)
  assert.deepEqual(parsed.playlists[0].items.map((item) => item.id), ['video', 'direct'])
  assert.equal(parsed.playlists[0].currentId, null)
  assert.deepEqual(parsed.playlists[0].history, ['video'])
  // 相同数据序列化结果一致（store 用它判断「要不要写盘」）
  assert.equal(serializeLibrary(parsed), text)
})

test('导入解析兼容：整库 / 旧版单列表 / 裸列表对象', () => {
  const whole = parseLibraryText(JSON.stringify({
    version: 2,
    activeId: 'p1',
    playlists: [{ id: 'p1', name: '通勤', items: [track('a')] }],
  }))
  assert.equal(whole.playlists.length, 1)
  assert.equal(whole.playlists[0].name, '通勤')

  const legacy = parseLibraryText(JSON.stringify({
    version: 1,
    items: [track('a'), track('b')],
    currentId: 'b',
    mode: 'shuffle',
    history: ['a', 'b'],
  }))
  assert.equal(legacy.playlists.length, 1)
  assert.equal(legacy.playlists[0].name, '导入的列表')
  assert.equal(legacy.playlists[0].mode, 'shuffle')
  assert.equal(legacy.playlists[0].currentId, 'b')

  const bare = parseLibraryText(JSON.stringify({ name: '学习', items: [track('a')] }))
  assert.equal(bare.playlists[0].name, '学习')

  for (const text of ['{broken', 'null', '[]', '{"version":2,"playlists":[]}', '{"hello":1}']) {
    assert.throws(() => parseLibraryText(text), Error, text)
  }
})

test('合并导入：保留原列表，新列表重新生成 id，同名自动加序号', () => {
  const target = createLibrary('我的音乐')
  target.playlists[0].items = [track('a')]
  const imported = {
    activeId: 'x1',
    playlists: [
      createRecord('x1', '我的音乐', { items: [track('b')] }),
      createRecord('x2', '通勤', { items: [track('c')] }),
    ],
  }
  const merged = mergeLibrary(target, imported)
  assert.deepEqual(merged.names, ['我的音乐 2', '通勤'])
  assert.deepEqual(merged.library.playlists.map((playlist) => playlist.name), ['我的音乐', '我的音乐 2', '通勤'])
  assert.deepEqual(merged.library.playlists[1].items.map((item) => item.id), ['b'])
  assert.equal(merged.library.activeId, target.activeId)
  assert.equal(new Set(merged.library.playlists.map((playlist) => playlist.id)).size, 3)
})

test('toPlaylistData 只给播放核心需要的字段', () => {
  const record = createRecord('p1', '通勤', { items: [track('a')], mode: 'repeat-all', currentId: 'a', history: ['a'] })
  assert.deepEqual(toPlaylistData(record), {
    items: record.items,
    currentId: 'a',
    mode: 'repeat-all',
    history: ['a'],
  })
})

test('追加到队列：新歌接在后面，队列里已有的歌移到新位置而不是重复插入', () => {
  const queueItems = [track('a'), track('b'), track('c')]
  const incoming = [track('c'), track('d'), track('b')]
  const { items, added, moved } = appendItems(queueItems, incoming)
  assert.deepEqual(items.map((item) => item.id), ['a', 'c', 'd', 'b'])
  assert.equal(added, 1)
  assert.equal(moved, 2)
  // 每个 id 只出现一次
  assert.equal(new Set(items.map((item) => item.id)).size, items.length)
})

test('追加到队列：重复条目只用新列表补全缺的信息，不覆盖队列里已有的', () => {
  const queueItems = [{ ...track('a'), artist: undefined, cover: undefined }]
  const incoming = [{ ...track('a'), artist: '新作者', cover: 'https://i.example/new.jpg' }]
  const { items } = appendItems(queueItems, incoming)
  assert.equal(items[0].artist, '新作者')
  assert.equal(items[0].cover, 'https://i.example/new.jpg')

  const kept = appendItems([{ ...track('b'), artist: '旧作者' }], [{ ...track('b'), artist: '新作者' }]).items
  assert.equal(kept[0].artist, '旧作者')
})

test('追加到队列：全在队列里且顺序没变时结果原样返回；空列表不改变队列', () => {
  const queueItems = [track('a'), track('b')]
  const same = appendItems(queueItems, [track('b')])
  assert.deepEqual(same.items.map((item) => item.id), ['a', 'b'])
  assert.equal(same.added, 0)
  assert.equal(same.moved, 1)

  const empty = appendItems(queueItems, [])
  assert.deepEqual(empty.items.map((item) => item.id), ['a', 'b'])
  assert.equal(empty.added, 0)
  assert.equal(empty.moved, 0)
})

test('mergeTrackMetadata：标题可被新值替换（占位 → 真实），作者 / 封面保留已有的', () => {
  const placeholder = { ...track('a'), title: 'B站 视频 · BV1GJ411x7h7', artist: '旧作者', cover: 'https://i.example/old.jpg' }
  const merged = mergeTrackMetadata(placeholder, { ...track('a'), title: '真实标题', artist: '新作者', cover: 'https://i.example/new.jpg' })
  assert.equal(merged.title, '真实标题')
  assert.equal(merged.artist, '旧作者')
  assert.equal(merged.cover, 'https://i.example/old.jpg')
})

test('mergeTrackMetadata：已有值优先，只补全缺失字段', () => {
  const base = { ...track('a'), artist: '已有作者', cover: 'https://i.example/old.jpg' }
  assert.equal(mergeTrackMetadata(base, track('a')), base) // 没有可补的字段时原对象不变
  const filled = mergeTrackMetadata({ ...track('b'), artist: undefined, cover: undefined }, { ...track('b'), artist: '新作者', cover: 'https://i.example/new.jpg' })
  assert.equal(filled.artist, '新作者')
  assert.equal(filled.cover, 'https://i.example/new.jpg')
})

test('sameOrder：只比 id 顺序，不比条目内容', () => {
  const a = track('a')
  const b = track('b')
  assert.equal(sameOrder([a, b], [track('a'), track('b')]), true)
  // 内容被补全不算顺序变化 —— 追加 / 下一首播放正是靠这一点才不误报「已移动」
  assert.equal(sameOrder([a, b], [{ ...a, title: '改了标题' }, b]), true)
  assert.equal(sameOrder([a, b], [b, a]), false)
  assert.equal(sameOrder([a, b], [a]), false)
  assert.equal(sameOrder([a], [a, b]), false)
  assert.equal(sameOrder([], []), true)
})

test('下一首播放：插到当前曲目后面；队列里已有的歌移过去，不重复', () => {
  const queue = [track('a'), track('b'), track('c')]
  const fresh = insertAfterCurrent(queue, 'a', track('x'))
  assert.deepEqual(fresh.items.map((item) => item.id), ['a', 'x', 'b', 'c'])
  assert.equal(fresh.moved, false)

  const moved = insertAfterCurrent(queue, 'a', track('c'))
  assert.deepEqual(moved.items.map((item) => item.id), ['a', 'c', 'b'])
  assert.equal(moved.moved, true)
  assert.equal(new Set(moved.items.map((item) => item.id)).size, moved.items.length)

  const last = insertAfterCurrent(queue, 'c', track('x'))
  assert.deepEqual(last.items.map((item) => item.id), ['a', 'b', 'c', 'x'])
})

test('下一首播放：没有当前曲目 / 当前曲目不在队列 / 就是当前曲目 / 空队列', () => {
  // 没有当前曲目 → 最前面
  assert.deepEqual(insertAfterCurrent([track('a'), track('b')], null, track('x')).items.map((item) => item.id), ['x', 'a', 'b'])
  // 当前曲目已经不在队列里 → 最前面
  assert.deepEqual(insertAfterCurrent([track('a')], 'gone', track('x')).items.map((item) => item.id), ['x', 'a'])
  // 就是当前曲目 → 队列不动
  const self = insertAfterCurrent([track('a'), track('b')], 'a', track('a'))
  assert.deepEqual(self.items.map((item) => item.id), ['a', 'b'])
  assert.equal(self.moved, false)
  // 空队列
  assert.deepEqual(insertAfterCurrent([], null, track('x')).items.map((item) => item.id), ['x'])
})

test('下一首播放：重复条目用队列里已有的信息，只补全缺的字段', () => {
  const queue = [{ ...track('a'), artist: '队列作者' }]
  const { items } = insertAfterCurrent(queue, 'a', { ...track('b'), title: 'B' })
  assert.equal(items.length, 2)
  const movedIn = insertAfterCurrent(queue, 'a', { ...track('a'), artist: '新作者' }).items
  assert.equal(movedIn[0].artist, '队列作者')
})

test('导出勾选：只留选中的列表，顺序按原库，一份没选返回 null', () => {
  const library = {
    activeId: 'p1',
    playlists: [createRecord('p1', '通勤'), createRecord('p2', '学习'), createRecord('p3', '跑步')],
  }

  const subset = selectPlaylists(library, ['p3', 'p1'])
  assert.deepEqual(subset.playlists.map((playlist) => playlist.id), ['p1', 'p3'])
  assert.equal(subset.activeId, 'p1')

  assert.deepEqual(selectPlaylists(library, ['p2']).playlists.map((playlist) => playlist.name), ['学习'])
  assert.equal(selectPlaylists(library, ['nope']), null)
  assert.equal(selectPlaylists(library, []), null)

  // 勾选导出不改变文件格式：子集照样能序列化 / 解析回同样的列表
  const parsed = parseLibraryText(serializeLibrary(subset))
  assert.deepEqual(parsed.playlists.map((playlist) => playlist.name), ['通勤', '跑步'])
  assert.deepEqual(parsed.playlists.map((playlist) => playlist.id), ['p1', 'p3'])
})

test('拖动歌曲可交换相邻行、跨行移动和放到末尾，原地或过期落点不改列表', () => {
  const a = track('a'), b = track('b'), c = track('c')
  const items = [a, b, c]
  assert.deepEqual(moveTrackBefore([a, b], 'a', null), [b, a])
  assert.deepEqual(moveTrackBefore([a, b], 'b', 'a'), [b, a])
  assert.deepEqual(moveTrackBefore(items, 'a', 'c'), [b, a, c])
  assert.deepEqual(moveTrackBefore(items, 'c', 'a'), [c, a, b])
  assert.deepEqual(moveTrackBefore(items, 'a', null), [b, c, a])
  for (const [id, before] of [['a','a'], ['a','b'], ['c',null], ['x','b'], ['a','gone']])
    assert.equal(moveTrackBefore(items, id, before), items)
  assert.deepEqual(items, [a, b, c])
})

test('来源歌单重排只动共有歌曲，保留临时插入、删除和队列元数据', () => {
  const a = track('a'), b = track('b'), extra = track('extra')
  const queue = [a, extra, b]
  const result = orderQueueByList(queue, [track('b'), track('removed'), track('a')])
  assert.deepEqual(result, [b, extra, a])
  assert.equal(result[0], b)
  assert.equal(result[2], a)
  assert.deepEqual(queue, [a, extra, b])
  assert.deepEqual(orderQueueByList(queue, []), queue)
})
