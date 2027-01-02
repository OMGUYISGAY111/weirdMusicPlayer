# 歌单和队列

先区分歌单顺序、播放队列和当前游标。改排序、删除或恢复时，核对当前曲目、下一首和重载后的结果。涉及实际播放再读[播放规则](../playback/AGENTS.md)。

在 `renderer/tests/` 按影响选择 `library.test.mjs`（数据操作）、`playlistPersistence.test.mjs`（存档）、`playlist.test.mjs`（调度）或 `playlistPlaybackAdapter.test.mjs`（接线）。
