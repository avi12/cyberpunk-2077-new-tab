using System.Collections.Generic;

namespace CyberpunkJourneys;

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
    const string NotRunningError = "the companion app is not running";

    readonly List<string> members = [];

    Payload(bool isOk, string error)
    {
        IsOk = isOk;
        Error = error;
        AddBoolean("ok", isOk);
    }

    public bool IsOk { get; }

    public string Error { get; }

    public static Payload Success() => new(true, "");

    public static Payload Refusal(string error) => new Payload(false, error).AddText("error", error);

    public static Payload NotRunning() => new Payload(false, NotRunningError)
        .AddBoolean("isRunning", false)
        .AddText("error", NotRunningError);

    public Payload AddText(string name, string? value)
        => AddRaw(name, value is null ? "null" : Json.Quote(value));

    public Payload AddBoolean(string name, bool value) => AddRaw(name, value ? "true" : "false");

    /// <summary>A value that is already JSON, passed through exactly as it was read.</summary>
    public Payload AddRaw(string name, string rawJson)
    {
        members.Add(Member(name, rawJson));

        return this;
    }

    /// <summary>
    /// Every answer carries the version, and carries it first: the host spreads the payload after it
    /// the way the Node host did, so a reader comparing two answers sees the same shape.
    /// </summary>
    public Payload PrependText(string name, string value)
    {
        members.Insert(0, Member(name, Json.Quote(value)));

        return this;
    }

    public string ToJson() => "{" + string.Join(",", members) + "}";

    public string ToIndentedJson() => Json.Indent(ToJson());

    static string Member(string name, string rawJson) => $"{Json.Quote(name)}:{rawJson}";
}
