using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace ReggioBus;

// A small blurred copy of the desktop picture, the same recipe as the frames of MacDesk
// (github.com/Liyucheng1997/478_lab-mac-desk), so the card looks cut from the same glass.
public sealed class Wallpaper
{
    const int W = 480;
    readonly byte[] pixels;
    public BitmapSource Blur { get; }

    Wallpaper(BitmapSource blur, byte[] pixels) { Blur = blur; this.pixels = pixels; }

    // The part behind a rectangle on the main screen, all in WPF units.
    static Rect Relative(Rect r) => new(r.X / SystemParameters.PrimaryScreenWidth, r.Y / SystemParameters.PrimaryScreenHeight,
        r.Width / SystemParameters.PrimaryScreenWidth, r.Height / SystemParameters.PrimaryScreenHeight);

    public ImageBrush Slice(Rect at) => new(Blur) { Stretch = Stretch.Fill, Viewbox = Relative(at) };

    // Average brightness behind a rectangle, 0 to 1. Decides between white and dark text.
    public double Luma(Rect at)
    {
        var r = Relative(at);
        int w = Blur.PixelWidth, h = Blur.PixelHeight, n = 0;
        double sum = 0;
        for (var y = Math.Max(0, (int)(r.Top * h)); y < Math.Min(h, r.Bottom * h); y += 2)
            for (var x = Math.Max(0, (int)(r.Left * w)); x < Math.Min(w, r.Right * w); x += 2, n++)
            {
                var i = (y * w + x) * 4;
                sum += .114 * pixels[i] + .587 * pixels[i + 1] + .299 * pixels[i + 2];
            }
        return n == 0 ? .4 : sum / n / 255;
    }

    // Slow enough to belong on a background thread. Null when there is no picture to read.
    public static Wallpaper? Read()
    {
        try
        {
            int sw = GetSystemMetrics(0), sh = GetSystemMetrics(1), h = Math.Max(1, W * sh / sw);
            var source = CaptureLive(W, h, sw, sh) ?? LoadFile(h);
            if (source == null) return null;
            var small = new FormatConvertedBitmap(source, PixelFormats.Bgr32, null, 0);
            int pw = small.PixelWidth, ph = small.PixelHeight;
            var px = new byte[pw * ph * 4];
            small.CopyPixels(px, pw * 4, 0);
            for (var pass = 0; pass < 3; pass++) { BoxBlur(px, pw, ph, 13, true); BoxBlur(px, pw, ph, 13, false); }
            for (var i = 0; i < px.Length; i += 4)
            {
                // Blurring greys the colours; put some saturation back.
                double b = px[i], g = px[i + 1], r = px[i + 2], l = .114 * b + .587 * g + .299 * r;
                static byte Byte(double v) => (byte)Math.Clamp(v, 0, 255);
                px[i] = Byte(l + (b - l) * 1.4); px[i + 1] = Byte(l + (g - l) * 1.4); px[i + 2] = Byte(l + (r - l) * 1.4); px[i + 3] = 255;
            }
            var bitmap = BitmapSource.Create(pw, ph, 96, 96, PixelFormats.Bgr32, null, px, pw * 4);
            bitmap.Freeze();
            return new(bitmap, px);
        }
        catch (Exception e) when (e is IOException or NotSupportedException or COMException or UnauthorizedAccessException or ArgumentException or FileFormatException)
        {
            return null;
        }
    }

    static BitmapSource? LoadFile(int h)
    {
        var path = new StringBuilder(520);
        SystemParametersInfo(0x73 /* SPI_GETDESKWALLPAPER */, (uint)path.Capacity, path, 0);
        var file = path.ToString();
        if (!File.Exists(file)) file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), @"Microsoft\Windows\Themes\TranscodedWallpaper");
        if (!File.Exists(file)) return null;
        var image = new BitmapImage();
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            image.BeginInit();
            image.CacheOption = BitmapCacheOption.OnLoad;
            image.DecodePixelWidth = 960;
            image.StreamSource = stream;
            image.EndInit();
        }
        // Cropped around the middle, as Windows does with "Fill".
        var k = Math.Max((double)W / image.PixelWidth, (double)h / image.PixelHeight);
        int cw = Math.Min(image.PixelWidth, (int)Math.Round(W / k)), ch = Math.Min(image.PixelHeight, (int)Math.Round(h / k));
        var crop = new CroppedBitmap(image, new Int32Rect((image.PixelWidth - cw) / 2, (image.PixelHeight - ch) / 2, cw, ch));
        return new TransformedBitmap(crop, new ScaleTransform((double)W / cw, (double)h / ch));
    }

    // Animated wallpaper programs put their window inside the desktop's: the one covering the screen that isn't Explorer's.
    static IntPtr LiveWindow(int sw, int sh)
    {
        IntPtr found = 0, desktop = FindWindowEx(0, 0, "Progman", null);
        if (desktop == 0) return 0; // Right after logon, before Explorer: this would search every window there is.
        GetWindowThreadProcessId(desktop, out var shell);
        bool Look(IntPtr h, IntPtr _)
        {
            GetWindowThreadProcessId(h, out var owner);
            if (owner == shell || !IsWindowVisible(h) || !GetWindowRect(h, out var r)) return true;
            if (r.Left > 0 || r.Top > 0 || r.Right < sw || r.Bottom < sh) return true;
            found = h;
            return false;
        }
        EnumChildWindows(desktop, Look, 0);
        for (IntPtr w = 0; found == 0 && (w = FindWindowEx(0, w, "WorkerW", null)) != 0;) EnumChildWindows(w, Look, 0);
        return found;
    }

    static BitmapSource? CaptureLive(int w, int h, int sw, int sh)
    {
        var window = LiveWindow(sw, sh);
        if (window == 0 || !GetWindowRect(window, out var r)) return null;
        IntPtr screen = GetDC(0), full = CreateCompatibleDC(screen), small = CreateCompatibleDC(screen);
        IntPtr fullMap = CreateCompatibleBitmap(screen, r.Right - r.Left, r.Bottom - r.Top), smallMap = CreateCompatibleBitmap(screen, w, h);
        IntPtr oldFull = SelectObject(full, fullMap), oldSmall = SelectObject(small, smallMap);
        try
        {
            if (!PrintWindow(window, full, 2 /* PW_RENDERFULLCONTENT */)) return null;
            SetStretchBltMode(small, 4 /* HALFTONE */);
            StretchBlt(small, 0, 0, w, h, full, -r.Left, -r.Top, sw, sh, 0x00CC0020 /* SRCCOPY */);
            var image = System.Windows.Interop.Imaging.CreateBitmapSourceFromHBitmap(smallMap, 0, Int32Rect.Empty, BitmapSizeOptions.FromEmptyOptions());
            var px = new byte[w * h * 4];
            new FormatConvertedBitmap(image, PixelFormats.Bgr32, null, 0).CopyPixels(px, w * 4, 0);
            // All black means the program has paused drawing.
            for (var i = 0; i < px.Length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 36) return image;
            return null;
        }
        finally
        {
            SelectObject(full, oldFull); SelectObject(small, oldSmall);
            DeleteObject(fullMap); DeleteObject(smallMap);
            DeleteDC(full); DeleteDC(small);
            ReleaseDC(0, screen);
        }
    }

    // Three sliding box blurs come close to a Gaussian one.
    static void BoxBlur(byte[] px, int w, int h, int r, bool horizontal)
    {
        int lines = horizontal ? h : w, length = horizontal ? w : h, step = horizontal ? 4 : w * 4, next = horizontal ? w * 4 : 4;
        var row = new byte[length];
        for (var line = 0; line < lines; line++)
            for (var c = 0; c < 3; c++)
            {
                var o = line * next + c;
                for (var i = 0; i < length; i++) row[i] = px[o + i * step];
                var sum = 0;
                for (var i = -r; i <= r; i++) sum += row[Math.Clamp(i, 0, length - 1)];
                for (var i = 0; i < length; i++)
                {
                    px[o + i * step] = (byte)(sum / (2 * r + 1));
                    sum += row[Math.Min(i + r + 1, length - 1)] - row[Math.Max(i - r, 0)];
                }
            }
    }

    struct Box { public int Left, Top, Right, Bottom; }
    delegate bool Visit(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool SystemParametersInfo(uint action, uint size, StringBuilder value, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string? title);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Visit visit, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Box box);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr window, IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr item);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr item);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
    [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int sx, int sy, int sw, int sh, uint operation);
}
