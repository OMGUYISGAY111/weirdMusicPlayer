import type { PlaybackMode } from '@/playlist/modes'
import type { Feature } from './types'
import type { QueueFeatures } from './queueFeatures'
import VolumeControl from './VolumeControl.vue'

/** 通用操作在独立播放器和队列中都可用。队列操作由 QueuePlayer 注入。 */
function common(returnMain?: () => void) {
  return {
    volume: {
      label: '音量', control: VolumeControl,
      componentProvider: { matches: (item): boolean => item.input?.output.feedback === 'volume' || item.field === 'volume' },
    },
    ...(returnMain && {
      returnMain: {
        label: '回到主皮肤', priority: 10, closeOnRun: true,
        paths: ['M9 5 3 11l6 6', 'M3 11h11a6 6 0 0 1 6 6v2'],
        run: returnMain,
      },
    }),
  } satisfies Record<string, Feature>
}

type Registered = ReturnType<typeof common> & QueueFeatures
export type FeatureId = keyof Registered
export type PanelId = { [K in FeatureId]: Registered[K] extends { panel: unknown } ? K : never }[FeatureId]
// 面板短名称供布局和手势共用。带 run 的宿主操作不能通过面板 ID 执行。
export const PANEL_LABELS = { search: '搜索', queue: '队列', library: '歌单' } satisfies Record<PanelId, string>

export type FeatureMap = Partial<Record<FeatureId, Feature>>

/** 每个模式的文案和图标（`<path d>` 列表，24×24 视角，描边用 currentColor 跟随主题色） */
export const MODE_VIEWS = {
  // 顺序播放：从上往下依次播
  sequential: {
    label: '顺序播放',
    paths: ['M4 6.5h9M4 12h9M4 17.5h6', 'M17.5 6.5v10.3', 'm15 14.4 2.5 2.5 2.5-2.5'],
  },
  // 列表循环：首尾相接的循环箭头
  'repeat-all': {
    label: '列表循环',
    paths: [
      'M4.5 10.5V9a3 3 0 0 1 3-3h11', 'm15.6 2.9 3 3-3 3',
      'M19.5 13.5V15a3 3 0 0 1-3 3h-11', 'm8.4 21.1-3-3 3-3',
    ],
  },
  // 单曲循环：循环箭头中间一个 1
  'repeat-one': {
    label: '单曲循环',
    paths: [
      'M4.5 10.5V9a3 3 0 0 1 3-3h11', 'm15.6 2.9 3 3-3 3',
      'M19.5 13.5V15a3 3 0 0 1-3 3h-11', 'm8.4 21.1-3-3 3-3',
      'm11.3 10.4 1.7-1.2v5.4',
    ],
  },
  // 随机播放：交叉的两支箭头
  shuffle: {
    label: '随机播放',
    paths: [
      'M15.5 4H20v4.5', 'M4 20 20 4', 'M20 15.5V20h-4.5', 'm14.5 14.5 5.5 5.5', 'M4 4l5 5',
    ],
  },
} satisfies Record<PlaybackMode, { label: string; paths: readonly string[] }>

export function playerFeatures(queue?: QueueFeatures, returnMain?: () => void): FeatureMap {
  return { ...common(returnMain), ...queue }
}
