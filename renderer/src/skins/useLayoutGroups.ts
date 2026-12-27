import { computed, ref, watch, type Ref } from 'vue'
import { DRAWER_PROGRESS, isDrawerHandle, type SkinPart } from './layout'
import { matchesCondition } from './interactions'
import { ancestors } from './layoutGeometry'
import type { LayoutPlayerProps } from './useLayoutState'
import { useSkinMotion } from './useSkinMotion'
import { useDrawerDrag } from './useDrawerDrag'

// 手动开合、拖动和限时展开共享同一组动画与取消机制。
export function useLayoutGroups(props: LayoutPlayerProps, canvas: Ref<HTMLElement | undefined>) {
  const expanded = ref(new Set<string>())
  const drawer = useDrawerDrag(toggle)
  const { dragging } = drawer
  const motion = useSkinMotion(canvas)

  function toggle(key: string, open?: boolean) {
    drawer.cancelGroup(key)
    motion.cancel(key)
    const groups = expanded.value
    if (open ?? !groups.has(key)) groups.add(key)
    else groups.delete(key)
  }

  function show(group: string, seconds: number) {
    toggle(group, true)
    motion.scheduleClose(group, seconds, () => toggle(group, false))
  }
  watch(() => props.layout, () => {
    drawer.cancel()
    motion.cancelAll()
    expanded.value.clear()
  })
  watch(dragging, (drag, before) => {
    if (drag && !before) motion.cancel(drag.group)
  }, { flush: 'sync' })

  function isClosed(item: SkinPart) {
    return !props.editing && !!item.group && !expanded.value.has(item.group)
  }
  const drawerGroups = computed(() => new Set(props.layout.items.filter(isDrawerHandle).map(item => item.group)))
  function groupProgress(group: string) {
    return dragging.value?.group === group ? dragging.value.progress : Number(props.editing || expanded.value.has(group))
  }
  const fold = computed(() => {
    const size = props.layout.fold
    if (!size || props.editing) return
    return {
      group: size.group,
      dx: props.layout.width - (size.width ?? props.layout.width),
      dy: props.layout.height - (size.height ?? props.layout.height),
    }
  })

  function grabDrawer(event: PointerEvent, item: SkinPart) {
    if (!canvas.value || !item.closed || !item.target) return
    const scale = canvas.value.parentElement!.getBoundingClientRect().width / props.layout.width
    let dx = item.x - item.closed.x
    let dy = item.y - item.closed.y
    // 同组的父容器也会滑动，指针距离要覆盖拨片在画布上的完整行程。
    for (const parent of ancestors(props.layout.items, item)) {
      if (!parent.closed || parent.group !== item.target || (parent.openWhen && matchesCondition(parent.openWhen, props.player))) continue
      dx += parent.x - parent.closed.x
      dy += parent.y - parent.closed.y
    }
    if (fold.value?.group === item.target) {
      // 画布水平居中，底部播放条向上长，紧凑模式则上下各长一半。
      dx -= fold.value.dx / 2
      dy -= fold.value.dy * Number(getComputedStyle(canvas.value).getPropertyValue('--mp-anchor-y') || 1)
    }
    // 快速反向时从屏幕上的过渡位置接手，避免跳到上一动作的终点。
    const value = getComputedStyle(event.currentTarget as HTMLElement).getPropertyValue(DRAWER_PROGRESS)
    // 拨片恰好留在原地时仍可点击，也可沿设计方向拖动。
    if (!dx && !dy) { dx = item.x - item.closed.x; dy = item.y - item.closed.y }
    drawer.begin(event, item.target, Number(value), dx * scale, dy * scale)
  }

  return {
    expanded, drawerEvents: drawer.events, dragging, fold, drawerGroups, grabDrawer, groupProgress, isClosed,
    toggle, show, waitDrawer: motion.waitDrawer,
  }
}
