using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace ReggioBus;

// The parts of the site's /api/network and /api/live answers that the widget uses.
public record Stop(string Id, string Name, double[] Point, string[] Platforms);
public record Line(string Id, string No, string Color);
public record Network(Stop[] Stops, Line[] Lines);
public record Bus(string Id, string Line, string Trip, string Date, double[] Point, bool Stopped, long Time, string Next);
public record Leg(string Trip, string Date, string Line, string To, string Platform, double Time,
    double? Delay, double Margin, string End, double Until, double? ArrivalDelay)
{
    // When the bus itself is expected, without the safety margin the site takes off.
    public double Predicted => Time + Margin;
}
public record Choice(string From, string To, Leg[][] Options);
public record Live(long Now, long Gps, long Predictions, Bus[] Buses, bool Covered, Choice[] Journeys, double? Wait);

public static class Transit
{
    static readonly HttpClient http = new(new SocketsHttpHandler
    {
        AutomaticDecompression = DecompressionMethods.All,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
    }) { Timeout = TimeSpan.FromSeconds(20) };
    static readonly JsonSerializerOptions json = new(JsonSerializerDefaults.Web);
    static readonly TimeZoneInfo rome = TimeZoneInfo.FindSystemTimeZoneById("Europe/Rome");

    public static async Task<Network> GetNetwork(string server) =>
        await http.GetFromJsonAsync<Network>(server + "/api/network", json) ?? throw new HttpRequestException("empty");

    public static async Task<Live> GetLive(string server, IEnumerable<Commute> trips)
    {
        // No stop has the id "-", so the answer leaves out the station board the widget doesn't show.
        var url = new StringBuilder(server + "/api/live?stop=-");
        foreach (var t in trips)
            url.Append("&from=").Append(Uri.EscapeDataString(t.From)).Append("&to=").Append(Uri.EscapeDataString(t.To));
        return await http.GetFromJsonAsync<Live>(url.ToString(), json) ?? throw new HttpRequestException("empty");
    }

    public static DateTime Local(double time) =>
        TimeZoneInfo.ConvertTime(DateTimeOffset.FromUnixTimeSeconds((long)time), rome).DateTime;
    public static string Clock(double time) => Local(time).ToString("HH:mm", CultureInfo.InvariantCulture);

    public static double Distance(double[] a, double[] b)
    {
        var x = (a[0] - b[0]) * Math.Cos((a[1] + b[1]) * Math.PI / 360);
        var y = a[1] - b[1];
        return Math.Sqrt(x * x + y * y) * 111195;
    }

    static string Fold(string text) => string.Concat(text.Normalize(NormalizationForm.FormD)
        .Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)).ToLowerInvariant();

    public static IEnumerable<Stop> Search(IEnumerable<Stop> stops, string query)
    {
        var text = Fold(query.Trim());
        var words = text.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0) return [];
        return stops
            .Select(s => (s, name: Fold(s.Name)))
            .Where(x => words.All(x.name.Contains) || x.s.Platforms.Any(p => p.Contains(text, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(x => x.name.StartsWith(text) ? 0 : 1).ThenBy(x => x.name.Length).ThenBy(x => x.name)
            .Select(x => x.s).Take(30);
    }
}
