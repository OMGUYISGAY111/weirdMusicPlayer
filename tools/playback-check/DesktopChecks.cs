using System.Diagnostics;
using System.Reflection;
using CefSharp;
using CefSharp.WinForms;
using MusicPlayer.Host;

internal static partial class DesktopChecks
{
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern nint GetWindow(nint window, uint command);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern nint SendMessage(nint window, uint message, nint wParam, nint lParam);

    private static bool IsAbove(Form upper, Form lower)
    {
        var current = lower.Handle;
        for (var i = 0; i < 128 && current != 0; i++)
        {
            current = GetWindow(current, 3 /* GW_HWNDPREV */);
            if (current == upper.Handle) return true;
        }
        return false;
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
        Console.WriteLine("PASS: " + message);
    }

    internal static int Run()
    {
        // CEF 在 Shutdown 返回后仍可能持有日志和数据库，等宿主进程退出再删除。
        var start = new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = false };
        if (Path.GetFileNameWithoutExtension(start.FileName).Equals("dotnet", StringComparison.OrdinalIgnoreCase))
            start.ArgumentList.Add(typeof(DesktopChecks).Assembly.Location);
        var profile = Directory.CreateTempSubdirectory("MusicPlayerDesktopCheck-");
        try
        {
            start.ArgumentList.Add("desktop-worker");
            start.ArgumentList.Add(profile.FullName);
            using var worker = Process.Start(start) ?? throw new InvalidOperationException("无法启动桌面测试");
            worker.WaitForExit();
            return worker.ExitCode;
        }
        finally
        {
            // CEF 子进程退出后，Windows 可能还短暂占用缓存文件。
            for (var attempt = 0; ; attempt++)
            {
                try { profile.Delete(recursive: true); break; }
                catch (DirectoryNotFoundException) { break; }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    if (attempt >= 5)
                    {
                        Console.Error.WriteLine($"桌面测试临时目录未清理：{profile.FullName}，{e.Message}");
                        break;
                    }
                    Thread.Sleep(200);
                }
            }
        }
    }

    internal static int RunWithProfile(string profile)
    {
        Velopack.VelopackApp.Build().Run();
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        var options = StartupOptions.Parse(["--user-data", profile, "--web-root", Path.GetFullPath("renderer/dist")]);
        PlaybackLog.Initialize(profile);
        PlayerSettings.Initialize(profile);
        CoverCache.Initialize(profile);
        var target = WebTarget.Resolve(options);
        var settings = (CefSettings)typeof(MusicPlayer.Host.Program)
            .GetMethod("BuildSettings", BindingFlags.NonPublic | BindingFlags.Static)!.Invoke(null, [options, target])!;
        settings.CefCommandLineArgs["mute-audio"] = "1";
        if (Cef.Initialize(settings) != true) throw new Exception("CEF 初始化失败");
        var result = 1;
        try
        {
            IMediaSource? media = Environment.GetEnvironmentVariable("MP_CHECK_PARTS") == "1" ? new MultipartSource()
                : Environment.GetEnvironmentVariable("MP_CHECK_MEDIA") == "1" ? new SlowMediaSource() : null;
            using var form = new MainForm(target, options, media == null ? null : new MediaSourceRegistry(media)) { ShowInTaskbar = false, Opacity = 0 };
            var browser = form.Browser;
            browser.ConsoleMessage += (_, e) =>
            {
                if (e.Level >= LogSeverity.Warning) Console.WriteLine(e.Message);
            };
            form.Shown += async (_, _) =>
            {
                try
                {
                    await Verify(form, media).WaitAsync(TimeSpan.FromSeconds(150));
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

    private static async Task Verify(MainForm form, IMediaSource? fixture)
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
        async Task MouseClick(string selector, int dx = 0, int dy = 0, int wheel = 0, int hold = 100, int clicks = 1)
        {
            var hit = await browser.EvaluateScriptAsync($$"""
                (() => {
                  const el = document.querySelector('{{selector}}')
                  const r = el.getBoundingClientRect()
                  const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2)
                  if (!el.contains(document.elementFromPoint(x, y))) throw new Error([el.outerHTML, x,y,document.elementFromPoint(x,y)?.outerHTML.slice(0,350),getComputedStyle(el).pointerEvents].join(' '))
                  return [x,y].join(',')
                })()
                """);
            if (hit.Result is not string point || point.Length == 0) throw new Exception($"无法命中 {selector} {hit.Message}");
            var coords = point.Split(',').Select(int.Parse).ToArray();
            var input = browser.GetBrowser().GetHost();
            input.SendMouseMoveEvent(coords[0], coords[1], false, CefEventFlags.None);
            if (wheel != 0)
            {
                input.SendMouseWheelEvent(new CefSharp.MouseEvent(coords[0], coords[1], CefEventFlags.None), 0, wheel);
                await Task.Delay(300);
                return;
            }
            for (int count = 1; count < clicks; count++)
            {
                input.SendMouseClickEvent(coords[0], coords[1], MouseButtonType.Left, false, count, CefEventFlags.LeftMouseButton);
                input.SendMouseClickEvent(coords[0], coords[1], MouseButtonType.Left, true, count, CefEventFlags.None);
            }
            input.SendMouseClickEvent(coords[0], coords[1], MouseButtonType.Left, false, clicks, CefEventFlags.LeftMouseButton);
            await Task.Delay(hold);
            if (dx != 0 || dy != 0)
            {
                input.SendMouseMoveEvent(coords[0] + dx, coords[1] + dy, false, CefEventFlags.LeftMouseButton);
                await Task.Delay(100);
            }
            input.SendMouseClickEvent(coords[0] + dx, coords[1] + dy, MouseButtonType.Left, true, clicks, CefEventFlags.None);
            await Task.Delay(180);
        }
        async Task Scale(int percent)
        {
            await Js($$"""
                (() => {
                  const slider = document.querySelector('.skin-scale input')
                  slider.value = '{{percent}}'
                  slider.dispatchEvent(new Event('input', { bubbles: true }))
                })()
                """);
            await Wait($"document.querySelector('.skin-scale output').textContent === '{percent}%'");
        }
        async Task DragEdge(string selector, bool left, int distance)
        {
            var result = await browser.EvaluateScriptAsync($$"""
                (() => {
                  const rect = document.querySelector('{{selector}}').getBoundingClientRect()
                  const x = rect.{{(left ? "left + 3" : "right - 3")}}
                  return [Math.round(x), Math.round(rect.top + rect.height / 2)].join(',')
                })()
                """);
            var point = result.Result.ToString()!.Split(',');
            int x = int.Parse(point[0]), y = int.Parse(point[1]);
            // GetHost 返回浏览器持有的同一实例，后续拖动还要复用。
            var input = browser.GetBrowser().GetHost();
            input.SendMouseMoveEvent(x, y, false, CefEventFlags.None);
            input.SendMouseClickEvent(x, y, MouseButtonType.Left, false, 1, CefEventFlags.LeftMouseButton);
            await Wait("!!document.querySelector('.queue-dock.resizing')");
            input.SendMouseMoveEvent(x + distance, y, false, CefEventFlags.LeftMouseButton);
            await Task.Delay(100);
            input.SendMouseClickEvent(x + distance, y, MouseButtonType.Left, true, 1, CefEventFlags.None);
            await Wait("!document.querySelector('.queue-dock.resizing')");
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
        async Task Visible(string selector, bool preview = false)
        {
            // DOM 更新和宿主 Region 应用跨进程进行，尺寸变化时等待两边都能命中。
            var expression = $$"""
                (() => {
                  const el = document.querySelector('{{selector}}')
                  if (!el) return ''
                  const r = el.getBoundingClientRect()
                  const x = r.left + r.width / 2, y = r.top + r.height / 2
                  const hit = document.elementFromPoint(x, y)
                  return {{(preview ? "hit?.closest('.settings-layer.desktop-preview') && getComputedStyle(hit.closest('.settings-layer')).backgroundColor === 'rgba(0, 0, 0, 0)' && document.elementsFromPoint(x,y).some(n => el.contains(n))" : "el.contains(hit)")}}
                    ? [Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio)].join(',') : ''
                })()
                """;
            for (int i = 0; i < 30; i++)
            {
                var result = await browser.EvaluateScriptAsync(expression);
                var coords = (result.Result as string)?.Split(',');
                if (coords is { Length: 2 } && form.Region?.IsVisible(int.Parse(coords[0]), int.Parse(coords[1])) == true)
                {
                    Check(true, preview ? $"浮动设置拦住对底层皮肤的点击 {selector}" : $"窗口和页面都能命中 {selector}");
                    return;
                }
                await Task.Delay(50);
            }
            throw new Exception($"窗口或页面无法命中 {selector}，窗口 {form.Bounds}");
        }

        await Wait("!!document.querySelector('.queue-dock .more-btn')");
        await Wait("!!document.querySelector('.app-header .search-capsule input')");
        Check(form.Text == "音乐播放器" && await Js("location.hash === '#/search' && !!document.querySelector('.side')"),
            "默认窗口启动进入音乐搜索，显示歌单侧栏和播放条");
        if (Environment.GetEnvironmentVariable("MP_CHECK_SONG_ORDER") == "1")
        {
            await Js("""
                const items = ['test', 'second', 'third'].map(id => ({
                  id, title: id, source: {kind:'bilibili',url:'https://example.invalid/' + id}
                }))
                const list = { id:'ppt', name:'PPT', items, mode:'sequential', currentId:'test', history:['test'] }
                localStorage.setItem('music-player.playlists.v2', JSON.stringify({ version:2, activeId:'ppt',
                  playlists:[list,{...list,id:'other',name:'另一份'}, {...list,id:'long',name:'长歌单',
                    items:Array.from({length:50}, (_,i) => ({...items[0], id:'track'+i, title:'歌曲'+i}))}] }))
                localStorage.setItem('music-player.queue.v1', JSON.stringify({ ...list, version:1, sourceListId:'ppt' }))
                """);
            browser.Reload();
            await Task.Delay(300);
            await Wait("document.querySelector('.side-name')?.textContent === 'PPT'");
            await SetUpAudio();
            await Click(".side-link");
            await Click(".playlist li:first-child button.next + button");
            await Wait("Number(document.querySelector('.queue-dock .mp-progress')?.getAttribute('aria-valuenow')) > 0");
            await Js("""
                window.queueData = () => JSON.parse(localStorage.getItem('music-player.queue.v1'))
                window.order = () => queueData().items.map(t => t.id).join(',')
                window.rowTitles = () => [...document.querySelectorAll('.playlist li strong')].map(el => el.textContent).join(',')
                window.progress = () => Number(document.querySelector('.queue-dock .mp-progress').getAttribute('aria-valuenow'))
                window.beforeDrag = progress()
                """);
            async Task SwapLastTwo(string scope)
            {
                var rows = scope + " .playlist li";
                await Wait($"document.querySelectorAll('{rows}').length === 3");
                var offset = await browser.EvaluateScriptAsync($"Math.round(document.querySelector('{rows}:last-child').getBoundingClientRect().height)");
                await MouseClick(rows + ":last-child .info", dy: -Convert.ToInt32(offset.Result));
            }
            await SwapLastTwo(".page");
            await Wait("rowTitles() === 'test,third,second' && order() === rowTitles()");
            Check(await Js("progress() >= beforeDrag && queueData().currentId === 'test' && !!document.querySelector('.mp-play[aria-label=暂停]')"),
                "拖动来源歌单立即同步队列，播放位置不回退");
            await Click(".queue-dock .mp-controls [aria-label=下一首]");
            await Wait("queueData().currentId === 'third'");
            await Click(".side-row:nth-child(2) .side-link");
            await Wait("rowTitles() === 'test,second,third'");
            await SwapLastTwo(".page");
            await Wait("rowTitles() === 'test,third,second'");
            await SwapLastTwo(".page");
            Check(await Js("rowTitles() === 'test,second,third' && order() === 'test,third,second'"),
                "顺序播放按新顺序切歌，其他歌单拖放不改当前队列");
            await Click(".side-row:nth-child(3) .side-link");
            await Wait("document.querySelectorAll('.playlist li').length === 50");
            var distance = await browser.EvaluateScriptAsync("""
                (() => {
                  const row = document.querySelector('.playlist li .info').getBoundingClientRect()
                  return Math.round(document.querySelector('.queue-dock').getBoundingClientRect().top - 12 - row.top - row.height / 2)
                })()
                """);
            await MouseClick(".playlist li:first-child .info", dy: Convert.ToInt32(distance.Result));
            Check(await Js("document.querySelector('.shell-content').scrollTop > 0 && !rowTitles().startsWith('歌曲0,')"),
                "长歌单拖到播放条上方自动滚动并完成排序");
            browser.Reload();
            await Task.Delay(300);
            await Wait("!window.order && !!document.querySelector('.side-link')");
            await Click(".side-link");
            await Wait("document.querySelector('.playlist li:nth-child(2) strong')?.textContent === 'third'");
            await Menu("library");
            await SwapLastTwo(".library-panel");
            await Wait("document.querySelector('.library-panel .playlist li:nth-child(2) strong')?.textContent === 'second'");
            Check(true, "重新载入保留顺序，歌单管理浮层可拖动排序");
            return;
        }
        async Task SeedQueue(string[]? covers = null)
        {
            await Js($$"""
                const covers = {{System.Text.Json.JsonSerializer.Serialize(covers ?? [])}}
                localStorage.setItem('music-player.queue.v1', JSON.stringify({
                  version: 1, currentId: 'test', history: ['test'], mode: 'repeat-all',
                  items: [
                    { id: 'test', cover: covers[0], title: '暮色山脊', artist: '北纬四十度', source: { kind: 'bilibili', url: 'https://example.invalid/' } },
                    { id: 'second', cover: covers[1], title: '林间晨光', artist: '北纬四十度', source: { kind: 'bilibili', url: 'https://example.invalid/second' } }
                  ]
                }))
                """);
            browser.Reload();
        }
        using var devTools = browser.GetDevToolsClient();
        if (fixture is MultipartSource parts)
        {
            async Task Search(string value)
            {
                await Js($$"""
                    (() => {
                      const input = document.querySelector('.app-header .search-capsule input')
                      input.value = '{{value}}'
                      input.dispatchEvent(new Event('input', { bubbles: true }))
                    })()
                    """);
                await Click(".app-header .search-submit");
            }
            await Search("分 P 测试");
            await Wait("!!document.querySelector('.vs-item .parts-toggle')");
            Check(parts.Lookups == 0, "关键词搜索不逐条加载分 P 详情");
            await Click(".vs-item .parts-toggle");
            const string first = ".part-row:first-child ";
            const string second = ".part-row:nth-child(2) ";
            const string partsExpanded = """
                document.querySelector('.parts-toggle')?.getAttribute('aria-expanded') === 'true' &&
                document.querySelectorAll('.part-row .vs-play').length === 2 &&
                document.querySelectorAll('.vs-item-actions').length === 2
                """;
            await Wait(partsExpanded);
            await Click(second + ".vs-add");
            await Click(".add-menu-item");
            await Wait("document.querySelector('.vs-item-title').textContent.includes('P2 · 第二段')");
            Check(await Js(partsExpanded), "直接加入 P2 后保持展开，行外无重复操作栏");
            await Click(first + ".part-title");
            await Click(second + ".vs-play");
            await Wait("!!document.querySelector('.mp-play[aria-label=暂停]')", () => parts.SelectedCid == 202);
            Check(await Js(partsExpanded), "选中 P1 时点击 P2 播放使用第二段 cid，保持展开");
            await Click(".mp-play[aria-label=暂停]");
            await Click(first + "input");
            Check(await Js("""
                document.querySelector('.check-all input').indeterminate &&
                document.querySelector('.part-row.selected') === document.querySelector('.part-row:nth-child(2)')
                """), "部分勾选不改变当前分 P");
            await Click(".check-all input");
            await Js("""
                window.libraryWrites = 0
                window.queueBeforeBatch = localStorage.getItem('music-player.queue.v1')
                const originalSet = Storage.prototype.setItem
                Storage.prototype.setItem = function (key, value) {
                  if (key === 'music-player.playlists.v2') window.libraryWrites++
                  return originalSet.call(this, key, value)
                }
                """);
            await Click(".batch-add");
            await Click(".add-menu-item");
            Check(await Js(partsExpanded) && await Js("""
                document.querySelectorAll('.part-row input:checked').length === 2 &&
                document.querySelector('.results .hint').textContent.includes('新增 1 首，已有 1 首') &&
                window.libraryWrites === 1 && window.queueBeforeBatch === localStorage.getItem('music-player.queue.v1')
                """), "全选加入已有列表只保存一次，保留勾选，跳过重复且不改队列");
            await Click(".check-all input");
            Check(await Js("document.querySelector('.batch-add').disabled && !document.querySelector('.part-row input:checked')"),
                "取消全选后禁用批量操作");
            await Click(".parts-toggle");
            await Wait("!document.querySelector('.parts-list') && !!document.querySelector('.vs-item .vs-play')");
            await Click(".parts-toggle");
            Check(parts.Lookups == 1 && await Js("""
                (() => {
                  const list = JSON.parse(localStorage.getItem('music-player.playlists.v2')).playlists[0].items
                  return list.length === 2 && list[0].source.url.endsWith('?p=2') && list[1].source.url.endsWith('?p=1')
                })()
                """), "同一 BV 两段可并存，手动收起再展开复用详情");
            await Click(".app-header .mode-button:not(.selected)");
            await Search("https://www.bilibili.com/video/BV1GJ411x7h7/?t=30&p=2");
            await Wait("document.querySelector('.vs-link-summary')?.textContent.includes('P2 · 第二段')");
            await Click(".parts-toggle");
            await Wait(partsExpanded);
            await Click(second + "input");
            await Click(first + "input");
            await Capture("parts-actions", ".vs-panel");
            await Click(".batch-add");
            await Click(".add-menu-new");
            Check(await Js(partsExpanded) && await Js("""
                (() => {
                  const library = JSON.parse(localStorage.getItem('music-player.playlists.v2'))
                  const items = library.playlists[1]?.items
                  return library.playlists.length === 2 && items?.length === 2 &&
                    items[0].source.url.endsWith('?t=30&p=1') && items[1].source.url.endsWith('?t=30&p=2') &&
                    items[0].title.includes('第一段') && items[1].title.includes('第二段') &&
                    document.querySelector('.vs-link-summary').textContent.includes('P2 · 第二段') &&
                    library.activeId === library.playlists[0].id && window.libraryWrites === 2
                })()
                """), "倒序勾选后一次新建一个歌单，按原顺序加入并保留链接参数、当前歌单和分 P");
            await Click(".batch-add");
            await Click(".add-menu-item:nth-of-type(2)");
            Check(await Js("window.libraryWrites === 2 && document.querySelector('.results .hint').textContent.includes('新增 0 首，已有 2 首')"),
                "重复提交不增加曲目或重复写入");
            await Js("window.hostApi.openExternalUrl = async url => { window.openedPart = url }");
            await Click(first + ".vs-open");
            Check(parts.Lookups == 2 && await Js(partsExpanded) && await Js("""
                window.openedPart?.endsWith('?t=30&p=1') &&
                document.querySelector('.vs-panel .vs-state').textContent.includes('?t=30&p=1')
                """), "链接默认 P2，打开 P1 保留其他参数及展开状态");
            await Js("""
                const list = document.querySelector('.parts-list')
                list.style.width = '235px'
                list.style.maxHeight = '95px'
                list.scrollTop = list.scrollHeight
                window.partsScroll = list.scrollTop
                """);
            await Click(second + ".part-title");
            Check(await Js("""
                (() => {
                  const list = document.querySelector('.parts-list')
                  return list.scrollWidth <= list.clientWidth && window.partsScroll > 0 && list.scrollTop === window.partsScroll
                })()
                """), "窄面板换行，选择标题不会收起或重置滚动位置");
            await Click(first + ".vs-play");
            await Wait("true", () => parts.SelectedCid == 101);
            await Click(".mp-play[aria-label=暂停]");
            Check(await Js(partsExpanded), "链接模式逐行播放后分 P 仍展开");
            return;
        }
        if (fixture is SlowMediaSource media)
        {
            await SeedQueue();
            await Wait("!!document.querySelector('.mp-play:enabled')");
            await Click(".mp-play");
            var pending = media.Pending;
            await Wait("true", () => pending.ContainsKey("first"));
            Check(await Js("document.querySelector('.mp-progress')?.getAttribute('aria-disabled') === 'true'"),
                "解析期间禁用播放进度");
            await Js($$"""
                const api = window.hostApi, site = '{{media.Key}}'
                Promise.all([
                  api.searchMedia(site, 'slow', 1), api.getVideoInfo(site, 'info'), api.downloadTrack(site, 'download', '', '')
                ]).then(rows => window.completed = rows.map(raw => JSON.parse(raw).ok).join(','))
                // EvaluateScriptAsync 会等待最后一个表达式返回的 Promise，恢复必须留在后台。
                void api.beginMediaRequest().then(async id => {
                  await api.cancelMediaRequest(id)
                  const resolve = async key => JSON.parse(await api.resolveMedia(site, 'quick', '["audio/mpeg"]', key))
                  window.earlyCancel = !(await resolve(id)).ok
                  const result = await resolve(await api.beginMediaRequest())
                  window.recoveryId = await api.beginMediaRequest()
                  window.recovered = JSON.parse(await api.recoverStream(result.streamUrl, '[]', window.recoveryId))
                })
                """);
            await Wait("window.earlyCancel", () => pending.Count == 5);
            await Js("""
                const start = performance.now()
                window.hostApi.dragDesktopWindow().then(() => window.dragMs = performance.now() - start)
                void window.hostApi.searchMedia(site, 'test', 1).then(raw => window.searchDone = JSON.parse(raw).ok)
                """);
            await Wait("window.dragMs >= 0 && window.searchDone");
            var elapsed = (await browser.EvaluateScriptAsync("Math.round(window.dragMs)")).Result;
            Check(!pending["first"].IsCancellationRequested, $"五个慢请求等待中，搜索已返回，拖窗请求往返 {elapsed} ms");
            await Menu("settings");
            await Click(".skin-carousel .next");
            await Wait("!!document.querySelector('.queue-dock .aqua')");
            await Click(".settings-close");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            var pinned = form.TopMost;
            await Click(".desktop-bar .pin");
            await Wait("true", () => form.TopMost != pinned);
            await Click(".desktop-bar [aria-label=皮肤缩放]");
            await Wait("!!document.querySelector('#desktop-skin-scale')");
            await Js("""
                const slider = document.querySelector('#desktop-skin-scale')
                slider.value = '75'
                slider.dispatchEvent(new Event('input', { bubbles:true }))
                """);
            await Wait("getComputedStyle(document.querySelector('.queue-dock .aqua')).zoom === '0.75'");
            await Click("[aria-label=关闭皮肤缩放]");
            await Click(".mp-controls [aria-label=下一首]");
            await Wait("document.querySelector('.queue-dock').textContent.includes('林间晨光')", () => pending.ContainsKey("second"));
            await Wait("true", () => pending["first"].IsCancellationRequested);
            await Click(".mp-play[aria-label=暂停]");
            await Wait("!!document.querySelector('.mp-play[aria-label=播放]')", () => pending["second"].IsCancellationRequested);
            Check(!pending["recovery"].IsCancellationRequested && await Js("!window.completed"),
                "换肤、置顶、缩放、切歌和暂停生效，仅取消两次队列解析");
            await Js("window.hostApi.cancelMediaRequest(window.recoveryId)");
            await Wait("window.recovered?.recoverable === false", () => pending["recovery"].IsCancellationRequested);
            await Click(".desktop-bar [aria-label=最小化]");
            await Wait("true", () => form.WindowState == FormWindowState.Minimized);
            media.Release.SetResult();
            await Wait("window.completed === 'true,true,false'");
            Check(true, "恢复独立取消，最小化生效，搜索、视频信息和下载超时分别返回");
            return;
        }
        // 独立临时 profile。先验证只有一张图的皮肤，再更新素材、移除和恢复。
        var folder = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "小 测试")).FullName;
        var background = Path.Combine(folder, "background.png");
        var play = Path.Combine(folder, "play.png");
        static void WritePng(string path, int width, int height, Color color)
        {
            using var image = new Bitmap(width, height);
            using (var g = Graphics.FromImage(image)) g.Clear(color);
            image.Save(path, System.Drawing.Imaging.ImageFormat.Png);
        }
        WritePng(background, 1, 1, Color.RoyalBlue);
        await Menu("settings");
        await Click(".refresh-skins");
        const string skinPicker = ".skin-carousel select";
        async Task PickSkin(string name)
        {
            var label = System.Text.Json.JsonSerializer.Serialize(name);
            await Wait($"[...document.querySelector('{skinPicker}').options].some(o => o.text === {label})");
            await Js($$"""
                (() => {
                  const picker = document.querySelector('{{skinPicker}}')
                  picker.selectedIndex = [...picker.options].findIndex(o => o.text === {{label}})
                  picker.dispatchEvent(new Event('change', { bubbles: true }))
                })()
                """);
            await Wait($"document.querySelector('.skin-card .choose[aria-pressed=true]')?.title === {label}");
        }
        Task SetUpInputs() => Js("""
            window.inputValue = (selector, value, type = 'input') => {
              const el = document.querySelector(selector)
              el.value = value
              el.dispatchEvent(new Event(type, {bubbles:true}))
            }
            """);
        void CheckAssetPaths()
        {
            var library = new SkinLibrary(Path.Combine(folder, "独立素材测试"));
            library.Scan("art-1");
            var data = "data:image/png;base64," + Convert.ToBase64String(File.ReadAllBytes(background));
            string Edit(string key, string original = "") =>
                System.Text.Json.JsonSerializer.Serialize(new[] { new { Key = key, Original = original, Data = data } });
            const string key = "assets/knob/指针";
            const string ini = "[Window]\nWidth=620\nHeight=200\n[Play]\n[Image.hand]\nSource=assets/knob/指针.png";
            Check(library.SaveLayout("素材", true, "", ini, Edit(key)) == "" &&
                library.SaveLayout("素材/variants/mini", true, "", ini, Edit(key)) == "", "新建皮肤与子皮肤均可写入分目录 PNG");
            var skin = library.Scan("art-1").Folders.Single();
            Check(skin.Assets[key] == skin.Variants.Single().Assets[key] && library.FindImage(skin.Assets[key]) != null,
                "主副皮肤各自引用素材，重复内容复用图片快照");
            Check(library.SaveLayout("素材", false, ini, ini, Edit(key)) != "" &&
                library.SaveLayout("素材", false, ini, ini, Edit(key, skin.Assets[key])) == "", "目录素材保留磁盘变更检查");
            foreach (var bad in new[] { "assets/../outside", "assets//x", "assets/./x", "assets/NUL", "assets/f:stream",
                "assets\\escape", "assets/aux/file", "assets/x.png", "C:/outside", "other/image", "assets/" + new string('a', 160) })
                Check(library.SaveLayout("素材", false, ini, ini, Edit(bad)) != "", $"拒绝非法素材名 {bad[..Math.Min(30, bad.Length)]}");
            Check(library.SaveLayout("素材", false, ini, new string('中', SkinLibrary.IniLimit / 3 + 1)) != "",
                "INI 仍按 UTF-8 字节数限制大小");
            var link = Path.Combine(library.EnsureFolder(), "素材", "assets", "link");
            try { Directory.CreateSymbolicLink(link, folder); }
            catch (Exception e) when (e is UnauthorizedAccessException or IOException)
            {
                Console.WriteLine("SKIP: 无法创建测试链接 " + e.Message);
                return;
            }
            try
            {
                Check(!library.Scan("art-1").Folders.Single().Assets.ContainsKey("assets/link/background") &&
                    library.SaveLayout("素材", false, ini, ini, Edit("assets/link/injected")) != "" &&
                    !File.Exists(Path.Combine(folder, "injected.png")), "不跟随目录链接读取或写入图片");
            }
            finally { Directory.Delete(link); }
        }
        async Task CheckComponents()
        {
            CheckAssetPaths();
            await SetUpInputs();
            await Js("""
                localStorage.setItem('music-player.component-templates', JSON.stringify([
                  {name:'旧组件',ini:'[Shape.legacy]\nWidth=12\nHeight=20\nBackground=#ffaacc'},
                  {name:'旧引用',ini:'[Image.ref]\nWidth=12\nHeight=20\nSource=art-7.png'}
                ]))
                """);
            var library = form.Options.Skins.EnsureFolder();
            var source = Directory.CreateDirectory(Path.Combine(library, "旋钮来源")).FullName;
            var target = Directory.CreateDirectory(Path.Combine(library, "旋钮目标")).FullName;
            var knob = File.ReadAllText(Path.Combine("tools", "ui-check", "component-knob.ini"))
                .Replace("art-1.png", "assets/旋钮/needle.png");
            File.WriteAllText(Path.Combine(source, "skin.ini"), knob);
            File.WriteAllText(Path.Combine(source, "skin.css"), """
                @keyframes needle { to { opacity: 0.8 } }
                [data-part="shape.base"] { rotate: 9deg; background-image: var(--mp-art-assets___x65cb_x94ae__needle) }
                [data-part="shape.hand"]:hover { animation: needle 1s }
                [data-part="play"] { rotate: 42deg }
                """);
            Directory.CreateDirectory(Path.Combine(source, "assets", "旋钮"));
            WritePng(Path.Combine(source, "assets", "旋钮", "needle.png"), 4, 45, Color.MediumSeaGreen);
            var occupied = Path.Combine(target, "art-1.png");
            WritePng(occupied, 1, 1, Color.RoyalBlue);
            for (var i = 2; i < 8; i++) File.Copy(occupied, Path.Combine(target, $"art-{i}.png"));
            var before = File.ReadAllBytes(occupied);
            var ini = Path.Combine(target, "skin.ini");
            File.WriteAllText(ini, "[Window]\nWidth=620\nHeight=200\n[Play]\n[More]\nX=560\n;" + new string('字', 6000) + "\n");
            await Click(".refresh-skins");
            await PickSkin("封装");
            await Click(".edit-layout");
            await Wait("""
                !!document.querySelector('select.add option[value="custom:旧组件"]') &&
                JSON.parse(localStorage.getItem('music-player.component-templates')).length === 1
                """);
            Check(await Js("""!!document.querySelector('select.add option[value="custom:旧引用"]')"""),
                "旧组件自动迁移，缺少原图的模板在原存档保留");
            await Click("[data-layer=\"label.sample\"]");
            await Js("""inputValue('.inspect [name=zindex]', 0, 'change')""");
            await Wait("""!!document.querySelector('.level-filter option[value="0"]')""");
            await Click("[data-layer=play]");
            await Js("""inputValue('.level-filter', 0, 'change')""");
            await Wait("""
                document.querySelectorAll('.layers .layer-row').length === 1 &&
                document.querySelector('[data-layer="window"]').ariaPressed === 'true' &&
                getComputedStyle(document.querySelector('.design [data-part=play]')).visibility === 'hidden'
                """);
            Check(await Js("""!!document.querySelector('.layers [data-layer="label.sample"]') && !document.querySelector('.layers [data-layer=play]')"""),
                "筛选层级 0 同步画布和列表，移除不匹配的选择");
            await Click("[data-layer=\"label.sample\"]");
            await Click(".typography .pick-font");
            await Wait("!!document.querySelector('.fonts[open] [data-family]')");
            await Js("""inputValue('.fonts[open] input[type=search]', 'arial')""");
            await Click(".fonts[open] [data-family=Arial]");
            await Js("""inputValue('.typography [name=fontWeight]', 600, 'change')""");
            await Js("""inputValue('.typography [name=italic]', 1, 'change')""");
            await Js("""inputValue('.typography [name=letterSpacing]', 1.5, 'change')""");
            await Js("""inputValue('.typography [name=lineHeight]', 1.6, 'change')""");
            const string textStyle = """
                (() => {
                  const text = document.querySelector('.design [data-part="label.sample"] .caption')
                  if (!text) return false
                  const style = getComputedStyle(text)
                  return style.fontFamily.includes('Arial') && style.fontWeight === '600' && style.fontStyle === 'italic' &&
                    parseFloat(style.letterSpacing) > 0 && Math.abs(parseFloat(style.lineHeight) / parseFloat(style.fontSize) - 1.6) < .01
                })()
                """;
            await Wait(textStyle);
            await Capture("layout-level-filter", ".layout-editor");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await Click(".edit-layout");
            await Wait(textStyle);
            Check(await Js("""
                document.querySelector('.level-filter').value === '' && !!document.querySelector('.layers [data-layer=play]') &&
                getComputedStyle(document.querySelector('.design [data-part=play]')).visibility === 'visible'
                """), "筛选中保存仍保留其他层级，重开默认显示全部");
            Check(File.ReadAllText(Path.Combine(source, "skin.ini")).Contains("FontFamily=Arial"),
                "读取 Windows 字体、搜索并应用，保存重开后字重、斜体、字间距和行高仍生效");
            await Click("[data-layer=\"shape.base\"]");
            await Js("""inputValue('.level-filter', 1, 'change')""");
            await Wait("document.querySelectorAll('.layers .layer-row').length === 5");
            Check(await Js("""
                document.querySelector('.layout-editor .undo').disabled && document.querySelector('.save-layout').disabled &&
                document.querySelector('[data-layer="shape.base"]').ariaPressed === 'true'
                """), "筛选不写入草稿和撤销历史，保留匹配的选择");
            await Js("""inputValue('.level-filter', '', 'change')""");
            await Js("""document.querySelector('[data-layer="shape.pad"]').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}))""");
            await Click(".layers .combine");
            await Js("""inputValue('.package [name=componentName]', '测试旋钮')""");
            await Click("[data-expose=\"shape.hand:source\"]");
            await Click("[data-expose=\"shape.pad:InputStart\"]");
            await Click(".package .pack");
            await Wait("!document.querySelector('.package[open]') || !!document.querySelector('.package [role=alert]')");
            if (await Js("!!document.querySelector('.package[open]')"))
                throw new Exception((await browser.EvaluateScriptAsync("document.querySelector('.package [role=alert]').innerText")).Result?.ToString());
            await Js("""inputValue('.instance [aria-label=起始角度]', '-95', 'change')""");
            await Click(".library-open");
            await Wait("!!document.querySelector('.component-library .preview .layout-player')");
            await Wait("""getComputedStyle(document.querySelector('.component-library .preview [data-part="shape.base"] > .visual')).rotate === '9deg'""");
            await Js("""
                window.hostApi.exportComponent = async json => { window.shared = json; return JSON.stringify({value:'demo.mpcomponent'}) }
                window.hostApi.importComponent = async () => JSON.stringify({value:window.incoming})
                """);
            await Capture("component-library", ".component-library");
            await Click(".component-library .title button");
            await Js("""inputValue('.component-library .filters select', 'star', 'change')""");
            await Wait("document.querySelectorAll('.component-library .record').length === 1");
            await Js("""inputValue('.component-library .filters select', '', 'change')""");
            await Js("""inputValue('.component-library input[type=search]', '测试旋钮')""");
            await Wait("document.querySelectorAll('.component-library .record').length === 1");
            await Js("""inputValue('.component-library input[type=search]', '')""");
            Check(true, "收藏和搜索只显示匹配项");
            await Click(".component-library .export-pack");
            await Js("""inputValue('.component-library form .filters label:last-child input', '回归测试')""");
            await Click(".component-library .save-file");
            await Wait("!!window.shared && !document.querySelector('.component-library form')");
            var shared = (string)(await browser.EvaluateScriptAsync("window.shared")).Result;
            var checkedJson = CheckComponentArchive(form.Options.UserDataDir, shared);
            await Js("window.archives = " + checkedJson + "; window.originalPack = archives.pack");
            Check(await Js("""
                originalPack.ini.includes('ComponentCss=') && originalPack.ini.includes('@keyframes needle') &&
                originalPack.ini.includes(':hover') && !originalPack.ini.includes('42deg')
                """), "导出再读取保留组件样式、悬停和关键帧，排除其他图层的 CSS");
            await Click(".component-library .export-pack");
            await Click(".component-library .from-canvas input");
            await Click(".component-library .save-file");
            await Wait("!document.querySelector('.component-library form')");
            Check(await Js("""
                !originalPack.ini.includes('InputStart=-95') && JSON.parse(shared).ini.includes('InputStart=-95') &&
                JSON.parse(shared).ini.includes('ComponentCss=')
                """), "从画布补导可带上当前实例的修改和皮肤样式，保留库中版本");
            async Task TryImport(string change)
            {
                await Js("window.incoming = structuredClone(window.originalPack); " + change);
                await Click(".component-library .import-pack");
                await Wait("document.querySelector('.component-library .columns').ariaBusy === 'false'");
            }
            foreach (var invalid in new[] {
                "incoming.pictures = {}",
                "incoming.ini += '\\nUnknownProperty=1'",
                "incoming.ini = '[Container.loop]\\nWidth=16\\nHeight=16\\nParent=loop'",
                "incoming.manifest.requires = ['not-installed']",
                "incoming.manifest.provides = ['not-provided']",
                "incoming.ini += '\\nOnClick=RunScript:demo.js'",
            })
            {
                await TryImport(invalid);
                Check(await Js("!!document.querySelector('.component-library [role=alert]') && !document.querySelector('.component-library .install')"),
                    "未写入不兼容组件 " + invalid);
            }
            await TryImport("");
            Check(await Js("!!document.querySelector('.component-library .copy') && !document.querySelector('.component-library .install')"),
                "相同版本仅允许另存副本");
            await Click(".component-library .copy");
            await Wait("""!!document.querySelector('select.add option[value="custom:测试旋钮 (2)"]')""");
            await TryImport("incoming.manifest.version = '2.0.0'");
            await Wait("document.querySelector('.component-library .install')?.innerText === '确认更新'");
            await Click(".component-library .install");
            await Wait("!document.querySelector('.component-library .install') && !document.querySelector('.component-library .import-pack').disabled");
            await TryImport("");
            await Wait("document.querySelector('.component-library .install')?.innerText === '确认降级'");
            await Capture("component-import", ".component-library");
            await Click(".component-library .install");
            await Wait("!document.querySelector('.component-library .install')");
            Check(true, "独立副本、同 ID 更新和降级都经过确认");
            await TryImport("window.incoming = archives.fresh");
            Check(await Js("""
                document.querySelector('.component-library .install')?.innerText === '导入资源库' &&
                !document.querySelector('select.add option[value="custom:机械音量旋钮"]') &&
                document.querySelector('.component-library .preview').inert
                """), "首次导入先展示不可操作的预览，确认前未写入");
            await Click(".component-library .install");
            await Wait("""!!document.querySelector('select.add option[value="custom:机械音量旋钮"]')""");
            await Js("""inputValue('.component-library .filters select', 'builtin', 'change')""");
            await Wait("document.querySelectorAll('.component-library .record').length > 1");
            var count = (int)(await browser.EvaluateScriptAsync("document.querySelectorAll('.component-library .record').length")).Result;
            for (int i = 0; i < count; i++)
            {
                await Js($"document.querySelectorAll('.component-library .record')[{i}].click()");
                await Wait("document.querySelector('.component-library .columns').ariaBusy === 'false'");
                if (await Js("!!document.querySelector('.component-library [role=alert]')"))
                    throw new Exception((await browser.EvaluateScriptAsync("document.querySelector('.component-library main h3').innerText + document.querySelector('.component-library [role=alert]').innerText")).Result.ToString());
            }
            Check(true, $"内置组件均通过严格校验和模拟预览，共 {count} 份");
            await Click(".component-library [aria-label=关闭资源库]");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await PickSkin("旋钮目标");
            await Click(".edit-layout");
            await Click(".templates summary");
            await Js("""inputValue('.templates select', '机械音量表', 'change')""");
            await Click(".templates .insert");
            await Click(".templates summary");
            const string meter = ".design [data-part=\"container.meter\"]";
            const string hub = ".design [data-part=\"shape.hub\"]";
            await Click("[data-layer=\"container.meter\"]");
            await Js($$"""
                window.meterLeft = () => document.querySelector('{{meter}}').getBoundingClientRect().left
                window.hubOffset = () => document.querySelector('{{hub}}').getBoundingClientRect().left - meterLeft()
                window.startMeter = meterLeft()
                window.startHub = hubOffset()
                """);
            await Js("""inputValue('.inspect [name=width]', 70, 'change')""");
            Check(await Js("""
                Math.abs(hubOffset() - startHub/2) < 1 &&
                document.querySelector('.inspect [name=width]').value === '70'
                """), "父层缩小一半，表盘与轴心同步缩放");
            await Click(".layout-editor .undo");
            await MouseClick(".selection [data-handle=se]", 35, 20);
            Check(await Js("""
                hubOffset() > startHub + 10 &&
                Number(document.querySelector('.inspect [name=height]').value) > 80
                """), "拖父层右下角可同时放大内部图层");
            await Click(".layout-editor .undo");
            Check(await Js("Math.abs(hubOffset() - startHub) < 1"), "整组缩放按一次撤销恢复");
            await Click(".stretch input");
            await Js("""inputValue('.inspect [name=width]', 160, 'change')""");
            Check(await Js("Math.abs(hubOffset() - startHub) < 1"), "关闭联动后只调整容器大小");
            await Click(".layout-editor .undo");
            await Click(".stretch input");
            await MouseClick(meter, 30, 12);
            Check(await Js("meterLeft() > startMeter + 20 && Math.abs(hubOffset() - startHub) < 1"),
                "选中机械音量表后从铺满容器的表盘拖动，整个仪表移动且轴心相对位置不变");
            await Click(".layout-editor .undo");
            Check(await Js("Math.abs(meterLeft() - startMeter) < 1"), "一次撤销恢复整个仪表");
            await MouseClick(hub, 1);
            Check(await Js("""!!document.querySelector('[data-layer="shape.hub"][aria-pressed=true]')"""),
                "单击时轻微抖动仍可选中轴心");
            await Js("""inputValue('.inspect [name=zindex]', 8, 'change')""");
            await Js("""inputValue('.level-filter', 8, 'change')""");
            await Wait($$"""
                document.querySelectorAll('.layers .layer-row').length === 1 &&
                getComputedStyle(document.querySelector('{{meter}}')).visibility === 'hidden' &&
                getComputedStyle(document.querySelector('{{hub}}')).visibility === 'visible'
                """);
            Check(await Js("Math.abs(hubOffset() - startHub) < 1"), "只看轴心时父层隐藏，容器局部坐标不变");
            await MouseClick(hub, 12);
            Check(await Js("Math.abs(meterLeft() - startMeter) < 1 && hubOffset() > startHub + 8"),
                "选中轴心后可单独拖动，不移动容器");
            await Click(".layout-editor .undo");
            await Click(".inspect .select-parent");
            Check(await Js("""!!document.querySelector('[data-layer="container.meter"][aria-pressed=true]')"""),
                "从轴心选回父容器");
            Check(await Js("document.querySelector('.level-filter').value === document.querySelector('.inspect [name=zindex]').value"),
                "选父层后跟随父层的层级");
            await Js("""inputValue('.level-filter', '', 'change')""");
            await Wait("""!!document.querySelector('.layers [data-layer="shape.hub"]')""");
            await Click(".layout-editor .undo");
            await Click(".layout-editor .undo");
            await Wait("""!document.querySelector('.design [data-part="container.meter"]')""");
            string[] slots = ["art-8.png", "assets/art-9.png"];
            foreach (var slot in slots)
            {
                await Js("""inputValue('select.add', 'custom:测试旋钮', 'change')""");
                await Wait($"document.querySelector('.instance .hint')?.innerText.includes('{slot}')");
            }
            await Js("""
                window.checkKnobs = (scope, enabled) => {
                  const style = key => {
                    const layer = document.querySelector(scope + ' [data-part="' + key + '"] > .visual')
                    return layer && getComputedStyle(layer)
                  }
                  return ['shape.base','shape.base-1'].every(key => {
                    const base = style(key)
                    return base && (enabled ? base.rotate === '9deg' && base.backgroundImage.startsWith('url(') : base.rotate !== '9deg')
                  }) && style('play')?.rotate !== '42deg'
                }
                """);
            await Wait("checkKnobs('.design',true)");
            const string cssToggle = ".layout-editor .bar label:has(input[type=checkbox]):last-of-type input";
            await Click(cssToggle);
            await Wait("checkKnobs('.design',false)");
            await Click(cssToggle);
            await Wait("checkKnobs('.design',true)");
            // 本机组件库只用于插入，已生成实例的默认图片不能依赖模板仍然存在。
            await Click(".templates summary");
            await Click(".templates .forget");
            await Click(".templates .remove");
            await Wait("!document.querySelector('select.add option[value=\"custom:测试旋钮\"]')");
            await Click(".instance .toggle-gallery");
            await Click(".instance .gallery [title=\"art-1.png\"]");
            await Js("""inputValue('.instance [aria-label=起始角度]', '-80', 'change')""");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            Check(before.SequenceEqual(File.ReadAllBytes(occupied)), "跨皮肤添加两个实例保留目标皮肤已有的 art-1.png");
            await Wait("checkKnobs('.queue-dock',true)");
            var savedKnobs = File.ReadAllText(ini);
            Check(savedKnobs.Contains("--mp-art-art-8") && savedKnobs.Contains("--mp-art-assets__art-9") &&
                !File.Exists(Path.Combine(target, "skin.css")), "两份组件 CSS 分别引用重命名后的图片，开关与正式播放生效，目标皮肤无需新增 CSS 文件");
            foreach (var slot in slots)
            {
                using var image = new Bitmap(Path.Combine(target, slot));
                Check(image.Size == new Size(4, 45) && image.GetPixel(1, 1).ToArgb() == Color.MediumSeaGreen.ToArgb(),
                    $"skin 协议来源图保存为独立 {slot}，尺寸和像素正确");
            }
            await Click(".edit-layout");
            async Task Inspect(string key, string slot, int angle)
            {
                await Click($"[data-layer=\"{key}\"]");
                await Wait($"document.querySelector('.instance .hint')?.innerText.includes('{slot}.png') && " +
                    $"document.querySelector('.instance [aria-label=起始角度]').value === '{angle}' && " +
                    "document.querySelector('.instance .thumbnail img')?.naturalWidth > 0");
            }
            await Inspect("container.component", "art-8", -135);
            await Inspect("container.component-1", "art-1", -80);
            await Wait("checkKnobs('.design',true)");
            await Click(".reset-component");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await Click(".edit-layout");
            await Inspect("container.component-1", "assets/art-9", -135);
            await Click(".instance .toggle-gallery");
            await Js("""inputValue('.instance [aria-label=搜索已有素材]', 'assets/')""");
            await Wait("""document.querySelectorAll('.instance .gallery button').length === 1 && !!document.querySelector('.instance .gallery [title="assets/art-9.png"]')""");
            Check(new FileInfo(ini).Length > 16384, "超过 16 KiB 的皮肤可保存并重开，图库能按目录筛选第九张图");
            Check(await Js("document.querySelector('.instance .thumbnail img')?.src.startsWith('skin://images/')") &&
                !File.ReadAllText(ini).Contains("InputStart=-80"), "删除本机模板并重开后，第二份实例仍能恢复自己的图片和默认角度，第一份保持独立");
            await Click(".layout-editor .back");
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_DELETE_ACTION") == "1")
        {
            var dir = Path.Combine(form.Options.Skins.EnsureFolder(), "动作删除");
            var mini = Directory.CreateDirectory(Path.Combine(dir, "variants", "mini")).FullName;
            const string layout = "[Window]\nWidth=460\nHeight=160\n[Play]\n[More]\nX=380\n";
            File.WriteAllText(Path.Combine(mini, "skin.ini"), layout);
            var path = Path.Combine(dir, "skin.ini");
            File.WriteAllText(path, layout + "[Label.link]\nX=100\nY=40\nText=切换\n" +
                "OnClick=ToggleMute,SwitchSkin:mini\nOnClickWhen=Playing\nOnDoubleClick=Stop\n");
            await Click(".refresh-skins");
            await PickSkin("动作删除");
            await Click(".edit-layout");
            await Click("[data-layer=\"label.link\"]");
            await Click(".interaction summary");
            const string remove = ".step:has([name=OnClick]) .remove-action";
            async Task DeleteFirst()
            {
                await Js($"document.querySelector('{remove}').scrollIntoView({{block:'center'}})");
                await Task.Delay(150);
                await MouseClick(remove);
            }
            await DeleteFirst();
            const string last = """
                document.querySelector('.interaction [name=OnClick0Value]')?.value === 'mini' &&
                document.querySelector('.interaction [name=OnClickWhen]')?.value === 'Playing'
                """;
            await Wait(last);
            Check(await Js($$"""
                (() => {
                  const button = document.querySelector('{{remove}}').getBoundingClientRect()
                  const select = document.querySelector('.interaction [name=OnClick]').getBoundingClientRect()
                  return button.left >= select.right && button.top < select.bottom && button.right <= document.querySelector('.inspect').getBoundingClientRect().right
                })()
                """), "删除第一步后保留切换子皮肤的参数和条件，删除按钮在下拉框右侧");
            await DeleteFirst();
            await Wait("!document.querySelector('.interaction [name=OnClickWhen]') && document.querySelector('.interaction [name=OnClick]').value === ''");
            await Click(".layout-editor .undo");
            await Wait(last);
            await Click(".layout-editor .redo");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            var savedActions = File.ReadAllText(path);
            Check(savedActions.Contains("OnDoubleClick=Stop"), "撤销、重做和保存后只清除单击动作与条件");
            await Click(".edit-layout");
            await Click("[data-layer=\"label.link\"]");
            await Wait("!document.querySelector('.interaction [name=OnClickWhen]') && document.querySelector('.interaction [name=OnClick]').value === '' && document.querySelector('.interaction [name=OnDoubleClick]').value === 'Stop'");
            await Click("[data-layer=play]");
            Check(await Js("document.querySelector('.interaction [name=OnClick]').disabled && !document.querySelector('.step:has([name=OnClick]) button')"),
                "固定播放操作没有删除入口");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_MULTI_MOVE") == "1")
        {
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "多选移动")).FullName;
            var path = Path.Combine(dir, "skin.ini");
            File.WriteAllText(path, """
                [Window]
                Width=600
                Height=250
                [Play]
                X=500
                Y=15
                [Shape.a]
                X=40
                Y=40
                Width=60
                Height=60
                [Container.group]
                X=200
                Y=40
                Width=120
                Height=120
                [Shape.b]
                Parent=group
                X=20
                Y=20
                Width=40
                Height=40
                """);
            await Click(".refresh-skins");
            await PickSkin("多选移动");
            await Click(".edit-layout");
            await Click("[data-layer=\"shape.a\"]");
            await Js("""
                for (const name of ['container.group','shape.b']) {
                  document.querySelector('[data-layer="' + name + '"]').dispatchEvent(new MouseEvent('click', {ctrlKey:true, bubbles:true}))
                }
                window.offsets = (root, dx, dy) => {
                  const canvas = document.querySelector(root + ' .layout-player')?.getBoundingClientRect()
                  if (!canvas?.width) return false
                  return [['shape.a',40,40],['container.group',200,40],['shape.b',220,60],['play',500,15]].every(([key,x,y]) => {
                    const el = document.querySelector(root + ' .piece[data-part="' + key + '"]')?.getBoundingClientRect()
                    return el && Math.abs((el.left-canvas.left)*600/canvas.width-x-(key==='play'?0:dx)) < .2 &&
                      Math.abs((el.top-canvas.top)*250/canvas.height-y-(key==='play'?0:dy)) < .2
                  })
                }
                """);
            const string multi = "document.querySelectorAll('.design .selection.secondary').length === 2";
            await Wait(multi + " && offsets('.design',0,0)");
            var factor = Convert.ToDouble((await browser.EvaluateScriptAsync("document.querySelector('.design').getBoundingClientRect().width / 600")).Result);
            await MouseClick(".design [data-part=\"shape.a\"]", (int)Math.Round(40 * factor), (int)Math.Round(20 * factor));
            await Wait(multi + " && offsets('.design',40,20)");
            Check(true, "从次选图层拖动，父子和同组选区位移一致，未选图层不动");
            await Js("""
                for (const shiftKey of [true, false])
                  document.querySelector('.design').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown',shiftKey,bubbles:true}))
                """);
            await Wait(multi + " && offsets('.design',40,31)");
            await Click(".layout-editor .undo");
            await Click(".layout-editor .undo");
            await Wait("offsets('.design',40,20)");
            await Click(".layout-editor .undo");
            await Wait("offsets('.design',0,0)");
            await Click(".layout-editor .redo");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor') && offsets('.queue-dock',40,20)");
            await Click(".edit-layout");
            await Wait("offsets('.design',40,20)");
            Check(true, "多选连续键盘微调，拖动可整批撤销和重做，保存后播放器和编辑器坐标一致");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_HL2") is { Length: > 0 } halfLife)
        {
            await Click(".settings-close");
            await SeedQueue();
            await Wait("!!document.querySelector('.queue-dock .mp-play:enabled')");
            await SetUpAudio();
            await SetUpInputs();
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "HL2")).FullName;
            var assetsDir = Directory.CreateDirectory(Path.Combine(dir, "assets")).FullName;
            var iniPath = Path.Combine(dir, "skin.ini");
            File.Copy(Path.Combine(halfLife, "skin.ini"), iniPath);
            File.Copy(Path.Combine(halfLife, "background.png"), Path.Combine(dir, "background.png"));
            foreach (var file in Directory.GetFiles(Path.Combine(halfLife, "assets")))
                File.Copy(file, Path.Combine(assetsDir, Path.GetFileName(file)));
            foreach (var name in new[] { "m_trans_hov", "m_logo_hov", "pause_hover" })
            {
                using var hoverImage = new Bitmap(Path.Combine(assetsDir, name + ".gif"));
                var time = System.Drawing.Imaging.FrameDimension.Time;
                Check(hoverImage.GetFrameCount(time) == 4, name + " 保留四帧悬停动画");
                for (int frame = 0; frame < 4; frame++)
                {
                    hoverImage.SelectActiveFrame(time, frame);
                    for (int y = 0; y < hoverImage.Height; y++)
                        for (int x = 0; x < hoverImage.Width; x++)
                            if (hoverImage.GetPixel(x, y) is { A: > 0, R: > 240, G: < 16, B: > 240 })
                                throw new Exception($"{name} 第 {frame} 帧 ({x},{y}) 残留洋红色键");
                }
            }
            await Js("""
                window.cues = []
                const startCue = AudioBufferSourceNode.prototype.start
                AudioBufferSourceNode.prototype.start = function(...args) {
                  cues.push(this.buffer.duration)
                  return startCue.apply(this, args)
                }
                window.hlCanvas = key => part('image.'+key)?.querySelector('canvas')
                window.opened = () => hlCanvas('center')?.width === 185 &&
                  hlCanvas('center').getContext('2d').getImageData(90,90,1,1).data[3] === 0
                """);
            await Menu("settings");
            await Click(".refresh-skins");
            await PickSkin("Half-Life 2");
            await Click(".settings-close");
            const string shutter = ".queue-dock [data-part=\"toggle.shutter\"] button";
            await Wait("!!hlCanvas('lid') && !!part('volume')?.querySelector('.mapped')");
            await Wait("opened()");
            await Capture("hl2-open", ".queue-dock .layout-canvas");
            Check(await Js("cues.length >= 3"), "三条开舱音效通过浏览器解码并启动");
            await Js("""
                window.hitHL = (x,y) => {
                  const r = document.querySelector('.queue-dock .layout-canvas').getBoundingClientRect()
                  return document.elementFromPoint(r.left+x*r.width/339,r.top+y*r.height/300)?.closest('.piece')?.dataset.part
                }
                """);
            Check(await Js("""
                hitHL(286,51) === 'play' && hitHL(256,76) === 'stop' && hitHL(252,41) === 'next' &&
                hitHL(289,87) === 'previous' && hitHL(131,287) === 'queue'
                """), "同一组图片的四块颜色分别命中播放、停止和切歌");
            async Task ClickAtHL(int x, int y)
            {
                var point = (await browser.EvaluateScriptAsync($$"""
                    (() => {
                      const r = document.querySelector('.queue-dock .layout-canvas').getBoundingClientRect()
                      return [Math.round(r.left+{{x}}*r.width/339),Math.round(r.top+{{y}}*r.height/300)].join(',')
                    })()
                    """)).Result.ToString()!.Split(',').Select(int.Parse).ToArray();
                var input = browser.GetBrowser().GetHost();
                input.SendMouseMoveEvent(point[0], point[1], false, CefEventFlags.None);
                input.SendMouseClickEvent(point[0], point[1], MouseButtonType.Left, false, 1, CefEventFlags.LeftMouseButton);
                input.SendMouseClickEvent(point[0], point[1], MouseButtonType.Left, true, 1, CefEventFlags.None);
                await Task.Delay(200);
            }
            await ClickAtHL(286, 51);
            await Wait("part('progress').querySelector('input').max === '120'");
            await ClickAtHL(84, 153);
            await ClickAtHL(203, 187);
            await Wait("part('progress').querySelector('input').valueAsNumber > 25 && part('volume').querySelector('input').valueAsNumber < 0.35");
            Check(await Js("part('volume').querySelector('canvas').width === 68 && part('progress').querySelector('canvas').width === 70"),
                "原版两条曲线可点击，播放和音量按原始帧宽绘制");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            await Wait("opened() && hlCanvas('lid').dataset.desktopFrame === '8'");
            await Task.Delay(350);
            await Capture("hl2-desktop", ".queue-dock .layout-canvas");
            var rim = await CheckSkinEdge();
            Check(!await InRegion(.03,.04) && !await InRegion(.88,.02) && await InRegion(.43,.51), "桌面开舱后透明角和机械盖移开处穿透");
            await MouseClick(shutter);
            // 按合盖动画的实际中间帧反向，避免把系统调度延迟计作动画进度。
            await Wait("part('image.lid').dataset.slide === '0' && /^[1-7]$/.test(hlCanvas('lid').dataset.desktopFrame)");
            await MouseClick(shutter);
            await Wait("part('image.lid').dataset.slide === '1'");
            await Wait("hlCanvas('lid').dataset.desktopFrame === '8' && opened()");
            await MouseClick(shutter);
            await Wait("hlCanvas('outer').getContext('2d').getImageData(96,95,1,1).data[3] > 0 && !opened()");
            await Task.Delay(900);
            await Capture("hl2-closed", ".queue-dock .layout-canvas");
            Check(await InRegion(.88,.02), "快速反向后仍可合舱，桌面点击轮廓跟随机械盖");
            Check(await CheckSkinEdge() == rim, "机械盖动画复用静态边缘窗口");
            await MouseClick(shutter);
            await Wait("opened() && hlCanvas('lid').dataset.desktopFrame === '8'");
            await Menu("desktop");
            await Wait("!document.querySelector('.desktop-bar')", () => !form.Desktop.Active);
            Check(rim.IsDisposed, "退出桌面模式释放边缘窗口");
            await Click(".queue-dock .settings-btn");
            await Click(".edit-layout");
            await Click("[data-layer=\"image.center\"]");
            await Js("""inputValue('.inspect [name=OpenDelay]', '1880', 'change')""");
            await Js("""inputValue('.inspect [name=OpenSound]', 'assets/s_trans.wav', 'change')""");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await Click(".edit-layout");
            await Click("[data-layer=\"image.center\"]");
            await Wait("document.querySelector('.inspect [name=OpenDelay]')?.value === '1880' && document.querySelector('.inspect [name=OpenSound]')?.value === 'assets/s_trans.wav'");
            Check(true, "编辑器保存并重开保留舱门时序和音效");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_INSTANCES") == "1")
        {
            await Click(".settings-close");
            await SeedQueue();
            await Wait("!!document.querySelector('.queue-dock .mp-play:enabled')");
            await SetUpAudio();
            await SetUpInputs();
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "重复控件")).FullName;
            var path = Path.Combine(dir, "skin.ini");
            WritePng(Path.Combine(dir, "queue.png"), 16, 16, Color.Blue);
            WritePng(Path.Combine(dir, "art-1.png"), 32, 32, Color.Green);
            File.WriteAllText(path, """
                [Window]
                Width=520
                Height=180
                [Play]
                X=10
                Y=12
                [Queue]
                X=80
                Y=15
                [Container.side]
                X=140
                Y=8
                Width=60
                Height=50
                [Stop]
                X=220
                Y=15
                StopSource=art-1.png
                [More]
                X=238
                Y=83
                Width=24
                Height=15
                OnClick=Stop
                [Queue.custom]
                X=238
                Y=120
                Width=24
                OnClick=ToggleMute
                [Title]
                X=272
                Y=6
                [Title.alt]
                X=272
                Y=34
                [Progress]
                X=10
                Y=85
                Width=220
                Height=15
                [Progress.alt]
                X=270
                Y=85
                Width=220
                Height=15
                ProgressTrackSource=art-1.png
                [Volume]
                X=10
                Y=120
                Width=220
                [Volume.alt]
                X=270
                Y=120
                Width=220
                VolumeTrackSource=art-1.png
                VolumeSource=art-1.png
                """);
            await Menu("settings");
            await Click(".refresh-skins");
            await PickSkin("重复控件");
            await Click(".edit-layout");
            await Click("[data-layer=\"container.side\"]");
            await Js("inputValue('.layers .add', 'queue', 'change')");
            await Wait("document.querySelectorAll('.design .queue-btn').length === 3");
            await Click(".inspect .picture .toggle-gallery");
            await Click(".inspect .picture .gallery [title=\"art-1.png\"]");
            await Js("inputValue('[aria-label=框选透明热区]', 'stop.1', 'change')");
            await Js("inputValue('.layers .add', 'stop', 'change')");
            await Wait("document.querySelector('[aria-label=框选透明热区]').value === '' && !!document.querySelector('[data-layer=\"stop.1\"]')");
            await Click(".layout-editor .undo");
            await Click("[data-layer=volume]");
            await Js("inputValue('.inspect .picture select', [...document.querySelector('.inspect .picture select').options].find(o => o.text.includes('静音 · 按下')).value, 'change')");
            await Js("inputValue('.inspect [name=showMute]', '0', 'change')");
            await Wait("document.querySelector('.inspect .picture select').selectedOptions[0]?.textContent.includes('轨道')");
            await Wait("document.querySelectorAll('.design .mp-volume button').length === 1");
            await Js("inputValue('[aria-label=框选透明热区]', 'stop.1', 'change')");
            await MouseClick(".design", 28, 25);
            await Wait("!!document.querySelector('.design [data-part=\"stop.1\"].hotspot')");
            await Click(".layout-editor .undo");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await Click(".settings-close");
            const string first = ".queue-dock [data-part=queue] .queue-btn";
            const string second = ".queue-dock [data-part=\"queue.1\"] .queue-btn";
            await Wait($"document.querySelector('{first} img')?.naturalWidth === 16 && document.querySelector('{second} img')?.naturalWidth === 32");
            Check(File.ReadAllText(path).Contains("QueueSource=art-1.png") && await Js("""
                !!document.querySelector('.queue-dock .fallback .more-btn') &&
                !!document.querySelector('.queue-dock [data-part=more] .more-btn') &&
                document.querySelector('.queue-dock [data-part=stop] img')?.naturalWidth === 32 &&
                !document.querySelector('.queue-dock [data-part=volume] button') &&
                document.querySelector('.queue-dock [data-part="volume.alt"] button img')?.naturalWidth === 32 &&
                document.querySelectorAll('.queue-dock [data-kind=title] .caption').length === 2 &&
                ['.mp-progress-track','.mp-volume-range'].every(selector => {
                  const nodes = document.querySelectorAll('.queue-dock ' + selector)
                  return nodes.length === 2 && !getComputedStyle(nodes[0]).backgroundImage.includes('skin://') &&
                    getComputedStyle(nodes[1]).backgroundImage.includes('skin://')
                })
                """), "队列图标、滑杆贴图和喇叭各自独立，新增同类热区可撤销，停止图与双标题正常渲染");
            await MouseClick(first);
            await Wait("!!document.querySelector('.queue-panel')");
            await MouseClick(second);
            await Wait($"document.querySelector('{first}').ariaExpanded === 'false' && document.querySelector('{second}').ariaExpanded === 'true' && document.querySelectorAll('.queue-panel').length === 1");
            var keys = browser.GetBrowser().GetHost();
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.RawKeyDown, WindowsKeyCode = (int)Keys.Escape });
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.KeyUp, WindowsKeyCode = (int)Keys.Escape });
            await Wait($"!document.querySelector('.queue-panel') && document.activeElement === document.querySelector('{second}')");
            await MouseClick(".queue-dock .mp-play");
            await Wait("document.querySelector('.queue-dock .mp-progress input')?.max === '120'");
            await Js("""
                inputValue('.queue-dock [data-part="progress.alt"] input', 25)
                inputValue('.queue-dock [data-part=volume] input', 0.36)
                """);
            await Wait("""
                document.querySelectorAll('.queue-dock .mp-progress input').length === 2 &&
                [...document.querySelectorAll('.queue-dock .mp-progress input')].every(el => el.valueAsNumber >= 25) &&
                document.querySelector('.queue-dock [data-part="volume.alt"] input').valueAsNumber === 0.36
                """);
            await MouseClick(".queue-dock [data-part=\"queue.custom\"] .queue-btn");
            await Wait("!document.querySelector('.queue-panel') && document.querySelector('.queue-dock .mp-volume-range').valueAsNumber === 0");
            Check(true, "重复队列入口共用面板且焦点正确，进度和音量同步，第三个入口只触发自定义动作");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_MULTI_PLAY") == "1")
        {
            await Click(".settings-close");
            await SeedQueue();
            await Wait("!!document.querySelector('.queue-dock .mp-play:enabled')");
            await SetUpAudio();
            await SetUpInputs();
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "双播放键")).FullName;
            var path = Path.Combine(dir, "skin.ini");
            File.WriteAllText(path, """
                [Window]
                Width=480
                Height=110
                [Play]
                X=20
                Y=30
                [Container.side]
                X=380
                Y=10
                Width=80
                Height=90
                """);
            await Menu("settings");
            string[] defaults = ["play", "play-hover", "play-pressed", "pause", "pause-hover", "pause-pressed"];
            for (int i = 0; i < defaults.Length; i++)
            {
                WritePng(Path.Combine(dir, defaults[i] + ".png"), 10 + i, 20, Color.Blue);
                WritePng(Path.Combine(dir, $"art-{i + 1}.png"), 30 + i, 20, Color.Green);
            }
            await Click(".refresh-skins");
            await PickSkin("双播放键");
            await Click(".edit-layout");
            await Click("[data-layer=\"container.side\"]");
            await Js("inputValue('.layers .add', 'play', 'change')");
            await Wait("document.querySelectorAll('.design .mp-play').length === 2");
            await Click("[data-layer=play]");
            await Click(".inspect .hide");
            await Click("[data-layer=\"container.side\"]");
            Check(await Js("document.querySelector('.inspect .delete-layer').disabled && !document.querySelector('.inspect .hide')"),
                "隐藏原播放键后保护最后一个播放键的父容器");
            await Click(".layout-editor .undo");
            await Click("[data-layer=\"play.1\"]");
            for (int i = 0; i < defaults.Length; i++)
            {
                await Js($"inputValue('.inspect .picture select', '{i}', 'change')");
                await Click(".inspect .picture .toggle-gallery");
                await Click($".inspect .picture .gallery [title=\"art-{i + 1}.png\"]");
                await Wait($"document.querySelector('.inspect .picture .image-row img')?.naturalWidth === {30 + i}");
            }
            await Click(".inspect .picture .restore");
            await Wait("document.querySelector('.inspect .picture .image-row img')?.naturalWidth === 15");
            await Click(".layout-editor .undo");
            await Click(".save-layout");
            const string first = ".queue-dock [data-part=play] .mp-play";
            const string second = ".queue-dock [data-part=\"container.side\"] [data-part=\"play.1\"] .mp-play";
            await Wait($"!!document.querySelector('{second}') && !document.querySelector('.layout-editor')");
            await Click(".settings-close");
            Check(File.ReadAllText(path).Contains("[play.1]") && await Js("document.querySelectorAll('.queue-dock .mp-play:enabled').length === 2"),
                "容器内新增的播放键和原播放键保存重载后均可用");
            async Task CheckImages(int offset)
            {
                foreach (var (selector, size) in new[] { (first, 10), (second, 30) })
                    await Wait($"['normal','hover','pressed'].every((state, i) => document.querySelector('{selector} .mp-art-' + state)?.naturalWidth === {size + offset} + i)");
            }
            await CheckImages(0);
            foreach (var (start, stop) in new[] { (first, second), (second, first) })
            {
                await MouseClick(start);
                await Wait("document.querySelectorAll('.queue-dock .layout-player[data-state=playing] .mp-play[aria-label=暂停]').length === 2");
                await CheckImages(3);
                await MouseClick(stop);
                await Wait("document.querySelectorAll('.queue-dock .layout-player[data-state=paused] .mp-play[aria-label=播放]').length === 2");
                await CheckImages(0);
            }
            Check(true, "两个播放键交替播放和暂停本地音频，状态同步且六张状态图各自独立");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_MORE") == "1")
        {
            await SetUpInputs();
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "双入口")).FullName;
            var path = Path.Combine(dir, "skin.ini");
            File.WriteAllText(path, """
                [Window]
                Width=480
                Height=110
                [Play]
                X=210
                Y=30
                [More]
                X=12
                Y=36
                [Container.side]
                X=400
                Y=10
                Width=76
                Height=90
                """);
            await Click(".refresh-skins");
            await PickSkin("双入口");
            await Click(".edit-layout");
            await Click("[data-layer=\"container.side\"]");
            await Js("inputValue('.layers .add', 'more', 'change')");
            await Wait("document.querySelectorAll('.design .more-btn').length === 2");
            await Click(".save-layout");
            const string leftMore = ".queue-dock [data-part=\"more\"] .more-btn";
            const string rightMore = ".queue-dock [data-part=\"container.side\"] [data-part=\"more.1\"] .more-btn";
            await Wait($"!!document.querySelector('{rightMore}') && !document.querySelector('.layout-editor')");
            Check(File.ReadAllText(path).Contains("[more.1]") && await Js("document.querySelectorAll('.queue-dock .more-btn').length === 2"),
                "已有更多按钮时可在容器内再添加，保存重载后没有额外兜底按钮");
            await Click(".settings-close");
            await MouseClick(leftMore);
            await Wait($"document.querySelector('{leftMore}').ariaExpanded === 'true'");
            await MouseClick(rightMore);
            await Wait($"document.querySelector('{rightMore}').ariaExpanded === 'true'");
            Check(await Js($"document.querySelector('{leftMore}').ariaExpanded === 'false' && document.querySelectorAll('.more-panel').length === 1 && document.querySelectorAll('.more-panel [data-feature=settings]').length === 1"),
                "两处更多按钮共用一个菜单，只有当前入口标为展开");
            var keys = browser.GetBrowser().GetHost();
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.RawKeyDown, WindowsKeyCode = (int)Keys.Escape });
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.KeyUp, WindowsKeyCode = (int)Keys.Escape });
            await Wait($"!document.querySelector('.more-panel') && document.activeElement === document.querySelector('{rightMore}')");
            await MouseClick(rightMore);
            await Click(".more-panel [data-feature=settings]");
            await Click(".edit-layout");
            await Wait("document.querySelectorAll('.design .more-btn').length === 2");
            Check(true, "Esc 回到第二个按钮，单独点击它也能打开设置并重编辑");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_LAYOUT_EXIT") == "1")
        {
            await SetUpInputs();
            var root = form.Options.Skins.EnsureFolder();
            var dir = Directory.CreateDirectory(Path.Combine(root, "退出保存")).FullName;
            var file = Path.Combine(dir, "skin.ini");
            var child = Path.Combine(Directory.CreateDirectory(Path.Combine(dir, "variants", "mini")).FullName, "skin.ini");
            const string initial = "[Window]\nWidth=400\nHeight=120\n[Play]\nX=30\nY=10\n[More]\nX=300\n";
            File.WriteAllText(file, initial);
            File.WriteAllText(child, initial);
            WritePng(Path.Combine(dir, "art-1.png"), 48, 48, Color.Green);
            await Click(".refresh-skins");
            await PickSkin("退出保存");
            await Click(".edit-layout");
            await Js("inputValue('.geometry [name=x]', 53, 'change')");
            await MouseClick(".layout-editor .back");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(file).Contains("X=53"), "返回设置自动保存布局");
            await Click(".edit-layout");
            await Wait("document.querySelector('.geometry [name=x]')?.value === '53'");
            await Js("""
                const field = document.querySelector('.geometry [name=x]')
                field.focus()
                field.select()
                document.execCommand('insertText', false, '67')
                """);
            var keyboard = browser.GetBrowser().GetHost();
            keyboard.SendKeyEvent(new KeyEvent { Type = KeyEventType.RawKeyDown, WindowsKeyCode = (int)Keys.Escape });
            keyboard.SendKeyEvent(new KeyEvent { Type = KeyEventType.KeyUp, WindowsKeyCode = (int)Keys.Escape });
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(file).Contains("X=67"), "Esc 退出时提交焦点输入框并保存");
            await Click(".edit-layout");
            await Click(".picture .toggle-gallery");
            await Click(".picture .gallery [title=\"art-1.png\"]");
            await Click(".layout-editor .back");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(file).Contains("PlaySource=art-1.png") && !File.Exists(Path.Combine(dir, "play.png")), "自动保存当前播放键图片，保留默认素材");
            await Click(".edit-layout");
            await Js("inputValue('.edit-variant', 'mini', 'change')");
            await Wait("document.querySelector('.edit-variant')?.value === 'mini'");
            await Js("inputValue('.geometry [name=x]', 88, 'change')");
            await Js("document.querySelector('.settings-layer').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(child).Contains("X=88") && File.ReadAllText(file).Contains("X=67"),
                "点遮罩退出只保存正在编辑的子皮肤");
            await Click(".edit-layout");
            await Wait("document.querySelector('.edit-variant')?.value === 'main'");
            await Js("inputValue('.geometry [name=x]', 45, 'change')");
            File.AppendAllText(file, "\n; external edit");
            await Click(".layout-editor .back");
            await Wait("document.querySelector('.layout-editor footer')?.textContent.includes('已变化')");
            Check(File.ReadAllText(file).EndsWith("; external edit") && await Js("document.querySelector('.geometry [name=x]').value === '45'"),
                "自动保存冲突保留磁盘和草稿，不切换正在播放的皮肤");
            await Click(".discard-layout");
            await Click(".layout-editor .resume");
            await Click(".discard-layout");
            await Click(".layout-editor .discard");
            await PickSkin("经典简约");
            await Click(".edit-layout");
            await Js("inputValue('.layout-editor footer input', '退出副本')");
            await Click(".layout-editor .back");
            Check(!Directory.Exists(Path.Combine(root, "退出副本")), "只看内置模板不创建副本");
            await Click(".edit-layout");
            await Js("inputValue('.layout-editor footer input', '退出副本'); inputValue('.geometry [name=x]', 411, 'change')");
            await Click(".layout-editor .back");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(Path.Combine(root, "退出副本", "skin.ini")).Contains("X=411"), "内置布局修改后退出另存副本");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_LAYER_DROP") == "1")
        {
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "图层拖放"));
            var path = Path.Combine(dir.FullName, "skin.ini");
            File.WriteAllText(path, """
                [Window]
                Width=460
                Height=200
                [Surface.base]
                X=20
                Width=420
                Height=190
                [Container.deck]
                X=60
                Y=15
                Width=220
                Height=120
                [Play]
                X=80
                Y=35
                [More]
                X=380
                Y=40
                """);
            await Click(".refresh-skins");
            await PickSkin("图层拖放");
            await Click(".edit-layout");
            await Wait("!!document.querySelector('.layers [data-layer=play]')");
            async Task MoveLayer(string key, string destination)
            {
                var delta = await browser.EvaluateScriptAsync($$"""
                    (() => {
                      const center = k => {
                        const r = document.querySelector(`.layers [data-layer="${k}"]`).getBoundingClientRect()
                        return r.top + r.height / 2
                      }
                      return Math.round(center('{{destination}}') - center('{{key}}'))
                    })()
                    """);
                await MouseClick($".layers [data-layer=\"{key}\"]", dy: Convert.ToInt32(delta.Result));
            }
            const string nestedPlay = """!!document.querySelector('.design [data-part="container.deck"] > [data-part=play]')""";
            const string nestedDeck = """!!document.querySelector('.design [data-part="surface.base"] > [data-part="container.deck"]')""";
            await Js("""
                const tree = document.querySelector('.layers')
                tree.addEventListener('pointermove', function cancel(e) {
                  if (!(e.buttons & 1)) return
                  tree.removeEventListener('pointermove', cancel)
                  requestAnimationFrame(() => {
                    window.highlighted = tree.querySelector('.destination')?.dataset.drop
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true }))
                  })
                })
                """);
            await MoveLayer("play", "container.deck");
            Check(await Js("window.highlighted === 'container.deck' && !document.querySelector('.destination') && document.querySelector('.layout-editor .undo').disabled"),
                "拖动高亮目标，Esc 取消后不写撤销记录");
            await MoveLayer("play", "container.deck");
            await Wait(nestedPlay);
            await MoveLayer("container.deck", "surface.base");
            await Wait(nestedDeck);
            await Click(".layout-editor .undo");
            Check(await Js(nestedPlay + " && !" + nestedDeck), "拖入独立表面只需一次撤销，保留内部播放键");
            await Click(".layout-editor .redo");
            await MoveLayer("play", "window");
            await Wait("document.querySelector('.inspect [name=parent]')?.value === ''");
            await Click(".layout-editor .undo");
            await Wait(nestedPlay);
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await Wait("""!!document.querySelector('.queue-dock [data-part="surface.base"] > [data-part="container.deck"] > [data-part=play] button')""");
            await Click(".edit-layout");
            await Wait(nestedPlay + " && " + nestedDeck);
            Check(File.ReadAllText(path).Contains("Parent=surface.base"), "图层可拖入容器、独立表面和根画布，保存后正式播放器和编辑器保留嵌套");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_EDIT_DRAG") == "1")
        {
            Rectangle[] screens = [new(-1280, 0, 1280, 720), new(0, 0, 1920, 1080)];
            Check(HostApi.EditorPointerTarget(new(-1280, 42), screens) == new Point(1918, 42) &&
                HostApi.EditorPointerTarget(new(1919, 42), screens) == new Point(-1279, 42) &&
                HostApi.EditorPointerTarget(new(0, 42), screens) == new Point(0, 42) &&
                HostApi.EditorPointerTarget(new(0, 800), screens) == new Point(1918, 800),
                "模拟不同高度的双屏，允许交界处通过，仅在外侧换边");
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "重叠测试"));
            var testIni = Path.Combine(dir.FullName, "skin.ini");
            File.WriteAllText(testIni, """
                [Window]
                Width=600
                Height=250
                [Play]
                X=500
                [More]
                X=560
                [Container.deck]
                X=40
                Y=30
                Width=320
                Height=160
                [Visualizer]
                Parent=deck
                X=20
                Y=20
                Width=100
                Height=80
                ZIndex=3
                [Cover]
                Parent=deck
                X=20
                Y=20
                Width=100
                Height=80
                ZIndex=4
                [Shape.peer]
                Parent=deck
                X=170
                Y=110
                Width=40
                Height=30
                """);
            await Click(".refresh-skins");
            await PickSkin("重叠测试");
            await Click(".edit-layout");
            await Wait("!!document.querySelector('.design [data-part=cover]')");
            const string occluder = ".design [data-part=cover]";
            const string activeVisualizer = "!!document.querySelector('[data-layer=visualizer][aria-pressed=true]')";
            await MouseClick(occluder);
            await MouseClick(occluder);
            Check(await Js(activeVisualizer), "同一位置连续点击选中下层音乐可视化");
            await Js("""
                window.seenGuides = false
                window.guideObserver = new MutationObserver(() => {
                  if (document.querySelector('.guide.vertical') && document.querySelector('.guide.horizontal')) window.seenGuides = true
                })
                guideObserver.observe(document.querySelector('.design'), { childList: true })
                """);
            var factor = Convert.ToDouble((await browser.EvaluateScriptAsync("document.querySelector('.design').getBoundingClientRect().width / 600")).Result);
            await MouseClick(occluder, (int)Math.Round(50 * factor), (int)Math.Round(10 * factor));
            Check(await Js("seenGuides && !document.querySelector('.guide') && document.querySelector('.inspect [name=x]').valueAsNumber === 70"),
                "叠层拖动到同级矩形边缘显示横纵对齐线，松手清除");
            await Js("guideObserver.disconnect()");
            Check(await Js(activeVisualizer + " && document.querySelector('.inspect [name=x]').valueAsNumber > 20"),
                "从封面上拖动已选可视化，保持选择");
            await Click(".layout-editor .undo");
            await Click("[data-layer=visualizer]");
            const string field = ".inspect [name=height]";
            await Js("document.querySelector('.inspect [name=height]').scrollIntoView({block:'center'})");
            await Js("""
                document.addEventListener('mousemove', function wrap(e) {
                  if (!(e.buttons & 1)) return
                  document.removeEventListener('mousemove', wrap)
                  const move = x => document.dispatchEvent(new MouseEvent('mousemove', { clientX:x, buttons:1, bubbles:true }))
                  const left = e.clientX - screen.width + 2
                  move(left)
                  move(left + 15)
                  requestAnimationFrame(() => {
                    const field = document.querySelector('.inspect [name=height]')
                    window.afterWrap = field.valueAsNumber
                    const style = getComputedStyle(field)
                    const overlay = document.querySelector('.number-cursor')
                    window.arrowDuringDrag = style.backgroundImage !== 'none' && style.cursor.startsWith(style.backgroundImage) &&
                      overlay && getComputedStyle(overlay).visibility === 'hidden'
                    document.body.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }))
                  })
                })
                """);
            await MouseClick(field, 30);
            Check(await Js("window.arrowDuringDrag && getComputedStyle(document.querySelector('.inspect [name=height]')).cursor === 'ew-resize'"),
                "横拖显示与输入框同款的原生双箭头光标，Esc 后恢复");
            Check(await Js("window.afterWrap === 95 && document.querySelector('.inspect [name=height]').valueAsNumber === 80"),
                "模拟指针换边后继续横拖不回跳，Esc 取消整次调整");
            await MouseClick(field, 30);
            await Wait("!document.querySelector('.number-cursor') && !document.pointerLockElement");
            Check(await Js("document.querySelector('.inspect [name=height]').valueAsNumber === 90"), "高度数字右拖实时调节并释放指针");
            await Click(".layout-editor .undo");
            Check(await Js("document.querySelector('.inspect [name=height]').valueAsNumber === 80"), "连续调数一次撤销");
            await Click(".layout-editor .redo");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllText(testIni).Contains("Height=90"), "数值拖动可以保存");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_FLOAT") == "1")
        {
            await Js("""
                window.settingsRect = () => document.querySelector('.settings-card').getBoundingClientRect()
                window.beforeResize = settingsRect()
                """);
            await MouseClick(".settings-card [data-resize=nw]", 70, 55);
            Check(await Js("""
                settingsRect().width < beforeResize.width - 60 && settingsRect().height < beforeResize.height - 45 &&
                Math.abs(settingsRect().right - beforeResize.right) < 1 && Math.abs(settingsRect().bottom - beforeResize.bottom) < 1
                """), "普通模式拖动左上角，固定右下角");
            await MouseClick(".settings-head", -2000, -2000);
            Check(await Js("settingsRect().left === 0 && settingsRect().top === 0"), "设置窗口不会拖出播放器");
            await MouseClick(".settings-head", clicks: 2);
            Check(await Js("settingsRect().width === beforeResize.width && settingsRect().left === beforeResize.left"),
                "双击标题栏恢复默认大小和位置");
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "高画布"));
            var height = Math.Min(4096, (int)(Convert.ToDouble((await browser.EvaluateScriptAsync("screen.availHeight")).Result) * 1.4));
            File.WriteAllText(Path.Combine(dir.FullName, "skin.ini"), $"[Window]\nWidth=720\nHeight={height}\n[Play]\n[More]\nX=620");
            await Click(".refresh-skins");
            await PickSkin("高画布");
            await Scale(54);
            await Click(".settings-close");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            await Menu("settings");
            await Visible("#skin-scale");
            await Js("""
                window.floatSize = () => ['.settings-card','.desktop .layout-player'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().height))
                window.originalSizes = floatSize()
                """);
            await Scale(62);
            await Task.Delay(350);
            Console.WriteLine((await browser.EvaluateScriptAsync("JSON.stringify([originalSizes,floatSize(),innerHeight])")).Result);
            Check(await Js("floatSize()[1] > originalSizes[1] + 10"), "高画布从 54% 放大到 62% 仍改变真实尺寸");
            Check(await Js("floatSize()[0] === originalSizes[0] && floatSize()[0] >= Math.min(innerHeight * .7, 600)"),
                "桌面设置高度独立于皮肤");
            await Visible(".settings-close");
            await Visible(".mp-play", preview: true);
            await Js("window.beforeResize = settingsRect()");
            await MouseClick(".settings-card [data-resize=se]", -130, -100);
            Check(await Js("settingsRect().width < beforeResize.width - 120 && settingsRect().height < beforeResize.height - 90"),
                "桌面模式从右下角调整设置大小");
            var originBeforeMove = form.Location;
            await Js("window.beforeMove = settingsRect()");
            await MouseClick(".settings-head", 90, 70);
            await Visible(".settings-close");
            await Visible("#skin-scale");
            Check(form.Location == originBeforeMove && await Js("""
                Math.abs(settingsRect().left - beforeMove.left - 90) < 1 &&
                Math.abs(settingsRect().top - beforeMove.top - 70) < 1 &&
                settingsRect().width === beforeMove.width &&
                document.querySelector('#skin-scale').value === '62'
                """), "桌面设置独立平移，画布原点和皮肤倍率不变");
            await Click(".settings-close");
            await Visible(".desktop-bar .grip");
            await Click(".desktop-bar [aria-label=皮肤缩放]");
            await Visible("#desktop-skin-scale");
            await Js("(() => { const r = document.querySelector('#desktop-skin-scale'); r.value=r.max; r.dispatchEvent(new Event('input',{bubbles:true})) })()");
            await Task.Delay(350);
            Check(await Js($"Math.abs(document.querySelector('.desktop .layout-player').offsetHeight - {height} * Number(document.querySelector('#desktop-skin-scale').max) / 100) <= 1"), "滑杆上限与屏幕可展示的倍率一致");
            await Click(".scale-panel [aria-label=关闭皮肤缩放]");
            await Visible(".desktop-bar .grip");
            await Click(".more-btn");
            await Visible(".more-panel [data-feature=settings]");
            await Click(".more-panel [data-feature=settings]");
            await Visible("#skin-scale");
            await PickSkin("经典简约");
            await Wait("!document.querySelector('.desktop .layout-player')");
            Check(await Js("Math.round(document.querySelector('.settings-card').getBoundingClientRect().height) === originalSizes[0]"), "换成小皮肤后设置窗口尺寸不变");
            return;
        }
        var clockwork = Environment.GetEnvironmentVariable("MP_CHECK_CLOCKWORK") == "1";
        if (clockwork || Environment.GetEnvironmentVariable("MP_CHECK_SAKURA") == "1")
        {
            await Click(".settings-close");
            await SeedQueue();
            await Wait("!!document.querySelector('.queue-dock .mp-play:not(:disabled)')");
            await SetUpAudio();
            await SetUpInputs();
            var prefix = clockwork ? "clockwork" : "sakura";
            var character = clockwork ? "image.steampunk" : "image.sakura";
            await LoadDemo(clockwork ? "发条星夜" : "樱音");
            if (clockwork)
            {
                await Menu("settings");
                const string option = ".inspect input[name=dynamicClip]";
                foreach (var before in new[] { true, false })
                {
                    await Click(".edit-layout");
                    await Click("[data-layer=\"image.steampunk\"]");
                    await Wait($"document.querySelector('{option}')?.checked === {(before ? "true" : "false")}");
                    await Click(option);
                    await Click(".save-layout");
                    await Wait("!document.querySelector('.layout-editor')");
                }
                await Click(".settings-close");
                Check(true, "布局编辑器关闭动态裁切、保存重开后再启用");
            }
            var girl = $".queue-dock [data-part=\"{character}\"]";
            await Js($"window.pet = () => part('{character}')?.querySelector('img')");
            const string still = "!!pet()?.naturalWidth && !pet().src.endsWith('.gif')";
            var dancing = "!!document.querySelector('.layout-player.is-playing') && " + (clockwork
                ? "!!part('image.steampunk')?.querySelector('canvas[data-desktop-frame]')"
                : "!!pet()?.naturalWidth && pet().src.endsWith('.gif')");
            // 原图的 (200, 47) 只在帽檐向右摆动时有色，静态合并轮廓会使这里一直不穿透。
            Task<bool> Brim() => InRegion((378 + 182 * 200d / 242) / 560, (2 + 264 * 47d / 352) / 268);
            async Task CheckBrim()
            {
                var seen = false;
                for (int i = 0; i < 120; i++)
                {
                    var inside = await Brim();
                    if (seen && !inside)
                    {
                        Check(true, "桌面帽檐伸出时命中、收回后穿透");
                        return;
                    }
                    seen |= inside;
                    await Task.Delay(35);
                }
                throw new Exception("帽檐没有随 GIF 切换命中和穿透");
            }
            await Wait(still);
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active && form.Region != null);
            await Task.Delay(400);
            async Task CheckPetRegion()
            {
                if (clockwork)
                    Check(!await InRegion(.04, .04) && !await InRegion(.64, .55) && await InRegion(.85, .21)
                        && await InRegion(.19, .63) && await InRegion(.54, .63), "人物和对话框按键在窗口内，外角和间隙穿透");
                else
                    Check(!await InRegion(.04, .08) && await InRegion(.38, .14) && await InRegion(.50, .38)
                        && await InRegion(.12, .8), "樱音桌面透明角穿透，猫耳、脸和播放键在窗口内");
            }
            // CEF 合成透明区域时可能有一个色阶的舍入差异。
            static bool PoseChanged(byte[] before, byte[] after)
            {
                using var left = new MemoryStream(before);
                using var right = new MemoryStream(after);
                using var a = new Bitmap(left);
                using var b = new Bitmap(right);
                if (a.Size != b.Size) throw new Exception("人物截图尺寸不一致");
                for (int y = 0; y < a.Height; y++)
                for (int x = 0; x < a.Width; x++)
                {
                    var p = a.GetPixel(x, y);
                    var q = b.GetPixel(x, y);
                    if (Math.Abs(p.R - q.R) > 2 || Math.Abs(p.G - q.G) > 2 || Math.Abs(p.B - q.B) > 2) return true;
                }
                return false;
            }
            await CheckPetRegion();
            if (clockwork) Check(!await Brim(), "待机人物没有合并轮廓的白边");
            await Capture(prefix + "-rest");
            await MouseClick(girl);
            await Wait(dancing);
            var firstPose = await Screenshot(girl);
            var changed = false;
            for (var i = 0; i < 8 && !changed; i++)
            {
                await Task.Delay(180);
                changed = PoseChanged(firstPose, await Screenshot(girl));
            }
            Check(changed, "点击少女播放测试音频，GIF 画面变化");
            await Capture(prefix + "-playing");
            if (clockwork)
            {
                await CheckBrim();
                // 等到第一轮结束，验证复用已缓存的轮廓时仍能正确切换。
                const string frameIndex = "Number(part('image.steampunk')?.querySelector('canvas')?.dataset.desktopFrame)";
                await Wait(frameIndex + " >= 17");
                await Wait(frameIndex + " < 5");
                await CheckBrim();
                await MouseClick(".queue-dock .mp-progress input");
                await Wait("Number(document.querySelector('.queue-dock .mp-progress input').value) >= 59");
                await MouseClick(".queue-dock [data-part=\"mute\"]");
                await Wait("!!part('label.muteon') && !part('label.mutekey')");
                await MouseClick(".queue-dock [data-part=\"mute\"]");
                await Wait("!!part('label.mutekey') && !part('label.muteon')");
                Check(await Js("!!part('label.playon') && !!part('label.sing')"), "ASCII 进度跳转、静音切换和播放提示生效");
            }
            await MouseClick(".mp-play");
            await Wait(still);
            await Task.Delay(500);
            var pausedPose = await Screenshot(girl);
            await Task.Delay(500);
            Check(await Js(still) && !PoseChanged(pausedPose, await Screenshot(girl)), "暂停后少女保持静止");
            if (clockwork) Check(!await Brim(), "暂停后恢复 PNG 裁切");
            await Click(".desktop-bar [aria-label=皮肤缩放]");
            await Scale(125);
            await Click(".scale-panel [aria-label=关闭皮肤缩放]");
            await Wait($"Math.round(document.querySelector('.layout-canvas').getBoundingClientRect().width) === {(clockwork ? 700 : 495)}");
            await Task.Delay(300);
            await CheckPetRegion();
            await MouseClick(".mp-play");
            await Wait(dancing);
            if (clockwork) await CheckBrim();
            await Task.Delay(600);
            await Capture(prefix + "-125");
            await MouseClick(girl);
            await Wait(still);
            Check(true, "播放键恢复动图，再点少女暂停");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_GIF") == "1")
        {
            // 红蓝两帧循环的 1×1 GIF。只模拟系统选文件，预览、保存、打包和重新插入走正式路径。
            const string gif = "R0lGODlhAQABAIAAAP8AAAAA/yH/C05FVFNDQVBFMi4wAwEAAAAh+QQADwAAACwAAAAAAQABAAACAkQBACH5BAAPAAAALAAAAAABAAEAAAICTAEAOw==";
            var bytes = Convert.FromBase64String(gif);
            CheckGifFiles(folder, bytes, background);
            var source = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "动图测试")).FullName;
            var target = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "动图目标")).FullName;
            File.WriteAllText(Path.Combine(target, "skin.ini"), "[Window]\nWidth=620\nHeight=200\n[Play]\n[More]\nX=550");
            WritePng(Path.Combine(target, "art-1.png"), 8, 8, Color.Green);
            var png = Path.Combine(source, "play.png");
            var path = Path.Combine(source, "art-2.gif");
            WritePng(png, 4, 4, Color.Green);
            File.WriteAllText(Path.Combine(source, "skin.ini"),
                "[Window]\nWidth=620\nHeight=200\n[Play]\nX=20\nY=20\n[More]\nX=550\n[Shape.light]\nX=120\nY=20\nWidth=64\nHeight=64\nSource=art-1.gif\n[Shape.pad]\nX=200\nY=20\nWidth=40\nHeight=40");
            File.WriteAllBytes(Path.Combine(source, "art-1.gif"), bytes);
            await SetUpInputs();
            await Click(".refresh-skins");
            await PickSkin("动图测试");
            await Click(".edit-layout");
            await Click("[data-layer=play]");
            await Js($$"""
                window.pickGif = (selector,name) => {
                  const el = document.querySelector(selector + ' input[type=file]')
                  const dt = new DataTransfer()
                  dt.items.add(new File([Uint8Array.from(atob('{{gif}}'), c => c.charCodeAt(0))], name, {type:'image/gif'}))
                  el.files = dt.files
                  el.dispatchEvent(new Event('change',{bubbles:true}))
                }
                pickGif('.inspect .picture','play.gif')
                """);
            const string button = ".design .mp-play .mp-art-normal";
            await Wait($"document.querySelector('{button}')?.src.startsWith('data:image/gif')");
            await Click(".layout-editor .undo");
            await Wait($"document.querySelector('{button}')?.naturalWidth === 4");
            await Click(".layout-editor .redo");
            await Wait($"document.querySelector('{button}')?.naturalWidth === 1");
            await Js("pickGif('.asset-import','灯.GIF')");
            await Wait("document.querySelector('.asset-import').textContent.includes('已导入 1')");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.Exists(png) && File.ReadAllBytes(path).SequenceEqual(bytes) &&
                File.ReadAllBytes(Path.Combine(source, "assets", "灯.gif")).SequenceEqual(bytes), "换图和批量导入保留原始 GIF");
            await Click(".edit-layout");
            await Wait($"document.querySelector('{button}')?.src.endsWith('.gif')");
            bool red = false, blue = false;
            for (var i = 0; i < 16 && !(red && blue); i++)
            {
                using var stream = new MemoryStream(await Screenshot(button));
                using var frame = new Bitmap(stream);
                var color = frame.GetPixel(frame.Width / 2, frame.Height / 2);
                red |= color.R > color.B + 80;
                blue |= color.B > color.R + 80;
                await Task.Delay(65);
            }
            Check(red && blue, "重开后从播放按钮实际截图中读到 GIF 红蓝两帧");
            await Click("[data-layer=\"shape.light\"]");
            await Js("""document.querySelector('[data-layer="shape.pad"]').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}))""");
            await Click(".layers .combine");
            await Js("""inputValue('.package [name=componentName]', '动图组件')""");
            await Click(".package .pack");
            await Wait("!document.querySelector('.package[open]') || !!document.querySelector('.package [role=alert]')");
            if (await Js("!!document.querySelector('.package[open]')"))
                throw new Exception((await browser.EvaluateScriptAsync("document.querySelector('.package [role=alert]').innerText")).Result?.ToString());
            var pack = Directory.GetFiles(Path.Combine(form.Options.UserDataDir, "Components"), "*.mpcomponent")
                .Select(file => ComponentLibrary.Read(file)).Single(p => p.Pictures?.ContainsKey("art-1") == true);
            Check(pack.Pictures!["art-1"] == "data:image/gif;base64," + gif, "组件归档读回完整动图");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            await PickSkin("动图目标");
            await Click(".edit-layout");
            await Wait("""!!document.querySelector('select.add option[value="custom:动图组件"]')""");
            await Js("""inputValue('select.add', 'custom:动图组件', 'change')""");
            await Wait("""!!document.querySelector('.design [data-part="shape.light"]')""");
            await Click(".save-layout");
            await Wait("!document.querySelector('.layout-editor')");
            Check(File.ReadAllBytes(Path.Combine(target, "art-2.gif")).SequenceEqual(bytes)
                && File.ReadAllText(Path.Combine(target, "skin.ini")).Contains("art-2.gif"), "组件插入重新分配 GIF 文件名和内容");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_COMPONENTS") == "1")
        {
            await CheckComponents();
            return;
        }
        string CachedCoverPath(string url)
        {
            var hash = typeof(CoverCache).GetMethod("Hash", BindingFlags.NonPublic | BindingFlags.Static)!
                .Invoke(null, [CoverCache.NormalizeSource(url)]);
            return Path.Combine(form.Options.UserDataDir, CoverCache.DirectoryName, hash + ".png");
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_THUMBNAIL") == "1")
        {
            await Click(".settings-close");
            const string red = "https://example.invalid/test-red.png", green = "https://example.invalid/test-green.png";
            WritePng(CachedCoverPath(red), 50, 50, Color.Red);
            WritePng(CachedCoverPath(green), 50, 50, Color.Lime);
            await SeedQueue([red, green]);
            await Wait("document.querySelector('.queue-dock .mp-cover img')?.naturalWidth === 50");
            await SetUpAudio();
            await Js("""
                window.draws = 0
                const draw = CanvasRenderingContext2D.prototype.drawElementImage
                CanvasRenderingContext2D.prototype.drawElementImage = function(...args) {
                  draws++
                  return draw.apply(this,args)
                }
                window.coverPixels = (channel) => {
                  const img = document.querySelector('.skin-card[data-offset="0"] img.snapshot')
                  if (!img?.naturalWidth) return 0
                  const c = document.createElement('canvas')
                  c.width = img.naturalWidth
                  c.height = img.naturalHeight
                  const ctx = c.getContext('2d')
                  ctx.drawImage(img,0,0)
                  const data = ctx.getImageData(0,0,c.width,c.height).data
                  let count = 0
                  for(let i=0;i<data.length;i+=4) if (data[i+channel]>240 && data[i+1-channel]<10 && data[i+2]<10) count++
                  return count
                }
                """);
            await Menu("settings");
            await Wait("coverPixels(0)>100 && !document.querySelector('canvas.capture')");
            await Capture("thumbnail-red", ".skin-carousel");
            Check(await Js("document.querySelectorAll('.skin-card img.snapshot').length === 3 && !document.querySelector('.thumbnail [data-state]')"),
                "三款皮肤以 PNG 显示，红色封面已绘入缩略图，绘制后释放预览组件");
            await Js("window.cachedDraws = draws");
            await Click(".settings-close");
            await Menu("settings");
            await Wait("coverPixels(0)>100");
            Check(await Js("draws === cachedDraws && !document.querySelector('canvas.capture')"), "重开设置不重绘已缓存皮肤");
            await Click(".queue-dock .mp-controls [aria-label=下一首]");
            await Wait("coverPixels(1)>100 && !document.querySelector('canvas.capture')");
            await Capture("thumbnail-green", ".skin-carousel");
            Check(await Js("coverPixels(0)===0 && draws>cachedDraws"), "预览打开时切歌，绿色封面替换红色封面");
            await Js("""
                window.currentPreview = () => [...document.querySelectorAll('.skin-card')]
                  .find(el => el.querySelector('.choose').title === '小 测试')?.querySelector('img.snapshot')?.src
                window.oldPreview = currentPreview()
                window.savedDefault = document.querySelector('.skin-card[data-offset="0"] img.snapshot').src
                """);
            WritePng(background, 24, 24, Color.Gold);
            await Click(".refresh-skins");
            await Wait("!!currentPreview() && currentPreview() !== oldPreview && !document.querySelector('canvas.capture')");
            Check(await Js("document.querySelector('.skin-card[data-offset=\"0\"] img.snapshot').src === savedDefault"),
                "修改外部皮肤素材后只更新对应缩略图");
            await Js("""
                window.toggleCss = () => [...document.querySelectorAll('.settings-check')]
                  .find(el => el.textContent.includes('自定义 CSS')).querySelector('input').click()
                window.drawsBeforeCss = draws
                toggleCss()
                """);
            await Wait("draws > drawsBeforeCss && !document.querySelector('canvas.capture') && coverPixels(1)>100");
            Check(true, "切换皮肤 CSS 后重新绘制并保留当前封面");
            // 原图大于控件。两个滑杆都应只在下方有亮色，提前截到原生滑杆或按原图裁切都会失败。
            using (var map = new Bitmap(256, 256))
            {
                using (var g = Graphics.FromImage(map)) g.FillRectangle(Brushes.Black, 0, 160, 256, 80);
                map.SetPixel(0, 0, Color.White);
                map.Save(Path.Combine(folder, "art-1.png"), System.Drawing.Imaging.ImageFormat.Png);
            }
            WritePng(background, 24, 24, Color.Black);
            File.WriteAllText(Path.Combine(folder, "skin.ini"), """
                [Window]
                Width=400
                Height=120
                [Colors]
                Accent=#00ff00
                [Play]
                X=176
                [More]
                X=176
                Y=68
                [Progress]
                X=50
                Y=10
                Width=100
                Height=100
                PositionMap=art-1.png
                [Volume]
                X=250
                Y=10
                Width=100
                Height=100
                PositionMap=art-1.png
                """);
            await Js("window.previousPreview = currentPreview()");
            await Click(".refresh-skins");
            await Wait("!!currentPreview() && currentPreview() !== previousPreview && !document.querySelector('canvas.capture')");
            Check(await Js("""
                (() => {
                  const img = [...document.querySelectorAll('.skin-card img.snapshot')].find(i => i.src === currentPreview())
                  const c = document.createElement('canvas')
                  c.width = 400
                  c.height = 120
                  const ctx = c.getContext('2d', { willReadFrequently: true })
                  ctx.drawImage(img, 0, 0, 400, 120)
                  const green = (x,y) => {
                    const [r,g,b] = ctx.getImageData(x,y,1,1).data
                    return g > 230 && r < 30 && b < 30
                  }
                  return [100,300].every(x => green(x, 90) && !green(x, 60))
                })()
                """), "缩略图保留进度和音量位置图的透明部分，并缩放到控件尺寸");
            await Js("""
                CanvasRenderingContext2D.prototype.drawElementImage = function() { throw Error('模拟不可用') }
                toggleCss()
                """);
            await Wait("document.querySelectorAll('.skin-card .thumbnail [data-state]').length === 3");
            Check(await Js("!document.querySelector('canvas.capture')"), "画布不能绘制时回退到原预览");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_CLASSROOM") == "1")
        {
            await Click(".settings-close");
            // 用临时用户目录中的缓存验证真实封面组件，不依赖网络。
            string CachedCover(string file, string lesson)
            {
                var url = "https://example.invalid/" + file;
                File.Copy(Path.Combine("examples", "skins", "我们的音乐会", "variants", lesson, file), CachedCoverPath(url));
                return url;
            }
            await SeedQueue([CachedCover("art-6.png", "06-lesson"), CachedCover("art-2.png", "02-lesson")]);
            await Wait("!!document.querySelector('.queue-dock .mp-play:not(:disabled)')");
            await SetUpAudio();
            await SetUpInputs();
            await LoadDemo("我们的音乐会");
            await Menu("compact");
            await Wait("!!document.querySelector('.queue-dock.compact')");
            async Task WaitSpeaker(string action)
            {
                await Wait($"['normal','hover','pressed'].every(state => document.querySelector('.queue-dock .mp-play[aria-label={action}] .mp-art-' + state)?.naturalWidth > 0)");
            }
            await WaitSpeaker("播放");
            await Capture("classroom-speaker", ".queue-dock .mp-play");
            await Click(".queue-dock .mp-play");
            await WaitSpeaker("暂停");
            await Capture("classroom-speaker-playing", ".queue-dock .mp-play");
            Check(true, "播放切换为暂停操作后，常态、悬停和按下仍加载黄色喇叭");
            await Wait("!!document.querySelector('.layout-player.is-playing')");
            await Js("""
                window.lessonTime = () => Number(getComputedStyle(part('play')).getPropertyValue('--mp-current-time'))
                """);
            async Task WaitTrack(bool first)
            {
                var title = first ? "暮色山脊" : "林间晨光";
                var cover = first ? "art-6.png" : "art-2.png";
                await Wait($$"""
                    (() => {
                      const img = document.querySelector('.queue-dock .mp-cover img')
                      return part('title')?.textContent.trim() === '{{title}}' &&
                        img?.currentSrc.includes('{{cover}}') && img.complete && img.naturalWidth > 0 &&
                        !!document.querySelector('.layout-player.is-playing') && lessonTime() > 0
                    })()
                    """);
            }
            for (var page = 1; page <= 7; page++)
            {
                var nextSlide = $"[data-part=\"label.next{page}\"]";
                await Wait($"part('image.slide{page}')?.querySelector('img')?.naturalWidth > 0");
                await WaitTrack(page % 2 == 1);
                Check(!await Js("!!document.querySelector('.queue-dock .mp-progress')"), $"第 {page} 页无进度条");
                await Task.Delay(300);
                await Capture("classroom-" + page);
                var panel = page switch { 2 or 6 => ".player-search", 4 => ".queue-panel", 5 => ".library-panel", _ => null };
                if (panel != null)
                {
                    await MouseClick($"[data-part=\"label.demo{page}\"]");
                    await Wait($"!!document.querySelector('.feature-panel {panel}')");
                    await Js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
                    await Wait("!document.querySelector('.feature-panel')");
                }
                if (page == 3)
                {
                    await MouseClick("[data-part=\"label.skip3\"]");
                    await Wait("lessonTime() >= 10");
                    await Js("window.beforeReplay = lessonTime()");
                    await MouseClick("[data-part=\"label.demo3\"]");
                    await Wait("lessonTime() < beforeReplay - 8 && lessonTime() >= beforeReplay - 11");
                }
                await MouseClick(nextSlide);
            }
            await Wait("!!part('image.slide1')");
            await WaitTrack(false);
            await MouseClick("[data-part=\"cover\"]");
            for (var page = 1; page <= 7; page++)
            {
                await Wait($"!!part('label.next{page}') && !!part('cover.large') && part('artist')?.textContent.trim() === '北纬四十度'");
                if (page > 1) await Wait($"part('image.sheet{page}')?.querySelector('img')?.naturalWidth > 0");
                await WaitTrack(page % 2 == 0);
                await Capture("classroom-listen-" + page);
                if (page == 1) await MouseClick("[data-part=\"shape.sheet1\"]");
                else if (page == 3) await MouseClick("[data-part=\"image.sheet3\"]", wheel: -120);
                else await MouseClick($"[data-part=\"label.next{page}\"]");
            }
            await Wait("!!part('shape.sheet1')");
            await WaitTrack(true);
            await MouseClick("[data-part=\"label.prev1\"]");
            await Wait("!!part('image.sheet7')");
            await WaitTrack(false);
            await MouseClick("[data-part=\"label.back\"]");
            await Wait("!!part('image.slide7') && !part('cover.large')");
            await WaitTrack(false);
            Check(true, "七页课件与七页欣赏分别循环，反向翻页后返回对应课件，歌名和封面跟随队列");
            await MouseClick("[data-part=\"label.restart\"]");
            await WaitTrack(true);
            await Menu("settings");
            await Wait("!!document.querySelector('.edit-layout')");
            Check(!await Js("document.querySelector('.skin-issues')?.textContent.includes('我们的音乐会')"),
                "音乐课皮肤包没有配置或 CSS 诊断");
            await Click(".edit-layout");
            const string select = ".layout-editor .edit-variant";
            await Wait($"document.querySelector('{select}')?.options.length === 14");
            await Js($"inputValue('{select}', 'listen5', 'change')");
            await Wait($"document.querySelector('{select}')?.value === 'listen5' && !!document.querySelector('.layers [data-layer=\"cover.large\"]')");
            await Capture("classroom-editor");
            await Js($"inputValue('{select}', 'lesson2', 'change')");
            await Wait("""!!document.querySelector('.layers [data-layer="label.prev2"]')""");
            await Click("[data-layer=\"label.prev2\"]");
            await Js("""
                for (const key of ['label.next2', 'more'])
                    document.querySelector(`[data-layer="${key}"]`).dispatchEvent(new MouseEvent('click',{ctrlKey:true,bubbles:true}))
                """);
            await Click(".layers .combine");
            await Js("""inputValue('.package [name=componentName]', 'PPTUI01')""");
            await Click(".package .pack");
            await Wait("""document.querySelector('.layers [data-layer="container.component"]')?.textContent.includes('PPTUI01')""");
            Check(true, "上一首、下一首和更多可保留主皮肤及子皮肤跳转并保存为组件");
            await Click(".layout-editor .undo");
            await Js($"inputValue('{select}', 'lesson5', 'change')");
            await Wait($"document.querySelector('{select}')?.value === 'lesson5' && !!document.querySelector('.layers [data-layer=\"image.slide5\"]')");
            await Click(".layout-editor .back");
            await Click(".settings-close");
            Check(true, "布局编辑器可选择主皮肤和十三个子皮肤，课件和欣赏页可独立编辑");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            await Visible("[data-part=\"label.next1\"]");
            await MouseClick("[data-part=\"image.slide1\"]", wheel: 120);
            await Visible("[data-part=\"label.next7\"]");
            await WaitTrack(false);
            await MouseClick("[data-part=\"label.restart\"]");
            await Wait("!!part('image.slide1')");
            await WaitTrack(true);
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_VARIANTS") == "1")
        {
            await Click(".settings-close");
            await SeedQueue();
            await Wait("!!document.querySelector('.queue-dock .mp-play:not(:disabled)')");
            await SetUpAudio();
            await SetUpInputs();
            const string name = "三态电台";
            var root = Path.Combine(form.Options.Skins.EnsureFolder(), name);
            await LoadDemo(name, false);
            var library = form.Options.Skins;
            var mini = name + "/variants/mini";
            var miniPath = Path.Combine(root, "variants", "mini", "skin.ini");
            var parent = Path.Combine(root, "skin.ini");
            var mainText = File.ReadAllText(parent);
            async Task CheckNoReturn()
            {
                await Click(".more-btn");
                await Wait("!!document.querySelector('.more-panel')");
                Check(!await Js("!!document.querySelector('.more-panel [data-feature=returnMain]')"),
                    "主皮肤和自带返回手势的子皮肤不重复显示菜单入口");
                await Click(".more-btn");
            }
            Check(library.SaveLayout(name + "/variants/..", false, mainText, "bad") != "" &&
                library.SaveCss(mini + "/variants/deeper", "", "", "bad") != "" &&
                library.SaveCss(mini, "", "", ".layout-canvas { opacity: 1; }") == "" &&
                File.Exists(Path.Combine(root, "variants", "mini", "skin.css")) && !File.Exists(Path.Combine(root, "skin.css")),
                "子皮肤 CSS 独立写入，拒绝越级和多层路径");
            await Click(".queue-dock .mp-play");
            await Wait("document.querySelector('.queue-dock .mp-progress input')?.valueAsNumber > 0");
            await Js("""
                window.trioProgress = () => document.querySelector('.queue-dock .mp-progress input')?.valueAsNumber
                inputValue('.queue-dock .mp-progress input', 30)
                """);
            await Wait("trioProgress() >= 29");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            const string toMini = "[data-part=\"label.mini\"]";
            const string home = "[data-part=\"label.home\"]";
            await Visible(toMini);
            await CheckNoReturn();
            await Js("window.trioWidth = document.querySelector('.layout-canvas').getBoundingClientRect().width");
            await MouseClick(toMini);
            await Visible(home);
            await Wait("!document.querySelector('.queue-dock [data-part=play]') && document.querySelector('.layout-canvas').getBoundingClientRect().width < trioWidth");
            for (var i = 0; i < 40 && await InRegion(-.10, .5); i++) await Task.Delay(50);
            Check(!await InRegion(-.10, .5) && await InRegion(.10, .5), "迷你横条收窄后两侧空白穿透，按钮区仍可操作");
            await CheckNoReturn();
            await MouseClick(home);
            await Visible(toMini);
            await Wait("!!document.querySelector('.queue-dock [data-part=play]') && document.querySelector('.layout-canvas').getBoundingClientRect().width === trioWidth");
            await MouseClick(toMini);
            await Visible(home);
            await MouseClick("[data-part=\"label.board\"]");
            await Wait("!!document.querySelector('.queue-dock [data-part=\"label.live\"]')");
            await Visible(".queue-dock .more-btn");
            await Js("window.trioTime = trioProgress()");
            await Wait("trioTime >= 29 && trioProgress() > trioTime && !!document.querySelector('.queue-dock .layout-player.is-playing')");
            Check(true, "本地音频跳转后连续切换三个界面，进度保持并继续前进");
            Check(await Js("localStorage.getItem('music-player.skin.v1') === 'external:trio'"),
                "桌面主皮肤、迷你、看板可切换，画布尺寸恢复，只保存主皮肤");
            await Click(".desktop-bar [aria-label=退出桌面模式]");
            await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
            await Menu("settings");
            const string picker = "select[aria-label=子皮肤]";
            await Wait($"document.querySelector('{picker}')?.value === 'display'");
            await Click(".settings-close");
            await Menu("returnMain");
            await Wait("!!document.querySelector('.queue-dock [data-part=play]') && !document.querySelector('.more-panel') && trioProgress() >= trioTime");
            Check(true, "看板没有返回手势，更多菜单一键回到主皮肤并保持播放");
            await Menu("settings");
            await Wait($"document.querySelector('{picker}')?.value === 'main'");
            await Js($"inputValue('{picker}', 'display', 'change')");
            await Wait($"document.querySelector('{picker}')?.value === 'display'");
            await Js($"inputValue('{picker}', 'main', 'change')");
            await Wait("!!document.querySelector('.queue-dock [data-part=play]')");
            await Click(".edit-layout");
            const string variant = ".layout-editor .edit-variant";
            async Task EditVariant(string key)
            {
                await Js($"inputValue('{variant}', '{key}', 'change')");
                await Wait($"document.querySelector('{variant}')?.value === '{key}'");
            }
            await EditVariant("mini");
            await Wait("!!document.querySelector('.queue-dock [data-part=play]') && document.querySelector('.layout-editor .undo').disabled");
            await Click(".layers [data-layer=\"label.home\"]");
            const string action = ".interaction [name=OnDoubleClick]";
            const string target = ".interaction [name=OnDoubleClick0Value]";
            await Js($"inputValue('{action}', 'SwitchSkin', 'change')");
            await Wait($"!!document.querySelector('{target}')");
            await Js($"inputValue('{target}', 'display', 'change')");
            await Js($"inputValue('{variant}', 'display', 'change')");
            await Click(".layout-editor .resume");
            await Wait($"document.querySelector('{variant}').value === 'mini' && document.querySelector('{target}').value === 'display'");
            await Js($"inputValue('{variant}', 'display', 'change')");
            await Click(".layout-editor .discard");
            await Wait($"document.querySelector('{variant}').value === 'display' && document.querySelector('.layout-editor .undo').disabled");
            await EditVariant("mini");
            await Click(".layers [data-layer=\"label.home\"]");
            await Wait($"document.querySelector('{action}').value === ''");
            await Js($"inputValue('{action}', 'SwitchSkin', 'change')");
            await Wait($"!!document.querySelector('{target}')");
            await Js($"inputValue('{target}', 'display', 'change')");
            await Js($"inputValue('{variant}', 'main', 'change')");
            await Click(".save-layout");
            await Wait($"document.querySelector('{variant}')?.value === 'main' && !!document.querySelector('.layers [data-layer=play]')");
            await EditVariant("mini");
            await Click(".layers [data-layer=\"label.home\"]");
            await Wait($"document.querySelector('{target}')?.value === 'display'");
            Check(File.ReadAllText(parent) == mainText && File.ReadAllText(miniPath).Contains("OnDoubleClick=SwitchSkin:display"),
                "编辑器内切换主皮肤和子皮肤，取消保留草稿，放弃不写盘，保存并切换只写原文档");
            await Click(".layout-editor .back");
            const string pack = "添加测试";
            const string packText = "[Skin]\nId=custom-root\n[Window]\nWidth=320\nHeight=96\n[Play]\n[Title]\nX=60\nWidth=160\n[More]\nX=260\n";
            Check(library.SaveLayout(pack, true, "", packText) == "" &&
                library.SaveLayout(pack + "/variants/..", true, "", "bad") != "" &&
                library.SaveLayout(pack + "/other/a", true, "", "bad") != "" &&
                library.SaveLayout("不存在/variants/a", true, "", "bad") != "" &&
                library.SaveLayout(mini + "/variants/a", true, "", "bad") != "",
                "新建只接受已有主目录下的一层子皮肤");
            await Click(".refresh-skins");
            await PickSkin(pack);
            await Click(".edit-layout");
            await Wait("!document.querySelector('.edit-variant') && !!document.querySelector('.layout-editor .add-variant')");
            async Task CreateVariant(string id)
            {
                await Js($"inputValue('.new-variant input', '{id}')");
                await Click(".new-variant [type=submit]");
            }
            await Click(".layout-editor .add-variant");
            await CreateVariant("main");
            await Wait("document.querySelector('.new-variant .notice')?.innerText.includes('main')");
            await CreateVariant("../bad");
            await Wait("!!document.querySelector('.new-variant .notice')");
            await Click(".new-variant [type=button]");
            var packDir = Path.Combine(library.EnsureFolder(), pack);
            var variantsDir = Path.Combine(packDir, "variants");
            Check(!Directory.Exists(variantsDir), "保留名、非法名称与取消均不创建目录");
            await Click(".layout-editor .add-variant");
            await CreateVariant("Mini");
            await Wait($"document.querySelector('{variant}')?.value === 'mini' && !!document.querySelector('.layers [data-layer=cover]')");
            var firstFile = Path.Combine(variantsDir, "Mini", "skin.ini");
            var firstText = File.ReadAllText(firstFile);
            Check(library.SaveLayout(pack + "/variants/Mini", true, "", "bad") != "" &&
                File.ReadAllText(firstFile) == firstText && File.ReadAllText(Path.Combine(packDir, "skin.ini")) == packText,
                "首次添加创建独立起始布局，拒绝覆盖已有皮肤");
            await Click(".layers [data-layer=play]");
            await Click(".layout-editor .hide");
            await Click(".layout-editor .add-variant");
            await CreateVariant("mini");
            await Wait("!!document.querySelector('.new-variant .notice')");
            await CreateVariant("看板");
            await Click(".layout-editor .resume");
            await Wait($"document.querySelector('{variant}').options.length === 3 && !document.querySelector('.layers [data-layer=play]')");
            await Click(".layout-editor .undo");
            await Wait("!!document.querySelector('.layers [data-layer=play]')");
            await Click(".layout-editor .redo");
            await Js($"inputValue('{variant}', '看板', 'change')");
            await Click(".layout-editor .save-layout");
            await Wait($"document.querySelector('{variant}')?.value === '看板'");
            await EditVariant("mini");
            Check(File.Exists(Path.Combine(variantsDir, "看板", "skin.ini")) &&
                !Directory.Exists(Path.Combine(variantsDir, "Mini", "variants")) &&
                !await Js("!!document.querySelector('.layers [data-layer=play]')") &&
                await Js("localStorage.getItem('music-player.skin.v1') === 'external:custom-root'"),
                "在子皮肤中添加同级皮肤，继续编辑保留撤销栈，保存重开不影响主皮肤");
            return;
        }
        async Task<Rectangle> ScreenBox(string selector)
        {
            var rect = (await browser.EvaluateScriptAsync($$"""
                (() => {
                  const r = document.querySelector('{{selector}}').getBoundingClientRect()
                  return [r.left, r.top, r.width, r.height].map(n => Math.round(n * devicePixelRatio)).join(',')
                })()
                """)).Result.ToString()!.Split(',').Select(int.Parse).ToArray();
            return new Rectangle(form.Left + rect[0], form.Top + rect[1], rect[2], rect[3]);
        }
        // 关闭预览时页面会先恢复，等原生窗口也收回工作区画布再模拟拖动。
        Task WaitForPlayerWindow() => Wait("!document.querySelector('[data-skin-preview]')",
            () => form.Bounds != Screen.FromControl(form).WorkingArea);
        async Task CheckAnchored(Rectangle bar)
        {
            // 窗口移动与 CEF 重绘跨进程，检查连续两次稳定的屏幕位置。
            var area = Screen.FromControl(form).WorkingArea;
            var panel = await ScreenBox(".scale-panel");
            int x = 0, y = 0;
            bool aligned = false;
            for (int i = 0; i < 20 && !aligned; i++)
            {
                await Task.Delay(100);
                var previous = panel;
                panel = await ScreenBox(".scale-panel");
                x = Math.Clamp(bar.Left + (bar.Width - panel.Width) / 2, area.Left, area.Right - panel.Width);
                y = Math.Clamp(bar.Top + (bar.Height - panel.Height) / 2, area.Top, area.Bottom - panel.Height);
                aligned = panel == previous && Math.Abs(panel.Left - x) <= 2 && Math.Abs(panel.Top - y) <= 2;
            }
            Check(aligned,
                $"长滑杆对齐打开前的工具条，靠边时留在工作区内，工具条 {bar}，滑杆 {panel}，预期 ({x},{y})");
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_SKIN_DRAG") == "1")
        {
            // 用真实的窄高和横向皮肤验证镜框切点，不假设缩略图占满卡片。
            await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "no-preference" }]);
            foreach (var name in new[] { "夜航唱片", "橘色磁带" })
            {
                var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "横拖" + name));
                foreach (var file in Directory.GetFiles(Path.Combine("examples", "skins", name)))
                    File.Copy(file, Path.Combine(dir.FullName, Path.GetFileName(file)));
            }
            await Click(".refresh-skins");
            await Wait("document.querySelectorAll('.skin-card').length === 5");
            await PickSkin("经典简约");
            await Scale(115);
            await MouseClick(".skin-carousel .next");
            await Scale(85);
            await PickSkin("经典简约");
            await Click(".settings-close");
            await Menu("desktop");
            const string zoom = ".desktop-bar [aria-label=皮肤缩放]";
            await Visible(zoom);
            await MouseClick(zoom);
            await Visible("#desktop-skin-scale");
            var pad = form.OwnedForms.OfType<SkinDragSurface>().Single();
            var screen = Screen.FromControl(form);
            var slider = await ScreenBox(".scale-panel");
            const string warmed = "document.querySelectorAll('.desktop-cards.warming .model').length === 10";
            await Wait(warmed);
            await Wait("document.querySelectorAll('.desktop-cards img.snapshot').length === 10 && !document.querySelector('canvas.capture')");
            Check(await Js("""
                [...document.querySelectorAll('.desktop-cards .inside img.snapshot')].every(img => {
                  const slot = img.closest('[data-slot]').dataset.slot
                  const other = document.querySelector('.desktop-cards .outside [data-slot="' + slot + '"] img.snapshot')
                  return img.naturalWidth && other?.src === img.src
                }) && !document.querySelector('.desktop-cards .model [data-state]')
                """), "预热后两层轮播共用五张缩略图，不保留完整皮肤视图");
            Check(await Js("""
                (() => {
                  const deck = document.querySelector('.desktop-cards')
                  window.warmModels = new Set(deck.querySelectorAll('.model'))
                  return getComputedStyle(deck).visibility === 'hidden' && !deck.querySelector('[data-desktop-card]') &&
                    !document.querySelector('.skin-loading') && document.querySelector('#desktop-skin-scale').value === '115'
                })()
                """), "打开缩放滑杆时预热五款，预览保持隐藏，不弹提示或改变当前倍率");
            Check(pad.Bounds == screen.WorkingArea && pad.Cursor == Cursors.SizeWE &&
                pad.Region!.IsVisible(100, 12) && !pad.Region.IsVisible(slider.Left - form.Left + slider.Width / 2, slider.Top - form.Top + 10),
                "透明拖动层只补齐工作区空白，滑杆仍由播放器接收");
            int origin = pad.Width / 2;
            int step = (int)(155 * Convert.ToDouble((await browser.EvaluateScriptAsync("devicePixelRatio")).Result));
            void Mouse(uint message, int x) => SendMessage(pad.Handle, message, message == 0x202 ? 0 : 1, (12 << 16) | x);
            // SendMessage 直接注入按下会跳过 Windows 的激活判定。还原按下前的询问和激活结果。
            browser.GetBrowser().GetHost().SetFocus(true);
            await Wait("document.hasFocus()");
            await Js("window.skinDragBlurs = 0; window.addEventListener('blur', () => window.skinDragBlurs++)");
            const int wmMouseActivate = 0x0021, maActivate = 1, maNoActivate = 3;
            var activation = SendMessage(pad.Handle, wmMouseActivate, pad.Handle, (0x201 << 16) | 1);
            if (activation == maActivate) pad.Activate();
            Mouse(0x201, origin);
            await Task.Delay(220);
            Check(activation == maNoActivate && !pad.IsDisposed && pad.Capture &&
                await Js("document.hasFocus() && !window.skinDragBlurs && !!document.querySelector('.scale-panel[open]')"),
                $"空白处按下不抢焦点，等待移动时滑杆仍打开，WM_MOUSEACTIVATE={activation}");
            Mouse(0x200, origin - step);
            await Wait("!!document.querySelector('.desktop-cards [data-offset=\"0\"] .choose[aria-pressed=false]')");
            Check(await Js("[...warmModels].every(model => model.isConnected)"), "开始横拖直接复用已预热的五款皮肤");
            var deck = await ScreenBox(".desktop-cards");
            var center = new Point(screen.Bounds.Left + screen.Bounds.Width / 2, screen.Bounds.Top + screen.Bounds.Height / 2);
            Check(Math.Abs(deck.Left + deck.Width / 2 - center.X) <= 1 && Math.Abs(deck.Top + deck.Height / 2 - center.Y) <= 1,
                "轮播以屏幕中心定位，不跟随滑杆或播放器");
            await Wait("getComputedStyle(document.querySelector('.desktop-cards')).visibility === 'visible'",
                () => form.Region!.IsVisible(form.PointToClient(center)));
            Check(!form.Region!.IsVisible(deck.Left - form.Left, deck.Top - form.Top), "只裁出卡片轮廓，背景透明");
            await Task.Delay(400);
            Check(pad.Capture && await Js("document.hasFocus() && !window.skinDragBlurs && !!document.querySelector('.desktop-cards')"),
                "横拖后保持按住，轮播不闪退，网页没有失焦");
            const string storedSkin = "localStorage.getItem('music-player.skin.v1')";
            const string aqua = "!!document.querySelector('.queue-dock .player-frame > .aqua') && document.querySelector('#desktop-skin-scale')?.value === '85'";
            const string classic = "!!document.querySelector('.queue-dock .player-frame > .mp-player') && document.querySelector('#desktop-skin-scale')?.value === '115'";
            const string centerTitle = "document.querySelector('.desktop-cards [data-offset=\"0\"] .choose')?.title";
            Check(await Js($"{centerTitle} === '蓝色随身听' && {aqua} && {storedSkin} === 'default'"),
                "按住时播放器跟随红框显示蓝色随身听及其倍率，存档仍是经典简约");
            // 同一卡位内不应重裁切；跨卡位后播放器的实际轮廓会变。
            async Task<string> CardBoxes() => (await browser.EvaluateScriptAsync("""
                JSON.stringify([...document.querySelectorAll('[data-desktop-card]')].map(el => {
                  const r = el.getBoundingClientRect()
                  return [r.x, r.y, r.width, r.height]
                }))
                """)).Result.ToString()!;
            var boxes = await CardBoxes();
            await Js("""
                window.previewDecodes = 0
                window.originalDecode = HTMLImageElement.prototype.decode
                HTMLImageElement.prototype.decode = function() {
                  if (this.src.startsWith('skin://images/')) window.previewDecodes++
                  return originalDecode.call(this)
                }
                window.firstModels = new Set(document.querySelectorAll('.desktop-cards .model'))
                window.newModels = new Set()
                window.modelObserver = new MutationObserver(() => {
                  for (const model of document.querySelectorAll('.desktop-cards .model')) {
                    if (!firstModels.has(model)) newModels.add(model)
                  }
                })
                modelObserver.observe(document.querySelector('.desktop-cards'), {childList: true, subtree: true})
                true
                """);
            int playerClips = 0, padClips = 0, moves = 0;
            void PlayerClip(object? sender, EventArgs e) => playerClips++;
            void PadClip(object? sender, EventArgs e) => padClips++;
            void CountMove(string phase, int dx) { if (phase == "move") moves++; }
            form.RegionChanged += PlayerClip;
            pad.RegionChanged += PadClip;
            await Js("""
                window.lineScale = () => {
                  const center = document.querySelector('.desktop-cards [data-offset="0"]')
                  return new DOMMatrixReadOnly(getComputedStyle(center, '::after').transform).a
                }
                true
                """);
            Check(await Js("lineScale() === 1"), "中央卡静止时指示线为原长");
            for (int i = 1; i <= 32; i++)
            {
                Mouse(0x200, origin - step + i * step / 96);
                await Task.Delay(24);
                if (i == 16) await Wait("lineScale() > .90 && lineScale() < .98");
            }
            await Js("""
                window.namePose = slot => {
                  const strip = document.querySelector('.desktop-cards .name-strip')
                  const name = strip.querySelector('[data-name-slot="' + slot + '"]')
                  const r = strip.getBoundingClientRect(), b = name.getBoundingClientRect()
                  return {
                    text: name.textContent,
                    x: (b.left + b.right - r.left - r.right) / (2 * r.width),
                    scale: b.width / r.width, alpha: Number(getComputedStyle(name).opacity)
                  }
                }
                window.nameEntering = side => {
                  const a = namePose(0), b = namePose(side)
                  const adjacent = document.querySelector('.desktop-cards [data-offset="' + side + '"] .choose')
                  return a.x * side < -.25 && b.x * side > .3 && b.x * side < .6 &&
                    a.alpha < .95 && a.alpha > b.alpha && b.alpha > .3 && b.text === adjacent.title
                }
                window.nameCentered = () => {
                  const a = namePose(0)
                  return a.text === document.querySelector('.desktop-cards [data-offset="0"] .choose').title &&
                    Math.abs(a.x) < .01 && a.scale > .99 && a.alpha === 1 && namePose(1).alpha === 0 && namePose(-1).alpha === 0
                }
                true
                """);
            await Wait("namePose(0).x > .08");
            await Wait("lineScale() > .48 && lineScale() < .62");
            Check(true, "指示线前段缓慢收短，到切换行程三分之二时约为原长一半");
            Check(await Js("""
                (() => {
                  const strip = document.querySelector('.name-strip')
                  const css = getComputedStyle(strip), current = namePose(0)
                  return css.overflow === 'hidden' && css.maskImage.includes('linear-gradient') &&
                    strip.offsetWidth <= strip.closest('.skin-card').offsetWidth * .55 &&
                    current.text === '蓝色随身听' && current.x < .18 && current.alpha === 1 && current.scale > .9
                })()
                """), "拖到切换行程的三分之二，中央名称保持清晰，渐隐区只占卡片中间约一半");
            await Capture("desktop-lens-label", ".desktop-cards");
            // 靠近半张时，左卡右端进入镜内，当前卡右端移到镜外。对照同一切面两侧的素材坐标。
            const string lensCheck = """
                window.lensSplit = (side) => {
                  const lens = document.querySelector('.desktop-cards .inside')
                  if (!lens) return false
                  const bounds = lens.getBoundingClientRect()
                  return [side, 0].every(slot => {
                    const edge = (slot ? side : -side) < 0 ? bounds.left : bounds.right
                    const slice = layer => {
                      const r = document.querySelector('.desktop-cards .' + layer + ' [data-slot="' + slot + '"] .model').getBoundingClientRect()
                      return { width: r.width, at: (edge - r.left) / r.width }
                    }
                    const a = slice('inside'), b = slice('outside')
                    return a.width > b.width * 1.35 && a.at > .05 && a.at < .95 && Math.abs(a.at - b.at) < .02
                  })
                }
                """;
            await Js(lensCheck + "; true");
            await Js("""
                window.sideSplit = (side) => {
                  const near = document.querySelector('.desktop-cards .outside')
                  const edge = near.getBoundingClientRect()[side < 0 ? 'left' : 'right']
                  const slot = side * 2
                  const part = layer => {
                    const r = document.querySelector('.desktop-cards .' + layer + ' [data-slot="' + slot + '"] .model').getBoundingClientRect()
                    return { width: r.width, cut: (edge - r.left) / r.width }
                  }
                  const a = part('outside'), b = part('inside')
                  const blur = el => Number.parseFloat(getComputedStyle(el).filter.slice(5))
                  const far = document.querySelector('.desktop-cards .inside .distant')
                  return a.width > b.width * 1.5 && a.cut > .05 && a.cut < .95 && Math.abs(a.cut - b.cut) < .02 &&
                    blur(far) > blur(near) && blur(near) > 0 && getComputedStyle(document.querySelector('.desktop-cards .inside')).filter === 'none'
                }; true
                """);
            Mouse(0x200, origin - step + step * 47 / 100);
            await Task.Delay(200);
            await Capture("desktop-lens-left", ".desktop-cards");
            Check(await Js("lineScale() >= .09 && lineScale() < .15"), "接近切换点时指示线收至约一成");
            Check(await Js("nameEntering(-1)"), "接近切换点时当前名称向右淡出，左侧名称渐入");
            Check(await Js($"lensSplit(-1) && {aqua}"), "左邻卡和当前卡跨过红框，内外两段在同一位置衔接");
            Check(await Js("sideSplit(-1)"), "左远卡进入近卡时切点对齐，近处轻微模糊、远处更模糊");
            form.RegionChanged -= PlayerClip;
            pad.RegionChanged -= PadClip;
            Check(playerClips == 0 && padClips == 0 && boxes == await CardBoxes(), "卡位内连续横拖期间外框固定，两个窗口均无需重裁切");
            await Js("""
                window.lensZoom = false;
                document.querySelector('.desktop-cards .inside').addEventListener('transitionstart', e => {
                  if (e.propertyName === 'transform' && e.target.dataset.slot === '0') window.lensZoom = true
                }); true
                """);
            Mouse(0x200, origin - step * 45 / 100);
            await Wait($"window.lensZoom && {classic}");
            await Task.Delay(220);
            Check(await Js("""
                (() => {
                  const lens = document.querySelector('.desktop-cards .inside')
                  const r = lens.getBoundingClientRect()
                  const el = lens.querySelector('[data-slot="0"]')
                  const art = el.getBoundingClientRect()
                  return Math.abs(art.left + art.right - r.left - r.right) < 1 &&
                    Math.abs(art.width - el.offsetWidth) < 1
                })()
                """), "切换后入框的预览快速放大到正中");
            await Capture("desktop-lens-center", ".desktop-cards");
            Check(await Js("nameCentered() && lineScale() === 1"), "过半卡后名称与新预览一起恢复居中，指示线恢复原长");
            Mouse(0x200, origin);
            await Task.Delay(70);
            Mouse(0x200, origin - step * 47 / 100);
            await Task.Delay(200);
            await Capture("desktop-lens-right", ".desktop-cards");
            Check(await Js("lineScale() >= .09 && lineScale() < .15"), "反向拖动接近切换点时指示线同样收短");
            Check(await Js("nameEntering(1)"), "反向拖动时右侧名称从右边进入");
            Check(await Js($"lensSplit(1) && {classic}"), "反向拖动时从右侧入框，切换前仍预览当前皮肤");
            Check(await Js("sideSplit(1)"), "右远卡反向进入近卡时放大并减弱模糊");
            Mouse(0x200, origin + step);
            await Wait("!!document.querySelector('.queue-dock .player-frame > .layout-player')");
            Check(await Js($"{centerTitle} === '橘色磁带' && {storedSkin} === 'default'"), "跨过两款皮肤同步预览外部布局，不提前写入偏好");
            Mouse(0x200, origin + step + step * 48 / 100);
            await Task.Delay(200);
            await Capture("desktop-lens-tape", ".desktop-cards");
            Check(await Js("lensSplit(-1)"), "窄高唱片从左边进入，横向磁带从右边移出");
            Mouse(0x200, origin + 2 * step);
            await Wait($"{centerTitle} === '夜航唱片'");
            await Task.Delay(220);
            await Capture("desktop-lens-record", ".desktop-cards");
            Mouse(0x200, origin + step);
            await Wait($"{centerTitle} === '橘色磁带'");
            form.Desktop.SkinGesture += CountMove;
            for (int i = 1; i <= 120; i++) Mouse(0x200, origin + step - i * (step + step / 4) / 120);
            await Task.Delay(300);
            form.Desktop.SkinGesture -= CountMove;
            Console.WriteLine($"同一卡位内播放器/透明层重裁切 {playerClips}/{padClips}，120 次密集移动通知 {moves} 次");
            Check(moves is > 0 and <= 2 && await Js("!!document.querySelector('.desktop-cards [data-offset=\"0\"] .choose[aria-pressed=true]')"),
                "密集移动合并通知，停下时显示最后累计位移对应的皮肤");
            Check(await Js($"{classic} && {storedSkin} === 'default'") && boxes == await CardBoxes(),
                "反向拖回原皮肤后倍率恢复，红框位置不变");
            await Capture("desktop-skin-drag", ".desktop-cards");
            var mounted = (await browser.EvaluateScriptAsync("modelObserver.disconnect(); newModels.size")).Result;
            Console.WriteLine($"五款皮肤往返时新建预览 {mounted} 个");
            Check(Convert.ToInt32(mounted) == 0, "五款皮肤来回切换时复用已挂载预览");
            Check(await Js("HTMLImageElement.prototype.decode = originalDecode; previewDecodes === 0"),
                "切换到已预览的皮肤不重复请求素材尺寸");
            Mouse(0x200, origin + 15);
            await Wait("!!document.querySelector('.desktop-cards [data-offset=\"0\"] .choose[aria-pressed=true]')");
            Mouse(0x200, origin - step);
            await Wait("!!document.querySelector('.desktop-cards [data-offset=\"0\"] .choose[aria-pressed=false]')");
            Mouse(0x202, origin - step);
            const string zooming = "!!document.querySelector('.desktop-cards.warming') && !document.querySelector('[data-desktop-card]') && document.activeElement?.id === 'desktop-skin-scale'";
            await Wait(zooming + " && document.querySelector('#desktop-skin-scale').value === '85'");
            await CheckAnchored(slider);
            Check(await Js($"{aqua} && {storedSkin} === 'aqua'"), "松手才保存红框中的皮肤并返回原位滑杆");
            Mouse(0x201, origin);
            Mouse(0x200, origin + step);
            await Wait($"{centerTitle} === '经典简约' && {classic}");
            pad.Capture = false;
            await Wait(zooming + " && document.querySelector('#desktop-skin-scale').value === '85'");
            Check(await Js($"{aqua} && {storedSkin} === 'aqua'"), "失去指针捕获取消本次换肤，恢复已选皮肤和倍率");
            Mouse(0x201, origin);
            Mouse(0x200, origin + 16);
            Mouse(0x200, origin + step);
            Mouse(0x202, origin + step);
            await Wait(zooming + " && document.querySelector('#desktop-skin-scale').value === '115'");
            await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "reduce" }]);
            Mouse(0x201, origin);
            Mouse(0x200, origin + step * 47 / 100);
            await Wait("document.querySelectorAll('.desktop-cards:not(.warming) .model').length === 10 && !document.querySelector('.skin-loading')");
            Check(await Js("nameCentered() && lineScale() === 1 && !lensSplit(-1) && !document.querySelector('.lens').getAnimations({subtree:true}).some(a => a instanceof CSSTransition)"),
                "减少动态效果时名称保持居中，预览不分割或放大");
            Mouse(0x202, origin + step * 47 / 100);
            await devTools.Emulation.SetEmulatedMediaAsync(features: []);
            await Wait(zooming + " && document.querySelector('#desktop-skin-scale').value === '115'");
            Check(true, "短拖不足半张卡时松手回到滑杆，皮肤不变");
            Mouse(0x201, origin);
            Mouse(0x202, origin);
            await Wait("!document.querySelector('.scale-panel')", () => pad.IsDisposed);
            await Visible(zoom);
            Check(true, "单击空白退出缩放并释放鼠标层");
            await WaitForPlayerWindow();
            await MouseClick(zoom);
            await Visible("#desktop-skin-scale");
            pad = form.OwnedForms.OfType<SkinDragSurface>().Single();
            Mouse(0x201, origin);
            Mouse(0x200, origin - step);
            await Wait($"{centerTitle} === '蓝色随身听' && {aqua}");
            var keys = browser.GetBrowser().GetHost();
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.RawKeyDown, WindowsKeyCode = (int)Keys.Escape });
            keys.SendKeyEvent(new KeyEvent { Type = KeyEventType.KeyUp, WindowsKeyCode = (int)Keys.Escape });
            await Wait("!document.querySelector('.scale-panel')", () => pad.IsDisposed);
            await Visible(zoom);
            Check(await Js($"!!document.querySelector('.queue-dock .player-frame > .mp-player') && {storedSkin} === 'default'"),
                "Esc 退出换肤，真实播放器和偏好均保持原皮肤");
            await Menu("settings");
            await Wait("document.querySelector('.skin-card .choose[aria-pressed=true]')?.title === '经典简约'");
            Check(!form.OwnedForms.OfType<SkinDragSurface>().Any(), "横拖时 Esc 取消选择，设置页不捕获桌面空白区域");

            // 保留一批未完成的图片请求，验证等待、反向切换及松手后的反馈。
            var concert = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "我们的音乐会"));
            foreach (var file in Directory.GetFiles(Path.Combine("examples", "skins", concert.Name)))
                File.Copy(file, Path.Combine(concert.FullName, Path.GetFileName(file)));
            await Js("""
                window.holdArtwork = new Promise(resolve => window.releaseArtwork = resolve)
                HTMLImageElement.prototype.decode = function() {
                  const result = originalDecode.call(this)
                  return this.src.startsWith('skin://images/') ? result.then(() => holdArtwork) : result
                }
                """);
            for (int i = 0; i < 4; i++)
            {
                var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), $"补充{i}"));
                File.WriteAllText(Path.Combine(dir.FullName, "skin.ini"), "[Window]\nWidth=480\nHeight=120\n[Play]\n");
            }
            await Click(".refresh-skins");
            await Wait("document.querySelectorAll('.skin-carousel .jump option').length === 10");
            await Js("""
                window.concertIndex = [...document.querySelectorAll('.skin-carousel .jump option')].findIndex(o => o.textContent === '我们的音乐会')
                window.slideTo = (index, phase = 'move') => window.dispatchEvent(new CustomEvent('desktop-skin-drag',
                  {detail:{phase, dx: (1 - index) * 155 * devicePixelRatio}}))
                """);
            await Click(".settings-close");
            await WaitForPlayerWindow();
            await MouseClick(zoom);
            await Visible("#desktop-skin-scale");
            pad = form.OwnedForms.OfType<SkinDragSurface>().Single();
            Mouse(0x201, origin);
            Mouse(0x200, origin + 15);
            await Wait($"{centerTitle} === '经典简约' && !!document.querySelector('[data-desktop-card]')");
            await Wait("document.querySelectorAll('.desktop-cards .model').length === 10");
            await Js("window.beforeSlide = new Set(document.querySelectorAll('.desktop-cards .model')); true");
            Mouse(0x200, origin - step);
            await Wait($"{centerTitle} === '蓝色随身听' && {aqua}");
            Check(await Js("""
                beforeSlide.size === 10 && [...document.querySelectorAll('.desktop-cards .model')]
                  .filter(el => beforeSlide.has(el)).length === 8
                """), "十款皮肤跨一档时只创建新进入的远卡，复用其余四款预览");
            Mouse(0x202, origin - step);
            await Wait(zooming + " && " + aqua);
            const string ready = "!document.querySelector('.skin-loading')";
            const string busy = """
                (() => {
                  const hint = document.querySelector('.skin-loading')
                  if (!hint || getComputedStyle(hint).visibility !== 'visible' || +getComputedStyle(hint).opacity !== 1) return false
                  const box = hint.getBoundingClientRect()
                  const card = document.querySelector('.desktop-cards [data-offset="0"]')?.getBoundingClientRect()
                  return card && box.left > card.left && box.right < card.right && box.top > card.top && box.bottom < card.bottom &&
                    getComputedStyle(hint, '::before').animationPlayState === 'running' && getComputedStyle(hint, '::before').animationName !== 'none'
                })()
                """;
            await Wait(ready + " && " + warmed);
            await Js("""
                window.fastTitles = []
                window.fastCounts = []
                window.fastStable = true
                function sweep(indices) {
                  slideTo(indices.shift())
                  requestAnimationFrame(() => {
                    // 下一帧先检查刚画出的缩略图，再处理下一次移动，跳出预热范围也必须有图。
                    requestAnimationFrame(() => {
                      const deck = document.querySelector('.desktop-cards')
                      fastTitles.push(deck.querySelector('[data-offset="0"] .choose').title)
                      fastStable &&= !!document.querySelector('.queue-dock .player-frame > .aqua') &&
                        !document.querySelector('.skin-loading')
                      const slots = [...deck.querySelectorAll('.inside [data-slot]')].filter(el => {
                        const rect = el.querySelector('.model').getBoundingClientRect()
                        return getComputedStyle(el).visibility === 'visible' && rect.width > 0 && rect.height > 0
                      })
                      fastCounts.push(new Set(slots.map(el => el.dataset.slot)).size)
                    })
                    if (indices.length) sweep(indices)
                  })
                }
                sweep([5, 6, 1])
                """);
            await Wait("fastTitles.length === 3");
            Console.WriteLine("快速跨卡各帧可见缩略图数 " + (await browser.EvaluateScriptAsync("fastCounts.join(',')")).Result);
            Check(await Js("new Set(fastTitles).size === 3 && fastCounts.every(n => n === 5)"),
                "快速划出预热范围再反向，中央和两侧五张卡片始终有预览");
            await Task.Delay(250);
            Check(await Js($"fastStable && {aqua} && {ready}"),
                "快速跨卡不切换大播放器，拖回后无过时预览或加载提示");
            await Js("slideTo(concertIndex)");
            await Wait($"{centerTitle} === '我们的音乐会' && {busy}");
            await Task.Delay(350);
            Check(await Js(busy), "外部皮肤素材未就绪，中央卡片持续显示加载动画");
            await Capture("desktop-skin-loading", ".desktop-cards");
            await Js("slideTo(1)");
            await Wait($"{aqua} && {ready}");
            Check(true, "拖回已加载皮肤时清除等待提示，无需等待上一款");
            await Js("slideTo(concertIndex)");
            await Wait(busy);
            await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "reduce" }]);
            await Wait("getComputedStyle(document.querySelector('.skin-loading'), '::before').animationName === 'none'");
            Check(await Js("getComputedStyle(document.querySelector('.skin-loading')).opacity === '1'"), "减少动态效果时保留加载文字，停止旋转");
            await Js("slideTo(concertIndex, 'commit')");
            await Wait(zooming + " && !!document.querySelector('.skin-loading')");
            await Js("HTMLImageElement.prototype.decode = originalDecode; releaseArtwork()");
            await Wait(zooming + " && " + ready + " && !!document.querySelector('.queue-dock .layout-player[data-skin-assets]')");
            Check(true, "松手后等待提示回到滑杆，素材就绪后自动消失");
            return;
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_ANCHOR") == "1")
        {
            // 独立的更多按钮占据工具条与皮肤之间的一行，与大画布贴边时的布局一致。
            var dir = Directory.CreateDirectory(Path.Combine(form.Options.Skins.EnsureFolder(), "靠边预览"));
            File.WriteAllText(Path.Combine(dir.FullName, "skin.ini"), """
                [Window]
                Width=880
                Height=556
                [Play]
                X=410
                Y=472
                """);
            await Click(".refresh-skins");
            await PickSkin("靠边预览");
            await Scale(71);
            await Click(".settings-close");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            const string skinBox = ".queue-dock .layout-player";
            const string zoom = ".desktop-bar [aria-label=皮肤缩放]";
            var anchorArea = Screen.FromControl(form).WorkingArea;
            async Task SamePosition(Rectangle before, string label)
            {
                await Task.Delay(180);
                var after = await ScreenBox(skinBox);
                Check(Math.Abs(before.Left - after.Left) <= 2 && Math.Abs(before.Top - after.Top) <= 2 &&
                    before.Size == after.Size, $"{label}，原位置 {before}，实际 {after}");
            }
            foreach (var edge in new[] { anchorArea.Left + 1, anchorArea.Right - 1 })
            {
                await Visible(zoom);
                await WaitForPlayerWindow();
                form.Desktop.MoveTo(new Point(edge, anchorArea.Bottom - 1), new Point(form.Width / 2, form.Height - 1));
                await Task.Delay(200);
                var before = await ScreenBox(skinBox);
                var bar = await ScreenBox(".desktop-bar");
                await MouseClick(zoom);
                await Visible("#desktop-skin-scale");
                await CheckAnchored(bar);
                await SamePosition(before, "贴边打开长滑杆，皮肤不移动");
                await Scale(85);
                await CheckAnchored(bar);
                var scaled = await ScreenBox(skinBox);
                await MouseClick(".scale-panel [aria-label=关闭皮肤缩放]");
                await Visible(zoom);
                await SamePosition(scaled, "变更倍率后收起长滑杆，保持预览位置");
                await Menu("settings");
                await Visible("#skin-scale");
                await SamePosition(scaled, "浮动设置不移动皮肤");
                await Scale(71);
                await Click(".settings-close");
                await Visible(zoom);
                await SamePosition(before, "恢复原倍率并关闭设置后回到原位置");
            }
            return;
        }
        async Task CheckInputs()
        {
            await LoadDemo("调音台");
            await Menu("settings");
            await Scale(75);
            await Click(".settings-close");
            await Menu("desktop");
            await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
            const string zoomButton = ".desktop-bar [aria-label=皮肤缩放]";
            const string zoomSlider = "#desktop-skin-scale";
            await Visible(".desktop-bar .grip");
            await Visible(zoomButton);
            await Capture("desktop-scale-button", ".desktop-bar");
            var initialBar = await ScreenBox(".desktop-bar");
            await MouseClick(zoomButton);
            await Visible(zoomSlider);
            await Wait("document.querySelector('#desktop-skin-scale').value === '75'");
            await CheckAnchored(initialBar);
            await Capture("desktop-scale", ".scale-panel");
            var previewBounds = form.Bounds;
            Check(await Js("""
                (() => {
                  const slider = document.querySelector('#desktop-skin-scale')
                  const rect = slider.getBoundingClientRect()
                  window.scaleRect = [rect.left, rect.top, rect.width].join()
                  const panel = slider.closest('.scale-panel')
                  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
                  window.panelAlpha = () => {
                    ctx.clearRect(0, 0, 1, 1)
                    ctx.fillStyle = getComputedStyle(panel).backgroundColor
                    ctx.fillRect(0, 0, 1, 1)
                    return ctx.getImageData(0, 0, 1, 1).data[3]
                  }
                  window.restAlpha = panelAlpha()
                  slider.addEventListener('mousedown', () => { window.dragAlpha = panelAlpha() }, { once: true })
                  if (getComputedStyle(document.querySelector('.desktop-bar')).opacity !== '0' ||
                      getComputedStyle(panel).opacity !== '1' || restAlpha <= 0 || restAlpha >= 255) return false
                  return rect.width > 350 && document.activeElement === slider && !document.querySelector('.settings-card')
                })()
                """), "单个工具条按钮打开独立长滑杆并获得焦点");
            await MouseClick(zoomSlider, 65);
            await Wait("""
                (() => {
                  const value = document.querySelector('#desktop-skin-scale').valueAsNumber
                  const width = document.querySelector('.queue-dock .layout-player').getBoundingClientRect().width
                  return value > 125 && document.querySelector('.skin-scale output').textContent === value + '%' &&
                    Math.abs(width - Math.min(580 * value / 100, innerWidth)) < 1
                })()
                """);
            Check(await Js("window.dragAlpha > 0 && dragAlpha < restAlpha && panelAlpha() === restAlpha"),
                "长滑杆仅底板半透明，按住时更透明，松开恢复");
            await Capture("desktop-scale-overlap", ".scale-panel");
            await MouseClick(".scale-panel .skin-scale button");
            await Wait("document.querySelector('#desktop-skin-scale').value === '100'");
            await Scale(50);
            await Scale(200);
            await CheckAnchored(initialBar);
            Check(form.Bounds == previewBounds && await Js("""
                (() => {
                  const rect = document.querySelector('#desktop-skin-scale').getBoundingClientRect()
                  return window.scaleRect === [rect.left, rect.top, rect.width].join()
                })()
                """), "拖动长滑杆实时改变皮肤宽度，重置与两端倍率不移动窗口或滑杆");
            await Scale(95);
            await MouseClick(".scale-panel [aria-label=关闭皮肤缩放]");
            await Visible(zoomButton);
            Check(await Js("getComputedStyle(document.querySelector('.desktop-bar')).opacity === '1'"),
                "收起滑杆后工具条恢复不透明");
            await Menu("settings");
            await Wait("document.querySelector('#skin-scale').value === '95'");
            await PickSkin("经典简约");
            var originalScale = (int)(await browser.EvaluateScriptAsync("document.querySelector('#skin-scale').valueAsNumber")).Result;
            await Scale(50);
            await Click(".settings-close");
            await WaitForPlayerWindow();
            await Visible(zoomButton);
            await MouseClick(zoomButton);
            await Visible(zoomSlider);
            await Wait("document.querySelector('#desktop-skin-scale').value === '50'");
            var input = browser.GetBrowser().GetHost();
            input.SendKeyEvent(new KeyEvent { Type = KeyEventType.RawKeyDown, WindowsKeyCode = (int)Keys.Escape });
            input.SendKeyEvent(new KeyEvent { Type = KeyEventType.KeyUp, WindowsKeyCode = (int)Keys.Escape });
            await Wait("!document.querySelector('.scale-panel')");
            await Menu("settings");
            await Scale(originalScale);
            await PickSkin("调音台");
            await Wait("document.querySelector('#skin-scale').value === '95'");
            await Scale(75);
            await Click(".settings-close");
            await Visible(".desktop-bar .pin");
            Check(true, "桌面缩放与设置同步，切换皮肤保留各自倍率，关闭按钮和 Esc 均可返回");
            var working = Screen.FromControl(form).WorkingArea;
            await WaitForPlayerWindow();
            var prior = form.Bounds;
            form.Desktop.MoveTo(new Point(working.Left + 1, working.Top + 1), new Point(form.Width / 2, form.Height));
            await Visible(zoomButton);
            var edgeBar = await ScreenBox(".desktop-bar");
            await MouseClick(zoomButton);
            await Visible(zoomSlider);
            await CheckAnchored(edgeBar);
            await Scale(200);
            await Visible(zoomSlider);
            await CheckAnchored(edgeBar);
            await Scale(75);
            await Visible(zoomSlider);
            await CheckAnchored(edgeBar);
            var playPoint = (await browser.EvaluateScriptAsync("""
                (() => {
                  const play = document.querySelector('.queue-dock .mp-play')
                  const r = play.getBoundingClientRect()
                  const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2)
                  window.previewHitPlay = false
                  play.addEventListener('click', () => { window.previewHitPlay = true }, { once: true })
                  return [x, y].join(',')
                })()
                """)).Result.ToString()!.Split(',').Select(int.Parse).ToArray();
            input.SendMouseClickEvent(playPoint[0], playPoint[1], MouseButtonType.Left, false, 1, CefEventFlags.LeftMouseButton);
            input.SendMouseClickEvent(playPoint[0], playPoint[1], MouseButtonType.Left, true, 1, CefEventFlags.None);
            await Visible(zoomButton);
            form.Desktop.MoveTo(new Point(prior.Left + prior.Width / 2, prior.Bottom - 1), new Point(prior.Width / 2, prior.Height - 1));
            Check(await Js("!document.querySelector('.scale-panel') && !window.previewHitPlay"), "点击下方预览只关闭缩放面板，不触发播放键");
            const string fader = "[data-input=\"shape.volume\"]";
            await Visible(fader);
            await MouseClick(fader, 0, -55);
            await Wait("document.querySelector('[data-input=\"shape.volume\"]').ariaValueNow === '100'");
            await MouseClick(fader, 0, 55);
            await Wait("document.querySelector('[data-input=\"shape.volume\"]').ariaValueNow === '0'");
            await MouseClick(fader);
            Check(!await InRegion(368d / 580, .5) && await InRegion(561d / 580, .5),
                "调音台在 75% 下推杆拖出两端仍可调节，右缘可命中，表面间隙穿透");
            await Click(".desktop-bar [aria-label=退出桌面模式]");
            await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
        }
        if (Environment.GetEnvironmentVariable("MP_CHECK_INPUTS") == "1")
        {
            await Click(".settings-close");
            await CheckInputs();
            return;
        }
        await Wait("document.querySelectorAll('.skin-card .thumbnail img.snapshot').length === 3");
        await MouseClick(".skin-carousel .previous");
        await Wait("document.querySelector('.skin-card .choose[aria-pressed=true]').title === '小 测试'");
        await Scale(125);
        await PickSkin("经典简约");
        Check(await Js("document.querySelector('#skin-scale').value === '100'"), "切换皮肤独立记忆缩放");
        await MouseClick(".skin-card .choose[aria-pressed=true]", 100);
        await Wait("document.querySelector('#skin-scale').value === '125'");
        Check(true, "卡片循环切换，拖动仅翻一张并保留原倍率");
        await MouseClick(".skin-carousel .track", wheel: -120);
        await Wait("document.querySelector('.skin-card .choose[aria-pressed=true]').title === '经典简约'");
        await MouseClick(".skin-carousel .track", wheel: 120);
        await Wait("document.querySelector('#skin-scale').value === '125'");
        Check(await Js("document.querySelector('.settings-body').scrollTop === 0"),
            "卡片区滚轮向下循环到首款、向上回到末款，设置页保持原位");
        await Wait("getComputedStyle(document.querySelector('.mp-player')).backgroundImage.includes('skin://images/')");
        Check(await Js("!!document.querySelector('.mp-play svg')"), "单张背景生效，未提供按钮时保留默认图标");
        var hover = Path.Combine(folder, "play-hover.png");
        var pressed = Path.Combine(folder, "play-pressed.png");
        File.Copy(background, hover);
        File.WriteAllText(pressed, "broken");
        await Click(".refresh-skins");
        await Wait("document.querySelector('.mp-play .mp-art-hover')?.naturalWidth === 1");
        Check(await Js("""
            getComputedStyle(document.querySelector('.mp-play svg')).display !== 'none' &&
            getComputedStyle(document.querySelector('.mp-play .mp-art-hover')).display === 'none' &&
            !document.querySelector('.mp-play .mp-art-pressed')
            """), "只有悬停图时禁用键仍显示原图标，损坏的按下图单独忽略");
        File.Move(hover, hover + ".bak");
        File.Move(pressed, pressed + ".bak");
        File.Copy(background, play);
        var mask = Path.Combine(folder, "cover-mask.png");
        File.Copy(background, mask);
        await Click(".refresh-skins");
        await Wait("document.querySelector('.mp-play .mp-art-normal')?.naturalWidth === 1");
        Check(await Js("!document.querySelector('.mp-play .mp-art-hover')"), "刷新后清除已移除的状态图");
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
        File.Move(play, play + ".bak");
        File.Move(background, background + ".bak");
        await Click(".refresh-skins");
        await Wait("!document.querySelector('.mp-player[data-skin-assets]')");
        Check(await Js($"window.savedSkin.startsWith('external:') && {saved} === window.savedSkin"), "移除皮肤不改写存档");
        File.Move(background + ".bak", background);
        await SeedQueue();
        await Wait("!!document.querySelector('.mp-player[data-skin-assets]')");
        Check(true, "重启页面后按原偏好自动恢复外部皮肤");
        await Menu("settings");
        Check(await Js("document.querySelector('#skin-scale').value === '125' && getComputedStyle(document.querySelector('.mp-player')).zoom === '1.25'"),
            "页面重载后恢复模板倍率");
        await Click(".skin-scale button");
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
        await Click(".skin-preview");
        await Wait("document.querySelector('.skin-preview').checked");
        await Click(".settings-close");
        await Task.Delay(650);
        File.WriteAllText(ini, splitLayout);
        await Wait("document.querySelectorAll('.queue-dock .layout-player [data-desktop-surface]').length === 2");
        await Menu("settings");
        var css = Path.Combine(folder, "skin.css");
        File.WriteAllText(css, "[data-part=play] {rotate: 9deg}");
        await Wait("getComputedStyle(document.querySelector('.layout-player [data-part=play] > .visual')).rotate === '9deg'");
        File.Delete(css);
        await Wait("!document.querySelector('.queue-dock .layout-player[data-mp-css]')");
        Check(true, "制作模式下新增和移除 skin.css 自动生效");
        File.WriteAllText(ini, splitLayout.Replace("X=24", "X=410"));
        await Wait("document.querySelector('.skin-issues')?.textContent.includes('第 16 行 [Play]')");
        Check(await Js("document.querySelectorAll('.queue-dock .layout-player [data-desktop-surface]').length === 2"),
            "制作模式关闭设置后仍刷新，坐标错误标出行号并保留上次布局");
        File.WriteAllText(ini, splitLayout + "\n[Image.Light]\nSource=art-2.png\nSpinRMP=8");
        await Wait("document.querySelector('.skin-issues')?.textContent.includes('SpinRMP') && document.querySelector('.skin-issues').textContent.includes('art-2.png')");
        var decoration = Path.Combine(folder, "art-2.png");
        File.Copy(background, decoration);
        await Wait("document.querySelector('.layout-player .decoration')?.naturalWidth === 1");
        File.WriteAllText(ini + ".tmp", splitLayout);
        File.Move(ini + ".tmp", ini, true);
        await Wait("!document.querySelector('.skin-issues') && !document.querySelector('.layout-player .decoration')");
        Check(true, "自动刷新缺图、未知属性、补图及替换保存");
        await Click(".skin-preview");
        await Wait("!document.querySelector('.skin-preview').checked");
        File.Move(decoration, decoration + ".bak");
        await Click(".settings-close");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".mp-play");
        await Visible(".more-btn");
        await DragEdge(".layout-player [data-part=\"surface.right\"]", false, 43);
        await Wait("Math.abs(document.querySelector('.layout-player').getBoundingClientRect().width - 516) < 1");
        Check(await Js("Math.abs(document.querySelector('.layout-player').getBoundingClientRect().height - 120) < 1"),
            "右边缘拖动放大到 120%，保持设计宽高比");
        await Visible(".more-btn");
        var gapPoint = (await browser.EvaluateScriptAsync("""
            (() => {
              const [a,b] = [...document.querySelectorAll('.queue-dock .layout-player [data-desktop-surface]')].map(el => el.getBoundingClientRect())
              return [Math.round((a.right+b.left)*devicePixelRatio/2),Math.round((a.top+a.bottom)*devicePixelRatio/2)].join(',')
            })()
            """)).Result.ToString()!.Split(',');
        Check(!form.Region!.IsVisible(int.Parse(gapPoint[0]), int.Parse(gapPoint[1])), "独立表面间的空隙不拦截鼠标");
        await Menu("settings");
        await Visible(".settings-close");
        await Click(".edit-css");
        await Visible(".css-editor .back");
        await Visible(".css-editor textarea");
        await MouseClick(".css-editor .open-reference");
        await Visible(".skin-reference input");
        await Visible(".skin-reference .insert");
        await Visible(".skin-reference .save-reference");
        Check(await Js("typeof window.hostApi.exportSkinReference === 'function' && document.querySelector('.skin-reference select').value === 'md'"),
            "桌面速查表可另存，默认 Markdown，客户端导出方法已绑定");
        await Js("window.hostApi.exportSkinReference('demo', 'ini').then(r => window.refusedFormat = !JSON.parse(r).ok)");
        await Wait("window.refusedFormat === true");
        await Wait("document.querySelector('.skin-reference[open]')?.textContent.includes('var(--mp-progress)') === true");
        await Capture("skin-reference");
        await MouseClick(".skin-reference .top button");
        await Wait("!document.querySelector('.skin-reference[open]')");
        await MouseClick(".css-editor .back");
        await Visible(".settings-close");
        await Click(".edit-layout");
        await Visible(".layout-editor .back");
        await Visible(".layout-editor .design");
        await MouseClick(".layout-editor .open-reference");
        await Visible(".skin-reference nav button");
        await Visible(".skin-reference select");
        await Visible(".skin-reference .save-reference");
        await Wait("document.querySelector('.skin-reference[open]')?.textContent.includes('[play]') === true");
        await MouseClick(".skin-reference .top button");
        await Wait("!document.querySelector('.skin-reference[open]')");
        await MouseClick(".layout-editor .back");
        await Visible(".settings-close");
        await Scale(50);
        await Visible("#skin-scale");
        await Wait("document.querySelector('.layout-player').getBoundingClientRect().width === 215");
        await Visible(".mp-play", preview: true);
        await Click(".settings-close");
        await Wait("document.querySelector('.layout-player').getBoundingClientRect().width === 215");
        await Visible(".mp-play");
        await Visible(".more-btn");
        await DragEdge(".layout-player [data-part=\"surface.left\"]", true, -43);
        await Wait("Math.abs(document.querySelector('.layout-player').getBoundingClientRect().width - 301) < 1");
        await Menu("settings");
        await Visible("#skin-scale");
        var previewBounds = form.Bounds;
        await Scale(200);
        await Wait("Math.abs(document.querySelector('.layout-player').getBoundingClientRect().width - Math.min(860, screen.availWidth)) < 1");
        await Visible(".mp-play", preview: true);
        await Visible("#skin-scale");
        Check(form.Bounds == previewBounds, "放大至 200% 时设置窗口不跟随滑杆移动");
        await Click(".settings-close");
        await Wait("Math.abs(document.querySelector('.layout-player').getBoundingClientRect().width - Math.min(860, screen.availWidth)) < 1");
        await Visible(".more-btn");
        await Menu("settings");
        await Click(".skin-scale button");
        File.WriteAllText(ini, """
            [Window]
            Width=400
            Height=200
            Group=extend
            ClosedWidth=240
            ClosedHeight=100
            [Play]
            X=20
            Y=26
            [Toggle.extend]
            X=290
            ClosedX=130
            Y=132
            ClosedY=32
            [More]
            X=350
            ClosedX=190
            Group=extend
            Y=32
            """);
        await Click(".refresh-skins");
        await Wait("!!document.querySelector('.queue-dock .layout-player.folding')");
        await Click(".settings-close");
        const string foldingCanvas = ".queue-dock .layout-canvas";
        const string handle = ".queue-dock [data-part=\"toggle.extend\"] button";
        await Visible(handle);
        await DragEdge(foldingCanvas, false, 24);
        await Wait("Math.abs(document.querySelector('.layout-canvas').getBoundingClientRect().width - 288) < 1");
        await Visible(handle);
        var foldedBounds = form.Bounds;
        var wing = (await browser.EvaluateScriptAsync("""
            (() => {
              const r = document.querySelector('.layout-player').getBoundingClientRect()
              return [r.right - 36, r.top + r.height / 2].map(n => Math.round(n * devicePixelRatio)).join(',')
            })()
            """)).Result.ToString()!.Split(',');
        bool InWing() => form.Region!.IsVisible(int.Parse(wing[0]), int.Parse(wing[1]));
        await Wait("true", () => !InWing());
        await MouseClick(handle, dx: 80);
        await Wait("Math.abs(document.querySelector('.layout-canvas').getBoundingClientRect().width - 480) < 1", InWing);
        Check(form.Bounds == foldedBounds && await Js("Math.abs(document.querySelector('.layout-canvas').getBoundingClientRect().height - 240) < 1"),
            "画布同时增宽和增高，保持桌面窗口外框稳定");
        await Visible(".more-btn");
        await MouseClick(handle);
        await Wait("Math.abs(document.querySelector('.layout-canvas').getBoundingClientRect().width - 288) < 1", () => !InWing());
        Check(true, "伸缩画布在收起时拖边放大到 120%，原生区域随拨片展开并在收起后恢复穿透");
        await Menu("settings");
        await Click(".skin-scale button");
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
        await PickSkin("经典简约");
        File.Move(background, background + ".bak");
        await Click(".refresh-skins");
        await Wait($"document.querySelector('{skinPicker}').childElementCount === 2");
        await Click(".settings-close");
        var original = form.Bounds;
        var minimum = form.MinimumSize;
        await Js("window.testFrame = document.querySelector('.player-frame'); true");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Menu("settings");
        await Scale(50);
        await Visible(".mp-play", preview: true);
        await Visible("#skin-scale");
        await Click(".settings-close");
        await Wait("Math.abs(document.querySelector('.mp-player').getBoundingClientRect().width - 370) < 1");
        await Visible(".mp-play");
        await Visible(".more-btn");
        await Menu("settings");
        await Click(".skin-scale button");
        await Visible(".mp-play", preview: true);
        await Click(".settings-close");
        await Wait("Math.abs(document.querySelector('.mp-player').getBoundingClientRect().width - 740) < 1");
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
        using (var overlay = new Form
        {
            StartPosition = FormStartPosition.Manual, Bounds = collapsed, TopMost = true,
            ShowInTaskbar = false, Opacity = 0, FormBorderStyle = FormBorderStyle.None,
        })
        {
            var bounds = form.Bounds;
            overlay.Show();
            Check(IsAbove(overlay, form), "另一扇置顶窗口盖住播放器");
            var active = Form.ActiveForm;
            await Wait("true", () => IsAbove(form, overlay));
            Check(Form.ActiveForm == active && bounds == form.Bounds, "自动恢复置顶不激活或移动播放器");
        }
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
        await MouseClick(".skin-carousel .next");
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
        async Task CheckTemplateDrag(bool left)
        {
            await Js("window.unscaledWidth = document.querySelector('.aqua').getBoundingClientRect().width");
            await DragEdge(".aqua", left, left ? 45 : -45);
            // 倍率存为整数百分比，允许半个百分比的舍入差。
            await Wait("Math.abs(document.querySelector('.aqua').getBoundingClientRect().width - unscaledWidth + 90) < 6");
            await Menu("settings");
            await Click(".skin-scale button");
            await Click(".settings-close");
            await Wait("Math.abs(document.querySelector('.aqua').getBoundingClientRect().width - unscaledWidth) < 1");
        }
        await CheckTemplateDrag(false);
        form.WindowState = FormWindowState.Maximized;
        await Menu("compact");
        await CheckTemplateDrag(true);
        Check(true, "完整和紧凑模式下，随身听支持边缘拖动缩小与重置");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".desktop-bar .pin");
        Check(form.TopMost, "手动退出后重新进入桌面模式保留图钉");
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
        await Js("window.beforePinnedReload = true");
        browser.Reload();
        await Wait("!window.beforePinnedReload && document.querySelector('.desktop-bar .pin')?.ariaPressed === 'true'",
            () => form.Desktop.Active && form.TopMost);
        Check(true, "重新加载后恢复桌面模式和置顶");
        await Click(".desktop-bar .pin");
        await Wait("true", () => !form.TopMost);
        await Task.Delay(700);
        Check(!form.TopMost, "取消置顶后停止恢复");
        browser.Reload();
        await Wait("!!document.querySelector('.is-compact')", () => !form.Desktop.Active);
        Check(!form.TopMost && form.Region == null && form.WindowState == FormWindowState.Maximized,
            "取消置顶后刷新恢复普通窗口和紧凑偏好");

        // 复用队列中的测试曲目，真实 stream:// 解码，每 15 秒换频段，45 秒后静音。
        browser.SetZoomLevel(0);
        async Task SetUpAudio()
        {
            const uint pcmSize = VirtualWaveStream.SampleRate * VirtualWaveStream.FrameSize * 120;
            var header = (byte[])typeof(VirtualWaveStream).GetMethod("CreateHeader", BindingFlags.NonPublic | BindingFlags.Static)!
                .Invoke(null, [pcmSize])!;
            var path = Path.Combine(form.Options.UserDataDir, "bands.wav");
            using (var writer = new BinaryWriter(File.Create(path)))
            {
                writer.Write(header);
                const int rate = VirtualWaveStream.SampleRate;
                foreach (var hz in new[] { 100, 1000, 8000 })
                    for (var i = 0; i < rate * 15; i++)
                    {
                        var sample = (short)(i % rate < rate / 2 ? 6400 * Math.Sin(2 * Math.PI * hz * i / rate) : 0);
                        writer.Write(sample);
                        writer.Write(sample);
                    }
                writer.BaseStream.SetLength(header.Length + pcmSize);
            }
            await Js($$"""
                window.hostApi.resolveMedia = async (_, url) => JSON.stringify({ok:true, streamUrl:
                  url.endsWith('/second') ? '{{StreamRegistry.RegisterLocalFile(path)}}' : '{{StreamRegistry.RegisterLocalFile(path)}}'})
                window.part = key => document.querySelector('[data-part="' + key + '"]')
                window.angle = key => {
                  const matrix = new DOMMatrix(getComputedStyle(part('shape.' + key)).transform)
                  return Math.atan2(matrix.b, matrix.a) * 180 / Math.PI
                }
                """);
        }
        await SetUpAudio();
        await SetUpInputs();
        async Task LoadDemo(string name, bool hasDecoration = true, string? source = null)
        {
            var dir = Path.Combine(form.Options.Skins.EnsureFolder(), name);
            static void CopyFiles(string from, string to)
            {
                Directory.CreateDirectory(to);
                foreach (var file in Directory.GetFiles(from)) File.Copy(file, Path.Combine(to, Path.GetFileName(file)));
            }
            source ??= Path.Combine("examples", "skins", name);
            CopyFiles(source, dir);
            var variants = Path.Combine(source, "variants");
            if (Directory.Exists(variants))
                foreach (var child in Directory.GetDirectories(variants))
                    CopyFiles(child, Path.Combine(dir, "variants", Path.GetFileName(child)));
            if (await Js("!!document.querySelector('.settings-btn')")) await Click(".settings-btn");
            else await Menu("settings");
            await Click(".refresh-skins");
            await PickSkin(name);
            await Click(".settings-close");
            if (hasDecoration) await Wait("document.querySelector('.decoration')?.naturalWidth > 0");
        }
        async Task<byte[]> Screenshot(string selector)
        {
            var rect = (await browser.EvaluateScriptAsync($$"""
                (() => {
                  const el = document.querySelector('{{selector}}') ?? document.querySelector('.queue-dock .player-frame').firstElementChild
                  const r = el.getBoundingClientRect()
                  return [r.left,r.top,r.width,r.height,devicePixelRatio].join(',')
                })()
                """)).Result.ToString()!.Split(',').Select(s => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture)).ToArray();
            var result = await devTools.Page.CaptureScreenshotAsync(clip: new CefSharp.DevTools.Page.Viewport
                { X = rect[0], Y = rect[1], Width = rect[2], Height = rect[3], Scale = 1 / rect[4] });
            return result.Data;
        }
        async Task Capture(string name, string selector = ".css-editor, .layout-editor, .queue-dock [data-desktop-mask].layout-canvas")
        {
            Directory.CreateDirectory("artifacts/ui-check");
            File.WriteAllBytes($"artifacts/ui-check/{name}.png", await Screenshot(selector));
        }
        async Task<Form> CheckSkinEdge()
        {
            var canvas = await ScreenBox(".queue-dock .layout-canvas");
            var edge = form.OwnedForms.Single(f => f.Visible && f.Region != null && f is not SkinDragSurface);
            Check(Math.Abs(edge.Left - canvas.Left) <= 1 && Math.Abs(edge.Top - canvas.Top) <= 1 &&
                Math.Abs(edge.Width - canvas.Width) <= 1 && Math.Abs(edge.Height - canvas.Height) <= 1 &&
                !edge.Region!.IsVisible(edge.Width / 2, edge.Height / 2),
                "透明边缘与皮肤物理尺寸对齐，不覆盖中央控件");
            return edge;
        }
        async Task<bool> InRegion(double x, double y)
        {
            var r = await browser.EvaluateScriptAsync($$"""
                (() => {
                  const b = document.querySelector('.layout-canvas').getBoundingClientRect()
                  return [b.left + b.width * {{x.ToString(System.Globalization.CultureInfo.InvariantCulture)}},
                          b.top + b.height * {{y.ToString(System.Globalization.CultureInfo.InvariantCulture)}}]
                    .map(v => Math.round(v * devicePixelRatio)).join(',')
                })()
                """);
            var point = r.Result.ToString()!.Split(',').Select(int.Parse).ToArray();
            return form.Region!.IsVisible(point[0], point[1]);
        }
        // 可选原包验证，不把第三方素材放进仓库。
        if (Environment.GetEnvironmentVariable("WMP_SKINS") is { Length: > 0 } imported)
        {
            foreach (var (folderName, label, effect) in new[] {
                ("WMP Da Vinci", "Da Vinci · 达芬奇", "bars"),
                ("WMP Headspace", "Headspace · 绿色人头", "vortex") })
            {
                await LoadDemo(label, false, Path.Combine(imported, folderName));
                await Wait($"!!document.querySelector('[data-desktop-mask] .{effect}')");
                await MouseClick(".mp-play");
                await Wait("parseFloat(getComputedStyle(part('visualizer')).getPropertyValue('--mp-energy')) > .1");
                await Capture(effect);
                await Menu("desktop");
                await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
                await Visible(".mp-play");
                await Visible(".more-btn");
                await Task.Delay(300);
                Check(!await InRegion(.08, .12) && await InRegion(.55, .55), label + " 透明角穿透，屏幕在原生区域内");
                var beforeScale = form.Width;
                browser.SetZoomLevel(.5);
                await Wait("true", () => form.Width > beforeScale);
                await Visible(".mp-play");
                Check(!await InRegion(.08, .12) && await InRegion(.55, .55), label + " 缩放后保留异形区域");
                await CheckSkinEdge();
                browser.SetZoomLevel(0);
                await Wait("true", () => form.Width == beforeScale);
                if (effect == "vortex")
                {
                    const string left = "[data-part=\"toggle.handleaudio\"] button";
                    const string right = "[data-part=\"toggle.handletrack\"] button";
                    const string fx = "[data-part=\"toggle.fx\"] button";
                    async Task CaptureState(string state, bool audio, bool track)
                    {
                        await Task.Delay(260);
                        Check(await InRegion(.1, .4) == audio && await InRegion(.9, .4) == track,
                            "Headspace 原生区域 " + state);
                        await Visible(left);
                        await Visible(right);
                        if (audio) await Visible(".mp-volume-range");
                        if (track) await Visible(".embedded-queue select");
                        await Capture(state);
                        await MouseClick(fx);
                        await Wait("!!part('effects')");
                        await Capture(state + "-fx");
                        await MouseClick(".effect-selector button:last-child");
                        await Wait("!!document.querySelector('.layout-player .bars')");
                        await MouseClick(".effect-selector button:first-child");
                        await Wait("!!document.querySelector('.layout-player .vortex')");
                        await MouseClick("[data-part=\"toggle.dismiss\"] button");
                        await Wait("!part('effects')");
                    }
                    await CaptureState("headspace", false, false);
                    await MouseClick(left);
                    await CaptureState("left", true, false);
                    await MouseClick(right);
                    await CaptureState("drawers", true, true);
                    await MouseClick(".mp-volume-range");
                    await Wait("Math.abs(document.querySelector('.mp-volume-range').value - .5) < .08");
                    await MouseClick(".embedded-tracks button:not(.current)");
                    await Wait("document.querySelector('.embedded-tracks .current')?.textContent.includes('林间晨光')");
                    Check(true, "内嵌队列切换歌曲，原生音量滑杆响应鼠标");
                    await MouseClick("[data-part=\"toggle.closeaudio\"] button");
                    await CaptureState("right", false, true);
                    await MouseClick("[data-part=\"toggle.track\"] button");
                    await Wait("!part('queue')");
                    await MouseClick("[data-part=stop] button");
                    await Wait("!!document.querySelector('.layout-player[data-state=paused]') && +part('progress').querySelector('input').value < .1");
                    await MouseClick(".mp-play");
                    await Wait("!!document.querySelector('.layout-player[data-state=playing]')");
                }
                await MouseClick(".mp-play");
                await Wait("!!document.querySelector('.layout-player[data-state=paused]')");
                await Click(".desktop-bar [aria-label=退出桌面模式]");
                await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
            }
            return;
        }
        await CheckInputs();
        // 直接使用编辑器内置的两份模板，在独立 profile 内组合出可点按的布局。
        var localDemo = Directory.CreateDirectory(Path.Combine(form.Options.UserDataDir, "local-demo")).FullName;
        var templates = Path.Combine("renderer", "src", "skins", "editor", "templates");
        File.WriteAllText(Path.Combine(localDemo, "skin.ini"),
            "[Skin]\nName=组件联动\n[Window]\nWidth=724\nHeight=244\n[Play]\nX=14\nY=188\n[More]\nX=668\nY=194\n" +
            File.ReadAllText(Path.Combine(templates, "pages.ini")) + "\n" +
            File.ReadAllText(Path.Combine(templates, "linked.ini")).Replace("[Container.browser]", "[Container.browser]\nX=292"));
        await LoadDemo("组件联动", hasDecoration: false, source: localDemo);
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await MouseClick("[data-part=\"label.infotab\"]");
        await MouseClick("[data-part=\"label.details\"]");
        await Wait("!!part('label.clock')?.getClientRects().length && part('label.clock').innerText.includes('/')");
        await Visible("[data-part=\"list.directory\"] .queue-row");
        await MouseClick("[data-part=\"list.directory\"] .queue-row");
        await Wait("!!part('list.directory')?.querySelector('.selected') && !part('list.songs')?.innerText.includes('请选择歌单')");
        await MouseClick("[data-part=\"label.listtab\"]");
        await Visible("[data-part=\"list.library\"] .queue-row");
        await MouseClick("[data-part=\"label.infotab\"]");
        await Wait("!!part('label.clock')?.getClientRects().length && part('label.clock').innerText.includes('/')");
        Check(await Js("!!part('list.directory')?.querySelector('.selected') && !part('list.directory')?.querySelector('.return')"),
            "桌面模板切页保留详情，双栏歌单只在另一栏显示歌曲");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
        await LoadDemo("随身唱片架", hasDecoration: false);
        await Menu("settings");
        await Scale(75);
        await Click(".settings-close");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        const string directoryRow = "[data-part=\"list.directory\"] .queue-row";
        await Visible(directoryRow);
        await MouseClick(directoryRow);
        await Visible(".embedded-queue .return");
        await MouseClick(".embedded-queue .return");
        await Visible(directoryRow);
        Check(await Js("document.querySelectorAll('.queue-dock .collection').length === 3"),
            "随身唱片架在 75% 下同时显示三份列表，歌单可以进入和返回");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
        await LoadDemo("机芯", hasDecoration: false);
        await Wait("part('play')?.parentElement.dataset.part === 'container.reel'");
        await Menu("settings");
        await Scale(75);
        await Click(".settings-close");
        await Menu("desktop");
        await Wait("!!document.querySelector('.desktop-bar')", () => form.Desktop.Active);
        await Visible(".mp-play");
        await Visible(".more-btn");
        await MouseClick("[data-part=\"toggle.mix\"] button");
        await Wait("Math.abs(part('volume').getBoundingClientRect().left - part('container.slot').getBoundingClientRect().left - 7.5) < 1");
        await Visible(".mp-volume-range");
        Check(!await InRegion(464d / 600, .5) && await InRegion(80d / 600, .5) && await InRegion(536d / 600, .5),
            "机芯在 75% 时双表面可操作，中间间隙穿透");
        await Capture("movement");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);

        await Menu("settings");
        await Click(".edit-layout");
        await Click(".layers [data-layer=play]");
        await Js("""
            (() => {
              const parent = document.querySelector('.layout-editor [name=parent]')
              parent.value = 'container.body'
              parent.dispatchEvent(new Event('change', { bubbles: true }))
            })()
            """);
        await Click(".save-layout");
        await Click(".edit-layout");
        await Click(".layers [data-layer=play]");
        await Wait("document.querySelector('.layout-editor [name=parent]')?.value === 'container.body'");
        Check(true, "机芯更换播放键父容器，写入临时皮肤目录后重开仍保留");
        await Click(".layout-editor .back");
        await Click(".settings-close");

        await LoadDemo("IRIS");
        await Menu("settings");
        await Click(".edit-layout");
        await Click(".layers [data-layer=\"surface.left\"]");
        const string irisCondition = ".layout-editor [name=OpenWhen]";
        await Wait($"document.querySelector('{irisCondition}')?.value === 'Playing'");
        await Js($"const cond = document.querySelector('{irisCondition}'); cond.value = 'Muted'; cond.dispatchEvent(new Event('change', {{bubbles:true}}))");
        await Click(".save-layout");
        await Click(".edit-layout");
        await Click(".layers [data-layer=\"surface.left\"]");
        await Wait($"document.querySelector('{irisCondition}')?.value === 'Muted'");
        await Js($"const resetCond = document.querySelector('{irisCondition}'); resetCond.value = 'Playing'; resetCond.dispatchEvent(new Event('change', {{bubbles:true}}))");
        await Click(".save-layout");
        await Click(".settings-close");
        Check(true, "IRIS 单层展开条件可以编辑、保存、重开和恢复");
        await Menu("desktop");
        await Wait("!!document.querySelector('.layout-canvas[data-desktop-mask]')", () => form.Desktop.Active);
        const string irisLatch = ".queue-dock [data-part=\"toggle.console\"] button";
        await Visible(irisLatch);
        async Task CheckWing(bool visible)
        {
            // 抽屉改变画布高度，按当前画布重新取左翼所在的物理坐标。
            var point = (await browser.EvaluateScriptAsync("""
                (() => {
                  const r = document.querySelector('.queue-dock .layout-canvas').getBoundingClientRect()
                  return [r.left + r.width * .17, r.top + r.width * .20].map(n => Math.round(n * devicePixelRatio)).join(',')
                })()
                """)).Result.ToString()!.Split(',').Select(int.Parse).ToArray();
            await Wait("true", () => form.Region?.IsVisible(point[0], point[1]) == visible);
        }
        await CheckWing(false);
        await MouseClick(".mp-play");
        await Wait("!!part('label.live') && !part('volume')");
        await Wait("parseFloat(getComputedStyle(part('shape.needle')).getPropertyValue('--mp-energy')) > .05");
        await CheckWing(true);
        await MouseClick(irisLatch, dy: 32);
        await Visible(".mp-volume-range");
        await Visible(".mp-progress input");
        await MouseClick(".mp-play");
        await Wait("!!part('label.idle') && !!part('volume')");
        await CheckWing(true);
        await MouseClick(irisLatch);
        await Wait("!part('volume')");
        await CheckWing(false);
        Check(true, "IRIS 播放时两翼可见且收到音频电平，下拉展开、暂停保留控制台，收回后恢复穿透");
        await Click(".desktop-bar [aria-label=退出桌面模式]");
        await Wait("!document.querySelector('.is-desktop')", () => !form.Desktop.Active);
        await LoadDemo("潮汐", hasDecoration: false);
        const string tideVisible = """
            document.querySelector('.mp-player[data-state=paused]') &&
            getComputedStyle(document.querySelector('.mp-player')).backgroundImage.includes('radial-gradient') &&
            getComputedStyle(part('play')).backgroundColor === 'rgb(4, 119, 125)'
            """;
        await Wait(tideVisible);
        await Capture("tide-rest");
        await Click(".mp-play");
        const string tideMoving = "getComputedStyle(part('cover')).animationName.endsWith('-tide')";
        await Wait(tideMoving);
        await Wait("part('progress').getAttribute('aria-valuemax') === '120'");
        await Js("window.tidePulse = () => part('cover').getAnimations().find(a => a.animationName?.endsWith('-tide'))?.effect.getComputedTiming().progress");
        await Wait("tidePulse() < .25");
        await Wait("tidePulse() > .47 && tidePulse() < .53");
        await Capture("tide-playing");
        await Js("for (let i=0; i<4; i++) part('progress').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight',shiftKey:true}))");
        await Wait("Number(getComputedStyle(part('cover')).getPropertyValue('--mp-progress')) >= .5");
        await Wait("tidePulse() > .47 && tidePulse() < .53");
        await Capture("tide-half");
        await Js("part('progress').dispatchEvent(new KeyboardEvent('keydown', {key:'Home'}))");
        await Click(".mp-volume button");
        const string tideMuted = """
            part('cover').closest('[data-muted=true]') &&
            getComputedStyle(part('cover')).filter.includes('grayscale(1)') &&
            getComputedStyle(part('cover')).filter.includes('brightness') &&
            getComputedStyle(part('cover')).animationName === 'none'
            """;
        await Wait(tideMuted);
        await Capture("tide-muted");
        await Click(".mp-volume button");
        await Wait(tideMoving);
        await Js("inputValue('.mp-volume-range', 0)");
        await Wait(tideMuted);
        await Js("inputValue('.mp-volume-range', .8)");
        await Wait(tideMoving);
        Check(await Js("getComputedStyle(part('cover')).filter === 'none'"), "潮汐在静音和零音量时变灰变暗，恢复音量后继续呼吸");
        form.WindowState = FormWindowState.Normal;
        form.ClientSize = new Size(1180, 780);
        await Task.Delay(400);
        foreach (var compact in new[] { true, false })
        {
            await MouseClick(".more-btn");
            await MouseClick(".more-panel [data-feature=desktop]");
            await Wait("!!document.querySelector('.mp-player[data-desktop=true]')", () => form.Desktop.Active);
            await Task.Delay(750);
            await Visible(".desktop-bar .grip");
            await Visible(".mp-play");
            Check(form.FormBorderStyle == FormBorderStyle.None && form.Desktop.Active,
                $"潮汐播放时从{(compact ? "紧凑" : "完整")}模式点击更多进入桌面后窗口保持无边框");
            await MouseClick(".desktop-bar [aria-label=退出桌面模式]");
            await Wait(compact ? "!!document.querySelector('.is-compact')" : "!!document.querySelector('.has-shell')", () => !form.Desktop.Active);
            await Menu("compact");
        }
        await Click(".mp-play");
        await Wait(tideVisible);
        Check(true, "潮汐在播放前后保留背景和按键配色，播放中封面发光");
        await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "reduce" }]);
        await Wait(tideVisible);
        await Click(".mp-play");
        await Wait("document.querySelector('.mp-player[data-state=playing]') && getComputedStyle(part('cover')).animationName === 'none'");
        await Click(".mp-play");
        await devTools.Emulation.SetEmulatedMediaAsync(features: []);
        await Wait(tideVisible);
        Check(true, "减少动态效果时仍显示潮汐背景，播放不启动光晕动画");
        await LoadDemo("声浪", hasDecoration: false);
        await Js("""
            window.level = key => parseFloat(getComputedStyle(part('cover')).getPropertyValue('--mp-' + key))
            window.jump = key => part('progress').dispatchEvent(new KeyboardEvent('keydown', {key,shiftKey:true}))
            jump('Home')
            """);
        await Wait("level('energy') === 0");
        await Click(".mp-play");
        await Wait("level('bass') > .3 && level('mid') < .05 && level('treble') < .05 && level('beat') > .15 && parseFloat(getComputedStyle(part('cover')).scale) > 1.03");
        await Capture("music-bass");
        await Click(".mp-volume button");
        await Wait("level('bass') === 0 && level('beat') === 0 && getComputedStyle(part('cover')).filter.includes('grayscale')");
        await Click(".mp-volume button");
        await Wait("level('bass') > .3");
        await Menu("settings");
        const string cssToggle = ".field-row:has(.refresh-skins) + label input";
        await Click(cssToggle);
        await Wait("!part('cover').closest('[data-mp-css]') && !!document.querySelector('.mp-player[data-state=playing]')");
        await Click(cssToggle);
        await Click(".settings-close");
        await Wait("level('bass') > .3");
        await Js("jump('ArrowRight')");
        await Wait("level('mid') > .3 && level('bass') < .05 && level('treble') < .05");
        await Js("jump('ArrowRight')");
        await Wait("level('treble') > .3 && level('bass') < .05 && level('mid') < .05");
        await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "reduce" }]);
        await Wait("level('energy') === 0 && level('treble') === 0");
        await devTools.Emulation.SetEmulatedMediaAsync(features: []);
        await Wait("level('energy') > .25");
        await Js("jump('ArrowRight')");
        await Wait("Number(getComputedStyle(part('cover')).getPropertyValue('--mp-current-time')) > 46 && level('energy') === 0 && level('beat') === 0 && level('treble') === 0");
        await Js("window.previousTitle = part('title').textContent");
        await Click("[data-part=next]");
        await Wait("part('title').textContent !== previousTitle && level('bass') > .3 && level('energy') > .25");
        await Click(".mp-play");
        await Js("jump('Home')");
        await Wait("level('energy') === 0 && !!document.querySelector('.mp-player[data-state=paused]')");
        Check(true, "声浪分辨三个频段与节拍，静音、减少动态、无声段和暂停归零，重开 CSS 和切歌后恢复");
        await LoadDemo("轻触", hasDecoration: false);
        const string cover = ".piece[data-part=cover]";
        await Wait("!!part('cover')?.hasAttribute('data-interactive') && !part('artist')");
        await MouseClick(cover);
        await Wait("!!part('artist')");
        await MouseClick(cover, clicks: 2);
        await Task.Delay(350);
        await Wait("!!part('artist') && !!part('cover').closest('[data-muted=true]')");
        await MouseClick(cover, clicks: 2);
        await Wait("!!part('cover').closest('[data-muted=false]')");
        await Js("window.readVolume = () => +part('volume').querySelector('input').value; window.beforeWheel = readVolume()");
        await MouseClick(cover, wheel: -120);
        await Wait("readVolume() < beforeWheel");
        await MouseClick(cover, wheel: 120);
        await Wait("Math.abs(readVolume() - beforeWheel) < .001");
        await Js("window.beforeHold = part('title').textContent");
        await MouseClick(".piece[data-part=next]", hold: 700);
        await Wait("part('title').textContent === beforeHold && Math.abs(+part('progress').querySelector('input').value - 5) < .1 && !!document.querySelector('.layout-player[data-state=paused]')");
        Check(true, "轻触单击展开、双击仅切换静音、滚轮双向调音量、长按快进且松开不切歌");
        await Menu("settings");
        await Click(".edit-layout");
        await Click(".layers [data-layer=play]");
        await Click(".interaction summary");
        await Wait("document.querySelector('.interaction [name=OnClick]').disabled");
        await Click(".layers [data-layer=cover]");
        await Js("""
            window.bindingField = key => document.querySelector('.interaction [name=' + key + ']')
            window.bindGesture = (key, value) => {
              const field = bindingField(key)
              field.value = value
              field.dispatchEvent(new Event('change', {bubbles:true}))
            }
            """);
        await Wait("bindingField('OnClick').value === 'ToggleGroup:info' && bindingField('OnDoubleClick').value === 'ToggleMute' && !document.querySelector('.design [data-interactive]')");
        await Js("bindGesture('OnClick', '')");
        await Wait("bindingField('OnClick').value === 'ToggleGroup:info' && document.querySelector('.save-layout').disabled");
        await Js("bindGesture('OnDoubleClick', 'SeekBackward')");
        await Click(".layout-editor .undo");
        await Wait("bindingField('OnDoubleClick').value === 'ToggleMute'");
        await Click(".layout-editor .redo");
        await Wait("bindingField('OnDoubleClick').value === 'SeekBackward'");
        await Js("bindGesture('OnClick1', 'ToggleMute')");
        await Wait("!!document.querySelector('.interaction .wait input')");
        await Click(".interaction .wait input");
        await Js("bindGesture('OnClickWhen', 'Unmuted')");
        await Capture("layout-interactions");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor')");
        await Click(".edit-layout");
        await Click(".layers [data-layer=cover]");
        await Wait("bindingField('OnDoubleClick').value === 'SeekBackward' && bindingField('OnWheelUp').value === 'VolumeUp'");
        await Wait("bindingField('OnClickWhen').value === 'Unmuted' && bindingField('OnClick1').value === 'ToggleMute' && document.querySelector('.interaction .wait input').checked");
        await Click(".layout-editor .back");
        await Click(".settings-close");
        await MouseClick(cover, clicks: 2);
        await Wait("+part('progress').querySelector('input').value < .1 && !!part('cover').closest('[data-muted=false]')");
        Check(true, "布局交互可撤销重做、保存重开并实际响应，保留播放键与唯一分组入口");
        await MouseClick(cover);
        await Wait("!!part('artist') && !!part('cover').closest('[data-muted=true]')");
        await MouseClick(cover);
        await Task.Delay(500);
        Check(await Js("!!part('artist') && !!part('cover').closest('[data-muted=true]')"), "组合动作保存重开后展开歌手并静音，静音时不再响应单击");
        await Click(".mp-volume button");
        await Wait("!!part('cover').closest('[data-muted=false]')");
        await LoadDemo("夜航唱片");
        await Wait("Math.abs(angle('arm') + 4) < .1 && getComputedStyle(part('shape.light')).opacity === '0'");
        await Capture("vinyl-rest");
        await Click(".mp-play");
        await Wait("angle('arm') > 12 && getComputedStyle(part('shape.light')).opacity === '1' && document.querySelector('.mp-progress input').max === '120'");
        await Js("inputValue('.mp-progress input', 60)");
        await Wait("angle('arm') > 22.8 && Math.abs(angle('arm') - angle('stylus')) < .1");
        await Capture("vinyl-playing");
        await Menu("settings");
        var vinylDir = Path.Combine(form.Options.Skins.EnsureFolder(), "夜航唱片");
        var vinylIni = Path.Combine(vinylDir, "skin.ini");
        var vinylBefore = File.ReadAllText(vinylIni);
        var vinylArt = File.ReadAllBytes(Path.Combine(vinylDir, "art-1.png"));
        await Click(".edit-layout");
        await Wait("document.querySelector('.design .decoration')?.naturalWidth > 0");
        await Capture("layout-vinyl-editor");
        await Click(".layers [data-layer=play]");
        await Js("document.querySelector('.design').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor')");
        Check(vinylBefore != File.ReadAllText(vinylIni) && File.ReadAllText(vinylIni).Contains("SpinRPM") &&
            vinylArt.SequenceEqual(File.ReadAllBytes(Path.Combine(vinylDir, "art-1.png"))) &&
            await Js("angle('arm') > 12 && !!document.querySelector('.layout-player[data-state=playing]')"),
            "编辑已有唱片布局保留素材、旋转和唱臂动画，队列继续播放");
        await Scale(70);
        await Wait("""
            (() => {
              const w = document.querySelector('.layout-player').getBoundingClientRect().width
              const originY = name => parseFloat(getComputedStyle(part('shape.'+name)).transformOrigin.split(' ')[1])
              return Math.abs(w - 245) < 1 && Math.abs(originY('arm') - originY('stylus') - 136 * w / 350) < .1
            })()
            """);
        await Click(".skin-scale button");
        await Click(".settings-close");
        Check(true, "缩放后唱臂和唱头仍使用同一支点");
        await Click(".mp-play");
        await Wait("Math.abs(angle('arm') + 4) < .1 && getComputedStyle(part('shape.light')).opacity === '0'");
        Check(true, "唱臂跟随本地音频播放和跳转，暂停归位并熄灯");
        await LoadDemo("橘色磁带");
        await Js("inputValue('.mp-volume-range', .75)");
        await Wait("Math.abs(angle('needle') - 65) < .1");
        await Click(".mp-play");
        await Wait("!!document.querySelector('.layout-player.is-playing')");
        Check(await Js("""
            matchMedia('(prefers-reduced-motion: reduce)').matches ||
            ['lefta','righta'].every(name => getComputedStyle(part('shape.'+name)).animationPlayState === 'running') &&
            getComputedStyle(part('shape.lefta')).animationDuration !== getComputedStyle(part('shape.righta')).animationDuration
            """), "两只卷轴以不同转速播放或遵循系统减少动态效果偏好");
        await Capture("tape-playing");
        await Click(".mp-volume button");
        await Wait("Math.abs(angle('needle') + 130) < .1");
        await Click(".mp-volume button");
        await Wait("Math.abs(angle('needle') - 65) < .1");
        await devTools.Emulation.SetEmulatedMediaAsync(features: [new() { Name = "prefers-reduced-motion", Value = "reduce" }]);
        await Wait("matchMedia('(prefers-reduced-motion: reduce)').matches && getComputedStyle(part('shape.needle')).transitionDuration === '0s' && getComputedStyle(part('shape.lefta')).animationName === 'none'");
        Check(true, "音量指针跟随滑杆、静音和取消静音，减少动态效果时关闭过渡和旋转");
        await devTools.Emulation.SetEmulatedMediaAsync(features: []);
        await Menu("settings");
        await PickSkin("经典简约");
        await Click(".edit-css");
        await Click(".css-editor .presets button");
        await Wait("getComputedStyle(document.querySelector('.stage .mp-cover')).animationName.endsWith('-pulse0')");
        await Capture("skin-editor");
        await Click(".css-editor .modes button:nth-child(2)");
        await Click(".css-editor .mute");
        Check(await Js("!!document.querySelector('.stage [data-state=paused][data-muted=true]') && !!document.querySelector('.queue-dock [data-state=playing][data-muted=false]')"),
            "编辑器模拟暂停和静音不影响播放队列");
        await Js("inputValue('.css-editor footer input', '编辑测试')");
        await Click(".save-css");
        await Wait("!document.querySelector('.css-editor') && !!document.querySelector('.queue-dock [data-mp-css]')");
        var copy = Path.Combine(form.Options.Skins.EnsureFolder(), "编辑测试");
        var styleFile = Path.Combine(copy, "skin.css");
        var iniFile = Path.Combine(copy, "skin.ini");
        var originalIni = File.ReadAllText(iniFile);
        Check(File.ReadAllText(styleFile).Contains("@keyframes pulse0"), "从内置模板另存并应用新皮肤");
        await Click(".edit-css");
        await Click(".css-editor .presets button:nth-child(2)");
        await Click(".save-css");
        await Wait("!document.querySelector('.css-editor')");
        Check(File.ReadAllText(styleFile).Contains(":hover") && originalIni == File.ReadAllText(iniFile), "编辑外部皮肤只写 CSS");
        await Click(".edit-css");
        await Click(".css-editor .presets button:nth-child(3)");
        File.WriteAllText(styleFile, "/* 外部修改 */");
        await Click(".save-css");
        Check(File.ReadAllText(styleFile) == "/* 外部修改 */" && await Js("document.querySelector('.css-editor footer').textContent.includes('已变化')"),
            "磁盘冲突时保留外部修改和编辑器草稿");
        Check(form.Options.Skins.SaveCss("..", "", "", ".skin {opacity:1}") != "" &&
            form.Options.Skins.SaveCss("编辑测试", "default", "", "test") != "" &&
            form.Options.Skins.SaveCss("编辑测试", "", "/* 外部修改 */", new string('x', 65537)) != "",
            "拒绝目录穿越、同名副本与超长 CSS");
        await Click(".css-editor .back");
        await Click(".css-editor .discard");
        await Click(".edit-layout");
        await Wait("!!document.querySelector('.layout-editor .design .piece[data-part=cover]')");
        await Capture("layout-start");
        await Js("window.field = name => Number(document.querySelector('.inspect [name=' + name + ']').value)");
        await Js("""
            window.designBox = () => document.querySelector('.design').getBoundingClientRect()
            window.coverCenter = () => { const r = document.querySelector('.design .piece[data-part=cover]').getBoundingClientRect(); return r.left + r.width / 2 }
            window.firstWidth = designBox().width
            window.firstHeight = designBox().height
            window.firstCenter = coverCenter()
            """);
        await MouseClick(".design .piece[data-part=cover]", wheel: 120);
        await Wait("designBox().width > firstWidth && designBox().height > firstHeight && Math.abs(coverCenter()-firstCenter) < 3 && document.querySelector('.layout-editor .undo').disabled");
        await Capture("layout-zoom");
        await MouseClick(".design .piece[data-part=cover]", wheel: -120);
        await Wait("Math.abs(designBox().width-firstWidth) < 2");
        await Js("window.fit = document.querySelector('.bar select'); fit.value = '0'; fit.dispatchEvent(new Event('change',{bubbles:true}))");
        await Click(".layers [data-layer=window]");
        await Wait("document.querySelectorAll('.canvas-selection i').length === 8 && Math.abs(designBox().width-firstWidth) < 2");
        await Capture("layout-canvas");
        await MouseClick(".canvas-selection [data-handle=se]", 12, 12);
        await Wait("field('width') > 640 && field('height') > 144");
        await Click(".layout-editor .undo");
        await Wait("field('width') === 640 && field('height') === 144");
        await MouseClick(".canvas-selection [data-handle=nw]", -11, -9);
        await Wait("field('width') > 640 && field('height') > 144");
        await Click(".layout-editor .undo");
        await Wait("field('width') === 640 && field('height') === 144");
        Check(true, "画布滚轮以鼠标为中心缩放不改草稿，左右对角手柄可调整尺寸并撤销");
        await MouseClick(".design .piece[data-part=cover]", 8, -6);
        await Wait("field('x') > 20 && field('y') < 20 && !!document.querySelector('.layers [data-layer=cover][aria-pressed=true]')");
        await MouseClick(".selection [data-handle=se]", -14, -14);
        await Wait("field('width') < 104 && field('height') < 104");
        await Js("window.editedBox = () => ['x','y','width','height'].map(field).join(','); window.boxBeforeSave = editedBox()");
        await Click(".layout-editor .undo");
        await Wait("field('width') === 104 && field('x') > 20");
        await Click(".layout-editor .redo");
        await Wait("editedBox() === boxBeforeSave");
        await Capture("layout-editor");
        await Js("""
            window.choosePng = color => {
              const c = document.createElement('canvas')
              c.width = c.height = 64
              const ctx = c.getContext('2d')
              ctx.fillStyle = color
              ctx.beginPath(); ctx.arc(32,32,32,0,Math.PI*2); ctx.fill()
              ctx.fillStyle = 'white'
              ctx.beginPath(); ctx.moveTo(25,17); ctx.lineTo(48,32); ctx.lineTo(25,47); ctx.fill()
              const dt = new DataTransfer()
              dt.items.add(new File([Uint8Array.from(atob(c.toDataURL().split(',')[1]), s => s.charCodeAt(0))], 'custom.png', {type:'image/png'}))
              const input = document.querySelector('.picture input[type=file]')
              input.files = dt.files
              input.dispatchEvent(new Event('change',{bubbles:true}))
            }
            choosePng('#126fb2')
            """);
        await Wait("document.querySelector('.design .decoration')?.naturalWidth === 64");
        await Click(".layers [data-layer=play]");
        await Js("choosePng('#6d47ca')");
        await Wait("document.querySelector('.design .mp-play .mp-art-normal')?.naturalWidth === 64");
        await Click(".layout-editor .undo");
        await Wait("!document.querySelector('.design .mp-play .mp-art-normal')");
        await Click(".layout-editor .redo");
        await Wait("document.querySelector('.design .mp-play .mp-art-normal')?.naturalWidth === 64");
        await Capture("layout-pictures");
        Check(!File.Exists(Path.Combine(copy, "art-2.png")), "图片导入仅在预览生效，可撤销和重做");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor') && !!document.querySelector('.queue-dock .layout-player[data-state=playing]')");
        await Click(".edit-layout");
        await Wait("document.querySelector('.design .mp-play .mp-art-normal')?.naturalWidth === 64 && document.querySelector('.design .decoration')?.naturalWidth === 64");
        var pngPath = Path.Combine(copy, "art-2.png");
        Check(File.Exists(pngPath) && File.Exists(Path.Combine(copy, "art-1.png")), "按钮图片和固定封面保存后重新加载");
        var previousPlay = File.ReadAllBytes(pngPath);
        await Click(".picture .toggle-gallery");
        await Click(".picture .gallery [title=\"art-1.png\"]");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor')");
        Check(File.ReadAllBytes(pngPath).SequenceEqual(previousPlay) && File.ReadAllText(iniFile).Contains("PlaySource=art-1.png"),
            "从已有素材替换按钮只更新图层引用");
        await Click(".edit-layout");
        await Click(".picture .toggle-gallery");
        await Click(".picture .gallery [title=\"art-2.png\"]");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor')");
        await Click(".edit-layout");
        await Js("choosePng('#008050')");
        await Wait("document.querySelector('.picture .image-row img')?.src.startsWith('data:image/png')");
        WritePng(pngPath, 12, 12, Color.Red);
        var externalPlay = File.ReadAllBytes(pngPath);
        await Click(".save-layout");
        Check(File.ReadAllBytes(pngPath).SequenceEqual(externalPlay) && await Js("document.querySelector('.layout-editor footer').textContent.includes('art-2.png 已变化')"),
            "图片冲突时保留外部修改和草稿");
        await Click(".layout-editor .undo");
        await Click(".layers [data-layer=cover]");
        Check(await Js("editedBox() === boxBeforeSave") && File.ReadAllText(iniFile).StartsWith(originalIni) &&
            File.ReadAllText(styleFile) == "/* 外部修改 */", "布局拖动缩放、撤销重做、保存重开位置一致，保留 CSS 和原有 INI");
        await MouseClick(".design .piece[data-part=cover]", -6, 4);
        File.AppendAllText(iniFile, "\n; external edit");
        await Click(".save-layout");
        Check(File.ReadAllText(iniFile).EndsWith("; external edit") && await Js("document.querySelector('.layout-editor footer').textContent.includes('已变化')"),
            "布局保存遇到外部修改时保留磁盘文件和草稿");
        await Click(".layout-editor .discard-layout");
        await Click(".layout-editor .discard");
        await PickSkin("经典简约");
        await Click(".edit-layout");
        await Js("inputValue('.layout-editor footer input', '布局测试')");
        await Click(".save-layout");
        await Wait("!document.querySelector('.layout-editor') && !!document.querySelector('.queue-dock .layout-player')");
        Check(File.Exists(Path.Combine(form.Options.Skins.EnsureFolder(), "布局测试", "skin.ini")) &&
            form.Options.Skins.SaveLayout("..", true, "", "x") != "" &&
            form.Options.Skins.SaveLayout("布局测试", true, "", "x") != "" &&
            form.Options.Skins.SaveLayout("布局测试", false, "", new string('中', SkinLibrary.IniLimit / 3 + 1)) != "",
            "内置模板另存布局，拒绝目录穿越、同名副本与超长 INI");
        await CheckComponents();
    }
}
