# 樱音

日系桌宠示例。把整个「樱音」文件夹放入播放器的皮肤目录，在设置里刷新并选择「樱音」。打开「更多 → 桌面模式」后，透明区域会露出桌面。

- 点少女或左下角播放键切换播放和暂停。鼠标放在少女上滚动可调节音量。
- 播放时显示 48 帧的双马尾舞蹈循环。暂停、停止或没有歌曲时显示固定的休息姿势。静音仍在播放时会继续跳舞。
- 右边依次是上一首、下一首和更多。拖动底部进度条可跳转。

## 换成自己的桌宠

图层 `[Image.sakura]` 默认读取 `art-1.png`，播放时由 `State1When=Playing` 切换到 `art-2.gif`。两张图都是 568 × 380 像素，按 284 × 190 设计像素显示。两张图的文件名要不同，避免静图与动图共用同一素材名。

`background.png` 包含控制条和覆盖所有舞姿的静态轮廓。更换人物时应同步调整轮廓，避免桌面窗口截去伸出的手和头发。关闭自定义 CSS 也能使用这款皮肤。

## 素材署名

少女、表情与舞蹈帧、播放条为本示例原创。樱花发饰及周围的装饰来自 Twitter, Inc. 和其他贡献者的 [Twemoji 14.0.2](https://github.com/twitter/twemoji/tree/v14.0.2)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可使用。

使用了[樱花](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1f338.svg)、[音符](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1f3b6.svg)和[闪光](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/2728.svg)，缩放、旋转并合成到 PNG 和 GIF 中。分享皮肤时请保留这份署名。
