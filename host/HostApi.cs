using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using CefSharp;

namespace MusicPlayer.Host;

/// <summary>
/// 暴露给前端的 C# 接口，对应 renderer/src/bridge/host.ts 里的 CefHostApi。
/// CefSharp 会把方法名转成 camelCase：GetHostInfo -> getHostInfo。
/// </summary>
internal sealed class HostApi
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = false,
        // 返回给前端的属性统一 camelCase（MediaSearchItem 这类强类型对象靠这个转换）
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    private readonly MainForm _form;
    private readonly ComponentLibrary _components;
    private readonly MediaSourceRegistry _sources;
    private readonly PlayerUpdates? _updates;
    private readonly Dictionary<string, CancellationTokenSource> _mediaRequests = new();

    public HostApi(MainForm form, MediaSourceRegistry? sources = null)
    {
        _form = form;
        _components = new ComponentLibrary(form.Options.UserDataDir);
        _sources = sources ?? MediaSourceRegistry.CreateDefault(form.Options.Proxy);
        if (DataLocation.Packaged && !form.Options.Dev && form.Options.Url == null && form.Options.WebRoot == null)
            _updates = new PlayerUpdates(new Velopack.UpdateManager(PlayerUpdates.Feed), CloseWindow);
    }

    public string PlayerUpdate(string action) => JsonSerializer.Serialize(_updates?.Run(action), JsonOptions);

    /// <summary>返回 JSON 字符串，前端负责解析（避免跨进程类型映射问题）</summary>
    public string GetHostInfo()
    {
        var assembly = typeof(HostApi).Assembly;
        var info = new
        {
            appName = "音乐播放器（ver2 · app端）",
            hostVersion = assembly.GetName().Version?.ToString(3) ?? "0.1.0",
            cefVersion = $"CefSharp {Cef.CefSharpVersion} / CEF {Cef.CefVersion}",
            chromiumVersion = Cef.ChromiumVersion,
            platform = RuntimeInformation.OSDescription,
            arch = RuntimeInformation.OSArchitecture.ToString().ToLowerInvariant(),
            dotnetVersion = RuntimeInformation.FrameworkDescription,
            isDev = _form.Options.Dev,
            userDataPath = _form.Options.UserDataDir,
            userDataSource = _form.Options.UserDataSource,
            // 诊断模式（--debug-ui）：前端据此打开 UI 事件时间线，详见 renderer/src/debug/uiTrace.ts
            isDebugUi = _form.Options.DebugUi,
            // 窗口 DPI 与客户区尺寸：和页面里的 devicePixelRatio 一起可以反推页面缩放
            deviceDpi = _form.DeviceDpi,
            desktopPosition = _form.Desktop.PreviewPosition(),
            clientWidth = _form.ClientSize.Width,
            clientHeight = _form.ClientSize.Height,
        };

        return JsonSerializer.Serialize(info, JsonOptions);
    }

    /// <summary>
    /// 设置面板的数据源：已保存的值、环境变量回退、实际生效的值，以及 Cookie 文件的体检结果。
    /// 前端只需渲染 JSON，不用自己拼优先级。
    /// </summary>
    public string GetSettings() => JsonSerializer.Serialize(BuildSettingsSnapshot(), JsonOptions);

    /// <summary>
    /// 数据目录信息（设置面板「数据目录」区块的数据源）：当前生效目录、来源、
    /// userdata.txt 位置、是否便携模式，以及是否被启动参数覆盖（覆盖了在面板里改就没用）。
    /// </summary>
    public string GetDataDirectory() => JsonSerializer.Serialize(new
    {
        ok = true,
        current = _form.Options.UserDataDir,
        source = _form.Options.UserDataSource,
        configPath = DataLocation.ConfigPath,
        configExists = File.Exists(DataLocation.ConfigPath),
        savedPath = DataLocation.ReadSavedPath() ?? string.Empty,
        portable = DataLocation.PortableEnabled,
        defaultPath = DataLocation.DefaultPath,
        overriddenBy = DataDirectoryOverride(),
    }, JsonOptions);

    /// <summary>
    /// 换数据目录：弹文件夹选择框 -> 校验可写 -> 写 userdata.txt。
    /// CEF 的 profile 路径在进程启动时就定了，所以必须重启才生效，返回值里带 restartRequired。
    /// </summary>
    public string ChooseDataDirectory()
    {
        try
        {
            var picked = ShowDataDirectoryDialog();
            if (string.IsNullOrWhiteSpace(picked))
            {
                // 用户取消：不是错误
                return JsonSerializer.Serialize(new
                {
                    ok = true,
                    canceled = true,
                    dir = string.Empty,
                    saved = false,
                    restartRequired = false,
                    warning = string.Empty,
                    error = string.Empty,
                }, JsonOptions);
            }

            var dir = DataLocation.Prepare(DataLocation.Normalize(picked));
            var saved = DataLocation.SavePath(dir);
            var overridden = DataDirectoryOverride();

            var warning = !string.IsNullOrEmpty(overridden)
                ? $"已记下 {dir}，但当前启动用的是{overridden}，重启后仍然会用它；要换目录请先去掉那个参数/变量。"
                : !saved
                    ? $"已切到 {dir}，但没能写进 {DataLocation.ConfigFileName}（exe 所在目录不可写），下次启动需要重新选。"
                    : string.Empty;

            PlaybackLog.Write("settings", "data_directory_changed", new
            {
                dir,
                saved,
                overriddenBy = overridden,
                restartRequired = true,
            });

            return JsonSerializer.Serialize(new
            {
                ok = true,
                canceled = false,
                dir,
                saved,
                restartRequired = true,
                warning,
                error = string.Empty,
            }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "choose_data_directory_failed", ex);
            return JsonSerializer.Serialize(new
            {
                ok = false,
                canceled = false,
                dir = string.Empty,
                saved = false,
                restartRequired = false,
                warning = string.Empty,
                error = ex.Message,
            }, JsonOptions);
        }
    }

    /// <summary>数据目录被启动参数覆盖时返回来源描述，否则空字符串（前端据此显示警告）</summary>
    private string DataDirectoryOverride()
    {
        var source = _form.Options.UserDataSource ?? string.Empty;
        if (source.StartsWith("命令行", StringComparison.Ordinal))
        {
            return "命令行参数 --user-data";
        }

        if (source.StartsWith("环境变量", StringComparison.Ordinal))
        {
            return "环境变量 MUSICPLAYER_USER_DATA";
        }

        return string.Empty;
    }

    /// <summary>设置面板「下载」区块：把下载目录改成传进来的值；空字符串 = 回到默认（数据目录\downloads）。</summary>
    public string SetDownloadFolder(string directory)
    {
        try
        {
            var saved = PlayerSettings.SaveDownloadDirectory(directory);
            var effective = PlayerSettings.EffectiveDownloadDirectory;
            PlaybackLog.Write("settings", "download_folder_changed", new { dir = saved ?? effective, isDefault = saved is null });
            return JsonSerializer.Serialize(
                new { ok = true, canceled = false, dir = effective, error = string.Empty }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "download_folder_failed", ex);
            return JsonSerializer.Serialize(
                new { ok = false, canceled = false, dir = string.Empty, error = ex.Message }, JsonOptions);
        }
    }

    /// <summary>弹文件夹选择框挑下载目录，选完立刻保存（下载功能马上生效，不用重启）。</summary>
    public string PickDownloadFolder()
    {
        try
        {
            var picked = ShowDownloadFolderDialog();
            if (string.IsNullOrWhiteSpace(picked))
            {
                return JsonSerializer.Serialize(
                    new { ok = true, canceled = true, dir = string.Empty, error = string.Empty }, JsonOptions);
            }

            var saved = PlayerSettings.SaveDownloadDirectory(picked);
            PlaybackLog.Write("settings", "download_folder_changed", new { dir = saved, isDefault = saved is null });
            return JsonSerializer.Serialize(
                new { ok = true, canceled = false, dir = PlayerSettings.EffectiveDownloadDirectory, error = string.Empty }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "pick_download_folder_failed", ex);
            return JsonSerializer.Serialize(
                new { ok = false, canceled = false, dir = string.Empty, error = ex.Message }, JsonOptions);
        }
    }

    /// <summary>在资源管理器里打开下载目录（不存在就先建出来）。</summary>
    public void OpenDownloadFolder()
    {
        var directory = PlayerSettings.EffectiveDownloadDirectory;
        try
        {
            Directory.CreateDirectory(directory);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("download", "open_folder_failed", ex, new { directory });
            return;
        }

        OnUiThread(() => Process.Start(new ProcessStartInfo
        {
            FileName = "explorer.exe",
            Arguments = $"\"{directory}\"",
            UseShellExecute = true,
        }));
    }

    /// <summary>FolderBrowserDialog：选下载目录，默认停在当前生效的目录。</summary>
    private string? ShowDownloadFolderDialog()
    {
        if (_form.IsDisposed)
        {
            return null;
        }

        string? selected = null;

        void Show()
        {
            var current = PlayerSettings.EffectiveDownloadDirectory;
            using var dialog = new FolderBrowserDialog
            {
                Description = "选择下载目录（播放条「下载这首曲子」保存到这里）",
                UseDescriptionForTitle = true,
                ShowNewFolderButton = true,
                SelectedPath = Directory.Exists(current) ? current : _form.Options.UserDataDir,
            };

            if (dialog.ShowDialog(_form) == DialogResult.OK)
            {
                selected = dialog.SelectedPath;
            }
        }

        if (_form.InvokeRequired)
        {
            _form.Invoke((Action)Show);
        }
        else
        {
            Show();
        }

        return selected;
    }

    /// <summary>FolderBrowserDialog 必须跑在 UI 线程；CEF 的 JS 调用线程要同步切回来拿结果。</summary>
    private string? ShowDataDirectoryDialog()
    {
        if (_form.IsDisposed)
        {
            return null;
        }

        string? selected = null;

        void Show()
        {
            using var dialog = new FolderBrowserDialog
            {
                Description = "选择数据目录（播放列表、缓存、日志、设置都存在这里）",
                UseDescriptionForTitle = true,
                ShowNewFolderButton = true,
                SelectedPath = _form.Options.UserDataDir,
            };

            if (dialog.ShowDialog(_form) == DialogResult.OK)
            {
                selected = dialog.SelectedPath;
            }
        }

        if (_form.InvokeRequired)
        {
            _form.Invoke((Action)Show);
        }
        else
        {
            Show();
        }

        return selected;
    }

    /// <summary>弹出系统文件选择框挑 Cookie 文件；用户取消时 path 为空。</summary>
    public string PickYouTubeCookiesFile()
    {
        try
        {
            var path = ShowCookiesFileDialog() ?? string.Empty;
            return JsonSerializer.Serialize(new { ok = true, path, error = string.Empty }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "pick_cookies_failed", ex);
            return JsonSerializer.Serialize(new { ok = false, path = string.Empty, error = ex.Message }, JsonOptions);
        }
    }

    /// <summary>只体检某个路径（不保存），用于「选择文件」后立刻告诉用户这个文件能不能用。</summary>
    public string CheckCookiesFile(string path) => JsonSerializer.Serialize(
        new { ok = true, cookieFile = DescribeCookieFile(CookieFileInspector.Inspect(path)) }, JsonOptions);

    /// <summary>
    /// 保存设置。入参 JSON：{ youtubeCookiesFile, youtubeCookiesBrowser, persistToUserEnvironment }。
    /// Cookie 文件不存在时返回 ok=false，不写入设置文件；保存后立即对下一次 yt-dlp 调用生效，无需重启。
    /// </summary>
    public string SaveSettings(string json)
    {
        try
        {
            using var document = JsonDocument.Parse(string.IsNullOrWhiteSpace(json) ? "{}" : json);
            var root = document.RootElement;

            string? Text(string name) => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
                ? value.GetString()
                : null;

            var persist = root.TryGetProperty("persistToUserEnvironment", out var flag)
                && flag.ValueKind is JsonValueKind.True;

            // 老前端不带 downloadDirectory：保持原来的下载目录不变
            var hasDownloadDirectory = root.TryGetProperty("downloadDirectory", out var downloadValue)
                && downloadValue.ValueKind == JsonValueKind.String;

            var saved = hasDownloadDirectory
                ? PlayerSettings.Save(Text("youtubeCookiesFile"), Text("youtubeCookiesBrowser"), downloadValue.GetString())
                : PlayerSettings.Save(Text("youtubeCookiesFile"), Text("youtubeCookiesBrowser"));
            var warning = persist ? MirrorToUserEnvironment(saved) : string.Empty;
            PlaybackLog.Write("settings", "saved", new
            {
                cookieFile = saved.YouTubeCookiesFile,
                cookieBrowser = saved.YouTubeCookiesBrowser,
                downloadDirectory = saved.DownloadDirectory,
                persistToEnvironment = persist,
                warning,
            });

            return JsonSerializer.Serialize(
                new { ok = true, error = string.Empty, warning, settings = BuildSettingsSnapshot() }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "save_failed", ex);
            return JsonSerializer.Serialize(
                new { ok = false, error = ex.Message, warning = string.Empty, settings = (object?)null }, JsonOptions);
        }
    }

    /// <summary>把 Cookie 文件同步到用户级环境变量，方便命令行工具复用；失败只给提示，不影响保存。</summary>
    private static string MirrorToUserEnvironment(PlayerSettings.SettingsData saved)
    {
        try
        {
            // null 表示删除该变量：清空 Cookie 文件时把之前写进去的值一起清掉。
            Environment.SetEnvironmentVariable(
                YtDlpAuthentication.CookieFileVariable,
                string.IsNullOrWhiteSpace(saved.YouTubeCookiesFile) ? null : saved.YouTubeCookiesFile,
                EnvironmentVariableTarget.User);
            return string.Empty;
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("settings", "mirror_environment_failed", ex);
            return $"设置已保存，但写入用户环境变量失败：{ex.Message}";
        }
    }

    private static object BuildSettingsSnapshot()
    {
        var saved = PlayerSettings.Read();
        var effectiveFile = PlayerSettings.EffectiveCookiesFile ?? string.Empty;
        var effectiveBrowser = PlayerSettings.EffectiveCookiesBrowser ?? string.Empty;
        var mode = effectiveFile.Length > 0 ? "file" : effectiveBrowser.Length > 0 ? "browser" : "none";
        var ytDlp = YtDlpLocator.Find();
        var downloadDirectory = PlayerSettings.EffectiveDownloadDirectory;

        return new
        {
            ok = true,
            inHost = true,
            settingsPath = PlayerSettings.FilePath ?? string.Empty,
            // 设置文件里存的值（表单初值）
            ui = new
            {
                youtubeCookiesFile = saved.YouTubeCookiesFile ?? string.Empty,
                youtubeCookiesBrowser = saved.YouTubeCookiesBrowser ?? string.Empty,
                downloadDirectory = saved.DownloadDirectory ?? string.Empty,
            },
            // 环境变量里另配的值（设置优先，界面需要提示「这条其实没用上」）
            environment = new
            {
                youtubeCookiesFile = PlayerSettings.EnvironmentCookiesFile ?? string.Empty,
                youtubeCookiesBrowser = PlayerSettings.EnvironmentCookiesBrowser ?? string.Empty,
            },
            effective = new
            {
                mode,
                source = PlayerSettings.DescribeSource(cookiesFile: mode == "file"),
                youtubeCookiesFile = effectiveFile,
                youtubeCookiesBrowser = effectiveBrowser,
            },
            // 下载：实际生效的目录，没配时是数据目录下的 downloads
            download = new
            {
                directory = downloadDirectory,
                isDefault = string.IsNullOrWhiteSpace(saved.DownloadDirectory),
                defaultDirectory = PlayerSettings.DefaultDownloadDirectory,
                exists = Directory.Exists(downloadDirectory),
            },
            cookieFile = DescribeCookieFile(
                CookieFileInspector.Inspect(mode == "file" ? effectiveFile : null)),
            ytDlp = new
            {
                found = ytDlp != null,
                command = ytDlp is null
                    ? string.Empty
                    : string.Join(" ", ytDlp.PrefixArguments.Prepend(ytDlp.FileName)),
            },
            loadWarning = PlayerSettings.LoadWarning ?? string.Empty,
        };
    }

    private static object DescribeCookieFile(CookieFileInfo info) => new
    {
        path = info.FilePath,
        exists = info.Exists,
        size = info.Size,
        modified = info.Modified?.ToString("yyyy-MM-dd HH:mm") ?? string.Empty,
        netscape = info.Netscape,
        cookieCount = info.CookieCount,
        expiredCount = info.ExpiredCount,
        note = info.Note,
    };

    /// <summary>把整库播放列表 JSON 导出到用户选的文件（UTF-8 无 BOM）。</summary>
    public string ExportPlaylists(string json) => ExportText(json, "json");

    /// <summary>速查表只接受文本和格式，保存位置始终由用户选择。</summary>
    public string ExportSkinReference(string text, string format)
    {
        if (format is not ("md" or "txt"))
            return JsonSerializer.Serialize(new { ok = false, canceled = false, path = "", error = "速查表只支持 Markdown 或 TXT" }, JsonOptions);
        return ExportText(text, format);
    }

    private string ExportText(string text, string extension)
    {
        var playlist = extension == "json";
        var category = playlist ? "playlist" : "skin_reference";
        try
        {
            if (string.IsNullOrWhiteSpace(text))
            {
                return JsonSerializer.Serialize(
                    new { ok = false, canceled = false, path = string.Empty, error = playlist ? "没有可导出的播放列表" : "速查表内容为空" }, JsonOptions);
            }

            var path = ShowTextFileDialog(extension);
            if (path is null)
            {
                return JsonSerializer.Serialize(
                    new { ok = true, canceled = true, path = string.Empty, error = string.Empty }, JsonOptions);
            }

            if (!playlist && !string.Equals(Path.GetExtension(path), "." + extension, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请使用 ." + extension + " 扩展名保存速查表");
            File.WriteAllText(path, text, new UTF8Encoding(false));
            PlaybackLog.Write(category, "exported", new { path, chars = text.Length });
            return JsonSerializer.Serialize(
                new { ok = true, canceled = false, path, error = string.Empty }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception(category, "export_failed", ex);
            return JsonSerializer.Serialize(
                new { ok = false, canceled = false, path = string.Empty, error = ex.Message }, JsonOptions);
        }
    }

    /// <summary>
    /// 选择播放列表文件并读回文本（解析和校验在前端完成，宿主只负责文件 IO）。
    /// 返回 JSON：{ ok, canceled, path, fileName, text, error }
    /// </summary>
    public string ImportPlaylists()
    {
        const long maxBytes = 8 * 1024 * 1024;
        try
        {
            var path = ShowTextFileDialog();
            if (path is null)
            {
                return JsonSerializer.Serialize(
                    new { ok = true, canceled = true, path = string.Empty, fileName = string.Empty, text = string.Empty, error = string.Empty },
                    JsonOptions);
            }

            var info = new FileInfo(path);
            if (info.Length > maxBytes)
            {
                return JsonSerializer.Serialize(new
                {
                    ok = false, canceled = false, path, fileName = info.Name, text = string.Empty,
                    error = $"文件太大（{info.Length / 1024 / 1024} MB），播放列表文件一般只有几十 KB。",
                }, JsonOptions);
            }

            var text = File.ReadAllText(path, Encoding.UTF8);
            PlaybackLog.Write("playlist", "imported", new { path, chars = text.Length });
            return JsonSerializer.Serialize(
                new { ok = true, canceled = false, path, fileName = info.Name, text, error = string.Empty }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("playlist", "import_failed", ex);
            return JsonSerializer.Serialize(new
            {
                ok = false, canceled = false, path = string.Empty, fileName = string.Empty, text = string.Empty,
                error = ex.Message,
            }, JsonOptions);
        }
    }

    /// <summary>导出用保存框、导入用打开框；必须在 UI 线程弹。</summary>
    private string? ShowTextFileDialog(string? extension = null)
    {
        if (_form.IsDisposed)
        {
            return null;
        }

        string? selected = null;
        var initialDirectory = PlayerSettings.DataDirectory is { Length: > 0 } dir && Directory.Exists(dir) ? dir : null;

        void Show()
        {
            if (extension != null)
            {
                var playlist = extension == "json";
                using var dialog = new SaveFileDialog
                {
                    Title = playlist ? "导出播放列表" : "另存皮肤速查表",
                    Filter = extension switch
                    {
                        "md" => "Markdown 文档 (*.md)|*.md",
                        "txt" => "纯文本 (*.txt)|*.txt",
                        _ => "播放列表 (*.json)|*.json|所有文件 (*.*)|*.*",
                    },
                    FileName = playlist ? $"音乐播放器-播放列表-{DateTime.Now:yyyyMMdd-HHmm}.json" : $"皮肤速查表.{extension}",
                    DefaultExt = extension,
                    AddExtension = true,
                    OverwritePrompt = true,
                    RestoreDirectory = true,
                };
                if (initialDirectory != null)
                {
                    dialog.InitialDirectory = initialDirectory;
                }

                if (dialog.ShowDialog(_form) == DialogResult.OK)
                {
                    selected = dialog.FileName;
                }

                return;
            }

            using var open = new OpenFileDialog
            {
                Title = "导入播放列表",
                Filter = "播放列表 (*.json;*.txt)|*.json;*.txt|所有文件 (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
                RestoreDirectory = true,
            };
            if (initialDirectory != null)
            {
                open.InitialDirectory = initialDirectory;
            }

            if (open.ShowDialog(_form) == DialogResult.OK)
            {
                selected = open.FileName;
            }
        }

        if (_form.InvokeRequired)
        {
            _form.Invoke((Action)Show);
        }
        else
        {
            Show();
        }

        return selected;
    }

    /// <summary>OpenFileDialog 必须跑在 UI 线程；CEF 的 JS 调用线程要 Invoke 回来。</summary>
    private string? ShowCookiesFileDialog()
    {
        if (_form.IsDisposed)
        {
            return null;
        }

        string? selected = null;

        void Show()
        {
            using var dialog = new OpenFileDialog
            {
                Title = "选择 yt-dlp 使用的 Cookie 文件（Netscape 格式）",
                Filter = "Cookie 文件 (*.txt;*.cookies)|*.txt;*.cookies|所有文件 (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
                RestoreDirectory = true,
            };

            var current = PlayerSettings.EffectiveCookiesFile;
            var initialDirectory = current is { Length: > 0 } ? Path.GetDirectoryName(current) : PlayerSettings.DataDirectory;
            if (!string.IsNullOrWhiteSpace(initialDirectory) && Directory.Exists(initialDirectory))
            {
                dialog.InitialDirectory = initialDirectory;
            }

            if (dialog.ShowDialog(_form) == DialogResult.OK)
            {
                selected = dialog.FileName;
            }
        }

        if (_form.InvokeRequired)
        {
            _form.Invoke((Action)Show);
        }
        else
        {
            Show();
        }

        return selected;
    }

    /// <summary>往返调用演示</summary>
    public string Echo(string text)
    {
        var payload = text ?? string.Empty;
        return $"C# 宿主已收到：\"{payload}\"\n长度 {payload.Length} 字符 · 宿主 PID {Environment.ProcessId}";
    }

    /// <summary>
    /// 注册一个由宿主代理的媒体地址：传入 http(s) 地址和可选的请求头 JSON，
    /// 返回可直接当 src 用的 stream://media/&lt;id&gt;。
    /// 用它来播 http 源（prod 下 secure origin 不能直接加载），或注入 Referer 等头。
    /// </summary>
    public string RegisterStream(string url, string headersJson)
    {
        if (string.IsNullOrWhiteSpace(url))
        {
            return string.Empty;
        }

        return StreamRegistry.Register(url.Trim(), headersJson);
    }

    /// <summary>不依赖 CEF 媒体 error 事件，明确报告后台音轨读取/解码失败。</summary>
    public string GetStreamError(string url) => StreamRegistry.GetError(url);

    public void RecordPlaybackLog(string json)
    {
        if (string.IsNullOrWhiteSpace(json) || json.Length > 24000) return;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var data = doc.RootElement;
            var eventName = data.TryGetProperty("event", out var name) ? name.GetString() ?? "unknown" : "unknown";
            PlaybackLog.Write("renderer", eventName, data.TryGetProperty("data", out var details) ? details : default,
                data.TryGetProperty("level", out var level) ? level.GetString() ?? "info" : "info");
        }
        catch { }
    }

    public async Task OpenLogFolder()
    {
        await PlaybackLog.FlushAsync();
        if (string.IsNullOrEmpty(PlaybackLog.DirectoryPath)) return;
        Process.Start(new ProcessStartInfo("explorer.exe") { Arguments = $"\"{PlaybackLog.DirectoryPath}\"", UseShellExecute = true });
    }

    public string GetStreamFailure(string url) => JsonSerializer.Serialize(new
    {
        message = StreamRegistry.GetError(url), recoverable = StreamRegistry.IsRecoverable(url),
    }, JsonOptions);

    // 并发绑定不保证调用顺序。先登记再把 ID 交给页面，取消先到时后续解析也不会启动。
    public string BeginMediaRequest()
    {
        var id = Guid.NewGuid().ToString("N");
        lock (_mediaRequests) _mediaRequests.Add(id, new CancellationTokenSource());
        return id;
    }

    private CancellationToken MediaToken(string id)
    {
        if (string.IsNullOrEmpty(id)) return CancellationToken.None;
        lock (_mediaRequests)
            return _mediaRequests.TryGetValue(id, out var request) ? request.Token : new CancellationToken(true);
    }

    private void EndMediaRequest(string id)
    {
        if (string.IsNullOrEmpty(id)) return;
        lock (_mediaRequests)
            if (_mediaRequests.Remove(id, out var request)) request.Dispose();
    }

    public async Task CancelMediaRequest(string id)
    {
        CancellationTokenSource? request;
        lock (_mediaRequests)
            if (!_mediaRequests.Remove(id, out request)) return;
        using (request) await request.CancelAsync();
    }

    internal void CancelPendingMedia()
    {
        string[] pending;
        lock (_mediaRequests) pending = _mediaRequests.Keys.ToArray();
        foreach (var id in pending) _ = CancelMediaRequest(id);
    }

    /// <summary>刷新原始来源并注册新流；恢复位置由播放器持有，不写音频文件。</summary>
    public async Task<string> RecoverStream(string url, string supportedTypesJson, string requestId = "")
    {
        var token = MediaToken(requestId);
        PlaybackLog.Write("resolver", "recovery_requested", new { source = url });
        try
        {
            token.ThrowIfCancellationRequested();
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme != "stream" || uri.Host != "media"
                || !StreamRegistry.TryGet(uri.AbsolutePath.Trim('/'), out var descriptor))
                throw new InvalidOperationException("播放来源已失效，请重新选择歌曲。");
            var track = descriptor.Track;
            if (descriptor.LocalPath != null) throw new InvalidOperationException("本地文件无法加载，请检查文件是否存在。");
            var supported = AudioStreamRegistration.SupportedTypes(supportedTypesJson);
            if (track != null) track = await _sources.RecoverAsync(track, supported, token);
            token.ThrowIfCancellationRequested();
            var next = track == null ? StreamRegistry.Register(descriptor.Url, JsonSerializer.Serialize(descriptor.Headers))
                : AudioStreamRegistration.Register(track, supported).Url;
            PlaybackLog.Write("resolver", "recovery_resolved", new { previousSource = url, source = next, trackId = track?.Id });
            return JsonSerializer.Serialize(new { url = next }, JsonOptions);
        }
        catch (Exception) when (token.IsCancellationRequested)
        {
            return JsonSerializer.Serialize(new { error = "恢复已取消", recoverable = false }, JsonOptions);
        }
        catch (Exception error)
        {
            var recoverable = StreamRegistry.CanRecover(error);
            PlaybackLog.Exception("resolver", "recovery_failed", error, new { source = url, recoverable });
            return JsonSerializer.Serialize(new { error = ResolveMessage(error), recoverable }, JsonOptions);
        }
        finally { EndMediaRequest(requestId); }
    }

    /// <summary>把解析异常转成界面上能看懂的一句话；完整异常仍然写进日志。</summary>
    private static string ResolveMessage(Exception error) => error switch
    {
        TaskCanceledException => "解析超时，请检查网络后重试",
        OperationCanceledException => "解析已取消，请重试",
        HttpRequestException => "网络请求失败，请检查网络后重试",
        _ => error.Message,
    };

    /// <summary>
    /// 解析注册站点的音轨，按实际解码能力选择直接代理或实时转码；
    /// 不下载音频文件。未知站点返回明确的失败信封，不会被当成 YouTube。
    /// 返回 JSON：{ ok, bvid, title, artist, duration, streamUrl, cached, error }
    /// </summary>
    public async Task<string> ResolveMedia(string source, string url, string supportedTypesJson = "[]", string requestId = "")
    {
        var token = MediaToken(requestId);
        try
        {
            token.ThrowIfCancellationRequested();
            var supported = AudioStreamRegistration.SupportedTypes(supportedTypesJson);
            PlaybackLog.Write("resolver", $"{source}_start");
            var track = await _sources.ResolveAsync(source, url ?? string.Empty, new AudioRequest(supported), token);
            token.ThrowIfCancellationRequested();
            return SerializeResolveSuccess(track, AudioStreamRegistration.Register(track, supported));
        }
        catch (Exception) when (token.IsCancellationRequested)
        {
            return SerializeResolveFailure("解析已取消");
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("resolver", $"{source}_failed", ex);
            return SerializeResolveFailure(ResolveMessage(ex));
        }
        finally { EndMediaRequest(requestId); }
    }

    private static string SerializeResolveSuccess(RemoteAudioTrack track, (string Url, string Mode) playback) =>
        JsonSerializer.Serialize(new
        {
            ok = true,
            bvid = track.Id,
            title = track.Title,
            artist = track.Artist,
            duration = track.Duration,
            streamUrl = playback.Url,
            playbackMode = playback.Mode,
            cached = false,
            error = (string?)null,
        }, JsonOptions);

    private static string SerializeResolveFailure(string message) => JsonSerializer.Serialize(new
    {
        ok = false,
        bvid = (string?)null,
        title = (string?)null,
        artist = (string?)null,
        duration = 0d,
        streamUrl = (string?)null,
        cached = false,
        error = message,
    }, JsonOptions);

    /// <summary>
    /// 把一首歌的音频下载到设置里的下载目录（播放条「更多 → 下载这首曲子」）。
    /// 入参：站点 key、视频页地址、标题、歌手。返回 JSON：{ ok, path, fileName, bytes, directory, error }
    ///
    /// 和播放走同一条解析链路（B站 DASH 音轨 / yt-dlp 选音轨），但**不转码**：
    /// 保存的是站点给的原始音轨（m4a / webm），扩展名按 MIME 决定，文件名「歌手 - 标题」。
    /// </summary>
    public async Task<string> DownloadTrack(string source, string url, string title, string artist)
    {
        try
        {
            PlaybackLog.Write("download", "started", new { source, url });
            var track = await _sources.ResolveAsync(source, url, AudioRequest.Download);

            // 标题/歌手以界面上的为准（解析结果偶尔是英文占位，界面上显示的是搜索里那条）
            if (!string.IsNullOrWhiteSpace(title) && !string.IsNullOrWhiteSpace(artist))
            {
                track = track with { Title = title.Trim(), Artist = artist.Trim() };
            }

            var directory = PlayerSettings.EffectiveDownloadDirectory;
            var saved = await TrackDownloader.SaveAsync(track, directory);
            PlaybackLog.Write("download", "saved", new { path = saved.Path, bytes = saved.Bytes, source, trackId = track.Id });
            return JsonSerializer.Serialize(new
            {
                ok = true,
                path = saved.Path,
                fileName = saved.FileName,
                bytes = saved.Bytes,
                directory,
                error = (string?)null,
            }, JsonOptions);
        }
        catch (Exception ex)
        {
            PlaybackLog.Exception("download", "failed", ex, new { source, url });
            return SerializeDownloadFailure(ResolveMessage(ex));
        }
    }

    private static string SerializeDownloadFailure(string message) => JsonSerializer.Serialize(new
    {
        ok = false,
        path = string.Empty,
        fileName = string.Empty,
        bytes = 0L,
        directory = string.Empty,
        error = message,
    }, JsonOptions);

    /// <summary>
    /// 读取某个站点的视频信息（标题、封面、作者），不解析音轨。
    /// 返回 JSON：{ ok, item, error }
    /// </summary>
    public async Task<string> GetVideoInfo(string source, string url)
    {
        try
        {
            var item = await _sources.Get(source).GetVideoInfoAsync(url ?? string.Empty);
            return JsonSerializer.Serialize(new { ok = true, item, error = (string?)null }, JsonOptions);
        }
        catch (Exception ex)
        {
            return JsonSerializer.Serialize(new { ok = false, item = (MediaSearchItem?)null, error = ex.Message }, JsonOptions);
        }
    }

    /// <summary>
    /// 按关键词搜某个站点的视频（关键词由前端把歌名 / 作者 / 专辑拼好后传进来）。
    /// 返回 JSON：{ ok, source, keyword, items[], error }
    /// </summary>
    public async Task<string> SearchMedia(string source, string keyword, int limit)
    {
        var text = (keyword ?? string.Empty).Trim();
        try
        {
            var site = _sources.Get(source);
            if (text.Length == 0)
                return SerializeSearch(source, text, [], "请先填歌曲名（作者、专辑可以留空）。");

            var items = await site.SearchAsync(text, limit);
            return SerializeSearch(source, text, items, null);
        }
        catch (Exception ex)
        {
            return SerializeSearch(source, text, [], ex.Message);
        }
    }

    /// <summary>用系统默认浏览器打开外链（B站 / YouTube 视频页）。只放行 http/https，避免被当成启动本地程序。</summary>
    public void OpenExternalUrl(string url)
    {
        if (!TryGetWebUrl(url, out var absolute))
        {
            return;
        }

        Process.Start(new ProcessStartInfo
        {
            FileName = absolute,
            UseShellExecute = true,
        });
    }

    private static string SerializeSearch(
        string source,
        string keyword,
        IReadOnlyList<MediaSearchItem> items,
        string? error)
    {
        return JsonSerializer.Serialize(new
        {
            ok = error == null,
            source,
            keyword,
            items,
            error,
        }, JsonOptions);
    }

    private static bool TryGetWebUrl(string? raw, out string absolute)
    {
        absolute = string.Empty;
        if (string.IsNullOrWhiteSpace(raw) || !Uri.TryCreate(raw.Trim(), UriKind.Absolute, out var uri))
        {
            return false;
        }

        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
        {
            return false;
        }

        absolute = uri.AbsoluteUri;
        return true;
    }

    /// <summary>传入物理像素的窗口布局，空字符串恢复原窗口。等待 UI 线程确认后再回应前端。</summary>
    public bool SetDesktopLayout(string json)
    {
        if (_form.IsDisposed || !_form.IsHandleCreated) return false;
        return (bool)_form.Invoke(() => _form.Desktop.Apply(json));
    }

    public void DragDesktopWindow() => OnUiThread(_form.Desktop.BeginDrag);

    // 只允许在真实按住左键且位于屏幕边缘时换边。渲染器不能指定鼠标落点。
    public void WrapEditorPointer() => OnUiThread(() =>
    {
        if (!_form.ContainsFocus || (Control.MouseButtons & MouseButtons.Left) == 0) return;
        var point = Cursor.Position;
        var target = EditorPointerTarget(point, Screen.AllScreens.Select(s => s.Bounds));
        if (target != point) Cursor.Position = target;
    });

    internal static Point EditorPointerTarget(Point point, IEnumerable<Rectangle> screens)
    {
        // 相连屏幕正常穿过，遇到该行桌面的最外沿才折返。
        var row = screens.Where(r => point.Y >= r.Top && point.Y < r.Bottom).OrderBy(r => r.Left).ToArray();
        var span = row.FirstOrDefault(r => r.Contains(point));
        if (span.Width < 4) return point;
        foreach (var r in Enumerable.Reverse(row))
            if (r.Right == span.Left) span = Rectangle.Union(span, r);
        foreach (var r in row)
            if (r.Left == span.Right) span = Rectangle.Union(span, r);
        if (point.X == span.Left) return new Point(span.Right - 2, point.Y);
        if (point.X == span.Right - 1) return new Point(span.Left + 1, point.Y);
        return point;
    }

    public void Minimize()
    {
        OnUiThread(() => _form.WindowState = FormWindowState.Minimized);
    }

    public void ToggleMaximize()
    {
        OnUiThread(() =>
        {
            if (_form.Desktop.Active) return;
            _form.WindowState = _form.WindowState == FormWindowState.Maximized
                ? FormWindowState.Normal
                : FormWindowState.Maximized;
        });
    }

    public void CloseWindow()
    {
        OnUiThread(() => _form.Close());
    }

    public void OpenDevTools()
    {
        OnUiThread(() => _form.Browser.ShowDevTools());
    }

    public void SetZoomLevel(double level)
    {
        OnUiThread(() => _form.Browser.SetZoomLevel(level));
    }

    // 只在编辑器打开字体选择器时枚举，英文别名便于跨 Windows 语言搜索。
    public string ListFontFamilies()
    {
        using var fonts = new System.Drawing.Text.InstalledFontCollection();
        var families = new SortedDictionary<string, string>(StringComparer.CurrentCultureIgnoreCase);
        foreach (var family in fonts.Families)
        {
            using (family)
            {
                try
                {
                    var name = family.Name;
                    if (!name.StartsWith('@')) families[name] = family.GetName(0x0409);
                }
                catch (ArgumentException) { /* 跳过没有可用名称的字体 */ }
            }
        }
        return JsonSerializer.Serialize(families, JsonOptions);
    }

    private static string ComponentResult(Func<object?> action)
    {
        try { return JsonSerializer.Serialize(new { value = action() }, JsonOptions); }
        catch (Exception e) { return JsonSerializer.Serialize(new { error = e.Message }, JsonOptions); }
    }

    public string ListComponents() => ComponentResult(_components.List);
    public string ReadComponent(string id) => ComponentResult(() => _components.Load(id));
    public string SaveComponent(string json, string revision) =>
        ComponentResult(() => _components.Save(ComponentLibrary.Parse(json), revision));
    public string DeleteComponent(string id, string revision) => ComponentResult(() =>
    {
        _components.Delete(id, revision);
        return true;
    });

    // 路径只从本机对话框取得，组件和网页都不能指定任意读写位置。
    private string? ComponentFile(bool save) => (string?)_form.Invoke(() =>
    {
        using FileDialog dialog = save ? new SaveFileDialog { FileName = "组件", OverwritePrompt = true }
            : new OpenFileDialog { CheckFileExists = true, DereferenceLinks = false };
        dialog.Title = save ? "导出组件包" : "导入组件包";
        dialog.Filter = $"播放器组件包|*{ComponentLibrary.Extension}";
        dialog.DefaultExt = ComponentLibrary.Extension.TrimStart('.');
        dialog.RestoreDirectory = true;
        return dialog.ShowDialog(_form) == DialogResult.OK ? dialog.FileName : null;
    });

    public string ImportComponent() => ComponentResult(() =>
    {
        var path = ComponentFile(false);
        return path == null ? null : ComponentLibrary.Read(path);
    });
    public string ExportComponent(string json) => ComponentResult(() =>
    {
        var package = ComponentLibrary.Parse(json);
        var path = ComponentFile(true);
        if (path == null) return null;
        _components.Export(path, package);
        return path;
    });

    public string ListSkins(string assetKeys) => JsonSerializer.Serialize(_form.Options.Skins.Scan(assetKeys), JsonOptions);

    public string SaveSkinCss(string folder, string template, string original, string css) =>
        _form.Options.Skins.SaveCss(folder, template, original, css);

    public string SaveSkinLayout(string folder, bool create, string original, string ini) =>
        _form.Options.Skins.SaveLayout(folder, create, original, ini);

    public string SaveSkinLayoutWithImages(string folder, bool create, string original, string ini, string images) =>
        _form.Options.Skins.SaveLayout(folder, create, original, ini, images);

    public bool SetSkinPreview(bool enabled) => (bool)_form.Invoke(() => _form.SetSkinPreview(enabled));

    public void OpenSkinFolder() => OpenFolder(_form.Options.Skins.EnsureFolder());

    public void OpenUserDataFolder() => OpenFolder(_form.Options.UserDataDir);

    private void OpenFolder(string dir)
    {
        OnUiThread(() => Process.Start(new ProcessStartInfo
        {
            FileName = "explorer.exe",
            Arguments = $"\"{dir}\"",
            UseShellExecute = true,
        }));
    }

    /// <summary>CEF 的 JS 回调不在 WinForms UI 线程上，改窗口状态必须切回去</summary>
    private void OnUiThread(Action action)
    {
        if (_form.IsDisposed)
        {
            return;
        }

        if (_form.InvokeRequired)
        {
            _form.BeginInvoke(action);
        }
        else
        {
            action();
        }
    }
}
