using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace CyberpunkJourneys;

/// <summary>
/// Where Edge keeps the two things this app cares about - the journeys it generates and the Copilot
/// tips it caches, both filed per profile - and the registry pointer it reads host manifests from.
/// </summary>
internal static class EdgePaths
{
    /// <summary>
    /// The pointer Edge reads to find this app's host manifest. The package manifest names it too,
    /// to exempt it from the write virtualization that would otherwise hide it from Edge.
    /// </summary>
    public static readonly string NativeMessagingSubKey = string.Join(
        "\\",
        "Software",
        "Microsoft",
        "Edge",
        "NativeMessagingHosts",
        Identity.HostName
    );

    /// <summary>The same key as a person reads it, so what is printed and what is written agree.</summary>
    public static readonly string NativeMessagingKey = "HKCU\\" + NativeMessagingSubKey;

    static readonly Regex ProfileDirectoryPattern = new(@"^(Default|Profile \d+)$", RegexOptions.Compiled);

    /// <summary>Edge's user-data root, the directory holding one folder per browser profile.</summary>
    static string UserDataDirectory => Path.Combine(Identity.LocalAppData, "Microsoft", "Edge", "User Data");

    public static string JourneysDatabasePath(string profile)
        => Path.Combine(UserDataDirectory, profile, "EdgeJourneys", "EdgeJourneys.db");

    /// <summary>Edge writes the tips response it fetched to this file verbatim, unencrypted.</summary>
    public static string CopilotTipsPath(string profile)
        => Path.Combine(UserDataDirectory, profile, "Copilot Tips", "CopilotTipsCache.json");

    /// <summary>
    /// An extension cannot tell which Edge profile it is running under, so with no profile named the
    /// most recently written file wins - the profile Edge refreshed last is the one the user is
    /// browsing in.
    /// </summary>
    public static ProfileFile? ResolveProfile(string profile, Func<string, string> fileForProfile)
    {
        if (profile.Length == 0)
        {
            return ProfilesWith(fileForProfile).FirstOrDefault();
        }

        var filePath = fileForProfile(profile);

        return File.Exists(filePath) ? new ProfileFile(profile, filePath) : null;
    }

    /// <summary>Every profile holding the named file, most recently written first.</summary>
    static IEnumerable<ProfileFile> ProfilesWith(Func<string, string> fileForProfile)
    {
        if (!Directory.Exists(UserDataDirectory))
        {
            return [];
        }

        return Directory.EnumerateDirectories(UserDataDirectory)
            .Select(directory => Path.GetFileName(directory) ?? "")
            .Where(name => ProfileDirectoryPattern.IsMatch(name))
            .Select(name => new ProfileFile(name, fileForProfile(name)))
            .Where(candidate => File.Exists(candidate.FilePath))
            .OrderByDescending(candidate => File.GetLastWriteTimeUtc(candidate.FilePath));
    }
}

internal sealed class ProfileFile(string profile, string filePath)
{
    public string Profile { get; } = profile;

    public string FilePath { get; } = filePath;
}
