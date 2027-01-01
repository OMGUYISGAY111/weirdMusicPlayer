import { watch } from 'vue'
import { decodeArtwork, drawStripFrame, isGif, openGif } from './artwork'
import type { SkinPart } from './layout'

export interface GroupAnimationProps {
  item: SkinPart
  src: string
  closedSrc?: string
  open: boolean
  paused?: boolean
  clip?: boolean
}

async function frames(src: string, item: SkinPart, signal: AbortSignal) {
  if (isGif(src)) return openGif(src, signal)
  const image = await decodeArtwork(src)
  return {
    frameCount: item.frameCount,
    draw(ctx: CanvasRenderingContext2D, index: number, current: () => boolean) {
      if (!current()) return
      if (!drawStripFrame(ctx, image, item.frameCount, index)) throw Error('PNG 宽度不能按帧数等分')
      return item.frameMs
    },
  }
}

// 一张图层只有一条可撤销的时间轴。反向素材的帧数可能不同，故用展开比例接续。
export function runGroupAnimation(props: GroupAnimationProps, ctx: CanvasRenderingContext2D,
  paint: (src: string, index: number) => void, cue: (open: boolean) => void, fail: () => void) {
  const abort = new AbortController()
  const { signal } = abort
  const { src, closedSrc, item } = props
  let progress = Number(props.open)
  let version = 0
  let timer = 0, deadline = 0, remaining = 0
  let pending: (() => void) | undefined
  function startTimer() {
    if (!pending || props.paused) return
    deadline = performance.now() + remaining
    timer = window.setTimeout(pending, remaining)
  }
  const stopPause = watch(() => props.paused, paused => {
    if (!paused) return startTimer()
    clearTimeout(timer)
    if (pending) remaining = Math.max(0, deadline - performance.now())
  })
  function stop() {
    clearTimeout(timer)
    stopPause()
    stopOpen()
    abort.abort()
  }
  function failed() {
    if (signal.aborted) return
    stop()
    fail()
  }
  const opening = frames(src, item, signal)
  const closing = closedSrc ? frames(closedSrc, item, signal).catch(() => opening) : opening
  const ready = Promise.all([opening, closing]).then(async ([forward, backward]) => {
    const separate = forward !== backward
    const closedStill = !progress && separate && forward.frameCount === 1
    const initial = closedStill ? backward : forward
    const index = progress || closedStill ? initial.frameCount - 1 : 0
    await initial.draw(ctx, index, () => !signal.aborted)
    if (!signal.aborted) paint(closedStill ? closedSrc! : src, index)
    return { forward, backward, separate }
  })
  void ready.catch(failed)
  const stopOpen = watch(() => props.open, open => {
    const id = ++version
    const current = () => !signal.aborted && id === version
    clearTimeout(timer)
    pending = undefined
    if (progress === Number(open)) return
    function schedule(ms: number, action: () => Promise<void>) {
      remaining = ms
      pending = () => {
        pending = undefined
        void action().catch(() => { if (current()) failed() })
      }
      startTimer()
    }
    schedule((open ? item.openDelay : item.closeDelay) ?? 0, async () => {
      const { forward, backward, separate } = await ready
      if (!current()) return
      const track = open ? forward : backward
      const url = !open && separate ? closedSrc! : src
      const last = track.frameCount - 1
      const step = open || separate ? 1 : -1
      let index = Math.round((!open && separate ? 1 - progress : progress) * last)
      let first = true
      async function draw() {
        if (!current()) return
        if (props.paused) return schedule(0, draw)
        const start = performance.now()
        const ms = await track.draw(ctx, index, () => current() && !props.paused)
        if (!current()) return
        if (props.paused) return schedule(0, draw)
        if (ms === undefined) return
        progress = last ? (!open && separate ? last - index : index) / last : Number(open)
        paint(url, index)
        if (first) cue(open)
        first = false
        index += step
        if (index >= 0 && index <= last) schedule(Math.max(0, ms - (performance.now() - start)), draw)
      }
      await draw()
    })
  })
  return stop
}
