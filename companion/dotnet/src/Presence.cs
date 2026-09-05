using System;
using System.IO.Pipes;

namespace CyberpunkJourneys;

/// <summary>
/// Whether the app is running, answered by something that cannot go stale.
///
/// A flag file outlives whoever wrote it, so a crash leaves it saying "running" forever. A named
/// pipe cannot lie the same way: Windows destroys the pipe with the process that owns it, so the
/// name is gone the moment its owner is, whether it quit politely or was killed outright.
/// Connecting to it is therefore the whole answer.
///
/// Only the asking half lives here. Holding presence, and taking a stop over the same pipe, belongs
/// to the resident app.
/// </summary>
internal static class Presence
{
    /// <summary>Derived from the host name, so the app is never called two different things.</summary>
    public const string PipeName = Identity.HostName + ".presence";

    /// <summary>A pipe that exists answers in about a millisecond, so a wait this long has already failed.</summary>
    const int AnswerTimeoutMilliseconds = 500;

    /// <summary>
    /// Every way of not being answered - no pipe, an error, a timeout - is false, because none of
    /// them is an app that is running.
    /// </summary>
    public static bool IsRunning()
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut);
            client.Connect(AnswerTimeoutMilliseconds);

            return true;
        }
        catch (Exception)
        {
            return false;
        }
    }
}
