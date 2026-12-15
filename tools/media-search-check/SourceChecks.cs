using MusicPlayer.Host;

internal static class SourceChecks
{
    private static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
    }

    public static async Task Run(MediaSourceRegistry defaults)
    {
        Check(defaults.Get("bilibili") is BilibiliSource && defaults.Get("youtube") is YoutubeSource,
            "内置来源键必须与前端一致");
        var fixture = new FixtureSource();
        var registry = new MediaSourceRegistry([.. defaults.All, fixture]);
        try
        {
            _ = new MediaSourceRegistry(fixture, fixture);
            throw new Exception("重复注册来源必须失败");
        }
        catch (ArgumentException) { }
        foreach (var bad in new string?[] { null, "", "unknown", "YouTube" })
        {
            try
            {
                registry.Get(bad);
                throw new Exception("未知来源不应回退到默认站点");
            }
            catch (NotSupportedException ex) { Check(ex.Message.Contains("暂不支持的站点"), "未知来源错误丢失"); }
        }

        using var cancellation = new CancellationTokenSource();
        var token = cancellation.Token;
        var source = registry.Get(fixture.Key);
        var items = await source.SearchAsync("测试", 2, token);
        var info = await source.GetVideoInfoAsync(items.Single().Url, token);
        var supported = AudioStreamRegistration.SupportedTypes("""["audio/mpeg","audio/webm; codecs=\"opus\""]""");
        var track = await registry.ResolveAsync(info.Source, info.Url, new AudioRequest(supported), token);
        Check(track.SourceKind == fixture.Key && track.OriginalUrl == info.Url, "未保存来源与原始链接");
        var stream = AudioStreamRegistration.Register(track, supported);
        Check(stream.Mode == "direct", "支持的音轨应直接注册");
        Check(StreamRegistry.TryGet(new Uri(stream.Url).AbsolutePath.Trim('/'), out var descriptor)
            && descriptor.Track != null, "注册后丢失恢复信息");
        var download = await registry.ResolveAsync(info.Source, info.Url, AudioRequest.Download, token);
        Check(download.Url == "raw", "下载应请求原始音轨");
        var recovered = await registry.RecoverAsync(descriptor.Track!, supported, token);
        Check(recovered.Url == "refreshed" && recovered.OriginalUrl == info.Url && recovered.SourceKind == info.Source,
            "恢复必须通过原始地址重新解析");
        Check(AudioStreamRegistration.Register(recovered, supported).Url != stream.Url, "恢复应注册新流");
        Check(fixture.Calls.SequenceEqual(["search", "info", "play", "download", "recover"]),
            "五个入口必须路由到同一个第三方来源");
        var unbound = track with { SourceKind = "" };
        Check(ReferenceEquals(unbound, await registry.RecoverAsync(unbound, supported)), "普通音轨应原样注册");
        try
        {
            await registry.RecoverAsync(track with { SourceKind = "removed" }, supported);
            throw new Exception("已删除来源不能静默复用过期音轨");
        }
        catch (NotSupportedException) { }
        try
        {
            await registry.ResolveAsync(fixture.Key, " ", AudioRequest.Download);
            throw new Exception("空下载地址不应传到站点");
        }
        catch (InvalidOperationException ex) { Check(ex.Message.Contains("来源地址"), "空地址提示错误"); }
        Console.WriteLine("PASS: 临时第三站点搜索、信息、播放、下载、恢复，重复键、未知来源和普通音轨");

        static string? Unused() => throw new Exception("不应读取更低优先级的代理");
        Check(new ProxyResolver(" http://explicit ", Unused, Unused).Resolve() == "http://explicit", "显式代理优先");
        Check(new ProxyResolver(" ", () => " http://env ", Unused).Resolve() == "http://env", "环境变量优先于系统代理");
        Check(new ProxyResolver(null, () => " ", () => "http://system").Resolve() == "http://system", "空白配置应回退");
        Check(new ProxyResolver(null, () => null, () => null).Resolve() == null, "未配置代理时直连");
        Check(ProxyResolver.ParseServer("localhost:80") == "http://localhost:80"
            && ProxyResolver.ParseServer("https=host:443; HTTP=host:80") == "http://host:80"
            && ProxyResolver.ParseServer("https=host:443") == "http://host:443"
            && ProxyResolver.ParseServer("http://host:80") == "http://host:80"
            && ProxyResolver.ParseServer("socks=localhost:1080") == null, "WinINET 代理列表解析失败");

        var yt = new YoutubeSource(new ProxyResolver("http://new", Unused, Unused));
        Check(yt.Options(new AudioRequest(supported)) == ("http://new", true), "播放应按解码能力优先 Opus");
        Check(yt.Options(AudioRequest.Download) == ("http://new", false), "下载不能强制选择 Opus");
        Check(yt.Options(new AudioRequest(supported, track)) == ("http://old", true), "恢复应保留原代理");
        Check(yt.Options(new AudioRequest(new HashSet<string>(), track with { Proxy = null })) == (null, false),
            "直连恢复不能继承新代理或强制 Opus");
        Console.WriteLine("PASS: 代理优先级、WinINET、恢复沿用出口、下载及播放格式偏好");

        Check(StreamRegistry.CanRecover(BilibiliHttp.ApiError("测试", -412, ""))
            && StreamRegistry.CanRecover(BilibiliHttp.ApiError("测试", -500, ""))
            && !StreamRegistry.CanRecover(BilibiliHttp.ApiError("测试", -404, "视频 412 不存在")), "B站恢复错误分类");
        Check(StreamRegistry.CanRecover(YoutubeResolver.ResolutionFailure("Connection timed out", 1))
            && !StreamRegistry.CanRecover(YoutubeResolver.ResolutionFailure("Sign in to confirm", 1)), "YouTube 恢复错误分类");
        Console.WriteLine("PASS: 站点区分临时故障与永久错误");
    }

    private sealed class FixtureSource : IMediaSource
    {
        private const string Page = "https://fixture.invalid/song?id=1";
        public string Key => "fixture";
        public List<string> Calls { get; } = [];
        private MediaSearchItem Item => new(Key, "id", "title", "author", Page, "", 123, 0);

        public Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token)
        {
            Check(keyword == "测试" && limit == 2 && token.CanBeCanceled, "搜索入参丢失");
            Calls.Add("search");
            return Task.FromResult<IReadOnlyList<MediaSearchItem>>([Item]);
        }

        public Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token)
        {
            Check(url == Page && token.CanBeCanceled, "信息入参丢失");
            Calls.Add("info");
            return Task.FromResult(Item);
        }

        public Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token)
        {
            Check(url == Page && token.CanBeCanceled, "解析必须保留原址与取消令牌");
            Calls.Add(request.IsDownload ? "download" : request.Previous == null ? "play" : "recover");
            var stream = request.IsDownload ? "raw" : request.Previous == null ? "initial" : "refreshed";
            return Task.FromResult(new RemoteAudioTrack(Item.Id, Item.Title, Item.Author, Item.Duration,
                stream, "audio/mpeg", new(), "http://old"));
        }
    }
}
