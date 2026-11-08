using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using CefSharp;
using CefSharp.Callback;

namespace MusicPlayer.Host;

/// <summary>
/// 封面本地缓存（`cover://` 自定义协议）。
///
/// 为什么需要它：页面里的封面来自站点 CDN，**地址是会失效的**。
///   - YouTube 缩略图带 `sqp` / `rs` / `usqp` 签名参数，过期后直接 403；
///   - 换一次签名就是一条新 URL，浏览器的 HTTP 缓存按 URL 命中，旧缓存用不上；
///   - 所以「上次打开那首歌」在重启后恢复出来的封面地址多半已经过期，界面只剩破图。
///
/// 做法：
///   1. 前端把封面地址改写成 `cover://media/?u=&lt;urlencode(原始地址)&gt;`（见 renderer/src/covers/coverUrl.ts）；
///   2. 宿主把原始地址规范化（去掉 YouTube 的签名参数）后按 SHA-256 存成
///      `&lt;数据目录&gt;\covers\&lt;hash&gt;.&lt;ext&gt;`，以后同一个地址一律读本地文件，不再走网络；
///   3. 本地没有就先下载；下载失败返回 404，前端退回原始地址（和没有缓存时的表现一样）。
///
/// 缓存文件按内容寻址，带着长期 Cache-Control；重启、离线都能显示。文件数超过
/// <see cref="MaxFiles"/> 时按最后使用时间淘汰最旧的一批。
/// </summary>
internal static class CoverCache
{
    public const string SchemeName = "cover";
    public const string DomainName = "media";

    /// <summary>缓存文件放在数据目录的哪个子目录</summary>
    public const string DirectoryName = "covers";

    /// <summary>最多留多少张封面；超出时按最后使用时间删掉最旧的一批</summary>
    private const int MaxFiles = 600;

    /// <summary>触发淘汰后保留的余量：一次删掉小两百张，避免每次下载都扫目录</summary>
    private const int PruneBatch = 100;

    /// <summary>单张封面上限，挡住被换成大文件 / HTML 的响应</summary>
    private const long MaxBytes = 8L * 1024 * 1024;

    /// <summary>下载超时。封面很小，超过这个时间基本就是网络有问题，别把 CEF 的资源线程占太久</summary>
    private static readonly TimeSpan DownloadTimeout = TimeSpan.FromSeconds(8);

    /// <summary>失败负缓存：同一个地址在这段时间内不再重试，避免列表滚动时反复卡网络</summary>
    private static readonly TimeSpan FailureTtl = TimeSpan.FromMinutes(2);

    /// <summary>可能出现的封面后缀（查找缓存时按顺序试）</summary>
    private static readonly string[] Extensions = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"];

    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".png"] = "image/png",
        [".webp"] = "image/webp",
        [".gif"] = "image/gif",
        [".avif"] = "image/avif",
        [".bmp"] = "image/bmp",
    };

    private static readonly HttpClient Client = new(new HttpClientHandler
    {
        AllowAutoRedirect = true,
        AutomaticDecompression = System.Net.DecompressionMethods.None,
    })
    {
        Timeout = DownloadTimeout,
    };

    private static readonly ConcurrentDictionary<string, Lazy<Task<string?>>> Pending = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, DateTime> Failed = new(StringComparer.Ordinal);

    private static string _directory = string.Empty;
    private static int _writes;

    /// <summary>建目录；失败就整体降级为「不缓存」，不能因为封面影响启动。</summary>
    public static void Initialize(string userDataDir)
    {
        try
        {
            _directory = Path.Combine(userDataDir, DirectoryName);
            Directory.CreateDirectory(_directory);
            PlaybackLog.Write("cover", "cache_ready", new { directory = _directory });
            // 启动时顺手清一次旧文件，别等目录长到几千张
            _ = Task.Run(Prune);
        }
        catch (Exception ex)
        {
            _directory = string.Empty;
            PlaybackLog.Exception("cover", "cache_unavailable", ex);
        }
    }

    /// <summary>
    /// 缓存里的地址（命中或刚下载成功）的直接路径；失败返回 null。
    /// 只在 CEF 的资源线程里调用（会阻塞等下载）。
    /// </summary>
    public static string? Ensure(string? raw)
    {
        if (_directory.Length == 0) return null;

        var original = TryGetHttpUrl(raw);
        if (original.Length == 0) return null;

        // 缓存键用「去掉签名」的稳定地址：同一张封面换一次签名也命中同一份缓存
        var source = NormalizeSource(original);
        var hash = Hash(source);
        var cached = FindCachedFile(hash);
        if (cached != null)
        {
            Touch(cached);
            return cached;
        }

        if (Failed.TryGetValue(source, out var failedAt) && DateTime.UtcNow - failedAt < FailureTtl) return null;

        var pending = Pending.GetOrAdd(
            source,
            _ => new Lazy<Task<string?>>(
                () => DownloadAsync(source, original, hash),
                LazyThreadSafetyMode.ExecutionAndPublication));
        var task = pending.Value;
        try
        {
            return task.GetAwaiter().GetResult();
        }
        finally
        {
            if (task.IsCompleted) Pending.TryRemove(source, out _);
        }
    }

    /// <summary>
    /// 把请求里的原始封面地址规范化：
    ///   - 只认 http / https；
    ///   - YouTube 缩略图去掉 `sqp` / `rs` / `usqp` 等会过期的签名参数，留下稳定地址。
    /// 非 http(s)（file: / app: / data:）返回空字符串，由前端原样交给浏览器。
    /// </summary>
    public static string NormalizeSource(string? raw)
    {
        var text = TryGetHttpUrl(raw);
        if (text.Length == 0) return string.Empty;

        var uri = new Uri(text);
        if (IsYouTubeThumbnailHost(uri.Host))
        {
            // 签名只用于防盗链，去掉后 i.ytimg.com/vi/<id>/<file> 依然是公开可取的固定地址，
            // 而且同一个视频每次解析出来的缓存键都一样，重启后直接命中。
            return new UriBuilder(uri) { Query = string.Empty }.Uri.AbsoluteUri;
        }

        return uri.AbsoluteUri;
    }

    /// <summary>只接受 http(s) 绝对地址；其余（file: / app: / data: / 空值）返回空字符串</summary>
    public static string TryGetHttpUrl(string? raw)
    {
        var text = raw?.Trim() ?? string.Empty;
        if (text.Length is 0 or > 4096) return string.Empty;
        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)) return string.Empty;
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return string.Empty;
        return uri.AbsoluteUri;
    }

    /// <summary>从 `cover://media/?u=...` 里取出原始地址；不是这个格式就返回空字符串</summary>
    public static string SourceFromRequest(string? requestUrl)
    {
        if (string.IsNullOrWhiteSpace(requestUrl)) return string.Empty;
        if (!Uri.TryCreate(requestUrl, UriKind.Absolute, out var uri)
            || !string.Equals(uri.Scheme, SchemeName, StringComparison.OrdinalIgnoreCase)
            || !string.Equals(uri.Host, DomainName, StringComparison.OrdinalIgnoreCase))
        {
            return string.Empty;
        }

        var query = uri.Query.TrimStart('?');
        foreach (var pair in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var index = pair.IndexOf('=');
            if (index <= 0 || pair[..index] != "u") continue;
            try
            {
                return TryGetHttpUrl(Uri.UnescapeDataString(pair[(index + 1)..]));
            }
            catch
            {
                return string.Empty;
            }
        }

        return string.Empty;
    }

    /// <summary>缓存文件对应的 MIME 类型；未知后缀按 jpg 处理</summary>
    public static string MimeFor(string path) =>
        MimeTypes.TryGetValue(Path.GetExtension(path), out var mime) ? mime : "image/jpeg";

    private static bool IsYouTubeThumbnailHost(string host) =>
        host.EndsWith(".ytimg.com", StringComparison.OrdinalIgnoreCase)
        || host.Equals("img.youtube.com", StringComparison.OrdinalIgnoreCase);

    private static string Hash(string source) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(source))).ToLowerInvariant();

    private static string? FindCachedFile(string hash)
    {
        foreach (var extension in Extensions)
        {
            var path = Path.Combine(_directory, hash + extension);
            if (File.Exists(path)) return path;
        }

        return null;
    }

    /// <summary>
    /// 先按规范化地址下载；它失败（有些缩略图确实只认带签名的地址）再退回原始地址试一次。
    /// 两者都失败才记入负缓存，返回 null。
    /// </summary>
    private static async Task<string?> DownloadAsync(string source, string original, string hash)
    {
        var fetched = await FetchAsync(source).ConfigureAwait(false);
        if (fetched == null && original != source) fetched = await FetchAsync(original).ConfigureAwait(false);
        if (fetched is not { } image)
        {
            Fail(source, "unavailable");
            return null;
        }

        try
        {
            var path = Path.Combine(_directory, hash + image.Extension);
            var temp = path + ".tmp";
            await File.WriteAllBytesAsync(temp, image.Bytes).ConfigureAwait(false);
            File.Move(temp, path, overwrite: true);

            Failed.TryRemove(source, out _);
            PlaybackLog.Write("cover", "downloaded", new
            {
                host = new Uri(source).Host,
                bytes = image.Bytes.Length,
                extension = image.Extension,
            });

            // 每 25 次写盘顺手看一下目录大小，别让缓存无限长
            if (Interlocked.Increment(ref _writes) % 25 == 0) _ = Task.Run(Prune);
            return path;
        }
        catch (Exception ex)
        {
            Fail(source, ex.GetType().Name);
            return null;
        }
    }

    /// <summary>下载一张图并校验（只收 image/*、限制大小）；失败返回 null 并写一条警告日志</summary>
    private static async Task<(byte[] Bytes, string Extension)?> FetchAsync(string url)
    {
        try
        {
            using var response = await Client
                .GetAsync(url, HttpCompletionOption.ResponseHeadersRead)
                .ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                Warn(url, "status", (int)response.StatusCode);
                return null;
            }

            var mediaType = response.Content.Headers.ContentType?.MediaType ?? string.Empty;
            if (!mediaType.StartsWith("image/", StringComparison.OrdinalIgnoreCase))
            {
                // 防盗链 / 风控常把图片换成 HTML 或空响应
                Warn(url, "not_image", 0);
                return null;
            }

            if (response.Content.Headers.ContentLength is > MaxBytes)
            {
                Warn(url, "too_large", 0);
                return null;
            }

            var bytes = await response.Content.ReadAsByteArrayAsync().ConfigureAwait(false);
            if (bytes.Length == 0 || bytes.Length > MaxBytes)
            {
                Warn(url, "bad_size", bytes.Length);
                return null;
            }

            return (bytes, ExtensionFor(mediaType));
        }
        catch (Exception ex)
        {
            Warn(url, ex.GetType().Name, 0);
            return null;
        }
    }

    private static void Warn(string url, string reason, int detail) =>
        PlaybackLog.Write("cover", "fetch_failed", new
        {
            host = Uri.TryCreate(url, UriKind.Absolute, out var uri) ? uri.Host : "unknown",
            reason,
            detail,
        }, "warn");

    private static string ExtensionFor(string mediaType) => mediaType.ToLowerInvariant() switch
    {
        "image/jpeg" or "image/jpg" => ".jpg",
        "image/png" => ".png",
        "image/webp" => ".webp",
        "image/gif" => ".gif",
        "image/avif" => ".avif",
        "image/bmp" => ".bmp",
        _ => ".jpg",
    };

    private static void Fail(string source, string reason)
    {
        if (Failed.Count > 200)
        {
            foreach (var pair in Failed)
            {
                if (DateTime.UtcNow - pair.Value > FailureTtl) Failed.TryRemove(pair.Key, out _);
            }
        }

        Failed[source] = DateTime.UtcNow;
        PlaybackLog.Write("cover", "download_failed", new
        {
            host = Uri.TryCreate(source, UriKind.Absolute, out var uri) ? uri.Host : "unknown",
            reason,
        }, "warn");
    }

    /// <summary>命中缓存时更新最后使用时间（每小时最多写一次，减少磁盘写入）</summary>
    private static void Touch(string path)
    {
        try
        {
            if (DateTime.UtcNow - File.GetLastWriteTimeUtc(path) > TimeSpan.FromHours(1))
                File.SetLastWriteTimeUtc(path, DateTime.UtcNow);
        }
        catch
        {
            // 时间戳写不进去不影响读取
        }
    }

    private static void Prune()
    {
        if (_directory.Length == 0) return;
        try
        {
            var files = new DirectoryInfo(_directory)
                .GetFiles()
                .Where(file => file.Extension != ".tmp")
                .OrderByDescending(file => file.LastWriteTimeUtc)
                .ToArray();
            if (files.Length <= MaxFiles) return;

            var keep = MaxFiles - PruneBatch;
            var removed = 0;
            foreach (var file in files.Skip(keep))
            {
                try
                {
                    file.Delete();
                    removed += 1;
                }
                catch
                {
                    // 正被读的文件删不掉，下次再说
                }
            }

            PlaybackLog.Write("cover", "pruned", new { removed, kept = files.Length - removed });
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"封面缓存清理失败：{ex.Message}");
        }
    }
}

/// <summary>`cover://` 的 scheme 工厂：只接受带 `?u=` 的请求，其余直接给 404。</summary>
internal sealed class CoverSchemeHandlerFactory : ISchemeHandlerFactory
{
    public IResourceHandler Create(IBrowser browser, IFrame frame, string schemeName, IRequest request) =>
        new CoverResourceHandler(CoverCache.SourceFromRequest(request.Url));
}

/// <summary>
/// 把缓存文件（或刚下载的字节）喂给 CEF。
/// 网络等待发生在同步的 <see cref="Open"/> 里：和 `stream://` 一样，CEF 在资源线程调用它，
/// 不会卡住页面脚本；缓存命中时只是一次本地读文件。
/// </summary>
internal sealed class CoverResourceHandler : IResourceHandler
{
    private readonly string _source;

    private byte[]? _bytes;
    private string _mimeType = "image/jpeg";
    private int _offset;
    private int _status = 200;

    public CoverResourceHandler(string source)
    {
        _source = source;
    }

    public bool Open(IRequest request, out bool handleRequest, ICallback callback)
    {
        callback.Dispose();
        handleRequest = true;

        if (_source.Length == 0)
        {
            _status = 404;
            return true;
        }

        var path = CoverCache.Ensure(_source);
        if (path == null)
        {
            _status = 404;
            return true;
        }

        try
        {
            _bytes = File.ReadAllBytes(path);
            _mimeType = CoverCache.MimeFor(path);
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"读取封面缓存失败：{ex.Message}");
            _status = 404;
        }

        return true;
    }

    public bool ProcessRequest(IRequest request, ICallback callback)
    {
        callback.Dispose();
        return false;
    }

    public void GetResponseHeaders(IResponse response, out long contentLength, out string redirectUrl)
    {
        response.StatusCode = _status;
        response.StatusText = _status == 200 ? "OK" : "Not Found";
        response.MimeType = _status == 200 ? _mimeType : "text/plain";

        if (_status == 200)
        {
            // 文件名就是内容哈希，可以直接长期缓存；页面重渲染不会再打扰宿主
            response.SetHeaderByName("Cache-Control", "public, max-age=31536000, immutable", true);
        }

        contentLength = _status == 200 && _bytes != null ? _bytes.Length : 0;
        redirectUrl = string.Empty;
    }

    public bool ReadResponse(Stream dataOut, out int bytesRead, ICallback callback)
    {
        callback.Dispose();
        return Copy(dataOut, out bytesRead);
    }

    public bool Read(Stream dataOut, out int bytesRead, IResourceReadCallback callback)
    {
        callback.Dispose();
        return Copy(dataOut, out bytesRead);
    }

    public bool Skip(long bytesToSkip, out long bytesSkipped, IResourceSkipCallback callback)
    {
        callback.Dispose();
        bytesSkipped = -2;
        if (_bytes == null || bytesToSkip < 0 || _offset + bytesToSkip > _bytes.Length) return false;

        _offset += (int)bytesToSkip;
        bytesSkipped = bytesToSkip;
        return true;
    }

    public void Cancel()
    {
    }

    public void Dispose()
    {
        _bytes = null;
    }

    private bool Copy(Stream dataOut, out int bytesRead)
    {
        if (_bytes == null || _offset >= _bytes.Length)
        {
            bytesRead = 0;
            return false;
        }

        var want = (int)Math.Min(dataOut.Length, _bytes.Length - _offset);
        dataOut.Write(_bytes, _offset, want);
        _offset += want;
        bytesRead = want;
        return true;
    }
}
