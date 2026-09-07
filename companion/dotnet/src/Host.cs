using System;
using System.Collections.Generic;

namespace CyberpunkJourneys;

/// <summary>
/// The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits.
///
/// The framing it reads and writes is `NativeMessage`; what is true only here is that nothing other
/// than an answer may ever reach stdout.
///
/// It answers with what it reads only while the resident app is running. That is the whole switch:
/// quitting the app is not hiding an icon, it is Edge asking and being told no.
/// </summary>
internal static class Host
{
    /// <summary>
    /// A request naming nothing is asking for journeys, because for a while that was all there was
    /// to ask for - an extension older than this app must keep working against it.
    /// </summary>
    const string DefaultKind = RequestKind.Journeys;

    public static int Run()
    {
        var request = ReadRequest();
        var kind = Json.TextMember(request, "kind") ?? DefaultKind;
        var answer = AnswerFor(kind, Json.TextMember(request, "profile") ?? "");

        // Logged before the answer goes out, not after: whoever asked is free to kill this process
        // the instant it has read the answer, and a line written after that is a line that never
        // happens.
        Log.Write($"host: {kind} - {(answer.IsOk ? "ok" : answer.Error)}");
        NativeMessage.Write(
            Console.OpenStandardOutput(),
            Licence.Mark(answer).PrependText("version", Identity.Version).ToJson()
        );

        return 0;
    }

    static Dictionary<string, string> ReadRequest()
    {
        var request = NativeMessage.ReadFirst(Console.OpenStandardInput());

        return request is null ? new Dictionary<string, string>() : ReadObjectOrNothing(request);
    }

    /// <summary>The request is a stranger's JSON, so anything unreadable in it asks for the default.</summary>
    static Dictionary<string, string> ReadObjectOrNothing(string json)
    {
        try
        {
            return Json.ReadRootObject(json);
        }
        catch (FormatException)
        {
            return new Dictionary<string, string>();
        }
    }

    static Payload AnswerFor(string kind, string profile)
    {
        if (!RequestKind.IsKnown(kind))
        {
            return Payload.Refusal(
                $"unknown request \"{kind}\" - expected one of: {string.Join(", ", RequestKind.All)}"
            );
        }

        // The version is answered whether or not the app is running: `status` asks for it to report
        // which build Edge would spawn, and that is worth knowing about an app that is switched off
        // too.
        if (kind == RequestKind.Version)
        {
            return Payload.Success();
        }

        if (!Presence.IsRunning())
        {
            return Payload.NotRunning();
        }

        return ReadOrRefuse(kind, profile);
    }

    static Payload ReadOrRefuse(string kind, string profile)
    {
        try
        {
            return kind == RequestKind.Journeys ? Journeys.Read(profile) : Tips.Read(profile);
        }
        catch (Exception error)
        {
            return Payload.Refusal(error.Message);
        }
    }
}
