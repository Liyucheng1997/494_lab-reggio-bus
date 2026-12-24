using System.Diagnostics;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;

namespace ReggioBus;

public partial class MainWindow : Window
{
    const int Expired = 180; // Seconds after which the site stops calling data live.
    readonly Settings settings;
    readonly DispatcherTimer tick = new() { Interval = TimeSpan.FromSeconds(1) };
    readonly Dictionary<string, Stop> stops = [];
    readonly Dictionary<string, Line> lines = [];
    Network? network;
    Live? live;
    long skew; // Server clock minus this computer's clock.
    long due, networkDue;
    int failures;
    bool busy, locked, error, retired;
    (bool work, string half)? choice; // The direction picked by hand, for this half of the day only.
    IntPtr handle;
    SettingsWindow? dialog;

    static long Clock => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    long Now => Clock + skew;
    public bool Alive => handle != IntPtr.Zero && IsWindow(handle);

    public MainWindow(Settings settings)
    {
        this.settings = settings;
        InitializeComponent();
        Topmost = settings.Topmost;
        ContextMenu = BuildMenu();
        SourceInitialized += (_, _) => { Pin(); HwndSource.FromHwnd(handle)!.AddHook(StayBehind); };
        Loaded += (_, _) => { Place(); Render(); tick.Start(); };
        SizeChanged += (_, _) => Clamp();
        MouseLeftButtonDown += Drag;
        Other.MouseLeftButtonDown += (_, e) => e.Handled = true;
        Other.MouseLeftButtonUp += (_, _) => { var (work, half) = Direction(); choice = (!work, half); Render(); };
        tick.Tick += (_, _) => { Render(); _ = Refresh(); };
        SystemEvents.SessionSwitch += OnSession;
        SystemEvents.PowerModeChanged += OnPower;
        SystemEvents.DisplaySettingsChanged += OnDisplay;
        Closing += (_, e) => { if (!retired) e.Cancel = true; };
    }

    // Stops this window for good; the app opens a new one if it still needs it.
    public void Retire()
    {
        retired = true;
        tick.Stop();
        SystemEvents.SessionSwitch -= OnSession;
        SystemEvents.PowerModeChanged -= OnPower;
        SystemEvents.DisplaySettingsChanged -= OnDisplay;
        try { Close(); } catch (InvalidOperationException) { }
    }
    void OnSession(object? s, SessionSwitchEventArgs e) => Dispatcher.BeginInvoke(() =>
    {
        if (e.Reason == SessionSwitchReason.SessionLock) locked = true;
        if (e.Reason == SessionSwitchReason.SessionUnlock) { locked = false; due = 0; }
    });
    void OnPower(object? s, PowerModeChangedEventArgs e) => Dispatcher.BeginInvoke(() => { if (e.Mode == PowerModes.Resume) due = 0; });
    void OnDisplay(object? s, EventArgs e) => Dispatcher.BeginInvoke(Clamp);

    // ---- Data ----

    async Task Refresh()
    {
        if (busy || locked || Clock < due) return;
        busy = true;
        try
        {
            if (network == null || Clock >= networkDue)
            {
                network = await Transit.GetNetwork(settings.Server);
                networkDue = Clock + 6 * 3600;
                stops.Clear(); lines.Clear();
                foreach (var s in network.Stops) stops[s.Id] = s;
                foreach (var l in network.Lines) lines[l.Id] = l;
            }
            Commute[] trips = [.. new[] { settings.Work, settings.Home }.Where(c => c.Ready)];
            if (trips.Length == 0) { due = Clock + 3600; return; }
            var answer = await Transit.GetLive(settings.Server, trips);
            live = answer;
            skew = answer.Now - Clock;
            error = false;
            failures = 0;
            due = Clock + Pause(answer);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        {
            error = true;
            due = Clock + Math.Min(15 << Math.Min(failures++, 3), 120);
        }
        finally { busy = false; Render(); }
    }

    // Ask when the site expects newer data, and less often while no bus is near.
    long Pause(Live answer)
    {
        var next = answer.Journeys.SelectMany(j => j.Options).Select(p => p[0].Time).DefaultIfEmpty(double.MaxValue).Min();
        return next - answer.Now > 3600 ? 60 : Math.Clamp((long)Math.Ceiling((answer.Wait ?? 15000) / 1000), 10, 30);
    }

    Leg[][]? Upcoming(Commute c) => live?.Journeys.FirstOrDefault(j => j.From == c.From && j.To == c.To)
        ?.Options.Where(p => p[0].Predicted >= Now).ToArray();

    // ---- Display ----

    // Mornings lead with the way to work, afternoons with the way home.
    (bool work, string half) Direction()
    {
        var local = Transit.Local(Now);
        var half = local.ToString("yyyyMMdd") + (local.Hour < 12 ? "a" : "p");
        if (choice is { } c && c.half == half) return c;
        return (local.Hour < 12, half);
    }

    void Render()
    {
        if (retired) return;
        var work = Direction().work;
        var trip = work ? settings.Work : settings.Home;
        var other = work ? settings.Home : settings.Work;
        Heading.Text = work ? "上班" : "回家";
        ShowOther(other, work ? "回家" : "上班");

        var options = Upcoming(trip);
        var stale = live != null && Now - live.Now >= Expired;
        if (!trip.Ready) ShowEmpty("还没有选" + Heading.Text + "的上下车站。", true);
        else if (options == null) ShowEmpty(error ? "连不上公交服务，正在重试。" : "正在加载…", false);
        else if (options.Length == 0)
            ShowEmpty(stale ? "数据中断，暂时查不到班次。" : live!.Covered ? "未来 24 小时没有找到班次。" : "时刻表已过期，等待数据源更新。", false);
        else ShowTrip(trip, options, stale);
        ShowStatus(options, stale);
    }

    void ShowEmpty(string text, bool setup)
    {
        Main.Visibility = Visibility.Collapsed;
        Empty.Visibility = Visibility.Visible;
        EmptyText.Text = text;
        Setup.Visibility = setup ? Visibility.Visible : Visibility.Collapsed;
    }

    void ShowStatus(Leg[][]? options, bool stale)
    {
        var realtime = options is { Length: > 0 } && options[0][0].Delay != null;
        Status.Text = live == null ? (error ? "离线" : "") : stale ? "离线 · " + Transit.Clock(live.Now)
            : options is not { Length: > 0 } ? "" : realtime ? "实时" : "计划时刻";
        Dot.Visibility = Status.Text == "" ? Visibility.Collapsed : Visibility.Visible;
        Dot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, stale || live == null ? "Warn" : realtime ? "Accent" : "Muted");
    }

    void ShowTrip(Commute trip, Leg[][] options, bool stale)
    {
        Empty.Visibility = Visibility.Collapsed;
        Main.Visibility = Visibility.Visible;
        var plan = options[0];
        Leg first = plan[0], last = plan[^1];

        Countdown.Inlines.Clear();
        void Add(string text, double size, bool strong) => Countdown.Inlines.Add(new Run(text)
        { FontSize = size, FontWeight = strong ? FontWeights.SemiBold : FontWeights.Normal });
        var minutes = Minutes(first);
        if (minutes <= 1) Add("即将发车", 30, true);
        else if (minutes < 60) { Add(minutes.ToString(), 42, true); Add(" 分钟后发车", 14, false); }
        else
        {
            Add((minutes / 60).ToString(), 34, true); Add(" 小时 ", 14, false);
            if (minutes % 60 > 0) { Add((minutes % 60).ToString(), 34, true); Add(" 分", 14, false); }
        }

        Badges.Children.Clear();
        foreach (var leg in plan) Badges.Children.Add(Badge(leg.Line));
        From.Text = StopName(trip.From);
        To.Text = StopName(trip.To);
        Depart.Text = Day(first.Time) + Transit.Clock(first.Time);
        Arrive.Text = Day(last.Until) + Transit.Clock(last.Until);
        Detail.Text = "开往 " + first.To + " · 站台 " + first.Platform + " · " + Delay(first.Delay)
            + (plan.Length > 1 ? "\n在 " + StopName(first.End) + " 换乘 " + (lines.GetValueOrDefault(plan[1].Line)?.No ?? plan[1].Line)
                + " 路，" + Transit.Clock(plan[1].Time) + " 发车" : "");
        Position.Text = Where(first, trip.From, stale);
        var later = options.Skip(1).Select(p => Transit.Clock(p[0].Time)).ToArray();
        Later.Text = "之后  " + string.Join("   ", later);
        Later.Visibility = later.Length > 0 ? Visibility.Visible : Visibility.Collapsed;
    }

    void ShowOther(Commute trip, string name)
    {
        Other.Visibility = trip.Ready ? Visibility.Visible : Visibility.Collapsed;
        var next = Upcoming(trip)?.FirstOrDefault();
        OtherName.Text = name + (next == null ? "" : "  " + string.Join(" → ", next.Select(l => lines.GetValueOrDefault(l.Line)?.No ?? l.Line)) + " 路");
        OtherTime.Text = next == null ? "—" : Day(next[0].Time) + Transit.Clock(next[0].Time) + (Minutes(next[0]) is > 1 and < 60 and var m ? " · " + m + " 分钟" : "");
    }

    // Says where the bus is, and why not when that is unknown.
    string Where(Leg leg, string from, bool stale)
    {
        if (stale) return "数据中断，以下为 " + Transit.Clock(live!.Now) + " 查到的时间";
        var bus = live!.Buses.FirstOrDefault(b => b.Trip == leg.Trip && b.Date == leg.Date && b.Line == leg.Line && Now - b.Time <= Expired);
        if (bus != null)
        {
            var text = stops.TryGetValue(bus.Next, out var next) ? (bus.Stopped ? "停靠 " : "下一站 ") + next.Name : "车辆 #" + bus.Id;
            if (stops.TryGetValue(from, out var origin))
            {
                var m = Transit.Distance(bus.Point, origin.Point);
                text += " · 距上车站 " + (m >= 1000 ? (m / 1000).ToString("0.0") + " km" : Math.Round(m) + " m");
            }
            return text + " · " + Math.Max(0, Now - bus.Time) + " 秒前";
        }
        return live.Buses.Length > 0 && live.Buses.All(b => b.Trip == "")
            ? "数据源没给车次，看不到这班车在哪"
            : "这班车暂无定位";
    }

    int Minutes(Leg leg) => (int)Math.Ceiling((leg.Time - Now) / 60);
    string StopName(string id) => stops.GetValueOrDefault(id)?.Name ?? id;
    string Day(double time) => (Transit.Local(time).Date - Transit.Local(Now).Date).Days switch { 0 => "", 1 => "明天 ", _ => Transit.Local(time).ToString("M/d ") };
    static string Delay(double? delay)
    {
        if (delay is not { } d) return "计划时刻";
        if (Math.Abs(d) < 60) return "准点";
        return (d > 0 ? "晚点 " : "提前 ") + Math.Round(Math.Abs(d) / 60) + " 分";
    }

    Border Badge(string id)
    {
        var line = lines.GetValueOrDefault(id);
        Brush fill;
        try { fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString(line?.Color ?? "#44594e")); }
        catch (FormatException) { fill = Brushes.DimGray; }
        return new Border
        {
            Background = fill, CornerRadius = new CornerRadius(9), MinWidth = 38, Padding = new Thickness(9, 4, 9, 5), Margin = new Thickness(6, 0, 0, 0),
            Child = new TextBlock { Text = line?.No ?? id, Foreground = Brushes.White, FontSize = 17, FontWeight = FontWeights.SemiBold, HorizontalAlignment = HorizontalAlignment.Center },
        };
    }

    // ---- Menu and settings ----

    ContextMenu BuildMenu()
    {
        var menu = new ContextMenu();
        MenuItem Item(string text, Action run, bool check = false)
        {
            var item = new MenuItem { Header = text, IsCheckable = check };
            item.Click += (_, _) => run();
            menu.Items.Add(item);
            return item;
        }
        Item("立即刷新", () => { due = 0; _ = Refresh(); });
        Item("打开公交网站", () => Process.Start(new ProcessStartInfo(settings.Server) { UseShellExecute = true })?.Dispose());
        Item("设置站点…", () => OpenSettings(this, new RoutedEventArgs()));
        menu.Items.Add(new Separator());
        var top = Item("总在最前", () => { settings.Topmost = !settings.Topmost; settings.Save(); Topmost = settings.Topmost; Pin(); }, true);
        var auto = Item("开机自动启动", () => Settings.AutoStart = !Settings.AutoStart, true);
        menu.Items.Add(new Separator());
        Item("退出", () => { Retire(); Application.Current.Shutdown(); });
        menu.Opened += (_, _) =>
        {
            top.IsChecked = settings.Topmost;
            auto.IsChecked = Settings.AutoStart;
            // This window never takes focus, so without this a click elsewhere would not close the menu.
            if (PresentationSource.FromVisual(menu) is HwndSource popup) SetForegroundWindow(popup.Handle);
        };
        return menu;
    }

    void OpenSettings(object sender, RoutedEventArgs e)
    {
        if (dialog != null) { dialog.Activate(); return; }
        dialog = new SettingsWindow(settings);
        dialog.Closed += (_, _) =>
        {
            if (dialog!.Saved) { live = null; choice = null; due = 0; Render(); _ = Refresh(); }
            dialog = null;
        };
        dialog.Show();
        dialog.Activate();
    }

    // ---- Window placement ----

    void Drag(object sender, MouseButtonEventArgs e)
    {
        DragMove();
        settings.Left = Left;
        settings.Top = Top;
        settings.Save();
    }

    void Place()
    {
        var area = SystemParameters.WorkArea;
        Left = settings.Left ?? area.Right - ActualWidth - 8;
        Top = settings.Top ?? area.Top + 8;
        Clamp();
    }

    // Keep the card reachable after a monitor is unplugged or the resolution changes.
    void Clamp()
    {
        double left = SystemParameters.VirtualScreenLeft, top = SystemParameters.VirtualScreenTop;
        Left = Math.Clamp(Left, left, Math.Max(left, left + SystemParameters.VirtualScreenWidth - ActualWidth));
        Top = Math.Clamp(Top, top, Math.Max(top, top + SystemParameters.VirtualScreenHeight - ActualHeight));
    }

    // On the desktop: owned by the shell's desktop window, so Win+D leaves it visible, and behind every other window.
    void Pin()
    {
        handle = new WindowInteropHelper(this).Handle;
        SetWindowLongPtr(handle, GWL_EXSTYLE, GetWindowLongPtr(handle, GWL_EXSTYLE) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
        SetWindowLongPtr(handle, GWLP_HWNDPARENT, settings.Topmost ? IntPtr.Zero : FindWindow("Progman", null));
        SetWindowPos(handle, settings.Topmost ? HWND_TOPMOST : HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    }

    public void Repin()
    {
        if (!settings.Topmost && GetWindow(handle, GW_OWNER) != FindWindow("Progman", null)) Pin();
    }

    // Showing, clicking or dragging a window normally raises it; on the desktop it has to stay at the back.
    IntPtr StayBehind(IntPtr window, int message, IntPtr w, IntPtr data, ref bool handled)
    {
        if (message == WM_WINDOWPOSCHANGING && !settings.Topmost)
        {
            var place = Marshal.PtrToStructure<WindowPos>(data);
            place.After = HWND_BOTTOM;
            place.Flags &= ~SWP_NOZORDER;
            Marshal.StructureToPtr(place, data, false);
        }
        return IntPtr.Zero;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct WindowPos { public IntPtr Window, After; public int X, Y, Width, Height; public uint Flags; }
    const int WM_WINDOWPOSCHANGING = 0x46;
    const int GWL_EXSTYLE = -20, GWLP_HWNDPARENT = -8, GW_OWNER = 4;
    const nint WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
    const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 16;
    static readonly IntPtr HWND_BOTTOM = 1, HWND_TOPMOST = -1;
    [DllImport("user32.dll")] static extern nint GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] static extern nint SetWindowLongPtr(IntPtr window, int index, nint value);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string type, string? title);
}
