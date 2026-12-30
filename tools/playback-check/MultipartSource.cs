using System.Text.Json;
using MusicPlayer.Host;

/// <summary>模拟两个 B 站接口的响应，沿用正式的搜索、详情和选轨解析。选到 cid 后停住，不请求音频。</summary>
internal sealed class MultipartSource : IMediaSource
{
    public string Key => BilibiliSource.Id;
    private int _lookups;
    public int Lookups => Volatile.Read(ref _lookups);
    public long SelectedCid => Interlocked.Read(ref _cid);
    private long _cid;
    private readonly JsonElement _video = JsonSerializer.Deserialize<JsonElement>("""
        {"bvid":"BV1GJ411x7h7","title":"合集","cid":101,"duration":300,
         "pages":[{"page":1,"part":"第一段","cid":101,"duration":120},{"page":2,"part":"第二段","cid":202,"duration":180}]}
        """);

    public Task<IReadOnlyList<MediaSearchItem>> SearchAsync(string keyword, int limit, CancellationToken token)
    {
        using var json = JsonDocument.Parse("""
            {"data":{"result":[{"bvid":"BV1GJ411x7h7","title":"合集","duration":"5:00","videos":2}]}}
            """);
        return Task.FromResult(BilibiliSearch.Parse(json.RootElement, limit));
    }

    public Task<MediaSearchItem> GetVideoInfoAsync(string url, CancellationToken token)
    {
        Interlocked.Increment(ref _lookups);
        return Task.FromResult(BilibiliResolver.ParseVideoInfo(_video, url));
    }

    public async Task<RemoteAudioTrack> ResolveAsync(string url, AudioRequest request, CancellationToken token)
    {
        Interlocked.Exchange(ref _cid, BilibiliResolver.ParseVideo(_video, url).Cid);
        await Task.Delay(Timeout.Infinite, token);
        throw new InvalidOperationException();
    }
}
