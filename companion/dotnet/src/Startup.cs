using System;
using System.IO;
using Microsoft.Win32;

namespace CyberpunkJourneys;

/// <summary>
/// Whether Windows starts the tray at login.
///
/// The `Run` key holds a command line rather than a path, and it has the same two shapes an install
/// points Edge at: packaged, the app execution alias the package publishes for the tray, because the
/// payload itself lives where a login session is not allowed to read it; unpackaged, this executable
/// and the word that makes it the tray.
///
/// Nothing is written here unless the reader asks for it - a missing value is the whole of "off".
/// </summary>
internal static class Startup
{
    const string RunSubKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    /// <summary>What the entry is called in Task Manager's startup list, so it reads as the app.</summary>
    const string ValueName = "Cyberpunk Journeys";

    static string AliasTrayPath =>
        Path.Combine(Identity.LocalAppData, "Microsoft", "WindowsApps", Identity.TrayAlias);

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
        using var key = Registry.CurrentUser.CreateSubKey(RunSubKey);
        if (isEnabled)
        {
            key.SetValue(ValueName, StartCommand(), RegistryValueKind.String);
        }
        else
        {
            key.DeleteValue(ValueName, throwOnMissingValue: false);
        }

        return IsEnabled;
    }

    static string StartCommand()
    {
        var executable = Install.IsPackaged ? AliasTrayPath : Environment.ProcessPath ?? "";

        return $"\"{executable}\" {Command.Tray}";
    }
}
