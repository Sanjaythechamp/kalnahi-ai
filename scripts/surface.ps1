# Brings the kalNahi window to the middle of the screen, in front of other windows.
# Run by the local server when a kalNahi call starts ringing.
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class KnWin {
  public delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  public static IntPtr Find() {
    IntPtr app = IntPtr.Zero, tab = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (!c.ToString().StartsWith("Chrome_WidgetWin")) return true;
      var t = new StringBuilder(512); GetWindowText(h, t, 512);
      var title = t.ToString();
      // The app window's title ends with the app name; a normal browser tab adds the browser's name.
      if (title.EndsWith("kalNahi AI")) { if (app == IntPtr.Zero) app = h; }
      else if (title.Contains("kalNahi AI")) { if (tab == IntPtr.Zero) tab = h; }
      return true;
    }, IntPtr.Zero);
    return app != IntPtr.Zero ? app : tab;
  }
  public static bool Surface() {
    var h = Find();
    if (h == IntPtr.Zero) return false;
    if (IsIconic(h)) ShowWindow(h, 9);
    if (!IsZoomed(h)) {
      Rect r; GetWindowRect(h, out r);
      int w = r.R - r.L, t = r.B - r.T;
      SetWindowPos(h, IntPtr.Zero, Math.Max(0, (GetSystemMetrics(0) - w) / 2), Math.Max(0, (GetSystemMetrics(1) - t) / 2), 0, 0, 0x0001 | 0x0004 | 0x0010);
    }
    // Lift it above everything without leaving it pinned there.
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
    SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
    // Windows only hands over keyboard focus to a background program after a key press.
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(h);
    return true;
  }
}
'@
if ([KnWin]::Surface()) { 'shown' } else { 'no window' }
