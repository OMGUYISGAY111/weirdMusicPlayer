using System.Reflection;
using CefSharp;
using CefSharp.WinForms;
using MusicPlayer.Host;

internal static class DesktopChecks
{
    private static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
        Console.WriteLine("PASS: " + message);
    }

    internal static int Run()
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        var profile = Path.Combine(Path.GetTempPath(), "MusicPlayerDesktopCheck", Guid.NewGuid().ToString("N"));
        var options = StartupOptions.Parse(["--user-data", profile, "--web-root", Path.GetFullPath("renderer/dist")]);
        PlaybackLog.Initialize(profile);
        PlayerSettings.Initialize(profile);
        CoverCache.Initialize(profile);
        var target = WebTarget.Resolve(options);
        var settings = (CefSettings)typeof(MusicPlayer.Host.Program)
            .GetMethod("BuildSettings", BindingFlags.NonPublic | BindingFlags.Static)!.Invoke(null, [options, target])!;
        if (Cef.Initialize(settings) != true) throw new Exception("CEF 初始化失败");
        var result = 1;
        try
        {
            using var form = new MainForm(target, options) { ShowInTaskbar = false, Opacity = 0 };
            var browser = form.Browser;
            browser.ConsoleMessage += (_, e) =>
            {
                if (e.Level >= LogSeverity.Warning) Console.WriteLine(e.Message);
            };
            form.Shown += async (_, _) =>
            {
                try
                {
                    await Verify(form).WaitAsync(TimeSpan.FromSeconds(75));
                    result = 0;
                }
                catch (Exception e) { Console.Error.WriteLine(e); }
                finally { form.Close(); }
            };
            Application.Run(form);
        }
        finally { Cef.Shutdown(); PlaybackLog.Shutdown(); }
        return result;
    }

    private static async Task Verify(MainForm form)
    {
        var browser = form.Browser;
        async Task<bool> Js(string expression)
        {
            if (!browser.IsBrowserInitialized || !browser.CanExecuteJavascriptInMainFrame) return false;
            var response = await browser.EvaluateScriptAsync(expression);
            if (!response.Success) throw new Exception(response.Message);
            return response.Result is true;
        }
        async Task Wait(string expression, Func<bool>? ready = null)
        {
            for (int i = 0; i < 80; ++i)
            {
                if (await Js(expression) && (ready == null || ready())) return;
                await Task.Delay(100);
            }
            throw new Exception($"等待超时 {expression}，窗口 {form.Bounds}，桌面模式 {form.Desktop.Active}");
        }
        async Task Click(string selector)
        {
            await Wait($"!!document.querySelector('{selector}:not(:disabled)')");
            await Js($"document.querySelector('{selector}').click()");
            await Task.Delay(180);
        }
        async Task Menu(string id)
        {
            await Click(".more-btn");
            await Click($".more-panel [data-feature={id}]");
        }
        async Task CheckLayoutLocked()
        {
            var bounds = form.Bounds;
            var pinned = form.TopMost;
            await Click(".more-btn");
            await Wait("!!document.querySelector('.more-panel [data-feature=compact]')");
            var disabled = await Js("document.querySelector('.more-panel [data-feature=compact]').disabled");
            await Js("document.querySelector('.more-panel [data-feature=compact]').click()");
            await Wait("!!document.querySelector('.is-desktop .more-panel')", () => form.Desktop.Active);
            Check(disabled && form.TopMost == pinned, "桌面模式禁用布局切换，保留置顶和菜单");
            await Click(".more-btn");
            await Wait("!document.querySelector('.more-panel')", () => form.Bounds == bounds);
        }
        async Task Visible(string selector)
        {
            var result = await browser.EvaluateScriptAsync($$"""
                (() => {
                  const el = document.querySelector('{{selector}}')
                  const r = el.getBoundingClientRect()
                  const x = r.left + r.width / 2, y = r.top + r.height / 2
                  return el.contains(document.elementFromPoint(x, y))
                    ? [Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio)].join(',') : ''
                })()
                """);
            var coords = (result.Result as string)?.Split(',');
            Check(coords is { Length: 2 } && form.Region?.IsVisible(int.Parse(coords[0]), int.Parse(coords[1])) == true,
                $"窗口和页面都能命中 {selector}");
        }

        await Wait("!!document.querySelector('.queue-dock .more-btn')");
        await Wait("!!document.querySelector('.app-header .search-capsule input')");
        Check(form.Text == "音乐播放器" && await Js("location.hash === '#/search' && !!document.querySelector('.side')"),
            "默认窗口启动进入音乐搜索，显示歌单侧栏和播放条");
        var original = form.Bounds;
        var minimum = form.MinimumSize;
        await Js("window.testFrame = document.querySelector('.player-frame'); true");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        Rectangle VisibleBounds()
        {
            using var matrix = new System.Drawing.Drawing2D.Matrix();
            var visible = Rectangle.Ceiling(form.Region!.GetRegionScans(matrix).Aggregate(RectangleF.Union));
            visible.Offset(form.Location);
            return visible;
        }
        Check(form.FormBorderStyle == FormBorderStyle.None && form.Region != null && VisibleBounds().Height < original.Height,
            "桌面播放器无边框且按实际皮肤缩小");
        var collapsed = VisibleBounds();
        Check(!form.Region!.IsVisible(form.Width / 2, 1) && form.Region.IsVisible(form.Width / 2, form.Height - 20),
            "轮廓外透明，播放器主体可点击");
        await Visible(".desktop-bar .grip");
        await Visible(".mp-play");
        async Task CheckPanel(string button, string panel)
        {
            var bounds = form.Bounds;
            int resizes = 0, moves = 0;
            void Resize(object? sender, EventArgs args) => resizes++;
            void Move(object? sender, EventArgs args) => moves++;
            browser.SizeChanged += Resize;
            form.LocationChanged += Move;
            await Js("""
                window.dockSamples = new Set();
                window.sampleDock = () => {
                  dockSamples.add(Math.round(document.querySelector('.mp-play').getBoundingClientRect().top * devicePixelRatio))
                  window.sampleFrame = requestAnimationFrame(sampleDock)
                };
                sampleDock()
                """);
            try
            {
                await Click(button);
                await Visible(panel);
                await Click(button);
                await Wait("!document.querySelector('.feature-panel')");
            }
            finally
            {
                browser.SizeChanged -= Resize;
                form.LocationChanged -= Move;
                await Js("cancelAnimationFrame(sampleFrame)");
            }
            var samples = await browser.EvaluateScriptAsync("[...dockSamples].join(',')");
            Console.WriteLine($"{button} 浏览器尺寸变化 {resizes} 次，窗口移动 {moves} 次，播放键纵坐标 {samples.Result}");
            Check(resizes == 0 && moves == 0 && form.Bounds == bounds && await Js("dockSamples.size === 1"),
                $"{button} 展开收起时浏览器和播放器保持稳定");
        }
        await CheckPanel(".more-btn", ".more-panel");
        await CheckPanel(".search-btn", ".player-search");
        await Click(".desktop-bar .pin");
        await Wait("true", () => form.TopMost);
        Check(form.TopMost, "工具条可打开置顶");
        await CheckLayoutLocked();
        var area = Screen.FromControl(form).WorkingArea;
        var grip = new Point(form.Width / 2, collapsed.Top - form.Top + 14);
        form.Desktop.MoveTo(new Point(area.Left + 14, area.Top + 8), grip);
        var moved = VisibleBounds();
        Check(area.Contains(moved) && moved != collapsed, "拖动定位限制在可用工作区");
        await Click(".search-btn");
        await Wait("!!document.querySelector('.player-search')", () => VisibleBounds().Height > moved.Height);
        await Visible(".player-search .input-row > button");
        Check(area.Contains(VisibleBounds()), "顶边展开搜索面板不出屏");
        var expanded = form.Bounds;
        await Js("document.querySelector('.desktop-bar .pin svg').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
        await Click(".desktop-bar .pin");
        await Wait("true", () => !form.TopMost);
        Check(await Js("!!document.querySelector('.player-search')") && form.Bounds == expanded,
            "点击工具条不会在按下时收起面板或移动窗口");
        await Click(".desktop-bar .pin");
        await Click(".player-search .input-row > button");
        await Wait("true", () => VisibleBounds() == moved);
        Check(true, "关闭搜索后回到拖动位置");
        await Menu("library");
        await Wait("!!document.querySelector('.library-panel')", () => VisibleBounds().Height > moved.Height);
        await Click(".library-panel .side-add");
        await Click(".library-panel .side-transfer button:last-child");
        await Wait("!!document.querySelector('.export-card')");
        await Visible(".export-close");
        await Click(".export-close");
        await Click(".library-panel header button");
        Check(true, "歌单管理和嵌套导出弹窗可打开及收起");
        await Menu("settings");
        await Wait("!!document.querySelector('.settings-card')", () => VisibleBounds().Height > moved.Height);
        await Visible(".settings-close");
        await Click(".settings-card .mode-picker button:last-child");
        await Visible(".settings-close");
        await Click(".settings-close");
        await Wait("!!document.querySelector('.aqua')", () => form.Width < moved.Width && VisibleBounds().Height < moved.Height * 2);
        Check(VisibleBounds().Height != collapsed.Height && form.TopMost, "换肤时窗口宽高随皮肤变化并保留置顶");
        Check(!form.Region!.IsVisible(1, form.Height - 2), "随身听圆角裁切");
        await Visible(".aqua .more-btn");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
        Check(await Js("!!document.querySelector('.queue-controls')"), "从完整模式进入后恢复完整布局");
        Check(form.Bounds == original && form.MinimumSize == minimum && form.Region == null && !form.TopMost,
            "退出后恢复原位置、尺寸、最小尺寸和置顶状态");
        Check(await Js("window.testFrame === document.querySelector('.player-frame')"), "播放器和页面没有重建");
        form.WindowState = FormWindowState.Maximized;
        await Menu("compact");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".desktop-bar .pin");
        await CheckLayoutLocked();
        var beforeZoom = form.Width;
        browser.SetZoomLevel(0.5);
        await Wait("true", () => form.Width > beforeZoom);
        await Visible(".aqua .more-btn");
        await CheckPanel(".more-btn", ".more-panel");
        await CheckPanel(".search-btn", ".player-search");
        await Click(".queue-btn");
        await Visible(".queue-panel");
        await Click(".queue-btn");
        await Menu("desktop");
        await Wait("!!document.querySelector('.is-compact')", () => !form.Desktop.Active);
        Check(form.WindowState == FormWindowState.Maximized, "从紧凑模式进入后恢复最大化窗口与原布局");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Click(".desktop-bar [aria-label=最小化]");
        await Wait("true", () => form.WindowState == FormWindowState.Minimized);
        form.WindowState = FormWindowState.Normal;
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".desktop-bar .pin");
        await Click(".desktop-bar .pin");
        await Wait("true", () => form.TopMost);
        browser.Reload();
        await Wait("!!document.querySelector('.is-compact')", () => !form.Desktop.Active);
        Check(!form.TopMost && form.Region == null && form.WindowState == FormWindowState.Maximized,
            "刷新后清除置顶和裁切并恢复窗口");
    }
}
