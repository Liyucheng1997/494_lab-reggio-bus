using System.IO;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.Win32;

namespace ReggioBus;

public class Commute
{
    public string From { get; set; } = "";
    public string To { get; set; } = "";
    public bool Ready => From != "" && To != "" && From != To;
}

// Saved next to the program, so the folder can be moved or deleted as one piece.
public class Settings
{
    public string Server { get; set; } = "https://bus.liyucheng.me";
    public Commute Work { get; set; } = new();
    public Commute Home { get; set; } = new();
    public double? Left { get; set; }
    public double? Top { get; set; }
    public bool Topmost { get; set; }

    static readonly string file = Environment.GetCommandLineArgs().SkipWhile(a => a != "--settings").ElementAtOrDefault(1)
        ?? Path.Combine(AppContext.BaseDirectory, "settings.json");
    static readonly JsonSerializerOptions json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        IgnoreReadOnlyProperties = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    public static Settings Load()
    {
        try { return JsonSerializer.Deserialize<Settings>(File.ReadAllText(file), json) ?? new(); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return new(); }
    }

    public bool Save()
    {
        try
        {
            File.WriteAllText(file + ".tmp", JsonSerializer.Serialize(this, json));
            File.Move(file + ".tmp", file, true);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; }
    }

    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "ReggioBusWidget";
    static string Command => "\"" + Environment.ProcessPath + "\"";
    public static bool AutoStart
    {
        get
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKey);
            return key?.GetValue(RunName) as string == Command;
        }
        set
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) key.SetValue(RunName, Command);
            else key.DeleteValue(RunName, false);
        }
    }
}
