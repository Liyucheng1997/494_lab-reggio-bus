using System.Net.Http;
using System.Text.Json;
using System.Windows;

namespace ReggioBus;

public partial class SettingsWindow : Window
{
    readonly Settings settings;
    public bool Saved { get; private set; }

    public SettingsWindow(Settings settings)
    {
        this.settings = settings;
        InitializeComponent();
        Loaded += async (_, _) => await Fill();
    }

    async Task Fill()
    {
        try
        {
            var stops = (await Transit.GetNetwork(settings.Server)).Stops;
            StopPicker[] pickers = [WorkFrom, WorkTo, HomeFrom, HomeTo];
            string[] ids = [settings.Work.From, settings.Work.To, settings.Home.From, settings.Home.To];
            for (var i = 0; i < pickers.Length; i++) pickers[i].Use(stops, ids[i]);
            Hint.Text = "输入意大利语站名或站台编号，再从列表里选。只填一个方向也可以。";
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        {
            Hint.Text = "站点加载失败。请检查网络，关掉这个窗口再打开。";
        }
    }

    void FillReverse(object sender, RoutedEventArgs e)
    {
        HomeFrom.Select(WorkTo.Stop);
        HomeTo.Select(WorkFrom.Stop);
    }

    void Save(object sender, RoutedEventArgs e)
    {
        Commute work = new() { From = WorkFrom.Stop?.Id ?? "", To = WorkTo.Stop?.Id ?? "" };
        Commute home = new() { From = HomeFrom.Stop?.Id ?? "", To = HomeTo.Stop?.Id ?? "" };
        bool Bad(Commute c, StopPicker a, StopPicker b) => !c.Ready && !(a.Blank && b.Blank);
        if (Bad(work, WorkFrom, WorkTo) || Bad(home, HomeFrom, HomeTo) || !work.Ready && !home.Ready)
        {
            Warn("上车站和下车站都要从列表里选，而且不能相同。");
            return;
        }
        settings.Work = work;
        settings.Home = home;
        if (!settings.Save()) { Warn("保存失败，程序所在的文件夹不能写入。"); return; }
        Saved = true;
        Close();
    }

    void Warn(string text)
    {
        Hint.Text = text;
        Hint.SetResourceReference(System.Windows.Controls.TextBlock.ForegroundProperty, "Warn");
    }

    void Cancel(object sender, RoutedEventArgs e) => Close();
}
