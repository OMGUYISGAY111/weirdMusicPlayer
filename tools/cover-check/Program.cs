using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.Json;
using CefSharp;
using CefSharp.WinForms;

/// <summary>
/// 真实 CEF 里的封面缓存回归：宿主起一个本地图片服务，页面用 `cover://` 加载它，
/// 检查「首次走网络并落盘 → 源站停掉后仍能命中本地缓存 → 下载失败不写缓存」。
///
///   dotnet run --project tools/cover-check -c Release
///
/// 需要先 `pnpm build:web`（页面用 renderer/dist 的正式产物，顺带验证 index.html 的 CSP 放行了 cover:）。
/// </summary>
internal static class CoverCheck
{
    private const int ImageWidth = 7;
    private const int ImageHeight = 5;

    [STAThread]
    private static int Main()
    {
        Velopack.VelopackApp.Build().Run();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Trace.Listeners.Add(new TextWriterTraceListener(Console.Out));
        Trace.AutoFlush = true;

        var assembly = Assembly.Load("MusicPlayer.Host");
        Type Host(string name) => assembly.GetType("MusicPlayer.Host." + name, true)!;

        var profile = Path.Combine(Path.GetTempPath(), "MusicPlayerCoverCheck", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(profile);
        Host("PlaybackLog").GetMethod("Initialize")!.Invoke(null, new object[] { profile, 2L * 1024 * 1024, 4 });
        Host("CoverCache").GetMethod("Initialize")!.Invoke(null, new object[] { profile });

        var exitCode = 1;
        try
        {
            var image = CreatePng();
            using var server = new ImageServer(image);
            var remote = $"http://127.0.0.1:{server.Port}/cover.png";
            var missing = $"http://127.0.0.1:{server.Port}/missing.png";
            var coversDirectory = Path.Combine(profile, "covers");

            CheckNormalize(Host("CoverCache"));

            var options = Host("StartupOptions").GetMethod("Parse")!
                .Invoke(null, new object?[] { new[] { "--user-data", profile, "--debug-port", "0" }, null })!;
            var target = Host("WebTarget").GetMethod("Resolve")!.Invoke(null, new[] { options })!;
            var page = (string)Host("WebTarget").GetProperty("Url")!.GetValue(target)!;
            var settings = (CefSettings)Host("Program")
                .GetMethod("BuildSettings", BindingFlags.Static | BindingFlags.NonPublic)!
                .Invoke(null, new[] { options, target })!;
            if (Cef.Initialize(settings) != true) throw new Exception("CEF 初始化失败");

            using var form = new Form { Opacity = 0, ShowInTaskbar = false };
            using var browser = new ChromiumWebBrowser(page);
            form.Controls.Add(browser);

            var loaded = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            browser.LoadingStateChanged += (_, e) => { if (!e.IsLoading) loaded.TrySetResult(); };
            form.Shown += async (_, _) =>
            {
                try
                {
                    await loaded.Task.WaitAsync(TimeSpan.FromSeconds(30));

                    // 1）首次加载：页面里的 <img src="cover://..."> 应该真的从宿主拿到图片
                    var first = await Probe(browser, CoverUrl(remote));
                    if (!first.Loaded) throw new Exception($"cover:// 首次加载失败（{first.Reason}），检查 CSP 是否放行 cover: 或协议是否注册");
                    if (first.Width != ImageWidth) throw new Exception($"cover:// 返回的图片宽度是 {first.Width}，期望 {ImageWidth}");
                    Console.WriteLine($"PASS: 真实 CEF（{new Uri(page).Scheme} 页面）从 cover:// 加载封面成功");

                    // 2）已落盘：一张图 = 一个内容哈希文件，字节和源站一致
                    var files = Directory.GetFiles(coversDirectory);
                    if (files.Length != 1) throw new Exception($"缓存目录应有 1 个文件，实际 {files.Length} 个");
                    var name = Path.GetFileName(files[0]);
                    if (!System.Text.RegularExpressions.Regex.IsMatch(name, "^[0-9a-f]{64}\\.png$"))
                        throw new Exception($"缓存文件名不像 SHA-256 + 后缀：{name}");
                    if (!File.ReadAllBytes(files[0]).AsSpan().SequenceEqual(image))
                        throw new Exception("缓存文件内容与源图不一致");
                    Console.WriteLine($"PASS: 封面已落盘 covers\\{name}");

                    // 3）下载失败（404）不写缓存，也不留半个文件
                    var failed = await Probe(browser, CoverUrl(missing));
                    if (failed.Loaded) throw new Exception("不存在的封面居然加载成功了");
                    if (Directory.GetFiles(coversDirectory).Length != 1)
                        throw new Exception("下载失败的封面也被写进了缓存目录");
                    Console.WriteLine("PASS: 源站 404 时不写缓存");

                    // 4）源站停掉后仍然命中本地缓存（重启 / 离线的核心场景）
                    server.Dispose();
                    var cached = (string?)Host("CoverCache").GetMethod("Ensure")!.Invoke(null, new object[] { remote });
                    if (cached == null || !File.Exists(cached))
                        throw new Exception("源站停掉后没有命中本地缓存（Ensure 返回空）");
                    var offline = await Probe(browser, CoverUrl(remote));
                    if (!offline.Loaded) throw new Exception($"源站停掉后 cover:// 加载失败：{offline.Reason}");
                    Console.WriteLine("PASS: 源站停掉后仍从本地缓存显示（重启 / 离线场景）");

                    exitCode = 0;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("FAIL: " + ex.Message);
                }
                finally
                {
                    form.Close();
                }
            };

            Application.Run(form);
            Cef.Shutdown();
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("FAIL: " + ex.Message);
        }
        finally
        {
            Host("PlaybackLog").GetMethod("Shutdown")!.Invoke(null, null);
            if (exitCode == 0) Console.WriteLine("PASS: 封面缓存回归全部通过");
        }

        return exitCode;
    }

    /// <summary>地址规范化：YouTube 的签名参数会过期，必须去掉；别的站点原样保留</summary>
    private static void CheckNormalize(Type coverCache)
    {
        var normalize = coverCache.GetMethod("NormalizeSource")!;
        string Normalize(string url) => (string)normalize.Invoke(null, new object?[] { url })!;

        if (Normalize("https://i.ytimg.com/vi/abc/hq720.jpg?sqp=x&rs=y&usqp=CBU") != "https://i.ytimg.com/vi/abc/hq720.jpg")
            throw new Exception("YouTube 缩略图的签名参数没有被去掉");
        if (Normalize("https://i0.hdslb.com/bfs/archive/a.jpg") != "https://i0.hdslb.com/bfs/archive/a.jpg")
            throw new Exception("B站封面地址被意外改写");
        if (Normalize("file:///D:/cover.png") != "" || Normalize("data:image/png;base64,AAA") != "")
            throw new Exception("非 http(s) 地址不应该进入封面缓存");
        Console.WriteLine("PASS: YouTube 去签名 / B站原样 / 非 http(s) 拒绝");
    }

    private static string CoverUrl(string remote) => "cover://media/?u=" + Uri.EscapeDataString(remote);

    private static async Task<(bool Loaded, int Width, string Reason)> Probe(ChromiumWebBrowser browser, string coverUrl)
    {
        var script = $$"""
            return new Promise((resolve) => {
              const image = new Image();
              const done = (value) => resolve(JSON.stringify(value));
              const timer = setTimeout(() => done({ loaded: false, reason: 'timeout' }), 12000);
              image.onload = () => { clearTimeout(timer); done({ loaded: true, width: image.naturalWidth }); };
              image.onerror = () => { clearTimeout(timer); done({ loaded: false, reason: 'image error' }); };
              image.src = {{JsonSerializer.Serialize(coverUrl)}};
            });
            """;

        var response = await browser.EvaluateScriptAsPromiseAsync(script, TimeSpan.FromSeconds(15));
        if (!response.Success) throw new Exception("页面脚本执行失败：" + response.Message);

        using var document = JsonDocument.Parse((string)response.Result);
        var root = document.RootElement;
        return (
            root.GetProperty("loaded").GetBoolean(),
            root.TryGetProperty("width", out var width) ? width.GetInt32() : 0,
            root.TryGetProperty("reason", out var reason) ? reason.GetString() ?? string.Empty : string.Empty);
    }

    private static byte[] CreatePng()
    {
        using var bitmap = new Bitmap(ImageWidth, ImageHeight);
        using (var graphics = Graphics.FromImage(bitmap)) graphics.Clear(Color.FromArgb(210, 46, 60));
        using var buffer = new MemoryStream();
        bitmap.Save(buffer, ImageFormat.Png);
        return buffer.ToArray();
    }

    /// <summary>本地图片站：/cover.png 返回图片，其余 404；用 TcpListener 手写最小 HTTP，不需要 URL 预留</summary>
    private sealed class ImageServer : IDisposable
    {
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly byte[] _image;
        private readonly CancellationTokenSource _cancel = new();

        public ImageServer(byte[] image)
        {
            _image = image;
            _listener.Start();
            Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _ = Task.Run(AcceptAsync);
        }

        public int Port { get; }

        public void Dispose()
        {
            _cancel.Cancel();
            try { _listener.Stop(); } catch { /* 已经停了 */ }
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
                    var found = path.StartsWith("/cover.png", StringComparison.Ordinal);
                    var body = found ? _image : [];
                    var header = found
                        ? $"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {body.Length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
                        : "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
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
