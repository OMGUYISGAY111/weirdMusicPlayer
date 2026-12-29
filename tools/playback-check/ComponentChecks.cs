using System.IO.Compression;
using System.Text.Json;
using MusicPlayer.Host;

internal static partial class DesktopChecks
{
    private static void CheckGifFiles(string folder, byte[] bytes, string background)
    {
        const string key = "play";
        const string ini = "[Play]";
        var library = new SkinLibrary(Path.Combine(folder, "换图测试"));
        string Edit(string original, string data) =>
            JsonSerializer.Serialize(new[] { new { Key = key, Original = original, Data = data } });
        library.Scan(key);
        var gif = SkinImage.Prefix("play.gif") + Convert.ToBase64String(bytes);
        Check(library.SaveLayout("动图", true, "", ini, Edit("", gif)) == "", "新建皮肤可写入 GIF");
        var original = library.Scan(key).Folders.Single().Assets[key];
        var dir = Path.Combine(library.EnsureFolder(), "动图");
        var pngPath = Path.Combine(dir, "play.png");
        var gifPath = Path.Combine(dir, "play.gif");
        File.Copy(background, pngPath);
        var png = SkinImage.Prefix(pngPath) + Convert.ToBase64String(File.ReadAllBytes(pngPath));
        var scan = library.Scan(key);
        Check(!SkinImage.IsGif(scan.Folders.Single().Assets[key]) && scan.Warnings.Any(w => w.Contains("同名"))
            && library.SaveLayout("动图", false, ini, ini, Edit(original, png)) != ""
            && File.ReadAllBytes(gifPath).SequenceEqual(bytes), "同名 PNG 优先且冲突时保留两个文件");
        File.Delete(pngPath);
        Check(library.SaveLayout("动图", false, ini, ini, Edit(original, png)) == "" &&
            !File.Exists(gifPath) && File.Exists(pngPath), "GIF 可以换回 PNG");
        var large = bytes.ToArray();
        large[6] = large[8] = 1;
        large[7] = large[9] = 16;
        Check(SkinImage.Pixels(gifPath, bytes) == 2 && SkinImage.Pixels(pngPath, bytes) == 0 &&
            SkinImage.Pixels(gifPath, bytes[..^1]) == 0 && SkinImage.Pixels(gifPath, large) == 0,
            "按帧统计像素并拒绝伪装、截断、尺寸超限的 GIF");
    }

    // 仅替代交互式文件选择。读写归档、重新安装及非法文件检查都走正式宿主。
    private static string CheckComponentArchive(string profile, string json)
    {
        var storage = new ComponentLibrary(Path.Combine(profile, "组件包测试"));
        var file = Path.Combine(profile, "分享旋钮.mpcomponent");
        var source = ComponentLibrary.Parse(json);
        storage.Export(file, source);
        var pack = ComponentLibrary.Read(file);
        Check(pack.Pictures is { Count: 1 } && pack.Ini == source.Ini && pack.Manifest.Author == "回归测试"
            && pack.Preview?.StartsWith("data:image/png;base64,") == true, "组件包导出与读取保留布局、作者、图片和缩略图");

        void Reject(string label, Action action)
        {
            try { action(); }
            catch (Exception e) when (e is InvalidDataException or JsonException or IOException or ArgumentException)
            {
                Check(true, "拒绝组件包 · " + label);
                return;
            }
            throw new Exception("不应接受 " + label);
        }
        var record = storage.Save(pack, "");
        Reject("未确认替换", () => storage.Save(pack, ""));
        Reject("不合法 ID", () => storage.Load("../wrong"));
        Reject("损坏的图片", () => storage.Save(pack with { Pictures = new() { ["art-1"] = "data:image/png;base64,AAAA" } }, record.Revision));
        Reject("未来格式", () => storage.Save(pack with { Manifest = pack.Manifest with { FormatVersion = 2 } }, record.Revision));
        Check(storage.Load(pack.Manifest.Id).Revision == record.Revision, "拒绝更新后旧包未改变");
        var next = storage.Save(pack with { Manifest = pack.Manifest with { Version = "2.0.0" } }, record.Revision);
        Reject("过期的删除请求", () => storage.Delete(pack.Manifest.Id, record.Revision!));
        storage.Delete(pack.Manifest.Id, next.Revision!);

        void Invalid(string title, Action<ZipArchive> edit)
        {
            var broken = Path.Combine(profile, "错误示例.mpcomponent");
            File.Copy(file, broken, true);
            using (var zip = ZipFile.Open(broken, ZipArchiveMode.Update)) edit(zip);
            Reject(title, () => ComponentLibrary.Read(broken));
        }
        foreach (var name in new[] { "code.js", "../out.png", "/root.png", @"assets\test.png", "preview.png", "nested.zip" })
            Invalid(name, zip => { using var stream = zip.CreateEntry(name).Open(); stream.WriteByte(1); });
        Invalid("链接", zip => zip.GetEntry("preview.png")!.ExternalAttributes = unchecked((int)0xa0000000));
        Invalid("文件过多", zip => { for (int i = 0; i < 256; i++) zip.CreateEntry($"assets/art-{i}.png"); });
        Invalid("布局超限", zip =>
        {
            zip.GetEntry("component.ini")!.Delete();
            using var stream = zip.CreateEntry("component.ini").Open();
            stream.Write(new byte[SkinLibrary.IniLimit + 1]);
        });
        // 新身份的自包含样包，供首次导入路径使用。素材来自测试中绘制的指针。
        var demo = pack with
        {
            Manifest = pack.Manifest with { Id = "example.mechanical-knob", Name = "机械音量旋钮", Author = "",
                Description = "沿圆周拖动调节音量。可更换指针图片、调整旋钮起始角度。" },
            Ini = pack.Ini.Replace("测试旋钮", "机械音量旋钮"),
        };
        var output = Path.GetFullPath("artifacts/ui-check/机械音量旋钮.mpcomponent");
        Directory.CreateDirectory(Path.GetDirectoryName(output)!);
        storage.Export(output, demo);
        var fresh = ComponentLibrary.Read(output);
        return JsonSerializer.Serialize(new { pack, fresh }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
    }
}
