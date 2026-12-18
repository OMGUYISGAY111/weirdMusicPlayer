/** 播放内核与视图共用的初始音量、音量和进度比例边界。 */
export const DEFAULT_VOLUME = 0.8
export const VOLUME_STEP = 0.05
export const SEEK_SECONDS = 5

export function clamp01(value: number): number {
  return Math.min(Math.max(Number.isFinite(value) ? value : 0, 0), 1)
}
