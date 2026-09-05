using System;
using System.IO;
using System.Reflection;

namespace CyberpunkJourneys;

/// <summary>
/// Who this app is, what Edge knows it by, and the one directory it is allowed to write to.
///
/// The name and the version come from the assembly, which the build fills in from `package.json` -
/// the app ships and is versioned on its own, so its own manifest stays the only place they live.
/// </summary>
internal static class Identity
{
    public const string HostName = "com.avi12.cyberpunk_journeys";

    public const string HostDescription =
        "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab";

    /// <summary>The app execution alias the MSIX publishes for the native messaging endpoint.</summary>
    public const string HostAlias = "cyberpunk-journeys-host.exe";

    /// <summary>
    /// Everything this app writes goes here rather than next to itself: packaged, its own directory
    /// is read-only and is named after the package version, so a path baked under it would stop
    /// resolving on the next update. The package manifest names the folder to exempt it from write
    /// virtualization, which is why the leaf is its own constant.
    /// </summary>
    public const string AppDataFolder = "Cyberpunk Journeys";

    static readonly Assembly Self = typeof(Identity).Assembly;

    public static string AppName => Self.GetName().Name;

    public static string Version =>
        Self.GetCustomAttribute<AssemblyInformationalVersionAttribute>().InformationalVersion;

    public static string LocalAppData => Environment.GetEnvironmentVariable("LOCALAPPDATA")
        ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    public static string AppDataDirectory => Path.Combine(LocalAppData, AppDataFolder);
}
