import { artworkFile, LOCAL_IMAGES } from './artwork'
import type { FeatureMap } from '@/features/registry'
import { componentProviders } from './components'
import { BASE_FIELDS, fieldHint } from './propertyFields'
import { FONT_FIELDS } from './typography'
import { DETAIL_WHEN, LOCAL_FIELDS } from './localState'
import { FORM_FIELDS } from './forms'
import { TASKS, TASK_STATES } from '@/features/tasks'
import search from './editor/templates/search.ini?raw'
import linked from './editor/templates/linked.ini?raw'
import { INPUT_HITS, INPUT_MODES, canInput } from './continuous'
import { STATE_FIELDS, STATE_SLOTS, stateFields, stateKey } from './states'
import { LIFECYCLE_EVENTS, lifecycleOptions, SHOW_SECONDS } from './lifecycle'
import { COLLECTIONS, ROW_DIRECTIONS, ROW_ACTIONS, ROW_COLORS, ROW_FIELDS, ROW_PRESETS } from './queueRows'
import { TEXT_SOURCES, textSources } from './textBindings'
import { BIND_SOURCES, BIND_TARGETS, bindingKeys, sourceNames } from './bindings'
import { MUSIC_CHANNELS } from '@/playback/music'
import { assetKeys, COLOR_VARIABLES, type SkinAssets } from './external'
import { SOUND_FIELDS, FRAME_FIELDS } from './layout'
import { numericOutputs, actionSources, EVENTS, CONDITIONS, MAX_ACTIONS, WAIT_DRAWER, actionOptions, parameterHint, canBind, canHide, groupsFor } from './interactions'
import { HOLD_MS } from './gestures'
import {
  DRAWER_PROGRESS, EASINGS, LAYOUT_PARTS, PART_NAMES, SLIDER_COLORS, VISUALIZERS, canAnimate, canDynamicClip, canHotspot, type SkinPart,
} from './layout'
import {
  CSS_FILTERS, CSS_FUNCTIONS, CSS_PROPERTIES, CSS_PSEUDO_CLASSES, CSS_PSEUDO_ELEMENTS, PLAYBACK_VARIABLES,
  artVariable, musicVariable, partSelector,
} from './skinCss'

const entry = (code: string, hint = '') => ({ code, hint })
const variable = (key: string, hint: string, fallback = '') => entry(`var(${key}${fallback})`, hint)

// 从解析器、编辑器和当前草稿生成。示例只展示组合方式，不参与校验。
export function referenceSections(items: SkinPart[], parts: string[], assets: SkinAssets, selected: string,
  computedVars: Record<string, string> = {}, features: FeatureMap = {}) {
  const keys = assetKeys(assets)
  const groups = groupsFor(items)
  const target = partSelector(selected) || partSelector('')
  const group = groups[0] ?? '组名'
  const known = new Set([
    DRAWER_PROGRESS, ...Object.keys(PLAYBACK_VARIABLES), ...MUSIC_CHANNELS.map(musicVariable),
    ...Object.values(COLOR_VARIABLES), ...keys.map(artVariable),
  ])
  const sections = [
    {
      title: 'CSS 变量', css: true,
      note: '在属性值中使用 var()。音乐信号为 0–1，暂停、静音或开启减少动态效果时归零。配色和图片见「配色与图片」。',
      rows: [
        ...Object.entries(PLAYBACK_VARIABLES).map(([key, { hint }]) => variable(key, hint)),
        variable(DRAWER_PROGRESS, '当前图层的分组行程 · 0 收起，1 展开，拖动时连续变化。需设置收起坐标才能全程显示。', ', 0'),
        ...MUSIC_CHANNELS.map(key => variable(musicVariable(key), BIND_SOURCES[key].hint, ', 0')),
        entry(`${target} { rotate: calc(var(--mp-progress) * 1turn); }`, '示例 · 当前图层随进度旋转一圈'),
        entry(`${target} { scale: calc(1 + var(--mp-bass, 0) * .15); }`, '示例 · 低音推动图层缩放'),
      ],
    },
    {
      title: '选择器', css: true,
      note: '状态放在图层前，伪类和伪元素放在最后。自由布局也列出收起的图层，显示后才生效。',
      rows: [
        entry(partSelector(''), '整张皮肤'),
        ...[...new Set([...items.map(item => item.key), ...parts])].filter(partSelector).map(name =>
          entry(partSelector(name), '当前皮肤 · ' + name)),
        ...Object.entries(CSS_FILTERS).flatMap(([name, values]) =>
          Object.entries(values).map(([value, label]) => entry(`[data-${name}="${value}"]`, label))),
        ...Object.entries(CSS_PSEUDO_CLASSES).map(([key, label]) => entry(key, label)),
        ...Object.entries(CSS_PSEUDO_ELEMENTS).map(([key, label]) => entry(key, label + ' · 需加 content: ""')),
        entry(`${target}:hover { scale: 1.08; }`, '示例 · 悬停放大'),
      ],
    },
    {
      title: '组件', css: false,
      note: '用于 skin.ini 的自由布局。同类图层用不同后缀命名，首个图层可沿用原区块名。主皮肤至少保留一个可见的播放键，如 [Play] 或 [Play.1]。',
      rows: LAYOUT_PARTS.map(kind => entry(`[${kind}.1]`, [
        PART_NAMES[kind], canBind(kind) && '手势', canHide(kind) && '条件显示',
        canHotspot(kind) && '热区', canInput(kind) && '连续输入', canAnimate(kind) && '数值绑定',
        canDynamicClip(kind) && '桌面动态裁切 DynamicClip=1（需 AlphaClip=1）',
      ].filter(Boolean).join(' · '))),
    },
    {
      title: '连续输入', css: false,
      note: '归一化为 0–1。环形从正上方顺时针计角。命中框不随图片旋转。增量动作松手提交，其他动作实时更新。',
      rows: [
        ...Object.entries(INPUT_MODES).map(([key, label]) => entry('Input=' + key, label)),
        ...numericOutputs.map(o => entry('Output=' + o.name, o.label + (o.incremental ? ' · 上限 ' + o.maximum + o.unit : ''))),
        ...Object.entries(INPUT_HITS).map(([key, label]) => entry('InputHit=' + key, label)),
        entry('InputStart=-135', '起始角度'), entry('InputEnd=135', '结束角度'),
        entry('InputStep=5', '滚轮和方向键步长，按满量程百分比'), entry('InputGain=0.25', '横拖一个组件宽度改变的比例'),
        entry('OutputMax=30', '增量动作上限，单位为秒或百分数'), entry('PositionMap=art-1.png', '黑到白，透明处穿透'),
      ],
    },
    {
      title: '事件与动作', css: false,
      note: `写在支持手势的组件下。每个事件最多 ${MAX_ACTIONS} 步，英文逗号分隔。播放键单击固定为播放或暂停。${groups.length ? '已引用当前分组。' : '添加分组开关后，用实际组名替换「组名」。'}`,
      rows: [
        ...Object.entries(EVENTS).map(([key, label]) =>
          entry(key + '=', label + (key === 'OnLongPress' ? ` · ${HOLD_MS} 毫秒` : ''))),
        ...actionOptions(items, '组名').flatMap(({ name, key, label, parameter }) => {
          if (!parameter) return [entry(key, label)]
          if (parameter.kind === 'row') return [entry(key, label + ' · ' + parameterHint(parameter))]
          if (parameter.kind === 'choice')
            return parameter.options.map(option => entry(name + ':' + option.value, label + ' · ' + option.label))
          const rows = [entry(key, label + ' · ' + parameterHint(parameter))]
          if (parameter.optional) rows.push(entry(name + ':' + parameter.initial, label + ' · 默认步长，可修改'))
          if (parameter.unit === 'either') rows.push(entry(name + ':50%', label + ' · 按总时长比例'))
          return rows
        }),
        entry('OnRowActivate=PickTrack:@item.id,SetMode:repeat-one', '自定义歌曲行 · 选曲并设为单曲循环'),
        ...Object.entries(SOUND_FIELDS).map(([field, label]) => entry(field + '=assets/cue.wav', label + ' · 5 秒内的 PCM WAV')),
        entry('OnClick=SeekForward:30', '示例 · 单击快进 30 秒'),
        entry(WAIT_DRAWER, '等待上一步的分组动画完成，再执行下一步'),
        entry('OnDoubleClick=ToggleMute', '示例 · 双击切换静音'),
        entry(`OnClick=OpenGroup:${group},${WAIT_DRAWER},NextEffect`, '示例 · 展开分组后切换可视化'),
      ],
    },
    {
      title: '播放器事件', css: false,
      note: `写在 [Window]，每项选一个视觉动作。限时展开可设 ${SHOW_SECONDS.min}–${SHOW_SECONDS.max} 秒，重复触发重新计时。`,
      rows: [
        ...Object.entries(LIFECYCLE_EVENTS).map(([key, label]) => entry(key + '=', label)),
        ...lifecycleOptions(items, '组名').map(a => entry(a.kind === 'show' ? a.key + ':' + a.seconds : a.key, a.label)),
      ],
    },
    {
      title: '动作参数来源', css: false,
      note: '用来源代替固定数值。秒数用于快进、快退和跳转，百分比用于音量和跳转。取不到数据时只跳过该步。',
      rows: [...actionSources(items).values()].map(source =>
        entry('SeekTo:' + source.key, source.label + ' · ' + (source.unit === 'seconds' ? '秒' : '百分比'))),
    },
    {
      title: '条件', css: false,
      note: 'VisibleWhen 控制图层显示。事件名加 When 控制手势，需配置对应动作。条件不满足时保留默认操作。Muted 只读取静音开关。',
      rows: [
        ...Object.entries(CONDITIONS).map(([key, [label]]) => entry(key, label)),
        entry('VisibleWhen=Muted', '仅在静音时显示，播放键和独立表面不可用'),
        entry('OpenWhen=Playing', '单层保持展开 · 仅限有收起坐标的非开关图层。条件满足时行程为 1，否则跟随分组。'),
        ...Object.entries(EVENTS).map(([key, label]) => entry(key + 'When=Playing', label + '仅在播放时生效')),
      ],
    },
    {
      title: '条件属性', css: false,
      note: `单层最多 ${STATE_SLOTS.length} 条。编号小的优先，每个属性独立判断。条件图片可用 assets/ 子目录下的 PNG/GIF 或原有装饰图。状态位移移动点击区。`,
      rows: [
        entry('State1When=Muted', '静音时应用第一条，可换用「条件」中的名称'),
        ...stateFields.map(field => entry(stateKey(1, field) + '=', STATE_FIELDS[field])),
        entry('State1Opacity=0.6', '静音时不透明度为 60%'),
        entry('Transition=300', '图层过渡时间，单位毫秒'),
      ],
    },
    {
      title: '输入与异步任务', css: false,
      note: '每个输入或提交按钮独占一个图层。搜索条件和结果与顶部栏共用，站点选择仅影响同一组件的本次提交。预览不执行任务。',
      rows: [
        ...Object.entries(FORM_FIELDS).map(([key, label]) => entry('[Field.' + key + ']\nFieldBind=' + key, label)),
        ...Object.entries(TASKS).map(([key, label]) => entry('[Submit.' + key + ']\nTask=' + key, label + ' · TextBind=' + key + 'status')),
        entry('OnClick=RunSearch,OpenGroup:results', '用图层手势搜索并展开抽屉。文件操作只接受提交按钮，不能由生命周期或手势串联。'),
        entry('OpenGroup=results', '提交时展开已有的 results 分组，保留 [Toggle.results] 供用户收起。'),
        entry('Text=下载\nRunningText=下载中…\nSuccessText=已保存\nFailureText=重试', Object.values(TASK_STATES).join(' / ') + '。取消文件选择回到空闲，下载不提供百分比。'),
        entry('DataSource=search', '用于 List，行尾 ▶ 播放，＋ 选择已有歌单或新建后加入。RowButton=0 隐藏这两个按钮。'),
        entry(search.trim().replaceAll('\r\n', '\n'), '搜索与下载组件 · 放入已有画布。'),
      ],
    },
    {
      title: '自定义组件', css: false,
      note: '在同一父级按 Ctrl 多选或 Shift 连选，右键组合为组件。勾选对外属性和功能，保存后从「＋ 添加组件 → 我的组件」插入。引用的装饰图 PNG/GIF 随组件保存在本机，CSS 由目标皮肤提供。',
      rows: [
        entry('LocalState=1\nComponentName=机械音量旋钮\nCategory=控制器', '写在容器中。各实例的内部图层、局部坐标和状态独立。'),
        ...componentProviders(features).map(p => entry('Provides=' + p.key,
          p.label + ' · 多项用英文逗号分隔。组件内有匹配且可用的控件时，才从「更多」收起入口。')),
        entry('Expose=[["InputStart","起始角度","-135"]]', '写在含有环形输入的子层。每行数组依次为字段、显示名、默认原文。实际取值写入子层原字段。'),
      ],
    },
    {
      title: '局部状态与联动', css: false,
      note: '状态由最近开启独立状态的父容器管理，未指定时属于当前画布。预览不读写偏好。页面和详情条件与原显示条件同时生效，不能隐藏播放键。',
      rows: [
        entry('LocalState=1', '写在容器上，子图层共用页面、歌单、选中项、详情和可视化效果。复制容器后分别控制。'),
        entry('Page=info', '所属页面 · 同名图层一起显示，留空跨页显示。页面名使用文字、数字、下划线或短横线。'),
        entry('InitialPage=info', '画布或独立容器的初始页面，默认第一项 Page。'),
        entry('OnClick=SetPage:info', '切换到同一组件内已有的页面。导航按钮通常不填 Page。'),
        ...Object.entries(DETAIL_WHEN).map(([key, label]) => entry('DetailWhen=' + key, label + '显示 · OnClick=ToggleDetails 切换')),
        entry('Remember=page,playlist', '在画布或独立容器中逐项选择本机偏好，默认不存。可选 ' +
          Object.entries(LOCAL_FIELDS).map(([key, label]) => key + '（' + label + '）').join('、')),
        entry('OnRowActivate=BrowsePlaylist:@item.id', '全部歌单 · 只浏览，联动同一组件的 DataSource=local。'),
        entry('OnRowActivate=SelectItem:@item.id,OpenDetails', '选中但不播放。用 TextBind=LocalTitle 或 LocalArtist 显示选中歌曲。'),
        entry(linked.trim().replaceAll('\r\n', '\n'), '双栏歌单组件 · 调整容器位置后放入已有画布。'),
      ],
    },
    {
      title: '集合与列表', css: false,
      note: '在 [List.名称] 下选数据来源。目录默认进入歌单，独立播放键从第一首播放。RowLayout 用逗号分字段、竖线换行，最多两行。旧 [Queue] 用 Inline 开启内嵌队列。',
      rows: [
        ...Object.entries(COLLECTIONS).map(([key, label]) => entry('DataSource=' + key, '列表 · ' + label)),
        ...Object.entries(ROW_DIRECTIONS).map(([key, label]) => entry('Direction=' + key, '列表 · ' + label)),
        entry('PlaylistId=', '指定歌单的本机 ID，可在编辑器按名称选择'),
        entry('RowWidth=128', '横向列表项目宽度'), entry('RowGap=4', '项目间距'),
        entry('RowButton=1', '独立播放键，目录中播放该歌单第一首'),
        ...Object.entries(ROW_FIELDS).map(([key, field]) => entry('RowLayout=' + key, '列表项 · ' + field.name)),
        entry('Inline=1', '队列 · 在画布内显示列表'),
        ...Object.entries(ROW_PRESETS).map(([name, value]) =>
          entry('RowLayout=' + value, '内嵌队列 · ' + name + '，可选 ' + Object.keys(ROW_FIELDS).join('、'))),
        entry('RowHeight=44\nRowCover=1', '自定义列表行 · 最小行高与歌曲封面'),
        ...Object.entries(ROW_ACTIONS).map(([key, label]) => entry('RowAction=' + key, '自定义列表行 · ' + label)),
        ...ROW_COLORS.map(field => entry(field.key + '=' + field.fallback, '自定义列表行 · ' + field.label)),
      ],
    },
    {
      title: '布局示例', css: false,
      note: '以下是 skin.ini 片段。位置和尺寸按设计画布的像素填写，具体值按图层调整。',
      rows: [
        entry('[Window]\nWidth=640\nHeight=120', '画布尺寸'),
        entry(`Group=${group}\nClosedWidth=480\nClosedHeight=100`, '[Window] 画布伸缩 · 跟随分组，收起宽高留空的方向保持不变'),
        entry('[Container.body]\nWidth=240\nHeight=100\nClip=1', '容器 · 裁切超出边界的内容'),
        entry('Parent=body', '坐标相对父容器，分组仍由 Group 控制'),
        entry('Parent=surface.base', '坐标相对独立表面 [Surface.base]，随表面移动'),
        entry('X=20\nY=20\nWidth=80\nHeight=80', '位置与尺寸'),
        entry('Background=#203040\nRadius=16\nOpacity=0.9\nZIndex=2', '背景、圆角、不透明度与层级'),
        entry('Text=正在播放\nFontSize=16\nColor=#FFFFFF\nBold=1\nAlign=center', '文本图层'),
        ...[...FONT_FIELDS, ...BASE_FIELDS].map(f => entry(f.key + '=' + f.example, fieldHint(f))),
        ...textSources.map(key => entry('TextBind=' + key, '文本图层 · ' + TEXT_SOURCES[key].name + '，无数据时显示 Text')),
        ...LOCAL_IMAGES.map(({ name, field, label, key }) => entry(field + '=assets/' + key + '.png', (name === 'pause' ? PART_NAMES.play : PART_NAMES[name]) + ' · ' + label + '，留空沿用皮肤默认图')),
        entry('Source=art-1.png', '图片图层 · 原有装饰图仍可使用'),
        entry('Source=assets/knob/base.png', '独立素材 · 皮肤目录内 PNG/GIF，使用 / 分隔，支持中文、英文字母、数字、下划线和短横线。状态图、收起图均可使用，灰度图仅限 PNG。'),
        ...SLIDER_COLORS.map(({ key, label }) => entry(key + '=#56E5CF', '进度或音量 · ' + label + '，留空恢复继承')),
        entry('PositionMap=art-1.png', '进度或音量 · 黑到白对应 0–100%，透明处不改值'),
        entry('HitMap=assets/buttons.png\nHitColor=#0099ff', '彩色点击图 · 用指定颜色限定按钮和图片的命中区域'),
        ...Object.values(FRAME_FIELDS).map(f => entry(f.key + '=' + f.initial, f.label + ' · ' + f.min + '–' + f.max)),
        entry('AutoOpen=1', '分组开关 · 加载皮肤后自动展开'),
        entry('ShowMute=1', 'Volume 自带静音键 · 1 显示，0 隐藏，留空时有独立静音键就隐藏'),
        entry('Hotspot=1', '透明热区 · 支持热区的按钮或滑杆'),
        entry(`[Toggle.${group}]\nText=展开`, '分组开关'),
        entry('Source=art-1.png\nClosedSource=art-2.png', '分组开关 · 展开图和收起图，省略收起图时沿用展开图'),
        entry(`Group=${group}`, '把图层加入分组'),
        entry(`[Toggle.${group}]\nX=120\nClosedX=20\nText=拖动`, '可拖动开关 · 未写 Group 时跟随自己的目标组'),
        entry('ClosedX=0\nClosedY=0', '分组收起位置 · 有独立表面时还需 AlphaClip=1'),
        entry('SpinRPM=6', '随播放每分钟旋转 6 圈，负数反向'),
        ...BIND_TARGETS.map(({ name, label, from, to }) => {
          const keys = bindingKeys(name)
          return entry(`${keys.source}=Progress\n${keys.from}=${from}\n${keys.to}=${to}\n${keys.inputFrom}=0\n${keys.inputTo}=1`,
            label + '绑定 · 可选 ' + sourceNames.join(' / ') + '，输入为 0–1')
        }),
        entry('PlayingOpacity=1\nPlayingRotation=15\nTransition=300', '播放时的不透明度、角度与过渡毫秒数'),
        ...EASINGS.map(value => entry('Easing=' + value, '过渡曲线')),
        ...Object.entries(VISUALIZERS).map(([key, label]) => entry('Effect=' + key, '音乐可视化 · ' + label)),
      ],
    },
    {
      title: '配色与图片', css: true,
      note: '配色取自 [Colors]。图片用在 background-image 等属性里，只有成功解码的素材才会发布变量。',
      rows: [
        ...Object.entries(COLOR_VARIABLES).map(([key, name]) => variable(name, '[Colors] ' + key + (key === 'OverlayOpacity' ? ' · 百分比' : ' · 颜色'))),
        ...keys.map(key => variable(artVariable(key), artworkFile(key, assets[key]) + ' · ' + (assets[key] ? '已提供' : '未提供'))),
      ],
    },
    {
      title: '当前样式', css: true,
      note: '打开速查表时，预览根节点和选中图层上可读取的其他 --mp- 变量。主题、模板和层级变化时这些值可能改变。',
      rows: Object.entries(computedVars).filter(([key]) => !known.has(key))
        .sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => variable(key, value)),
    },
    {
      title: 'CSS 属性', css: true,
      note: '浏览器展开简写后逐项校验。可用 @keyframes，不支持 !important、外部 URL 或自定义变量声明。',
      rows: [...CSS_PROPERTIES].map(key => entry(key + ': ')),
    },
    {
      title: 'CSS 函数', css: true,
      note: '函数需要放在接受它的 CSS 属性内。var() 仅可读取 --mp- 开头的变量。',
      rows: [...CSS_FUNCTIONS].map(key => entry(key + '()')),
    },
  ]
  return sections.filter(section => section.rows.length)
}

export const REFERENCE_FORMATS = { md: 'Markdown (.md)', txt: '纯文本 (.txt)' }
export type ReferenceFormat = keyof typeof REFERENCE_FORMATS
export const referenceFile = (css: boolean) => css ? 'skin.css' : 'skin.ini'

// 导出打开时的完整分组，保留代码换行。动态示例和样式只代表当前预览。
export function referenceText(sections: ReturnType<typeof referenceSections>, format: ReferenceFormat) {
  const md = format === 'md'
  const lines = [
    md ? '# 皮肤速查表' : '皮肤速查表', '',
    '各条是独立的配置或样式片段。图层名、分组名、素材状态和当前样式来自打开速查表时的皮肤预览。',
  ]
  for (const section of sections) {
    const file = referenceFile(section.css)
    lines.push('', md ? `## ${section.title} · ${file}` : `【${section.title}】 ${file}`, '', section.note, '')
    for (const { code, hint } of section.rows) {
      const label = hint ? ' — ' + hint : ''
      if (!md) lines.push(code + label)
      else if (code.includes('\n') || code.includes('`')) {
        const fence = '`'.repeat(Math.max(3, ...Array.from(code.matchAll(/`+/g), m => m[0].length + 1)))
        lines.push('', fence + (section.css ? 'css' : 'ini'), code, fence)
        if (hint) lines.push(hint)
        lines.push('')
      } else lines.push('- `' + code + '`' + label)
    }
  }
  return lines.join('\n').replace(/\r?\n/g, '\r\n') + '\r\n'
}
