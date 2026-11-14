using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;

namespace CyberJourneys;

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
    private const string PipeName = Identity.HostName + ".presence";

    /// <summary>A pipe that exists answers in about a millisecond, so a wait this long has already failed.</summary>
    private const int AnswerTimeoutMilliseconds = 500;

    /// <summary>Long enough for a cold start to claim the pipe or a tray to let go of it, short enough to never feel stuck.</summary>
    private const int SettleTimeoutMilliseconds = 5000;

    private const int SettlePollMilliseconds = 100;

    internal const string StopRequest = "stop";
    internal const string StopAcknowledged = "stopping";

    /// <summary>
    /// The other thing worth asking a live app: which build it is. A package handing the tray over to
    /// a copy of itself has to know whether the one already running is the build it was going to
    /// start, and the pipe is already the one thing that can answer for a running process.
    /// </summary>
    internal const string VersionRequest = "version";

    /// <summary>
    /// And the third: which process is holding it. A watch has to end when the app does, and a
    /// process is the one thing that can be waited on - so the answer arrives the moment the app
    /// quits rather than whenever something else happens to ask.
    /// </summary>
    internal const string ProcessIdRequest = "pid";

    /// <summary>
    /// The app arriving, as something a host can sleep on. A pipe that does not exist yet can only be
    /// polled for, never waited on, so the app also sets this the moment it holds presence - and a
    /// host left listening for it hears the start as it happens. Local to the session, like the pipe's
    /// owner is.
    /// </summary>
    private static readonly string StartedEventName = $@"Local\{Identity.HostName}.started";

    /// <summary>A request is one short word; anything longer is not one and is read as a probe.</summary>
    private const int RequestBufferBytes = 64;

    private static readonly UTF8Encoding Wire = new(false);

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
    /// Waits for presence to read the way the caller expects it to. It is the only thing either side
    /// of a start or a stop is believed on - a process that has been asked to quit is not stopped
    /// until the pipe it held is gone - so both of them wait here rather than each on a loop of its
    /// own. False when the deadline passes with it still the other way.
    /// </summary>
    public static bool WaitUntilRunning(bool isRunning)
    {
        var deadline = DateTime.UtcNow.AddMilliseconds(SettleTimeoutMilliseconds);
        while (DateTime.UtcNow < deadline)
        {
            if (IsRunning() == isRunning)
            {
                return true;
            }

            Thread.Sleep(SettlePollMilliseconds);
        }

        return false;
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
            return Ask(StopRequest) == StopAcknowledged;
        }
        catch (Exception)
        {
            return false;
        }
    }

    private static NamedPipeServerStream? server;

    /// <summary>Held for as long as presence is, so the signal it carries lives exactly as long as the app.</summary>
    private static EventWaitHandle? started;

    private static Action? stopRequested;

    /// <summary>
    /// Read on the accepting thread and written by whoever releases, so the write is published
    /// rather than left to a compiler that can see no reason to.
    /// </summary>
    private static volatile bool isReleased;

    /// <summary>
    /// The version of the app that holds the pipe, or nothing at all when nothing holds it - which
    /// reads as "no version running" rather than as a failure, because that is what it is.
    /// </summary>
    public static string RunningVersion() => Ask(VersionRequest);

    /// <summary>
    /// The process holding presence, or nothing at all when nothing answers - which reads as "no app
    /// to wait on" rather than as a failure. The handle is the caller's to dispose.
    /// </summary>
    public static Process? RunningProcess()
    {
        if (!int.TryParse(Ask(ProcessIdRequest), NumberStyles.None, CultureInfo.InvariantCulture, out var processId))
        {
            return null;
        }

        try
        {
            return Process.GetProcessById(processId);
        }
        catch (ArgumentException)
        {
            // It answered and then ended, which is the same answer as never having been there.
            return null;
        }
    }

    /// <summary>One question, one connection, one answer, and nothing to say for every way of failing.</summary>
    private static string Ask(string request)
    {
        try
        {
            using var client = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut);
            client.Connect(AnswerTimeoutMilliseconds);
            WriteWord(client, request);

            return ReadWord(client);
        }
        catch (Exception)
        {
            return "";
        }
    }

    /// <summary>
    /// Claims the pipe and keeps answering on it, which is the whole of being the resident app: the
    /// host tells Edge yes for exactly as long as this is held.
    ///
    /// False when somebody else already holds it. A second copy starting is an ordinary thing for a
    /// person to do, so it is an answer rather than an exception the caller has to catch to find out
    /// it did nothing wrong.
    /// </summary>
    public static bool Hold(Action onStopRequested)
    {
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
            return false;
        }

        stopRequested = onStopRequested;
        isReleased = false;

        // A background thread, so a tray's message loop or a console's wait is what the process is
        // actually doing while this waits for someone to connect.
        new Thread(Accept)
        {
            IsBackground = true,
            Name = "presence"
        }.Start();

        // Set only once the pipe exists, so whoever it wakes finds the app already answering.
        started = new EventWaitHandle(false, EventResetMode.ManualReset, StartedEventName);
        started.Set();

        return true;
    }

    /// <summary>
    /// Sleeps until an app holds presence, which is true at once when one already does. False when
    /// `isOver` is set first - the port this was waiting on behalf of has gone.
    ///
    /// The event is asked about and then presence is, because only presence cannot lie: an app that
    /// was killed never resets the event, and a set event with nothing answering is that app's
    /// leftover. It is cleared and waited on again, with presence asked once more in between, since
    /// an app that set it after the first ask has already claimed the pipe the second one finds.
    /// </summary>
    public static bool WaitUntilStarted(WaitHandle isOver)
    {
        using var appStarted = new EventWaitHandle(false, EventResetMode.ManualReset, StartedEventName);
        while (!IsRunning())
        {
            var isPortGone = WaitHandle.WaitAny([appStarted, isOver]) == 1;
            if (isPortGone)
            {
                return false;
            }

            if (IsRunning())
            {
                return true;
            }

            appStarted.Reset();
        }

        return true;
    }

    /// <summary>Letting go of the pipe, which is what lets the process end. Safe to call twice.</summary>
    public static void Release()
    {
        if (server is null || isReleased)
        {
            return;
        }

        isReleased = true;
        started?.Reset();
        started?.Dispose();
        started = null;

        // Disposing is also how the wait for a connection is ended: it throws there, and the loop
        // reads that as the release it is.
        server.Dispose();
    }

    private static void Accept()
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

                Reset();
            }
        }
    }

    /// <summary>
    /// The pipe made ready for the next client after one that left too early. A probe that connects
    /// and closes before the wait has even begun - a host woken by the start, asking at once - leaves
    /// the one instance closing, and every wait on it fails straight away until it is disconnected:
    /// a loop at a full core, and an app nobody can reach.
    /// </summary>
    private static void Reset() => Interop.DisconnectNamedPipe(server!.SafePipeHandle);

    private static void Serve()
    {
        var request = ReadWord(server!);
        if (request == VersionRequest)
        {
            WriteWord(server!, Identity.Version);

            return;
        }

        if (request == ProcessIdRequest)
        {
            WriteWord(server!, Environment.ProcessId.ToString(CultureInfo.InvariantCulture));

            return;
        }

        if (request != StopRequest)
        {
            return;
        }

        // Acknowledged first and quit second, or an app that exits on the spot takes the answer with
        // it and the asker is left believing the stop failed.
        WriteWord(server!, StopAcknowledged);
        server!.WaitForPipeDrain();
        stopRequested?.Invoke();
    }

    /// <summary>
    /// One short word, or nothing. A probe connects and leaves without saying anything, which reads
    /// here as an empty word - the only thing worth reading off a connection is a stop request.
    /// </summary>
    private static string ReadWord(PipeStream pipe)
    {
        var buffer = new byte[RequestBufferBytes];
        var read = pipe.Read(buffer, 0, buffer.Length);

        return read <= 0 ? "" : Wire.GetString(buffer, 0, read);
    }

    private static void WriteWord(PipeStream pipe, string word)
    {
        var bytes = Wire.GetBytes(word);
        pipe.Write(bytes, 0, bytes.Length);
        pipe.Flush();
    }
}
