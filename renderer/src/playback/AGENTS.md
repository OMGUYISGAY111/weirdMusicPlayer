# 音频播放

先区分媒体控制器、恢复逻辑和[队列调度](../playlist/AGENTS.md)。改异步流程时检查切歌、暂停或取消后旧请求是否仍能改变当前状态。

控制器用 `renderer/tests/mediaElementController.test.mjs`，涉及队列再选 `queuePlayback.test.mjs`。音频流、拖动续传或恢复还要按[流式播放验证](../../../docs/development.md)用真实 CEF 复测受影响路径。
