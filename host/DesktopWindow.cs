using System.Drawing.Drawing2D;
using System.Text.Json;

namespace MusicPlayer.Host;

/// <summary>同一扇 WinForms 窗口切换外壳。区域以客户端物理像素表示，宿主不识别皮肤和面板名。</summary>
internal sealed class DesktopWindow
{
    private sealed record Saved(Rectangle Bounds, Size Minimum, FormBorderStyle Border, FormWindowState State, bool TopMost);
    private sealed record Part(int X, int Y, int Width, int Height, int RadiusX, int RadiusY);
    private sealed record Layout(int Width, int Height, bool Pinned, Part[] Parts);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly Form _form;
    private readonly System.Windows.Forms.Timer _drag = new() { Interval = 16 };
    private Saved? _saved;
    private Point _anchor;
    private Point _offset;
    private int _transparentTop;
    internal bool Active => _saved != null;

    internal DesktopWindow(Form form)
    {
        _form = form;
        _drag.Tick += (_, _) =>
        {
            if ((Control.MouseButtons & MouseButtons.Left) == 0 || !Active)
            {
                _drag.Stop();
                return;
            }
            MoveTo(Cursor.Position, _offset);
        };
        form.Disposed += (_, _) => _drag.Dispose();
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

        using var shape = new Region();
        shape.MakeEmpty();
        foreach (var part in layout.Parts)
        {
            using var path = Outline(part);
            shape.Union(path);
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
        var area = Screen.FromPoint(new Point(_anchor.X, _anchor.Y - 1)).WorkingArea;
        _transparentTop = Math.Max(0, layout.Parts.Min(p => p.Y));
        var size = new Size(layout.Width, layout.Height);
        var target = new Rectangle(Place(_anchor, size, area), size);
        if (_form.Bounds != target) _form.Bounds = target;
        _form.Region = shape.Clone();
        if (_form.TopMost != layout.Pinned) _form.TopMost = layout.Pinned;
        return true;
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
        _drag.Stop();
        _form.Region = null;
        _form.TopMost = saved.TopMost;
        _form.WindowState = FormWindowState.Normal;
        _form.FormBorderStyle = saved.Border;
        _form.MinimumSize = saved.Minimum;
        _form.Bounds = saved.Bounds;
        _form.WindowState = saved.State;
    }
}
