import type { Feature } from './types'
import type { QueueFeatures } from './queueFeatures'
import VolumeControl from './VolumeControl.vue'

/** 通用操作在独立播放器和队列中都可用。队列操作由 QueuePlayer 注入。 */
const common = {
  volume: { label: '音量', control: VolumeControl },
} satisfies Record<string, Feature>

export type FeatureId = keyof typeof common | keyof QueueFeatures
export type FeatureMap = Partial<Record<FeatureId, Feature>>

export function playerFeatures(queue?: QueueFeatures): FeatureMap {
  return { ...common, ...queue }
}
