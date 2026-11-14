using System;

namespace CyberJourneys;

/// <summary>
/// What may be asked for. The names are the wire contract: `src/lib/companion/native.ts` on the
/// other side asks for `journeys` and `tips` by these spellings and reads the answer out of the key
/// it named, so neither is ever renamed without the extension being renamed with it.
///
/// `version` is asked for by `status` alone. An app older than the question refuses it, and the
/// refusal carries a version like every other answer does, so even that is an answer.
/// </summary>
internal static class RequestKind
{
    public const string Journeys = "journeys";
    public const string Tips = "tips";
    public const string Version = "version";

    /// <summary>
    /// The one request that is not a question. It asks the host to stay and say something whenever
    /// Edge writes, instead of being asked again on a clock - see `Watch`. An app too old to know
    /// the word refuses it like any other unknown request, which is how the extension finds out it
    /// has to fall back to asking.
    /// </summary>
    public const string Watch = "watch";

    public static readonly string[] All = [Journeys, Tips, Version, Watch];

    public static bool IsKnown(string kind) => Array.IndexOf(All, kind) >= 0;
}
