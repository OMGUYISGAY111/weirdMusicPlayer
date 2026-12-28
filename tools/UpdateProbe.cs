using MusicPlayer.Host;
using Velopack;
using Velopack.Locators;
VelopackApp.Build().Run();
string root = VelopackLocator.Current.RootAppDir!;
var manager = new UpdateManager(Path.GetFullPath(Path.Combine(root, "..", "feed")));
var updates = new PlayerUpdates(manager, () => throw new Exception("unexpected restart"));
async Task<PlayerUpdates.Status> Request(string action) {
    var result = updates.Run(action);
    for (int i = 0; i < 600 && (result.Phase == "checking" || result.Phase == "downloading"); i++) {
        await Task.Delay(100);
        result = updates.Run("status");
    }
    Console.WriteLine($"{action}: {result}");
    return result;
}
var status = await Request("check");
if (status.Version == "1.0.1" && status.Phase == "current") {
    File.WriteAllText(Path.Combine(root, "done"), status.Version);
    return 0;
}
if (status.Phase != "available" || status.Target != "1.0.1") return 1;
var downloaded = await Request("download");
if (File.Exists(Path.Combine(root, "fail")))
    return downloaded.Error != null && downloaded.Phase == "available" && manager.UpdatePendingRestart == null ? 0 : 2;
return downloaded.Phase == "ready" && downloaded.Percent == 100 ? 0 : 3;
