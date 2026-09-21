using System;

namespace CyberpunkJourneys;

/// <summary>
/// The tray menu in whatever theme the reader is running.
///
/// A Win32 popup menu is drawn by the system, and the system draws it light however dark the rest of
/// Windows is - there is no flag on the menu, the item or the window that changes it. What changes
/// it is telling uxtheme this app may go dark and asking it to re-read the theme, and both of those
/// are exported by ordinal and nothing else. That is the whole reason this is a file: the picker
/// window is WinUI and was already following the reader, and the menu was the one surface left at
/// white.
///
/// Allowed, never forced, so it follows the Windows setting in both directions and there is nothing
/// here to keep in step with the theme the reader actually chose.
/// </summary>
internal static class MenuTheme
{
    /// <summary>
    /// Asked for as the menu opens, like the status line and the profiles row above it: uxtheme
    /// caches what it last read, so a theme applied at startup is the theme the app started in
    /// rather than the one on screen. Doing it here is also what makes a theme changed by any means
    /// land - a switch in Settings, a scheduled sunset, a policy - without this app listening for a
    /// broadcast that only some of those send.
    ///
    /// Undocumented calls, so a Windows that stops exporting them leaves the menu light rather than
    /// stopping the app. The tray is the app; its colour is not worth taking down with it.
    /// </summary>
    public static void Follow()
    {
        try
        {
            Interop.SetPreferredAppMode(Interop.PreferredAppModeAllowDark);
            Interop.RefreshImmersiveColorPolicyState();
            Interop.FlushMenuThemes();
        }
        catch (EntryPointNotFoundException error)
        {
            Log.Write($"tray menu stays light - {error.Message}");
        }
    }
}
