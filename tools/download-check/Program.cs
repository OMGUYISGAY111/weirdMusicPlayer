using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;

/// <summary>
/// 下载落盘的回归检查（不需要外网：宿主起一个本地 HTTP 服务当「音源」）。
///
///   dotnet run --project tools/download-check -c Release
///
/// 覆盖：扩展名按 MIME 决定、文件名去非法字符、重名加 (2)、内容字节一致、
/// 404 不留 .part 文件、扩展名映射表。
/// </summary>
internal static class DownloadCheck
{
    [STAThread]
    private static int Main()
    {
        var failures = 0;
        var assembly = Assembly.Load("MusicPlayer.Host");
        var downloader = assembly.GetType("MusicPlayer.Host.TrackDownloader", true)!;
        var trackType = assembly.GetType("MusicPlayer.Host.RemoteAudioTrack", true)!;
        var saveAsync = downloader.GetMethod("SaveAsync", BindingFlags.Public | BindingFlags.Static)!;
        var extensionFor = downloader.GetMethod("ExtensionFor", BindingFlags.NonPublic | BindingFlags.Static)!;

        var root = Path.Combine(Path.GetTempPath(), "MusicPlayerDownloadCheck", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        using var server = new AudioServer();

        void Check(string name, bool condition, string detail = "")
        {
            if (condition)
            {
                Console.WriteLine($"PASS: {name}");
                return;
            }

            failures += 1;
            Console.Error.WriteLine($"FAIL: {name}{(detail.Length > 0 ? $"（{detail}）" : string.Empty)}");
        }

        object Track(string id, string title, string artist, string url, string mime) =>
            Activator.CreateInstance(trackType,
                id, title, artist, 30d, url, mime, new Dictionary<string, string>(), null)!;

        object? Download(object track, string directory)
        {
            var task = (Task)saveAsync.Invoke(null, new[] { track, directory, CancellationToken.None })!;
            try
            {
                task.GetAwaiter().GetResult();
            }
            catch
            {
                return null;
            }

            return task.GetType().GetProperty("Result")!.GetValue(task);
        }

        string? Text(object? result, string property) =>
            result is null ? null : (string?)result.GetType().GetProperty(property)!.GetValue(result);

        long Bytes(object? result) =>
            result is null ? -1 : (long)result.GetType().GetProperty("Bytes")!.GetValue(result)!;

        try
        {
            // 0）设置的下载目录：保存 → 生效 → 清空回默认，并写下 settings.json
            var settingsType = assembly.GetType("MusicPlayer.Host.PlayerSettings", true)!;
            var dataDirectory = Path.Combine(root, "data");
            settingsType.GetMethod("Initialize", BindingFlags.NonPublic | BindingFlags.Static)!
                .Invoke(null, new object?[] { dataDirectory });
            var saveDirectory = settingsType.GetMethod("SaveDownloadDirectory", BindingFlags.NonPublic | BindingFlags.Static)!;
            var effectiveDirectory = settingsType.GetProperty("EffectiveDownloadDirectory", BindingFlags.NonPublic | BindingFlags.Static)!;
            var defaultDirectory = settingsType.GetProperty("DefaultDownloadDirectory", BindingFlags.NonPublic | BindingFlags.Static)!;

            var customDirectory = Path.Combine(root, "downloads-custom");
            saveDirectory.Invoke(null, new object?[] { customDirectory });
            Check("自定义下载目录生效", (string)effectiveDirectory.GetValue(null)! == customDirectory,
                (string)effectiveDirectory.GetValue(null)!);
            Check("settings.json 已写下", File.Exists(Path.Combine(dataDirectory, "settings.json")));
            Check("目录会按需创建", Directory.Exists(customDirectory));
            saveDirectory.Invoke(null, new object?[] { null });
            Check("清空后回到默认目录",
                (string)effectiveDirectory.GetValue(null)! == (string)defaultDirectory.GetValue(null)!,
                (string)effectiveDirectory.GetValue(null)!);

            // 1）扩展名按 MIME 决定
            Check("m4a ← audio/mp4", (string)extensionFor.Invoke(null, new object?[] { "audio/mp4; codecs=\"mp4a.40.2\"" })! == ".m4a");
            Check("webm ← audio/webm", (string)extensionFor.Invoke(null, new object?[] { "audio/webm; codecs=\"opus\"" })! == ".webm");
            Check("mp3 ← audio/mpeg", (string)extensionFor.Invoke(null, new object?[] { "audio/mpeg" })! == ".mp3");
            Check("未知 MIME 回退 m4a", (string)extensionFor.Invoke(null, new object?[] { "" })! == ".m4a");

            // 2）正常下载：文件名「歌手 - 标题」，非法字符换空格，内容一致
            var first = Download(Track("BVa", "A/B:C*? \"x\"", "歌手", server.Url("audio.m4a"), "audio/mp4"),
                Path.Combine(root, "one"));
            Check("下载成功", first is not null);
            Check("文件名去非法字符", Text(first, "FileName") == "歌手 - A B C x.m4a", Text(first, "FileName") ?? "null");
            Check("字节数正确", Bytes(first) == AudioServer.AudioBytes.Length);
            Check("落盘内容一致",
                File.ReadAllBytes(Text(first, "Path")!) .AsSpan().SequenceEqual(AudioServer.AudioBytes));
            Check("没有残留 .part", Directory.GetFiles(Path.Combine(root, "one"), "*.part").Length == 0);

            // 3）重名自动加 (2)
            var second = Download(Track("BVa", "A/B:C*? \"x\"", "歌手", server.Url("audio.m4a"), "audio/mp4"),
                Path.Combine(root, "one"));
            Check("重名加 (2)", Text(second, "FileName") == "歌手 - A B C x (2).m4a", Text(second, "FileName") ?? "null");

            // 4）webm 用响应头 / MIME 决定扩展名；标题为空时用 id
            var webm = Download(Track("BVwebm", "", "", server.Url("audio.webm"), "audio/webm; codecs=\"opus\""),
                Path.Combine(root, "two"));
            Check("webm 扩展名", Text(webm, "FileName") == "BVwebm.webm", Text(webm, "FileName") ?? "null");

            // 5）404：失败并且不留半个文件
            var missing = Download(Track("BV404", "bad", "x", server.Url("missing"), "audio/mp4"),
                Path.Combine(root, "three"));
            Check("404 下载失败", missing is null);
            Check("404 不留文件",
                !Directory.Exists(Path.Combine(root, "three")) || Directory.GetFiles(Path.Combine(root, "three")).Length == 0);
        }
        finally
        {
            try
            {
                Directory.Delete(root, recursive: true);
            }
            catch
            {
                // 临时目录删不掉无所谓
            }
        }

        Console.WriteLine(failures == 0 ? "PASS: 下载回归全部通过" : $"FAIL: {failures} 项未通过");
        return failures == 0 ? 0 : 1;
    }

    /// <summary>本地音频站：/audio.m4a、/audio.webm 返回固定字节，其余 404</summary>
    private sealed class AudioServer : IDisposable
    {
        public static readonly byte[] AudioBytes = CreateBytes();

        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly CancellationTokenSource _cancel = new();

        public AudioServer()
        {
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _ = Task.Run(AcceptAsync);
        }

        public int Port { get; }

        public string Url(string path) => $"http://127.0.0.1:{Port}/{path}";

        public void Dispose()
        {
            _cancel.Cancel();
            try { _listener.Stop(); } catch { /* 已经停了 */ }
        }

        private static byte[] CreateBytes()
        {
            // 100KB 的假数据，够验证分块拷贝
            var bytes = new byte[100 * 1024];
            for (var index = 0; index < bytes.Length; index += 1) bytes[index] = (byte)(index % 251);
            return bytes;
        }

        private async Task AcceptAsync()
        {
            while (!_cancel.IsCancellationRequested)
            {
                TcpClient client;
                try { client = await _listener.AcceptTcpClientAsync(_cancel.Token); }
                catch { return; }
                _ = Task.Run(() => ServeAsync(client));
            }
        }

        private async Task ServeAsync(TcpClient client)
        {
            try
            {
                using (client)
                using (var stream = client.GetStream())
                {
                    var buffer = new byte[4096];
                    var read = await stream.ReadAsync(buffer, _cancel.Token);
                    var request = Encoding.ASCII.GetString(buffer, 0, read);
                    var path = request.Split("\r\n")[0].Split(' ').ElementAtOrDefault(1) ?? "/";
                    var (status, type, body) = path switch
                    {
                        "/audio.m4a" => ("200 OK", "audio/mp4", AudioBytes),
                        "/audio.webm" => ("200 OK", "audio/webm; codecs=opus", AudioBytes),
                        _ => ("404 Not Found", "text/plain", Array.Empty<byte>()),
                    };
                    var header = $"HTTP/1.1 {status}\r\nContent-Type: {type}\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n";
                    await stream.WriteAsync(Encoding.ASCII.GetBytes(header), _cancel.Token);
                    await stream.WriteAsync(body, _cancel.Token);
                    await stream.FlushAsync(_cancel.Token);
                }
            }
            catch
            {
                // 客户端提前断开 / 服务已停：忽略
            }
        }
    }
}
