import test from 'node:test'
import assert from 'node:assert/strict'
import { createMeter, analyzeMusic } from '../src/playback/music.ts'

test('同一强度的持续音只触发一次，静默后再起音重新触发', () => {
  const measure = createMeter(48000, 2048)
  const wave = new Float32Array(2048)
  const bins = new Float32Array(1024).fill(-Infinity)
  const zero = { energy: 0, bass: 0, mid: 0, treble: 0, beat: 0 }
  assert.deepEqual(measure(wave, bins, 0), zero)
  wave.fill(.25)
  bins[4] = -20
  const hit = measure(wave, bins, 50)
  assert.ok(hit.energy > 0 && hit.bass > 0 && !hit.mid && !hit.treble)
  assert.equal(hit.beat, 1)
  for (let ms = 100; ms <= 900; ms += 50) measure(wave, bins, ms)
  assert.ok(hit.beat < .001)
  wave.fill(0)
  bins.fill(-Infinity)
  measure(wave, bins, 2000)
  assert.ok(hit.bass < .001 && hit.energy < .001)
  bins[4] = -20
  assert.equal(measure(wave, bins, 2050).beat, 1)
})

test('不同采样率下按频率分段并限制极值', () => {
  for (const rate of [32000, 44100, 48000, 96000]) {
    for (const [hz, band] of [[120, 'bass'], [880, 'mid'], [6500, 'treble']]) {
      const bins = new Float32Array(1024).fill(-Infinity)
      bins[Math.round(hz * 2048 / rate)] = 0
      const levels = createMeter(rate, 2048)(new Float32Array(2048).fill(1), bins, 0)
      assert.equal(levels[band], 1)
      assert.equal(levels.bass + levels.mid + levels.treble, 1)
      assert.equal(levels.energy, 1)
    }
  }
})

test('没有捕获能力时保持原音频元素不动', () => {
  const audio = Object.freeze({ src: 'https://test.invalid/song' })
  assert.equal(analyzeMusic(audio, assert.fail), undefined)
})
