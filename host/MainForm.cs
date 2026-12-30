using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using CefSharp;
using CefSharp.WinForms;

namespace MusicPlayer.Host;

internal sealed class MainForm : Form
{
    private readonly ChromiumWebBrowser _browser;
    private readonly HostApi _host;
    private FileSystemWatcher? _skinWatcher;

    public MainForm(WebTarget target, StartupOptions options, MediaSourceRegistry? sources = null)
    {
        Options = options;

        Text = options.Dev ? "音乐播放器 [dev]" : "音乐播放器";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(14, 15, 19);
        Font = new Font("Microsoft YaHei UI", 9F);

        // 屏幕小的时候别把窗口撑出屏幕
        var workArea = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
        ClientSize = new Size(
            Math.Min(1180, Math.Max(760, workArea.Width - 80)),
            Math.Min(780, Math.Max(520, workArea.Height - 80)));
        MinimumSize = new Size(720, 480);
        Desktop = new DesktopWindow(this, options.Skins);

        _browser = new ChromiumWebBrowser(target.Url, requestContext: null)
        {
            Dock = DockStyle.Fill,
        };

        // 注册给前端的 hostApi：CefSharp 154 是异步绑定，
        // 前端需先 await CefSharp.BindObjectAsync('hostApi') 才会出现 window.hostApi。
        // 方法名从 PascalCase 自动转 camelCase（GetHostInfo -> getHostInfo）。
        _host = new HostApi(this, sources);
        _browser.JavascriptObjectRepository.Register("hostApi", _host, BindingOptions.DefaultBinder);
        // 刷新、导航或开发热重载不能把新页面困在无边框小窗里。
        _browser.FrameLoadStart += (_, e) =>
        {
            if (!e.Frame.IsMain) return;
            _host.CancelPendingMedia();
            if (IsHandleCreated && !IsDisposed)
                BeginInvoke(() => { SetSkinPreview(false); Desktop.Restore(); });
        };

        // 把页面 console 输出转到调试输出，dev 下排错用
        _browser.ConsoleMessage += (_, e) =>
        {
            Debug.WriteLine($"[js:{e.Level}] {e.Message} ({e.Source}:{e.Line})");
            if (e.Level is LogSeverity.Error or LogSeverity.Warning)
                PlaybackLog.Write("renderer.console", "message", new { message = e.Message, source = e.Source, line = e.Line },
                    e.Level == LogSeverity.Error ? "error" : "warn");
        };

        Controls.Add(_browser);
        Desktop.SkinGesture += (phase, dx) =>
        {
            if (_browser.CanExecuteJavascriptInMainFrame)
                _browser.ExecuteScriptAsync($"window.dispatchEvent(new CustomEvent('desktop-skin-drag',{{detail:{{phase:'{phase}',dx:{dx}}}}}))");
        };
    }

    public StartupOptions Options { get; }
    internal DesktopWindow Desktop { get; }

    public ChromiumWebBrowser Browser => _browser;

    internal bool SetSkinPreview(bool enabled)
    {
        _skinWatcher?.Dispose();
        _skinWatcher = null;
        if (!enabled) return true;
        try
        {
            var watcher = _skinWatcher = new FileSystemWatcher(Options.Skins.EnsureFolder())
            {
                IncludeSubdirectories = true,
                SynchronizingObject = this,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite,
            };
            // 只通知页面有变动。目录、文件类型和图片内容仍由 SkinLibrary.Scan 校验。
            void Notify(object sender, EventArgs args)
            {
                if (sender == _skinWatcher && _browser.CanExecuteJavascriptInMainFrame)
                    _browser.ExecuteScriptAsync("window.dispatchEvent(new Event('skins-changed'))");
            }
            watcher.Changed += Notify;
            watcher.Created += Notify;
            watcher.Deleted += Notify;
            watcher.Renamed += Notify;
            watcher.Error += Notify;
            watcher.EnableRaisingEvents = true;
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            _skinWatcher?.Dispose();
            _skinWatcher = null;
            return false;
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        try
        {
            SetSkinPreview(false);
            _host.CancelPendingMedia();
            _browser.Dispose();
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"释放 ChromiumWebBrowser 失败: {ex}");
        }

        base.OnFormClosed(e);
    }
}
