import { clamp01 } from './levels.ts'

type Capturable = HTMLAudioElement & { captureStream(): MediaStream }

export function canAnalyze(audio: HTMLAudioElement): audio is Capturable {
  return typeof AudioContext !== 'undefined' && typeof (audio as Capturable).captureStream === 'function'
}

export const MUSIC_CHANNEL_NAMES = {
  energy: '整体能量', bass: '低频', mid: '中频', treble: '高频', beat: '节拍脉冲',
} as const
export type MusicLevels = Record<keyof typeof MUSIC_CHANNEL_NAMES, number>
export const MUSIC_CHANNELS = Object.keys(MUSIC_CHANNEL_NAMES) as (keyof MusicLevels)[]
export type MusicSource = (publish: (levels?: MusicLevels) => void) => () => void

// 换源或跳转时旧轨道会结束，等新音频就绪后重新捕获，避免沿用上一首的包络。
export function musicSource(audio: HTMLAudioElement): MusicSource {
  return publish => {
    let stop: (() => void) | undefined
    function reset() {
      stop?.()
      stop = undefined
      publish()
    }
    function start() {
      if (!stop && !audio.paused && !audio.seeking && audio.readyState >= 2) {
        stop = analyzeMusic(audio, publish)
      }
    }
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    for (const event of ['seeking', 'emptied', 'waiting', 'pause']) audio.addEventListener(event, reset, options)
    for (const event of ['playing', 'seeked']) audio.addEventListener(event, start, options)
    start()
    return () => { listeners.abort(); reset() }
  }
}

// 频谱以 dB 表示，先合并各频段的功率再取幅度。时间常数按实际采样间隔计算。
export function createMeter(sampleRate: number, fftSize: number) {
  const bin = (hz: number) => Math.min(fftSize / 2, Math.ceil(hz * fftSize / sampleRate))
  const edges = [35, 250, 4000, 16000].map(bin)
  const levels: MusicLevels = { energy: 0, bass: 0, mid: 0, treble: 0, beat: 0 }
  let previous = 0
  let average = 0
  let lastBeat = -Infinity
  function band(spectrum: Float32Array, index: number) {
    let power = 0
    for (let i = edges[index]!; i < edges[index + 1]!; i++) power += 10 ** (spectrum[i]! / 10)
    return Math.sqrt(power)
  }
  return (samples: Float32Array, spectrum: Float32Array, now: number) => {
    const dt = Math.max(0, now - previous)
    previous = now
    const release = Math.exp(-dt / 140)
    const envelope = (old: number, amplitude: number) =>
      Math.max(old * release, clamp01(Math.log1p(Math.max(0, amplitude - .001) * 18) / 2))
    let squares = 0
    for (const sample of samples) squares += sample * sample
    const rms = Math.sqrt(squares / samples.length)
    const bass = band(spectrum, 0)
    levels.energy = envelope(levels.energy, rms)
    levels.bass = envelope(levels.bass, bass * 2)
    levels.mid = envelope(levels.mid, band(spectrum, 1) * 2)
    levels.treble = envelope(levels.treble, band(spectrum, 2) * 4)

    // 局部强起音产生短脉冲，持续音不会按固定间隔触发。
    const strength = bass + rms * .5
    if (strength > average * 1.55 + .008 && now - lastBeat > 190) {
      lastBeat = now
      average = strength
    }
    average += (strength - average) * (1 - Math.exp(-dt / 380))
    levels.beat = Math.exp(-(now - lastBeat) / 115)
    return levels
  }
}

// 从媒体元素捕获只读副本。分析节点不接 destination，原元素始终独立输出声音。
export function analyzeMusic(audio: HTMLAudioElement, publish: (levels: MusicLevels) => void) {
  if (!canAnalyze(audio)) return
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let frame = 0
  function stop() {
    cancelAnimationFrame(frame)
    stream?.getTracks().forEach(track => track.stop())
    stream = undefined
    void context?.close().catch(() => {})
    context = undefined
  }
  try {
    stream = audio.captureStream()
    if (!stream.getAudioTracks().length) {
      stop()
      return
    }
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const spectrum = new Float32Array(analyser.frequencyBinCount)
    const measure = createMeter(context.sampleRate, analyser.fftSize)
    let previous = -Infinity
    function tick(now: number) {
      frame = requestAnimationFrame(tick)
      if (now - previous < 1000 / 30) return
      previous = now
      analyser.getFloatTimeDomainData(samples)
      analyser.getFloatFrequencyData(spectrum)
      publish(measure(samples, spectrum, now))
    }
    void context.resume().then(() => {
      if (context) frame = requestAnimationFrame(tick)
    }).catch(stop)
    return stop
  } catch {
    // 跨域直链或运行环境禁止捕获时，保留静态样式和正常播放。
    stop()
  }
}
