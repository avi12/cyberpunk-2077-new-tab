using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;

namespace CyberJourneys;

/// <summary>
/// The other shape a host can take: instead of answering one question and exiting, it stays, and it
/// says something whenever Edge has written.
///
/// This is what spares the extension a clock. Edge rebuilds journeys on its own schedule - four
/// hours between snapshots, by its own `journeysTriggerIntervalInMinutes` - so an extension asking on
/// a timer is either asking far more often than the browser writes or showing a row that is hours
/// behind. A watch is neither: silent for as long as nothing has happened, and speaking the moment
/// something has.
///
/// It says only *that* something changed, never what. Reading is the one-shot host's job and stays
/// there, so this process never opens a database it would have to copy and never holds a snapshot in
/// memory for hours - it is a few hundred kilobytes that sleep. The one thing it does read is the
/// number that says whether a write was a journeys write at all: Edge's own page-content rows land in
/// the same write-ahead log on every page a reader visits, and pushing on those would have the
/// extension re-read tens of megabytes for browsing that changed no card.
///
/// Its life is the port's. The extension opens one, which is what keeps that worker alive to hear
/// this, and stdin ending is the browser closing it - so there is exactly one of these per running
/// browser with the section switched on, and none at all otherwise.
///
/// That includes the app being off. A watch asked for then, or one whose app is quit under it, sleeps
/// until the app is back and says so in one word - then exits, so the watch the extension opens in
/// its place is the build that was just started rather than whichever one was running before it.
/// </summary>
internal sealed class Watch : IDisposable
{
    /// <summary>
    /// The two words the wire carries, read by `features/companion/watch.ts`: the answer that says
    /// the watch is up, and the member every push after it names the changed family in.
    /// </summary>
    private const string WatchingMember = "watching";

    private const string ChangedMember = "changed";

    /// <summary>The word for the app coming back, which the extension answers by opening a fresh watch.</summary>
    private const string StartedMember = "started";

    /// <summary>Edge replaces a file rather than editing it, so one write arrives as two or three events.</summary>
    private static readonly TimeSpan SettleFor = TimeSpan.FromMilliseconds(700);

    /// <summary>
    /// What a family being watched is: the directory its file is written in, the names within it
    /// worth waking for, and the one value that says the family actually moved.
    /// </summary>
    private readonly record struct Source(string Kind, string Directory, string Filter, Func<long> Fingerprint);

    private static readonly Stream Output = Console.OpenStandardOutput();

    /// <summary>
    /// The port closing, which outlasts any one watch: the same process can watch, lose its app and
    /// wait for it, and stdin has exactly one reader across all of that.
    /// </summary>
    private static readonly ManualResetEventSlim PortClosed = new(false);

    private static int isListeningForClose;

    private readonly List<FileSystemWatcher> watchers = [];

    private readonly Dictionary<string, long> seen = new(StringComparer.Ordinal);

    private readonly Source[] sources;

    private readonly Timer settle;

    /// <summary>
    /// One lock over both writing and checking. File events arrive on whatever thread the runtime
    /// has spare, and two messages interleaved on stdout is not a message - the framing is a length
    /// and then exactly that many bytes.
    /// </summary>
    private readonly Lock gate = new();

    /// <summary>The app being quit, which is the one way a watch ends while the port stays - see `WaitUntilOver`.</summary>
    private readonly ManualResetEventSlim appStopped = new(false);

    private bool isOver;

    private Watch(Source[] sources)
    {
        this.sources = sources;
        settle = new Timer(_ => Check(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
    }

    /// <summary>
    /// Whether there is anything to watch, answered as the payload the extension gets back.
    ///
    /// A refusal is the same one a read gives, and for the same reason: a machine whose Edge has
    /// written neither family has nothing for this to notice, and holding a process open to watch for
    /// it is a process that does nothing for as long as the browser runs. The extension's own clock
    /// covers that case, and the file appearing is found by the next read either way.
    /// </summary>
    public static Payload Ready(string profile) => Sources(profile).Length > 0
        ? Payload.Success().AddBoolean(WatchingMember, true)
        : Payload.NothingToRead("No Edge profile on this machine has anything to watch yet");

    /// <summary>
    /// Watches until the extension closes the port, and answers nothing at all when nothing changes.
    ///
    /// Stdin is what the process waits on rather than a signal of its own: Chromium closes the pipes
    /// when the port goes - the worker letting go of it, the browser quitting, the extension being
    /// disabled - so a read that ends is every one of those at once.
    /// </summary>
    public static int Hold(string profile)
    {
        ListenForClose();
        using (var watch = new Watch(Sources(profile)))
        {
            watch.Arm();
            watch.WaitUntilOver();
            if (!watch.appStopped.IsSet)
            {
                return 0;
            }
        }

        return AwaitApp();
    }

    /// <summary>
    /// The app being off, held the same way a watch is: asleep until it starts or the port goes.
    ///
    /// This is what lets a new tab fill in the moment the app is started rather than the next time
    /// something happens to ask. Native messaging has no way for an app to reach a browser on its
    /// own, so the one thing that can carry the news is a host the browser is already holding - and
    /// a process asleep on an event costs nothing anyone would notice.
    /// </summary>
    public static int AwaitApp()
    {
        ListenForClose();
        if (!Presence.WaitUntilStarted(PortClosed.WaitHandle))
        {
            return 0;
        }

        Log.Write("watch: the app started");
        Send(Payload.Success().AddBoolean(StartedMember, true));

        return 0;
    }

    /// <summary>
    /// Two things end a watch. The port closing is one, and stdin ending is how it arrives - that
    /// ends the process too. The app being quit is the other, and it has to stop the watchers rather
    /// than leave them running: a watch outliving its app would go on pushing for a feature that has
    /// been switched off. The process stays, waiting for the app to come back - see `AwaitApp`.
    ///
    /// Each is waited for on a thread of its own, so neither wait is sitting behind the other: a
    /// read that may never return, and a process that may run all day.
    /// </summary>
    private void WaitUntilOver()
    {
        new Thread(EndWhenAppStops)
        {
            IsBackground = true,
            Name = "app"
        }.Start();
        WaitHandle.WaitAny([appStopped.WaitHandle, PortClosed.WaitHandle]);
    }

    /// <summary>Started once per process, whichever wait gets there first.</summary>
    private static void ListenForClose()
    {
        if (Interlocked.Exchange(ref isListeningForClose, 1) == 1)
        {
            return;
        }

        new Thread(DrainUntilClosed)
        {
            IsBackground = true,
            Name = "port"
        }.Start();
    }

    /// <summary>
    /// The app being quit, arriving when it happens.
    ///
    /// `Check` asks about presence as well, but only once something has been written, and journeys
    /// are written every four hours - so a watch left to that outlives the app it belongs to for
    /// most of a working day, and misses the app coming back for as long.
    ///
    /// Nothing answering is left to `Check` rather than taken as an answer. The app was running a
    /// moment ago - `Host` asked before this watch was allowed at all - so an unanswered pipe here
    /// is far more likely a busy one than an app that has gone.
    /// </summary>
    private void EndWhenAppStops()
    {
        using var app = Presence.RunningProcess();
        if (app is null)
        {
            return;
        }

        app.WaitForExit();

        lock (gate)
        {
            if (isOver)
            {
                return;
            }

            Log.Write("watch: over - the app stopped");
            End(Payload.NotRunning());
        }
    }

    /// <summary>
    /// A message on the wire is a message to read, not to act on: the watch takes no requests, and
    /// the only thing worth knowing about stdin is that it ended.
    /// </summary>
    private static void DrainUntilClosed()
    {
        var input = Console.OpenStandardInput();
        while (NativeMessage.ReadFirst(input) is not null)
        {
        }

        PortClosed.Set();
    }

    /// <summary>
    /// The families that have a file to watch, each with the question that says whether it moved.
    ///
    /// Both are resolved the way a read resolves them, so the watch is over whichever profile the
    /// extension would be answered about - including the one the reader picked in the tray. The two
    /// can settle on different profiles, exactly as two reads can.
    /// </summary>
    private static Source[] Sources(string profile)
    {
        List<Source> found = [];
        var journeys = DirectoryHolding(profile, EdgePaths.JourneysDatabasePath);
        if (journeys.Length > 0)
        {
            found.Add(new Source(
                RequestKind.Journeys,
                journeys,
                // The write-ahead log as well as the database, and this is the whole reason for the
                // wildcard: measured here, a snapshot Edge wrote this morning is in the log while the
                // database file itself was last touched a day earlier. Watching the database alone is
                // watching the one file a journeys write does not reach.
                EdgePaths.JourneysDatabaseFileName + "*",
                () => Journeys.NewestSnapshotTime(profile)
            ));
        }

        var tips = DirectoryHolding(profile, EdgePaths.CopilotTipsPath);
        if (tips.Length > 0)
        {
            found.Add(new Source(
                RequestKind.Tips,
                tips,
                EdgePaths.CopilotTipsFileName,
                () => Tips.CachedAt(profile)
            ));
        }

        return [.. found];
    }

    /// <summary>The directory a family's file is in, or nothing where no profile has one yet.</summary>
    private static string DirectoryHolding(string profile, Func<string, string> fileForProfile)
    {
        if (EdgePaths.ResolveProfile(profile, fileForProfile) is not { } candidate)
        {
            return "";
        }

        return Path.GetDirectoryName(candidate.FilePath) ?? "";
    }

    /// <summary>
    /// Starts watching, and remembers where each family stands before it does - so the first thing
    /// Edge writes afterwards is a change, and what it had already written is not.
    /// </summary>
    private void Arm()
    {
        foreach (var source in sources)
        {
            seen[source.Kind] = source.Fingerprint();
            Add(source.Directory, source.Filter);
        }

        // The reader picking a different profile in the tray is a change of everything at once: the
        // stored row is about browsing they are no longer asking about. It is one small file next to
        // the log, so it costs a third watch and is worth one.
        Add(Identity.AppDataDirectory, ProfileChoice.FileName);
        Log.Write($"watch: holding - {string.Join(", ", Names())}");
    }

    private IEnumerable<string> Names()
    {
        foreach (var source in sources)
        {
            yield return source.Kind;
        }
    }

    /// <summary>
    /// One watcher, and every kind of event it can give going to the one place. A watch that dies
    /// costs a line in the log and nothing else: the extension still has its own clock, and the next
    /// new tab still reads for itself.
    /// </summary>
    private void Add(string directory, string filter)
    {
        try
        {
            var watcher = new FileSystemWatcher(directory, filter)
            {
                NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName
            };
            watcher.Created += (_, _) => Restart();
            watcher.Deleted += (_, _) => Restart();
            watcher.Renamed += (_, _) => Restart();
            watcher.Changed += (_, _) => Restart();
            watcher.Error += (_, e) => Log.Write($"watch: {directory} stopped - {e.GetException().Message}");
            watcher.EnableRaisingEvents = true;
            watchers.Add(watcher);
        }
        catch (Exception error)
        {
            Log.Write($"watch: {directory} could not be watched - {error.Message}");
        }
    }

    /// <summary>The burst restarts the clock, so the check happens once, after Edge has finished writing.</summary>
    private void Restart() => settle.Change(SettleFor, Timeout.InfiniteTimeSpan);

    /// <summary>
    /// What changed, if anything. Every family is asked rather than the one whose file woke this,
    /// because the answer is a number either way and a burst that touched both is one check.
    ///
    /// A family that cannot be asked - a database held under a lock, a file half-written - is left
    /// exactly as it was rather than reported as changed. It answers on the next write, and a push
    /// sends the extension into a read that would hit the same lock.
    /// </summary>
    private void Check()
    {
        lock (gate)
        {
            if (isOver)
            {
                return;
            }

            // The app being quit is the feature being switched off, and a watch that outlived it
            // would go on pushing. Asked here rather than on a clock of its own: this is the only
            // moment the answer is about to matter.
            if (!Presence.IsRunning())
            {
                End(Payload.NotRunning());

                return;
            }

            foreach (var source in sources)
            {
                var now = source.Fingerprint();
                var isChanged = now != 0 && now != seen[source.Kind];
                if (!isChanged)
                {
                    continue;
                }

                seen[source.Kind] = now;
                Log.Write($"watch: {source.Kind} changed - {now}");
                Send(Payload.Success().AddText(ChangedMember, source.Kind));
            }
        }
    }

    /// <summary>
    /// The watch over, and the extension told why in the same words a read would have given it. The
    /// port stays open to say when the app is back; the reason is what the reader is shown when they
    /// next open a tab, and it agrees with this.
    /// </summary>
    private void End(Payload reason)
    {
        isOver = true;
        Send(reason);
        appStopped.Set();
    }

    /// <summary>
    /// A push, framed and marked exactly like an answer - it goes down the same pipe to the same
    /// reader, and a version on one message and not the next is a shape nobody can parse twice.
    /// </summary>
    private static void Send(Payload payload)
    {
        try
        {
            NativeMessage.Write(Output, Licence.Mark(payload).PrependText("version", Identity.Version).ToJson());
        }
        catch (IOException)
        {
            // The port went while this was being written. Stdin has ended too, so the wait is
            // already over and there is nothing here to announce.
        }
    }

    public void Dispose()
    {
        lock (gate)
        {
            isOver = true;
            settle.Dispose();
            foreach (var watcher in watchers)
            {
                watcher.EnableRaisingEvents = false;
                watcher.Dispose();
            }

            watchers.Clear();
            appStopped.Dispose();
        }
    }
}
