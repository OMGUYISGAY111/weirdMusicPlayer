// 使用 Windows 自带 .NET Framework，选好目录后将安装、快捷方式和卸载交给 Velopack。
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class Setup : Form
{
    private readonly TextBox path = new TextBox();
    private readonly Label hint = new Label();
    private readonly Button install = new Button();
    private readonly Button browse = new Button();
    private bool busy;

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        Application.Run(new Setup());
    }

    public Setup()
    {
        Text = "安装 WeirdMusic";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Microsoft YaHei UI", 9F);
        ClientSize = new Size(508, 252);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        BackColor = Color.White;
        var title = new Label { Text = "WeirdMusic", Font = new Font(Font.FontFamily, 18, FontStyle.Bold) };
        title.SetBounds(22, 16, 450, 42);
        var info = new Label { Text = "选择安装目录。安装后可从桌面或开始菜单启动。" };
        info.SetBounds(25, 67, 458, 24);
        path.SetBounds(25, 98, 375, 28);
        browse.SetBounds(408, 96, 75, 30);
        browse.Text = "浏览…";
        hint.SetBounds(25, 136, 458, 48);
        hint.ForeColor = Color.DimGray;
        install.SetBounds(345, 191, 138, 39);
        install.Text = "开始安装";
        install.BackColor = Color.FromArgb(210, 38, 95);
        install.ForeColor = Color.White;
        install.FlatStyle = FlatStyle.Flat;
        Controls.AddRange(new Control[] { title, info, path, browse, hint, install });
        AcceptButton = install;
        path.TextChanged += delegate { ValidatePath(); };
        path.Text = Path.Combine(DriveInfo.GetDrives().Any(d => d.Name == @"D:\" && d.DriveType == DriveType.Fixed && d.IsReady)
            ? @"D:\" : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "WeirdMusic");
        browse.Click += delegate {
            using (var dialog = new FolderBrowserDialog { Description = "选择上级目录，将在其中创建 WeirdMusic 文件夹" })
                if (dialog.ShowDialog(this) == DialogResult.OK)
                    path.Text = Path.Combine(dialog.SelectedPath, "WeirdMusic");
        };
        install.Click += async delegate {
            string target = ValidatePath();
            if (target == null) return;
            busy = true;
            install.Enabled = browse.Enabled = path.Enabled = false;
            hint.Text = "正在准备安装，请稍候…";
            try {
                await Task.Run(() => RunInstaller(target));
                busy = false;
                Close();
            } catch (Exception e) {
                busy = false;
                browse.Enabled = path.Enabled = true;
                ValidatePath();
                MessageBox.Show(this, e.Message, "安装未完成", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        };
        FormClosing += (sender, e) => { e.Cancel = busy; };
    }

    private string ValidatePath()
    {
        install.Enabled = false;
        try {
            string target = path.Text.Trim().TrimEnd('\\');
            if (target.Length < 4 || target[1] != ':' || target[2] != '\\' || Path.GetFullPath(target) != target)
                throw new IOException("请输入本机磁盘上的完整文件夹路径。");
            var drive = new DriveInfo(Path.GetPathRoot(target));
            if (drive.DriveType != DriveType.Fixed) throw new IOException("请选择本机固定磁盘。");
            if (File.Exists(target) || (Directory.Exists(target) && Directory.EnumerateFileSystemEntries(target).Any()))
                throw new IOException("请选择空文件夹。已安装的版本请在播放器设置中更新。");
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("installer")) {
                double required = Math.Ceiling((stream.Length * 5d + 512 * 1048576d) / 1073741824d * 10) / 10;
                hint.Text = string.Format("安装预留 {0:F1} GiB    ·    {1} 可用 {2:F1} GiB", required, drive.Name, drive.AvailableFreeSpace / 1073741824d);
                if (drive.AvailableFreeSpace < required * 1073741824d) {
                    hint.Text += "\n可用空间不足，请更换磁盘。";
                    return null;
                }
            }
            install.Enabled = true;
            return target;
        } catch (Exception e) { hint.Text = e.Message; return null; }
    }

    private static void RunInstaller(string target)
    {
        var parent = Directory.CreateDirectory(Path.GetDirectoryName(target));
        string file = Path.Combine(parent.FullName, "WeirdMusic-" + Guid.NewGuid().ToString("N") + ".exe");
        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("installer"))
        using (var output = new FileStream(file, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            source.CopyTo(output);
        try {
            var start = new ProcessStartInfo(file, "--installto \"" + target + "\"") { UseShellExecute = false };
            using (var process = Process.Start(start)) {
                process.WaitForExit();
                if (process.ExitCode != 0) throw new IOException("安装程序已退出，请检查目标目录是否可写。");
            }
        } finally { File.Delete(file); }
    }
}
