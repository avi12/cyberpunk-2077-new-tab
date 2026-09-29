using System;
using System.IO;

namespace CyberpunkJourneys;

/// <summary>
/// Reading Edge's Copilot tips cache. Where a journey is generated for one person out of their own
/// browsing, the tips are the opposite: one catalogue Microsoft ships to everybody, which Edge
/// fetches and writes under the profile verbatim. So this read is a parse of one small file, with
/// none of the snapshot copying the journeys database needs.
///
/// Which three of them a new tab shows is the extension's decision, not this app's.
/// </summary>
internal static class Tips
{
    /// <summary>
    /// When Edge last wrote the cache, which is the whole of telling whether the tips moved - the
    /// file is one catalogue written verbatim, so its own timestamp says everything a parse of it
    /// would. Zero where there is no file to ask about.
    /// </summary>
    public static long CachedAt(string profile)
    {
        if (EdgePaths.ResolveProfile(profile, EdgePaths.CopilotTipsPath) is not { } candidate)
        {
            return 0;
        }

        try
        {
            return File.GetLastWriteTimeUtc(candidate.FilePath).Ticks;
        }
        catch (Exception)
        {
            return 0;
        }
    }

    /// <summary>Always answers - a refusal is a result, not an exception.</summary>
    public static Payload Read(string profile)
    {
        if (EdgePaths.ResolveProfile(profile, EdgePaths.CopilotTipsPath) is not { } candidate)
        {
            return Payload.NothingToRead("No Edge profile on this machine has cached any Copilot tips yet");
        }

        try
        {
            var cached = Json.ReadRootObject(File.ReadAllText(candidate.FilePath));

            return Payload.Success()
                .AddText("profile", candidate.Profile)
                .AddRaw("language", Json.RawTextMember(cached, "language"))
                .AddRaw("tips", Json.RawArrayMember(cached, "tips"));
        }
        catch (Exception error)
        {
            // The same answer `Journeys` gives, and for the same reason: a file that is locked, gone
            // or half-written is a refusal that says so, never an empty answer that reads to a person
            // as an app that works and a browser with nothing to show.
            Log.Write($"tips: could not be read - {error.Message}");

            return Payload.Refusal($"Edge's Copilot tips cache could not be read - {error.Message}");
        }
    }
}
