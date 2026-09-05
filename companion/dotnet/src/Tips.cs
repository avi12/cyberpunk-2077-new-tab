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
    /// <summary>Always answers - a refusal is a result, not an exception.</summary>
    public static Payload Read(string profile)
    {
        var candidate = EdgePaths.ResolveProfile(profile, EdgePaths.CopilotTipsPath);
        if (candidate is null)
        {
            return Payload.Refusal("No Edge profile on this machine has cached any Copilot tips yet");
        }

        var cached = Json.ReadRootObject(File.ReadAllText(candidate.FilePath));

        return Payload.Success()
            .AddText("profile", candidate.Profile)
            .AddRaw("language", Json.RawTextMember(cached, "language"))
            .AddRaw("tips", Json.RawArrayMember(cached, "tips"));
    }
}
