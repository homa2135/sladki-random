using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
namespace SweetClient;
internal sealed class Hotkeys : IDisposable
{
    [DllImport("user32.dll")]
    static extern bool RegisterHotKey(IntPtr hwnd, int id, uint modifiers, uint key);
    [DllImport("user32.dll")]
    static extern bool UnregisterHotKey(IntPtr hwnd, int id);
    readonly HwndSource source;
    readonly Action<int> action;
    internal Hotkeys(Window window, Action<int> action)
    {
        this.action = action;
        source = HwndSource.FromHwnd(new WindowInteropHelper(window).EnsureHandle())!;
        source.AddHook(Hook);
    }
    IntPtr Hook(IntPtr h, int msg, IntPtr w, IntPtr l, ref bool handled)
    {
        if (msg == 0x312 && w.ToInt32() is >= 1 and <= 3)
        {
            handled = true;
            action(w.ToInt32());
        }
        return IntPtr.Zero;
    }
    internal bool Set(params int[] keys)
    {
        Clear();
        if (keys.Distinct().Count() != 3 || keys.Any(k => k < 1 || k > 11))
            return false;
        // MOD_NOREPEAT; only explicitly assigned F-keys are registered.
        for (int i = 0; i < keys.Length; i++)
            if (!RegisterHotKey(source.Handle, i + 1, 0x4000, (uint)(0x6F + keys[i])))
            {
                Clear();
                return false;
            }
        return true;
    }
    void Clear()
    {
        for (int i = 1; i <= 3; i++)
            UnregisterHotKey(source.Handle, i);
    }
    public void Dispose()
    {
        Clear();
        source.RemoveHook(Hook);
    }
}
