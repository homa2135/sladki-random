using System;
using System.IO;
using System.Text.Json;
namespace SweetClient;
internal sealed class Settings
{
    public string Address { get; set; } = "";
    public int SendKey { get; set; } = 8;
    public int MenuKey { get; set; } = 9;
    public int PanicKey { get; set; } = 10;
    public int Monitor { get; set; } = 0;
    public double X { get; set; } = .5;
    public double Y { get; set; } = .48;
    public double Volume { get; set; } = .55;
    public int Quality { get; set; } = 1;
    public int Interval { get; set; } = 10;
    public int Hud { get; set; } = 0;
    public bool Charge { get; set; } = true;
    static readonly string FileName =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SweetClient",
                     "settings.json");
    internal static Settings Load()
    {
        try
        {
            return JsonSerializer.Deserialize<Settings>(File.ReadAllText(FileName)) ?? new();
        }
        catch
        {
            return new();
        }
    }
    internal void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FileName)!);
            File.WriteAllText(FileName + ".tmp", JsonSerializer.Serialize(this));
            File.Move(FileName + ".tmp", FileName, true);
        }
        catch (IOException)
        {
        }
        catch (UnauthorizedAccessException)
        {
        }
    }
}
