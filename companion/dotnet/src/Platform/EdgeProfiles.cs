using System;
using System.Collections.Generic;
using System.IO;

namespace CyberpunkJourneys;

/// <summary>
/// Which Edge profiles this app has anything to say about, and what a person calls each of them.
///
/// Not every profile on the machine qualifies. Copilot Journeys is a feature a profile turns on, and
/// Edge writes the database only once it has - so a profile without one is not a profile whose
/// journeys could be shown, it is a profile with no journeys to show. Offering it would be offering
/// an empty room, which is why the database's existence is the whole of being eligible here.
///
/// That is the same test the resolver already applies when nothing is chosen, said once so the list
/// a person picks from and the list the reader is answered out of cannot come apart.
/// </summary>
internal static class EdgeProfiles
{
    /// <summary>Where Edge records what each profile directory is called, among much else.</summary>
    const string LocalStateFileName = "Local State";

    const string ProfileMember = "profile";

    const string InfoCacheMember = "info_cache";

    const string NameMember = "name";

    /// <summary>
    /// Every profile with journeys, in the order Edge files them, each carrying the name its owner
    /// gave it. The names are a courtesy and nothing depends on them: a profile whose name cannot be
    /// read is still a profile that can be picked, listed under the directory Edge keeps it in.
    /// </summary>
    public static List<EdgeProfile> WithJourneys()
    {
        var names = ReadNames();
        var profiles = new List<EdgeProfile>();
        foreach (var directory in EdgePaths.ProfileDirectoriesWith(EdgePaths.JourneysDatabasePath))
        {
            profiles.Add(new EdgeProfile(directory, names.GetValueOrDefault(directory, directory)));
        }

        return profiles;
    }

    /// <summary>
    /// Whether there is a choice to offer at all. One profile is not a decision, and no profile is
    /// not a feature - in both the picker has nothing to put in front of anybody.
    /// </summary>
    public static bool IsChoosable(IReadOnlyList<EdgeProfile> profiles) => profiles.Count > 1;

    /// <summary>
    /// What Edge calls each profile directory, read out of the file it writes them to. Anything
    /// unreadable here is no names rather than no profiles: this app has never needed `Local State`
    /// to do its work, and a browser that changed the shape of it should cost a label, not a feature.
    /// </summary>
    static Dictionary<string, string> ReadNames()
    {
        var empty = new Dictionary<string, string>(StringComparer.Ordinal);

        try
        {
            var path = Path.Combine(EdgePaths.UserDataDirectory, LocalStateFileName);
            if (!File.Exists(path))
            {
                return empty;
            }

            var root = Json.ReadRootObject(File.ReadAllText(path));
            var cache = Json.ObjectMember(Json.ObjectMember(root, ProfileMember), InfoCacheMember);
            foreach (var (directory, raw) in cache)
            {
                var name = Json.TextMember(Json.ReadRootObject(raw), NameMember);
                if (!string.IsNullOrWhiteSpace(name))
                {
                    empty[directory] = name;
                }
            }

            return empty;
        }
        catch (Exception error)
        {
            Log.Write($"profiles: names could not be read - {error.Message}");

            return empty;
        }
    }
}

/// <summary>
/// One profile as a person meets it: the directory Edge files it under, and the name they gave it.
/// The directory is the identity - a name can be changed, and two of them can be the same word.
/// </summary>
internal readonly record struct EdgeProfile(string Directory, string Name);
