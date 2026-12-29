using System.Buffers.Binary;

namespace MusicPlayer.Host;

// 皮肤目录与组件归档共享文件格式、数据前缀和解码预算。GIF 不在扫描时展开为位图。
internal static class SkinImage
{
    internal const int Limit = 8 * 1024 * 1024;
    internal const long PixelLimit = 32 * 1024 * 1024;
    internal static readonly string[] Extensions = [".png", ".gif"];
    internal static bool IsGif(string name) => name.EndsWith(".gif", StringComparison.OrdinalIgnoreCase);
    internal static string Mime(string name) => IsGif(name) ? "image/gif" : "image/png";
    internal static string Prefix(string name) => $"data:{Mime(name)};base64,";
    internal static string Extension(string data) =>
        IsGif(data) || data.StartsWith(Prefix(".gif"), StringComparison.Ordinal) ? ".gif" : ".png";

    internal static byte[] Decode(string name, string data, int limit)
    {
        var prefix = Prefix(name);
        if (!data.StartsWith(prefix, StringComparison.Ordinal) || data.Length > prefix.Length + (limit + 2) / 3 * 4)
            throw new InvalidDataException($"{name} 图片类型不符或文件过大。");
        return Convert.FromBase64String(data[prefix.Length..]);
    }

    // 返回解码像素上限，0 表示格式与文件名不符、尺寸超限或帧结构不完整。
    internal static long Pixels(string name, ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length > Limit) return 0;
        if (IsGif(name)) return GifPixels(bytes);
        if (bytes.Length < 33 || !bytes[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 })
            || !bytes[12..16].SequenceEqual("IHDR"u8)) return 0;
        var w = BinaryPrimitives.ReadUInt32BigEndian(bytes[16..]);
        var h = BinaryPrimitives.ReadUInt32BigEndian(bytes[20..]);
        return w is > 0 and <= 4096 && h is > 0 and <= 4096 ? (long)w * h : 0;
    }

    // 跳过调色板和分段压缩数据，逐帧核对画布边界，避免把压缩数据中的 0x2c 当成新帧。
    private static long GifPixels(ReadOnlySpan<byte> bytes)
    {
        static int Palette(byte flags) => (flags & 128) == 0 ? 0 : 6 << (flags & 7);
        static int Word(ReadOnlySpan<byte> b) => BinaryPrimitives.ReadUInt16LittleEndian(b);
        if (bytes.Length < 14 || !(bytes.StartsWith("GIF87a"u8) || bytes.StartsWith("GIF89a"u8))) return 0;
        int width = Word(bytes[6..]), height = Word(bytes[8..]);
        if (width is 0 or > 4096 || height is 0 or > 4096) return 0;
        int i = 13 + Palette(bytes[10]), frames = 0;
        while (i < bytes.Length)
        {
            var block = bytes[i++];
            if (block == 0x3b) return i == bytes.Length ? (long)width * height * frames : 0;
            if (block == 0x21) i++; // 扩展标签
            else if (block == 0x2c)
            {
                if (i + 9 > bytes.Length || ++frames > 512 || (long)width * height * frames > PixelLimit) return 0;
                int w = Word(bytes[(i + 4)..]), h = Word(bytes[(i + 6)..]);
                if (w == 0 || h == 0 || Word(bytes[i..]) + w > width || Word(bytes[(i + 2)..]) + h > height) return 0;
                i += 9 + Palette(bytes[i + 8]);
                if (i + 1 >= bytes.Length || bytes[i++] is < 2 or > 8 || bytes[i] == 0) return 0;
            }
            else return 0;
            while (i < bytes.Length && bytes[i] != 0) i += 1 + bytes[i];
            i++;
        }
        return 0;
    }
}
