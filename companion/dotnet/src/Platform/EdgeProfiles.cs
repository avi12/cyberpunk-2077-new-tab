using System;
using System.Collections.Generic;
using System.IO;

namespace CyberJourneys;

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
    private const string ProfileMember = "profile";

    private const string InfoCacheMember = "info_cache";

    private const string NameMember = "name";

    private const string IsDefaultNameMember = "is_using_default_name";

    private const string AccountFirstNameMember = "edge_account_first_name";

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
    private static Dictionary<string, string> ReadNames()
    {
        var names = new Dictionary<string, string>(StringComparer.Ordinal);

        try
        {
            if (!File.Exists(EdgePaths.LocalStatePath))
            {
                return names;
            }

            var root = Json.ReadRootObject(File.ReadAllText(EdgePaths.LocalStatePath));
            var cache = Json.ObjectMember(Json.ObjectMember(root, ProfileMember), InfoCacheMember);
            foreach (var (directory, raw) in cache)
            {
                var name = NameOf(Json.ReadRootObject(raw));
                if (string.IsNullOrWhiteSpace(name))
                {
                    continue;
                }

                names[directory] = name;
            }

            return names;
        }
        catch (Exception error)
        {
            Log.Write($"profiles: names could not be read - {error.Message}");

            return names;
        }
    }

    /// <summary>
    /// What to call a profile, which has to be what the browser calls it. A profile nobody renamed
    /// keeps Edge's placeholder - `Profile 1` - in the field holding its name, while Edge's own
    /// switcher shows the signed-in account's first name instead. Reading the field alone would put
    /// a word in front of somebody that nothing in their browser ever says.
    /// </summary>
    private static string? NameOf(Dictionary<string, string> profile)
    {
        var name = Json.TextMember(profile, NameMember);
        if (!Json.IsTrueMember(profile, IsDefaultNameMember))
        {
            return name;
        }

        var accountName = Json.TextMember(profile, AccountFirstNameMember);

        return string.IsNullOrWhiteSpace(accountName) ? name : accountName;
    }
}

/// <summary>
/// One profile as a person meets it: the directory Edge files it under, and the name they gave it.
/// The directory is the identity - a name can be changed, and two of them can be the same word.
/// </summary>
internal readonly record struct EdgeProfile(string Directory, string Name);
