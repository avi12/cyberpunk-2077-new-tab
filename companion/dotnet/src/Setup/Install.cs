using System;
using System.Collections.Generic;
using System.IO;
using Microsoft.Win32;

namespace CyberJourneys;

/// <summary>
/// Registering and unregistering the app with Edge.
///
/// Edge finds a native messaging host through a registry pointer under `HKCU`, which names a
/// manifest, which in turn names an executable. Both files are written into the app data directory:
/// packaged, the app cannot write next to itself, and Edge cannot read what is next to it either.
///
/// The registry is written in this process rather than through `reg.exe`, which is what stops a
/// resident app reading its own state from flashing a console window at the reader.
///
/// Packaged for the Microsoft Store this has to run unvirtualized, or the write lands in the
/// package's private hive where Edge cannot see it - see PACKAGING.md.
/// </summary>
internal static class Install
{
    /// <summary>
    /// What Edge is pointed at, and the whole of it: a real executable takes the extension's origin
    /// as its first argument and answers, so there is no launcher script between Edge and the app
    /// the way there was when the host was a script needing an interpreter named in front of it.
    /// </summary>
    public static string ManifestPath => Path.Combine(Identity.HostDirectory, Identity.HostName + ".json");

    /// <summary>
    /// Inside the package, or a copy the package made of itself to run from - both are the packaged
    /// app, and both must point Edge at the alias rather than at a path of their own. The copy is
    /// only ever written by a package entry point, so where it lives is proof enough of where it came
    /// from.
    /// </summary>
    public static bool IsPackaged =>
        ExecutablePath.Contains(Runtime.PackagedAppsSegment, StringComparison.OrdinalIgnoreCase)
        || ExecutablePath.StartsWith(Runtime.VersionsDirectory, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The file Windows started, asked of the process rather than of the assembly: a native build has
    /// no assembly on disk to have a location at all, and the reflection answer is an empty string.
    /// </summary>
    private static string ExecutablePath => Environment.ProcessPath ?? "";

    /// <summary>
    /// The permanent extension id is the only origin that normally matters. Extra ids are for a
    /// development build loaded from a different key, not for opening the app up to anything else.
    /// </summary>
    public static InstallState Perform(IEnumerable<string> extraExtensionIds)
    {
        var extensionIds = new List<string> { Identity.ExtensionId };
        extensionIds.AddRange(extraExtensionIds);

        Directory.CreateDirectory(Identity.HostDirectory);
        var hostEntry = IsPackaged ? Identity.AliasPath(Identity.HostAlias) : ExecutablePath;
        HostManifest.Write(ManifestPath, extensionIds, hostEntry);
        using var key = Registry.CurrentUser.CreateSubKey(EdgePaths.NativeMessagingSubKey);
        key.SetValue("", ManifestPath, RegistryValueKind.String);

        return Read();
    }

    /// <summary>
    /// The install attempted, with whichever of the two things happened said in a sentence rather
    /// than thrown. Two callers want exactly this - the first launch after a purchase, where nobody
    /// has run an installer, and the menu's reconnect after an update moved the executable Edge was
    /// pointed at - and they used to be the same seven lines twice, differing only in their wording.
    ///
    /// The wording stays theirs. What is the same is what is attempted and what is written down.
    /// </summary>
    public static (bool IsConnected, string Detail) TryPerform()
    {
        try
        {
            return (true, Perform([]).HostEntry);
        }
        catch (Exception error)
        {
            return (false, error.Message);
        }
    }

    public static void Remove()
    {
        // A key that is already gone is the state this asked for, and `DeleteSubKey` with `throwOnMissing`
        // off is how that is said without a `try` around it.
        Registry.CurrentUser.DeleteSubKey(EdgePaths.NativeMessagingSubKey, throwOnMissingSubKey: false);
        DeleteIfPresent(ManifestPath);
    }

    /// <summary>What Edge would find right now, read back rather than assumed.</summary>
    public static InstallState Read()
    {
        var registered = RegisteredManifestPath();
        var hostEntry = HostManifest.HostEntryIn(ManifestPath);

        return new InstallState(
            IsInstalled: registered == ManifestPath && hostEntry.Length > 0 && File.Exists(hostEntry),
            RegisteredManifestPath: registered,
            ManifestPath: ManifestPath,
            HostEntry: hostEntry,
            IsPackaged: IsPackaged,
            ExtensionId: Identity.ExtensionId
        );
    }

    private static string RegisteredManifestPath()
    {
        using var key = Registry.CurrentUser.OpenSubKey(EdgePaths.NativeMessagingSubKey);

        return key?.GetValue("") as string ?? "";
    }

    private static void DeleteIfPresent(string filePath)
    {
        if (!File.Exists(filePath))
        {
            return;
        }

        File.Delete(filePath);
    }
}

/// <summary>What an install wrote, or what the one already there says - the same shape either way.</summary>
internal readonly record struct InstallState(
    bool IsInstalled,
    string RegisteredManifestPath,
    string ManifestPath,
    string HostEntry,
    bool IsPackaged,
    string ExtensionId
)
{
    /// <summary>
    /// Whether Edge can reach the app, in one line. Which manifest Edge points at only says anything
    /// when it is not this app's, so it is shown where it is the difference and left out where it is
    /// not.
    ///
    /// Said here rather than at each place that shows it: the tray menu and `status` were deriving
    /// the same sentence from the same state separately, which is how a menu comes to say "connected
    /// to Edge" while the command says otherwise.
    /// </summary>
    public string Describe()
    {
        if (IsInstalled)
        {
            return "connected to Edge";
        }

        return RegisteredManifestPath.Length == 0
            ? "not connected to Edge - nothing is registered"
            : $"not connected to Edge - Edge points at {RegisteredManifestPath}";
    }
}
