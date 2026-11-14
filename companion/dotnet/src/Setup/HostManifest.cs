using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace CyberJourneys;

/// <summary>
/// The document Edge reads to find this app: what goes in one, and what an existing one names.
///
/// Written here and read here, so the shape of the one file is not spelled out in two places -
/// `Install` puts it where Edge looks and points the registry at it, and `RegisteredHost` asks
/// whichever one is registered what it would spawn. Neither of them needs to know it is JSON.
///
/// It is written by hand rather than through `Payload`, which is the shape of an answer to the
/// extension and says `ok` first. This is a different document that happens to be JSON too.
/// </summary>
internal static class HostManifest
{
    /// <summary>The member naming the executable Edge spawns, which is the only one ever read back.</summary>
    private const string HostEntryMember = "path";

    /// <summary>
    /// How Chromium spells an extension, on both sides of one handshake: it is the prefix written
    /// into `allowed_origins` below, and the prefix on the argument Edge spawns this executable with.
    /// Spelled apart, a change to either half reaches Edge as an executable that does not recognise
    /// the argument it was given - which fails as an unknown command, pointing nowhere near here.
    /// </summary>
    public const string OriginPrefix = "chrome-extension://";

    /// <summary>Whether an argument is Edge naming the extension that called, rather than a word.</summary>
    public static bool IsOrigin(string argument) => argument.StartsWith(OriginPrefix, StringComparison.Ordinal);

    public static void Write(string filePath, IEnumerable<string> extensionIds, string hostEntry)
    {
        var origins = new List<string>();
        foreach (var extensionId in extensionIds)
        {
            origins.Add(Json.Quote($"{OriginPrefix}{extensionId}/"));
        }

        var document = Json.Object([
            Json.Member("name", Json.Quote(Identity.HostName)),
            Json.Member("description", Json.Quote(Identity.HostDescription)),
            Json.Member(HostEntryMember, Json.Quote(hostEntry)),
            Json.Member("type", Json.Quote("stdio")),
            Json.Member("allowed_origins", $"[{string.Join(",", origins)}]")
        ]);

        File.WriteAllText(filePath, Json.Indent(document) + "\n", new UTF8Encoding(false));
    }

    /// <summary>
    /// The executable a manifest names, or nothing at all. A manifest that is missing, unreadable or
    /// not a manifest each mean the same thing to every caller - there is nothing here to spawn - so
    /// each of them is that same empty answer rather than an exception to be caught twice over.
    /// </summary>
    public static string HostEntryIn(string filePath)
    {
        if (!File.Exists(filePath))
        {
            return "";
        }

        try
        {
            return Json.TextMember(Json.ReadRootObject(File.ReadAllText(filePath)), HostEntryMember) ?? "";
        }
        catch (Exception)
        {
            return "";
        }
    }
}
