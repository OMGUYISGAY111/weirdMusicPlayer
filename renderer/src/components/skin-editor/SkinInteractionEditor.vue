<script setup lang="ts">
import { computed } from 'vue'
import type { SkinFamily } from '@/skins/types'
import type { SkinPart } from '@/skins/layout'
import {
  CONDITIONS, EVENTS, MAX_ACTIONS, WAIT_DRAWER, actionOptions, eventVisible, canHide, fixedClick,
  groupPrefix, type Gesture,
} from '@/skins/interactions'
import { HOLD_MS } from '@/skins/gestures'

const { item, items, family } = defineProps<{ item: SkinPart; items: SkinPart[]; family?: SkinFamily }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()

function setCondition(key: string, previous: string | undefined, event: Event) {
  const input = event.target as HTMLSelectElement
  const value = input.value
  input.value = previous ?? ''
  emit('patch', { [key]: value })
}

const rowEvent = computed(() => !!(item.inline && item.rows))
const actions = computed(() => actionOptions(items, undefined, item, family).filter(a => rowEvent.value || a.parameter?.kind !== 'row'))
function describe(key: string, wait: boolean) {
  const option = actions.value.find(a => a.name === key || (a.parameter && key.startsWith(a.name + ':')))!
  const param = option.parameter
  const value = key === option.name ? param?.initial ?? '' : key.slice(option.name.length + 1)
  const source = option.sources?.find(s => s.key === value)
  return { key, wait, option, param, source, value: value.replace(/%$/, ''), percent: value.endsWith('%') }
}
// 等待跟随前一项移动，避免重排产生悬空的 WaitDrawer。
type ActionRow = ReturnType<typeof describe>
const events = computed(() => (Object.keys(EVENTS) as Gesture[]).filter(event =>
  eventVisible(item, event)))
const gestures = computed(() => events.value.map(event => {
  const sequence = item.bindings?.[event] ?? []
  const rows = sequence.flatMap((key, index): ActionRow[] =>
    key === WAIT_DRAWER ? [] : [describe(key, sequence[index + 1] === WAIT_DRAWER)])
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

function removeAction(event: Gesture, rows: ActionRow[], index: number, click?: MouseEvent) {
  // 键盘删除时把焦点交回本行选择框，避免按钮消失或焦点停在下一步的删除按钮上。
  if (click?.detail === 0) (click.currentTarget as HTMLButtonElement).parentElement?.querySelector('select')?.focus()
  saveActions(event, rows.filter((_, i) => i !== index))
}

function selectAction(event: Gesture, rows: ActionRow[], index: number, input: Event) {
  const el = input.target as HTMLSelectElement
  const key = el.value
  // 先还原选择框，拒绝移除最后一个分组入口时也与草稿一致。
  el.value = rows[index]?.option.name ?? ''
  if (!key) return removeAction(event, rows, index)
  const next = rows.slice()
  next[index] = describe(actions.value.find(a => a.name === key)!.key, rows[index]?.wait ?? false)
  saveActions(event, next)
}

function setSource(event: Gesture, rows: ActionRow[], index: number, input: Event) {
  const el = input.target as HTMLSelectElement
  const row = rows[index]
  const key = el.value ? row.option.name + ':' + el.value : row.option.key
  el.value = row.source?.key ?? ''
  const next = rows.slice()
  next[index] = describe(key, row.wait)
  saveActions(event, next)
}

function setParameter(event: Gesture, rows: ActionRow[], index: number, input: Event, unit = false) {
  const el = input.target as HTMLInputElement | HTMLSelectElement
  const row = rows[index]
  const param = row.param!
  let value = el.value
  const before = row.value
  if (unit) {
    el.value = row.percent ? '%' : 's'
    value = before + (value === '%' ? '%' : '')
  } else {
    el.value = before
    if (value && row.percent) value += '%'
  }
  const reset = param.kind === 'number' && param.optional && !value
  const key = row.option.name + (reset ? '' : ':' + value)
  const next = rows.slice()
  next[index] = describe(key, row.wait)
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
  <details v-if="events.length || canHide(item.kind)" class="interaction">
    <summary>交互 <span>{{ item.visibleWhen ? CONDITIONS[item.visibleWhen][0] + '显示' : '' }}
      {{ item.bindings ? Object.keys(item.bindings).length + ' 个手势' : '' }}</span></summary>
    <label v-if="canHide(item.kind)">显示条件
      <select name="VisibleWhen" :value="item.visibleWhen ?? ''" @change="setCondition('VisibleWhen', item.visibleWhen, $event)">
        <option value="">始终显示</option>
        <option v-for="([label], key) in CONDITIONS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <template v-if="events.length">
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
            <select :name="index ? event + index : event" :value="row?.option.name ?? ''" :disabled="fixed"
              :aria-label="EVENTS[event] + (row ? '动作 ' + (index + 1) : count ? '追加动作' : '动作')"
              :class="{ append: !row && count }" @change="selectAction(event, rows, index, $event)">
              <option value="">{{ fixed ? '播放 / 暂停' : !row && count ? '＋ 追加动作' : rows.length > 1 ? '移除此动作' : '默认操作' }}</option>
              <option v-for="action in actions" :key="action.name" :value="action.name">{{ action.label }}</option>
            </select>
            <button v-if="row && !fixed" type="button" class="remove-action" title="删除动作"
              :aria-label="'删除' + EVENTS[event] + '动作 ' + (index + 1) + '，' + row.option.label"
              @keydown.enter.stop @click="removeAction(event, rows, index, $event)">删除</button>
            <button v-if="row && index" type="button" title="上移" :aria-label="'上移动作 ' + (index + 1)"
              @click="moveEarlier(event, rows, index)">↑</button>
          </div>
          <label v-if="row?.option.sources?.length" class="source">参数来源
            <select :name="event + index + 'Source'" :value="row.source?.key ?? ''" @change="setSource(event, rows, index, $event)">
              <option value="">固定数值</option>
              <option v-for="s in row.option.sources" :key="s.key" :value="s.key">{{ s.label }}</option>
            </select>
          </label>
          <p v-if="row?.source" class="source-hint">{{ row.param?.label }}按{{ row.source.unit === 'seconds' ? '秒' : '百分比' }}读取{{ row.source.key.startsWith('@input.') ? '，键盘触发时跳过此步' : '' }}</p>
          <p v-else-if="row?.param?.kind === 'row'" class="source-hint">{{ row.param.label }}</p>
          <div v-else-if="row?.param" class="parameter">
            <label>
              {{ row.param.label }}
              <select v-if="row.param.kind === 'choice'" :name="event + index + 'Value'" :value="row.value"
                @change="setParameter(event, rows, index, $event)">
                <option v-for="item in row.param.options" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
              <input v-else type="number" step="any" min="0" :max="row.percent ? 100 : undefined"
                :name="event + index + 'Value'" :value="row.value"
                @change="setParameter(event, rows, index, $event)" />
            </label>
            <select v-if="row.param.kind === 'number' && row.param.unit === 'either'"
              :name="event + index + 'Unit'" aria-label="跳转单位" :value="row.percent ? '%' : 's'"
              @change="setParameter(event, rows, index, $event, true)">
              <option value="s">秒</option><option value="%">%</option>
            </select>
            <span v-else-if="row.percent">%</span>
          </div>
          <p v-if="row?.param?.kind === 'number' && row.param.optional && !row.source && row.key !== row.option.name">
            清空恢复默认 {{ row.param.initial }}{{ row.percent ? '' : ' 秒' }}
          </p>
          <label v-if="row && groupPrefix(row.key) && index + 1 < rows.length" class="wait">
            <input type="checkbox" :checked="row.wait" :disabled="!row.wait && count >= MAX_ACTIONS"
              @change="setWait(event, rows, index)" />等待抽屉动画结束
          </label>
        </template>
      </fieldset>
      <p v-if="rowEvent">自定义动作会替代默认选曲。需要播放点击的歌曲时，请加入「选取歌曲」。条件不满足时仍按默认方式选曲。</p>
      <p v-else>长按 {{ HOLD_MS }} 毫秒触发一次。条件不满足时保留默认操作。</p>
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
.interaction .source { margin-left: 5px; padding-left: 7px; border-left: 2px solid var(--mp-border); color: var(--mp-dim); }
.source select { color: var(--mp-text); }
.interaction .source-hint { margin: 4px 0 0 14px; }
.parameter, .parameter label { display: flex; align-items: center; gap: 5px; }
.parameter { margin: 5px 0 0 5px; border-left: 2px solid var(--mp-border); padding-left: 7px; }
.parameter label { flex: 1; min-width: 0; white-space: nowrap; margin: 0; }
.parameter label > * { flex: 1; }
.parameter > select { width: 52px; }
.interaction .append { color: var(--mp-accent); border-style: dashed; }
.interaction .step button { flex: none; width: 30px; padding: 0; }
.interaction .step .remove-action { width: 40px; color: var(--mp-danger); }
.interaction select { width: 100%; text-overflow: ellipsis; }
.interaction p { margin: 8px 0 0; font-size: 12px; color: var(--mp-dim); }
</style>
