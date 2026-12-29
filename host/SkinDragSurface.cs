namespace MusicPlayer.Host;

// 主窗口裁掉的区域收不到鼠标事件。只在缩放时用不抢焦点的从属窗补齐空白，
// Windows 会穿透 alpha=0 的像素，因此用最低非零透明度，滑杆和皮肤仍走原窗口。
internal sealed class SkinDragSurface : Form
{
    private readonly Action<string, int> _notify;
    private Point? _last;
    private int _distance;
    private bool _dragging;

    internal SkinDragSurface(Action<string, int> notify)
    {
        _notify = notify;
        ShowInTaskbar = false;
        SetStyle(ControlStyles.Selectable, false);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.Black;
        Cursor = Cursors.SizeWE;
    }

    protected override bool ShowWithoutActivation => true;

    protected override void WndProc(ref Message m)
    {
        // ShowWithoutActivation 只管显示。按下时若激活从属窗，CEF 会失焦并收起整个面板。
        const int wmMouseActivate = 0x0021, maNoActivate = 3;
        if (m.Msg == wmMouseActivate)
        {
            m.Result = maNoActivate; // 保留按下消息，仍由本窗捕获后续移动。
            return;
        }
        base.WndProc(ref m);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var style = base.CreateParams;
            style.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE，Esc 始终交给播放器。
            return style;
        }
    }

    internal void UpdateArea(Form owner, Region visible)
    {
        if (Bounds != owner.Bounds) Bounds = owner.Bounds;
        var blank = new Region(ClientRectangle);
        blank.Exclude(visible);
        Region = blank;
        if (Visible) return;
        Opacity = owner.Opacity / 255;
        Show(owner);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        _last = e.Location;
        _distance = 0;
        _dragging = false;
        Capture = true;
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (_last is not { } last) return;
        int dx = e.X - last.X;
        if (!_dragging && (Math.Abs(dx) < SystemInformation.DragSize.Width || Math.Abs(dx) <= Math.Abs(e.Y - last.Y))) return;
        _dragging = true;
        _distance += dx;
        _last = e.Location;
        if (dx != 0) _notify("move", _distance);
        // 记录换边后的起点，不把跳跃距离算进轮播。相邻屏幕沿用编辑器的自然穿越规则。
        if ((e.X <= 0 || e.X >= Width - 1) && (MouseButtons & MouseButtons.Left) != 0)
        {
            var point = Cursor.Position;
            var next = HostApi.EditorPointerTarget(point, Screen.AllScreens.Select(s => s.Bounds));
            if (next == point) return;
            Cursor.Position = next;
            _last = PointToClient(next);
        }
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (_last == null || e.Button != MouseButtons.Left) return;
        _last = null;
        Capture = false;
        _notify(_dragging ? "commit" : "dismiss", _distance);
    }

    protected override void OnMouseCaptureChanged(EventArgs e)
    {
        base.OnMouseCaptureChanged(e);
        if (Capture || _last == null) return;
        _last = null;
        if (!Disposing) _notify("cancel", 0);
    }
}
