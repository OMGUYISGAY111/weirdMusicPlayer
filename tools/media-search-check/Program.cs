using System.Text.Json;
using MusicPlayer.Host;

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}

var sources = MediaSourceRegistry.CreateDefault();
await SourceChecks.Run(sources);
var playback = new AudioRequest(new HashSet<string> { YoutubeResolver.OpusMime });

// 搜索和解析共用此工厂，防止系统代理再次混入 B站 API / CDN 请求。
foreach (var useCookies in new[] { true, false })
{
    using var handler = BilibiliHttp.CreateHandler(useCookies);
    Check(!handler.UseProxy && handler.UseCookies == useCookies, "B站请求必须直连并保留各自的 Cookie 策略");
}

using var biliJson = JsonDocument.Parse("""
{"data":{"result":[null,{},
  {"bvid":"BV1GJ411x7h7","videos":3,"title":"<em>晴天</em> &amp; MV","author":"歌手","pic":"//i.example/cover.jpg","duration":"1:02:03","play":"12000"},
  {"bvid":"BV1234567890","title":"第二条"}]}}
""");
var bili = BilibiliSearch.Parse(biliJson.RootElement, 1);
Check(bili.Count == 1 && bili[0].Title == "晴天 & MV", "B站标题/数量解析失败");
Check(bili[0].PartCount == 3 && bili[0].Parts == null, "关键词搜索应只返回分 P 数量提示");
Check(bili[0].Duration == 3723 && bili[0].PlayCount == 12000, "B站时长/播放量解析失败");
Check(bili[0].Url == "https://www.bilibili.com/video/BV1GJ411x7h7", "B站视频链接错误");
Check(bili[0].Thumbnail == "https://i.example/cover.jpg", "B站封面协议错误");
var youtube = YoutubeSearch.Parse("""
{"entries":[null,{}, {"id":"dQw4w9WgXcQ","title":"晴天","uploader":"频道","duration":null,"view_count":null}]}
""", 6);
Check(youtube.Count == 1 && youtube[0].Author == "频道", "YouTube缺字段兼容失败");
Check(youtube[0].Url == "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "YouTube视频链接错误");
Console.WriteLine("PASS: B站 / YouTube 响应解析和视频链接检查");

using (var ytInfo = JsonDocument.Parse("""
{"id":"dQw4w9WgXcQ","title":"YouTube 音乐视频","channel":"频道", "uploader":"上传者",
 "thumbnail":"http://i.ytimg.com/cover.jpg","duration":210,"view_count":123456}
"""))
{
    var info = YoutubeSearch.ParseVideoInfo(ytInfo.RootElement);
    Check(info.Title == "YouTube 音乐视频" && info.Author == "频道", "YouTube 标题和频道解析失败");
    Check(info.Thumbnail == "https://i.ytimg.com/cover.jpg" && info.Duration == 210 && info.PlayCount == 123456, "YouTube 视频详细信息解析失败");
}
using (var ytMinimal = JsonDocument.Parse("""{"id":"dQw4w9WgXcQ","uploader":"上传者","duration":null,"thumbnails":[{}, {"url":"//i.ytimg.com/cover.jpg"}]}"""))
{
    var info = YoutubeSearch.ParseVideoInfo(ytMinimal.RootElement);
    Check(info.Title == "dQw4w9WgXcQ" && info.Author == "上传者" && info.Duration == 0, "YouTube 缺字段容错失败");
    Check(info.Thumbnail == "https://i.ytimg.com/cover.jpg", "YouTube 封面数组解析失败");
}
var metadataArgs = YoutubeResolver.VideoArguments(null);
Check(metadataArgs.Contains("--skip-download") && metadataArgs.Contains("--no-playlist")
    && metadataArgs.Contains("--ignore-no-formats-error") && !metadataArgs.Contains("-f"), "读取信息不能下载视频或要求存在音轨格式");
Check(YoutubeResolver.VideoArguments(false).Contains(YtDlpRuntime.AudioFormat)
    && YoutubeResolver.VideoArguments(true).Any(value => value.StartsWith("bestaudio[acodec=opus]")), "播放格式偏好必须保留");
Console.WriteLine("PASS: YouTube 视频信息、封面、频道及只读参数检查");

if (args.Length > 1 && args[0] == "--info-youtube")
{
    using var infoTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
    try
    {
        var info = await sources.Get(YoutubeSource.Id).GetVideoInfoAsync(args[1], infoTimeout.Token);
        Console.WriteLine(JsonSerializer.Serialize(info));
        Check(!string.IsNullOrWhiteSpace(info.Title) && !string.IsNullOrWhiteSpace(info.Thumbnail), "YouTube 真实视频标题或封面缺失");
    }
    catch (Exception ex) { Console.WriteLine(ex.Message); Environment.ExitCode = 1; }
}

using (var videoInfo = JsonDocument.Parse("""
{"bvid":"BV1GJ411x7h7","title":"视频原始标题 & 音乐","pic":"//i.example/cover.jpg",
 "owner":{"name":"UP 主"},"duration":123,"stat":{"view":456}}
"""))
{
    var info = BilibiliResolver.ParseVideoInfo(videoInfo.RootElement, "https://www.bilibili.com/video/BV1GJ411x7h7/?p=1");
    Check(info.Title == "视频原始标题 & 音乐" && info.Author == "UP 主", "视频标题和作者读取失败");
    Check(info.Thumbnail == "https://i.example/cover.jpg" && info.Duration == 123 && info.PlayCount == 456, "封面、时长和播放量读取失败");
    Check(info.Url.EndsWith("?p=1") && info.Parts is { Count: 0 }, "单 P 视频信息保留原链接");
}
using (var multi = JsonDocument.Parse("""
{"bvid":"BV1GJ411x7h7","title":"合集","owner":{"name":"UP 主"},"duration":600,"cid":111,
 "pages":[{"page":2,"part":"第二段","cid":5000000002,"duration":120},
          {"page":1,"part":"第一段","cid":111,"duration":60},{"page":3,"cid":333}]}
"""))
{
    const string video = "https://www.bilibili.com/video/BV1GJ411x7h7/";
    var (part, cid) = BilibiliResolver.ParseVideo(multi.RootElement, video + "?t=9&p=2#reply");
    Check(cid == 5000000002 && part.Duration == 120 && part.Title == "P2 · 第二段" && part.Author == "UP 主"
        && part.Url.EndsWith("?t=9&p=2#reply"), "多 P 必须按编号取标题、时长和 64 位 cid");
    Check(part.Parts is [{ Page: 1 }, { Page: 2 }, { Page: 3, Title: "P3 · 合集", Duration: 0 }],
        "分 P 应按编号排序，缺失时长不能用合集总时长");
    Check(BilibiliResolver.ParseVideo(multi.RootElement, video).Cid == 111
        && BilibiliResolver.ParseVideo(multi.RootElement, video + "?spm_id_from=test#?p=2").Cid == 111
        && BilibiliResolver.ParseVideo(multi.RootElement, "BV1GJ411x7h7?p=02").Cid == cid,
        "默认选 P1，支持裸 BV 号带分 P，忽略片段里的参数");
    foreach (var query in new[] { "p=0", "p=-1", "p=", "p=4", "p=abc", "p=2&p=1", "p=999999999999" })
    {
        try { BilibiliResolver.ParseVideoInfo(multi.RootElement, video + "?" + query); }
        catch (InvalidOperationException ex) when (ex.Message.Contains("P")) { continue; }
        throw new Exception("无效分 P 不能默默改播 P1：" + query);
    }
    Console.WriteLine("PASS: B站分 P 列表、默认 P1、指定音轨和无效参数");
}
using (var missingInfo = JsonDocument.Parse("""{"owner":null,"stat":null,"pic":null}"""))
{
    var info = BilibiliResolver.ParseVideoInfo(missingInfo.RootElement, "https://www.bilibili.com/video/BV1GJ411x7h7");
    Check(info.Title == "BV1GJ411x7h7" && info.Thumbnail == "" && info.Author == "", "信息缺失时应保留 BV 号并容错");
}
Console.WriteLine("PASS: B站视频信息标题、封面、作者与缺字段容错检查");
using (var httpCover = JsonDocument.Parse("""{"pic":"http://i.example/cover.jpg"}"""))
    Check(BilibiliResolver.ParseVideoInfo(httpCover.RootElement, "https://www.bilibili.com/video/BV1GJ411x7h7").Thumbnail
        == "https://i.example/cover.jpg", "封面应升级为 HTTPS，避免安全页面拦截混合内容");

if (args.Length > 1 && args[0] == "--info-bili")
{
    using var infoTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
    try
    {
        var info = await sources.Get(BilibiliSource.Id).GetVideoInfoAsync(args[1], infoTimeout.Token);
        Console.WriteLine(JsonSerializer.Serialize(info));
        Check(!string.IsNullOrWhiteSpace(info.Title) && !string.IsNullOrWhiteSpace(info.Thumbnail), "真实视频标题或封面缺失");
    }
    catch (Exception ex) { Console.WriteLine(ex.Message); Environment.ExitCode = 1; }
}

Check(YtDlpAuthentication.BuildArguments(null, null).Count == 0, "未配置时不应读取浏览器 Cookie");
Check(YtDlpAuthentication.BuildArguments(null, " firefox:default ").SequenceEqual(
    new[] { "--cookies-from-browser", "firefox:default" }), "浏览器配置没有原样传递");
var cookieTestDir = Path.Combine(Path.GetTempPath(), "MusicPlayerCookieConfigCheck", Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(cookieTestDir);
var cookieTestFile = Path.Combine(cookieTestDir, "测试 cookies.txt");
try
{
    File.WriteAllText(cookieTestFile, "# Netscape HTTP Cookie File\n"); // 空测试夹具，不使用真实登录信息。
    Check(YtDlpAuthentication.BuildArguments(cookieTestFile, "edge").SequenceEqual(
        new[] { "--cookies", cookieTestFile }), "Cookie 文件应优先于浏览器且路径保留为单个参数");
    var missingRejected = false;
    try { YtDlpAuthentication.BuildArguments(cookieTestFile + ".missing", null); }
    catch (InvalidOperationException) { missingRejected = true; }
    Check(missingRejected, "不存在的 Cookie 文件应给出明确错误");
}
finally { File.Delete(cookieTestFile); Directory.Delete(cookieTestDir); }
Check(YtDlpAuthentication.DescribeFailure("Sign in to confirm you’re not a bot", 1)
    .Contains(YtDlpAuthentication.CookieFileVariable), "人机验证错误缺少配置提示");
Check(YtDlpAuthentication.DescribeFailure("Sign in to confirm you’re not a bot", 1)
    .Contains("设置"), "人机验证错误应提示播放器内的设置面板");
Check(YtDlpAuthentication.DescribeFailure("ERROR: Failed to decrypt cookies", 1)
    .Contains("解密"), "Cookie 解密错误没有解释");
Check(YtDlpAuthentication.DescribeFailure("ERROR: video unavailable", 1)
    .Contains("video unavailable"), "其他错误应保留诊断信息");
Console.WriteLine("PASS: YouTube Cookie 配置、参数边界和错误提示检查（无真实 Cookie）");

// 设置面板：settings.json 的保存 / 读取、设置与浏览器 / 环境变量的优先级、Cookie 文件体检。
var settingsDir = Path.Combine(Path.GetTempPath(), "MusicPlayerSettingsCheck", Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(settingsDir);
try
{
    PlayerSettings.Initialize(settingsDir);
    Check(PlayerSettings.Read().YouTubeCookiesFile == null && PlayerSettings.FilePath == Path.Combine(settingsDir, PlayerSettings.FileName),
        "没有设置文件时应按未配置处理");
    Check(PlayerSettings.LoadWarning == null, "缺少设置文件不应产生加载警告");

    var settingsCookieFile = Path.Combine(settingsDir, "cookies.txt");
    File.WriteAllText(settingsCookieFile, "# Netscape HTTP Cookie File\n");

    var savedRelative = PlayerSettings.Save("cookies.txt", null);
    Check(savedRelative.YouTubeCookiesFile == settingsCookieFile, "相对路径应按数据目录补成绝对路径");

    PlayerSettings.Initialize(settingsDir); // 重新读盘：模拟重启
    Check(PlayerSettings.Read().YouTubeCookiesFile == settingsCookieFile, "设置应在重启后仍然保留");
    var settingsJson = File.ReadAllText(Path.Combine(settingsDir, PlayerSettings.FileName));
    Check(settingsJson.Contains("\"youtubeCookiesFile\"", StringComparison.Ordinal)
        && !settingsJson.Contains("\"youTubeCookiesFile\"", StringComparison.Ordinal),
        "settings.json 的键名应为文档约定的 youtubeCookiesFile");

    var missingRejected = false;
    try { PlayerSettings.Save("missing.txt", null); }
    catch (InvalidOperationException) { missingRejected = true; }
    Check(missingRejected, "保存不存在的 Cookie 文件应报错");
    Check(PlayerSettings.Read().YouTubeCookiesFile == settingsCookieFile, "校验失败不应改动已保存的设置");

    var effectiveBefore = PlayerSettings.EffectiveCookiesFile;
    Check(effectiveBefore == settingsCookieFile, "设置里的 Cookie 文件应是生效值");
    Check(PlayerSettings.DescribeSource(true).Contains("设置"), "生效值应标注来自设置");

    Environment.SetEnvironmentVariable(YtDlpAuthentication.CookieFileVariable, settingsCookieFile);
    try
    {
        Check(PlayerSettings.EffectiveCookiesFile == settingsCookieFile, "设置优先时应返回设置里的路径");
        PlayerSettings.Save(null, " edge ");
        Check(PlayerSettings.Read().YouTubeCookiesFile == null, "清空 Cookie 文件后设置里应为空");
        Check(PlayerSettings.EffectiveCookiesFile == settingsCookieFile, "设置里没有文件时应回退环境变量");
        Check(PlayerSettings.EffectiveCookiesBrowser == "edge", "浏览器名称应去掉首尾空格后保存");
        Check(PlayerSettings.DescribeSource(true).StartsWith("环境变量", StringComparison.Ordinal), "回退到环境变量时应标注来源");
        Check(File.ReadAllText(Path.Combine(settingsDir, PlayerSettings.FileName))
            .Contains("\"youtubeCookiesBrowser\"", StringComparison.Ordinal), "浏览器方式的键名应为 youtubeCookiesBrowser");
    }
    finally
    {
        Environment.SetEnvironmentVariable(YtDlpAuthentication.CookieFileVariable, null);
    }

    PlayerSettings.Save(null, null);
    Check(PlayerSettings.Read().YouTubeCookiesFile == null && PlayerSettings.Read().YouTubeCookiesBrowser == null,
        "清空全部设置后不应残留旧值");
    PlayerSettings.Initialize(settingsDir);
    Check(PlayerSettings.Read().YouTubeCookiesBrowser == null, "清空后的设置文件重新读取也应为空");

    // 体检：只统计 youtube/google 域，能识别过期记录，缺失文件明确报告不存在
    var future = DateTimeOffset.UtcNow.AddDays(30).ToUnixTimeSeconds();
    var past = DateTimeOffset.UtcNow.AddDays(-2).ToUnixTimeSeconds();
    var inspectedFile = Path.Combine(settingsDir, "exported-cookies.txt");
    File.WriteAllText(inspectedFile, string.Join("\n",
        "# Netscape HTTP Cookie File",
        $".youtube.com\tTRUE\t/\tFALSE\t{future}\tSID\tabc",
        $".youtube.com\tTRUE\t/\tFALSE\t{past}\tHSID\tdef",
        $".example.com\tTRUE\t/\tFALSE\t{future}\tOTHER\tghi",
        ""));
    var inspected = CookieFileInspector.Inspect(inspectedFile);
    Check(inspected.Exists && inspected.Netscape && inspected.Size > 0, "Cookie 文件应被识别为 Netscape 格式");
    Check(inspected.CookieCount == 2 && inspected.ExpiredCount == 1, "Cookie 体检应只统计 youtube/google 域并识别过期记录");
    Check(inspected.Note.Contains("2") && inspected.Note.Contains("过期"), "Cookie 体检应给出可读说明");
    var missing = CookieFileInspector.Inspect(Path.Combine(settingsDir, "nope.txt"));
    Check(!missing.Exists && missing.Note.Contains("不存在"), "缺失的 Cookie 文件应报告不存在");
    var nonNetscapeFile = Path.Combine(settingsDir, "plain.txt");
    File.WriteAllText(nonNetscapeFile, "hello world\n");
    Check(!CookieFileInspector.Inspect(nonNetscapeFile).Netscape, "非 Cookie 文本不应被当成 Netscape 格式");
}
finally
{
    try { Directory.Delete(settingsDir, true); } catch { }
}
Console.WriteLine("PASS: 设置面板 settings.json 读写、优先级和 Cookie 文件体检");

Check(YtDlpRuntime.BuildArguments(null).Count == 0, "没有 Node 时不应覆盖默认运行时");
Check(YtDlpRuntime.BuildArguments(@"C:\含空格路径\node.exe").SequenceEqual(
    new[] { "--js-runtimes", @"node:C:\含空格路径\node.exe" }), "Node 程序路径应保留为单个参数");
Check(YtDlpAuthentication.DescribeFailure("WARNING: Signature solving failed\nRequested format is not available", 1)
    .Contains("签名解析"), "签名错误不应被误报为普通格式选择失败");
Check(YtDlpAuthentication.DescribeFailure("ERROR: Requested format is not available", 1)
    .Contains("未返回可用音频"), "格式缺失应给出明确解释");
Console.WriteLine("PASS: JavaScript 运行时配置及格式失败诊断");

using (var streamJson = JsonDocument.Parse("""
{"id":"track","title":"音频","uploader":"作者","duration":12.5,
 "url":"https://cdn.example/audio?expire=123","ext":"webm","acodec":"opus","vcodec":"none","protocol":"https",
 "http_headers":{"User-Agent":"test-agent","Referer":"https://www.youtube.com/"}}
"""))
{
    var track = YoutubeResolver.Parse(streamJson.RootElement, "http://127.0.0.1:7897");
    Check(track.MimeType == "audio/webm; codecs=\"opus\"", "Opus 容器和编码识别错误");
    Check(track.Headers["Referer"] == "https://www.youtube.com/" && track.Proxy == "http://127.0.0.1:7897", "播放时应保留解析的请求头及代理出口");
    Check(track.Duration == 12.5 && track.Id == "track", "流元数据错误");
}
using (var manifest = JsonDocument.Parse("""
{"id":"track","duration":20,"url":"https://cdn.example/audio.m3u8","ext":"m4a","acodec":"mp4a.40.2","protocol":"m3u8_native"}
"""))
    Check(YoutubeResolver.Parse(manifest.RootElement, null).MimeType == "", "分片清单不应作为普通音频直链播放");
using (var missing = JsonDocument.Parse("""{"duration":null}"""))
{
    var rejected = false;
    try { YoutubeResolver.Parse(missing.RootElement, null); } catch (InvalidOperationException) { rejected = true; }
    Check(rejected, "没有音轨 URL 应返回明确错误");
}
Console.WriteLine("PASS: 远端音轨元数据、编码、清单和请求头解析");

var cookieScope = YoutubeResolver.ParseCookies("session=fixture; Domain=.example.com; Path=/audio; Secure; Expires=4102444800; other=ignored; Domain=.other.test; Path=/; unscoped=ignored",
    new Uri("https://cdn.example.com/audio/track"));
Check(cookieScope.GetCookieHeader(new Uri("https://cdn.example.com/audio/track")) == "session=fixture", "只应使用匹配域名、路径和协议的 Cookie");
Check(cookieScope.GetCookieHeader(new Uri("https://unrelated.test/audio/track")) == "", "Cookie 不应泄漏到重定向的其他域名");
Check(cookieScope.GetCookieHeader(new Uri("http://cdn.example.com/audio/track")) == "", "Secure Cookie 不应发给 HTTP");
Console.WriteLine("PASS: yt-dlp Cookie 作用域保留（仅合成夹具，无真实账号）");

if (args.Length > 1 && args[0] == "--resolve-youtube")
{
    using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
    try
    {
        var track = await sources.ResolveAsync(YoutubeSource.Id, args[1], playback, timeout.Token);
        Console.WriteLine(JsonSerializer.Serialize(new { track.Id, track.Title, track.Duration, track.MimeType }));
        Check(Uri.TryCreate(track.Url, UriKind.Absolute, out _), "YouTube 音频地址缺失");
    }
    catch (Exception ex) { Console.WriteLine(ex.Message); Environment.ExitCode = 1; }
}

if (args.Length > 1 && args[0] == "--resolve-bili")
{
    using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
    try
    {
        var track = await sources.ResolveAsync(BilibiliSource.Id, args[1], playback, timeout.Token);
        Console.WriteLine(JsonSerializer.Serialize(new { track.Id, track.Title, track.Duration, track.MimeType }));
        Check(Uri.TryCreate(track.Url, UriKind.Absolute, out _), "音频地址缺失");
    }
    catch (Exception ex)
    {
        Console.WriteLine(ex.Message);
        Environment.ExitCode = 1;
    }
}

if (args.Contains("--live"))
{
    var keyword = args.Length > 1 ? args[1] : "晴天 周杰伦 叶惠美";
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(65));
    async Task Probe(IMediaSource site)
    {
        var source = site.Key;
        try
        {
            var items = await site.SearchAsync(keyword, 3, timeout.Token);
            Console.WriteLine(JsonSerializer.Serialize(new { source, keyword, items }));
            if (items.Count == 0) Environment.ExitCode = 1;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"{source}: {ex.Message}");
            Environment.ExitCode = 1;
        }
    }
    await Task.WhenAll(sources.All.Select(Probe));
}
