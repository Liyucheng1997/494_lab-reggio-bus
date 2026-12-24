using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;

namespace ReggioBus;

public partial class App : Application
{
    Mutex? single;
    MainWindow? widget;
    public Settings Settings { get; } = Settings.Load();

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        single = new Mutex(true, "ReggioBusWidget", out var first);
        // A second copy only runs when it is given its own settings file, which is how it is tested.
        if (!first && !e.Args.Contains("--settings")) { Shutdown(); return; }
        ApplyTheme();
        SystemEvents.UserPreferenceChanged += (_, _) => Dispatcher.BeginInvoke(ApplyTheme);
        // Explorer owns the desktop the window is pinned to. When it restarts, pin again or start over.
        var guard = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
        guard.Tick += (_, _) => { if (widget is not { Alive: true }) Open(); else widget.Watch(); };
        guard.Start();
        Open();
        if (first && !e.Args.Contains("--settings")) AutoStart.Migrate();
    }

    void Open()
    {
        widget?.Retire();
        widget = new MainWindow(Settings);
        widget.Show();
    }

    void ApplyTheme()
    {
        using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
        var dark = key?.GetValue("AppsUseLightTheme") is 0;
        void Set(string name, string light, string night) =>
            Resources[name] = new SolidColorBrush((Color)ColorConverter.ConvertFromString(dark ? night : light));
        Set("Card", "#FFFDF6", "#18211E");
        Set("Fill", "#EBF0E2", "#26332E");
        Set("Ink", "#103E36", "#F1F4EA");
        Set("Muted", "#607169", "#9FB1A9");
        Set("Accent", "#104F41", "#86CDB6");
        Set("OnAccent", "#FFFDF6", "#10241E");
        Set("Warn", "#C24012", "#FF9468");
        Set("Rule", "#C9CBBF", "#43524C");
        Set("Count", "#CC4010", "#FF9468");
        Set("Board", "#168264", "#5FC3A3");
        Set("Chip", "#D9FFFDF6", "#D918211E");
        Resources["HeroOpacity"] = dark ? .36 : .42;
        widget?.Dress();
    }
}
