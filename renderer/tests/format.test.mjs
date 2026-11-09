import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDuration, formatTimecode } from '../src/lib/format.ts'

test('formatTimecode：播放器时间码不显示小时，无效值给 0:00', () => {
  assert.equal(formatTimecode(0), '0:00')
  assert.equal(formatTimecode(95), '1:35')
  assert.equal(formatTimecode(59.9), '0:59') // 向下取整，不四舍五入
  assert.equal(formatTimecode(3600), '60:00') // 不显示小时，累加到分钟
  assert.equal(formatTimecode(7325), '122:05')
})

test('formatTimecode：无效值 / 负值都给 0:00，时间码位置不留空', () => {
  assert.equal(formatTimecode(-1), '0:00')
  assert.equal(formatTimecode(Number.NaN), '0:00')
  assert.equal(formatTimecode(Number.POSITIVE_INFINITY), '0:00')
})

test('formatDuration：列表时长补零到两位分钟，满一小时才带小时', () => {
  assert.equal(formatDuration(95), '01:35')
  assert.equal(formatDuration(59), '00:59')
  assert.equal(formatDuration(725), '12:05')
  assert.equal(formatDuration(3600), '1:00:00')
  assert.equal(formatDuration(3661), '1:01:01')
})

test('formatDuration：未知或非正时长返回空串，让列表不渲染', () => {
  assert.equal(formatDuration(0), '')
  assert.equal(formatDuration(-5), '')
  assert.equal(formatDuration(Number.NaN), '')
})

test('两个导出共用同一套拆解，只在补零与小时上不同', () => {
  // 95 秒：播放器 1:35，列表 01:35 —— 唯一差别是分钟补零
  assert.equal(formatTimecode(95), '1:35')
  assert.equal(formatDuration(95), '01:35')
})
