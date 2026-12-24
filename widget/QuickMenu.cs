using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;

namespace ReggioBus;

// The right-click menu. WPF's own ContextMenu closes as soon as focus or the mouse capture moves, which on the
// desktop layer happens by itself. This one takes neither: it stays until something is chosen or a click lands elsewhere.
public sealed class QuickMenu : Window
{
    public record Entry(string Icon, string Text, Action Run, Func<bool>? On = null);

    const double Shadow = 16;
    static QuickMenu? current;
    readonly MouseProc proc; // Kept so the collector doesn't take the delegate Windows is holding.
    IntPtr hook;
    bool closing;

    public static void Open(IEnumerable<Entry?> entries)
    {
        current?.Dismiss();
        current = new QuickMenu(entries);
        current.Show();
    }

    QuickMenu(IEnumerable<Entry?> entries)
    {
        proc = Mouse;
        Title = "雷焦公交菜单";
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ShowInTaskbar = ShowActivated = false;
        Topmost = true;
        UseLayoutRounding = true;
        SizeToContent = SizeToContent.WidthAndHeight;
        FontFamily = (FontFamily)FindResource("Text");
        FontSize = 13.5;
        SetResourceReference(ForegroundProperty, "Ink");

        var list = new StackPanel { Margin = new Thickness(6), MinWidth = 208 };
        foreach (var entry in entries) list.Children.Add(entry == null ? Separator() : Row(entry));
        var face = new Border { CornerRadius = new CornerRadius(16), Child = list };
        face.SetResourceReference(Border.BackgroundProperty, "Card");
        var shade = new Border { CornerRadius = new CornerRadius(16), Effect = new DropShadowEffect { BlurRadius = 18, ShadowDepth = 3, Direction = 270, Opacity = .28 } };
        shade.SetResourceReference(Border.BackgroundProperty, "Card");
        Content = new Grid { Margin = new Thickness(Shadow), Children = { shade, face } };

        Left = Top = -32000; // Placed once the size and the screen's scale are known.
        SourceInitialized += (_, _) =>
        {
            var handle = new WindowInteropHelper(this).Handle;
            SetWindowLongPtr(handle, -20, GetWindowLongPtr(handle, -20) | 0x08000080 /* no activation, not in Alt+Tab */);
            HwndSource.FromHwnd(handle)!.AddHook(StayInactive);
        };
        Loaded += (_, _) => { Place(); hook = SetWindowsHookEx(14 /* WH_MOUSE_LL */, proc, GetModuleHandle(null), 0); };
        Closed += (_, _) => { if (hook != 0) UnhookWindowsHookEx(hook); hook = 0; if (current == this) current = null; };
    }

    void Dismiss() { if (!closing) { closing = true; Close(); } }

    static IntPtr StayInactive(IntPtr window, int message, IntPtr w, IntPtr l, ref bool handled)
    {
        if (message != 0x21 /* WM_MOUSEACTIVATE */) return 0;
        handled = true;
        return 3; // MA_NOACTIVATE
    }

    // Only watches for a button going down outside the menu; every event is passed on untouched.
    IntPtr Mouse(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0 && message is 0x201 or 0x204 or 0x207)
        {
            var p = Marshal.PtrToStructure<Spot>(data);
            if (GetWindowRect(new WindowInteropHelper(this).Handle, out var r))
            {
                var edge = Shadow * VisualTreeHelper.GetDpi(this).DpiScaleX;
                if (p.X < r.Left + edge || p.X >= r.Right - edge || p.Y < r.Top + edge || p.Y >= r.Bottom - edge) Dispatcher.BeginInvoke(Dismiss);
            }
        }
        return CallNextHookEx(hook, code, message, data);
    }

    // At the pointer, turned back inside at the edges of that screen.
    void Place()
    {
        GetCursorPos(out var p);
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        GetMonitorInfo(MonitorFromPoint(p, 2), ref info);
        var handle = new WindowInteropHelper(this).Handle;
        // Moving first lets the window take on that screen's scale before it is measured.
        SetWindowPos(handle, 0, p.X, p.Y, 0, 0, 0x15 /* keep size, order and focus */);
        GetWindowRect(handle, out var r);
        int w = r.Right - r.Left, h = r.Bottom - r.Top, edge = (int)(Shadow * VisualTreeHelper.GetDpi(this).DpiScaleX);
        int x = p.X - edge, y = p.Y - edge;
        if (x + w - edge > info.Work.Right) x = p.X - w + edge;
        if (y + h - edge > info.Work.Bottom) y = p.Y - h + edge;
        SetWindowPos(handle, 0, Math.Max(info.Work.Left - edge, x), Math.Max(info.Work.Top - edge, y), 0, 0, 0x15);
    }

    static UIElement Separator()
    {
        var line = new Border { Height = 1, Margin = new Thickness(12, 5, 12, 5), Opacity = .55 };
        line.SetResourceReference(Border.BackgroundProperty, "Rule");
        return line;
    }

    UIElement Row(Entry entry)
    {
        var icon = new Path { Style = (Style)FindResource("Icon"), Data = (Geometry)FindResource(entry.Icon) };
        var row = new DockPanel { LastChildFill = false };
        row.Children.Add(new Viewbox { Width = 17, Height = 17, Margin = new Thickness(0, 0, 11, 0), Child = icon });
        row.Children.Add(new TextBlock { Text = entry.Text, VerticalAlignment = VerticalAlignment.Center });
        Action? update = null;
        if (entry.On != null)
        {
            var knob = new Ellipse { Width = 14, Height = 14, Fill = Brushes.White, Margin = new Thickness(2.5) };
            var track = new Border { Width = 34, Height = 19, CornerRadius = new CornerRadius(9.5), Child = knob, Margin = new Thickness(26, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            DockPanel.SetDock(track, Dock.Right);
            row.Children.Add(track);
            update = () =>
            {
                var on = entry.On();
                knob.HorizontalAlignment = on ? HorizontalAlignment.Right : HorizontalAlignment.Left;
                track.SetResourceReference(Border.BackgroundProperty, on ? "Board" : "Rule");
            };
            update();
        }
        var button = new Border { Child = row, CornerRadius = new CornerRadius(10), Padding = new Thickness(11, 8, 11, 9), Background = Brushes.Transparent, Cursor = System.Windows.Input.Cursors.Hand };
        button.MouseEnter += (_, _) => button.SetResourceReference(Border.BackgroundProperty, "Fill");
        button.MouseLeave += (_, _) => button.Background = Brushes.Transparent;
        button.MouseLeftButtonUp += (_, _) =>
        {
            // A switch stays in view so the change can be seen; anything else closes the menu first.
            if (update != null) { entry.Run(); update(); return; }
            Dismiss();
            Application.Current.Dispatcher.BeginInvoke(entry.Run);
        };
        System.Windows.Automation.AutomationProperties.SetName(button, entry.Text);
        return button;
    }


    struct Spot { public int X, Y; }
    struct Box { public int Left, Top, Right, Bottom; }
    struct MonitorInfo { public int Size; public Box Monitor, Work; public uint Flags; }
    delegate IntPtr MouseProc(int code, IntPtr message, IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int type, MouseProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string? name);
    [DllImport("user32.dll")] static extern nint GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] static extern nint SetWindowLongPtr(IntPtr window, int index, nint value);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Spot spot);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Spot spot, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
}
