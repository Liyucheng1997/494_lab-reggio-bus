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
    string shown = "";
    bool busy, locked, error, retired;
    (bool work, string half)? choice; // The direction picked by hand, for this half of the day only.
    IntPtr handle;
    SettingsWindow? dialog;
    bool glass; // MacDesk is running.
    bool compact; // Shown as glass, in the space MacDesk leaves around its frames.
    bool dragging;
    Wallpaper? wallpaper;
    long wallpaperDue;
    readonly long opened = Environment.TickCount64;

    static long Clock => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    long Now => Clock + skew;
    public bool Alive => handle != IntPtr.Zero && IsWindow(handle);

    public MainWindow(Settings settings)
    {
        this.settings = settings;
        InitializeComponent();
        Topmost = settings.Topmost;
        MouseRightButtonUp += ShowMenu;
        SourceInitialized += (_, _) => { Pin(); HwndSource.FromHwnd(handle)!.AddHook(StayBehind); };
        Loaded += (_, _) => { Place(); Dress(); Watch(); tick.Start(); };
        LocationChanged += (_, _) => Aim();
        SizeChanged += (_, _) => Place();
        MouseLeftButtonDown += Drag;
        Other.MouseLeftButtonDown += (_, e) => e.Handled = true;
        Other.MouseLeftButtonUp += (_, _) => { var (work, half) = Direction(); choice = (!work, half); Render(); };
        tick.Tick += (_, _) => { if (Stamp() != shown) Render(); _ = Refresh(); };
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
    void OnDisplay(object? s, EventArgs e) => Dispatcher.BeginInvoke(Place);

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

    // Everything on the card that moves with the clock. Redrawing costs far more than comparing this once a second.
    string Stamp()
    {
        var text = $"{Direction()} {error} {live != null && Now - live.Now >= Expired}";
        foreach (var trip in new[] { settings.Work, settings.Home })
            if (Upcoming(trip)?.FirstOrDefault() is { } p)
                text += $" {p[0].Date}{p[0].Trip} {Minutes(p[0])} {(Sighting(p[0]) is { } bus ? (Now - bus.Time) / 5 : -1)}";
        return text;
    }

    Bus? Sighting(Leg leg) => live!.Buses.FirstOrDefault(b => b.Trip == leg.Trip && b.Date == leg.Date && b.Line == leg.Line && Now - b.Time <= Expired);

    void Render()
    {
        if (retired) return;
        shown = Stamp();
        var work = Direction().work;
        var trip = work ? settings.Work : settings.Home;
        var other = work ? settings.Home : settings.Work;
        Heading.Text = work ? "上班" : "回家";
        HeadIcon.Data = (Geometry)FindResource(work ? "Briefcase" : "House");
        OtherIcon.Data = (Geometry)FindResource(work ? "House" : "Briefcase");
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

    // The card is one shape, so the notches show the wallpaper and the illustration keeps to the rounded corners.
    void Outline(object? sender, SizeChangedEventArgs? e)
    {
        double width = Ticket.ActualWidth, height = Ticket.ActualHeight, tear = Hero.Height, round = glass ? 30 : 20;
        if (width == 0) return;
        Geometry notches = new GeometryGroup { Children = { new EllipseGeometry(new Point(0, tear), 8, 8), new EllipseGeometry(new Point(width, tear), 8, 8) } };
        var shape = new CombinedGeometry(GeometryCombineMode.Exclude, new RectangleGeometry(new Rect(0, 0, width, height), round, round), notches);
        shape.Freeze();
        Shell.Data = Tint.Data = Sheen.Data = Edge.Data = shape;
        Ticket.Clip = shape;
        Tear.X2 = width - 14;
        Aim();
    }

    // ---- Looks ----

    // Runs every two seconds: follows MacDesk coming and going, and Explorer restarting.
    public void Watch()
    {
        var mac = MacDesk() != 0 || IsWindowVisible(FindWindow(null, "MacDesk 菜单栏"));
        if (mac != glass) { glass = mac; Dress(); }
        if (glass && Clock >= wallpaperDue) _ = ReadWallpaper();
        if (settings.Topmost) return;
        if (GetWindow(handle, GW_OWNER) != FindWindow("Progman", null)) Pin();
        else if (Behind() is { } after && after != HWND_BOTTOM) SetWindowPos(handle, after, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    }

    static IntPtr MacDesk() => FindWindow(null, "MacDesk 桌面") is var window && IsWindowVisible(window) ? window : 0;

    async Task ReadWallpaper()
    {
        // An animated wallpaper changes all the time; once a minute is close enough. Right after logon it may not be up yet.
        wallpaperDue = Clock + (Environment.TickCount64 - opened < 60_000 ? 8 : 60);
        if (await Task.Run(Wallpaper.Read) is { } read && !retired) { wallpaper = read; Dress(); }
    }

    // A paper ticket on the plain Windows desktop; with MacDesk, glass like its frames.
    public void Dress()
    {
        var on = glass && wallpaper != null;
        compact = on;
        Width = on ? 440 : 352; // MacDesk's frames are 408 wide; the other 32 are the shadow's margin.
        Hero.Height = on ? 98 : 142;
        Scene.Viewbox = on ? new Rect(0, .43, 1, .39) : new Rect(0, .17, 1, .71); // Low enough to keep the bus on its wheels.
        HeroText.Margin = on ? new Thickness(20, 11, 16, 1) : new Thickness(18, 14, 14, 12);
        Main.Margin = on ? new Thickness(22, 9, 22, 8) : new Thickness(20, 15, 20, 14);
        Platform.Margin = on ? new Thickness(0, 1, 10, 7) : new Thickness(0, 3, 10, 15);
        Late.Margin = on ? new Thickness(0, 1, 0, 7) : new Thickness(0, 3, 0, 15);
        Strip.Margin = new Thickness(0, on ? 8 : 15, 0, 0);
        Strip.Padding = on ? new Thickness(12, 6, 12, 7) : new Thickness(12, 9, 12, 10);
        Later.Margin = new Thickness(0, on ? 7 : 13, 0, 0);
        Other.Padding = on ? new Thickness(22, 8, 20, 10) : new Thickness(20, 11, 18, 12);
        DockPanel.SetDock(PositionNote, on ? Dock.Right : Dock.Bottom);
        PositionNote.Margin = on ? new Thickness(12, 0, 0, 0) : new Thickness(0, 1, 0, 0);
        Resources.Remove("HeroOpacity");
        foreach (var key in glassColours.Keys) Resources.Remove(key);
        Tint.Fill = Sheen.Fill = Edge.Stroke = null;
        if (!on) Shell.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, "Card");
        else
        {
            var white = wallpaper!.Luma(Area()) < .52;
            foreach (var (key, (onDark, onLight)) in glassColours) Resources[key] = Paint(white ? onDark : onLight);
            Resources["HeroOpacity"] = white ? .34 : .4;
            Tint.Fill = Paint(white ? "#66141822" : "#80FFFFFF");
            Sheen.Fill = new LinearGradientBrush(Color.FromArgb(0x2E, 255, 255, 255), Color.FromArgb(0, 255, 255, 255), new Point(0, 0), new Point(0, .55));
            byte[] light = white ? [0x99, 0x38, 0x28, 0x60] : [0xE6, 0x58, 0x40, 0x90];
            double[] at = [0, .35, .7, 1];
            Edge.Stroke = new LinearGradientBrush(new GradientStopCollection(light.Zip(at, (a, o) => new GradientStop(Color.FromArgb(a, 255, 255, 255), o))), new Point(0, 0), new Point(1, 1));
        }
        Outline(null, null);
        Render();
    }

    static SolidColorBrush Paint(string colour) => new((Color)ColorConverter.ConvertFromString(colour));
    static readonly Dictionary<string, (string onDark, string onLight)> glassColours = new()
    {
        ["Card"] = ("#00FFFFFF", "#00FFFFFF"), ["Fill"] = ("#24FFFFFF", "#66FFFFFF"), ["Ink"] = ("#FFFFFF", "#12332C"), ["Muted"] = ("#CCFFFFFF", "#CC12332C"),
        ["Rule"] = ("#73FFFFFF", "#5912332C"), ["Count"] = ("#FFB08A", "#B23A0E"), ["Board"] = ("#86E3C5", "#0E6B51"), ["Warn"] = ("#FFB48F", "#B23A0E"),
        ["Chip"] = ("#4D10151C", "#80FFFFFF"), ["Accent"] = ("#FFFFFF", "#104F41"), ["OnAccent"] = ("#12332C", "#FFFFFF"),
    };

    Rect Area() => new(Left + 16, Top + 16, Math.Max(1, Ticket.ActualWidth), Math.Max(1, Ticket.ActualHeight));
    void Aim() { if (glass && wallpaper != null) Shell.Fill = wallpaper.Slice(Area()); }

    void ShowEmpty(string text, bool setup)
    {
        Main.Visibility = Next.Visibility = Visibility.Collapsed;
        Empty.Visibility = Visibility.Visible;
        EmptyText.Text = text;
        Setup.Visibility = setup ? Visibility.Visible : Visibility.Collapsed;
    }

    void ShowStatus(Leg[][]? options, bool stale)
    {
        var realtime = options is { Length: > 0 } && options[0][0].Delay != null;
        Status.Text = live == null ? (error ? "离线" : "") : stale ? "离线 · " + Transit.Clock(live.Now)
            : options is not { Length: > 0 } ? "" : realtime ? "实时" : "计划时刻";
        Chip.Visibility = Status.Text == "" ? Visibility.Collapsed : Visibility.Visible;
        Dot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty, stale || live == null ? "Warn" : realtime ? "Board" : "Muted");
    }

    void ShowTrip(Commute trip, Leg[][] options, bool stale)
    {
        Empty.Visibility = Visibility.Collapsed;
        Main.Visibility = Next.Visibility = Visibility.Visible;
        var plan = options[0];
        Leg first = plan[0], last = plan[^1];

        Countdown.Inlines.Clear();
        void Figure(string text, double size)
        {
            var run = new Run(text) { FontSize = size, FontWeight = FontWeights.Bold, FontFamily = (FontFamily)FindResource("Number") };
            run.SetResourceReference(TextElement.ForegroundProperty, "Count");
            Countdown.Inlines.Add(run);
        }
        void Unit(string text) => Countdown.Inlines.Add(new Run(text) { FontSize = 14, FontWeight = FontWeights.Bold });
        var minutes = Minutes(first);
        if (minutes <= 1) Figure("即将发车", 28);
        else if (minutes < 60) { Figure(minutes.ToString(), compact ? 44 : 54); Unit(" 分钟后发车"); }
        else
        {
            Figure((minutes / 60).ToString(), compact ? 34 : 38); Unit(" 小时 ");
            if (minutes % 60 > 0) { Figure((minutes % 60).ToString(), compact ? 34 : 38); Unit(" 分"); }
        }

        Badges.Children.Clear();
        foreach (var leg in plan) Badges.Children.Add(Badge(leg.Line, 20));
        From.Text = StopName(trip.From);
        To.Text = StopName(trip.To);
        Depart.Text = Day(first.Time) + Transit.Clock(first.Time);
        Arrive.Text = Day(last.Until) + Transit.Clock(last.Until);
        Platform.Text = "开往 " + first.To + (compact ? " · 站台 " : "\n站台 ") + first.Platform;
        Late.Text = Delay(first.Delay);
        Late.SetResourceReference(TextBlock.ForegroundProperty, first.Delay switch { null => "Muted", >= 60 => "Warn", _ => "Board" });

        var change = plan.Length > 1;
        ChangeMark.Visibility = Change.Visibility = ChangeTime.Visibility = change ? Visibility.Visible : Visibility.Collapsed;
        if (change)
        {
            Change.Text = StopName(first.End) + "\n换乘 " + LineNo(plan[1].Line) + " 路";
            ChangeTime.Text = Day(plan[1].Time) + Transit.Clock(plan[1].Time);
        }

        (Position.Text, PositionNote.Text, var known) = Where(first, trip.From, stale);
        BusIcon.SetResourceReference(System.Windows.Shapes.Shape.StrokeProperty, known ? "Count" : "Muted");

        LaterTimes.Children.Clear();
        foreach (var p in options.Skip(1))
        {
            foreach (var leg in p) LaterTimes.Children.Add(Badge(leg.Line, 11));
            LaterTimes.Children.Add(Time(Day(p[0].Time) + Transit.Clock(p[0].Time), 14));
        }
        Later.Visibility = options.Length > 1 ? Visibility.Visible : Visibility.Collapsed;
    }

    void ShowOther(Commute trip, string name)
    {
        Other.Visibility = trip.Ready ? Visibility.Visible : Visibility.Collapsed;
        OtherName.Text = name;
        OtherTimes.Children.Clear();
        if (Upcoming(trip)?.FirstOrDefault() is not { } next) return;
        foreach (var leg in next) OtherTimes.Children.Add(Badge(leg.Line, 11));
        OtherTimes.Children.Add(Time(Day(next[0].Time) + Transit.Clock(next[0].Time), 14));
        if (Minutes(next[0]) is var m and < 60)
        {
            var wait = new TextBlock { Text = m <= 1 ? "即将发车" : m + " 分钟", FontSize = 12, Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            wait.SetResourceReference(TextBlock.ForegroundProperty, "Muted");
            OtherTimes.Children.Add(wait);
        }
    }

    TextBlock Time(string text, double size) => new()
    {
        Text = text, FontSize = size, FontWeight = FontWeights.Bold, FontFamily = (FontFamily)FindResource("Number"),
        Margin = new Thickness(6, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center,
    };

    // Says where the bus is, and why not when that is unknown.
    (string, string, bool known) Where(Leg leg, string from, bool stale)
    {
        if (stale) return ("数据中断，正在重试", (compact ? "" : "以上是 ") + Transit.Clock(live!.Now) + " 查到的时间", false);
        var bus = Sighting(leg);
        if (bus == null)
            return ("看不到这班车的位置", live!.Buses.Length > 0 && live.Buses.All(b => b.Trip == "") ? compact ? "数据源没给车次" : "数据源没给车次，恢复后自动显示" : "这班车还没有上报定位", false);
        var place = stops.TryGetValue(bus.Next, out var next) ? (bus.Stopped ? "停靠 " : "下一站 ") + next.Name : "车辆 #" + bus.Id;
        var note = Math.Max(0, Now - bus.Time) + " 秒前" + (compact ? "" : "定位");
        if (stops.TryGetValue(from, out var origin))
        {
            var m = Transit.Distance(bus.Point, origin.Point);
            note = (compact ? "还有 " : "距上车站 ") + (m >= 1000 ? (m / 1000).ToString("0.0") + " km" : Math.Round(m) + " m") + " · " + note;
        }
        return (place, note, true);
    }

    int Minutes(Leg leg) => (int)Math.Ceiling((leg.Time - Now) / 60);
    string LineNo(string id) => lines.GetValueOrDefault(id)?.No ?? id;
    string StopName(string id) => stops.GetValueOrDefault(id)?.Name ?? id;
    string Day(double time) => (Transit.Local(time).Date - Transit.Local(Now).Date).Days switch { 0 => "", 1 => "明天 ", _ => Transit.Local(time).ToString("M/d ") };
    static string Delay(double? delay)
    {
        if (delay is not { } d) return "计划时刻";
        if (Math.Abs(d) < 60) return "准点";
        return (d > 0 ? "晚点 " : "提前 ") + Math.Round(Math.Abs(d) / 60) + " 分";
    }

    Border Badge(string id, double size)
    {
        Brush fill;
        try { fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString(lines.GetValueOrDefault(id)?.Color ?? "#44594e")); }
        catch (FormatException) { fill = Brushes.DimGray; }
        return new Border
        {
            // The pale edge keeps dark line colours visible on the dark card.
            Background = fill, BorderBrush = new SolidColorBrush(Color.FromArgb(56, 255, 255, 255)), BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(size * .45), MinWidth = size * 2, Padding = new Thickness(size * .4, size * .12, size * .4, size * .16),
            Margin = new Thickness(size > 14 ? 5 : 12, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center,
            Child = new TextBlock
            {
                Text = LineNo(id), Foreground = Brushes.White, FontSize = size, FontWeight = FontWeights.Bold,
                FontFamily = (FontFamily)FindResource("Number"), HorizontalAlignment = HorizontalAlignment.Center,
            },
        };
    }

    // ---- Menu and settings ----

    void ShowMenu(object sender, MouseButtonEventArgs e)
    {
        e.Handled = true;
        QuickMenu.Open([
            new("Refresh", "立即刷新", () => { due = 0; _ = Refresh(); }),
            new("Globe", "打开公交网站", () => Process.Start(new ProcessStartInfo(settings.Server) { UseShellExecute = true })?.Dispose()),
            new("MapPin", "设置站点…", () => OpenSettings(this, new RoutedEventArgs())),
            null,
            new("PinTop", "总在最前", () => { settings.Topmost = !settings.Topmost; settings.Save(); Topmost = settings.Topmost; Pin(); }, () => settings.Topmost),
            new("Power", "开机自动启动", () => AutoStart.Enabled = !AutoStart.Enabled, () => AutoStart.Enabled),
            null,
            new("LogOut", "退出", () => { Retire(); Application.Current.Shutdown(); }),
        ]);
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
        dragging = true;
        DragMove();
        dragging = false;
        settings.Left = Left;
        settings.Top = Top;
        settings.Save();
        Place();
        Dress(); // The wallpaper may be lighter or darker here.
    }

    void Place()
    {
        if (dragging || !IsLoaded) return;
        var area = SystemParameters.WorkArea;
        Left = settings.Left ?? area.Right - ActualWidth - 8;
        Top = settings.Top ?? area.Top + 8;
        if (compact) Snap();
        Clamp();
    }

    // Line the card up with MacDesk's frames when it is put close to their outer edges.
    void Snap()
    {
        const double Near = 14, Margin = 30, Below = 38, Gap = 22; // The last three are MacDesk's own numbers.
        var region = CreateRectRgn(0, 0, 0, 0);
        if (MacDesk() is var desk && desk != 0 && GetWindowRgn(desk, region) > 1 && GetRgnBox(region, out var box) > 1)
        {
            var scale = VisualTreeHelper.GetDpi(this).DpiScaleX;
            double left = box.Left / scale + Margin, right = box.Right / scale - Margin, bottom = box.Bottom / scale - Below;
            double x = Left + 16, y = Top + 16, width = Width - 32;
            if (Math.Abs(x - left) < Near) Left = left - 16;
            else if (Math.Abs(x + width - right) < Near) Left = right - width - 16;
            if (Math.Abs(y - bottom - Gap) < Near) Top = bottom + Gap - 16;
        }
        DeleteObject(region);
    }

    // Keep the card reachable after a monitor is unplugged or the resolution changes.
    void Clamp()
    {
        // The shadow's 16-unit margin may hang over the edge.
        double left = SystemParameters.VirtualScreenLeft - 16, top = SystemParameters.VirtualScreenTop - 16;
        Left = Math.Clamp(Left, left, Math.Max(left, left + SystemParameters.VirtualScreenWidth + 32 - ActualWidth));
        Top = Math.Clamp(Top, top, Math.Max(top, top + SystemParameters.VirtualScreenHeight + 32 - ActualHeight));
    }

    // On the desktop: owned by the shell's desktop window, so Win+D leaves it visible, and behind every other window.
    void Pin()
    {
        handle = new WindowInteropHelper(this).Handle;
        SetWindowLongPtr(handle, GWL_EXSTYLE, GetWindowLongPtr(handle, GWL_EXSTYLE) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
        SetWindowLongPtr(handle, GWLP_HWNDPARENT, settings.Topmost ? IntPtr.Zero : FindWindow("Progman", null));
        SetWindowPos(handle, settings.Topmost ? HWND_TOPMOST : HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
    }

    // MacDesk covers the screen with a window whose frames have wide invisible borders. The card goes just above
    // it, or those borders would swallow clicks. Null: leave the order alone (already there, or Win+D is on).
    IntPtr? Behind()
    {
        var desk = MacDesk();
        if (desk == 0) return HWND_BOTTOM;
        if ((GetWindowLongPtr(desk, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0) return null;
        var above = GetWindow(desk, GW_HWNDPREV);
        if (above == handle) return null;
        return above == 0 || (GetWindowLongPtr(above, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0 ? HWND_TOP : above;
    }

    // Showing, clicking or dragging a window normally raises it; on the desktop it has to stay at the back.
    IntPtr StayBehind(IntPtr window, int message, IntPtr w, IntPtr data, ref bool handled)
    {
        if (message == WM_WINDOWPOSCHANGING && !settings.Topmost)
        {
            var place = Marshal.PtrToStructure<WindowPos>(data);
            var after = Behind();
            place.After = after ?? 0;
            place.Flags = after == null ? place.Flags | SWP_NOZORDER : place.Flags & ~SWP_NOZORDER;
            Marshal.StructureToPtr(place, data, false);
        }
        return IntPtr.Zero;
    }

    struct Box { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr window, IntPtr region);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);
    [DllImport("gdi32.dll")] static extern int GetRgnBox(IntPtr region, out Box box);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr item);

    [StructLayout(LayoutKind.Sequential)]
    struct WindowPos { public IntPtr Window, After; public int X, Y, Width, Height; public uint Flags; }
    const int WM_WINDOWPOSCHANGING = 0x46;
    const int GWL_EXSTYLE = -20, GWLP_HWNDPARENT = -8, GW_OWNER = 4, GW_HWNDPREV = 3;
    const nint WS_EX_TOPMOST = 8, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;
    const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 16;
    static readonly IntPtr HWND_TOP = 0, HWND_BOTTOM = 1, HWND_TOPMOST = -1;
    [DllImport("user32.dll")] static extern nint GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")] static extern nint SetWindowLongPtr(IntPtr window, int index, nint value);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string? type, string? title);
}
