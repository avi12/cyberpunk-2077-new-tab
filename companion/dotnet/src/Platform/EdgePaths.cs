using System;
using System.Collections.Generic;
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

    /// <summary>
    /// The file Edge writes a profile's journeys to, and the whole of what makes a profile one this
    /// app has anything to say about. Named here because three places need it and they must agree:
    /// the path built below, the watch that notices it appearing, and the copy the reader is made
    /// from - whose write-ahead log SQLite finds by this name and no other.
    /// </summary>
    public const string JourneysDatabaseFileName = "EdgeJourneys.db";

    /// <summary>Edge writes the tips response it fetched to this file verbatim, unencrypted.</summary>
    public const string CopilotTipsFileName = "CopilotTipsCache.json";

    /// <summary>Everything Edge records about its profiles that is not inside one of them.</summary>
    public const string LocalStateFileName = "Local State";

    const string DefaultProfileDirectory = "Default";

    const string NumberedProfilePrefix = "Profile ";

    /// <summary>Edge's user-data root, the directory holding one folder per browser profile.</summary>
    public static string UserDataDirectory => Path.Combine(Identity.LocalAppData, "Microsoft", "Edge", "User Data");

    public static string JourneysDatabasePath(string profile)
        => Path.Combine(UserDataDirectory, profile, "EdgeJourneys", JourneysDatabaseFileName);

    public static string CopilotTipsPath(string profile)
        => Path.Combine(UserDataDirectory, profile, "Copilot Tips", CopilotTipsFileName);

    public static string LocalStatePath => Path.Combine(UserDataDirectory, LocalStateFileName);

    /// <summary>
    /// An extension cannot tell which Edge profile it is running under, so the profile is settled
    /// here: what the request named, else what the reader picked in the app, else the most recently
    /// written file - the profile Edge refreshed last being the one they are browsing in.
    ///
    /// A choice that no longer names a readable profile falls through to that last rule rather than
    /// refusing. The profile was deleted, or its journeys were turned off; either way the answer a
    /// person wants is the browsing they can still see, not an error about one they cannot.
    /// </summary>
    public static ProfileFile? ResolveProfile(string profile, Func<string, string> fileForProfile)
    {
        var named = profile.Length > 0 ? profile : ProfileChoice.Read();
        if (named.Length == 0)
        {
            return NewestProfileWith(fileForProfile);
        }

        var filePath = fileForProfile(named);

        return File.Exists(filePath) ? new ProfileFile(named, filePath) : NewestProfileWith(fileForProfile);
    }

    /// <summary>
    /// Every profile directory holding the named file, which is the one test for whether this app
    /// has anything to read out of a profile. Both the picker's list and the fallback below are that
    /// same question asked once.
    /// </summary>
    public static IEnumerable<string> ProfileDirectoriesWith(Func<string, string> fileForProfile)
    {
        if (!Directory.Exists(UserDataDirectory))
        {
            yield break;
        }

        foreach (var directory in Directory.EnumerateDirectories(UserDataDirectory))
        {
            var profile = Path.GetFileName(directory);
            if (IsProfileDirectory(profile) && File.Exists(fileForProfile(profile)))
            {
                yield return profile;
            }
        }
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
        foreach (var profile in ProfileDirectoriesWith(fileForProfile))
        {
            var filePath = fileForProfile(profile);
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
