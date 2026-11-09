import type { PlaylistState } from './playlist'

/**
 * 播放状态的**展示**唯一真源（见 AGENTS.md「单一所有者」第 8 行）。
 *
 * 播放核心（`playlist.ts`）只定义状态机，不管怎么显示。以前三个组件各自写了一份
 * 「状态 → 文案」，同一个 `resolving` 有三种写法、自动重试有两种格式，加状态时
 * 还会漏改其中一处（漏掉的那处用 `switch` 的 `default` 静默返回空串）。
 *
 * 两份文案故意不同，不是重复：
 *   - `label`：播放条那一行，句子长、要能说清「网络恢复后继续播放」
 *   - `badge`：队列面板里当前曲目的角标，两三字，不能撑开行高
 */

/** 完整文案（播放条状态行） */
const LABELS = {
  idle: '选择歌曲开始播放',
  resolving: '正在解析音频…',
  loading: '正在加载音频…',
  buffering: '缓冲中，网络恢复后继续播放…',
  playing: '正在播放',
  paused: '已暂停',
  ended: '列表播放完毕',
  error: '播放失败',
} satisfies Record<PlaylistState['status'], string>

/** 极短角标（队列面板里的当前曲目）；`idle` 不显示 */
const BADGES = {
  idle: '',
  resolving: '解析中',
  loading: '加载中',
  buffering: '缓冲中',
  playing: '正在播放',
  paused: '已暂停',
  ended: '已播完',
  error: '播放失败',
} satisfies Record<PlaylistState['status'], string>

export interface StatusView {
  /** 播放条状态行的完整文案 */
  label: string
  /** 队列面板里当前曲目的短角标；空串表示不显示 */
  badge: string
  /** 失败但还排着自动重试时的提示；没有则空串 */
  retryHint: string
  /** 正在准备音频：解析 / 加载 / 缓冲。面板里用它给当前曲目加高亮 */
  busy: boolean
  /** 正在解析音源。只有这个阶段才值得给「取消播放」等操作 */
  resolving: boolean
}

export function statusView(state: PlaylistState): StatusView {
  const { status, error, autoRetryIn, source } = state
  const retrying = status === 'error' && autoRetryIn > 0
  const retryHint = retrying ? `${autoRetryIn} 秒后自动重试` : ''

  return {
    label: status === 'error'
      ? (retrying ? `${error}（${retryHint}）` : error)
      : status === 'paused' && !source
        ? '已恢复列表，点击播放'
        : LABELS[status],
    badge: retrying ? `${autoRetryIn}s 后重试` : BADGES[status],
    retryHint,
    busy: status === 'resolving' || status === 'loading' || status === 'buffering',
    resolving: status === 'resolving',
  }
}
