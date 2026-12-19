/** 生成一段 4 音琶音 WAV，方便没有 mp3 时也能试听 */
export function createDemoTone(seconds = 8): File {
  const sampleRate = 44100
  const total = Math.floor(sampleRate * seconds)
  const buffer = new ArrayBuffer(44 + total * 2)
  const view = new DataView(buffer)
  const writeAscii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + total * 2, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(36, 'data')
  view.setUint32(40, total * 2, true)

  const notes = [261.63, 329.63, 392.0, 523.25]
  const noteLength = seconds / notes.length

  for (let i = 0; i < total; i += 1) {
    const t = i / sampleRate
    const noteIndex = Math.min(notes.length - 1, Math.floor(t / noteLength))
    const local = t - noteIndex * noteLength
    const envelope = Math.min(1, local * 30) * Math.exp(-local * 1.6) * Math.min(1, (seconds - t) * 3)
    const sample = Math.sin(2 * Math.PI * notes[noteIndex] * t) * 0.2 * envelope
    view.setInt16(44 + i * 2, Math.round(sample * 0x7fff), true)
  }

  return new File([buffer], 'demo-arpeggio.wav', { type: 'audio/wav' })
}
