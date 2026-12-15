using System.Buffers.Binary;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using CefSharp;

namespace MusicPlayer.Host;

/// <summary>按用户目录扫描一层。CEF 只按已发布的内容地址取图，不把请求映射成文件路径。</summary>
internal sealed class SkinLibrary(string userDataDir) : ISchemeHandlerFactory
{
    internal const string Scheme = "skin";
    internal const string Domain = "images";
    private readonly string _root = Path.Combine(userDataDir, "Skins");
    private volatile Dictionary<string, byte[]> _images = new();
    private readonly object _scan = new();

    internal string EnsureFolder()
    {
        var root = Directory.CreateDirectory(_root);
        if (root.Attributes.HasFlag(FileAttributes.ReparsePoint))
            throw new IOException("皮肤目录不能是链接。");
        return _root;
    }

    internal record Folder(string Name, string Ini, Dictionary<string, string> Assets);
    internal record Snapshot(List<Folder> Folders, List<string> Warnings);

    internal Snapshot Scan(string assetKeys)
    {
        lock (_scan)
        {
            var next = new Dictionary<string, byte[]>();
            var names = assetKeys.Split(',').Select(key => key + ".png").ToHashSet(StringComparer.OrdinalIgnoreCase);
            var result = new Snapshot([], []);
            var budget = 64 * 1024 * 1024;
            var root = new DirectoryInfo(EnsureFolder());
            foreach (var dir in root.EnumerateDirectories().OrderBy(d => d.Name, StringComparer.OrdinalIgnoreCase))
            {
                if (dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                var assets = new Dictionary<string, string>();
                var ini = "";
                try
                {
                    foreach (var file in dir.EnumerateFiles())
                    {
                        if (file.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                        var config = file.Name.Equals("skin.ini", StringComparison.OrdinalIgnoreCase);
                        if (!config && !names.Contains(file.Name)) continue;
                        var limit = config ? 16 * 1024 : Math.Min(budget, 8 * 1024 * 1024);
                        if (file.Length > limit)
                        {
                            result.Warnings.Add($"{dir.Name}/{file.Name} 超出大小限制");
                            continue;
                        }
                        using var stream = file.OpenRead();
                        var bytes = new byte[(int)file.Length];
                        stream.ReadExactly(bytes);
                        if (config)
                        {
                            ini = Encoding.UTF8.GetString(bytes);
                            continue;
                        }
                        if (!ValidPngHeader(bytes))
                        {
                            result.Warnings.Add($"{dir.Name}/{file.Name} 图片无效或尺寸过大");
                            continue;
                        }
                        var hash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                        var url = $"{Scheme}://{Domain}/{hash}";
                        if (next.TryAdd(url, bytes)) budget -= bytes.Length;
                        assets[Path.GetFileNameWithoutExtension(file.Name).ToLowerInvariant()] = url;
                    }
                    if (assets.Count > 0 || ini.Length > 0)
                        result.Folders.Add(new Folder(dir.Name, ini, assets));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    result.Warnings.Add($"{dir.Name} 读取失败，请保存后刷新");
                }
            }
            _images = next;
            return result;
        }
    }

    private static bool ValidPngHeader(ReadOnlySpan<byte> bytes) =>
        bytes.Length >= 33 && bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
        && bytes[12..16].SequenceEqual("IHDR"u8)
        && BinaryPrimitives.ReadUInt32BigEndian(bytes[16..]) is > 0 and <= 4096
        && BinaryPrimitives.ReadUInt32BigEndian(bytes[20..]) is > 0 and <= 4096;

    public IResourceHandler Create(IBrowser browser, IFrame frame, string schemeName, IRequest request)
    {
        if (!_images.TryGetValue(request.Url, out var bytes))
            return ResourceHandler.ForErrorMessage("Not found", HttpStatusCode.NotFound);
        // CSS mask 按匿名跨源图片加载。只提供本次扫描已收录的 PNG。
        var handler = new ResourceHandler("image/png", new MemoryStream(bytes, writable: false), true);
        handler.Headers["Access-Control-Allow-Origin"] = "*";
        return handler;
    }
}
