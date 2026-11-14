using System.Collections.Generic;

namespace CyberJourneys;

/// <summary>
/// One answer, built in the order it is written.
///
/// Whether the read worked is asked of the payload rather than re-derived from its text, because the
/// log line and the wire have to agree about it: the answer says "ok" once, here.
/// </summary>
internal sealed class Payload
{
    /// <summary>
    /// The answer a host gives while the app is not running, and half of the wire contract with the
    /// extension. `ok: false` alone already reads as "companion offline" to an extension older than
    /// this, so nothing breaks; `isRunning` is the marker a newer one reads to word it correctly - a
    /// host that answered at all is proof the app is installed, it is only switched off.
    /// </summary>
    private const string NotRunningError = "the companion app is not running";

    private readonly List<string> members = [];

    private Payload(bool isOk, string error)
    {
        IsOk = isOk;
        Error = error;
        AddBoolean("ok", isOk);
    }

    public bool IsOk { get; }

    public string Error { get; }

    public bool IsAppStopped => Error == NotRunningError;

    public static Payload Success() => new(true, "");

    public static Payload Refusal(string error) => new Payload(false, error).AddText("error", error);

    /// <summary>
    /// The answer for a machine whose Edge has written nothing of the kind that was asked for, and
    /// the other half of that contract. `ok: false` alone reads as "companion offline" to an
    /// extension older than this - wrong, but the same wrong it always was - while `hasEdgeData`
    /// lets a newer one say what is actually true: the app is installed, running and reading, and
    /// the browser has given it nothing. That is what Copilot mode being switched off looks like
    /// from the disk, and telling somebody to install an app they already own is the one answer
    /// that cannot help them.
    /// </summary>
    public static Payload NothingToRead(string error) => new Payload(false, error)
        .AddBoolean("hasEdgeData", false)
        .AddText("error", error);

    public static Payload NotRunning() => new Payload(false, NotRunningError)
        .AddBoolean("isRunning", false)
        .AddText("error", NotRunningError);

    public Payload AddText(string name, string? value)
        => AddRaw(name, value is null ? "null" : Json.Quote(value));

    public Payload AddBoolean(string name, bool value) => AddRaw(name, value ? "true" : "false");

    /// <summary>A value that is already JSON, passed through exactly as it was read.</summary>
    public Payload AddRaw(string name, string rawJson)
    {
        members.Add(Json.Member(name, rawJson));

        return this;
    }

    /// <summary>
    /// Every answer carries the version, and carries it first: the host spreads the payload after it
    /// the way the Node host did, so a reader comparing two answers sees the same shape.
    /// </summary>
    public Payload PrependText(string name, string value)
    {
        members.Insert(0, Json.Member(name, Json.Quote(value)));

        return this;
    }

    public string ToJson() => Json.Object(members);

    public string ToIndentedJson() => Json.Indent(ToJson());
}
