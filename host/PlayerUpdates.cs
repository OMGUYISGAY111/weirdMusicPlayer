using Velopack;

namespace MusicPlayer.Host;

// 更新地址与包身份由宿主固定。网页只请求操作，不传 URL、可执行路径或启动参数。
internal sealed class PlayerUpdates(UpdateManager manager, Action close)
{
    public const string Feed = "https://github.com/OMGUYISGAY111/weirdMusicPlayer/releases/latest/download/";
    private readonly object gate = new();
    private string phase = "idle";
    private string? error;
    private int percent;
    private UpdateInfo? update;

    internal record Status(string Version, bool Portable, string Phase, string? Target,
        long Size, string? Notes, int Percent, string? Error);

    public Status Run(string action)
    {
        lock (gate)
        {
            if (phase is not ("checking" or "downloading" or "restarting"))
            {
                if (action == "check" && phase != "ready")
                {
                    update = null;
                    error = null;
                    phase = "checking";
                    _ = Task.Run(Check);
                }
                else if (action == "download" && update != null && phase == "available")
                {
                    phase = "downloading";
                    error = null;
                    percent = 0;
                    var next = update;
                    _ = Task.Run(() => Download(next));
                }
                else if (action == "restart" && phase == "ready" && update != null)
                {
                    try
                    {
                        manager.WaitExitThenApplyUpdates(update.TargetFullRelease, silent: false, restart: true,
                            restartArgs: Environment.GetCommandLineArgs().Skip(1).ToArray());
                        phase = "restarting";
                        close();
                    }
                    catch (Exception) { error = "无法启动更新程序，请正常退出后重新打开。"; }
                }
            }
            var asset = update?.TargetFullRelease;
            return new(manager.CurrentVersion!.ToString(), manager.IsPortable, phase, asset?.Version.ToString(),
                asset?.Size ?? 0, asset?.NotesMarkdown, percent, error);
        }
    }

    private async Task Check()
    {
        try
        {
            var next = await manager.CheckForUpdatesAsync();
            if (next != null && (next.IsDowngrade || next.TargetFullRelease.PackageId != manager.AppId ||
                next.TargetFullRelease.SHA256?.Length != 64 || next.TargetFullRelease.Size <= 0))
                throw new InvalidDataException();
            lock (gate)
            {
                update = next;
                phase = next == null ? "current" : "available";
            }
        }
        catch (Exception)
        {
            lock (gate)
            {
                phase = "idle";
                error = "暂时无法读取发布清单，请稍后重试。";
            }
        }
    }

    private async Task Download(UpdateInfo next)
    {
        try
        {
            // 差分不可用时会下载完整包，还要留出解压和临时文件空间。
            var drive = new DriveInfo(Path.GetPathRoot(Velopack.Locators.VelopackLocator.Current.PackagesDir!)!);
            long required = checked(next.TargetFullRelease.Size * 5 + 512L * 1024 * 1024);
            if (drive.AvailableFreeSpace < required)
            {
                lock (gate)
                {
                    phase = "available";
                    error = $"空间不足，请在 {drive.Name} 预留至少 {Math.Ceiling(required / 1048576d)} MiB。";
                }
                return;
            }
            await manager.DownloadUpdatesAsync(next, value => { lock (gate) percent = value; });
            if (manager.UpdatePendingRestart?.Version != next.TargetFullRelease.Version)
                throw new InvalidDataException();
            lock (gate) { phase = "ready"; percent = 100; }
        }
        catch (Exception)
        {
            lock (gate)
            {
                phase = "available";
                error = "下载或校验失败，当前版本可继续使用。请检查网络和磁盘空间后重试。";
            }
        }
    }
}
