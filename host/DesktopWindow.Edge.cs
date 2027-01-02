using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace MusicPlayer.Host;

internal sealed partial class DesktopWindow
{
    private EdgeWindow? _edge;

    // 只处理原本只有全透明和不透明两档的静态图片。半透明设计、空帧和过大遮罩沿用原裁切。
    private EdgeWindow? PrepareEdge(Layout layout)
    {
        var parts = layout.Parts.Where(p => p.Frame == null && p.Mask != null &&
            !SkinImage.IsGif(p.Mask) && _skins.FindImage(p.Mask) is { } bytes &&
            StaticMask(bytes) is { Binary: true, Runs.Length: > 0 }).ToArray();
        if (parts.Length == 0) return null;
        var bounds = parts.Select(p => new Rectangle(p.X, p.Y, p.Width, p.Height)).Aggregate(Rectangle.Union);
        if ((long)bounds.Width * bounds.Height > 4 * 1024 * 1024 ||
            !new Rectangle(0, 0, layout.Width, layout.Height).Contains(bounds)) return null;
        if (_edge != null && _edge.Parts.AsSpan().SequenceEqual(parts)) return _edge;
        EdgeWindow? edge = null;
        try
        {
            using var bitmap = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(bitmap))
            using (var attributes = new ImageAttributes())
            {
                attributes.SetWrapMode(WrapMode.TileFlipXY);
                g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                foreach (var p in parts)
                {
                    using var stream = new MemoryStream(_skins.FindImage(p.Mask!)!, false);
                    using var source = new Bitmap(stream);
                    var dest = new Rectangle(p.X - bounds.X, p.Y - bounds.Y, p.Width, p.Height);
                    // 1:1 时 GDI+ 直接复制像素。先放大再缩回，让原尺寸也有过渡像素。
                    if (source.Size == dest.Size && (long)p.Width * p.Height <= 1024 * 1024)
                    {
                        using var twice = new Bitmap(p.Width * 2, p.Height * 2, PixelFormat.Format32bppPArgb);
                        using (var up = Graphics.FromImage(twice))
                        {
                            up.PixelOffsetMode = PixelOffsetMode.Half;
                            up.InterpolationMode = InterpolationMode.Bilinear;
                            up.DrawImage(source, new Rectangle(Point.Empty, twice.Size), 0, 0, p.Width, p.Height, GraphicsUnit.Pixel, attributes);
                        }
                        g.DrawImage(twice, dest, 0, 0, twice.Width, twice.Height, GraphicsUnit.Pixel, attributes);
                    }
                    else g.DrawImage(source, dest, 0, 0, source.Width, source.Height, GraphicsUnit.Pixel, attributes);
                }
            }
            // 主窗只显示接近实色的像素，避免浏览器底色从插值后的边沿透出来。
            var runs = AlphaRuns(bitmap, out var binary, 244);
            if (binary || runs is not { Length: > 0 }) return null;
            edge = _edge ?? new EdgeWindow();
            if (edge.Upload(bitmap, _form.Opacity, parts, bounds.Location, runs)) return edge;
        }
        catch (Exception e) when (e is ArgumentException or ExternalException or OutOfMemoryException)
        {
            // 原生分层窗口不可用时，保留原来的可交互轮廓。
        }
        if (edge != _edge) edge?.Dispose();
        return null;
    }

    // CEF 的子窗口不支持逐像素透明。只将主窗口轮廓之外的过渡像素交给 Windows 合成。
    private sealed class EdgeWindow : Form
    {
        internal Part[] Parts { get; private set; } = [];
        internal Region Interior { get; private set; } = new();
        private Point _offset;
        private Region? _lastShape;

        internal EdgeWindow()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
        }

        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= 0x08080020; // WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT
                return cp;
            }
        }

        internal void Follow(Form owner) => Location = new Point(owner.Left + _offset.X, owner.Top + _offset.Y);

        internal void Present(Form owner, Region visible)
        {
            // 动图连续帧共用同一窗口区域时，边缘也不必重新裁切。
            if (_lastShape == visible) return;
            _lastShape = visible;
            Follow(owner);
            var rim = new Region(ClientRectangle);
            rim.Translate(_offset.X, _offset.Y);
            rim.Exclude(visible);
            rim.Translate(-_offset.X, -_offset.Y);
            Region = rim;
            if (!Visible) Show(owner);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) Interior.Dispose();
            base.Dispose(disposing);
        }

        [DllImport("gdi32.dll")] private static extern nint CreateCompatibleDC(nint dc);
        [DllImport("gdi32.dll")] private static extern nint SelectObject(nint dc, nint obj);
        [DllImport("gdi32.dll")] private static extern bool DeleteObject(nint obj);
        [DllImport("gdi32.dll")] private static extern bool DeleteDC(nint dc);
        [DllImport("user32.dll")]
        private static extern bool UpdateLayeredWindow(nint hwnd, nint dest, nint position, ref Size size,
            nint source, ref Point origin, uint key, ref uint blend, uint flags);

        internal bool Upload(Bitmap bitmap, double opacity, Part[] parts, Point offset, Rectangle[] runs)
        {
            var dc = CreateCompatibleDC(0);
            if (dc == 0) return false;
            nint pixels = 0, previous = 0;
            try
            {
                pixels = bitmap.GetHbitmap(Color.FromArgb(0));
                previous = SelectObject(dc, pixels);
                var origin = Point.Empty;
                var size = bitmap.Size;
                uint blend = 0x01000000 | ((uint)Math.Round(opacity * 255) << 16); // AC_SRC_ALPHA
                if (previous == 0 || !UpdateLayeredWindow(Handle, 0, 0, ref size, dc, ref origin, 0, ref blend, 2))
                    return false;
                using var path = new GraphicsPath(FillMode.Winding);
                path.AddRectangles(runs);
                Interior.MakeEmpty();
                Interior.Union(path);
                Interior.Translate(offset.X, offset.Y);
                Parts = parts;
                _offset = offset;
                _lastShape = null;
                return true;
            }
            finally
            {
                if (previous != 0) SelectObject(dc, previous);
                if (pixels != 0) DeleteObject(pixels);
                DeleteDC(dc);
            }
        }
    }
}
