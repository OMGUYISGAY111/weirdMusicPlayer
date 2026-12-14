/**
 * 播放模式的唯一声明（**无任何 import** 的叶子模块）。
 *
 * 放在最底层，是因为三处都要用它，而它们不该互相依赖：
 *   - 数据层（`library.ts` 的校验和默认值）
 *   - 播放核心（`playlist.ts` 的状态机和类型）
 *   - UI（`features/queueFeatures.ts` 的顺序、标签和图标）
 * 这和 `search/sourceKeys.ts` 是同一个思路：谁都不想 import 谁，就把共同的那点东西放到最下面。
 *
 * 加一个模式：往 `PLAYBACK_MODES` 加键（类型和校验自动跟上），然后补 UI 那张
 * `satisfies Record<PlaybackMode, …>` 表 —— 漏了会编译报错。
 */

export const PLAYBACK_MODES = ['sequential', 'repeat-all', 'repeat-one', 'shuffle'] as const

export type PlaybackMode = (typeof PLAYBACK_MODES)[number]

/** 默认模式；歌单存档、队列存档、新建列表的兜底都用它，不要在别处再写 `'sequential'` */
export const DEFAULT_PLAYBACK_MODE: PlaybackMode = 'sequential'

export function isPlaybackMode(value: unknown): value is PlaybackMode {
  return typeof value === 'string' && (PLAYBACK_MODES as readonly string[]).includes(value)
}
