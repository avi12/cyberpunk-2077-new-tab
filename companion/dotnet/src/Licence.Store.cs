namespace CyberpunkJourneys;

/// <summary>
/// The licence check for the build that ships through the Store, and the counterpart of
/// `Licence.Free.cs` - the csproj compiles exactly one of the two, chosen by `StoreBuild`.
///
/// It is the shape and not yet the substance: `IsActive` is hardcoded, and nothing here calls
/// `StoreContext` yet. That is deliberate and it is why `StoreBuild` defaults to off. The Store
/// licensing API cannot be exercised on a development machine at all - Microsoft ships no simulator
/// for it, and an app the Store has never heard of answers with error 0x803F6107 - so the real call
/// goes in only once the projection it needs has been measured against a binary whose whole point is
/// being two megabytes.
///
/// What is already true here is the part worth getting right first: the answer is a marker on the
/// payload rather than a decision taken here, and a build that cannot read a licence says nothing
/// rather than saying no. Failing open is the contract, because this code's first real execution
/// will be on a stranger's machine.
/// </summary>
internal static class Licence
{
    /// <summary>What `status` prints, so which build this is never has to be guessed from behaviour.</summary>
    public const bool IsChecked = true;

    public static Payload Mark(Payload answer) => answer.AddBoolean("isLicensed", IsActive);

    static bool IsActive => true;
}
