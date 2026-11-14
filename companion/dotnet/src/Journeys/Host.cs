using System;
using System.Collections.Generic;

namespace CyberJourneys;

/// <summary>
/// The native messaging endpoint Edge spawns. It reads one request from stdin, answers it, and exits
/// - unless what it was asked for was a watch, which is answered and then held. See `Watch`.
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
    private const string DefaultKind = RequestKind.Journeys;

    public static int Run()
    {
        var request = ReadRequest();
        var kind = Json.TextMember(request, "kind") ?? DefaultKind;
        var profile = Json.TextMember(request, "profile") ?? "";
        var answer = AnswerFor(kind, profile);

        // Logged before the answer goes out, not after: whoever asked is free to kill this process
        // the instant it has read the answer, and a line written after that is a line that never
        // happens.
        Log.Write($"host: {kind} - {(answer.IsOk ? "ok" : answer.Error)}");
        NativeMessage.Write(
            Console.OpenStandardOutput(),
            Licence.Mark(answer).PrependText("version", Identity.Version).ToJson()
        );

        // Every other request is over once it has been answered. A watch is answered first and then
        // kept: that answer only says the watch is up, or that the app is off and will be waited
        // for, and what the extension opened the port for is everything said after it.
        if (kind != RequestKind.Watch)
        {
            return 0;
        }

        if (answer.IsOk)
        {
            return Watch.Hold(profile);
        }

        return answer.IsAppStopped ? Watch.AwaitApp() : 0;
    }

    private static Dictionary<string, string> ReadRequest()
    {
        var request = NativeMessage.ReadFirst(Console.OpenStandardInput());

        return request is null ? [] : ReadObjectOrNothing(request);
    }

    /// <summary>The request is a stranger's JSON, so anything unreadable in it asks for the default.</summary>
    private static Dictionary<string, string> ReadObjectOrNothing(string json)
    {
        try
        {
            return Json.ReadRootObject(json);
        }
        catch (FormatException)
        {
            return [];
        }
    }

    private static Payload AnswerFor(string kind, string profile)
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

        // Whether there is anything to watch is the same question as whether there is anything to
        // read, so it is answered in the same shapes - and a refusal here is a port the extension
        // lets go of rather than a process that sits watching a machine with nothing on it.
        if (kind == RequestKind.Watch)
        {
            return Watch.Ready(profile);
        }

        return ReadOrRefuse(kind, profile);
    }

    private static Payload ReadOrRefuse(string kind, string profile)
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
