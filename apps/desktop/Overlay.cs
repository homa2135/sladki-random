using System;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

namespace SweetClient;

internal sealed class ChargeScene : FrameworkElement
{
    internal Settings Config = new();
    internal bool Demo;
    internal string Hud = "";
    internal double Elapsed = -1;
    internal int Side, Frames;
    internal static readonly double Travel = GameAssets.Definition.GetProperty("travelMs").GetDouble() / 1000;
    internal static readonly double Duration =
        GameAssets.Definition.GetProperty("durationMs").GetDouble() / 1000;
    readonly Lazy<BitmapSource[]> sprites = new(GameAssets.RunCycle);
    static readonly Brush cyan = Brushes.PaleTurquoise;
    void Text(DrawingContext dc, string text, double x, double y, double size, Brush ink)
    {
        var line = new FormattedText(text, CultureInfo.GetCultureInfo("ru-RU"), FlowDirection.LeftToRight,
                                     new Typeface("Segoe UI Semibold"), size, ink,
                                     VisualTreeHelper.GetDpi(this).PixelsPerDip);
        dc.DrawText(line, new Point(x, y));
    }
    protected override void OnRender(DrawingContext dc)
    {
        double w = ActualWidth, h = ActualHeight;
        if (w < 1 || h < 1)
            return;
        double x = w * Math.Clamp(Config.X, .1, .9), y = h * Math.Clamp(Config.Y, .1, .9);
        if (Demo)
        {
            dc.DrawRectangle(new SolidColorBrush(Color.FromArgb(224, 19, 23, 26)), null,
                             new Rect(0, 0, w, h));
            var grid = new Pen(new SolidColorBrush(Color.FromRgb(40, 47, 51)), 1);
            for (double i = 0; i < w; i += 80)
                dc.DrawLine(grid, new Point(i, 0), new Point(i, h));
            for (double i = 0; i < h; i += 80)
                dc.DrawLine(grid, new Point(0, i), new Point(w, i));
            Text(dc, "Sweet Client   /   Проверка разгона", 32, 30, 22, Brushes.Wheat);
            dc.DrawEllipse(Brushes.DarkSlateGray, new Pen(cyan, 2), new Point(x, y), 16, 16);
        }
        if (Config.Hud > 0 && Hud.Length > 0)
        {
            double hx = Config.Hud == 2 ? 16 : Math.Max(8, w - 284);
            dc.DrawRoundedRectangle(new SolidColorBrush(Color.FromArgb(185, 25, 24, 24)), null,
                                    new Rect(hx, 12, 268, 34), 4, 4);
            Text(dc, Hud, hx + 9, 17, 14, Brushes.WhiteSmoke);
        }
        double t = Elapsed;
        if (t < 0)
            return;
        Frames++;
        double size = Math.Clamp(h * .25, 128, 300), dir = Side == 0 ? 1 : -1;
        if (t < Travel)
        {
            double a = Math.Clamp(t / Travel, 0, 1), k = .10 * a + .90 * a * a,
                   srcX = Side == 0 ? -size * .5 : w + size * .5;
            double px = srcX + (x - srcX) * k, py = y - h * .15 * (1 - k) + Math.Sin(a * 33) * h * .009;
            if (Config.Quality > 0)
            {
                for (int i = 1; i <= (Config.Quality == 2 ? 14 : 6); i++)
                {
                    double off = i * size * .074;
                    dc.PushOpacity((1.0 - i / 18.0) * .46);
                    dc.DrawLine(
                        new Pen(cyan, Math.Max(1, 7 - i * .3)),
                        new Point(px - dir * off, py + Math.Sin(a * 21 + i) * size * .15),
                        new Point(px - dir * (off + size * .23), py + Math.Sin(a * 21 + i) * size * .15 + 5));
                    dc.Pop();
                }
            }
            dc.PushTransform(new TranslateTransform(px, py));
            dc.PushTransform(
                new ScaleTransform(dir * (1 + .025 * Math.Sin(a * 32)), 1 + .04 * Math.Cos(a * 32)));
            dc.PushTransform(new RotateTransform(Math.Sin(a * 31) * 4));
            int frame = (int)(t * (Config.Quality == 0 ? 6 : 11)) % 4;
            dc.DrawImage(sprites.Value[frame], new Rect(-size * .66, -size * .44, size * 1.32, size * .88));
            dc.Pop();
            dc.Pop();
            dc.Pop();
        }
        else
        {
            double a = Math.Clamp((t - Travel) / (Duration - Travel), 0, 1);
            dc.PushOpacity(Math.Max(.05, 1 - a));
            dc.DrawEllipse(null, new Pen(cyan, Math.Max(1, 6 * (1 - a))), new Point(x, y), 25 + 115 * a,
                           12 + 50 * a);
            if (Config.Quality > 0)
                dc.DrawEllipse(null, new Pen(Brushes.Goldenrod, 2), new Point(x, y), 14 + 68 * a,
                               14 + 68 * a);
            dc.Pop();
            Text(dc, "ОГЛУШЁН · " + (1 - a).ToString("0.0"), Math.Max(5, x - 70), y - 70, 20, Brushes.Gold);
            Text(dc, "S — остановись на секунду", Math.Max(5, x - 95), y + 46, 15, Brushes.White);
        }
    }
}

internal sealed class Overlay : Window
{
    [DllImport("user32.dll")]
    static extern int GetWindowLong(IntPtr h, int id);
    [DllImport("user32.dll")]
    static extern int SetWindowLong(IntPtr h, int id, int value);
    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
    internal readonly ChargeScene Scene = new();
    readonly ChargeSound sound = new();
    readonly Stopwatch clock = new();
    bool impact, hooked;
    Action<bool>? done;
    internal bool Busy => hooked;
    internal Overlay(Settings settings)
    {
        Scene.Config = settings;
        Content = Scene;
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false;
        Topmost = true;
        ShowActivated = false;
        Focusable = false;
        IsHitTestVisible = false;
        Width = 320;
        Height = 150;
        SourceInitialized += (_, _) =>
        {
            var h = new WindowInteropHelper(this).Handle;
            SetWindowLong(h, -20, GetWindowLong(h, -20) | 0x20 | 0x08000000 | 0x80);
        };
    }
    void Present()
    {
        if (!IsVisible)
            Show();
        var monitors = Forms.Screen.AllScreens;
        var area = monitors[Math.Clamp(Scene.Config.Monitor, 0, monitors.Length - 1)].Bounds;
        SetWindowPos(new WindowInteropHelper(this).Handle, new IntPtr(-1), area.X, area.Y, area.Width,
                     area.Height, 0x0010);
    }
    internal void UpdateHud(string text)
    {
        Scene.Hud = text;
        if (!Busy)
        {
            if (Scene.Config.Hud > 0 && text.Length > 0)
                Present();
            else
                Hide();
        }
        Scene.InvalidateVisual();
    }
    internal void Play(bool demo, Action<bool>? finished = null)
    {
        if (Busy)
        {
            finished?.Invoke(false);
            return;
        }
        try
        {
            Present();
            done = finished;
            Scene.Demo = demo;
            Scene.Side = Random.Shared.Next(2);
            Scene.Frames = 0;
            Scene.Elapsed = 0;
            impact = false;
            clock.Restart();
            hooked = true;
            sound.Play("rush.wav", Scene.Config.Volume);
            CompositionTarget.Rendering += Tick;
            Scene.InvalidateVisual();
        }
        catch
        {
            Stop();
        }
    }
    void Tick(object? sender, EventArgs args)
    {
        try
        {
            double elapsed = clock.Elapsed.TotalSeconds;
            int fps = Scene.Config.Quality switch {
                0 => 20,
                2 => 60,
                _ => 30
            };
            if (elapsed - Scene.Elapsed < 1.0 / fps && elapsed < ChargeScene.Duration)
                return;
            Scene.Elapsed = elapsed;
            if (!impact && Scene.Elapsed >= ChargeScene.Travel)
            {
                impact = true;
                sound.Play("impact.wav", Scene.Config.Volume);
            }
            if (Scene.Elapsed >= ChargeScene.Duration)
            {
                Finish(true);
                return;
            }
            Scene.InvalidateVisual();
        }
        catch
        {
            Stop();
        }
    }
    void Finish(bool completed)
    {
        CompositionTarget.Rendering -= Tick;
        hooked = false;
        clock.Reset();
        sound.Stop();
        Scene.Elapsed = -1;
        Scene.Demo = false;
        Scene.InvalidateVisual();
        if (Scene.Config.Hud == 0 || Scene.Hud.Length == 0)
            Hide();
        var callback = done;
        done = null;
        callback?.Invoke(completed);
    }
    internal void Stop() => Finish(false);
}
