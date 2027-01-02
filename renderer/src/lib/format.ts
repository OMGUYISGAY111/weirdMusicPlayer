/**
 * 时长 / 时间码格式化（**唯一所有者**，见 rules/owners.md「单一所有者」第 9 行）。
 *
 * 这里有两个导出，因为它们的效果**独立变化**，不是同一份知识的重复：
 *   - `formatTimecode`：播放器的进度时间码。任何数值都必须显示出来，无效时给 `0:00`。
 *   - `formatDuration`：搜索结果里的视频时长。未知就返回空串，让调用方不渲染时长。
 *
 * 会永远同步变化的部分（拆时分秒、补零、满一小时才显示小时）在下面共用 ——
 * 要调格式只改这一处，不要在组件里再写一遍。
 *
 * 这个文件同时被 `node --test` 直接加载（类型擦除）。
 */

interface DurationParts {
  hours: number
  minutes: number
  seconds: number
}

const pad2 = (value: number): string => String(value).padStart(2, '0')

/** 秒数拆成时分秒；非有限数或负值返回 null，由调用方决定怎么兜底 */
function toParts(seconds: number): DurationParts | null {
  if (!Number.isFinite(seconds) || seconds < 0) return null
  const total = Math.floor(seconds)
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

/**
 * 播放进度时间码：`m:ss`。
 *
 * 不显示小时 —— 超过一小时继续累加分钟（`120:00`），这样进度条两侧标签的宽度
 * 不会因为歌长跨过一小时而跳变。无效 / 负值返回 `0:00`（时间码位置不能空着）。
 */
export function formatTimecode(seconds: number): string {
  const parts = toParts(seconds)
  if (!parts) return '0:00'
  return `${parts.hours * 60 + parts.minutes}:${pad2(parts.seconds)}`
}

/**
 * 列表里的视频时长：`mm:ss`，满一小时才变成 `h:mm:ss`。
 *
 * 分钟**补零**到两位，让搜索结果同一列对齐（`01:35` / `12:07`）。
 * 未知或非正时长返回空串 —— 列表里宁可什么都不显示，也不要显示 `0:00` 误导。
 */
export function formatDuration(seconds: number): string {
  const parts = toParts(seconds)
  if (!parts || seconds <= 0) return ''
  return parts.hours > 0
    ? `${parts.hours}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`
    : `${pad2(parts.hours * 60 + parts.minutes)}:${pad2(parts.seconds)}`
}
