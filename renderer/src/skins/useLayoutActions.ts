import { computed, type Ref } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { BIND_SOURCES } from './bindings'
import type { SkinPart } from './layout'
import type { Layer } from './LayoutLayer.vue'
import { ancestors } from './layoutGeometry'
import type { useLayoutGroups } from './useLayoutGroups'
import type { LayoutPlayerProps, useLayoutState } from './useLayoutState'
import { pointerPosition } from './useProgress'
import { supportsRows } from './queueRows'
import { useFeatures } from '@/features/context'
import { gestureDirective, type GestureInput } from './gestures'
import { actionSources, activeBindings, runActions, type Sequence, type RowSelection } from './interactions'

// 每次操作从触发图层取得作用域，按钮、列表行和连续输入共享动作执行上下文。
export function useLayoutActions(props: LayoutPlayerProps, instance: ReturnType<typeof useLayoutState>,
  groups: Pick<ReturnType<typeof useLayoutGroups>, 'toggle' | 'groupProgress' | 'waitDrawer'>, ratio: Readonly<Ref<number>>) {
  const features = useFeatures()
  const { local, cycle, sites } = instance
  const { toggle, groupProgress, waitDrawer } = groups

  function stop() {
    props.player.pause()
    props.player.seekTo(0)
  }

  const sources = computed(() => actionSources(props.layout.items))
  function dispatch(action: Sequence, source: HTMLElement, input?: GestureInput, row?: RowSelection) {
    if (props.editing || props.preview) return
    const key = source.dataset.input ?? source.closest<HTMLElement>('.piece[data-part]')?.dataset.part
    const item = props.layout.items.find(p => p.key === key)
    if (!item) return
    const state = local(item.scope)
    return runActions(action, {
      switchSkin(key) {
        if (props.editing || props.preview) return
        const settings = useSettingsStore()
        if (settings.activeSkin.id === props.skinId) settings.switchSkin(key)
      },
      local: state, ratio, input, row, groupProgress, sources: sources.value,
      player: props.player, stop, toggle, waitDrawer, nextEffect: () => cycle(1, state),
      search: () => { void features.entries().search?.submitSearch?.(sites.value[item.scope]) },
      openPanel: id => features.openPanel(id, source.querySelector('button') ?? source),
      nextMode(target) {
        const mode = features.entries().mode
        if (!mode || !('run' in mode) || mode.disabled) return
        if (target) mode.setMode?.(target)
        else void mode.run(props.player)
      },
    })
  }
  const gestures = gestureDirective(dispatch)
  function rowAction(item: SkinPart) {
    if (props.editing || props.preview || !item.rows) return
    const action = activeBindings(item, props.player)?.OnRowActivate
    if (!action) return
    return (row: RowSelection, event: MouseEvent) => {
      const source = event.currentTarget as HTMLElement
      void dispatch(action, source, event.detail ? pointerPosition(source, event) : undefined, row)
    }
  }

  function submitted(item: SkinPart, visible: readonly Pick<Layer, 'item' | 'disabled'>[]) {
    if (props.editing || props.preview) return
    // 回车仅关联同一作用域当前显示的搜索按钮，不触发文件操作。
    const submit = item.submit ?? visible.find(p => !p.disabled && p.item.scope === item.scope &&
      p.item.submit?.task === 'search' && ancestors(props.layout.items, p.item).every(parent =>
        visible.some(layer => layer.item.key === parent.key && !layer.disabled)))?.item.submit
    if (submit?.openGroup) toggle(submit.openGroup, true)
  }

  function layerActions(item: SkinPart, disabled: boolean) {
    const { player, editing, preview } = props
    const bindings = disabled || editing || preview || supportsRows(item.kind) ? undefined : activeBindings(item, player)
    const config = item.input
    const control = config && !disabled && !editing && !preview &&
      (config.output.feedback !== 'progress' || player.hasDuration) ? {
        config, dispatch,
        get track() { return player.phase?.track },
        snapshot() {
          if (config.output.feedback === 'progress') {
            const seconds = player.currentTime
            return () => player.seekTo(seconds)
          }
          const { volume, muted } = player
          return () => {
            player.setVolume(volume)
            if (muted && !player.muted) player.toggleMute()
          }
        },
        get value() { return BIND_SOURCES[config.output.feedback].read(player, ratio) },
      } : undefined
    const clickable = !control && bindings?.OnClick && !['play', 'next', 'previous', 'stop', 'mode', 'mute'].includes(item.kind)
    return { bindings, control, clickable }
  }

  return { gestures, layerActions, stop, rowAction, submitted }
}
