using System;
using Microsoft.Win32;

namespace CyberJourneys;

/// <summary>
/// Whether Windows starts the tray at login.
///
/// Only ever for a build with no package behind it. A packaged one is started at login by the
/// startup task the package declares, and Windows switches that on and off in its own settings - so
/// a `Run` key written beside it would be a second answer to one question, and a switch here could
/// not turn the first one off. `IsManagedByWindows` is that fork, asked once.
///
/// The `Run` key holds a command line rather than a path: this executable, and the word that makes
/// it the tray.
///
/// Nothing is written here unless the reader asks for it - a missing value is the whole of "off".
/// </summary>
internal static class Startup
{
    private const string RunSubKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    /// <summary>What the entry is called in Task Manager's startup list, so it reads as the app.</summary>
    private static string ValueName => Identity.DisplayName;

    /// <summary>
    /// Whether the login entry is Windows' to keep rather than this app's. Packaged it is, and the
    /// only honest thing the app can do about it is point at where Windows keeps the switch.
    /// </summary>
    public static bool IsManagedByWindows => Install.IsPackaged;

    public static bool IsEnabled
    {
        get
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunSubKey);

            return key?.GetValue(ValueName) is string;
        }
    }

    /// <summary>
    /// Turning it on rewrites the command rather than trusting the one already there: an update moves
    /// the app, and the entry that survived it is the one nobody looked at.
    ///
    /// Answers with what the key says afterwards, read back rather than assumed.
    /// </summary>
    public static bool Set(bool isEnabled)
    {
        if (IsManagedByWindows)
        {
            return IsEnabled;
        }

        using var key = Registry.CurrentUser.CreateSubKey(RunSubKey);
        if (!isEnabled)
        {
            key.DeleteValue(ValueName, throwOnMissingValue: false);

            return IsEnabled;
        }

        key.SetValue(ValueName, StartCommand(), RegistryValueKind.String);

        return IsEnabled;
    }

    private static string StartCommand() => $"\"{Environment.ProcessPath ?? ""}\" {Command.Tray}";
}
