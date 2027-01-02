# 前端

沿用[根规则](../AGENTS.md)。组件配色统一使用 `--mp` 前缀的 CSS 颜色变量。

## 按任务读一行

| 涉及范围 | 继续读 |
| --- | --- |
| 播放控制、音频恢复 | [播放](src/playback/AGENTS.md) |
| 歌单、队列、`stores/playlist.ts` | [歌单](src/playlist/AGENTS.md) |
| 搜索、站点、`stores/search.ts` | [搜索](src/search/AGENTS.md) |
| 皮肤引擎、外部配置 | [皮肤](src/skins/AGENTS.md) |
| `skins/editor/`、`components/skin-editor/`、`SkinLayoutEditor.vue`、`SkinCssEditor.vue` | [皮肤](src/skins/AGENTS.md) 和 [编辑器](src/components/skin-editor/AGENTS.md) |

## 选择验证

- 文案、CSS、间距先在对应界面检查布局和交互。可用 `pnpm dev:web`，浏览器模拟无法验证宿主行为。仅改前端测试直接跑测试。
- 逻辑改动从仓库根运行 `node --test renderer/tests/format.test.mjs`，换成相关文件，可一次传多个。类型或组件接口变化加 `pnpm typecheck`。影响广时用 `pnpm --filter renderer test`。
- 普通前端改动无需编译 C#。CEF 使用本地页面时确保前端产物与改动一致，必要时 `pnpm build:web`。涉及原生窗口或桥接时同时查 [宿主](../host/AGENTS.md)。
