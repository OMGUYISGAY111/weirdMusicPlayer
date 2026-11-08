using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace MusicPlayer.Host;

/// <summary>一次下载的结果：文件落盘后的完整路径、文件名和字节数。</summary>
internal sealed record TrackDownload(string Path, string FileName, long Bytes);

/// <summary>
/// 把解析出来的音频另存成本地文件（播放条「更多 → 下载这首曲子」）。
///
/// 只做「原始音频流 → 文件」：不转码，扩展名按 MIME 决定（m4a / webm / mp3 …），
/// 所以下载下来的是站点给的原始音轨（B站 AAC、YouTube Opus 之类），本地播放器都能放。
/// 文件名用「歌手 - 标题」，去掉 Windows 不允许的字符，重名自动加 (2)、(3)。
/// </summary>
internal static class TrackDownloader
{
    /// <summary>下载超时：整首歌几 MB，给足时间，但别无限挂住</summary>
    private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(10);

    /// <summary>文件名主体最长多少字符（不含扩展名和重名后缀）</summary>
    private const int MaxBaseName = 120;

    /// <summary>文件名里不能出现的字符：Windows 的非法字符 + 控制字符（Path.GetInvalidFileNameChars 已含大部分）</summary>
    private static readonly char[] InvalidNameChars =
        Path.GetInvalidFileNameChars().Concat(new[] { '<', '>', ':', '"', '/', '\\', '|', '?', '*' }).Distinct().ToArray();

    public static async Task<TrackDownload> SaveAsync(RemoteAudioTrack track, string directory, CancellationToken cancellation = default)
    {
        if (string.IsNullOrWhiteSpace(track.Url))
        {
            throw new InvalidOperationException("这首歌没有可下载的音频地址。");
        }

        Directory.CreateDirectory(directory);

        using var handler = new HttpClientHandler
        {
            UseProxy = !string.IsNullOrWhiteSpace(track.Proxy),
            Proxy = string.IsNullOrWhiteSpace(track.Proxy) ? null : new System.Net.WebProxy(track.Proxy),
            UseCookies = true,
            CookieContainer = track.Cookies,
            AutomaticDecompression = System.Net.DecompressionMethods.None,
        };
        using var client = new HttpClient(handler) { Timeout = Timeout };
        using var request = new HttpRequestMessage(HttpMethod.Get, track.Url);
        foreach (var header in track.Headers)
        {
            request.Headers.TryAddWithoutValidation(header.Key, header.Value);
        }

        using var response = await client
            .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellation)
            .ConfigureAwait(false);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"下载失败：服务器返回 {(int)response.StatusCode}。");
        }

        // 扩展名优先用响应头（解析器给的 MIME 有时是空的），再回退到解析结果
        var mimeType = response.Content.Headers.ContentType?.MediaType ?? track.MimeType;
        var fileName = FileNameFor(track.Artist, track.Title, track.Id, ExtensionFor(mimeType), directory);
        var path = Path.Combine(directory, fileName);
        var temp = path + ".part";

        long bytes;
        try
        {
            await using var source = await response.Content.ReadAsStreamAsync(cancellation).ConfigureAwait(false);
            await using (var file = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None, 81920, useAsync: true))
            {
                bytes = await CopyAsync(source, file, cancellation).ConfigureAwait(false);
            }

            if (bytes <= 0) throw new InvalidOperationException("下载失败：音频流是空的。");
            File.Move(temp, path, overwrite: false);
        }
        catch
        {
            // 失败不留半个文件
            try
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
            catch
            {
                // 删不掉就算了，下次同名会被重名逻辑避开
            }

            throw;
        }

        return new TrackDownload(path, fileName, bytes);
    }

    /// <summary>按 MIME 决定扩展名；不认识的一律当 m4a（B站/YouTube 绝大多数是它或 webm）</summary>
    internal static string ExtensionFor(string? mimeType) =>
        (mimeType ?? string.Empty).Split(';')[0].Trim().ToLowerInvariant() switch
        {
            "audio/mp4" or "audio/m4a" or "audio/x-m4a" or "audio/aac" or "audio/aacp" => ".m4a",
            "audio/webm" or "video/webm" => ".webm",
            "audio/mpeg" or "audio/mp3" => ".mp3",
            "audio/ogg" or "audio/opus" => ".ogg",
            "audio/wav" or "audio/x-wav" or "audio/wave" => ".wav",
            "audio/flac" or "audio/x-flac" => ".flac",
            _ => ".m4a",
        };

    /// <summary>
    /// 生成不重名的文件名：「歌手 - 标题.ext」；标题/歌手里 Windows 不认的字符换成空格；
    /// 目录里已经有同名文件时依次加 (2)、(3)。
    /// </summary>
    internal static string FileNameFor(string? artist, string? title, string? fallbackId, string extension, string directory)
    {
        var parts = new[] { CleanName(artist), CleanName(title) }.Where(part => part.Length > 0).ToArray();
        var baseName = parts.Length > 0 ? string.Join(" - ", parts) : CleanName(fallbackId);
        if (baseName.Length == 0) baseName = "audio";
        if (baseName.Length > MaxBaseName) baseName = baseName[..MaxBaseName].Trim();

        var name = baseName + extension;
        for (var index = 2; File.Exists(Path.Combine(directory, name)); index += 1)
        {
            if (index > 999)
            {
                return $"{baseName} ({Guid.NewGuid():N}){extension}";
            }

            name = $"{baseName} ({index}){extension}";
        }

        return name;
    }

    /// <summary>把非法字符换成空格，合并连续空白，去掉结尾的点和空格（Windows 也不允许结尾是这些）</summary>
    private static string CleanName(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return string.Empty;

        var builder = new StringBuilder(value.Length);
        foreach (var ch in value)
        {
            builder.Append(Array.IndexOf(InvalidNameChars, ch) >= 0 || char.IsControl(ch) ? ' ' : ch);
        }

        var cleaned = string.Join(' ', builder.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
        return cleaned.Trim().TrimEnd('.').Trim();
    }

    private static async Task<long> CopyAsync(Stream source, Stream destination, CancellationToken cancellation)
    {
        var buffer = new byte[81920];
        long total = 0;
        while (true)
        {
            var read = await source.ReadAsync(buffer, cancellation).ConfigureAwait(false);
            if (read <= 0) break;
            await destination.WriteAsync(buffer.AsMemory(0, read), cancellation).ConfigureAwait(false);
            total += read;
        }

        return total;
    }
}
