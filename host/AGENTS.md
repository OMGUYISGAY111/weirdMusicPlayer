# Windows 宿主

涉及桥接先对照 `HostApi.cs` 和 [前端镜像](../renderer/src/bridge/host.ts) 的参数、返回值、失败和取消行为。皮肤文件与窗口改动按[皮肤约束](../rules/skin-engine.md)验收。

- 只改 C# 时无需重建未变化的前端。可用 `dotnet build host/MusicPlayer.Host.csproj -c Release`。若[专项检查](../tools/AGENTS.md)已编译同一配置，无需单独再编译。
- 涉及 CEF、系统输入或窗口时用真实宿主验证。使用独立测试目录，避免改动用户配置。桥接改动还要从前端实际调用。
