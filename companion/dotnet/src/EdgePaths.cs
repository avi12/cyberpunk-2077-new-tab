using System;
using System.IO;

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

    const string DefaultProfileDirectory = "Default";

    const string NumberedProfilePrefix = "Profile ";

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
            return NewestProfileWith(fileForProfile);
        }

        var filePath = fileForProfile(profile);

        return File.Exists(filePath) ? new ProfileFile(profile, filePath) : null;
    }

    /// <summary>
    /// The profile whose copy of the named file Edge wrote last, or nothing where no profile has one.
    /// Only the newest is ever wanted, so the directories are walked once and the best one kept -
    /// ordering them all to then look at the first was work thrown away.
    /// </summary>
    static ProfileFile? NewestProfileWith(Func<string, string> fileForProfile)
    {
        if (!Directory.Exists(UserDataDirectory))
        {
            return null;
        }

        ProfileFile? newest = null;
        var newestWrittenAt = DateTime.MinValue;
        foreach (var directory in Directory.EnumerateDirectories(UserDataDirectory))
        {
            var profile = Path.GetFileName(directory);
            if (!IsProfileDirectory(profile))
            {
                continue;
            }

            var filePath = fileForProfile(profile);
            if (!File.Exists(filePath))
            {
                continue;
            }

            var writtenAt = File.GetLastWriteTimeUtc(filePath);
            if (writtenAt <= newestWrittenAt)
            {
                continue;
            }

            newestWrittenAt = writtenAt;
            newest = new ProfileFile(profile, filePath);
        }

        return newest;
    }

    /// <summary>
    /// `Default`, or `Profile` and a number, which is every directory Edge files a profile under.
    /// Spelled out rather than matched with a pattern: a regular expression for two shapes this
    /// simple would carry the whole engine into a binary that has no other use for one.
    /// </summary>
    static bool IsProfileDirectory(string name)
    {
        if (name == DefaultProfileDirectory)
        {
            return true;
        }

        if (!name.StartsWith(NumberedProfilePrefix, StringComparison.Ordinal)
            || name.Length == NumberedProfilePrefix.Length)
        {
            return false;
        }

        for (var i = NumberedProfilePrefix.Length; i < name.Length; i++)
        {
            if (!char.IsAsciiDigit(name[i]))
            {
                return false;
            }
        }

        return true;
    }
}

/// <summary>A profile and the file of interest inside it - two strings, so a value rather than an object.</summary>
internal readonly record struct ProfileFile(string Profile, string FilePath);
