using System.Collections.Concurrent;
using MusicPlayer.Host;

/// <summary>只替换站点网络，保留真实页面、CefSharp 绑定、宿主和站点分发。</summary>
internal sealed class SlowMediaSource : IMediaSource
{
    public string Key => BilibiliSource.Id;
    public readonly ConcurrentDictionary<string, CancellationToken> Pending = new();
    public readonly TaskCompletionSource Release = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public async Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token)
    {
        if (keyword == "slow") await Hold("search", token);
        return [];
    }

    public async Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token)
    {
        await Hold("info", token);
        return new(Key, "test", "test", "", url, "", 1, 0);
    }

    public async Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token)
    {
        if (url == "quick" && request.Previous == null)
        {
            await Task.Yield();
            return new("quick", "test", "", 1, "https://example.invalid/", "audio/mpeg", new(), null);
        }
        var key = request.IsDownload ? "download" : request.Previous != null ? "recovery"
            : url.EndsWith("/second") ? "second" : "first";
        await Hold(key, token);
        // 下载只测解析阶段，绝不向站外发请求。
        throw new TimeoutException("模拟站点超时");
    }

    private Task Hold(string key, CancellationToken token)
    {
        Pending[key] = token;
        return Release.Task.WaitAsync(token);
    }
}
