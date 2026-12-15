namespace MusicPlayer.Host;

/// <summary>下载选择原始音轨。恢复沿用原音轨的网络出口，包括明确直连的情况。</summary>
internal sealed record AudioRequest(IReadOnlySet<string>? SupportedTypes, RemoteAudioTrack? Previous = null)
{
    public static AudioRequest Download { get; } = new(SupportedTypes: null);
    public bool IsDownload => SupportedTypes == null;
}

/// <summary>新站点只需实现搜索、视频信息和音轨解析。下载与恢复共用音轨解析。</summary>
internal interface IMediaSource
{
    string Key { get; }
    Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token = default);
    Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token = default);
    Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token);
}

internal sealed class MediaSourceRegistry
{
    private readonly Dictionary<string, IMediaSource> _sources = new(StringComparer.Ordinal);

    public static MediaSourceRegistry CreateDefault(string? explicitProxy = null) =>
        new(new BilibiliSource(), new YoutubeSource(new ProxyResolver(explicitProxy)));

    public MediaSourceRegistry(params IMediaSource[] sources)
    {
        foreach (var source in sources)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(source.Key);
            _sources.Add(source.Key, source);
        }
    }

    public IEnumerable<IMediaSource> All => _sources.Values;

    public IMediaSource Get(string? key) =>
        key != null && _sources.TryGetValue(key, out var source)
            ? source
            : throw new NotSupportedException($"暂不支持的站点：{key}");

    public async Task<RemoteAudioTrack> ResolveAsync(string key, string url, AudioRequest request,
        CancellationToken token = default)
    {
        var source = Get(key);
        if (request.IsDownload && string.IsNullOrWhiteSpace(url))
            throw new InvalidOperationException("这首歌没有可下载的来源地址。");

        var track = await source.ResolveAsync(url, request, token).ConfigureAwait(false);
        // 恢复靠原始视频地址重新取流，站点无需各自维护这两个字段。
        return track with { SourceKind = source.Key, OriginalUrl = url };
    }

    public Task<RemoteAudioTrack> RecoverAsync(RemoteAudioTrack previous, IReadOnlySet<string> supportedTypes,
        CancellationToken token = default) =>
        string.IsNullOrEmpty(previous.SourceKind)
            ? Task.FromResult(previous) // 未绑定站点的普通音轨直接重新注册
            : ResolveAsync(previous.SourceKind, previous.OriginalUrl, new AudioRequest(supportedTypes, previous), token);
}

internal sealed class BilibiliSource : IMediaSource
{
    internal const string Id = "bilibili";
    public string Key => Id;

    public Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token) =>
        BilibiliSearch.SearchAsync(keyword, limit, token);

    public Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token) =>
        BilibiliResolver.GetVideoInfoAsync(url, token);

    public Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token) =>
        BilibiliResolver.ResolveAsync(url, token);
}

internal sealed class YoutubeSource(ProxyResolver proxy) : IMediaSource
{
    internal const string Id = "youtube";
    public string Key => Id;

    public Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token) =>
        YoutubeSearch.SearchAsync(keyword, limit, proxy.Resolve(), token);

    public Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token) =>
        YoutubeResolver.GetVideoInfoAsync(url, proxy.Resolve(), token);

    internal (string? Proxy, bool PreferOpus) Options(AudioRequest request) =>
        (request.Previous is { } previous ? previous.Proxy : proxy.Resolve(),
            request.SupportedTypes?.Contains(YoutubeResolver.OpusMime) == true);

    public Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token)
    {
        var options = Options(request);
        return YoutubeResolver.ResolveAsync(url, options.Proxy, token, options.PreferOpus);
    }
}
