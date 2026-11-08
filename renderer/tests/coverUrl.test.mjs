import test from 'node:test'
import assert from 'node:assert/strict'
import { COVER_URL_PREFIX, coverUrl } from '../src/covers/coverUrl.ts'

test('http(s) 封面改写成宿主缓存地址，原始地址完整编码进查询串', () => {
  const remote = 'https://i.ytimg.com/vi/Y2V6yjjPbX0/hq720.jpg?sqp=-oaymwEcCNAFEJQDSFXyq4qpAw4IARUAAIhCGAFwAcABBqLzl_8DDgjjiIivBhjg6gQg4KgB&rs=AOn4CLDpGB1Q_N63luGskviCiwItB03qjw&usqp=CBU'
  const proxied = coverUrl(remote)

  assert.equal(proxied, COVER_URL_PREFIX + encodeURIComponent(remote))
  assert.ok(proxied.startsWith('cover://media/?u='))
  // 宿主按 ?u= 解码，签名参数不能被改写或截断
  assert.equal(new URL(proxied).searchParams.get('u'), remote)
})

test('空地址返回空串，前后空格去掉', () => {
  assert.equal(coverUrl(''), '')
  assert.equal(coverUrl(undefined), '')
  assert.equal(coverUrl(null), '')
  assert.equal(coverUrl('   '), '')
  assert.equal(
    coverUrl('  https://i0.hdslb.com/bfs/archive/c10e05b107a4d7254548016605c1c7649732b5dc.jpg  '),
    COVER_URL_PREFIX + encodeURIComponent('https://i0.hdslb.com/bfs/archive/c10e05b107a4d7254548016605c1c7649732b5dc.jpg'),
  )
})

test('非 http(s) 地址原样返回，交给浏览器自己加载', () => {
  assert.equal(coverUrl('file:///D:/cover.png'), 'file:///D:/cover.png')
  assert.equal(coverUrl('app://web/cover.png'), 'app://web/cover.png')
  assert.equal(coverUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA')
})

test('大写协议的地址也走缓存', () => {
  assert.equal(coverUrl('HTTP://example.com/a.jpg'), COVER_URL_PREFIX + encodeURIComponent('HTTP://example.com/a.jpg'))
})
