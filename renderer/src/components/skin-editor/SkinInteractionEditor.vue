<script setup lang="ts">
import { computed } from 'vue'
import type { SkinPart } from '@/skins/layout'
import {
  CONDITIONS, EVENTS, MAX_ACTIONS, WAIT_DRAWER, actionOptions, canBind, canHide, fixedClick,
  groupPrefix, type Gesture,
} from '@/skins/interactions'
import { HOLD_MS } from '@/skins/gestures'

const { item, items } = defineProps<{ item: SkinPart; items: SkinPart[] }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()

function setCondition(key: string, previous: string | undefined, event: Event) {
  const input = event.target as HTMLSelectElement
  const value = input.value
  input.value = previous ?? ''
  emit('patch', { [key]: value })
}

const actions = computed(() => actionOptions(items))
// 等待跟随前一项移动，避免重排产生悬空的 WaitDrawer。
type ActionRow = { key: string; wait: boolean }
const gestures = computed(() => (Object.keys(EVENTS) as Gesture[]).map(event => {
  const sequence = item.bindings?.[event] ?? []
  const rows = sequence.flatMap((key, index): ActionRow[] =>
    key === WAIT_DRAWER ? [] : [{ key, wait: sequence[index + 1] === WAIT_DRAWER }])
  const fixed = fixedClick(item.kind, event)
  const canAdd = !rows.length || (!fixed && sequence.length < MAX_ACTIONS)
  return { event, rows, count: sequence.length, fixed, fields: canAdd ? [...rows, null] : rows }
}))

function saveActions(event: Gesture, rows: ActionRow[]) {
  const sequence = rows.flatMap(({ key, wait }, index) =>
    wait && groupPrefix(key) && index + 1 < rows.length ? [key, WAIT_DRAWER] : [key])
  const changes: Record<string, string> = { [event]: sequence.join(',') }
  if (!sequence.length && item.when?.[event]) changes[event + 'When'] = ''
  emit('patch', changes)
}

function selectAction(event: Gesture, rows: ActionRow[], index: number, input: Event) {
  const el = input.target as HTMLSelectElement
  const key = el.value
  // 先还原选择框，拒绝移除最后一个分组入口时也与草稿一致。
  el.value = rows[index]?.key ?? ''
  const next = rows.slice()
  if (key) next[index] = { key, wait: rows[index]?.wait ?? false }
  else next.splice(index, 1)
  saveActions(event, next)
}

function moveEarlier(event: Gesture, rows: ActionRow[], index: number) {
  const next = rows.slice()
  next.splice(index - 1, 2, rows[index]!, rows[index - 1]!)
  saveActions(event, next)
}

function setWait(event: Gesture, rows: ActionRow[], index: number) {
  saveActions(event, rows.map((row, i) => i === index ? { ...row, wait: !row.wait } : row))
}
</script>

<template>
  <details v-if="canBind(item.kind) || canHide(item.kind)" class="interaction">
    <summary>交互 <span>{{ item.visibleWhen ? CONDITIONS[item.visibleWhen][0] + '显示' : '' }}
      {{ item.bindings ? Object.keys(item.bindings).length + ' 个手势' : '' }}</span></summary>
    <label v-if="canHide(item.kind)">显示条件
      <select name="VisibleWhen" :value="item.visibleWhen ?? ''" @change="setCondition('VisibleWhen', item.visibleWhen, $event)">
        <option value="">始终显示</option>
        <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <template v-if="canBind(item.kind)">
      <fieldset v-for="{ event, rows, count, fixed, fields } in gestures" :key="event">
        <legend>{{ EVENTS[event] }} <span v-if="count > 1">{{ count }} / {{ MAX_ACTIONS }} 步</span></legend>
        <label v-if="count && !fixed" class="when">生效条件
          <select :name="event + 'When'" :value="item.when?.[event] ?? ''" @change="setCondition(event + 'When', item.when?.[event], $event)">
            <option value="">不限</option>
            <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <template v-for="(row, index) in fields" :key="index">
          <div class="step">
            <select :name="index ? event + index : event" :value="row?.key ?? ''" :disabled="fixed"
              :aria-label="EVENTS[event] + (row ? '动作 ' + (index + 1) : count ? '追加动作' : '动作')"
              :class="{ append: !row && count }" @change="selectAction(event, rows, index, $event)">
              <option value="">{{ fixed ? '播放 / 暂停' : !row && count ? '＋ 追加动作' : rows.length > 1 ? '移除此动作' : '默认操作' }}</option>
              <option v-for="action in actions" :key="action.key" :value="action.key">{{ action.label }}</option>
            </select>
            <button v-if="row && index" type="button" title="上移" :aria-label="'上移动作 ' + (index + 1)"
              @click="moveEarlier(event, rows, index)">↑</button>
          </div>
          <label v-if="row && groupPrefix(row.key) && index + 1 < rows.length" class="wait">
            <input type="checkbox" :checked="row.wait" :disabled="!row.wait && count >= MAX_ACTIONS"
              @change="setWait(event, rows, index)" />等待抽屉动画结束
          </label>
        </template>
      </fieldset>
      <p>长按 {{ HOLD_MS }} 毫秒触发一次。条件不满足时保留默认操作。</p>
    </template>
    <p>编辑时显示所有条件图层。保存并应用后，在播放器上试用。</p>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.interaction { margin-bottom: 14px; padding-block: 9px; border-block: 1px solid var(--mp-border); }
.interaction summary { font-weight: 600; cursor: pointer; }
.interaction summary span { margin-left: 4px; font-size: 12px; font-weight: 400; color: var(--mp-dim); }
.interaction label { display: grid; gap: 4px; margin-top: 8px; font-size: 12px; }
.interaction fieldset { margin: 12px 0 0; padding: 0; min-width: 0; border: 0; font-size: 12px; }
.interaction legend { font-weight: 600; padding: 0; }
.interaction .step, .interaction .when, .interaction .wait { display: flex; align-items: center; gap: 5px; margin-top: 5px; }
.interaction .when, .interaction .wait { color: var(--mp-dim); white-space: nowrap; }
.interaction .when select { flex: 1; }
.interaction .append { color: var(--mp-accent); border-style: dashed; }
.interaction .step button { flex: none; width: 30px; padding: 0; }
.interaction select { width: 100%; text-overflow: ellipsis; }
.interaction p { margin: 8px 0 0; font-size: 12px; color: var(--mp-dim); }
</style>
