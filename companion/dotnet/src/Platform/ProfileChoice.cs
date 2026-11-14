using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// Which Edge profile the reader picked, when they picked one.
///
/// Nothing is written until they do. The absence of a choice is the automatic mode - the profile Edge
/// wrote to last - and it is the only way to mean it: a second value saying "automatic" beside a
/// stored profile is two answers to one question, and the day they disagree the app is reading a
/// profile the picker is not showing as picked.
///
/// So it lives in one small file, next to the log, in the one directory a packaged copy may write to.
/// Deleting that file is going back to automatic, which is exactly what it looks like.
/// </summary>
internal static class ProfileChoice
{
    /// <summary>
    /// The one file the choice lives in, named here because two places need it: the path below, and
    /// the watch that notices the reader picking a different profile while the extension is
    /// listening.
    /// </summary>
    public const string FileName = "profile";

    private static readonly string FilePath = Path.Combine(Identity.AppDataDirectory, FileName);

    /// <summary>
    /// The chosen profile directory, or nothing where there is no choice to honour. Unreadable is
    /// nothing too: this decides which of a person's own profiles is read, and falling back to the
    /// one Edge touched last is always a defensible answer where a stored one cannot be had.
    /// </summary>
    public static string Read()
    {
        try
        {
            return File.Exists(FilePath) ? File.ReadAllText(FilePath).Trim() : "";
        }
        catch (Exception error)
        {
            Log.Write($"profile choice: could not be read - {error.Message}");

            return "";
        }
    }

    /// <summary>Picking a profile. Writing the one already stored is still a write, and costs nothing.</summary>
    public static void Write(string profileDirectory)
    {
        try
        {
            Directory.CreateDirectory(Identity.AppDataDirectory);
            File.WriteAllText(FilePath, profileDirectory, new UTF8Encoding(false));
            Log.Write($"profile choice: {profileDirectory}");
        }
        catch (Exception error)
        {
            Log.Write($"profile choice: could not be written - {error.Message}");
        }
    }

    /// <summary>Back to automatic, which is the file not being there rather than it holding a word.</summary>
    public static void Clear()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                File.Delete(FilePath);
                Log.Write("profile choice: cleared - reading whichever profile Edge wrote to last");
            }
        }
        catch (Exception error)
        {
            Log.Write($"profile choice: could not be cleared - {error.Message}");
        }
    }

    /// <summary>
    /// The stored choice put back in step with the profiles that actually exist, and the answer to
    /// what is picked right now.
    ///
    /// Two things end a choice. A profile that is gone - deleted, or its journeys turned off - can no
    /// longer be what is read. And a machine down to one eligible profile has no choice left to hold:
    /// that profile is simply the profile, and holding a stored pointer at it would mean a second
    /// profile appearing later silently kept the old one rather than offering the pick again.
    ///
    /// Both collapse to automatic, which with one profile resolves to that profile - so what the
    /// reader is told and what the extension is answered stay the same sentence.
    /// </summary>
    public static string Settle(IReadOnlyList<EdgeProfile> profiles)
    {
        var chosen = Read();
        if (chosen.Length == 0)
        {
            return "";
        }

        if (!EdgeProfiles.IsChoosable(profiles) || !Holds(profiles, chosen))
        {
            Clear();

            return "";
        }

        return chosen;
    }

    private static bool Holds(IReadOnlyList<EdgeProfile> profiles, string directory)
    {
        foreach (var profile in profiles)
        {
            if (profile.Directory == directory)
            {
                return true;
            }
        }

        return false;
    }
}
