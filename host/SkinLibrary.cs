using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CefSharp;

namespace MusicPlayer.Host;

/// <summary>扫描主皮肤和一层 variants。CEF 只按已发布的内容地址取素材，不把请求映射成文件路径。</summary>
internal sealed class SkinLibrary(string userDataDir) : ISchemeHandlerFactory
{
    internal const string Scheme = "skin";
    internal const string Domain = "images";
    private readonly string _root = Path.Combine(userDataDir, "Skins");
    private volatile Dictionary<string, byte[]> _resources = new();
    private readonly object _scan = new();
    private const string CssName = "skin.css";
    private const int CssLimit = 64 * 1024;
    private const string IniName = "skin.ini";
    internal const int IniLimit = 256 * 1024;
    internal const int AssetBudget = 64 * 1024 * 1024;
    private HashSet<string> _imageNames = [];

    internal string EnsureFolder()
    {
        var root = Directory.CreateDirectory(_root);
        if (root.Attributes.HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("皮肤目录不能是链接。");
        return _root;
    }

    internal record Folder(string Name, string Ini, Dictionary<string, string> Assets, string Css)
    {
        public Dictionary<string, string> Sounds { get; init; } = new();
        public List<Folder> Variants { get; } = [];
    }
    private const string VariantDir = "variants";
    internal record Snapshot(List<Folder> Folders, List<string> Warnings);

    private const string AssetDir = "assets";
    private const int AssetKeyLimit = 160;
    private const int AssetDepth = 8;

    // 与布局解析器的 isAssetPath 对齐。只允许普通目录和图片名，排除 Windows 设备名、流、别名与路径跳转。
    private static bool SafeStem(string stem) =>
        stem.Length > 0 && stem.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or >= '\u4e00' and <= '\u9fff')
        && stem.ToLowerInvariant() is not ("con" or "prn" or "aux" or "nul")
        && !(stem.Length == 4 && stem[3] is >= '1' and <= '9' && stem[..3].ToLowerInvariant() is "com" or "lpt");

    private bool AcceptImage(string name) => _imageNames.Contains(name) || IsAssetFile(name);

    internal static bool IsAssetFile(string name)
    {
        return SkinImage.Extensions.Contains(Path.GetExtension(name), StringComparer.OrdinalIgnoreCase) && SafeAssetName(name);
    }

    private static bool SafeAssetName(string name)
    {
        if (name.Length > AssetKeyLimit + 4) return false;
        var parts = name[..^4].Split('/');
        return parts.Length is >= 2 and <= AssetDepth + 2 && parts[0].Equals(AssetDir, StringComparison.OrdinalIgnoreCase)
            && parts.Skip(1).All(SafeStem);
    }

    // 交互音效限定为短 PCM WAV，不让任意媒体文件进入皮肤协议。
    private const int SoundLimit = 1024 * 1024;
    private static bool IsCue(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 44 || !bytes.StartsWith("RIFF"u8) || !bytes[8..].StartsWith("WAVEfmt "u8)
            || BitConverter.ToUInt32(bytes[4..]) != bytes.Length - 8 || BitConverter.ToUInt16(bytes[20..]) != 1) return false;
        var channels = BitConverter.ToUInt16(bytes[22..]);
        var rate = BitConverter.ToUInt32(bytes[24..]);
        var bits = BitConverter.ToUInt16(bytes[34..]);
        if (channels is not (1 or 2) || bits is not (8 or 16) || rate is < 8000 or > 48000) return false;
        var stride = channels * bits / 8;
        if (BitConverter.ToUInt16(bytes[32..]) != stride || BitConverter.ToUInt32(bytes[28..]) != rate * stride) return false;
        for (var offset = 12; offset <= bytes.Length - 8;)
        {
            var chunk = bytes[offset..];
            var length = BitConverter.ToUInt32(chunk[4..]);
            if (length > chunk.Length - 8 || (offset == 12 && length < 16)) return false;
            if (chunk.StartsWith("data"u8)) return length > 0 && length % stride == 0 && length <= 5 * rate * stride;
            offset += 8 + (int)length + (int)(length % 2);
        }
        return false;
    }

    // 逐层检查，不能通过 assets 内的链接读取其他目录。子皮肤有自己的素材根。
    private static IEnumerable<(FileInfo File, string Name)> Files(DirectoryInfo dir, string prefix = "", int depth = 0)
    {
        foreach (var file in dir.EnumerateFiles())
            if (!file.Attributes.HasFlag(FileAttributes.ReparsePoint)) yield return (file, prefix + file.Name);
        if (depth > AssetDepth) yield break;
        foreach (var child in dir.EnumerateDirectories())
        {
            if (child.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
            if (depth == 0 ? !child.Name.Equals(AssetDir, StringComparison.OrdinalIgnoreCase) : !SafeStem(child.Name)) continue;
            var next = prefix + child.Name + "/";
            if (next.Length >= AssetKeyLimit) continue;
            foreach (var pair in Files(child, next, depth + 1)) yield return pair;
        }
    }

    // 只接收 AcceptImage 验证后的相对文件名。读冲突检查不创建目录，提交前再逐层复核。
    private static string ImagePath(string root, string name, bool create)
    {
        var dir = new DirectoryInfo(root);
        var parts = name.Split('/');
        foreach (var part in parts[..^1])
        {
            var child = new DirectoryInfo(Path.Combine(dir.FullName, part));
            if (child.LinkTarget != null) throw new InvalidDataException("素材目录不能是链接。");
            if (!child.Exists && create) child.Create();
            if (child.Exists && child.Attributes.HasFlag(FileAttributes.ReparsePoint))
                throw new InvalidDataException("素材目录不能是链接。");
            dir = child;
        }
        var file = new FileInfo(Path.Combine(dir.FullName, parts[^1]));
        if (file.LinkTarget != null || (file.Exists && file.Attributes.HasFlag(FileAttributes.ReparsePoint)))
            throw new InvalidDataException("素材文件不能是链接。");
        return file.FullName;
    }

    internal Snapshot Scan(string assetKeys)
    {
        lock (_scan)
        {
            var next = new Dictionary<string, byte[]>();
            _imageNames = assetKeys.Split(',').Where(key => key.Length is > 0 and <= 64 &&
                SafeStem(key) && key.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'))
                .SelectMany(key => SkinImage.Extensions.Select(ext => key + ext)).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var result = new Snapshot([], []);
            var budget = AssetBudget;
            var root = new DirectoryInfo(EnsureFolder());
            void ReadFolder(DirectoryInfo dir, List<Folder> folders)
            {
                var relative = Path.GetRelativePath(root.FullName, dir.FullName);
                if (dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) return;
                var assets = new Dictionary<string, string>();
                var sounds = new Dictionary<string, string>();
                var ini = "";
                var css = "";
                try
                {
                    foreach (var (file, name) in Files(dir).OrderBy(pair => SkinImage.IsGif(pair.Name)))
                    {
                        var config = name.Equals(IniName, StringComparison.OrdinalIgnoreCase);
                        var stylesheet = name.Equals(CssName, StringComparison.OrdinalIgnoreCase);
                        var sound = name.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) && SafeAssetName(name);
                        if (!config && !stylesheet && !sound && !AcceptImage(name)) continue;
                        var limit = config ? IniLimit : Math.Min(budget, stylesheet ? CssLimit : sound ? SoundLimit : SkinImage.Limit);
                        if (file.Length > limit)
                        {
                            result.Warnings.Add($"{relative}/{name} 超出大小限制");
                            continue;
                        }
                        using var stream = file.OpenRead();
                        var bytes = new byte[(int)file.Length];
                        stream.ReadExactly(bytes);
                        if (stylesheet)
                        {
                            css = ReadCss(bytes);
                            budget -= bytes.Length;
                            continue;
                        }
                        if (config)
                        {
                            ini = Encoding.UTF8.GetString(bytes);
                            continue;
                        }
                        if (sound)
                        {
                            if (!IsCue(bytes)) result.Warnings.Add($"{relative}/{name} 需要 5 秒以内的 PCM WAV");
                            else
                            {
                                var address = ResourceUrl(bytes, name);
                                if (next.TryAdd(address, bytes)) budget -= bytes.Length;
                                sounds[name.ToLowerInvariant()] = address;
                            }
                            continue;
                        }
                        if (SkinImage.Pixels(name, bytes) == 0)
                        {
                            result.Warnings.Add($"{relative}/{name} 图片无效或尺寸过大");
                            continue;
                        }
                        var key = name[..^4].ToLowerInvariant();
                        if (assets.ContainsKey(key))
                        {
                            result.Warnings.Add($"{relative}/{name} 与已有图片同名，优先 PNG，请移除重复项。");
                            continue;
                        }
                        var url = ResourceUrl(bytes, name);
                        if (next.TryAdd(url, bytes)) budget -= bytes.Length;
                        assets[key] = url;
                    }
                    if (assets.Count > 0 || ini.Length > 0 || css.Length > 0)
                        folders.Add(new Folder(dir.Name, ini, assets, css) { Sounds = sounds });
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    result.Warnings.Add($"{relative} 读取失败，请保存后刷新");
                }
            }
            // 先给原有主皮肤分配素材预算，再读取子皮肤。两层共用同一份图片快照。
            foreach (var dir in root.EnumerateDirectories().OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase))
                ReadFolder(dir, result.Folders);
            foreach (var folder in result.Folders)
            {
                try
                {
                    var variants = new DirectoryInfo(Path.Combine(root.FullName, folder.Name, VariantDir));
                    if (!variants.Exists || variants.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                    foreach (var dir in variants.EnumerateDirectories().OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase))
                        ReadFolder(dir, folder.Variants);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    result.Warnings.Add($"{folder.Name} 子皮肤读取失败，请保存后刷新");
                }
            }
            _resources = next;
            return result;
        }
    }

    private static string ReadCss(byte[] bytes) => Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF');

    internal string SaveCss(string folder, string template, string original, string css) =>
        SaveFile(folder, CssName, template.Length > 0, original, css, template);

    internal string SaveLayout(string folder, bool create, string original, string ini, string images = "") =>
        SaveFile(folder, IniName, create, original, ini, images: images);

    private static string ResourceUrl(byte[] bytes, string name) =>
        $"{Scheme}://{Domain}/{Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()}" +
        (name.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? ".wav" : SkinImage.IsGif(name) ? ".gif" : "");

    private sealed record ImageEdit(string Key, string Original, string Data);
    private Dictionary<string, (byte[] Data, string? Previous)> ReadEdits(string json, string? directory)
    {
        var result = new Dictionary<string, (byte[] Data, string? Previous)>(StringComparer.OrdinalIgnoreCase);
        if (json.Length == 0) return result;
        var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var budget = AssetBudget;
        foreach (var edit in JsonSerializer.Deserialize<ImageEdit[]>(json) ?? throw new JsonException())
        {
            if (edit?.Data == null || string.IsNullOrEmpty(edit.Key) || !keys.Add(edit.Key))
                throw new InvalidDataException("图片名称无效或重复。");
            var existing = FindImage(edit.Data);
            var name = edit.Key + SkinImage.Extension(edit.Data);
            if (!AcceptImage(name)) throw new InvalidDataException("图片名称无效，请刷新皮肤。");
            var current = "";
            string? previous = null;
            if (directory != null)
            {
                foreach (var ext in SkinImage.Extensions)
                {
                    var file = new FileInfo(ImagePath(directory, edit.Key + ext, false));
                    if (!file.Exists) continue;
                    if (previous != null) throw new InvalidDataException($"{edit.Key} 同时存在 PNG 和 GIF，请先移除重复项。");
                    if (file.Length > SkinImage.Limit) throw new InvalidDataException($"无法覆盖 {file.Name}，请检查文件大小。");
                    previous = file.FullName;
                    current = ResourceUrl(File.ReadAllBytes(previous), file.Name);
                }
            }
            if (current != edit.Original) throw new InvalidDataException($"磁盘上的 {name} 已变化，请刷新后重新编辑。");
            var bytes = existing ?? SkinImage.Decode(name, edit.Data, SkinImage.Limit);
            if (SkinImage.Pixels(name, bytes) == 0)
                throw new InvalidDataException($"{name} 需要有效 PNG 或 GIF，最大 8 MiB、4096 × 4096，GIF 最多 512 帧、总计 33,554,432 像素。");
            budget -= bytes.Length;
            if (budget < 0) throw new InvalidDataException("本次图片总大小超出限制。");
            result.Add(name, (bytes, previous));
        }
        return result;
    }

    // 新皮肤在临时目录写完后发布，已有皮肤只更新改过的文件。
    private string SaveFile(string folder, string name, bool create, string original, string text, string template = "", string images = "")
    {
        var parts = folder.Split('/');
        if ((parts.Length != 1 && (parts.Length != 3 || parts[1] != VariantDir || (create && name != IniName)))
            || parts.Any(part => string.IsNullOrWhiteSpace(part) || part != part.Trim() || part.EndsWith('.')
                || part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || part.Length > 200))
            return "请填写有效的皮肤文件夹名称。";
        var limit = name == IniName ? IniLimit : CssLimit;
        if (string.IsNullOrWhiteSpace(text)) return $"请先填写 {name}。";
        if (Encoding.UTF8.GetByteCount(text) > limit) return $"{name} 不能超过 {limit / 1024} KiB。";
        lock (_scan)
        {
            try
            {
                var root = new DirectoryInfo(EnsureFolder());
                // 新建时只允许补齐已有主皮肤下的 variants，逐层拒绝链接。
                var dir = root;
                for (var i = 0; i < parts.Length - (create ? 1 : 0); i++)
                {
                    var child = dir.EnumerateDirectories().FirstOrDefault(d => d.Name.Equals(parts[i], StringComparison.OrdinalIgnoreCase));
                    if (child == null && create && i == 1) child = dir.CreateSubdirectory(VariantDir);
                    if (child == null || child.Attributes.HasFlag(FileAttributes.ReparsePoint))
                        return "原皮肤目录已失效，请刷新皮肤。";
                    dir = child;
                }
                if (create)
                {
                    if (!template.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_')) return "模板名称无效。";
                    var target = Path.Combine(dir.FullName, parts[^1]);
                    if (Path.Exists(target)) return "已有同名皮肤，请换一个名称。";
                    var additions = ReadEdits(images, null);
                    var staging = dir.CreateSubdirectory(Guid.NewGuid().ToString("N")).FullName;
                    try
                    {
                        if (name == CssName)
                            File.WriteAllText(Path.Combine(staging, IniName), $"[Skin]\nBase={template}\n");
                        File.WriteAllText(Path.Combine(staging, name), text);
                        foreach (var (fileName, edit) in additions) File.WriteAllBytes(ImagePath(staging, fileName, true), edit.Data);
                        Directory.Move(staging, target);
                    }
                    finally
                    {
                        // 未发布的随机暂存目录只包含这次写入的文件及其子目录。
                        if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
                    }
                    return "";
                }
                var path = Path.Combine(dir.FullName, name);
                var temp = Path.Combine(dir.FullName, Path.GetRandomFileName());
                try
                {
                    using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
                        stream.Write(Encoding.UTF8.GetBytes(text));
                    var file = new FileInfo(path);
                    var exists = file.Exists;
                    if (exists && (file.Attributes.HasFlag(FileAttributes.ReparsePoint) || file.Length > limit))
                        return "无法覆盖链接或过大的文件。";
                    var bytes = exists ? File.ReadAllBytes(path) : [];
                    if ((name == IniName ? Encoding.UTF8.GetString(bytes) : ReadCss(bytes)) != original)
                        return $"磁盘上的 {(name == IniName ? IniName : "CSS")} 已变化。请复制草稿，刷新皮肤后重新编辑。";
                    var edits = ReadEdits(images, dir.FullName);
                    var written = new Stack<(string Path, string? Backup)>();
                    try
                    {
                        foreach (var (fileName, edit) in edits)
                        {
                            var target = ImagePath(dir.FullName, fileName, true);
                            var pending = Path.Combine(dir.FullName, Path.GetRandomFileName());
                            try
                            {
                                using (var stream = new FileStream(pending, FileMode.CreateNew, FileAccess.Write)) stream.Write(edit.Data);
                                string? backup = null;
                                if (edit.Previous != null)
                                {
                                    backup = Path.Combine(dir.FullName, Path.GetRandomFileName());
                                    if (string.Equals(target, edit.Previous, StringComparison.OrdinalIgnoreCase))
                                        File.Replace(pending, target, backup);
                                    else
                                    {
                                        // 换格式时旧扩展名也参与回滚，不能留下两个同名素材。
                                        File.Move(edit.Previous, backup);
                                        written.Push((edit.Previous, backup));
                                        backup = null;
                                        File.Move(pending, target);
                                    }
                                }
                                else File.Move(pending, target);
                                written.Push((target, backup));
                            }
                            finally { File.Delete(pending); }
                        }
                        File.Move(temp, path, overwrite: exists);
                    }
                    catch
                    {
                        foreach (var (target, backup) in written)
                            if (backup != null) File.Move(backup, target, overwrite: true);
                            else File.Delete(target);
                        throw;
                    }
                    foreach (var (_, backup) in written) if (backup != null) File.Delete(backup);
                    return "";
                }
                finally { File.Delete(temp); }
            }
            catch (InvalidDataException ex) { return ex.Message; }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or JsonException or FormatException)
            {
                return "保存失败，请检查文件名、目录权限及文件占用情况。";
            }
        }
    }

    internal byte[]? FindImage(string url) => url.EndsWith(".wav", StringComparison.Ordinal) ? null : _resources.GetValueOrDefault(url);

    public IResourceHandler Create(IBrowser browser, IFrame frame, string schemeName, IRequest request)
    {
        if (_resources.GetValueOrDefault(request.Url) is not { } bytes)
            return ResourceHandler.ForErrorMessage("Not found", HttpStatusCode.NotFound);
        // CSS mask 按匿名跨源图片加载。只提供本次扫描已收录的图片和音效。
        var handler = new ResourceHandler(request.Url.EndsWith(".wav", StringComparison.Ordinal) ? "audio/wav" : SkinImage.Mime(request.Url), new MemoryStream(bytes, writable: false), true);
        handler.Headers["Access-Control-Allow-Origin"] = "*";
        return handler;
    }
}
