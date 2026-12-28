using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace MusicPlayer.Host;

// 资源库和分享都使用同一种包。从不按归档里的路径解压，磁盘文件名只由受限 ID 生成。
internal sealed class ComponentLibrary(string userDataDir)
{
    internal const string Extension = ".mpcomponent";
    private const int PackageLimit = 32 * 1024 * 1024;
    private const int ManifestLimit = 16 * 1024;
    private const int PreviewLimit = 512 * 1024;
    private const int EntryLimit = 256;
    private const string Prefix = "data:image/png;base64,";
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        MaxDepth = 8,
    };
    internal record Manifest(int FormatVersion, string Id, string Name, string Version, string Category,
        string Author = "", string Description = "", string License = "", string[]? Requires = null, string[]? Provides = null);
    internal record Package(Manifest Manifest, string Ini, Dictionary<string, string>? Pictures, string? Preview = null,
        string? Revision = null);
    private readonly string _root = Path.Combine(userDataDir, "Components");

    private static void Require(bool ok, string message)
    {
        if (!ok) throw new InvalidDataException(message);
    }

    private static bool ValidId(string? id) => id is { Length: > 0 and <= 80 } &&
        Regex.IsMatch(id, @"\A[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\z");

    private static void Validate(Manifest m)
    {
        Require(m is { FormatVersion: 1 }, "组件包版本不兼容，请使用格式 1。");
        Require(ValidId(m.Id) && Regex.IsMatch(m.Version ?? "", @"\A(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){2}\z"),
            "组件 ID 或版本无效，请使用如 1.0.0 的版本号。");
        Require(!string.IsNullOrWhiteSpace(m.Name) && m.Name.Length <= 64 && m.Category is { Length: > 0 and <= 32 }
            && m.Author is { Length: <= 80 } && m.Description is { Length: <= 500 } && m.License is { Length: <= 100 }
            && !(m.Name + m.Category + m.Author + m.Description + m.License).Any(char.IsControl), "组件说明或名称无效。");
        foreach (var ids in new[] { m.Requires, m.Provides })
            Require(ids == null || ids.Length <= 128 && ids.All(ValidId) && ids.Distinct().Count() == ids.Length, "能力声明无效。");
    }

    private static int Limit(string path)
    {
        if (path == "manifest.json") return ManifestLimit;
        if (path == "component.ini") return SkinLibrary.IniLimit;
        if (path == "preview.png") return PreviewLimit;
        // assets/ 内保留原始素材键，旧槽位与同名动态图片不能互相覆盖。
        if (path.StartsWith("assets/", StringComparison.Ordinal) && path == path.ToLowerInvariant() &&
            (SkinLibrary.IsAssetFile(path[7..]) || Regex.IsMatch(path[7..], @"\Aart-[0-9]+\.png\z")))
            return SkinLibrary.PngLimit;
        throw new InvalidDataException("不允许的组件文件或路径：" + path[..Math.Min(160, path.Length)]);
    }

    private static void Png(byte[] bytes, ref long pixels)
    {
        Require(SkinLibrary.ValidPngHeader(bytes) && bytes.AsSpan(bytes.Length - 8, 4).SequenceEqual("IEND"u8), "无效的 PNG 或尺寸超过 4096。");
        pixels += (long)BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(16)) * BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(20));
        Require(pixels <= 32 * 1024 * 1024, "图片解码总量超过 3200 万像素。");
        using var input = new MemoryStream(bytes, false);
        using var image = Image.FromStream(input, false, true);
        Require(image.RawFormat.Guid == System.Drawing.Imaging.ImageFormat.Png.Guid, "图片必须是 PNG。");
    }

    private static string Revision(Stream file)
    {
        file.Position = 0;
        return Convert.ToHexString(SHA256.HashData(file));
    }

    internal static Package Read(string path, bool summary = false)
    {
        Require(!File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint), "不能读取链接文件。");
        using var file = File.OpenRead(path);
        Require(file.Length is > 0 and <= PackageLimit, "组件包为空或超过 32 MiB。");
        using var zip = new ZipArchive(file, ZipArchiveMode.Read, true, Utf8);
        Require(zip.Entries.Count is >= 2 and <= EntryLimit, "包内文件数量应为 2–256。");
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long total = 0, pixels = 0;
        Manifest? manifest = null;
        string? ini = null, preview = null;
        var pictures = new Dictionary<string, string>();
        foreach (var entry in zip.Entries)
        {
            var name = entry.FullName;
            Require(names.Add(name) && (entry.ExternalAttributes & 0xf0000000) is 0 or 0x80000000
                && (entry.ExternalAttributes & (int)FileAttributes.ReparsePoint) == 0, "组件包含重复文件、目录或链接。");
            Require(entry.Length > 0 && entry.Length <= Limit(name) && (total += entry.Length) <= SkinLibrary.AssetBudget,
                "组件文件超限，解压总量最多 64 MiB。");
            if (summary && name.StartsWith("assets/", StringComparison.Ordinal)) continue;
            using var stream = entry.Open();
            var bytes = new byte[(int)entry.Length];
            stream.ReadExactly(bytes);
            Require(stream.ReadByte() == -1, "解压长度不匹配。");
            if (name == "component.ini") ini = Utf8.GetString(bytes).TrimStart('\uFEFF');
            else if (name == "manifest.json")
            {
                using var doc = JsonDocument.Parse(bytes);
                var fields = new HashSet<string>();
                Require(doc.RootElement.EnumerateObject().All(p => fields.Add(p.Name)), "组件描述中有重复字段。");
                manifest = doc.RootElement.Deserialize<Manifest>(Json);
            }
            else
            {
                Png(bytes, ref pixels);
                var data = Prefix + Convert.ToBase64String(bytes);
                if (name == "preview.png") preview = data;
                else pictures.Add(name[7..^4], data);
            }
        }
        if (manifest == null || string.IsNullOrWhiteSpace(ini)) throw new InvalidDataException("缺少 manifest.json 或 component.ini。");
        Validate(manifest);
        return new(manifest, ini, summary ? null : pictures, preview, Revision(file));
    }

    internal static Package Parse(string json)
    {
        Require(json.Length <= SkinLibrary.AssetBudget * 2, "组件数据过大。");
        return JsonSerializer.Deserialize<Package>(json, Json) ?? throw new InvalidDataException("组件为空。");
    }

    private static void Write(string path, Package package, bool overwrite)
    {
        Validate(package.Manifest);
        Require(package.Pictures is { Count: <= EntryLimit - 2 } && !string.IsNullOrWhiteSpace(package.Ini), "组件布局或素材无效。");
        var temp = Path.Combine(Path.GetDirectoryName(path)!, $".{Guid.NewGuid():N}.tmp");
        try
        {
            using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write))
            using (var zip = new ZipArchive(file, ZipArchiveMode.Create, false, Utf8))
            {
                long total = 0;
                void Add(string name, byte[] bytes)
                {
                    Require(bytes.Length <= Limit(name) && (total += bytes.Length) <= SkinLibrary.AssetBudget,
                        "文件过大，请检查图片、缩略图和布局大小。");
                    using var target = zip.CreateEntry(name, CompressionLevel.Fastest).Open();
                    target.Write(bytes);
                    Require(file.Position <= PackageLimit, "组件包超过 32 MiB。");
                }
                void Picture(string name, string data)
                {
                    Require(data.StartsWith(Prefix, StringComparison.Ordinal) && data.Length <= Prefix.Length + (Limit(name) + 2) / 3 * 4,
                        "需要有效的 PNG 图片。");
                    Add(name, Convert.FromBase64String(data[Prefix.Length..]));
                }
                Add("manifest.json", JsonSerializer.SerializeToUtf8Bytes(package.Manifest, Json));
                Add("component.ini", Utf8.GetBytes(package.Ini));
                if (package.Preview != null) Picture("preview.png", package.Preview);
                foreach (var (key, data) in package.Pictures!) Picture($"assets/{key}.png", data);
            }
            Read(temp); // 完整回读、解码后才替换原件。
            File.Move(temp, path, overwrite);
        }
        finally { File.Delete(temp); }
    }

    private string Location(string id)
    {
        Require(ValidId(id), "无效的组件 ID。");
        Require(!Directory.CreateDirectory(_root).Attributes.HasFlag(FileAttributes.ReparsePoint), "组件库不能是链接目录。");
        return Path.Combine(_root, "pkg-" + id + Extension);
    }

    internal object List()
    {
        lock (this)
        {
            var items = new List<Package>();
            var warnings = new List<string>();
            if (Directory.Exists(_root))
            {
                Require(!File.GetAttributes(_root).HasFlag(FileAttributes.ReparsePoint), "组件库不能是链接目录。");
                foreach (var path in Directory.EnumerateFiles(_root, "pkg-*" + Extension))
                {
                    try
                    {
                        var entry = Read(path, true);
                        Require(path == Location(entry.Manifest.Id), "文件名与 ID 不一致。");
                        items.Add(entry);
                    }
                    catch (Exception e) { warnings.Add(Path.GetFileName(path) + "：" + e.Message); }
                }
            }
            return new { items, warnings };
        }
    }

    internal Package Load(string id) { lock (this) return Read(Location(id)); }

    private string CheckedPath(string id, string? expected)
    {
        var path = Location(id);
        if (!File.Exists(path)) Require(string.IsNullOrEmpty(expected), "组件已移除，请重新打开编辑器。");
        else
        {
            Require(!File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint), "组件文件不能是链接。");
            using var file = File.OpenRead(path);
            Require(file.Length <= PackageLimit && Revision(file) == expected, "已有相同 ID 或组件已变动，请重新打开编辑器。");
        }
        return path;
    }

    internal Package Save(Package package, string? expected)
    {
        lock (this)
        {
            var path = CheckedPath(package.Manifest.Id, expected);
            Write(path, package, !string.IsNullOrEmpty(expected));
            return Read(path, true);
        }
    }

    internal void Delete(string id, string revision)
    {
        lock (this) File.Delete(CheckedPath(id, revision));
    }

    internal void Export(string path, Package package)
    {
        Require(Path.GetExtension(path).Equals(Extension, StringComparison.OrdinalIgnoreCase)
            && !Path.GetFullPath(path).StartsWith(Path.GetFullPath(_root) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase),
            "请选择组件库以外的 .mpcomponent 文件。");
        Write(path, package, true);
    }
}
