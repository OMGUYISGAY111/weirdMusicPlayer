# WMP 皮肤导入

从项目根目录运行，需要 Python 3 和 Pillow。第一个参数是设置中「打开皮肤目录」对应的路径。后续参数是本机已有的 WMZ。工具拒绝覆盖同名目录。

```powershell
python tools/import-wmp.py "D:/MusicPlayerData/Skins" "Plus! da Vinci.wmz" "Headspace.wmz"
```

在设置里刷新皮肤，再选 Da Vinci、Headspace 或 Half-Life 2。推荐进入桌面模式。工具为这三款原包提供固定坐标映射。其他包只把 BMP 按编号转成 PNG，不生成可用布局。脚本不会启动 WMP，也不执行包内 JS。素材版权归原作者，仓库不附带原包。

## Half-Life 2

右上控制区、暂停键和中央标志的悬停动画同时使用 GIF 透明索引和洋红色键。导入时逐帧移除色键，再把暂停按钮合成到控制区底图上。已有皮肤可将原包导入空目录，备份后单独更新 `assets` 下的 `m_trans_hov.gif`、`pause_hover.gif` 和 `m_logo_hov.gif`，保留自己的布局。

```powershell
python tools/import-wmp.py "D:/MusicPlayerData/Skins" "D:/downloadBrower/Half-Life_2.wmz"
```

适配含 `hl2_se.wms` 的 The Skins Factory 版本。输出目录为 `WMP Half-Life 2`，显示名为 `Half-Life 2`。主窗口使用原始 339 × 300 坐标。启动后外环、右上盖和中央舱门分段打开，点圆盘上方偏右的小圆钮可以收起或再次展开。编辑器中选择 `Image.outer`、`Image.lid` 和 `Image.center` 可分别调整[开合时序](skin-layout.md#帧动画)与[音效](skin-layout.md#交互音效)。

| 位置 | 操作 |
| --- | --- |
| 右上控制区 | 播放或暂停、停止、上一首、下一首共用原包的彩色点击图 |
| 圆盘左右两条弧线 | 拖动调整进度和音量，分别使用原包的 33 帧和 27 帧序列图 |
| 中央标志和下方弹出键 | 打开更多和搜索 |
| 左下方小圆钮 | 静音 |
| 底部三个按钮 | 切换律动条、打开设置或播放队列 |
| 右侧三个按钮 | 最小化、打开歌单或关闭 |

移植范围是音频主窗口。原版独立信息窗、视频、均衡器处理和标志脉冲效果未移植。音乐响应和各功能面板使用本播放器的实现。

## Da Vinci

604×410，主屏使用律动条。中间按钮播放或暂停，左右为上一首和下一首，右侧竖杆控制音量，底部箭头打开更多。原包的齿轮与翅膀属于同一张静态底图。部分装饰键、WMP 视频、原版均衡器和播放列表抽屉没有移植。

## Headspace

依据原包 `headspace.wms` 和 `headspace.js`，按 760×394 设计坐标记录。以下是原版位置，单位为像素。移动时间 120 毫秒，见 [WMP moveTo](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/wmp/ambientattributes-moveto)。

| 部位 | 原版 |
| --- | --- |
| 头部 | 左上角 (261, 0)，宽 234，高 394，始终固定 |
| 左侧 | 左耳和均衡器整体宽 269，高 170，Y=86，X 从 207 到 0。Balance、Volume、十段增益和 reset 位于耳朵与头部之间 |
| 右侧 | 播放列表和右耳整体宽 272，高 170，Y=86，X 从 277 到 488。列表位于 (501, 96)，宽 172，高 140，含来源下拉框、歌曲名和时长 |
| 效果选择 | 太阳键在屏幕上方，选择条相对头部从 (30, 33) 移到 (30, 59)，宽 174，高 26。左右切换效果，× 收回 |
| 视频 | 视频区域相对头部为 (21, 70)，193×135，播放视频时自动收回并禁用效果选择，视频结束恢复音乐可视化 |

左、右开关独立。两侧收起、仅左、仅右、双开四种外形各可显示或隐藏效果条，共八种音频布局。视频沿用四种外形。播放时暂停键覆盖播放键，悬停和按下属于按钮反馈，不另计布局。原版关闭右抽屉后会把视图宽度缩到 549。本播放器固定设计宽度，按 PNG 裁切多余空白，避免头部随窗口居中而移动。

点击两侧箭头或进度条两端的小图标切换对应面板。音量可调，点击 Volume 标签静音。平衡、十段均衡器和 reset 保留中性位置的外观，没有音效处理。右侧用 `[Queue]` 的 `Inline=1` 显示当前队列和本地歌单，只有当前曲目有已解码时长。选歌复用播放队列逻辑。太阳键调用 `[Effects]`，可切换本播放器的律动条和旋涡。下方箭头打开更多。原版视频仅核对了布局，未接入播放。

## 桌面验收

先构建前端。Half-Life 2 可用以下命令单独验收。测试将皮肤复制到独立目录，检查三段音效启动、彩色热区、弧形控制、桌面透明轮廓、中途反向和编辑器保存重开。截图保存在 `artifacts/ui-check/hl2-*.png`。

```powershell
$env:MP_CHECK_HL2 = 'D:/MusicPlayerData/Skins/WMP Half-Life 2'
try { dotnet run --project tools/playback-check -c Release -- desktop }
finally { Remove-Item Env:MP_CHECK_HL2 }
```

测试另外两款时，设置 `WMP_SKINS` 为上述导入输出的父目录（含 WMP Da Vinci 和 WMP Headspace）。运行 `dotnet run --project tools/playback-check -c Release -- desktop`。该模式使用独立临时数据、音频测试信号和真实 CEF 窗口，检查原生区域、缩放、鼠标命中和特效切换，将截图写到 `artifacts/ui-check`。不设置这两个变量时运行原桌面回归。
