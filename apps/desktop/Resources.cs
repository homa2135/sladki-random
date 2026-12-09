using System;
using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Windows.Media.Imaging;
using System.Media;
namespace SweetClient;
internal static class GameAssets
{
    internal static Stream Open(string name) =>
        Assembly.GetExecutingAssembly().GetManifestResourceStream("SweetClient.Assets." + name) ??
        throw new FileNotFoundException(name);
    internal static BitmapSource[] RunCycle()
    {
        using var stream = Open("charge-run.png");
        var image = new BitmapImage();
        image.BeginInit();
        image.CacheOption = BitmapCacheOption.OnLoad;
        image.StreamSource = stream;
        image.EndInit();
        image.Freeze();
        var frames = new BitmapSource[4];
        int w = image.PixelWidth / 2, h = image.PixelHeight / 2;
        for (int i = 0; i < frames.Length; i++)
        {
            var frame = new CroppedBitmap(image, new System.Windows.Int32Rect(i % 2 * w, i / 2 * h, w, h));
            frame.Freeze();
            frames[i] = frame;
        }
        return frames;
    }
    internal static readonly JsonElement Definition =
        JsonDocument
            .Parse(Assembly.GetExecutingAssembly().GetManifestResourceStream("SweetClient.debuffs.json")!)
            .RootElement.GetProperty("charge")
            .Clone();
}
internal sealed class ChargeSound : IDisposable
{
    SoundPlayer? active;
    MemoryStream? pcm;
    internal void Play(string resource, double volume)
    {
        Stop();
        if (volume <= 0)
            return;
        using var src = GameAssets.Open(resource);
        pcm = new MemoryStream();
        src.CopyTo(pcm);
        var bytes = pcm.GetBuffer();
        for (int i = 44; i + 1 < pcm.Length; i += 2)
        {
            short sample = BitConverter.ToInt16(bytes, i);
            var scaled = (short)(sample * Math.Clamp(volume, 0, 1));
            bytes[i] = (byte)scaled;
            bytes[i + 1] = (byte)(scaled >> 8);
        }
        pcm.Position = 0;
        active = new SoundPlayer(pcm);
        active.Load();
        active.Play();
    }
    internal void Stop()
    {
        active?.Stop();
        active?.Dispose();
        active = null;
        pcm?.Dispose();
        pcm = null;
    }
    public void Dispose() => Stop();
}
