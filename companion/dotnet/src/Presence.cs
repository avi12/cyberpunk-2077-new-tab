using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;

namespace CyberpunkJourneys;

/// <summary>
/// Whether the app is running, answered by something that cannot go stale.
///
/// A flag file outlives whoever wrote it, so a crash leaves it saying "running" forever. A named
/// pipe cannot lie the same way: Windows destroys the pipe with the process that owns it, so the
/// name is gone the moment its owner is, whether it quit politely or was killed outright.
/// Connecting to it is therefore the whole answer.
///
/// The same connection carries a stop request, because a live endpoint is already the one thing that
/// can be asked to quit, and asking beats killing: the app has a tray icon to take down on its way
/// out.
/// </summary>
internal static class Presence
{
    /// <summary>Derived from the host name, so the app is never called two different things.</summary>
    public const string PipeName = Identity.HostName + ".presence";

    /// <summary>A pipe that exists answers in about a millisecond, so a wait this long has already failed.</summary>
    const int AnswerTimeoutMilliseconds = 500;

    internal const string StopRequest = "stop";
    internal const string StopAcknowledged = "stopping";

    /// <summary>A request is one short word; anything longer is not one and is read as a probe.</summary>
    const int RequestBufferBytes = 64;

    static readonly UTF8Encoding Wire = new(false);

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

    /// <summary>
    /// Asks whatever holds presence to quit. True only once it has acknowledged, so a running app
    /// with no way to be stopped reports as exactly that rather than as a stop that quietly did
    /// nothing.
    /// </summary>
    public static bool RequestStop()
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut);
            client.Connect(AnswerTimeoutMilliseconds);
            var request = Wire.GetBytes(StopRequest);
            client.Write(request, 0, request.Length);
            client.Flush();

            return ReadWord(client) == StopAcknowledged;
        }
        catch (Exception)
        {
            return false;
        }
    }

    /// <summary>
    /// Claims the pipe and keeps answering on it, which is the whole of being the resident app: the
    /// host tells Edge yes for exactly as long as this is held.
    ///
    /// A second copy starting is an ordinary thing for a person to do, so a taken pipe comes back as
    /// a hold that was not granted rather than as an exception the caller has to catch to find out
    /// it did nothing wrong.
    /// </summary>
    public static PresenceHold Hold(Action onStopRequested)
    {
        NamedPipeServerStream server;
        try
        {
            server = new NamedPipeServerStream(
                PipeName,
                PipeDirection.InOut,
                maxNumberOfServerInstances: 1,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous
            );
        }
        catch (IOException)
        {
            return PresenceHold.NotHeld;
        }

        return new PresenceHold(server, onStopRequested);
    }

    /// <summary>
    /// One short word, or nothing. A probe connects and leaves without saying anything, which reads
    /// here as an empty word - the only thing worth reading off a connection is a stop request.
    /// </summary>
    internal static string ReadWord(PipeStream pipe)
    {
        var buffer = new byte[RequestBufferBytes];
        var read = pipe.Read(buffer, 0, buffer.Length);

        return read <= 0 ? "" : Wire.GetString(buffer, 0, read);
    }

    internal static void WriteWord(PipeStream pipe, string word)
    {
        var bytes = Wire.GetBytes(word);
        pipe.Write(bytes, 0, bytes.Length);
        pipe.Flush();
    }
}

/// <summary>
/// The pipe while somebody holds it. Releasing it is what lets the process end, and it is safe to
/// release a hold that was never granted - a caller reads `IsHeld` and otherwise treats both the
/// same.
/// </summary>
internal sealed class PresenceHold
{
    public static readonly PresenceHold NotHeld = new();

    readonly NamedPipeServerStream? server;

    readonly Action? onStopRequested;

    /// <summary>
    /// Read on the accepting thread and written on whichever thread releases, so the write is made
    /// visible rather than left to a compiler that can see no reason to publish it.
    /// </summary>
    volatile bool isReleased;

    PresenceHold()
    {
    }

    public PresenceHold(NamedPipeServerStream server, Action onStopRequested)
    {
        this.server = server;
        this.onStopRequested = onStopRequested;
        IsHeld = true;

        // A background thread, so a tray's message loop or a console's wait is what the process is
        // actually doing while this waits for someone to connect.
        new Thread(Accept)
        {
            IsBackground = true,
            Name = "presence"
        }.Start();
    }

    public bool IsHeld { get; }

    public void Release()
    {
        if (!IsHeld || isReleased)
        {
            return;
        }

        isReleased = true;

        // Disposing is also how the wait for a connection is ended: it throws there, and the loop
        // reads that as the release it is.
        server?.Dispose();
    }

    void Accept()
    {
        while (!isReleased)
        {
            try
            {
                server!.WaitForConnection();
                Serve();
                server.Disconnect();
            }
            catch (Exception)
            {
                // Released, or a client that went away mid-sentence. Neither is worth reporting: the
                // loop either ends because the hold ended, or comes round for the next connection.
                if (isReleased)
                {
                    return;
                }
            }
        }
    }

    void Serve()
    {
        if (Presence.ReadWord(server!) != Presence.StopRequest)
        {
            return;
        }

        // Acknowledged first and quit second, or an app that exits on the spot takes the answer with
        // it and the asker is left believing the stop failed.
        Presence.WriteWord(server!, Presence.StopAcknowledged);
        server!.WaitForPipeDrain();
        onStopRequested?.Invoke();
    }
}
