import { onBeforeUnmount, watch } from 'vue'
import type { LayoutPlayerProps } from './useLayoutState'

// 只读取当前皮肤的宿主快照。预览、静音和缩略图不启动解码或输出。
export function useSkinSounds(props: LayoutPlayerProps) {
  const buffers = new Map<string, Promise<AudioBuffer>>()
  const playing = new Map<string, AudioBufferSourceNode>()
  let context: AudioContext | undefined
  let abort: AbortController | undefined
  let gain: GainNode | undefined
  function reset() {
    abort?.abort()
    buffers.clear()
    playing.clear()
    void context?.close()
    context = gain = undefined
  }
  onBeforeUnmount(reset)
  watch(() => props.sounds, reset)
  watch(() => props.player.effectiveVolume, value => {
    if (gain) gain.gain.value = value
  })
  async function playCue(key?: string) {
    if (!key || props.editing || props.preview || props.player.silent) return
    const url = props.sounds?.[key]
    if (!url) return
    try {
      if (!context) {
        context = new AudioContext()
        gain = context.createGain()
        gain.gain.value = props.player.effectiveVolume
        gain.connect(context.destination)
        abort = new AbortController()
      }
      const audio = context
      if (audio.state === 'suspended') await audio.resume()
      if (audio !== context) return
      let buffer = buffers.get(url)
      if (!buffer) {
        buffer = fetch(url, { signal: abort!.signal }).then(async response => {
          if (!response.ok) throw Error('音效不可用')
          return audio.decodeAudioData(await response.arrayBuffer())
        })
        buffers.set(url, buffer)
      }
      const data = await buffer
      if (context !== audio || props.player.silent) return
      playing.get(key)?.stop()
      const node = audio.createBufferSource()
      node.buffer = data
      node.connect(gain!)
      playing.set(key, node)
      node.onended = () => { if (playing.get(key) === node) playing.delete(key) }
      node.start()
    } catch { /* 设备不可用或皮肤已切换，不打断交互和歌曲。 */ }
  }
  function clickCue(event: MouseEvent) {
    if (!props.sounds || !(event.target instanceof Element)) return
    const key = event.target.closest<HTMLElement>('.piece[data-part]')?.dataset.part
    void playCue(props.layout.items.find(p => p.key === key)?.sounds?.ClickSound)
  }
  return { playCue, clickCue }
}
