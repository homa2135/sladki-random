using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
namespace SweetClient;

internal static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        if (args.Length == 3 && args[0] == "--network-smoke")
        {
            app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
            var main = new MainWindow();
            app.MainWindow = main;
            app.Startup += async (_, _) =>
            {
                try
                {
                    main.Show();
                    await main.NetworkSmoke(args[1], args[2]);
                    main.Close();
                    app.Shutdown(0);
                }
                catch (Exception e)
                {
                    File.WriteAllText("network-smoke-error.txt", e.ToString());
                    app.Shutdown(1);
                }
            };
            return app.Run();
        }
        if (Array.IndexOf(args, "--smoke") >= 0)
            return Smoke(app);
        var window = new MainWindow();
        app.MainWindow = window;
        return app.Run(window);
    }
    static int Smoke(Application app)
    {
        app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
        var main = new MainWindow();
        app.MainWindow = main;
        main.Show();
        var cfg = new Settings { Quality = 2, Volume = .15 };
        var visual = new Overlay(cfg);
        app.Startup += async (_, _) =>
        {
            try
            {
                if (!Transport.Allowed(new Uri("https://example.org/api/party")) ||
                    !Transport.Allowed(new Uri("wss://example.org/party")) ||
                    Transport.Allowed(new Uri("http://example.org/api/party")) ||
                    Transport.Allowed(new Uri("ws://example.org/party")))
                    throw new Exception("URL policy");
                var process = Process.GetCurrentProcess();
                var before = process.TotalProcessorTime;
                await Task.Delay(1000);
                var idle = (process.TotalProcessorTime - before).TotalMilliseconds;
                var complete = new TaskCompletionSource<bool>();
                visual.Play(true, r => complete.TrySetResult(r));
                await Task.Delay(900);
                var shot = new RenderTargetBitmap(960, 540, 96, 96, PixelFormats.Pbgra32);
                var preview = new DrawingVisual();
                using (var dc = preview.RenderOpen()) dc.DrawRectangle(
                    new VisualBrush(visual.Scene) { Stretch = Stretch.Fill }, null, new Rect(0, 0, 960, 540));
                shot.Render(preview);
                var png = new PngBitmapEncoder();
                png.Frames.Add(BitmapFrame.Create(shot));
                using (var file = File.Create("sweet-demo.png")) png.Save(file);
                if (!await complete.Task.WaitAsync(TimeSpan.FromSeconds(8)) || visual.Busy ||
                    visual.Scene.Frames < 1)
                    throw new Exception("Animation did not finish");
                var frames = visual.Scene.Frames;
                visual.Play(true);
                await Task.Delay(120);
                visual.Stop();
                if (visual.Busy || visual.IsVisible)
                    throw new Exception("Overlay did not stop");
                File.WriteAllText(
                    "sweet-smoke.txt",
                    $"Windows desktop launch, demo, sound API, rendering, cancellation and shutdown passed. Frames {frames}; process CPU during 1s settling interval {idle:F0} ms; working set {process.WorkingSet64/1048576.0:F1} MiB.");
                visual.Close();
                main.Close();
                app.Shutdown(0);
            }
            catch (Exception e)
            {
                File.WriteAllText("sweet-smoke.txt", e.ToString());
                app.Shutdown(1);
            }
        };
        return app.Run();
    }
}
