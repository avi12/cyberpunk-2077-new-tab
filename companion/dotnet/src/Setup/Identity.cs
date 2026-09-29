using System;
using System.IO;

namespace CyberJourneys;

/// <summary>
/// Who this app is, what Edge knows it by, and the one directory it is allowed to write to.
///
/// The name and the version come from the assembly, which the build fills in from `package.json` -
/// the app ships and is versioned on its own, so its own manifest stays the only place they live.
/// </summary>
internal static class Identity
{
    public const string HostName = "com.avi12.cyber_journeys";

    public const string HostDescription =
        "Reads Edge's local Copilot Journeys and tips for the Cyberpunk 2077 new tab";

    /// <summary>The app execution alias the MSIX publishes for the native messaging endpoint.</summary>
    public const string HostAlias = "cyber-journeys-host.exe";

    /// <summary>
    /// Everything this app writes goes here rather than next to itself: packaged, its own directory
    /// is read-only and is named after the package version, so a path baked under it would stop
    /// resolving on the next update.
    /// </summary>
    public const string AppDataFolder = "Cyber Journeys";

    /// <summary>
    /// The one leaf the package exempts from write virtualization, holding the one file that has to
    /// be readable from outside the container - see `manifest.mjs`, which names this same path.
    ///
    /// It is a folder of its own rather than the whole of `AppDataFolder` so that everything else -
    /// the log, the chosen profile, and the temporary copy of Edge's database, which is measured in
    /// tens of megabytes - stays inside the container and is removed with the package. MSIX has no
    /// uninstall hook, so what is left outside the container is left on the machine for good, and
    /// this is how that is kept to one file a few hundred bytes long.
    /// </summary>
    public const string HostFolder = "host";

    /// <summary>
    /// Name, version and the extension it answers, all decided by the build - see the csproj, which
    /// writes them from `package.json` and `extension-identity.json` into one generated class. A
    /// native build has no assembly metadata to ask at run time, so it is asked at compile time.
    /// </summary>
    public static string AppName => BuildConstants.AppName;

    /// <summary>
    /// What a person calls this app, as opposed to what the machine does.
    ///
    /// `AppName` is `cyber-journeys`: the executable, the command a terminal takes, the name
    /// Edge registers. Right in every one of those places and wrong on a tray icon, where the reader
    /// has never typed a command and is owed the name they bought the app under. The package
    /// publishes that name, so the build reads it from there rather than spelling it again.
    /// </summary>
    public static string DisplayName => BuildConstants.DisplayName;

    public static string Version => BuildConstants.Version;

    public static string ExtensionId => BuildConstants.ExtensionId;

    /// <summary>
    /// The file Windows started, asked of the process rather than of the assembly: a published app
    /// has no single assembly on disk to have a location at all, and the reflection answer is an
    /// empty string. Empty here too where even that is unavailable, so every caller gets the same
    /// nothing rather than eight of them each deciding what to do about a null.
    /// </summary>
    public static string ExecutablePath => Environment.ProcessPath ?? "";

    /// <summary>
    /// Where Edge is pointed, and where the app hands itself back to on an update. Spelled once, so
    /// the path a reader is registered at and the path the launcher starts cannot be two files.
    /// </summary>
    public static string HostAliasPath => AliasPath(HostAlias);

    /// <summary>The author, wherever the app offers to open a page about itself.</summary>
    public const string AuthorUrl = "https://avi12.com";

    public static string LocalAppData => Environment.GetEnvironmentVariable("LOCALAPPDATA")
        ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    public static string AppDataDirectory => Path.Combine(LocalAppData, AppDataFolder);

    /// <summary>Where the host manifest lives, and the only thing Edge reads off this app's disk.</summary>
    public static string HostDirectory => Path.Combine(AppDataDirectory, HostFolder);

    /// <summary>
    /// Where Windows puts an app execution alias: on `PATH`, readable by Edge and by a login session,
    /// and stable across updates - which the package's own directory is not, since its name carries
    /// the version. Both aliases the package publishes resolve through here, so the path is spelled
    /// once rather than rebuilt wherever one is needed.
    /// </summary>
    public static string AliasPath(string alias)
        => Path.Combine(LocalAppData, "Microsoft", "WindowsApps", alias);
}
