import test from 'node:test'
import assert from 'node:assert/strict'
import { statusView } from '../src/playlist/presentation.ts'

/** 造一个只关心展示字段的状态快照 */
const state = (patch = {}) => ({
  items: [],
  currentId: null,
  status: 'idle',
  error: '',
  source: null,
  mode: 'sequential',
  history: [],
  autoRetryIn: 0,
  ...patch,
})

test('statusView：每个状态都有完整文案和短角标', () => {
  assert.equal(statusView(state({ status: 'idle' })).label, '选择歌曲开始播放')
  assert.equal(statusView(state({ status: 'resolving' })).label, '正在解析音频…')
  assert.equal(statusView(state({ status: 'loading' })).label, '正在加载音频…')
  assert.equal(statusView(state({ status: 'buffering' })).label, '缓冲中，网络恢复后继续播放…')
  assert.equal(statusView(state({ status: 'playing' })).label, '正在播放')
  assert.equal(statusView(state({ status: 'ended' })).label, '列表播放完毕')

  assert.equal(statusView(state({ status: 'resolving' })).badge, '解析中')
  assert.equal(statusView(state({ status: 'playing' })).badge, '正在播放')
  assert.equal(statusView(state({ status: 'ended' })).badge, '已播完')
  // idle 没有角标 —— 面板里不显示，而不是显示一个占位
  assert.equal(statusView(state({ status: 'idle' })).badge, '')
})

test('statusView：出错且排着自动重试时，长文案和短角标都带倒计时', () => {
  const view = statusView(state({ status: 'error', error: '网络断了', autoRetryIn: 10 }))
  assert.equal(view.label, '网络断了（10 秒后自动重试）')
  assert.equal(view.badge, '10s 后重试')
  assert.equal(view.retryHint, '10 秒后自动重试')
})

test('statusView：出错但没有重试时给错误原文，不编造倒计时', () => {
  const view = statusView(state({ status: 'error', error: '音源无法恢复', autoRetryIn: 0 }))
  assert.equal(view.label, '音源无法恢复')
  assert.equal(view.badge, '播放失败')
  assert.equal(view.retryHint, '')
})

test('statusView：队列恢复了但还没解析音源时提示点击播放；有音源就是普通暂停', () => {
  assert.equal(statusView(state({ status: 'paused', currentId: 'a', source: null })).label, '已恢复列表，点击播放')
  assert.equal(statusView(state({ status: 'paused', currentId: 'a', source: { url: 'x' } })).label, '已暂停')
})

test('statusView：busy 覆盖解析 / 加载 / 缓冲，resolving 只管解析', () => {
  for (const status of ['resolving', 'loading', 'buffering']) {
    assert.equal(statusView(state({ status })).busy, true, `${status} 应该算忙`)
  }
  for (const status of ['idle', 'playing', 'paused', 'ended', 'error']) {
    assert.equal(statusView(state({ status })).busy, false, `${status} 不该算忙`)
  }
  assert.equal(statusView(state({ status: 'resolving' })).resolving, true)
  assert.equal(statusView(state({ status: 'buffering' })).resolving, false)
})
