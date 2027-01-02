using System.Drawing.Drawing2D;
using System.Text.Json;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.CompilerServices;

namespace MusicPlayer.Host;

/// <summary>同一扇 WinForms 窗口切换外壳。区域以客户端物理像素表示，宿主不识别皮肤和面板名。</summary>
internal sealed partial class DesktopWindow
{
    private sealed record Saved(Rectangle Bounds, Size Minimum, FormBorderStyle Border, FormWindowState State, bool TopMost);
    private sealed record Part(int X, int Y, int Width, int Height, int RadiusX, int RadiusY, string? Mask, int? Frame);
    private sealed record Layout(int Width, int Height, bool Pinned, Part[] Parts, bool FullWorkArea, bool SkinDrag);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly Form _form;
    private readonly System.Windows.Forms.Timer _drag = new() { Interval = 16 };
    private readonly System.Windows.Forms.Timer _pin = new() { Interval = 500 };
    private Saved? _saved;
    private Point _anchor;
    private Point _offset;
    private int _transparentTop;
    internal bool Active => _saved != null;

    private Screen Display => Screen.FromPoint(new Point(_anchor.X, _anchor.Y - 1));
    private SkinDragSurface? _skinDrag;
    internal event Action<string, int>? SkinGesture;

    // 预览布局需要知道窗口被工作区临时推移前的锚点，以及工具条当前所在的窗口原点。
    internal object? PreviewPosition()
    {
        if (!Active) return null;
        var screen = Display;
        var area = screen.WorkingArea;
        return new
        {
            x = _anchor.X - area.Left, y = _anchor.Y - area.Top,
            left = _form.Left - area.Left, top = _form.Top - area.Top,
            width = area.Width, height = area.Height,
            centerX = screen.Bounds.Left - area.Left + screen.Bounds.Width / 2,
            centerY = screen.Bounds.Top - area.Top + screen.Bounds.Height / 2,
        };
    }

    private readonly SkinLibrary _skins;
    private sealed record Mask(Size Size, Rectangle[]? Runs, bool Binary = false);
    private readonly ConditionalWeakTable<byte[], Mask> _masks = new();
    private readonly Dictionary<string, GifMasks> _animations = new();

    // 只解码实际显示过的帧。缩放复用源图坐标，眨眼等相同轮廓共用一份扫描结果。
    private sealed class GifMasks(byte[] bytes) : IDisposable
    {
        private readonly MemoryStream _stream = new(bytes, false);
        private Bitmap? _image;
        private Mask?[]? _frames;
        private int _loaded;
        private readonly List<Mask> _shapes = new();
        private int _runs;

        public Mask? Frame(int index)
        {
            if (index < 0) return null;
            try
            {
                if (_frames == null)
                {
                    _image = new Bitmap(_stream);
                    _frames = new Mask?[_image.GetFrameCount(FrameDimension.Time)];
                }
                if (index >= _frames.Length) return null;
                if (_frames[index] is { } cached) return cached;
                _image!.SelectActiveFrame(FrameDimension.Time, index);
                var rows = AlphaRuns(_image, out _);
                var mask = _shapes.Find(m => m.Runs != null && rows != null && m.Runs.AsSpan().SequenceEqual(rows));
                if (mask == null)
                {
                    // 限制高噪声动图的累计缓存，超过预算的帧沿用矩形回退。
                    if (rows != null && (_runs += rows.Length) > 262144) rows = null;
                    mask = new Mask(_image.Size, rows);
                    _shapes.Add(mask);
                }
                _frames[index] = mask;
                if (++_loaded == _frames.Length) Dispose();
                return mask;
            }
            catch (Exception e) when (e is ArgumentException or ExternalException or OutOfMemoryException)
            {
                _frames = [];
                Dispose();
                return null;
            }
        }

        public void Dispose()
        {
            _image?.Dispose();
            _image = null;
            _stream.Dispose();
        }
    }

    private void ReleaseAnimations(Part[] parts)
    {
        foreach (var url in _animations.Keys.ToArray())
            if (!parts.Any(p => p.Frame != null && p.Mask == url) && _animations.Remove(url, out var animation))
                animation.Dispose();
    }

    internal DesktopWindow(Form form, SkinLibrary skins)
    {
        form.FormClosed += (_, _) => ReleaseAnimations([]);
        _form = form;
        _skins = skins;
        _drag.Tick += (_, _) =>
        {
            if ((Control.MouseButtons & MouseButtons.Left) == 0 || !Active)
            {
                _drag.Stop();
                return;
            }
            MoveTo(Cursor.Position, _offset);
        };
        _pin.Tick += (_, _) => KeepOnTop();
        form.LocationChanged += (_, _) => _edge?.Follow(form);
        form.Disposed += (_, _) => { _edge?.Dispose(); _drag.Dispose(); _pin.Dispose(); };
    }

    [DllImport("user32.dll")]
    private static extern nint GetWindow(nint window, uint command);
    [DllImport("user32.dll")]
    private static extern nint GetAncestor(nint window, uint flags);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(nint window);
    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(nint window, out Rect rect);
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);

    private void KeepOnTop()
    {
        if (!Active || !_pin.Enabled || !_form.Visible || !_form.Enabled || !_form.IsHandleCreated
            || _form.WindowState == FormWindowState.Minimized || _form.Region is not { } shape) return;

        // 只检查上方窗口和实际可见轮廓，跳过自己的弹窗。限制遍历次数，避免窗口销毁引起循环。
        const uint previous = 3, rootOwner = 3;
        var player = _form.Handle;
        var other = player;
        for (var i = 0; i < 128; ++i)
        {
            other = GetWindow(other, previous);
            if (other == 0) break;
            if (!IsWindowVisible(other) || !GetWindowRect(other, out var rect)
                || GetAncestor(other, rootOwner) == player) continue;
            if (!shape.IsVisible(Rectangle.FromLTRB(rect.Left - _form.Left, rect.Top - _form.Top,
                rect.Right - _form.Left, rect.Bottom - _form.Top))) continue;

            const uint noSize = 1, noMove = 2, noActivate = 0x10;
            SetWindowPos(player, -1 /* HWND_TOPMOST */, 0, 0, 0, 0, noSize | noMove | noActivate);
            break;
        }
    }

    internal void BeginDrag()
    {
        if (!Active || (Control.MouseButtons & MouseButtons.Left) == 0) return;
        _offset = _form.PointToClient(Cursor.Position);
        _drag.Start();
    }

    internal void MoveTo(Point pointer, Point offset)
    {
        if (!Active) return;
        var size = _form.Size;
        var area = Screen.FromPoint(pointer).WorkingArea;
        var desired = new Point(pointer.X - offset.X + size.Width / 2, pointer.Y - offset.Y + size.Height);
        _form.Location = Place(desired, size, area);
        _anchor = new Point(_form.Left + size.Width / 2, _form.Bottom);
    }

    // 预留画布的透明部分可以越过工作区顶边。只在可见内容放不下时临时下移。
    private Point Place(Point anchor, Size size, Rectangle area)
    {
        int left = Math.Clamp(anchor.X - size.Width / 2, area.Left, Math.Max(area.Left, area.Right - size.Width));
        int top = area.Top - _transparentTop;
        return new Point(left, Math.Clamp(anchor.Y - size.Height, top, Math.Max(top, area.Bottom - size.Height)));
    }

    internal bool Apply(string json)
    {
        if (string.IsNullOrEmpty(json)) { Restore(); return true; }
        if (json.Length > 8192) return false;
        Layout? layout;
        try { layout = JsonSerializer.Deserialize<Layout>(json, Json); }
        catch (JsonException) { return false; }
        if (layout == null || layout.Width is < 120 or > 16384 || layout.Height is < 40 or > 16384
            || layout.Parts is not { Length: > 0 and <= 24 }
            || layout.Parts.Any(p => p == null || p.Width is < 1 or > 16384 || p.Height is < 1 or > 16384
                || p.X is < -16384 or > 16384 || p.Y is < -16384 or > 16384)) return false;

        ReleaseAnimations(layout.Parts);
        bool hasDynamic = layout.Parts.Any(part => part.Frame != null);
        using var shape = new Region();
        shape.MakeEmpty();
        var smooth = PrepareEdge(layout);
        if (smooth != null) shape.Union(smooth.Interior);
        foreach (var part in layout.Parts)
        {
            if (smooth != null && smooth.Parts.Contains(part)) continue;
            using var path = MaskOutline(part, hasDynamic) ?? Outline(part);
            if (path.PointCount != 0) shape.Union(path);
        }
        shape.Intersect(new Rectangle(0, 0, layout.Width, layout.Height));
        if (!shape.IsVisible(new Rectangle(0, 0, layout.Width, layout.Height))) return false;

        if (_saved == null)
        {
            var state = _form.WindowState;
            var bounds = state == FormWindowState.Normal ? _form.Bounds : _form.RestoreBounds;
            _saved = new Saved(bounds, _form.MinimumSize, _form.FormBorderStyle, state, _form.TopMost);
            _anchor = new Point(_form.Left + _form.Width / 2, _form.Bottom - 20);
            _form.WindowState = FormWindowState.Normal;
            _form.MinimumSize = Size.Empty;
            _form.FormBorderStyle = FormBorderStyle.None;
        }
        var area = Display.WorkingArea;
        // 全工作区画布的原点保持固定，否则向下拖动浮层会把原生窗口反向推到屏幕外。
        _transparentTop = layout.FullWorkArea ? 0 : Math.Max(0, layout.Parts.Min(p => p.Y));
        var size = new Size(layout.Width, layout.Height);
        var target = new Rectangle(Place(_anchor, size, area), size);
        if (_form.Bounds != target) _form.Bounds = target;
        // 即使播放帧不同，轮廓也可能相同。避免无效的原生窗口重绘。
        if (_animations.Count > 0 && _form.Region is { } current)
        {
            using var graphics = _form.CreateGraphics();
            if (!current.Equals(shape, graphics)) _form.Region = shape.Clone();
        }
        else _form.Region = shape.Clone();
        if (smooth != _edge)
        {
            _edge?.Dispose();
            _edge = smooth;
        }
        _edge?.Present(_form, _form.Region!);
        if (_form.TopMost != layout.Pinned) _form.TopMost = layout.Pinned;
        _pin.Enabled = layout.Pinned;
        if (layout.SkinDrag && layout.FullWorkArea && target == area)
        {
            _skinDrag ??= new SkinDragSurface((phase, dx) => SkinGesture?.Invoke(phase, dx));
            _skinDrag.UpdateArea(_form, shape);
        }
        else CloseSkinDrag();
        return true;
    }

    private void CloseSkinDrag()
    {
        _skinDrag?.Dispose();
        _skinDrag = null;
    }

    // 缓存原图的水平不透明段。缩放时统一舍入相邻边，避免出现像素缝隙。
    private GraphicsPath? MaskOutline(Part part, bool hasDynamic)
    {
        if (part.Mask == null || _skins.FindImage(part.Mask) is not { } bytes) return null;
        Mask? mask;
        if (part.Frame is int index && SkinImage.IsGif(part.Mask))
        {
            if (!_animations.TryGetValue(part.Mask, out var animation))
                _animations.Add(part.Mask, animation = new GifMasks(bytes));
            mask = animation.Frame(index);
        }
        else mask = StaticMask(bytes);
        if (mask?.Runs == null) return null;
        // 空白帧不能回退成一整块白色矩形。原有静态空背景仍按原规则处理。
        if (mask.Runs.Length == 0 && !hasDynamic) return null;
        int X(int x) => part.X + (int)Math.Round((double)x * part.Width / mask.Size.Width);
        int Y(int y) => part.Y + (int)Math.Round((double)y * part.Height / mask.Size.Height);
        var path = new GraphicsPath(FillMode.Winding);
        foreach (var run in mask.Runs)
        {
            var rect = Rectangle.FromLTRB(X(run.Left), Y(run.Top), X(run.Right), Y(run.Bottom));
            if (rect.Width > 0 && rect.Height > 0) path.AddRectangle(rect);
        }
        if (path.PointCount > 0 || hasDynamic) return path;
        path.Dispose();
        return null;
    }

    private Mask StaticMask(byte[] bytes) => _masks.GetValue(bytes, static png =>
    {
        try
        {
            using var stream = new MemoryStream(png, false);
            using var image = new Bitmap(stream);
            var runs = AlphaRuns(image, out var binary);
            return new Mask(image.Size, runs, binary && runs != null &&
                (runs.Length != image.Height || runs.Any(row => row.Width != image.Width)));
        }
        catch (Exception e) when (e is ArgumentException or ExternalException or OutOfMemoryException)
        {
            return new Mask(Size.Empty, null);
        }
    });

    private static Rectangle[]? AlphaRuns(Bitmap image, out bool binary, int threshold = 128)
    {
        binary = true;
        var rect = new Rectangle(Point.Empty, image.Size);
        var data = image.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var rows = new List<Rectangle>();
            var row = new byte[rect.Width * 4];
            for (int y = 0; y < rect.Height; y++)
            {
                Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, row.Length);
                int x = 0;
                while (x < rect.Width)
                {
                    while (x < rect.Width && row[x * 4 + 3] < threshold)
                    {
                        binary &= row[x * 4 + 3] == 0;
                        x++;
                    }
                    int start = x;
                    while (x < rect.Width && row[x * 4 + 3] >= threshold)
                    {
                        binary &= row[x * 4 + 3] == 255;
                        x++;
                    }
                    if (x > start) rows.Add(new Rectangle(start, y, x - start, 1));
                    // 高噪声遮罩避免生成超大 GDI 区域。
                    if (rows.Count > 16384) return null;
                }
            }
            return rows.ToArray();
        }
        finally { image.UnlockBits(data); }
    }

    private static GraphicsPath Outline(Part part)
    {
        var path = new GraphicsPath();
        int x = part.X, y = part.Y, w = part.Width, h = part.Height;
        var dx = Math.Clamp(part.RadiusX, 0, w / 2) * 2;
        var dy = Math.Clamp(part.RadiusY, 0, h / 2) * 2;
        if (dx == 0 || dy == 0) path.AddRectangle(new Rectangle(x, y, w, h));
        else
        {
            path.AddArc(x, y, dx, dy, 180, 90);
            path.AddArc(x + w - dx, y, dx, dy, 270, 90);
            path.AddArc(x + w - dx, y + h - dy, dx, dy, 0, 90);
            path.AddArc(x, y + h - dy, dx, dy, 90, 90);
            path.CloseFigure();
        }
        return path;
    }

    internal void Restore()
    {
        if (_saved is not { } saved || _form.IsDisposed) return;
        _saved = null;
        ReleaseAnimations([]);
        _edge?.Dispose();
        _edge = null;
        CloseSkinDrag();
        _drag.Stop();
        _pin.Stop();
        _form.Region = null;
        _form.TopMost = saved.TopMost;
        _form.WindowState = FormWindowState.Normal;
        _form.FormBorderStyle = saved.Border;
        _form.MinimumSize = saved.Minimum;
        _form.Bounds = saved.Bounds;
        _form.WindowState = saved.State;
    }
}
