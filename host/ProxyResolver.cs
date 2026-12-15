namespace MusicPlayer.Host;

/// <summary>按请求选择媒体代理，允许应用运行期间修改系统代理。</summary>
internal sealed class ProxyResolver(string? explicitProxy, Func<string?>? environment = null,
    Func<string?>? system = null)
{
    public string? Resolve() =>
        NonEmpty(explicitProxy)
        ?? NonEmpty(environment != null ? environment() : Environment.GetEnvironmentVariable("MUSICPLAYER_PROXY"))
        ?? (system != null ? system() : ReadWinInet());

    private static string? NonEmpty(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static string? ReadWinInet()
    {
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Internet Settings");
            return key?.GetValue("ProxyEnable") is 1
                ? ParseServer(key.GetValue("ProxyServer") as string)
                : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            return null;
        }
    }

    internal static string? ParseServer(string? server)
    {
        var address = NonEmpty(server);
        if (address == null) return null;

        // WinINET 可用单地址或分协议列表。沿用原有 HTTP 优先顺序，也识别只配置 HTTPS 的情况。
        if (address.Contains('='))
        {
            var servers = address.Split(';', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            address = null;
            foreach (var protocol in new[] { "http=", "https=" })
            {
                var part = servers.FirstOrDefault(entry => entry.StartsWith(protocol, StringComparison.OrdinalIgnoreCase));
                if (part != null && NonEmpty(part[protocol.Length..]) is { } value)
                {
                    address = value;
                    break;
                }
            }
            if (address == null) return null;
        }

        return address.Contains("://", StringComparison.Ordinal) ? address : "http://" + address;
    }
}
