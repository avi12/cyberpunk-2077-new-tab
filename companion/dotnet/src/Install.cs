using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using Microsoft.Win32;

namespace CyberpunkJourneys;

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
    public static string ManifestPath => Path.Combine(Identity.AppDataDirectory, Identity.HostName + ".json");

    /// <summary>
    /// Inside its package the app runs from `WindowsApps`, and that is the one thing telling it apart
    /// from a checkout. Two things turn on it - what an install points Edge at, and what starts the
    /// tray at login - so it is decided once, here.
    /// </summary>
    /// <summary>
    /// Inside the package, or a copy the package made of itself to run from - both are the packaged
    /// app, and both must point Edge at the alias rather than at a path of their own. The copy is
    /// only ever written by a package entry point, so where it lives is proof enough of where it came
    /// from.
    /// </summary>
    public static bool IsPackaged =>
        ExecutablePath.IndexOf(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase) >= 0
        || ExecutablePath.StartsWith(Runtime.VersionsDirectory, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Where Windows puts an app execution alias: on `PATH`, readable by Edge, and stable across
    /// updates - which the package's own directory is not, since its name carries the version.
    /// </summary>
    static string AliasHostPath =>
        Path.Combine(Identity.LocalAppData, "Microsoft", "WindowsApps", Identity.HostAlias);

    /// <summary>
    /// The file Windows started, asked of the process rather than of the assembly: a native build has
    /// no assembly on disk to have a location at all, and the reflection answer is an empty string.
    /// </summary>
    static string ExecutablePath => Environment.ProcessPath ?? "";

    /// <summary>
    /// The permanent extension id is the only origin that normally matters. Extra ids are for a
    /// development build loaded from a different key, not for opening the app up to anything else.
    /// </summary>
    public static InstallState Perform(IEnumerable<string> extraExtensionIds)
    {
        var extensionIds = new List<string> { Identity.ExtensionId };
        extensionIds.AddRange(extraExtensionIds);

        Directory.CreateDirectory(Identity.AppDataDirectory);
        var hostEntry = IsPackaged ? AliasHostPath : ExecutablePath;
        WriteManifest(extensionIds, hostEntry);
        using var key = Registry.CurrentUser.CreateSubKey(EdgePaths.NativeMessagingSubKey);
        key.SetValue("", ManifestPath, RegistryValueKind.String);

        return Read();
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
        var hostEntry = WrittenHostEntry();

        return new InstallState(
            IsInstalled: registered == ManifestPath && hostEntry.Length > 0 && File.Exists(hostEntry),
            RegisteredManifestPath: registered,
            ManifestPath: ManifestPath,
            HostEntry: hostEntry,
            IsPackaged: IsPackaged,
            ExtensionId: Identity.ExtensionId
        );
    }

    /// <summary>The executable the last install pointed Edge at, taken from the manifest rather than recomputed.</summary>
    static string WrittenHostEntry()
    {
        if (!File.Exists(ManifestPath))
        {
            return "";
        }

        try
        {
            return Json.TextMember(Json.ReadRootObject(File.ReadAllText(ManifestPath)), "path") ?? "";
        }
        catch (Exception)
        {
            return "";
        }
    }

    static string RegisteredManifestPath()
    {
        using var key = Registry.CurrentUser.OpenSubKey(EdgePaths.NativeMessagingSubKey);

        return key?.GetValue("") as string ?? "";
    }

    /// <summary>
    /// The manifest Edge reads, written out by hand: `Payload` is the shape of an answer to the
    /// extension and says `ok` first, and this is a different document that happens to be JSON too.
    /// </summary>
    static void WriteManifest(IEnumerable<string> extensionIds, string hostEntry)
    {
        var origins = new List<string>();
        foreach (var extensionId in extensionIds)
        {
            origins.Add(Json.Quote($"chrome-extension://{extensionId}/"));
        }

        var members = new[]
        {
            $"{Json.Quote("name")}:{Json.Quote(Identity.HostName)}",
            $"{Json.Quote("description")}:{Json.Quote(Identity.HostDescription)}",
            $"{Json.Quote("path")}:{Json.Quote(hostEntry)}",
            $"{Json.Quote("type")}:{Json.Quote("stdio")}",
            $"{Json.Quote("allowed_origins")}:[{string.Join(",", origins)}]"
        };

        File.WriteAllText(
            ManifestPath,
            Json.Indent("{" + string.Join(",", members) + "}") + "\n",
            new UTF8Encoding(false)
        );
    }

    static void DeleteIfPresent(string filePath)
    {
        if (File.Exists(filePath))
        {
            File.Delete(filePath);
        }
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
);
