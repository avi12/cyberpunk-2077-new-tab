namespace CyberpunkJourneys;

/// <summary>
/// The licence check for a build that has no licence: everything but the Store one.
///
/// It answers by saying nothing at all - no `isLicensed` member ever reaches the wire. The extension
/// reads a missing marker as "fine", exactly the way it reads a missing `isRunning`, so a free build
/// needs no special case at the other end and an extension older than the question never learns it
/// was asked.
///
/// Which file is compiled is decided by `StoreBuild` in the csproj, not at run time. A build made to
/// be handed to somebody does not contain the checking code at all - there is nothing dormant in it
/// to switch on, and nothing to switch off.
/// </summary>
internal static class Licence
{
    /// <summary>What `status` prints, so which build this is never has to be guessed from behaviour.</summary>
    public const bool IsChecked = false;

    public static Payload Mark(Payload answer) => answer;
}
