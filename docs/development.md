# 开发、验证与排错

> 返回 [项目 README](../README.md)

## 验证命令

常用开发命令见 [README](../README.md#常用命令)。下面命令用于验证需要真实宿主、CEF 或站点响应的路径；测试数据和生产账号请按各命令说明准备。

### 流式播放

真实 CEF 播放回归检查（静音，不操作现有播放器窗口；`dev`、`url` 要求 Vite 已启动）：

```powershell
dotnet run --project tools/playback-check -c Release -- dev D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
dotnet run --project tools/playback-check -c Release -- prod D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
dotnet run --project tools/playback-check -c Release -- url D:/MusicPlayerData/bili/BV183DFBkEBV.mp3
```

测试复用宿主启动配置和 `StreamRegistry`，在新的独立 CEF 进程中按播放器的 `preload=metadata` 加载 MP3。检查普通播放 12 秒、前后 seek、暂停恢复，再以 8 倍速从头解码整首歌直到 `ended`；同时定时触发 .NET GC 检查回调资源生命周期。另按字节比较 Range 响应，防止重复跳过或丢失数据。

### 封面缓存

真实 CEF 回归（宿主起一个本地图片站，验证「首次走网络并落盘 → 源站停掉后仍能显示 → 404 不写缓存」）：

```powershell
pnpm build:web     # 页面用 renderer/dist 的正式产物，顺带验证 CSP 放行了 cover:
dotnet run --project tools/cover-check -c Release
```

### 桌面模式

完整回归需要在 `examples/skins/` 下备好潮汐、声浪、夜航唱片和橘色磁带。后两套需包含唱臂、指针等动态绑定。

每次运行都使用独立的系统临时目录。测试通过或报错时，外层进程等待测试窗口所在的进程退出，只删除本次目录。若文件持续被占用，控制台会打印残留路径。强制终止外层进程可能跳过清理。

在项目根运行：

```powershell
pnpm build:web
dotnet run --project tools/playback-check -c Release -- desktop
```

设置 `$env:MP_CHECK_INSTANCES='1'` 后运行桌面测试，可检查重复控件。临时皮肤中包含三个队列按钮、两组标题、进度条和音量条，验证独立换图、框选同类热区、静音键设置、面板焦点、自定义单击动作与本地 WAV 的进度和音量同步。完成后执行 `Remove-Item Env:MP_CHECK_INSTANCES`。

只检查多个播放键时，在运行桌面测试前设置 `$env:MP_CHECK_MULTI_PLAY='1'`，结束后运行 `Remove-Item Env:MP_CHECK_MULTI_PLAY`。测试在临时皮肤的容器内添加第二个播放键，检查隐藏保护和撤销，给第二个按钮配置六张独立状态图并还原其中一张再撤销，保存重载后用两个按钮交替播放、暂停本地 WAV，逐项检查两组图片尺寸。

只检查 B 站分 P 时，在运行桌面测试前设置 `$env:MP_CHECK_PARTS='1'`，结束后运行 `Remove-Item Env:MP_CHECK_PARTS`。测试在真实 CEF 窗口使用模拟的搜索和视频详情，检查按需展开、重复展开复用详情、同一 BV 的两段分别加入歌单、播放选中段的 `cid` 和带参链接换 P。测试在选轨后停止，不请求音频。

只检查慢请求期间的交互时，在运行桌面测试前设置 `$env:MP_CHECK_MEDIA='1'`，结束后运行 `Remove-Item Env:MP_CHECK_MEDIA`。测试使用真实 CEF 页面与窗口，模拟站点保持解析、恢复、搜索、视频信息和下载解析未完成。检查拖窗调用往返、换肤、缩放、置顶、最小化、进度禁用、独立搜索、切歌及暂停取消。拖窗计时只覆盖宿主请求，不模拟系统鼠标移动。

单独检查桌面工具条缩放和连续输入时，在运行桌面测试前设置 `$env:MP_CHECK_INPUTS='1'`，结束后运行 `Remove-Item Env:MP_CHECK_INPUTS`。测试使用「调音台」和「经典简约」，检查长滑杆与打开前工具条的屏幕中心对齐、靠边时完整可见、底板在按下与松开时的透明度、拖动时滑杆位置与皮肤实际宽度、重置、按皮肤记忆倍率、上下限和 Esc 关闭，再检查 75% 倍率下的推杆操作、边缘命中和表面间隙穿透。

单独验收「我们的音乐会」时，执行桌面测试前设置 `$env:MP_CHECK_CLASSROOM='1'`，结束后运行 `Remove-Item Env:MP_CHECK_CLASSROOM`。测试在紧凑模式用本地 WAV 和两张本地测试封面检查七页循环、隐藏进度条、快进与回听十秒、七组课件和欣赏页各自循环、跨视图返回对应页、翻页切歌和封面标题更新，以及搜索、队列和歌单面板的打开。还会在布局编辑器检查 14 个选项并切换课件和欣赏页，再进入桌面模式验证滚轮翻页和末页返回。逐页截图保存在 `artifacts/ui-check/classroom-*.png`。

单独验收子皮肤时，执行桌面测试前设置 `$env:MP_CHECK_VARIANTS='1'`，结束后运行 `Remove-Item Env:MP_CHECK_VARIANTS`。测试用「三态电台」和本地 WAV 检查切换后的播放进度、画布和原生穿透，再从无返回键的看板进入设置，切回主皮肤，编辑迷你横条的双击目标并保存重开。还会在临时皮肤中创建首个和同级子皮肤，检查名称、路径、重名保护及原稿的撤销和保存。

只检查编辑器重叠选层、对齐线及横拖调数时使用环境变量 `MP_CHECK_EDIT_DRAG=1`。测试以 CEF 输入事件操作实际编辑器，另外用模拟屏幕矩形与指针跳转验证换边算法。测试不会主动移动系统光标。

浏览器回归可在启动 `pnpm dev:web` 后运行 `node tools/ui-check/searchBar.mjs --chrome "C:\Program Files\Google\Chrome\Application\chrome.exe" --skin-canvas`。用封面完全盖住音乐可视化，检查原地轮选、父子缩放、边缘与中心对齐、从右侧双箭头起拖、光标切换、横拖预览、Esc、撤销及保存重开。皮肤目录读写和屏幕换边由测试模拟。

只检查皮肤缩略图缓存时使用环境变量 `MP_CHECK_THUMBNAIL=1`。在临时用户目录准备红、绿两张本地封面和测试音频，通过真实 CEF 窗口验证切歌后缩略图的封面像素、关闭重开时绘制次数、替换外部素材、切换 CSS 和绘制失败回退。测试结束后清除该变量。

只检查桌面横拖换肤时使用环境变量 `MP_CHECK_SKIN_DRAG=1`。测试先模拟 Windows 的鼠标激活询问和激活结果，再向原生拖动层发送鼠标消息。检查按下后页面焦点、鼠标捕获、按住停顿、五张卡片居中裁切、同一卡位内两个窗口的裁切变更次数、中央和两侧的切点、近远两级模糊、中央名称的渐变范围与双向滑动、临近阈值时的主次和切换后的居中、指示线在三分之一、三分之二行程和临近切换点时的长度及切换后的恢复、五款往返和十款单步切换时的预览复用、素材尺寸请求复用、切换后的放大居中、减少动态效果、密集移动合并后的位置、在同一卡位停留后切换实际皮肤和倍率、松手才写入偏好并返回原位滑杆、捕获丢失和 Esc 取消预览。打开滑杆时检查五款预览已隐藏挂载且不参与窗口裁切，两层各自显示同一组 PNG，开始横拖复用原节点。在十款皮肤中按帧模拟快速划出预热范围再反向，逐帧检查五个卡位的缩略图尺寸和可见性，确认名称随手势更新且大播放器保持原皮肤。用橘色磁带和夜航唱片覆盖横向与窄高预览。用「我们的音乐会」模拟图片解码等待，检查中央加载提示、反向拖动、减少动态效果和松手后滑杆提示的清除。手动验证时需在缩放模式下从空白处按住横拖，越过实际屏幕边缘后继续拖动，观察光标和卡片是否连续。

只检查桌面预览定位时使用环境变量 `MP_CHECK_ANCHOR=1`。测试将 880 × 556 画布以 71% 倍率分别拖到工作区左下角、右下角，对比打开长滑杆、变更倍率并关闭、切换到浮动设置时皮肤的物理屏幕矩形。

只检查桌面浮动设置与高画布缩放时使用环境变量 `MP_CHECK_FLOAT=1`。验证普通模式边角缩放、移动边界、双击复位、桌面设置平移和原生命中、54% 到 62% 的实际高度、设置卡片高度、滑杆上限、工具条与更多菜单命中，结束后清除该变量。

在桌面测试命令前设置 `$env:MP_CHECK_SAKURA='1'` 检查[樱音](../examples/skins/樱音)，或设置 `$env:MP_CHECK_CLOCKWORK='1'` 检查[发条星夜](../examples/skins/发条星夜)。每次只设一个变量，结束后用 `Remove-Item Env:MP_CHECK_SAKURA` 或 `Remove-Item Env:MP_CHECK_CLOCKWORK` 清除对应变量。测试使用临时队列与本地 WAV，在 Windows 桌面模式点击人物和播放键，比较播放、暂停时的人物截图，并检查透明角和放大后的按钮区域。

「发条星夜」还会在临时皮肤里关闭动态透明裁切，保存、重开后再启用。测试读取原生窗口区域，检查帽檐扫过的位置在首次播放、循环、暂停和 125% 缩放时是否按姿势切换。浏览器截图只能检查人物画面，无法单独证明桌面穿透生效。

只检查 GIF 时，在桌面测试命令前设置 `$env:MP_CHECK_GIF='1'`，结束后运行 `Remove-Item Env:MP_CHECK_GIF`。测试模拟选择文件，在 Windows 客户端中换图、撤销、重做、批量导入和保存。重开后对按钮截图取样，检查两帧颜色，再封装组件并插入另一款皮肤，核对原始字节和文件名。

只检查布局组件时，在上面的桌面测试命令前设置 `$env:MP_CHECK_COMPONENTS='1'`，结束后运行 `Remove-Item Env:MP_CHECK_COMPONENTS`。测试检查层级 0 筛选和保存重开，并用机械音量表检查父层被筛掉时的子层定位与拖动、整体拖动、单选子层、移动轴心、选回父层和撤销。还会在临时皮肤中封装旋钮，再向已有同名图片的另一款皮肤插入两次，检查 PNG 像素、原文件、删除本机模板后的参数恢复和保存重开。与浏览器 `--skin-components` 共用[旋钮配置](../tools/ui-check/component-knob.ini)。

同一命令还会验证旧模板迁移、内置组件预览、首次导入、同版本副本、更新与降级、无效包拒绝和库中原件删除后的实例恢复。桌面测试使用真实 CEF 界面和宿主组件库，模拟文件选择对话框的返回值，交给 [ComponentChecks](../tools/playback-check/ComponentChecks.cs) 读写实际归档。`artifacts/ui-check` 下生成资源库和导入预览截图、`机械音量旋钮.mpcomponent` 示例。手动检查原生对话框时，从布局编辑器的组件资源库导出到库外，再分别取消和确认导入，核对文件位置和库中条目。

回归检查使用独立临时配置和隐藏的 CefSharp 窗口。声浪测试用 `stream://` 播放 100 Hz、1 kHz、8 kHz 的间歇测试音和无声段，验证分频、起音、静音、跳转、切歌、减少动态效果及 CSS 开关。CEF 测试进程关闭声音输出。

布局编辑回归通过 CEF 鼠标事件滚轮缩放、拖动画布外框和控件，验证撤销、重做、保存重开、文件冲突和另存副本。图片检查向文件输入框传入生成的 PNG，并验证缩略图、保存结果和素材复用。浏览器的 `--skin-css` 检查还会模拟宿主读写，验证文字图层隐藏、恢复和保存后保留正文与层级，检查坐标越界提示，并在保存重开后逐一点击矩形热区的四角，确认每次都能切换静音。

### 音频下载

```powershell
dotnet run --project tools/download-check -c Release
```

本地音频站覆盖命名、重名、扩展名、字节一致、404 和设置目录读写。

### 搜索与界面

从项目根运行：

```powershell
pnpm --filter renderer test # 测试使用 Node 22.18+ 的 TypeScript 类型擦除
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" # 从默认入口检查首屏和搜索栏点击（先 pnpm dev:web）
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" --compact # 临时配置和本地 WAV，检查两款皮肤、模式切换及歌单管理
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" --skin-containers # 用机芯检查图层折叠、拖动预览与取消、撤销重做及保存重开
node tools/ui-check/searchBar.mjs --chrome "<chrome.exe 路径>" --skin-css # 临时配置中模拟文件读写和剪贴板，验证外部样式、选择器、预设与草稿隔离
dotnet run --project tools/media-search-check # 离线检查第三站点的五条路径、代理选择、错误分类、响应解析与设置
dotnet run --project tools/media-search-check -- --live # 实际请求所有注册站点，各取 3 条链接
dotnet run --project tools/media-search-check -- --resolve-bili https://www.bilibili.com/video/BV183DFBkEBV # 解析音轨地址及元数据，不保存媒体文件
```

2026-10-28 用「晴天 周杰伦 叶惠美」实测，两站均返回 3 条视频链接，YouTube 包含官方 MV。搜索结果受关键词和平台排序影响，不保证是原曲或官方版本。

## 踩过的坑

**清单在 [`rules/pitfalls.md`](../rules/pitfalls.md)** —— 按领域分组：工具链与构建、CefSharp 集成、自定义协议与安全上下文、流式播放与转码、封面与浏览器缓存、外部工具与平台、前端交互时序、数据目录与打包、文档与代码的一致性。每条按**现象 / 根因 / 解法 / 教训**四段写，末尾有按编号的速查索引。

这份清单是**权威真源**：

- **修 bug 的提交必须在对应领域追加一条**（见 [`AGENTS.md`](../AGENTS.md)），功能提交、重构提交不强制；
- 已修复的条目不删除，编号只增不减 —— 它的价值是防复发，不是待办；
- README 和 `docs/` 保留**设计理由**（例如为什么封面要在应用层按内容缓存、为什么 http 媒体必须走 `stream://`），`rules/pitfalls.md` 保留**排查路径**（看到什么现象 → 为什么会这样 → 怎么查）。两者冲突时以 `rules/pitfalls.md` 为准。
