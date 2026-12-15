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
        // 独立临时 profile。先验证只有一张图的皮肤，再更新素材、移除和恢复。
        var folder = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "小 测试")).FullName;
        var background = Path.Combine(folder, "background.png");
        var play = Path.Combine(folder, "play.png");
        using (var pixel = new Bitmap(1, 1))
        {
            pixel.SetPixel(0, 0, Color.RoyalBlue);
            pixel.Save(background, System.Drawing.Imaging.ImageFormat.Png);
        }
        await Menu("settings");
        await Click(".refresh-skins");
        const string skinPicker = ".settings-card .mode-picker[aria-label=播放器皮肤]";
        await Click(skinPicker + " button:nth-child(3)");
        await Wait("getComputedStyle(document.querySelector('.mp-player')).backgroundImage.includes('skin://images/')");
        Check(await Js("!!document.querySelector('.mp-play svg')"), "单张背景生效，未提供按钮时保留默认图标");
        File.Copy(background, play);
        var mask = Path.Combine(folder, "cover-mask.png");
        File.Copy(background, mask);
        await Click(".refresh-skins");
        await Wait("document.querySelector('.mp-play img')?.naturalWidth === 1");
        Check(await Js("getComputedStyle(document.querySelector('.mp-cover')).maskImage.includes('skin://images/')"),
            "封面遮罩按跨源图片加载");
        File.Move(mask, mask + ".bak");
        using (var replacement = new Bitmap(2, 2))
            replacement.Save(play, System.Drawing.Imaging.ImageFormat.Png);
        await Click(".refresh-skins");
        await Wait("document.querySelector('.mp-play img')?.naturalWidth === 2");
        Check(true, "覆盖同名图片后刷新使用新内容");
        Check(await Js("document.querySelector('.mp-play').disabled"), "替换播放图标后空队列仍不可播放");
        var saved = "localStorage.getItem('music-player.skin.v1')";
        await Js($"window.savedSkin = {saved}; true");
        File.WriteAllText(play, "broken");
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.mp-play svg')");
        Check(await Js("!!document.querySelector('.mp-player[data-skin-assets]')"), "损坏按钮单独回退");
        File.Move(background, background + ".bak");
        await Click(".refresh-skins");
        await Wait("!document.querySelector('.mp-player[data-skin-assets]')");
        Check(await Js($"window.savedSkin.startsWith('external:') && {saved} === window.savedSkin"), "移除皮肤不改写存档");
        File.Move(background + ".bak", background);
        await Js("""
            localStorage.setItem('music-player.queue.v1', JSON.stringify({
              version: 1, currentId: 'test', history: ['test'],
              items: [{ id: 'test', title: '重试测试', artist: '测试歌手', source: { kind: 'bilibili', url: 'https://example.invalid/' } }]
            }))
            """);
        browser.Reload();
        await Wait("!!document.querySelector('.mp-player[data-skin-assets]')");
        Check(true, "重启页面后按原偏好自动恢复外部皮肤");
        await Menu("settings");
        var ini = Path.Combine(folder, "skin.ini");
        const string palette = """
            [Colors]
            Title=#ffffff
            Artist=#ddeeff
            Icon=#ffeecc
            Accent=#ff6688
            Overlay=#000000
            OverlayOpacity=30
            """;
        File.WriteAllText(ini, palette);
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.mp-player[data-skin-accent][data-skin-assets]')");
        Check(await Js("""
            getComputedStyle(document.querySelector('.mp-title')).color === 'rgb(255, 255, 255)' &&
            getComputedStyle(document.querySelector('.mp-artist')).color === 'rgb(221, 238, 255)' &&
            getComputedStyle(document.querySelector('.mp-player .more-btn')).color === 'rgb(255, 238, 204)' &&
            getComputedStyle(document.querySelector('.mp-progress-fill')).backgroundColor === 'rgb(255, 102, 136)' &&
            getComputedStyle(document.querySelector('.mp-player')).backgroundImage.includes('0.3') &&
            !getComputedStyle(document.querySelector('.settings-card')).getPropertyValue('--mp-skin-title')
            """), "经典模板配置文字、图标、强调色和遮罩，设置窗口不受影响");
        File.WriteAllText(ini, "[Skin]\nBase=aqua\n" + palette.Replace("Opacity=30", "Opacity=0"));
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.aqua[data-skin-accent][data-skin-assets]')");
        Check(await Js("""
            getComputedStyle(document.querySelector('.readout strong')).color === 'rgb(255, 255, 255)' &&
            getComputedStyle(document.querySelector('.details span')).color === 'rgb(221, 238, 255)' &&
            getComputedStyle(document.querySelector('.meter i')).backgroundColor === 'rgb(255, 102, 136)' &&
            getComputedStyle(document.querySelector('.aqua .shell')).getPropertyValue('--mp-skin-opacity') === '0%'
            """), "随身听模板支持配色和透明遮罩");
        // 在同一皮肤 ID 上切到独立表面布局。检查原生 Region，不只看 DOM。
        const string splitLayout = """
            [Window]
            Width=430
            Height=100
            [Surface.left]
            Width=280
            Height=100
            Background=#fffdee
            Radius=14
            [Surface.right]
            X=310
            Width=120
            Height=100
            Background=#eefffa
            Radius=14
            [Play]
            X=24
            Y=26
            [More]
            X=360
            Y=32
            """;
        File.WriteAllText(ini, splitLayout);
        await Click(".refresh-skins");
        await Wait("document.querySelectorAll('.layout-player [data-desktop-surface]').length === 2");
        await Click(".settings-close");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".mp-play");
        await Visible(".more-btn");
        var gapPoint = (await browser.EvaluateScriptAsync("""
            (() => {
              const [a,b] = [...document.querySelectorAll('.layout-player [data-desktop-surface]')].map(el => el.getBoundingClientRect())
              return [Math.round((a.right+b.left)*devicePixelRatio/2),Math.round((a.top+a.bottom)*devicePixelRatio/2)].join(',')
            })()
            """)).Result.ToString()!.Split(',');
        Check(!form.Region!.IsVisible(int.Parse(gapPoint[0]), int.Parse(gapPoint[1])), "独立表面间的空隙不拦截鼠标");
        await Menu("settings");
        await Visible(".settings-close");
        File.WriteAllText(ini, "[Window]\nWidth=350\nHeight=460\n[Play]\nX=151\nY=367");
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.layout-player .layout-canvas[data-desktop-surface]')");
        await Click(".settings-close");
        await Visible(".mp-play");
        await Visible(".fallback .more-btn");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!!document.querySelector('.queue-controls')", () => !form.Desktop.Active);
        await Menu("settings");
        File.Move(ini, ini + ".bak");
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.mp-player[data-skin-assets]:not([data-skin-accent])')");
        Check(await Js("""
            getComputedStyle(document.querySelector('.mp-title')).color === getComputedStyle(document.body).color &&
            !getComputedStyle(document.querySelector('.mp-player')).getPropertyValue('--mp-skin-opacity')
            """), "移除颜色配置后恢复原有照片皮肤");
        await Click(".settings-close");
        // 模拟首次解析失败，重试停在解析中。使用真实队列、外部皮肤和窗口裁切。
        await Js("""
            window.hostApi.resolveMedia = async () => {
              window.hostApi.resolveMedia = () => new Promise(() => {})
              return JSON.stringify({ ok: false, error: '测试解析失败' })
            }
            """);
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        var idleBounds = form.Bounds;
        const string geometry = """
            ['.desktop-bar', '.mp-player'].map(s => {
              const r = document.querySelector(s).getBoundingClientRect()
              return [r.top, r.bottom]
            }).join(',')
            """;
        var idleGeometry = (await browser.EvaluateScriptAsync(geometry)).Result;
        await Click(".mp-play");
        await Wait("document.querySelector('.grip [role=alert]')?.title.includes('测试解析失败')");
        var failedGeometry = (await browser.EvaluateScriptAsync(geometry)).Result;
        var failedBounds = form.Bounds;
        await Visible(".desktop-bar .pin");
        // 等待队列自己的倒计时触发重试。
        await Wait("document.querySelector('.grip').textContent.includes('正在解析')");
        var retryGeometry = (await browser.EvaluateScriptAsync(geometry)).Result;
        Console.WriteLine($"工具条及播放器上下沿 {idleGeometry} → {failedGeometry} → {retryGeometry}，窗口高度 {idleBounds.Height} → {failedBounds.Height} → {form.Height}");
        Check(idleBounds == failedBounds && idleBounds == form.Bounds && Equals(idleGeometry, failedGeometry)
            && Equals(idleGeometry, retryGeometry), "外部皮肤解析失败和重试时工具条与播放器保持原位");
        await Visible(".desktop-bar .pin");
        Check(await Js("""
            document.querySelector('.mp-progress').ariaDisabled === 'true' &&
            ['.mp-time-group', '.mp-progress-thumb'].every(s => getComputedStyle(document.querySelector(s)).visibility === 'hidden')
            """), "解析中不显示零时长标签和拖动圆点");
        await Click(".mp-play");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!!document.querySelector('.queue-controls')", () => !form.Desktop.Active);
        await Menu("settings");
        await Click(skinPicker + " button:first-child");
        File.Move(background, background + ".bak");
        await Click(".refresh-skins");
        await Wait($"document.querySelector('{skinPicker}').childElementCount === 2");
        await Click(".settings-close");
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
        await Click(skinPicker + " button:last-child");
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
