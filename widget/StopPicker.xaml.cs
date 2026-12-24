using System.Windows.Controls;
using System.Windows.Input;

namespace ReggioBus;

// A text box that only accepts a stop picked from the matches below it.
public partial class StopPicker : UserControl
{
    public record Row(Stop Stop)
    {
        public string Name => Stop.Name;
        public string Codes => string.Join(" · ", Stop.Platforms);
    }

    Stop[] stops = [];
    bool filling;
    public Stop? Stop { get; private set; }
    public bool Blank => Input.Text.Trim() == "";
    public string Label { get => Caption.Text; set => Caption.Text = value; }

    public StopPicker() => InitializeComponent();

    public void Use(Stop[] all, string id)
    {
        stops = all;
        IsEnabled = true;
        Select(all.FirstOrDefault(s => s.Id == id));
    }

    public void Select(Stop? stop)
    {
        filling = true;
        Stop = stop;
        Input.Text = stop?.Name ?? "";
        Input.CaretIndex = Input.Text.Length;
        Matches.IsOpen = false;
        filling = false;
    }

    void Typed(object sender, TextChangedEventArgs e)
    {
        if (filling) return;
        Stop = null;
        List.ItemsSource = Transit.Search(stops, Input.Text).Select(s => new Row(s)).ToArray();
        List.SelectedIndex = 0;
        Matches.IsOpen = List.Items.Count > 0;
    }

    void Keys(object sender, KeyEventArgs e)
    {
        if (!Matches.IsOpen) return;
        if (e.Key is Key.Down or Key.Up)
        {
            List.SelectedIndex = Math.Clamp(List.SelectedIndex + (e.Key == Key.Down ? 1 : -1), 0, List.Items.Count - 1);
            List.ScrollIntoView(List.SelectedItem);
            e.Handled = true;
        }
        else if (e.Key is Key.Enter or Key.Tab && List.SelectedItem is Row row)
        {
            Select(row.Stop);
            e.Handled = e.Key == Key.Enter;
        }
        else if (e.Key == Key.Escape) { Matches.IsOpen = false; e.Handled = true; }
    }

    void Picked(object sender, MouseButtonEventArgs e)
    {
        if (List.SelectedItem is Row row) Select(row.Stop);
    }
}
