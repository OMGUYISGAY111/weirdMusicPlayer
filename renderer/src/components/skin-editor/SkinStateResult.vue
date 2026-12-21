<script setup lang="ts">
import { computed, inject, ref, watchEffect } from 'vue'
import { BIND_SOURCES, musicFrameKey, poseDetails } from '@/skins/bindings'
import { CONDITIONS } from '@/skins/interactions'
import { STATE_FIELDS, stateFields, statePosition, type resolveState } from '@/skins/states'
import type { SkinPart } from '@/skins/layout'
import type { SkinPlayer } from '@/skins/usePlayer'
import { useProgress } from '@/skins/useProgress'

const { item, player, preview, resolved } = defineProps<{
  item: SkinPart; player: SkinPlayer; preview?: HTMLElement; resolved: ReturnType<typeof resolveState>
}>()
const frame = inject(musicFrameKey)
const { ratio } = useProgress(player)
const round = (n: number) => Number(n.toFixed(2))
const result = computed(() => poseDetails(item, player, ratio, frame, resolved.values))
const sources = computed(() => {
  const { playAngle, playOpacity, added, resting, boundOpacity, pose } = result.value
  const rotation = item.motion?.bindings.Rotation
  const opacity = item.motion?.bindings.Opacity
  const values = resolved.values
  const { x, y } = statePosition(item, values)
  const angle = ['基础 ' + item.rotation + '°']
  if (playAngle !== undefined) angle.push('播放 ' + playAngle + '°')
  if (values.Rotation !== undefined) angle.push('条件 ' + values.Rotation + '°')
  const alpha = ['基础 ' + round(item.opacity * 100) + '%']
  if (playOpacity !== undefined) alpha.push('播放 ' + round(playOpacity * 100) + '%')
  if (opacity && boundOpacity !== undefined) alpha.push(BIND_SOURCES[opacity.source].label + '绑定 ' + round(boundOpacity * 100) + '%')
  if (values.Opacity !== undefined) alpha.push('条件 ' + round(values.Opacity * 100) + '%')
  return [
    '旋转 ' + round(pose.Rotation) + '° · ' + angle.join(' → ') +
      (rotation ? resting ? ' · 暂停归位，角度绑定暂停' : ' + ' + BIND_SOURCES[rotation.source].label + '绑定 ' + round(added) + '°' : ''),
    '不透明度 · ' + alpha.join(' → '),
    '位置 ' + round(x) + ', ' + round(y) +
      (pose.OffsetX || pose.OffsetY ? ' · 外观另移 ' + round(pose.OffsetX) + ', ' + round(pose.OffsetY) : ''),
    ...resolved.active.map(rule => {
      const keys = stateFields.filter(k => rule.values[k] !== undefined)
      return '第 ' + rule.index + ' 条 ' + CONDITIONS[rule.when][0] + ' · ' + (keys.map(k => {
        const winner = resolved.winners[k]
        const value = k === 'Enabled' ? (rule.values.Enabled ? '允许原操作' : '禁用')
          : k === 'Opacity' ? round(rule.values.Opacity! * 100) + '%' : rule.values[k]
        return STATE_FIELDS[k] + (winner !== rule ? '被第 ' + winner?.index + ' 条覆盖' : ' ' + value)
      }).join('、') || '未设属性')
    }),
  ]
})

// CSS 可逐帧变化。只在状态面板打开时读取实际预览，不在 JS 重写 CSS 层叠规则。
const css = ref('')
watchEffect(cleanup => {
  const root = preview
  if (!root) return
  const selector = '.piece[data-part="' + CSS.escape(item.key) + '"]'
  function sample() {
    const part = root?.querySelector<HTMLElement>(selector)
    const visual = part?.querySelector<HTMLElement>(':scope > .visual')
    if (!part || !visual) { css.value = ''; return }
    const layer = getComputedStyle(part)
    const inner = getComputedStyle(visual)
    const lines = []
    if (inner.animationName !== 'none') lines.push('动画 ' + inner.animationName.replaceAll(/mpCss\d+-/g, ''))
    if (layer.rotate !== 'none') lines.push('外层自转 ' + layer.rotate)
    if (inner.rotate !== 'none') lines.push('内层旋转 ' + inner.rotate)
    if (inner.transform !== 'none' || inner.rotate !== 'none' || layer.rotate !== 'none') {
      // 只合并平面旋转。倾斜、透视和非等比缩放保留浏览器的矩阵读数。
      const matrix = new DOMMatrixReadOnly(inner.transform === 'none' ? undefined : inner.transform)
      const outer = new DOMMatrixReadOnly(layer.transform === 'none' ? undefined : layer.transform)
      const planar = (value: string) => value === 'none' || /^-?[\d.]+deg$/.test(value)
      if (matrix.is2D && outer.is2D && matrix.a === matrix.d && matrix.b === -matrix.c &&
          planar(inner.rotate) && planar(layer.rotate) && inner.scale === 'none') {
        const angle = (m: DOMMatrixReadOnly) => Math.atan2(m.b, m.a) * 180 / Math.PI
        const base = angle(outer) + (parseFloat(layer.rotate) || 0)
        const added = angle(matrix) + (parseFloat(inner.rotate) || 0)
        lines.push('当前合成角度 ' + round(base + added) + '°（外层 ' + round(base) + '° + CSS ' + round(added) + '°）')
      } else lines.push('内层变换 ' + inner.transform)
    }
    if (inner.translate !== 'none') lines.push('内层平移 ' + inner.translate)
    if (inner.scale !== 'none') lines.push('内层缩放 ' + inner.scale)
    lines.push('当前内外层不透明度 ' + round(Number(layer.opacity) * Number(inner.opacity) * 100) + '%')
    if (inner.color !== layer.color || item.color || resolved.values.Color) lines.push('内层前景 ' + inner.color)
    if (inner.backgroundColor !== 'rgba(0, 0, 0, 0)') lines.push('背景 ' + inner.backgroundColor)
    if (resolved.values.Source && !visual.querySelector('img.mp-art-normal, img.decoration')) lines.push('状态图未加载，沿用原外观')
    if (visual.querySelector('button:disabled, input:disabled')) lines.push('含原本不可用的控件')
    css.value = lines.join(' · ')
  }
  sample()
  const timer = window.setInterval(sample, 200)
  cleanup(() => clearInterval(timer))
}, { flush: 'post' })
</script>

<template>
  <div class="result">
    <strong>当前值来源</strong>
    <div v-for="line in sources" :key="line">{{ line }}</div>
    <p>→ 覆盖前值，+ 叠加。CSS 作用于内层，变换继续叠加，不透明度相乘，内层指定的颜色优先。</p>
    <div class="css-result">{{ css }}</div>
  </div>
</template>

<style scoped>
.result { display: grid; gap: 5px; padding: 9px; background: var(--mp-page); border-radius: 8px; overflow-wrap: anywhere; line-height: 1.55; }
p { margin: 0; color: var(--mp-dim); }
</style>
