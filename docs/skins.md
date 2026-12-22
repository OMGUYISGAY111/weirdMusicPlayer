# 皮肤

> 返回 [项目 README](../README.md)

## 播放器皮肤

打开 **设置 → 播放器皮肤**，红框标出当前生效的皮肤。鼠标停在卡片区时，**滚轮向下选下一款，向上选上一款**，也可以在触控板上横滑。移出卡片区后，滚轮照常滚动设置页。

横向拖动可连续浏览多款皮肤，途中可以随时反向。松手或停止滚动时，卡片会自动对齐到最近一款。没过中点就回到原卡，越过中点就选中相邻卡片。滑动途中经过的皮肤不会逐个应用或保存。

也可直接点击旁边的卡片或用左右箭头切换。卡片获得焦点后，按左右方向键切换，按 Home 或 End 跳到首款或末款。点击右上角的序号可按完整名称直接选择。

![皮肤卡片轮播，当前选中潮汐](skin-carousel.png)

有三款及以上皮肤时，选中的卡片居中放大，两侧最多各显示两张预览。只有两款时并排显示。缩略图使用各自的皮肤和暂停的模拟播放状态，切换时不会打断正在播放的音乐。

打开 **设置 → 播放器皮肤 → 编辑布局**，可用滚轮放大细节，点画布拖动外框改变宽高，或选中控件后[更换图片](skin-layout.md#给组件换图)。[L3 布局编辑器说明](skin-layout.md#可视化布局编辑器) 介绍了如何创建副本和编辑已有布局。

打开 **设置 → 播放器皮肤 → 编辑皮肤 CSS**，可直接点选预览里的图层，插入动效或编辑样式。[编辑器说明](skin-css.md#在播放器里编辑) 包含预览、保存副本和处理文件冲突的步骤。

在 Windows 客户端打开 **设置 → 播放器皮肤 → 制作模式**，保存 `skin.ini`、[`skin.css`](skin-css.md) 或 PNG 后即可预览。关闭设置仍会监听，取消勾选或重新启动后停止。默认使用手动刷新。制作模式仅在文件变动后合并刷新，沿用手动刷新的目录和图片校验。

设置页按文件夹列出配置提示，标明行号、区块、未知属性和缺少的装饰图。制作模式下，同一 ID 的自由布局未通过校验时，保留上次有效布局，方便对照修改。没有可用布局时沿用基础模板。详见[制作与排错](skin-layout.md#制作与排错)。

在 **设置 → 播放器皮肤 → 皮肤缩放** 调整队列播放器大小（50%～200%），按 **重置** 回到 100%。也可以在完整、紧凑或桌面模式下，把鼠标移到播放器左边或右边的中段，出现双向箭头后向外拖动放大、向内拖动缩小。桌面工具条的六点手柄仍用来移动窗口。

每款皮肤按生效的 ID 在本机单独保存倍率。自由布局沿用原始设计宽高比和控件坐标，模板按可用宽度排版。空间不足时实际尺寸受窗口和屏幕限制，保存的倍率不变。桌面工具条和弹出面板保持原尺寸，窗口裁切跟随可见皮肤。无需修改已有的 `skin.ini` 或 PNG。

桌面模式下打开设置，卡片在上，实际播放器皮肤在下。拖动滑杆、重置或切换皮肤时可直接查看大小。此时设置卡片内可滚动，点击下方预览只会关闭设置。桌面窗口为最大可用倍率预留空间，让调节期间的滑杆位置保持稳定。

在 **设置 → 播放器皮肤** 选择「经典简约」或「蓝色随身听」。底部队列播放条和播放器调试页立即切换，关闭设置即可。队列为空时也能从播放条的放大镜开始搜索。蓝色随身听的液晶屏显示歌曲和时间，拖动屏内滑杆跳转，按 − / + 调音量，点击中间的音量表切换静音。

![蓝色随身听播放条](player-aqua.png)

皮肤偏好由 [设置 store](../renderer/src/stores/settings.ts) 保存到当前站点的 localStorage（`music-player.skin.v1`）。开发版与正式版分别保存。旧的内置皮肤键直接可用，存储不可用时仍可在当前会话切换。

### 用 skin.ini 自由摆放控件

在 Windows 客户端进入 **设置 → 播放器皮肤 → 打开皮肤目录**，复制 [示例目录](../examples/skins) 下的一个或多个文件夹进去，点击 **刷新皮肤**，再选中皮肤。文件应位于 `Skins/橘色磁带/skin.ini` 这一层。

| 示例 | 可以试着改什么 |
| --- | --- |
| [薄荷横条](../examples/skins/薄荷横条/skin.ini) | 无需图片。调整两个圆角面板的间距，单独摆放静音键和音量条。 |
| [橘色磁带](../examples/skins/橘色磁带/skin.ini) | 修改两只卷轴的转速，拖动音量滑杆或切换静音，观察音量表指针。 |
| [夜航唱片](../examples/skins/夜航唱片/skin.ini) | 播放后拖动进度条，观察唱针向内移动。暂停后唱针归位，支点上的指示灯熄灭。 |
| [寻声](../examples/skins/寻声/skin.ini) | 切换搜索模式或站点，按回车打开结果抽屉。在布局编辑器调整[输入框和下载按钮的反馈](skin-layout.md#输入与异步任务)。 |
| [双舱电台](../examples/skins/双舱电台) | 把 A、B 两舱都切到「歌单」，分别浏览不同歌单。试着只为 A 舱开启[记住页面与歌单](skin-layout.md#局部状态与组件联动)。 |
| [IRIS](iris.md#安装外部皮肤) | 播放时观察光圈和两翼。拉出控制台，暂停后再收起，比较 `OpenWhen` 与手动开合的作用。 |

![橘色磁带播放预览](layout-tape.png)

复制一份示例，改掉 `Id` 和 `Name`，调节 `[Play]` 的 `X`、`Y`，保存后刷新即可看到效果。参见 [自由布局制作指南](skin-layout.md)，包含最小配置、控件表和三款实机预览。

在 `[Image.名称]`、`[Cover]` 或 `[Shape.名称]` 中设置 `SpinRPM = 8`，播放时每分钟顺时针旋转 8 圈。暂停时保持角度，恢复后继续。填负数反转，填 0 关闭。经典简约的封面和自由布局均尊重系统的减少动态效果偏好。

同一组图层支持[旋转支点、播放过渡和数值绑定](skin-layout.md#旋转支点播放过渡和数值绑定)。用 `OriginX`、`OriginY` 定位支点，`PlayingRotation`、`PlayingOpacity` 指定播放时的角度和透明度。`Bind=Progress` 复用进度条的比例，`Bind=Volume` 读取静音后的实际音量。也能用同一组数据驱动水平偏移、垂直偏移和不透明度，见[仪表](../examples/skins/仪表/skin.ini)。INI 的过渡只控制角度和透明度，既有控件的命中区域和桌面裁切保持固定。

### 用一张 PNG 制作皮肤

1. 启动 Windows 客户端（开发时可用 `pnpm dev`），进入 **设置 → 播放器皮肤 → 打开皮肤目录**。目录在当前用户数据目录下的 `Skins`。纯浏览器预览只显示内置皮肤。
2. 新建子文件夹，如 `晚霞`，放一张真正的 PNG，命名为 `background.png`。可以只放按钮图，其他部分自动沿用模板。
3. 点击 **刷新皮肤**，选择「晚霞」。以后直接覆盖同名图片并刷新即可。启动时也会扫描。移除文件夹后刷新会暂时使用默认皮肤，放回再刷新即可恢复。

| 模板 | 支持的文件名 |
| --- | --- |
| 两款内置模板共用 | `background.png`、`play.png`、`pause.png`、`previous.png`、`next.png`、`search.png`、`queue.png`、`more.png`、`cover-mask.png` |
| 经典简约额外支持 | `volume.png`、`mute.png`、`progress-track.png`、`progress-fill.png`、`progress-thumb.png` |

按钮图片可以加 `-hover`、`-pressed` 后缀，例如 `play-hover.png` 和 `pause-pressed.png`。允许只放其中一张。播放、切歌、音量和公共功能按钮共用 [按钮选图组件](../renderer/src/skins/ButtonArtwork.vue)。详见[状态图片与转速](skin-layout.md#状态图片与转速)。

背景居中铺满。经典简约默认在照片两端叠加较多底色，方便阅读曲目信息和识别按钮。按钮图建议用透明底正方形，封面遮罩按透明度裁切。随身听保留自己的音量表和进度滑杆。省略 `[Window]` 时，布局和点击范围由模板决定。

可选的 `skin.ini` 放在图片旁，使用 UTF-8。省略时名称和标识取文件夹名，模板为经典简约。指定稳定的 `Id` 后可以重命名文件夹。两个文件夹使用同一 ID 时按文件夹名排序保留第一项，设置页提示冲突。将 `Base` 改成 `aqua` 可使用蓝色随身听。

```ini
[Skin]
Id = sunset
Name = 晚霞
Base = default
```

只扫描直接子目录，忽略链接和未支持的素材。单个 INI 上限 16 KiB，PNG 每张最多 8 MiB、每边最多 4096 像素，单次扫描的图片快照预算为 64 MiB。超限或损坏的图片会被跳过。宿主只按图片内容哈希提供 `skin://images/` 地址，页面不传入文件路径。刷新会替换内存中的图片快照。

### 调整文字颜色和背景遮罩

在皮肤文件夹的 `skin.ini` 里加入可选的 `[Colors]` 段，保存后点 **设置 → 播放器皮肤 → 刷新皮肤**。以下示例适合深色照片。

```ini
[Colors]
Title = #FFFFFF
Artist = #DDDDDD
Icon = #FFFFFF
Accent = #FF6688
Overlay = #000000
OverlayOpacity = 30
```

- `Title` 和 `Artist` 分别控制歌名和歌手。只想改字色时可只写这两行和段名。
- `Icon` 控制播放条上的默认图标，PNG 保留原色。`Accent` 控制经典模板的播放键底色和进度填充，以及随身听的进度轨道和音量表。自带图片的控件优先显示图片。
- `Overlay` 控制背景图片上方的遮罩颜色。单独修改它会保留模板原有的不透明度分布。`OverlayOpacity` 为 0 到 100 的整数，设定后整张图片使用相同的不透明度。填 `0` 显示原图，填 `100` 完全遮住图片。省略 `Overlay` 时使用主题底色。没有背景图时遮罩不生效。
- 两款模板均支持这些设置，颜色使用 `#RRGGBB`。未设置的项目沿用模板默认值。格式错误的项目会在设置页提示，其他有效配置仍然生效。颜色只作用于当前皮肤，播放器面板和设置页保留原配色。

### 运行时皮肤目录

- [注册表](../renderer/src/skins/registry.ts) 声明内置皮肤。[皮肤类型](../renderer/src/skins/types.ts) 从表的键派生 `BuiltinSkinId`，运行时皮肤使用 `external:<标识>`，两者合为 `SkinId`。外部标识非空，不能含空白或额外的冒号。
- [目录](../renderer/src/skins/catalog.ts) 的 `skins` 供设置列出选项，`getSkin` 和 `hasSkin` 只查当前目录，`resolveSkin` 在缺失时返回默认皮肤。设置的 `selectedSkinId` 保留用户选择，`activeSkin` 随目录派生。设置高亮、播放视图和桌面宽度跟随生效皮肤。临时回退不写存档，皮肤重新出现后自动恢复。
- `refresh(load)` 接收异步函数，返回完整的外部定义列表。目录按最后发起的请求整批更新，首次成功后 `ready` 为真。读取失败、重复 ID 或无效定义会拒绝该批并保留原目录。空列表只移除外部条目。
- [外部定义](../renderer/src/skins/external.ts) 解析名称、模板和素材，把原始标识编码后加上 `external:` 前缀。[布局解析](../renderer/src/skins/layout.ts) 校验画布和控件。桌面首选宽度取画布宽度，未提供布局时沿用模板。
- [SkinView](../renderer/src/skins/SkinView.vue) 只为当前视图解码图片。有效的自由布局交给 [LayoutPlayer](../renderer/src/skins/LayoutPlayer.vue)，它复用播放键、音量和公共功能入口。[useProgress](../renderer/src/skins/useProgress.ts) 共享时间、进度和缓冲区计算。外部文件不能指定组件或脚本。[目录回归测试](../renderer/tests/skinCatalog.test.mjs) 覆盖解析、刷新、模板回退和示例渲染。

### 增加内置皮肤

1. 在 [skins](../renderer/src/skins) 下新建 Vue 组件，接收 `player: SkinPlayer`。通过 [usePlayer](../renderer/src/skins/usePlayer.ts) 提供的只读状态和操作绘制界面，可复用 `PlayerTransport.vue` 的切歌和播放按键。用 `FeatureSlot` 选择要直接放在皮肤上的功能，可按需保留 `mode` 和 `actions` 两个兼容插槽。
2. 在 [registry.ts](../renderer/src/skins/registry.ts) 的 `PLAYER_SKINS` 中注册稳定键、显示名、组件和桌面模式首选宽度 `desktopWidth`（CSS 像素）。目录自动收录内置条目。组件配色沿用 [main.css](../renderer/src/styles/main.css) 的 `--mp-*` 变量。
3. 换肤只替换 `AudioPlayer` 内部的视图。保持 `QueuePlayer`、`AudioPlayer` 及其控制器常驻，避免用皮肤键重建播放器。内置皮肤随应用构建，当前不加载外部脚本。
4. 桌面模式默认按皮肤根元素裁切。若皮肤有多个独立区域，给每块可见表面加 `data-desktop-surface`，使用四角一致的像素或百分比圆角。挂载到页面外层的模态对话框在卡片上加 `data-desktop-dialog`。

### 增加播放器功能

每个播放器拥有独立的功能表和面板。通用功能在 [features/registry.ts](../renderer/src/features/registry.ts) 的 `common` 中声明，需要队列的功能在 [useQueueFeatures](../renderer/src/features/queueFeatures.ts) 中声明。功能键由两张表派生，`more` 留给公共菜单。队列播放器注入播放模式、搜索、队列、歌单管理、设置、界面模式、下载、打开目录和日志。调试页的本地播放器不会控制后台队列。

按 [Feature 类型](../renderer/src/features/types.ts) 选择形态。即时操作提供 `paths` 与 `run(player)`，可用 `closeOnRun: true` 在切换布局或打开对话框前收起菜单并恢复焦点。独立面板提供 `paths` 与 `panel`，内嵌控件提供接收 `player` 和 `inMenu` 的 `control`。面板可发出 `close` 事件。需要更多空间的面板可声明 `size: 'large'`，宽度上限为 820px，高度按播放器上方的可用空间限制。`data-initial-focus` 标记打开时接收焦点的元素。长期状态应存在功能层或 store 中，避免跟着皮肤控件销毁。

例如给通用功能表新增一个回到开头的动作，只需在 `common` 中增加以下条目。

```ts
restart: {
  label: '回到开头',
  paths: ['M5 5v14', 'M19 5 8 12l11 7Z'],
  run: player => player.seekTo(0),
},
```

- 皮肤可直接挂载 `<FeatureSlot name="volume" />` 使用默认控件，也可像 [AquaPlayer](../renderer/src/skins/AquaPlayer.vue) 一样在标签内放自己的控件。作用域插槽提供 `feature`、`player` 和可绑定到点击事件的 `activate`。
- [布局分配](../renderer/src/features/layout.ts) 以实际挂载的插槽为准。每个键只显示一次。未分配的功能自动进入 `more`，按 `priority` 降序排列，同优先级按注册顺序。没有更多插槽时由外层补按钮，菜单为空时不显示。响应式布局用 `v-if` 卸载位置，`v-show` 和 CSS 隐藏仍占位。
- [公共面板](../renderer/src/components/FeaturePanel.vue) 随播放器常驻。点击外侧关闭，按 Esc 返回入口。换肤时收起面板，保留播放和下载状态。播放、切歌和进度仍是皮肤的基础界面，新功能要通过注册表接入才能自动回退。
