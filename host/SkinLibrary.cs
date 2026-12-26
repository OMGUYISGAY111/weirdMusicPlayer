using System.Buffers.Binary;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CefSharp;

namespace MusicPlayer.Host;

/// <summary>扫描主皮肤和一层 variants。CEF 只按已发布的内容地址取图，不把请求映射成文件路径。</summary>
internal sealed class SkinLibrary(string userDataDir) : ISchemeHandlerFactory
{
    internal const string Scheme = "skin";
    internal const string Domain = "images";
    private readonly string _root = Path.Combine(userDataDir, "Skins");
    private volatile Dictionary<string, byte[]> _images = new();
    private readonly object _scan = new();
    private const string CssName = "skin.css";
    private const int CssLimit = 64 * 1024;
    private const string IniName = "skin.ini";
    private const int IniLimit = 16 * 1024;
    private const int PngLimit = 8 * 1024 * 1024;
    private const int AssetBudget = 64 * 1024 * 1024;
    private HashSet<string> _pngNames = [];

    internal string EnsureFolder()
    {
        var root = Directory.CreateDirectory(_root);
        if (root.Attributes.HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("皮肤目录不能是链接。");
        return _root;
    }

    internal record Folder(string Name, string Ini, Dictionary<string, string> Assets, string Css)
    {
        public List<Folder> Variants { get; } = [];
    }
    private const string VariantDir = "variants";
    internal record Snapshot(List<Folder> Folders, List<string> Warnings);

    internal Snapshot Scan(string assetKeys)
    {
        lock (_scan)
        {
            var next = new Dictionary<string, byte[]>();
            _pngNames = assetKeys.Split(',').Where(key => key.Length is > 0 and <= 64 &&
                key.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'))
                .Select(key => key + ".png").ToHashSet(StringComparer.OrdinalIgnoreCase);
            var result = new Snapshot([], []);
            var budget = AssetBudget;
            var root = new DirectoryInfo(EnsureFolder());
            void ReadFolder(DirectoryInfo dir, List<Folder> folders)
            {
                var relative = Path.GetRelativePath(root.FullName, dir.FullName);
                if (dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) return;
                var assets = new Dictionary<string, string>();
                var ini = "";
                var css = "";
                try
                {
                    foreach (var file in dir.EnumerateFiles())
                    {
                        if (file.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                        var config = file.Name.Equals(IniName, StringComparison.OrdinalIgnoreCase);
                        var stylesheet = file.Name.Equals(CssName, StringComparison.OrdinalIgnoreCase);
                        if (!config && !stylesheet && !_pngNames.Contains(file.Name)) continue;
                        var limit = config ? IniLimit : Math.Min(budget, stylesheet ? CssLimit : PngLimit);
                        if (file.Length > limit)
                        {
                            result.Warnings.Add($"{relative}/{file.Name} 超出大小限制");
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
                        if (!ValidPngHeader(bytes))
                        {
                            result.Warnings.Add($"{relative}/{file.Name} 图片无效或尺寸过大");
                            continue;
                        }
                        var url = ImageUrl(bytes);
                        if (next.TryAdd(url, bytes)) budget -= bytes.Length;
                        assets[Path.GetFileNameWithoutExtension(file.Name).ToLowerInvariant()] = url;
                    }
                    if (assets.Count > 0 || ini.Length > 0 || css.Length > 0)
                        folders.Add(new Folder(dir.Name, ini, assets, css));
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
            _images = next;
            return result;
        }
    }

    private static string ReadCss(byte[] bytes) => Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF');

    internal string SaveCss(string folder, string template, string original, string css) =>
        SaveFile(folder, CssName, template.Length > 0, original, css, template);

    internal string SaveLayout(string folder, bool create, string original, string ini, string images = "") =>
        SaveFile(folder, IniName, create, original, ini, images: images);

    private static string ImageUrl(byte[] bytes) =>
        $"{Scheme}://{Domain}/{Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()}";

    private sealed record ImageEdit(string Key, string Original, string Data);
    private Dictionary<string, byte[]> ReadEdits(string json, string? directory)
    {
        var result = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        if (json.Length == 0) return result;
        const string prefix = "data:image/png;base64,";
        var budget = AssetBudget;
        foreach (var edit in JsonSerializer.Deserialize<ImageEdit[]>(json) ?? throw new JsonException())
        {
            var name = edit?.Key + ".png";
            if (edit?.Data == null || !_pngNames.Contains(name) || result.ContainsKey(name))
                throw new InvalidDataException("图片名称无效，请刷新皮肤。");
            var current = "";
            if (directory != null)
            {
                var file = new FileInfo(Path.Combine(directory, name));
                if (file.Exists)
                {
                    if (file.Attributes.HasFlag(FileAttributes.ReparsePoint) || file.Length > PngLimit)
                        throw new InvalidDataException($"无法覆盖 {name}，请检查文件大小和链接。");
                    current = ImageUrl(File.ReadAllBytes(file.FullName));
                }
            }
            if (current != edit.Original) throw new InvalidDataException($"磁盘上的 {name} 已变化，请刷新后重新编辑。");
            byte[] bytes;
            if (_images.TryGetValue(edit.Data, out var existing)) bytes = existing;
            else if (edit.Data.StartsWith(prefix, StringComparison.Ordinal) && edit.Data.Length <= prefix.Length + (PngLimit + 2) / 3 * 4)
                bytes = Convert.FromBase64String(edit.Data[prefix.Length..]);
            else throw new InvalidDataException($"请重新选择 {name} 的 PNG 图片。");
            if (bytes.Length > PngLimit || !ValidPngHeader(bytes))
                throw new InvalidDataException($"{name} 需要有效 PNG，最大 8 MiB、4096 × 4096。");
            budget -= bytes.Length;
            if (budget < 0) throw new InvalidDataException("本次图片总大小超出限制。");
            result.Add(name, bytes);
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
                        foreach (var (fileName, data) in additions) File.WriteAllBytes(Path.Combine(staging, fileName), data);
                        Directory.Move(staging, target);
                    }
                    finally
                    {
                        if (Directory.Exists(staging))
                        {
                            File.Delete(Path.Combine(staging, CssName));
                            File.Delete(Path.Combine(staging, IniName));
                            foreach (var key in additions.Keys) File.Delete(Path.Combine(staging, key));
                            Directory.Delete(staging);
                        }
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
                        foreach (var (fileName, data) in edits)
                        {
                            var target = Path.Combine(dir.FullName, fileName);
                            var pending = Path.Combine(dir.FullName, Path.GetRandomFileName());
                            try
                            {
                                using (var stream = new FileStream(pending, FileMode.CreateNew, FileAccess.Write)) stream.Write(data);
                                string? backup = null;
                                if (File.Exists(target))
                                {
                                    backup = Path.Combine(dir.FullName, Path.GetRandomFileName());
                                    File.Replace(pending, target, backup);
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

    private static bool ValidPngHeader(ReadOnlySpan<byte> bytes) =>
        bytes.Length >= 33 && bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
        && bytes[12..16].SequenceEqual("IHDR"u8)
        && BinaryPrimitives.ReadUInt32BigEndian(bytes[16..]) is > 0 and <= 4096
        && BinaryPrimitives.ReadUInt32BigEndian(bytes[20..]) is > 0 and <= 4096;

    internal byte[]? FindImage(string url) => _images.GetValueOrDefault(url);

    public IResourceHandler Create(IBrowser browser, IFrame frame, string schemeName, IRequest request)
    {
        if (FindImage(request.Url) is not { } bytes)
            return ResourceHandler.ForErrorMessage("Not found", HttpStatusCode.NotFound);
        // CSS mask 按匿名跨源图片加载。只提供本次扫描已收录的 PNG。
        var handler = new ResourceHandler("image/png", new MemoryStream(bytes, writable: false), true);
        handler.Headers["Access-Control-Allow-Origin"] = "*";
        return handler;
    }
}
